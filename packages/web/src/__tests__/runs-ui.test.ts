import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { makeRepo, SECRET, signIn } from './helpers.js';

/* The Checkups, Tests, Attack and Try screens (D68): the kept runs, what each holds, what is new and gone, a command to copy
   instead of a button that runs anything, and a run id that can only be its own fixed shape. The reports are made up (the real
   runners have their own tests); the page part is skipped, loudly, where there is no Chromium-based browser. */
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'assay-web-runs-home-'));
process.env.ASSAY_HOME = home;
const core = await import('@assay/core');
const { startDashboard } = await import('../index.js');
const browserTest = core.findBrowser() ? test : test.skip;
const sleep = (ms: number): Promise<void> => new Promise(r => setTimeout(r, ms));

const EVIL = '<img src=x onerror="window.__pwned=1">';
let tick = 0;
const at = (): string => new Date(Date.UTC(2026, 10, 28, 10, 0, tick++)).toISOString();

function testReport(repo: string, commit: string, failures: Array<{ name: string; message?: string }>): import('@assay/core').TestReport {
  return {
    schema: 'assay.test/1', repo, name: 'shop-website', commit, where: 'copy', framework: 'node', command: 'npm test', ok: failures.length === 0,
    passed: 10, failed: failures.length, skipped: 0, secs: 2, outputTail: [], notes: [], createdAt: at(),
    failures: failures.map(f => ({ name: f.name, file: 'src/cart.test.js', line: 7, message: f.message ?? 'expected 3, got 2', expected: '3', actual: '2' }))
  };
}
function attackReport(repo: string, commit: string, titles: string[]): import('@assay/core').AttackReport {
  return {
    schema: 'assay.attack/1', repo, name: 'shop-website', commit, url: 'http://localhost:3000', writes: false, tried: ['headers'], skipped: ['login rate: needs --writes'], requests: 20, secs: 3, createdAt: at(),
    findings: titles.map(t => ({ id: `a-${t}`, check: 'headers' as const, severity: 'medium' as const, tier: 'proven' as const, title: t, fix: 'Add it.', proof: `GET / → 200` }))
  };
}
function tryReport(repo: string, commit: string, to: string, verdict: 'breaks' | 'changes' | 'same'): import('@assay/core').TryReport {
  return {
    schema: 'assay.try/1', repo, name: 'shop-website', commit, pm: 'npm', target: { name: 'react', from: '18.2.0', to, dev: false, major: true }, scripts: false,
    install: { before: { ok: true, tail: [] }, after: { ok: true, tail: [] } },
    checks: [{ name: 'tests', before: { name: 'tests', label: 'Tests', command: 'npm test', ok: true, secs: 2, errors: [], passed: 10, failed: 0 }, after: { name: 'tests', label: 'Tests', command: 'npm test', ok: false, secs: 2, errors: ['TypeError: x is not a function'], passed: 9, failed: 1, failing: ['adds up'] } }],
    pages: [{ path: '/', ok: true, problems: [], calls: [], looks: { ratio: 0.12, view: 'desktop' } }],
    verdict, summary: ['1 more test fails: adds up'], notes: [], secs: 9, createdAt: at()
  };
}

test('the runs of each kind are listed newest first with what is new and fixed, and a run opens with a command to copy', async () => {
  const repo = makeRepo([{ files: { 'package.json': '{}' }, message: 'Start' }]);
  const commit = repo.hashes[0];
  const t1 = core.finishKept('test', testReport(repo.dir, commit, [{ name: 'adds up' }, { name: 'rounds' }]), true);
  const t2 = core.finishKept('test', testReport(repo.dir, commit, [{ name: 'adds up', message: `${EVIL} key ${SECRET}` }, { name: 'totals' }]), true);
  const a1 = core.finishKept('attack', attackReport(repo.dir, commit, ['No CSP', 'No HSTS']), true);
  const a2 = core.finishKept('attack', attackReport(repo.dir, commit, ['No CSP', 'Open CORS']), true);
  const r1 = core.finishKept('try', tryReport(repo.dir, commit, '19.0.0', 'changes'), true);
  const r2 = core.finishKept('try', tryReport(repo.dir, commit, '19.1.0', 'breaks'), true);
  const c1 = core.runCheckup({ repo: repo.dir });
  const c2 = core.runCheckup({ repo: repo.dir });

  const d = await startDashboard({ repo: repo.dir });
  try {
    const s = await signIn(d);

    const tests = (await s.get('/api/runs?kind=test')).json;
    assert.deepEqual(tests.runs.map((r: { id: string }) => r.id), [t2.id, t1.id], 'newest first');
    assert.deepEqual([tests.runs[0].newCount, tests.runs[0].fixedCount, tests.runs[0].first, tests.runs[1].first], [1, 1, false, true]);
    assert.equal(tests.allowed, false);
    assert.match(tests.allowCommand, /^assay allow-run --repo /);
    assert.match(tests.commands[0].command, /^assay test --repo /);
    assert.match(tests.extras[0].command, /assay allow-run --here/);
    const run = (await s.get(`/api/runs/run?kind=test&id=${t2.id}`)).json;
    assert.deepEqual(run.failures.map((f: { name: string; since: string }) => [f.name, f.since]), [['adds up', 'before'], ['totals', 'new']]);
    assert.deepEqual(run.fixed, [{ name: 'rounds', file: 'src/cart.test.js' }]);
    assert.equal(run.previous.id, t1.id);
    assert.equal(run.command, 'npm test', 'what ran is kept apart from the command that starts a run again');
    assert.match(run.startCommand, /^assay test --repo /);
    assert.equal(run.repo, undefined, 'the folder on disk is not sent');
    assert.ok(!JSON.stringify(run).includes(SECRET), 'a secret in a kept run is masked on the way out');

    const attacks = (await s.get('/api/runs?kind=attack')).json;
    assert.deepEqual(attacks.runs.map((r: { id: string }) => r.id), [a2.id, a1.id]);
    assert.deepEqual([attacks.runs[0].findings, attacks.runs[0].proven, attacks.runs[0].newCount, attacks.runs[0].goneCount], [2, 2, 1, 1]);
    assert.match(attacks.extras[0].command, /assay allow-run --writes/);
    const attack = (await s.get(`/api/runs/run?kind=attack&id=${a2.id}`)).json;
    assert.deepEqual(attack.gone.map((g: { title: string }) => g.title), ['No HSTS']);
    assert.match(attack.startCommand, /^assay attack --url http:\/\/localhost:3000 --repo /);

    const tries = (await s.get('/api/runs?kind=try')).json;
    assert.deepEqual(tries.runs.map((r: { id: string; to: string; verdict: string }) => [r.id, r.to, r.verdict]), [[r2.id, '19.1.0', 'breaks'], [r1.id, '19.0.0', 'changes']]);
    assert.match(tries.extras[0].command, /assay allow-run --network/);
    const tr = (await s.get(`/api/runs/run?kind=try&id=${r2.id}`)).json;
    assert.equal(tr.previous.id, r1.id);
    assert.match(tr.startCommand, /^assay try react@19\.1\.0 --repo /);

    const cks = (await s.get('/api/checkups')).json;
    assert.deepEqual(cks.runs.map((r: { id: string }) => r.id), [c2.id, c1.id]);
    assert.equal((await s.get(`/api/checkups/run?id=${c2.id}`)).json.id, c2.id);

    // an id is only its fixed shape, a run of another kind is not found by it, and nothing starts a run
    for (const bad of ['', '../x', 'te-1', `${a1.id}`, 'te-20260101000000-zzzzzz']) {
      assert.equal((await s.get(`/api/runs/run?kind=test&id=${encodeURIComponent(bad)}`)).status, 400, `id ${JSON.stringify(bad)}`);
    }
    assert.equal((await s.get('/api/runs/run?kind=test&id=te-20260101000000-abcdef')).status, 404);
    assert.equal((await s.get('/api/runs?kind=gremlins')).status, 400);
    assert.equal((await s.get('/api/runs')).status, 400);
    assert.equal((await s.get('/api/checkups/run?id=../../etc')).status, 400);
    assert.equal((await s.get('/api/checkups/run?id=ck-20260101000000-abcdef')).status, 404);
    for (const p of ['/api/runs', '/api/runs/run', '/api/checkups', '/api/test', '/api/attack', '/api/try']) {
      assert.equal((await s.post(p, {})).status, 404, `${p} cannot start anything`);
    }
  } finally { await d.close(); }
});

test('a project with no runs answers with empty lists and the commands', async () => {
  const repo = makeRepo([{ files: { 'README.md': '# shop\n' }, message: 'Start' }], 'empty-shop');
  const d = await startDashboard({ repo: repo.dir });
  try {
    const s = await signIn(d);
    for (const kind of ['test', 'attack', 'try']) {
      const r = (await s.get(`/api/runs?kind=${kind}`)).json;
      assert.deepEqual([r.runs, r.commands.length > 0], [[], true], kind);
    }
    assert.deepEqual((await s.get('/api/checkups')).json.runs, []);
  } finally { await d.close(); }
});

browserTest('the four screens in a real browser: runs, what is new, markup as text, and no button that runs anything', async () => {
  const repo = makeRepo([{ files: { 'package.json': '{}' }, message: 'Start' }], 'page-shop');
  const commit = repo.hashes[0];
  core.finishKept('test', testReport(repo.dir, commit, [{ name: 'adds up' }, { name: 'rounds' }]), true);
  core.finishKept('test', testReport(repo.dir, commit, [{ name: 'adds up', message: `Error: ${EVIL}` }, { name: 'totals' }]), true);
  core.finishKept('attack', attackReport(repo.dir, commit, ['No CSP', 'No HSTS']), true);
  core.finishKept('attack', attackReport(repo.dir, commit, ['No CSP', 'Open CORS']), true);
  core.finishKept('try', tryReport(repo.dir, commit, '19.0.0', 'changes'), true);
  core.finishKept('try', tryReport(repo.dir, commit, '19.1.0', 'breaks'), true);
  core.runCheckup({ repo: repo.dir });
  core.runCheckup({ repo: repo.dir });

  const d = await startDashboard({ repo: repo.dir });
  const browser = await core.Browser.launch(core.findBrowser()!);
  try {
    const p = await browser.newPage();
    await p.viewport(1280, 800, false);
    const errors: string[] = [];
    await p.goto(d.url);
    const text = (sel: string): Promise<string> => p.evaluate<string>(`(function(){var e=document.querySelector(${JSON.stringify(sel)});return e?e.innerText:''})()`);
    const count = (sel: string): Promise<number> => p.evaluate<number>(`document.querySelectorAll(${JSON.stringify(sel)}).length`);
    const waitFor = async (sel: string, ms = 20_000): Promise<void> => {
      const end = Date.now() + ms;
      while (Date.now() < end) { if (await p.evaluate<boolean>(`!!document.querySelector(${JSON.stringify(sel)})`)) return; await sleep(100); }
      throw new Error(`${sel} never showed up: ${await text('#main')}${errors.join('\n')}`);
    };
    const click = (sel: string): Promise<unknown> => p.evaluate(`document.querySelector(${JSON.stringify(sel)}).click()`);
    const open = async (id: string, title: string): Promise<void> => {
      await click(`#nav a[href="#/${id}"]`);
      await waitFor('.mem .memrow');
      assert.equal(await text('.page-title'), title);
      assert.ok(!/\bRun now\b|\bStart a run\b/i.test(await text('#main')));
      assert.equal(await count('#main button[data-act="copycmd"]') > 0, true, 'there are commands to copy');
    };

    await waitFor('table.tl');
    const nav = await text('#nav');
    for (const label of ['Checkups', 'Tests', 'Attack', 'Try', 'Gremlins', 'Settings']) assert.match(nav, new RegExp(label));

    // Tests: not allowed yet, so the lock and the commands; the newest run is open with its new failure and what is fixed
    await open('tests', 'Tests');
    assert.match(await text('.callout'), /Running the tests needs your OK first/);
    assert.match(await text('#main'), /assay allow-run --repo/);
    assert.match(await text('#main'), /assay test --repo/);
    assert.equal(await count('.memrow'), 2);
    const tests = await text('.mem article');
    assert.match(tests, /te-\d{14}-[0-9a-f]{6}/);
    assert.match(tests, /totals/);
    assert.match(tests, /New/);
    assert.match(tests, /There before/);
    assert.match(tests, /src\/cart\.test\.js:7/);
    assert.match(tests, /Expected/);
    assert.match(tests, /1 test that failed last time pass now/);
    assert.match(tests, /Error: <img src=x/, 'markup from a run is text');
    assert.equal(await count('.mem article img'), 0);
    assert.equal(await p.evaluate<boolean>('typeof window.__pwned === "undefined"'), true);
    await p.evaluate("document.querySelectorAll('.memrow')[1].click()");
    await sleep(500);
    assert.match(await p.evaluate<string>('location.hash'), /^#\/tests\?id=te-/);
    assert.match(await text('.mem article'), /nothing yet: this is the first test run/);
    await p.evaluate("document.querySelectorAll('.memrow')[0].click()");
    await sleep(400);
    await click('.linkbtn');
    await sleep(500);
    assert.match(await text('.mem article'), /nothing yet/, 'the link opens the run it was compared with');

    // Attack
    await open('attack', 'Attack');
    assert.match(await text('.callout'), /Attacking an app needs your OK first/);
    const attack = await text('.mem article');
    assert.match(attack, /http:\/\/localhost:3000/);
    assert.match(attack, /Open CORS/);
    assert.match(attack, /New/);
    assert.match(attack, /1 finding found last time and not now/);
    assert.match(attack, /No HSTS/);
    assert.match(attack, /login rate: needs --writes/);

    // Try
    await open('try', 'Try');
    assert.match(await text('.callout'), /Trying an upgrade needs your OK first/);
    assert.match(await text('#main'), /assay allow-run --network/);
    const tr = await text('.mem article');
    assert.match(tr, /react/);
    assert.match(tr, /18\.2\.0 → 19\.1\.0/);
    assert.match(tr, /Breaks/);
    assert.match(tr, /adds up/);
    assert.match(tr, /TypeError: x is not a function/);
    assert.match(tr, /12\.0% of the desktop picture/);
    assert.match(tr, /18\.2\.0 → 19\.0\.0: changes/);

    // Checkups: it only reads git, so it needs no yes
    await open('checkups', 'Checkups');
    assert.ok(!/needs your OK first/.test(await text('#main')));
    assert.match(await text('#main'), /assay checkup --repo/);
    assert.match(await text('.mem article'), /Clear/);

    // a screen of a made-up name, and a name on the object's prototype, go to the timeline instead of failing
    await p.goto(`${d.origin}/?again=2#/constructor`);
    await waitFor('table.tl');
    assert.match(await p.evaluate<string>('location.hash'), /^#\/timeline/);

    // once a person has said yes in the terminal, the screens show how to run it, still without running it
    core.setRepoSettings(repo.dir, { allow: true, network: true });
    await p.goto(`${d.origin}/?again=1#/try`);
    await waitFor('.mem .memrow');
    await sleep(300);
    assert.match(await text('#main'), /Run it in a terminal/);
    assert.ok(!/needs your OK first/.test(await text('#main')));
    assert.match(await text('#main'), /switched on in this project/);
  } finally { await browser.close(); await d.close(); }
});
