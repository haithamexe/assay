/** Run in the background (app.ts, updateAppInBackground): installs the pinned Electron next to any running one, then names it and moves `current`. */
import { settleElectron } from './app.js';
import { installElectron } from './appshell.js';

const r = await installElectron();
if (r.ok) await settleElectron();
else process.exitCode = 1;
