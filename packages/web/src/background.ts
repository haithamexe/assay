import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assayPath, repoRoot, writeFileAtomic } from '@assay/core';

/**
 * The dashboard running by itself, with no terminal: what the app's window shows, and what
 * `assay dashboard --background` starts. One at a time, for one repository. It writes
 * ~/.assay/dashboard.json (mode 0600) when it listens: its address with the key in it, its process id,
 * the repository and the version. Whoever wants it asks (`ensureDashboard`) and gets the running one, or
 * a new one if none runs, if it shows another repository, or if it comes from an older Assay.
 */

export interface DashboardInfo {
  pid: number;
  /** The address that signs a page in: it has this run's key in it. */
  url: string;
  origin: string;
  port: number;
  repo: string;
  version: string;
  startedAt: string;
  /** Who started it: the app (its window stops it again when it closes) or someone at a terminal (`assay dashboard --background`). */
  by: 'app' | 'cli';
}

export const infoFile = (): string => assayPath('dashboard.json');

const here = path.dirname(fileURLToPath(import.meta.url));

/** This Assay's version, from the package the dashboard ships in. */
export function assayVersion(): string {
  try { return (JSON.parse(fs.readFileSync(path.resolve(here, '..', 'package.json'), 'utf8')) as { version?: string }).version ?? '0.0.0'; } catch { return '0.0.0'; }
}

export function alive(pid: number): boolean {
  try { process.kill(pid, 0); return true; } catch (err) { return (err as NodeJS.ErrnoException).code === 'EPERM'; }
}

export function writeInfo(info: DashboardInfo): void { writeFileAtomic(infoFile(), JSON.stringify(info, null, 1) + '\n'); }

/** What dashboard.json says, if it is well formed. Not whether it still runs. */
export function readInfo(): DashboardInfo | undefined {
  try {
    const v = JSON.parse(fs.readFileSync(infoFile(), 'utf8')) as Partial<DashboardInfo>;
    if (typeof v.pid !== 'number' || typeof v.url !== 'string' || typeof v.origin !== 'string' || typeof v.port !== 'number' || typeof v.repo !== 'string') return undefined;
    return { pid: v.pid, url: v.url, origin: v.origin, port: v.port, repo: v.repo, version: typeof v.version === 'string' ? v.version : '0.0.0', startedAt: typeof v.startedAt === 'string' ? v.startedAt : '', by: v.by === 'app' ? 'app' : 'cli' };
  } catch { return undefined; }
}

/** Something answers on the dashboard's port (any answer: without its key the page says so, which proves it is there). */
function answers(port: number): Promise<boolean> {
  return new Promise(resolve => {
    const req = http.request({ host: '127.0.0.1', port, path: '/favicon.ico', method: 'GET', timeout: 1500 }, res => { res.resume(); resolve(true); });
    req.once('timeout', () => { req.destroy(); resolve(false); });
    req.once('error', () => resolve(false));
    req.end();
  });
}

/** The dashboard that is running now, if there is one: its process is alive and its port answers. A dead one's file is removed. */
export async function findDashboard(): Promise<DashboardInfo | undefined> {
  const info = readInfo();
  if (!info) return undefined;
  if (alive(info.pid) && await answers(info.port)) return info;
  if (!alive(info.pid)) fs.rmSync(infoFile(), { force: true });
  return undefined;
}

/** Ends a process and what it started: `taskkill /T` on Windows, a signal (the dashboard closes its jobs on it) elsewhere. */
export function killPid(pid: number): void {
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
  else { try { process.kill(pid, 'SIGTERM'); } catch { /* already gone */ } }
}

/** Stops the background dashboard. Returns false when none was running. A job in progress stops with it. */
export async function stopDashboard(): Promise<boolean> {
  const info = readInfo();
  if (!info) return false;
  const was = alive(info.pid);
  if (was) {
    killPid(info.pid);
    const until = Date.now() + 5000;
    while (alive(info.pid) && Date.now() < until) await new Promise(r => setTimeout(r, 100));
  }
  fs.rmSync(infoFile(), { force: true });
  return was;
}

export interface Ensured extends DashboardInfo {
  /** A dashboard for another repository or from an older Assay was stopped to start this one. */
  replaced?: { repo: string; version: string };
  /** It was already running. */
  reused: boolean;
}

/**
 * The running dashboard for `repo`, started in the background when there isn't one. One that shows another
 * repository, or runs an older Assay (after an update), is stopped and replaced.
 */
export async function ensureDashboard(repo: string, by: 'app' | 'cli' = 'cli'): Promise<Ensured> {
  const root = repoRoot(repo);
  const have = await findDashboard();
  let replaced: Ensured['replaced'];
  if (have) {
    if (have.repo === root && have.version === assayVersion()) return { ...have, reused: true };
    replaced = { repo: have.repo, version: have.version };
    await stopDashboard();
  }
  const entry = path.join(here, 'serve.js');
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.NODE_OPTIONS;
  const child = spawn(process.execPath, [entry, `--repo=${root}`, `--by=${by}`], { detached: true, stdio: 'ignore', windowsHide: true, env });
  child.unref();
  const pid = child.pid;
  const until = Date.now() + 20_000;
  let spawnError: string | undefined;
  child.once('error', err => { spawnError = err.message; });
  while (Date.now() < until) {
    const info = readInfo();
    if (info && info.pid === pid) return { ...info, replaced, reused: false };
    if (spawnError) break;
    if (pid !== undefined && !alive(pid)) break;
    await new Promise(r => setTimeout(r, 100));
  }
  throw new Error(spawnError ? `Couldn't start the dashboard: ${spawnError}` : "The dashboard didn't start. Run assay dashboard in a terminal to see why.");
}

/** Stops the background dashboard only if the app started it: what closing the app's window does. One started at a terminal stays. */
export async function stopAppDashboard(): Promise<boolean> {
  return readInfo()?.by === 'app' ? stopDashboard() : false;
}
