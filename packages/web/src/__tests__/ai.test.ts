import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { makeRepo, request, signIn } from './helpers.js';

/* AI tools, the get-started list and the update check, over HTTP and in the real page. Connecting writes to another program's
   settings, so every folder those settings live in is a temporary one, set BEFORE anything is imported: a test must never write to
   the real home folder. Only Cursor (a plain JSON file) is connected here; the tools with their own command are tested in the core
   with a pretend command line. (A computer that has Claude Code, Codex or Gemini CLI installed still works: their own settings
   folders are the temporary ones too, and these tests never ask them to connect.) */
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'assay-web-ai-'));
const home = path.join(dir, 'home');
fs.mkdirSync(path.join(home, '.cursor'), { recursive: true });
const KEYS = ['ASSAY_HOME', 'HOME', 'USERPROFILE', 'APPDATA', 'XDG_CONFIG_HOME', 'CODEX_HOME', 'CLAUDE_CONFIG_DIR'];
const real = Object.fromEntries(KEYS.map(k => [k, process.env[k]]));
const sandbox = {
  ASSAY_HOME: path.join(dir, 'assay'), HOME: home, USERPROFILE: home, APPDATA: path.join(dir, 'appdata'), XDG_CONFIG_HOME: path.join(dir, 'xdg'),
  CODEX_HOME: path.join(dir, 'codex'), CLAUDE_CONFIG_DIR: path.join(dir, 'claude')
};
const use = (e: Record<string, string | undefined>): void => { for (const k of KEYS) { if (e[k] === undefined) delete process.env[k]; else process.env[k] = e[k]; } };
use(sandbox);
const core = await import('@assay/core');
const { startDashboard } = await import('../index.js');
const t = core.findBrowser() ? test : test.skip;
const sleep = (ms: number): Promise<void> => new Promise(r => setTimeout(r, ms));
const cursorFile = path.join(home, '.cursor', 'mcp.json');

const repo = makeRepo([{ files: { 'README.md': '# shop\n' }, message: 'Start' }, { files: { 'a.txt': 'a\n' }, message: 'More' }]);
after(() => { fs.rmSync(dir, { recursive: true, force: true }); });

test('the dashboard shows which tools are connected, connects one on a press, and takes it out again', async () => {
  const d = await startDashboard({ repo: repo.dir });
  try {
    const s = await signIn(d);
    const first = (await s.get('/api/ai')).json;
    assert.equal(first.tools.length, 7);
    assert.equal(first.serverFound, true);
    assert.equal(first.tools.find((x: { id: string }) => x.id === 'cursor').installed, true, 'its folder exists');
    assert.equal(first.tools.find((x: { id: string }) => x.id === 'windsurf').installed, false, 'and this one’s does not');
    assert.equal(first.activity.last, null);

    // only a tool from the fixed list; nothing else is written
    for (const body of [{}, { id: '' }, { id: '../../etc/passwd' }, { id: 'constructor' }, { id: 5 }]) assert.equal((await s.post('/api/ai/connect', body)).status, 400, JSON.stringify(body));
    assert.equal((await s.post('/api/ai/disconnect', { id: 'nope' })).status, 400);
    assert.equal(fs.existsSync(cursorFile), false);

    const on = (await s.post('/api/ai/connect', { id: 'cursor' })).json;
    assert.deepEqual(on.results.map((r: { ok: boolean }) => r.ok), [true]);
    assert.equal(on.tools.find((x: { id: string }) => x.id === 'cursor').connected, true);
    assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(cursorFile, 'utf8')).mcpServers), ['assay']);
    assert.equal(on.tools.find((x: { id: string }) => x.id === 'cursor').file, cursorFile, 'the file it wrote is named');

    if (first.tools.filter((x: { installed: boolean }) => x.installed).length === 1) {
      const all = (await s.post('/api/ai/connect', { all: true })).json;
      assert.deepEqual(all.results.map((r: { id: string }) => r.id), ['cursor'], 'every installed one: just Cursor, already connected');
      assert.match(all.results[0].message, /Already connected/);
    }

    const off = (await s.post('/api/ai/disconnect', { id: 'cursor' })).json;
    assert.equal(off.tools.find((x: { id: string }) => x.id === 'cursor').connected, false);
    assert.deepEqual(JSON.parse(fs.readFileSync(cursorFile, 'utf8')).mcpServers, {});

    // the same security as every other write: the page's own origin and a JSON body
    const bad = await request(d.port, 'POST', '/api/ai/connect', { cookie: s.cookie, body: { id: 'cursor' }, headers: { origin: 'http://evil.example', 'content-type': 'application/json' } });
    assert.ok(bad.status === 403 || bad.status === 400, `another origin is refused (${bad.status})`);
    assert.equal(JSON.parse(fs.readFileSync(cursorFile, 'utf8')).mcpServers.assay, undefined);
    assert.equal((await request(d.port, 'POST', '/api/ai/connect', { body: { id: 'cursor' } })).status, 401, 'no key, no write');
  } finally { await d.close(); }
});

test('get started is worked out from what is there, and the update check is only a press', async () => {
  const d = await startDashboard({ repo: repo.dir });
  const realFetch = globalThis.fetch;
  try {
    const s = await signIn(d);
    await s.post('/api/ai/disconnect', { id: 'cursor' });
    let g = (await s.get('/api/started')).json;
    assert.deepEqual(g.steps.map((x: { id: string }) => x.id), ['ai', 'case', 'agent', 'allow', 'app']);
    assert.deepEqual(g.steps.filter((x: { optional?: boolean }) => x.optional).map((x: { id: string }) => x.id), ['allow', 'app']);
    assert.equal(g.steps[0].done, false);
    assert.equal(g.steps[0].action, 'connect');
    assert.equal(g.ready, false);
    assert.match(g.prompt, /case_open/);

    await s.post('/api/ai/connect', { id: 'cursor' });
    core.recordCall('case_open', 'cursor-vscode', 40, true);
    g = (await s.get('/api/started')).json;
    assert.equal(g.steps[0].done, true, 'connected');
    assert.equal(g.steps[2].done, true, 'and an agent called');
    assert.equal((await s.get('/api/ai')).json.activity.last.client, 'cursor-vscode');

    let asked = 0;
    globalThis.fetch = (async (url: string | URL | Request) => { asked++; assert.match(String(url), /registry\.npmjs\.org/); return new Response(JSON.stringify({ version: '99.0.0' })); }) as typeof fetch;
    assert.equal(asked, 0, 'nothing asked yet');
    const u = (await s.get('/api/update')).json;
    assert.deepEqual([asked, u.latest, u.newer], [1, '99.0.0', true]);
    assert.equal(u.command, 'npm install -g @haithamexe/assay@latest');
    globalThis.fetch = (async () => { throw new Error('offline'); }) as typeof fetch;
    const down = (await s.get('/api/update')).json;
    assert.deepEqual([down.newer, typeof down.error], [false, 'string']);
    assert.equal((await request(d.port, 'GET', '/api/update')).status, 401);
  } finally { globalThis.fetch = realFetch; await d.close(); }
});

t('the screens: the checklist on the timeline, the tools on Settings with Connect and Disconnect buttons', async () => {
  fs.rmSync(cursorFile, { force: true });
  fs.rmSync(path.join(dir, 'assay', 'mcp-calls.jsonl'), { force: true }); // the test before this one made a call
  const d = await startDashboard({ repo: repo.dir });
  // Chrome starts with the real environment (it needs its own profile folders); the sandbox goes back on right after.
  use(real);
  const browser = await core.Browser.launch(core.findBrowser()!).finally(() => use({ ...sandbox }));
  try {
    const p = await browser.newPage();
    await p.viewport(1280, 900, false);
    await p.goto(d.url);
    const text = (sel: string): Promise<string> => p.evaluate<string>(`(function(){var e=document.querySelector(${JSON.stringify(sel)});return e?e.innerText:''})()`);
    const count = (sel: string): Promise<number> => p.evaluate<number>(`document.querySelectorAll(${JSON.stringify(sel)}).length`);
    const waitFor = async (sel: string, ms = 20_000): Promise<void> => {
      const end = Date.now() + ms;
      while (Date.now() < end) { if (await p.evaluate<boolean>(`!!document.querySelector(${JSON.stringify(sel)})`)) return; await sleep(100); }
      throw new Error(`${sel} never showed up: ${await text('#main')}`);
    };
    const waitText = async (sel: string, re: RegExp, ms = 15_000): Promise<void> => {
      const end = Date.now() + ms;
      while (Date.now() < end) { if (re.test(await text(sel))) return; await sleep(100); }
      throw new Error(`${sel} never matched ${re}: ${await text(sel)}`);
    };
    const click = (sel: string): Promise<unknown> => p.evaluate(`document.querySelector(${JSON.stringify(sel)}).click()`);

    await waitFor('table.tl');
    await waitFor('.card-title');
    assert.match(await text('#main'), /Get started · \d of 5/);
    assert.match(await text('#main'), /Connect your AI tool/);
    assert.match(await p.evaluate<string>("document.querySelector('textarea[aria-label=\"What to give your agent\"]').value"), /Review my current branch with Assay/);
    assert.equal(await count('button[data-act="aiConnectAll"]'), 1, 'one Connect button on the first step');
    assert.match(await text('#main'), /optional/);

    await click('#nav a[href="#/settings"]');
    await waitFor('button[data-act="aiConnect"][data-id="cursor"]');
    assert.match(await text('#main'), /AI tools/);
    assert.equal(await count('button[data-act="aiConnect"][data-id="cursor"]'), 1);
    assert.match(await text('#main'), /Cursor[\s\S]*Not connected/);
    assert.match(await text('#main'), /Windsurf\s+Not found/, 'a tool that is not on this computer says so');
    assert.match(await text('#main'), /No AI tool has called Assay yet/);

    await click('button[data-act="aiConnect"][data-id="cursor"]');
    await waitFor('button[data-act="aiDisconnect"][data-id="cursor"]');
    await waitText('#main', /Cursor: Connected/);
    assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(cursorFile, 'utf8')).mcpServers), ['assay']);
    assert.match(await text('#main'), /Cursor[\s\S]*Connected/);

    // an agent calls Assay: the page says so after a refresh
    core.recordCall('case_open', 'claude-code', 12, true);
    await p.goto(`${d.origin}/?again=1#/settings`);
    await waitText('#main', /Last call just now/);
    assert.match(await text('#main'), /case_open[\s\S]*claude-code/);

    await click('button[data-act="aiDisconnect"][data-id="cursor"]');
    await waitFor('button[data-act="aiConnect"][data-id="cursor"]');
    assert.deepEqual(JSON.parse(fs.readFileSync(cursorFile, 'utf8')).mcpServers, {});

    // the update check is a button, and says what it found
    assert.match(await text('#main'), /Check for updates/);
    assert.equal(await p.evaluate<boolean>('typeof window.__pwned === "undefined"'), true);
  } finally { await browser.close(); await d.close(); }
});
