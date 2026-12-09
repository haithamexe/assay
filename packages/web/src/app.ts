import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assayPath, repoRoot, writeFileAtomic } from '@assay/core';
import { appHome, appReady, electronInstalling, findElectron, installElectron, linkedProgram, nameAppProgram, pointCurrentAt, pruneElectrons, setAppStartup, writeAppLauncherEntry } from './appshell.js';
import type { ShortcutLaunch } from './shortcuts.js';
import { icnsFile, icoFile, markPng } from './icons.js';
import { ensureDashboard } from './background.js';

/**
 * Opening the Assay app: the dashboard in a window of its own, run by the Electron Assay installs in
 * ~/.assay/app (appshell.ts). The window's code is web/shell/main.js. Until Electron is there, or when it
 * can't be installed, the dashboard opens in your browser instead (the CLI does that).
 */

/** The folder Electron runs: web/shell, with its package.json and main.js. */
export function appShellDir(): string {
  return fileURLToPath(new URL('../shell', import.meta.url));
}

function entry(name: string): string {
  return fileURLToPath(new URL(`./${name}`, import.meta.url));
}

/** Node's real path: version managers hand out per-shell links that don't last. */
function realNode(): string {
  try { return fs.realpathSync.native(process.execPath); } catch { return process.execPath; }
}

/** Assay's mark as the app's icon: the .ico with every size on Windows, the .icns on macOS, a large PNG elsewhere. Written again only when missing. */
export function appIcon(platform: NodeJS.Platform = process.platform): string {
  const dir = path.join(appHome(), 'icons');
  const file = path.join(dir, platform === 'win32' ? 'assay.ico' : platform === 'darwin' ? 'assay.icns' : 'assay-256.png');
  if (!fs.existsSync(file)) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, platform === 'win32' ? icoFile([16, 24, 32, 48, 64, 128, 256]) : platform === 'darwin' ? icnsFile() : markPng(256));
  }
  return file;
}

/** The window's and shortcuts' icon: the .ico on Windows, the PNG elsewhere (macOS takes the Dock's from the bundle). */
function windowIcon(): string {
  return appIcon(process.platform === 'win32' ? 'win32' : 'linux');
}

/**
 * Sign-in entries and launchers can't carry ASSAY_HOME, so with it set (tests, demos) Assay writes none:
 * one would open the app on the everyday ~/.assay instead.
 */
export function canWriteShortcuts(): boolean {
  return !process.env.ASSAY_HOME;
}

// ------------------------------------------------------------ the repository the app shows

const stateFile = (): string => path.join(appHome(), 'state.json');

/** The app shows one repository at a time: the last one `assay app` was run in. Opened from the Start menu or at sign-in, it shows that one again. */
export function rememberRepo(repo: string): void {
  fs.mkdirSync(appHome(), { recursive: true });
  writeFileAtomic(stateFile(), JSON.stringify({ repo: repoRoot(repo) }, null, 1) + '\n');
}

export function lastRepo(): string | undefined {
  try {
    const repo = (JSON.parse(fs.readFileSync(stateFile(), 'utf8')) as { repo?: unknown }).repo;
    return typeof repo === 'string' && fs.existsSync(repo) ? repo : undefined;
  } catch { return undefined; }
}

/**
 * What the window needs to start the dashboard by itself, when it's opened from the Start menu or at
 * sign-in: Assay's node, and the icon. Written each time the app opens, so it follows updates.
 */
export function writeAppLaunch(): void {
  fs.mkdirSync(appHome(), { recursive: true });
  writeFileAtomic(path.join(appHome(), 'launch.json'), JSON.stringify({ node: realNode(), icon: windowIcon() }, null, 2) + '\n');
}

/** What a shortcut or sign-in entry starts to open the app: the program through `current`, with the shell folder. Undefined until Electron is installed. */
export function appLauncher(): ShortcutLaunch | undefined {
  const electron = findElectron();
  return electron ? { command: linkedProgram(electron), args: [appShellDir()], icon: windowIcon() } : undefined;
}

function launch(program: string): Promise<void> {
  writeAppLaunch();
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.NODE_OPTIONS;
  return new Promise((resolve, reject) => {
    const child = spawn(program, [appShellDir()], { detached: true, stdio: 'ignore', windowsHide: false, env });
    child.once('error', reject);
    child.once('spawn', () => { child.unref(); resolve(); });
  });
}

/** Installs (or updates) Electron in a process of its own, unless one is at it already. The running app isn't touched. */
export function updateAppInBackground(): boolean {
  if (appReady() || electronInstalling()) return false;
  const child = spawn(realNode(), [entry('appinstall.js')], { detached: true, stdio: 'ignore', windowsHide: true });
  child.once('error', () => undefined);
  child.unref();
  return true;
}

/** After an install: Assay's name and icon on the program, `current` pointed at it, and the versions nothing uses any more removed. A naming failure only leaves Electron's name. */
export async function settleElectron(): Promise<{ message?: string }> {
  const electron = findElectron();
  if (!electron) return { message: "Electron isn't installed." };
  const named = await nameAppProgram(appIcon(), electron).catch((err: Error) => ({ ok: false, changed: false, message: err.message }));
  const now = findElectron() ?? electron;
  pointCurrentAt(now);
  pruneElectrons();
  return { message: named.ok ? undefined : named.message };
}

export interface AppOpen {
  /** Electron is being installed or updated in the background, for next time. */
  installing?: boolean;
  /** What went wrong on the way, when something did (the install, the naming). */
  message?: string;
  /** The dashboard behind the window, and whether it was started for this. */
  dashboardUrl: string;
}

/**
 * Opens the app on `repo`: starts the dashboard for it in the background (or finds it), gets Electron
 * ready (`install: "wait"` waits for it, in a terminal; "no" only opens what is there), and starts the window.
 * Throws when there is no Electron and it can't be installed: the caller opens the browser instead.
 */
export async function openAssayApp(repo: string, options: { install?: 'wait' | 'no'; onLine?: (line: string) => void } = {}): Promise<AppOpen> {
  rememberRepo(repo);
  const dash = await ensureDashboard(repo, 'app');
  let message: string | undefined;
  if (!appReady() && options.install === 'wait') {
    const r = await installElectron({ onLine: options.onLine });
    if (!r.ok) message = r.message;
  }
  const electron = findElectron();
  if (!electron) throw Object.assign(new Error(message ?? "The Assay app isn't installed."), { dashboardUrl: dash.url });
  message = (await settleElectron()).message ?? message;
  await launch(linkedProgram(findElectron() ?? electron));
  return { message, dashboardUrl: dash.url };
}

/**
 * Called after the app opens: the first time, it sets the app to open when you sign in and says how to
 * undo it; after that it keeps the entry's paths up to date. On Linux it also writes the launcher entry.
 * Returns what to tell the user the first time, if anything.
 */
export function settleAppStartup(): string | undefined {
  if (!canWriteShortcuts()) return undefined;
  const launcher = appLauncher();
  if (!launcher) return undefined;
  writeAppLauncherEntry(launcher);
  const prefs = readPrefs();
  if (prefs.startup === undefined) {
    const r = setAppStartup(true, launcher);
    writePrefs({ ...prefs, startup: r.ok });
    return r.ok ? r.message : undefined;
  }
  if (prefs.startup) setAppStartup(true, launcher);
  return undefined;
}

/** The person's choice about opening at sign-in (`assay app --startup` or `--no-startup`), kept so a later `assay app` doesn't undo it. */
export function setStartupChoice(on: boolean): void {
  writePrefs({ ...readPrefs(), startup: on });
}

interface Prefs { startup?: boolean }
const prefsFile = (): string => assayPath('app', 'prefs.json');
function readPrefs(): Prefs {
  try { const v = JSON.parse(fs.readFileSync(prefsFile(), 'utf8')) as Prefs; return { startup: typeof v.startup === 'boolean' ? v.startup : undefined }; } catch { return {}; }
}
function writePrefs(p: Prefs): void {
  fs.mkdirSync(path.dirname(prefsFile()), { recursive: true });
  writeFileAtomic(prefsFile(), JSON.stringify(p) + '\n');
}
