import fs from 'node:fs';
import path from 'node:path';
import { assayPath, sha, writeFileAtomic } from '../config.js';
import { repoKey, repoRoot } from '../git.js';
import type { AttackReport } from '../attack/attack.js';
import type { TestReport } from '../proof/testrun.js';
import type { TryReport } from '../upgrade/try.js';

/*
 * Kept runs of the checks (D68): the last 30 test, attack and try runs per project under ~/.assay/runs/<kind>/<project>, each
 * compared with the newest run before it, so a screen can say what is new, what was already there and what is gone.
 * Gremlins (D66) and checkups (D60) keep their own, in their own folders. A run is kept after it has finished; nothing here runs anything.
 */

export type KeptKind = 'test' | 'attack' | 'try';
export interface KeptMap { test: TestReport; attack: AttackReport; try: TryReport }

const PREFIX: Record<KeptKind, string> = { test: 'te', attack: 'at', try: 'tr' };
const SCHEMA: Record<KeptKind, string> = { test: 'assay.test/', attack: 'assay.attack/', try: 'assay.try/' };
export const KEPT_KINDS: KeptKind[] = ['test', 'attack', 'try'];
export const KEEP = 30;

const idRe = (kind: KeptKind): RegExp => new RegExp('^' + PREFIX[kind] + '-[0-9]{14}-[0-9a-f]{6}$');
const folder = (kind: KeptKind, repo: string): string => assayPath('runs', kind, repoKey(repo));

export function isKeptKind(v: unknown): v is KeptKind { return typeof v === 'string' && (KEPT_KINDS as string[]).includes(v); }
export function isKeptId(kind: KeptKind, id: unknown): boolean { return typeof id === 'string' && idRe(kind).test(id); }

export function newKeptId(kind: KeptKind, repo: string, commit: string): string {
  const d = new Date();
  const p = (n: number): string => String(n).padStart(2, '0');
  const stamp = `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`;
  return `${PREFIX[kind]}-${stamp}-${sha(`${kind}\0${repo}\0${commit}\0${d.toISOString()}\0${Math.random()}`, 6)}`;
}

/** The runs kept for a project, newest first. A file that isn't a run of this kind is skipped. */
export function listKept<K extends KeptKind>(kind: K, repo: string): Array<KeptMap[K]> {
  const dir = folder(kind, repoRoot(repo));
  let names: string[] = [];
  try { names = fs.readdirSync(dir).filter(n => isKeptId(kind, n.replace(/\.json$/, ''))); } catch { return []; }
  const out: Array<KeptMap[K]> = [];
  for (const n of names) {
    try {
      const r = JSON.parse(fs.readFileSync(path.join(dir, n), 'utf8')) as KeptMap[K];
      if (typeof r.schema === 'string' && r.schema.startsWith(SCHEMA[kind]) && isKeptId(kind, r.id)) out.push(r);
    } catch { /* a broken file is only a run fewer */ }
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || String(b.id).localeCompare(String(a.id)));
}

/** A kept run by its id, or by the start of it when only one matches. */
export function loadKept<K extends KeptKind>(kind: K, repo: string, id: string): KeptMap[K] | null {
  const all = listKept(kind, repo);
  const exact = all.find(r => r.id === id);
  if (exact) return exact;
  if (typeof id !== 'string' || id.length < 6) return null;
  const some = all.filter(r => (r.id ?? '').startsWith(id));
  return some.length === 1 ? some[0] : null;
}

function write(kind: KeptKind, r: KeptMap[KeptKind]): void {
  const dir = folder(kind, repoRoot(r.repo));
  writeFileAtomic(path.join(dir, `${r.id}.json`), JSON.stringify(r));
  for (const old of listKept(kind, r.repo).slice(KEEP)) { try { fs.rmSync(path.join(dir, `${old.id}.json`), { force: true }); } catch { /* pruned next time */ } }
}

// ---- comparisons: each marks what the report holds against the newest earlier run, and says which run that was

const testKey = (f: { name: string; file?: string }): string => `${f.name}\0${f.file ?? ''}`;

/** A failing test is first (no earlier run), new, or already failing before; tests that failed last time and pass now are listed as fixed. */
export function compareTest(r: TestReport): void {
  if (r.passed === null) { r.previous = null; return; }
  const prev = listKept('test', r.repo).find(p => p.where === r.where && p.passed !== null);
  if (!prev) { for (const f of r.failures) f.since = 'first'; r.previous = null; r.fixed = []; return; }
  const had = new Set(prev.failures.map(testKey));
  const has = new Set(r.failures.map(testKey));
  for (const f of r.failures) f.since = had.has(testKey(f)) ? 'before' : 'new';
  r.previous = { id: prev.id!, createdAt: prev.createdAt, commit: prev.commit, passed: prev.passed, failed: prev.failed, secs: prev.secs, ...(prev.coverage ? { coverage: prev.coverage.lines } : {}) };
  r.fixed = prev.failures.filter(f => !has.has(testKey(f))).map(f => ({ name: f.name, ...(f.file ? { file: f.file } : {}) })).slice(0, 50);
}

/** A finding is first, new or already there against the newest run on the same address; what the last run had and this one didn't meet is gone. */
export function compareAttack(r: AttackReport): void {
  const prev = listKept('attack', r.repo).find(p => p.url === r.url);
  if (!prev) { for (const f of r.findings) f.since = 'first'; r.previous = null; r.gone = []; return; }
  const had = new Set(prev.findings.map(f => f.id));
  const has = new Set(r.findings.map(f => f.id));
  for (const f of r.findings) f.since = had.has(f.id) ? 'before' : 'new';
  r.previous = { id: prev.id!, createdAt: prev.createdAt, commit: prev.commit, writes: prev.writes, findings: prev.findings.length };
  r.gone = prev.findings.filter(f => !has.has(f.id)).map(f => ({ id: f.id, check: f.check, title: f.title })).slice(0, 50);
}

/** What the newest earlier try of the same package said, so a screen can show whether a newer version fares better. */
export function compareTry(r: TryReport): void {
  const prev = listKept('try', r.repo).find(p => p.target.name === r.target.name);
  r.previous = prev ? { id: prev.id!, createdAt: prev.createdAt, commit: prev.commit, from: prev.target.from ?? null, to: prev.target.to, verdict: prev.verdict } : null;
}

/** Gives a finished run its id, marks it against the one before and keeps it (unless `save` is false). Returns the same report. */
export function finishKept<K extends KeptKind>(kind: K, report: KeptMap[K], save: boolean | undefined): KeptMap[K] {
  const r = report as KeptMap[KeptKind];
  // A run that never started (no test command found, say) says nothing a screen could use.
  if (kind === 'test' && (r as TestReport).passed === null) return report;
  r.id = newKeptId(kind, r.repo, r.commit);
  if (kind === 'test') compareTest(r as TestReport);
  else if (kind === 'attack') compareAttack(r as AttackReport);
  else compareTry(r as TryReport);
  if (save !== false) { try { write(kind, r); } catch { /* a run that can't be kept is still a run */ } }
  return report;
}
