import fs from 'node:fs';
import { assayPath } from '../config.js';

/**
 * A record of each call an AI tool makes to Assay's MCP server, so the dashboard can say "last call 3 minutes ago, from claude-code"
 * instead of only "registered". Only the tool's name, who called, how long it took and whether it failed: never an argument, a
 * path or an answer. One small file under the state folder, trimmed when it grows.
 */

export interface McpCall { at: string; tool: string; client: string; ms: number; ok: boolean }
export interface McpActivity {
  /** The newest call, or null if none was ever made. */
  last: McpCall | null;
  /** Calls in the last 24 hours. */
  today: number;
  /** The newest few, newest first. */
  recent: McpCall[];
  /** The newest call of each client (claude-code, cursor-vscode, …). */
  byClient: Record<string, McpCall>;
}

const file = (): string => assayPath('mcp-calls.jsonl');
const MAX_BYTES = 128 * 1024;
const KEEP = 300;

/** A client's name as it introduces itself, kept to plain characters. */
const plain = (s: string): string => s.replace(/[^\w.@-]/g, '').slice(0, 40) || 'unknown';

export function recordCall(tool: string, client: string | undefined, ms: number, ok: boolean): void {
  try {
    const f = file();
    fs.mkdirSync(assayPath(), { recursive: true });
    fs.appendFileSync(f, `${JSON.stringify({ at: new Date().toISOString(), tool: plain(tool), client: plain(client ?? ''), ms: Math.round(ms), ok } satisfies McpCall)}\n`, { mode: 0o600 });
    if (fs.statSync(f).size > MAX_BYTES) {
      const lines = fs.readFileSync(f, 'utf8').split('\n').filter(Boolean);
      fs.writeFileSync(f, `${lines.slice(-KEEP).join('\n')}\n`, { mode: 0o600 });
    }
  } catch { /* a log that can't be written must never break a tool call */ }
}

export function mcpActivity(now = Date.now()): McpActivity {
  let lines: string[] = [];
  try { lines = fs.readFileSync(file(), 'utf8').split('\n').filter(Boolean); } catch { /* none yet */ }
  const calls: McpCall[] = [];
  for (const l of lines) {
    try {
      const c = JSON.parse(l) as McpCall;
      if (typeof c.at === 'string' && typeof c.tool === 'string' && Number.isFinite(Date.parse(c.at))) calls.push({ at: c.at, tool: c.tool, client: typeof c.client === 'string' ? c.client : 'unknown', ms: Number(c.ms) || 0, ok: c.ok !== false });
    } catch { /* a torn line */ }
  }
  const byClient: Record<string, McpCall> = {};
  for (const c of calls) byClient[c.client] = c;
  return {
    last: calls.at(-1) ?? null,
    today: calls.filter(c => now - Date.parse(c.at) < 24 * 3600_000).length,
    recent: calls.slice(-8).reverse(),
    byClient
  };
}

/** "3 minutes ago", for a time in the past. */
export function ago(iso: string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 10) return 'just now';
  if (s < 60) return `${s} seconds ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} minute${m === 1 ? '' : 's'} ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} hour${h === 1 ? '' : 's'} ago`;
  return `${Math.round(h / 24)} days ago`;
}
