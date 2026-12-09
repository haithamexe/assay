import { repoRoot } from '@assay/core';
import { ELECTRON_VERSION, appLauncher, appReady, appStartsAtSignIn, canWriteShortcuts, ensureDashboard, findDashboard, installElectron, lastRepo, openAssayApp, removeApp, setAppStartup, setStartupChoice, settleAppStartup, settleElectron, stopDashboard } from '@assay/web';
import { bold, dim, green, red, yellow } from './format.js';

/** `assay app`: Assay in a window of its own. The flags are the CLI's own (index.ts parses them). */
export interface AppArgs {
  flags: Record<string, string | true>;
  /** The folder to open, from --repo, else undefined. */
  repo?: string;
  /** Opens a file or an address with the system. */
  open: (target: string) => void;
}

export const APP_HELP = `${bold('assay app')}  Assay in a window of its own

  assay app                  open Assay on this repository (the first time it gets the app ready: Electron ${ELECTRON_VERSION.split('.')[0]}, a 100 MB download, once)
  assay app --repo <dir>     open it on another repository
  assay app --browser        open the dashboard in your browser instead, this once
  assay app --startup        open Assay on your taskbar when you sign in (the first assay app turns this on)
  assay app --no-startup     stop opening it when you sign in
  assay app --stop           stop the dashboard now
  assay app --remove         remove the app and its sign-in entries (Electron goes with it)

The window shows the dashboard from this computer only. Closing the window stops the dashboard it started.
Opened from the Start menu or at sign-in, it shows the repository you last ran assay app in.`;

export async function runApp(a: AppArgs): Promise<void> {
  const note = (m: string): void => console.log(dim(`  ${m}`));
  if (a.flags.help) { console.log(APP_HELP); return; }
  if (a.flags.stop) {
    console.log(await stopDashboard() ? `${green('✓')} The dashboard is stopped.` : dim('No dashboard is running.'));
    return;
  }
  if (a.flags.remove) {
    await stopDashboard();
    const r = removeApp();
    console.log(r.ok ? `${green('✓')} ${r.message}` : `${red('✗')} ${r.message}`);
    if (!r.ok) process.exitCode = 1;
    return;
  }
  if (a.flags.startup === true || a.flags['no-startup'] === true) {
    const on = a.flags['no-startup'] !== true;
    if (!canWriteShortcuts()) {
      console.log(`${red('✗')} ASSAY_HOME is set, and a sign-in entry can't carry it, so Assay won't add one. Unset it to use your everyday ~/.assay.`);
      process.exitCode = 1;
      return;
    }
    let launcher = appLauncher();
    if (on && !launcher) {
      console.log(`Getting the Assay app ready first: Electron ${ELECTRON_VERSION}, a 100 MB download, once.`);
      const r = await installElectron({ onLine: note });
      if (!r.ok) { console.log(`${red('✗')} ${r.message}`); process.exitCode = 1; return; }
      await settleElectron();
      launcher = appLauncher();
    }
    const r = setAppStartup(on, launcher);
    console.log(r.ok ? `${green('✓')} ${r.message}` : `${red('✗')} ${r.message}`);
    if (r.ok) setStartupChoice(on && appStartsAtSignIn());
    else process.exitCode = 1;
    return;
  }

  let root: string;
  try { root = repoRoot(a.repo ?? process.cwd()); } catch (err) {
    const last = a.repo ? undefined : lastRepo();
    if (!last) throw err;
    root = last;
  }
  if (a.flags.browser) {
    const d = await ensureDashboard(root, 'cli');
    console.log(`${green('✓')} The dashboard is running for ${dim(d.repo)}. ${dim('assay dashboard --stop ends it.')}`);
    a.open(d.url);
    return;
  }
  if (!appReady()) console.log(`Getting the Assay app ready: Electron ${ELECTRON_VERSION}, a 100 MB download, once. ${dim('It goes in ~/.assay/app.')}`);
  try {
    const r = await openAssayApp(root, { install: 'wait', onLine: note });
    console.log(`${green('✓')} Assay is open in its own window, on ${dim(root)}.`);
    if (r.message) console.log(`${yellow('·')} ${r.message} ${dim('assay app tries again next time.')}`);
    const first = settleAppStartup();
    if (first) console.log(`${first} ${dim('assay app --no-startup turns that off.')}`);
  } catch (err) {
    const url = (err as { dashboardUrl?: string }).dashboardUrl ?? (await findDashboard())?.url;
    console.log(`${yellow('·')} Couldn't open the app: ${err instanceof Error ? err.message : String(err)}`);
    if (url) { console.log(dim('Opened the dashboard in your browser instead.')); a.open(url); }
  }
}
