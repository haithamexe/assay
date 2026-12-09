import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

const state = fs.mkdtempSync(path.join(os.tmpdir(), 'assay-ai-state-'));
process.env.ASSAY_HOME = state;
const core = await import('../index.js');
type Env = import('../index.js').AiEnv;

/** A computer of its own: a home folder, an app-data folder, a built MCP server, and a command line that records what it was asked to run. */
function computer(commands: string[] = [], script = true): { env: Env; dir: string; ran: Array<[string, string[]]>; script: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'assay-ai-pc-'));
  const server = path.join(dir, 'mcp', 'dist', 'index.js');
  if (script) { fs.mkdirSync(path.dirname(server), { recursive: true }); fs.writeFileSync(server, '// server\n'); }
  const ran: Array<[string, string[]]> = [];
  const env: Env = {
    home: path.join(dir, 'home'), appData: path.join(dir, 'appdata'), platform: process.platform,
    codexHome: path.join(dir, 'codex'), claudeDir: path.join(dir, 'claude'),
    node: process.execPath, script: script ? server : undefined,
    which: c => (commands.includes(c) ? path.join(dir, 'bin', c) : undefined),
    run: async (file, args) => { ran.push([path.basename(file), args]); return { ok: true, out: '' }; }
  };
  fs.mkdirSync(env.home, { recursive: true });
  return { env, dir, ran, script: server };
}
const mk = (...p: string[]): string => { const d = path.join(...p); fs.mkdirSync(d, { recursive: true }); return d; };
const read = (f: string): any => JSON.parse(fs.readFileSync(f, 'utf8'));
const tool = (env: Env, id: string) => core.listAiTools(env).find(t => t.id === id)!;

test('a tool is found by its folder or its command, and none is connected until asked', () => {
  const pc = computer();
  assert.ok(core.listAiTools(pc.env).every(t => !t.installed && !t.connected), 'a bare computer has none');
  mk(pc.env.home, '.cursor');
  mk(pc.env.appData, 'Claude');
  mk(pc.env.appData, 'Code', 'User');
  mk(pc.env.home, '.codeium', 'windsurf');
  const pc2 = computer(['claude', 'gemini']);
  assert.deepEqual(core.listAiTools(pc2.env).filter(t => t.installed).map(t => t.id), ['claude-code', 'gemini']);
  assert.deepEqual(core.listAiTools(pc.env).filter(t => t.installed).map(t => t.id), ['claude-desktop', 'cursor', 'windsurf', 'vscode']);
  assert.ok(core.listAiTools(pc.env).every(t => !t.connected));
  assert.equal(core.AI_TOOL_IDS.length, 7);
});

test('a JSON tool: Assay is added beside the other servers, the original is kept once, the line ends stay', async () => {
  const pc = computer();
  const file = path.join(mk(pc.env.home, '.cursor'), 'mcp.json');
  const original = '{\r\n  "mcpServers": {\r\n    "other": { "command": "x" }\r\n  },\r\n  "theme": "dark"\r\n}\r\n';
  fs.writeFileSync(file, original);
  const [r] = await core.connectAiTools(['cursor'], pc.env);
  assert.equal(r.ok, true, r.message);
  const after = fs.readFileSync(file, 'utf8');
  assert.ok(after.includes('\r\n') && !/[^\r]\n/.test(after), 'Windows line ends are kept');
  const json = JSON.parse(after);
  assert.equal(json.theme, 'dark');
  assert.deepEqual(json.mcpServers.other, { command: 'x' });
  assert.deepEqual(json.mcpServers.assay, { command: process.execPath, args: [pc.script] });
  assert.equal(fs.readFileSync(`${file}.assay-backup`, 'utf8'), original, 'the backup is the original');
  assert.deepEqual(tool(pc.env, 'cursor'), { id: 'cursor', name: 'Cursor', installed: true, connected: true, current: true, file, restart: tool(pc.env, 'cursor').restart });

  // the person adds another server by hand; connecting again changes nothing and the backup stays the very first one
  const hand = { ...json, mcpServers: { ...json.mcpServers, mine: { command: 'z' } } };
  fs.writeFileSync(file, JSON.stringify(hand));
  const [again] = await core.connectAiTools(['cursor'], pc.env);
  assert.match(again.message, /Already connected/);
  assert.deepEqual(read(file), hand);
  assert.equal(fs.readFileSync(`${file}.assay-backup`, 'utf8'), original);
  assert.equal(fs.readdirSync(path.dirname(file)).filter(f => f.endsWith('.tmp')).length, 0, 'no temporary file is left');
});

test('an entry that runs another copy of Assay is shown as old, and connecting updates it', async () => {
  const pc = computer();
  const file = path.join(mk(pc.env.home, '.cursor'), 'mcp.json');
  fs.writeFileSync(file, JSON.stringify({ mcpServers: { assay: { command: 'node', args: [path.join(pc.dir, 'old', 'index.js')] } } }));
  const t = tool(pc.env, 'cursor');
  assert.deepEqual([t.connected, t.current], [true, false]);
  const [r] = await core.connectAiTools(['cursor'], pc.env);
  assert.match(r.message, /^Updated/);
  assert.equal(tool(pc.env, 'cursor').current, true);
  assert.deepEqual(read(file).mcpServers.assay.args, [pc.script]);
});

test('VS Code: a file with comments, a BOM and trailing commas is read, the key is `servers` and the entry has a type', async () => {
  const pc = computer();
  const file = path.join(mk(pc.env.appData, 'Code', 'User'), 'mcp.json');
  fs.writeFileSync(file, '﻿// my servers\n{\n  /* kept */\n  "servers": { "keep": { "command": "y", }, },\n}\n');
  const [r] = await core.connectAiTools(['vscode'], pc.env);
  assert.equal(r.ok, true, r.message);
  const json = read(file);
  assert.deepEqual(json.servers.keep, { command: 'y' });
  assert.deepEqual(json.servers.assay, { type: 'stdio', command: process.execPath, args: [pc.script] });
  assert.equal(json.mcpServers, undefined);
});

test('a settings file that is not valid JSON is left exactly as it was', async () => {
  const pc = computer();
  const file = path.join(mk(pc.env.home, '.cursor'), 'mcp.json');
  fs.writeFileSync(file, '{ "mcpServers": { oops');
  const [r] = await core.connectAiTools(['cursor'], pc.env);
  assert.equal(r.ok, false);
  assert.match(r.message, /isn’t valid JSON, so Assay left it alone/);
  assert.equal(fs.readFileSync(file, 'utf8'), '{ "mcpServers": { oops');
  assert.equal(fs.existsSync(`${file}.assay-backup`), false);
});

test('a file that does not exist yet is created, with its folders', async () => {
  const pc = computer();
  mk(pc.env.appData, 'Claude');
  const [r] = await core.connectAiTools(['claude-desktop'], pc.env);
  assert.equal(r.ok, true);
  assert.deepEqual(Object.keys(read(path.join(pc.env.appData, 'Claude', 'claude_desktop_config.json')).mcpServers), ['assay']);
  assert.equal(fs.existsSync(path.join(pc.env.appData, 'Claude', 'claude_desktop_config.json.assay-backup')), false, 'nothing to back up');
});

test('with no tool named, every installed one is connected; one that is not installed is never written to', async () => {
  const pc = computer();
  mk(pc.env.home, '.cursor');
  mk(pc.env.appData, 'Claude');
  const rs = await core.connectAiTools(undefined, pc.env);
  assert.deepEqual(rs.map(r => r.id).sort(), ['claude-desktop', 'cursor']);
  const [none] = await core.connectAiTools(['windsurf'], pc.env);
  assert.deepEqual([none.ok, none.message], [false, 'Not found on this computer.']);
  assert.equal(fs.existsSync(path.join(pc.env.home, '.codeium')), false, 'its folder was not made');
});

test('the tools that register through their own command are given fixed words and two paths', async () => {
  const pc = computer(['claude', 'codex', 'gemini']);
  const rs = await core.connectAiTools(undefined, pc.env);
  assert.deepEqual(rs.map(r => [r.id, r.ok]), [['claude-code', true], ['codex', true], ['gemini', true]]);
  const node = process.execPath;
  assert.deepEqual(pc.ran, [
    ['claude', ['mcp', 'add', '-s', 'user', 'assay', '--', node, pc.script]],
    ['codex', ['mcp', 'add', 'assay', '--', node, pc.script]],
    ['gemini', ['mcp', 'add', '-s', 'user', 'assay', node, pc.script]]
  ]);
});

test('a registration that is out of date is removed first, then added again', async () => {
  const pc = computer(['claude']);
  fs.mkdirSync(pc.env.claudeDir, { recursive: true });
  fs.writeFileSync(path.join(pc.env.claudeDir, '.claude.json'), JSON.stringify({ mcpServers: { assay: { type: 'stdio', command: 'node', args: ['/old/place/index.js'] } } }));
  assert.deepEqual([tool(pc.env, 'claude-code').connected, tool(pc.env, 'claude-code').current], [true, false]);
  const [r] = await core.connectAiTools(['claude-code'], pc.env);
  assert.match(r.message, /^Updated/);
  assert.deepEqual(pc.ran.map(([, a]) => a.slice(0, 2).join(' ')), ['mcp remove', 'mcp add']);
});

test('Codex: the registration is read from its TOML file, only the assay table counts, and its path must be this one', () => {
  const pc = computer(['codex']);
  mk(pc.env.codexHome);
  const file = path.join(pc.env.codexHome, 'config.toml');
  const lit = `[mcp_servers.assay]\ncommand = '${process.execPath}'\nargs = ['${pc.script}']`;
  fs.writeFileSync(file, `model = "x"\n\n[mcp_servers.node_repl]\ncommand = "y"\n\n${lit}`);
  assert.deepEqual([tool(pc.env, 'codex').connected, tool(pc.env, 'codex').current], [true, true], 'at the end of the file, no newline');
  fs.writeFileSync(file, `${lit}\n\n[other]\nk = 1\n`);
  assert.equal(tool(pc.env, 'codex').current, true);
  const esc = pc.script.replace(/\\/g, '\\\\');
  fs.writeFileSync(file, `[mcp_servers.assay]\ncommand = "node"\nargs = ["${esc}"]\n`);
  assert.equal(tool(pc.env, 'codex').current, true, 'a basic string doubles the backslashes');
  fs.writeFileSync(file, '[mcp_servers.assay]\ncommand = "node"\nargs = ["/old/index.js"]\n');
  assert.deepEqual([tool(pc.env, 'codex').connected, tool(pc.env, 'codex').current], [true, false]);
  fs.writeFileSync(file, '[mcp_servers.assay_two]\ncommand = "node"\n');
  assert.equal(tool(pc.env, 'codex').connected, false, 'a table that only starts with the name is another server');
});

test('a command that fails, or isn’t there, is said plainly and nothing is claimed', async () => {
  const pc = computer(['claude']);
  pc.env.run = async () => ({ ok: false, out: 'boom: no such scope' });
  const [r] = await core.connectAiTools(['claude-code'], pc.env);
  assert.deepEqual([r.ok, r.message], [false, 'claude said: boom: no such scope']);
  const bare = computer();
  mk(bare.env.codexHome);
  const [c] = await core.connectAiTools(['codex'], bare.env);
  assert.deepEqual([c.ok, c.message], [false, 'Codex’s command (codex) isn’t on the PATH.']);
  const noServer = computer([], false);
  mk(noServer.env.home, '.cursor');
  const [s] = await core.connectAiTools(['cursor'], noServer.env);
  assert.match(s.message, /isn’t built/);
  assert.equal(fs.existsSync(path.join(noServer.env.home, '.cursor', 'mcp.json')), false);
});

test('disconnecting takes out only the assay entry, and says so when it was not there', async () => {
  const pc = computer(['gemini']);
  const file = path.join(mk(pc.env.home, '.cursor'), 'mcp.json');
  fs.writeFileSync(file, JSON.stringify({ mcpServers: { other: { command: 'x' }, assay: { command: 'node', args: [pc.script] } } }));
  const [r] = await core.disconnectAiTools(['cursor'], pc.env);
  assert.equal(r.ok, true);
  assert.deepEqual(read(file), { mcpServers: { other: { command: 'x' } } });
  assert.equal(tool(pc.env, 'cursor').connected, false);
  assert.match(r.message, /Restart Cursor to unload it/);
  const [again] = await core.disconnectAiTools(['cursor'], pc.env);
  assert.equal(again.message, 'Wasn’t connected.');
  // a tool with its own command: only asked to remove if it has the entry
  mk(pc.env.home, '.gemini');
  fs.writeFileSync(path.join(pc.env.home, '.gemini', 'settings.json'), JSON.stringify({ mcpServers: { assay: { command: 'node', args: [pc.script] } } }));
  await core.disconnectAiTools(['gemini'], pc.env);
  assert.deepEqual(pc.ran, [['gemini', ['mcp', 'remove', '-s', 'user', 'assay']]]);
  assert.deepEqual(await core.disconnectAiTools(undefined, computer().env), [], 'nothing found, nothing to do');
});

test('tool names from outside are one of a fixed list', () => {
  assert.equal(core.parseAiToolId('Claude'), 'claude-code');
  assert.equal(core.parseAiToolId('VS Code'), 'vscode');
  assert.equal(core.parseAiToolId('gemini-cli'), 'gemini');
  assert.equal(core.parseAiToolId('cursor'), 'cursor');
  for (const bad of ['', '../x', 'cursor; rm -rf', 'constructor', '__proto__']) assert.equal(core.parseAiToolId(bad), undefined, bad);
});

test('the JSON reader takes what editors write', () => {
  assert.deepEqual(core.readJsonc(''), {});
  assert.deepEqual(core.readJsonc('﻿{"a":1}'), { a: 1 });
  assert.deepEqual(core.readJsonc('{ // x\n "a": "http://y", /* z */ "b": [1,2,], }'), { a: 'http://y', b: [1, 2] }, 'a // inside a string is text');
  assert.deepEqual(core.readJsonc('{"a":"say \\"hi\\" // not a comment"}'), { a: 'say "hi" // not a comment' });
  assert.throws(() => core.readJsonc('{"a":'));
});

test('the call log keeps who called and what, never an argument, and loses nothing it can read', () => {
  assert.equal(core.mcpActivity().last, null, 'none yet');
  core.recordCall('case_open', 'claude-code', 120.4, true);
  core.recordCall('finding_get', 'cursor-vscode', 30, false);
  core.recordCall('bad name/../x', 'Evil\nClient <b>', 5, true);
  fs.appendFileSync(path.join(state, 'mcp-calls.jsonl'), 'not json\n{"at":"nope"}\n');
  const a = core.mcpActivity();
  assert.equal(a.recent.length, 3);
  assert.equal(a.last!.tool, 'badname..x');
  assert.equal(a.last!.client, 'EvilClientb');
  assert.deepEqual([a.recent[1].tool, a.recent[1].ok, a.recent[1].ms], ['finding_get', false, 30]);
  assert.deepEqual(Object.keys(a.byClient).sort(), ['EvilClientb', 'claude-code', 'cursor-vscode']);
  assert.equal(a.today, 3);
  assert.equal(core.mcpActivity(Date.now() + 3 * 24 * 3600_000).today, 0, 'older than a day is not today');
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(state, 'mcp-calls.jsonl'), 'utf8').split('\n')[0])).sort(), ['at', 'client', 'ms', 'ok', 'tool']);
  for (let i = 0; i < 1500; i++) core.recordCall('case_open', 'claude-code', 1, true);
  assert.ok(fs.statSync(path.join(state, 'mcp-calls.jsonl')).size < 160 * 1024, 'the file is trimmed');
  assert.equal(core.mcpActivity().last!.tool, 'case_open');
});

test('"ago" says it in words', () => {
  const now = Date.parse('2026-12-09T12:00:00Z');
  const at = (s: number): string => new Date(now - s * 1000).toISOString();
  assert.deepEqual([3, 30, 120, 3600 * 3, 3600 * 24 * 5].map(s => core.ago(at(s), now)), ['just now', '30 seconds ago', '2 minutes ago', '3 hours ago', '5 days ago']);
});

test('versions compare as numbers, and anything unusual is never "newer"', () => {
  assert.equal(core.isNewer('0.3.2', '0.3.1'), true);
  assert.equal(core.isNewer('0.10.0', '0.9.9'), true, 'ten is more than nine');
  assert.equal(core.isNewer('0.3.1', '0.3.1'), false);
  assert.equal(core.isNewer('0.3.0', '0.3.1'), false);
  assert.equal(core.isNewer('1.0.0-beta.1', '0.9.0'), false);
  assert.equal(core.isNewer('latest', '0.3.1'), false);
});

test('the update check asks the registry for one package and reads one number from the answer', async () => {
  const seen: string[] = [];
  const answer = (body: unknown, status = 200): typeof fetch => (async (url: string | URL | Request) => { seen.push(String(url)); return new Response(JSON.stringify(body), { status }); }) as typeof fetch;
  const newer = await core.checkForUpdate('0.3.1', answer({ version: '0.4.0', dist: { tarball: 'http://evil.example/x.tgz' } }));
  assert.deepEqual([newer.latest, newer.newer, newer.command], ['0.4.0', true, 'npm install -g @haithamexe/assay@latest']);
  assert.equal(seen[0], 'https://registry.npmjs.org/@haithamexe%2Fassay/latest');
  assert.equal((await core.checkForUpdate('0.4.0', answer({ version: '0.4.0' }))).newer, false);
  assert.match((await core.checkForUpdate('0.3.1', answer({}, 404))).error!, /answered 404/);
  assert.match((await core.checkForUpdate('0.3.1', answer({ version: '<script>' }))).error!, /no version/);
  const down = await core.checkForUpdate('0.3.1', (async () => { throw new Error('offline'); }) as typeof fetch);
  assert.deepEqual([down.latest, down.newer], [null, false]);
  assert.match(down.error!, /Couldn’t reach the npm registry \(offline\)/);
});

test('the doctor says what is connected and what to run to fix it', () => {
  const rows = core.doctor();
  const ai = rows.find(r => r.id === 'ai')!;
  assert.ok(ai, 'an AI tools row');
  assert.ok(ai.ok === true || ai.ok === null);
  if (ai.ok === null && /isn’t connected|old copy/.test(ai.note)) assert.equal(ai.fix, 'assay setup');
  assert.ok(rows.some(r => r.id === 'browser'));
});
