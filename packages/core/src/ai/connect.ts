import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Which AI tools Assay's MCP server is registered with, and putting it in (or taking it out) on a person's click or command.
 * Assay never edits an AI tool's settings by itself: `assay setup` and the dashboard's button are the only callers (D70).
 *
 * Two ways to register, because that is what each tool offers:
 * - the tool's own command (`claude mcp add`, `codex mcp add`, `gemini mcp add`), which knows its own file format;
 * - a JSON file (Claude Desktop, Cursor, Windsurf, VS Code): read whole, one key merged in, every other server kept,
 *   a copy of the original kept once (`<file>.assay-backup`), written to a temporary file and renamed into place.
 * A file that doesn't parse is left alone. Whether a tool is connected is read from its files, never by starting it.
 */

export const SERVER_NAME = 'assay';

export type AiToolId = 'claude-code' | 'claude-desktop' | 'cursor' | 'windsurf' | 'vscode' | 'codex' | 'gemini';

export interface AiTool {
  id: AiToolId;
  name: string;
  /** Found on this computer (its command or its folder). */
  installed: boolean;
  /** Assay is registered with it. */
  connected: boolean;
  /** Registered, and pointing at the Assay that is running now (false: it points at an old copy). */
  current: boolean;
  /** The file Assay reads to know. */
  file: string;
  /** What to do after connecting, if anything. */
  restart: string | null;
}

export interface AiResult { id: AiToolId; name: string; ok: boolean; message: string }

/** What the code needs from the computer, so a test can give it a folder of its own and a pretend command line. */
export interface AiEnv {
  home: string;
  appData: string;
  platform: NodeJS.Platform;
  /** CODEX_HOME, CLAUDE_CONFIG_DIR (read once, from the environment). */
  codexHome: string;
  claudeDir: string;
  /** The Node to run the server with, and the server's file (undefined: not found). */
  node: string;
  script: string | undefined;
  which(cmd: string): string | undefined;
  run(file: string, args: string[]): Promise<{ ok: boolean; out: string }>;
}

/** The MCP server's file, found beside this package: `packages/mcp` in a checkout, `node_modules/@assay/mcp` installed. */
export function mcpScript(): string | undefined {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const file = path.resolve(here, '..', '..', '..', 'mcp', 'dist', 'index.js');
  return fs.existsSync(file) ? file : undefined;
}

function whichSync(cmd: string, platform: NodeJS.Platform): string | undefined {
  const dirs = (process.env.PATH ?? process.env.Path ?? '').split(path.delimiter).filter(Boolean);
  const exts = platform === 'win32' ? ['.exe', '.cmd', '.bat', '.com'] : [''];
  for (const d of dirs) for (const e of exts) {
    const f = path.join(d, cmd + e);
    try { if (fs.statSync(f).isFile()) return f; } catch { /* next */ }
  }
  return undefined;
}

/** Characters cmd.exe would read as something other than text. A path with one is refused rather than guessed at. */
const CMD_UNSAFE = /["%^&|<>\r\n]/;

const quote = (s: string): string => (/[\s]/.test(s) ? `"${s}"` : s);

function runFile(platform: NodeJS.Platform): AiEnv['run'] {
  return (file, args) => new Promise(resolve => {
    let f = file;
    let a = args;
    let opts: { timeout: number; windowsHide: boolean; windowsVerbatimArguments?: boolean; env: NodeJS.ProcessEnv } = { timeout: 30_000, windowsHide: true, env: { ...process.env, NO_COLOR: '1' } };
    if (platform === 'win32' && /\.(cmd|bat)$/i.test(file)) {
      const all = [file, ...args];
      const bad = all.find(x => CMD_UNSAFE.test(x));
      if (bad) { resolve({ ok: false, out: `A path has a character the Windows command line can't pass safely (${JSON.stringify(bad)}).` }); return; }
      f = process.env.ComSpec ?? 'cmd.exe';
      a = ['/d', '/s', '/c', `"${all.map(quote).join(' ')}"`];
      opts = { ...opts, windowsVerbatimArguments: true };
    }
    execFile(f, a, opts, (err, stdout, stderr) => resolve({ ok: !err, out: `${stdout}${stderr}`.trim().slice(0, 600) }));
  });
}

export function realAiEnv(): AiEnv {
  const platform = process.platform;
  const home = os.homedir();
  const appData = platform === 'win32' ? process.env.APPDATA ?? path.join(home, 'AppData', 'Roaming')
    : platform === 'darwin' ? path.join(home, 'Library', 'Application Support')
      : process.env.XDG_CONFIG_HOME ?? path.join(home, '.config');
  return {
    home, appData, platform,
    codexHome: process.env.CODEX_HOME ?? path.join(home, '.codex'),
    claudeDir: process.env.CLAUDE_CONFIG_DIR ?? home,
    node: process.execPath,
    script: mcpScript(),
    which: c => whichSync(c, platform),
    run: runFile(platform)
  };
}

interface Def {
  id: AiToolId;
  name: string;
  how: 'json' | 'cli';
  installed(e: AiEnv): boolean;
  file(e: AiEnv): string;
  /** The key the servers sit under in a JSON file. */
  key: 'mcpServers' | 'servers';
  /** An entry carries `type: "stdio"` (VS Code wants it). */
  typed?: boolean;
  /** The tool's command, for the ones registered through it. */
  cli?: string;
  restart: string | null;
}

const exists = (f: string): boolean => { try { return fs.existsSync(f); } catch { return false; } };

const DEFS: Def[] = [
  { id: 'claude-code', name: 'Claude Code', how: 'cli', cli: 'claude', key: 'mcpServers', installed: e => !!e.which('claude'), file: e => path.join(e.claudeDir, '.claude.json'), restart: 'Start a new Claude Code session to load it.' },
  { id: 'claude-desktop', name: 'Claude Desktop', how: 'json', key: 'mcpServers', installed: e => exists(path.join(e.appData, 'Claude')), file: e => path.join(e.appData, 'Claude', 'claude_desktop_config.json'), restart: 'Restart Claude Desktop to load it.' },
  { id: 'cursor', name: 'Cursor', how: 'json', key: 'mcpServers', installed: e => exists(path.join(e.home, '.cursor')), file: e => path.join(e.home, '.cursor', 'mcp.json'), restart: 'Restart Cursor, or switch Assay on under Settings → MCP.' },
  { id: 'windsurf', name: 'Windsurf', how: 'json', key: 'mcpServers', installed: e => exists(path.join(e.home, '.codeium', 'windsurf')), file: e => path.join(e.home, '.codeium', 'windsurf', 'mcp_config.json'), restart: 'Restart Windsurf to load it.' },
  { id: 'vscode', name: 'VS Code (Copilot)', how: 'json', key: 'servers', typed: true, installed: e => exists(path.join(e.appData, 'Code', 'User')), file: e => path.join(e.appData, 'Code', 'User', 'mcp.json'), restart: 'In Copilot Chat’s agent mode, the Assay tools appear under Tools.' },
  { id: 'codex', name: 'Codex', how: 'cli', cli: 'codex', key: 'mcpServers', installed: e => !!e.which('codex') || exists(e.codexHome), file: e => path.join(e.codexHome, 'config.toml'), restart: 'Start a new Codex session to load it.' },
  { id: 'gemini', name: 'Gemini CLI', how: 'cli', cli: 'gemini', key: 'mcpServers', installed: e => !!e.which('gemini') || exists(path.join(e.home, '.gemini')), file: e => path.join(e.home, '.gemini', 'settings.json'), restart: 'Start a new Gemini CLI session to load it.' }
];

export const AI_TOOL_IDS: AiToolId[] = DEFS.map(d => d.id);

/** JSON as VS Code writes it: a BOM, `//` and block comments, trailing commas, or an empty file. */
export function readJsonc(text: string): unknown {
  let out = '';
  let inStr = false;
  const s = text.replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      out += c;
      if (c === '\\') { out += s[++i] ?? ''; continue; }
      if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') { inStr = true; out += c; continue; }
    if (c === '/' && s[i + 1] === '/') { while (i < s.length && s[i] !== '\n') i++; out += '\n'; continue; }
    if (c === '/' && s[i + 1] === '*') { const end = s.indexOf('*/', i + 2); i = end < 0 ? s.length : end + 1; continue; }
    out += c;
  }
  const cleaned = out.replace(/,(\s*[}\]])/g, '$1');
  return cleaned.trim() === '' ? {} : JSON.parse(cleaned);
}

function readJsonFile(file: string): Record<string, unknown> | undefined {
  try {
    const v = readJsonc(fs.readFileSync(file, 'utf8'));
    return v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : undefined;
  } catch { return undefined; }
}

const sameFile = (a: string, b: string, platform: NodeJS.Platform): boolean => platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;

/** Whether a registered entry runs this Assay's server: its arguments hold the server's file, and its command is node. */
function entryCurrent(entry: unknown, e: AiEnv): boolean {
  if (!entry || typeof entry !== 'object' || !e.script) return false;
  const o = entry as { command?: unknown; args?: unknown };
  const args = Array.isArray(o.args) ? o.args.map(String) : [];
  const runs = args.some(a => sameFile(path.resolve(a), e.script as string, e.platform));
  const cmd = typeof o.command === 'string' ? o.command : '';
  return runs && (/^node(\.exe)?$/i.test(cmd) || exists(cmd));
}

/** What a tool's file says about Assay: not registered, registered, and whether it is the Assay running now. */
function state(def: Def, e: AiEnv): { connected: boolean; current: boolean } {
  const file = def.file(e);
  if (def.id === 'codex') {
    let t = '';
    try { t = fs.readFileSync(file, 'utf8'); } catch { return { connected: false, current: false }; }
    const m = new RegExp(`^\\[mcp_servers\\.${SERVER_NAME}\\]\\s*$([\\s\\S]*?)(?=^\\[|(?![\\s\\S]))`, 'm').exec(t);
    if (!m) return { connected: false, current: false };
    const body = m[1].replace(/\\\\/g, '\\');
    const cur = !!e.script && (e.platform === 'win32' ? body.toLowerCase().includes(e.script.toLowerCase()) : body.includes(e.script));
    return { connected: true, current: cur };
  }
  const json = readJsonFile(file);
  const servers = json?.[def.key];
  const entry = servers && typeof servers === 'object' ? (servers as Record<string, unknown>)[SERVER_NAME] : undefined;
  if (!entry || typeof entry !== 'object') return { connected: false, current: false };
  return { connected: true, current: entryCurrent(entry, e) };
}

export function listAiTools(e: AiEnv = realAiEnv()): AiTool[] {
  return DEFS.map(d => {
    const installed = d.installed(e);
    const s = installed ? state(d, e) : { connected: false, current: false };
    return { id: d.id, name: d.name, installed, connected: s.connected, current: s.current, file: d.file(e), restart: d.restart };
  });
}

/** Replace a file the way an editor's save would: a temporary file next to it, the old mode kept, then a rename. Windows line ends are kept. */
function replaceFile(file: string, data: string): void {
  let mode = 0o644;
  let crlf = false;
  try { mode = fs.statSync(file).mode & 0o777; crlf = fs.readFileSync(file, 'utf8').includes('\r\n'); } catch { /* a new file */ }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.assay-${process.pid}.tmp`;
  fs.writeFileSync(tmp, crlf ? data.replace(/\r?\n/g, '\r\n') : data, { mode });
  fs.renameSync(tmp, file);
}

function backupOnce(file: string): void {
  const b = `${file}.assay-backup`;
  if (exists(file) && !exists(b)) fs.copyFileSync(file, b);
}

function entryFor(def: Def, e: AiEnv): Record<string, unknown> {
  return { ...(def.typed ? { type: 'stdio' } : {}), command: e.node, args: [e.script] };
}

function editJson(def: Def, e: AiEnv, change: (servers: Record<string, unknown>) => void): void {
  const file = def.file(e);
  let root: Record<string, unknown> = {};
  if (exists(file)) {
    const raw = fs.readFileSync(file, 'utf8');
    try {
      const v = readJsonc(raw);
      if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('not an object');
      root = v as Record<string, unknown>;
    } catch {
      throw new Error(`${file} isn’t valid JSON, so Assay left it alone. Fix it, or add the server by hand.`);
    }
  }
  const cur = root[def.key];
  const servers = cur && typeof cur === 'object' && !Array.isArray(cur) ? { ...(cur as Record<string, unknown>) } : {};
  change(servers);
  backupOnce(file);
  replaceFile(file, `${JSON.stringify({ ...root, [def.key]: servers }, null, 2)}\n`);
}

/** The words to give the tool's own command. Fixed, apart from two paths. */
function cliAdd(def: Def, e: AiEnv): string[] {
  const server = e.script as string;
  if (def.id === 'claude-code') return ['mcp', 'add', '-s', 'user', SERVER_NAME, '--', e.node, server];
  if (def.id === 'codex') return ['mcp', 'add', SERVER_NAME, '--', e.node, server];
  return ['mcp', 'add', '-s', 'user', SERVER_NAME, e.node, server];
}

function cliRemove(def: Def): string[] {
  if (def.id === 'claude-code') return ['mcp', 'remove', '-s', 'user', SERVER_NAME];
  if (def.id === 'codex') return ['mcp', 'remove', SERVER_NAME];
  return ['mcp', 'remove', '-s', 'user', SERVER_NAME];
}

async function connectOne(def: Def, e: AiEnv): Promise<AiResult> {
  const base = { id: def.id, name: def.name };
  if (!e.script) return { ...base, ok: false, message: 'The MCP server isn’t built (packages/mcp/dist is missing). Run npm run build.' };
  const s = state(def, e);
  if (s.connected && s.current) return { ...base, ok: true, message: 'Already connected.' };
  try {
    if (def.how === 'json') {
      editJson(def, e, servers => { servers[SERVER_NAME] = entryFor(def, e); });
      return { ...base, ok: true, message: `${s.connected ? 'Updated' : 'Connected'}. ${def.restart ?? ''}`.trim() };
    }
    const exe = e.which(def.cli as string);
    if (!exe) return { ...base, ok: false, message: `${def.name}’s command (${def.cli}) isn’t on the PATH.` };
    if (s.connected) await e.run(exe, cliRemove(def));
    const r = await e.run(exe, cliAdd(def, e));
    if (!r.ok) return { ...base, ok: false, message: `${def.cli} said: ${r.out || 'no answer'}` };
    return { ...base, ok: true, message: `${s.connected ? 'Updated' : 'Connected'}. ${def.restart ?? ''}`.trim() };
  } catch (err) {
    return { ...base, ok: false, message: err instanceof Error ? err.message : String(err) };
  }
}

async function disconnectOne(def: Def, e: AiEnv): Promise<AiResult> {
  const base = { id: def.id, name: def.name };
  if (!state(def, e).connected) return { ...base, ok: true, message: 'Wasn’t connected.' };
  try {
    if (def.how === 'json') {
      editJson(def, e, servers => { delete servers[SERVER_NAME]; });
      return { ...base, ok: true, message: `Disconnected. Restart ${def.name.replace(/ \(.*\)/, '')} to unload it.` };
    }
    const exe = e.which(def.cli as string);
    if (!exe) return { ...base, ok: false, message: `${def.name}’s command (${def.cli}) isn’t on the PATH.` };
    const r = await e.run(exe, cliRemove(def));
    return r.ok ? { ...base, ok: true, message: 'Disconnected.' } : { ...base, ok: false, message: `${def.cli} said: ${r.out || 'no answer'}` };
  } catch (err) {
    return { ...base, ok: false, message: err instanceof Error ? err.message : String(err) };
  }
}

function pick(ids: AiToolId[] | undefined, e: AiEnv, installedOnly: boolean): Def[] {
  const want = ids && ids.length ? DEFS.filter(d => ids.includes(d.id)) : DEFS;
  return installedOnly ? want.filter(d => d.installed(e)) : want;
}

/** Connect Assay to the given tools (all the installed ones when none are named). A tool that isn't installed is reported, not written to. */
export async function connectAiTools(ids?: AiToolId[], e: AiEnv = realAiEnv()): Promise<AiResult[]> {
  const out: AiResult[] = [];
  for (const d of pick(ids, e, !(ids && ids.length))) {
    out.push(d.installed(e) ? await connectOne(d, e) : { id: d.id, name: d.name, ok: false, message: 'Not found on this computer.' });
  }
  return out;
}

/** Take Assay out of the given tools (all of them when none are named). Only the `assay` entry goes. */
export async function disconnectAiTools(ids?: AiToolId[], e: AiEnv = realAiEnv()): Promise<AiResult[]> {
  const out: AiResult[] = [];
  for (const d of pick(ids, e, false)) {
    if (!d.installed(e) && !state(d, e).connected) continue;
    out.push(await disconnectOne(d, e));
  }
  return out;
}

export function parseAiToolId(s: string): AiToolId | undefined {
  const v = s.toLowerCase().replace(/[\s_]+/g, '-');
  const alias: Record<string, AiToolId> = { claude: 'claude-code', code: 'vscode', copilot: 'vscode', 'vs-code': 'vscode', 'gemini-cli': 'gemini' };
  const id = Object.hasOwn(alias, v) ? alias[v] : v;
  return AI_TOOL_IDS.includes(id as AiToolId) ? id as AiToolId : undefined;
}
