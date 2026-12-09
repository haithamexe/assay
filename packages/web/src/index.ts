export { startDashboard } from './server.js';
export type { Dashboard, DashboardOptions } from './server.js';
export { ensureDashboard, findDashboard, stopDashboard, stopAppDashboard, readInfo, assayVersion } from './background.js';
export type { DashboardInfo, Ensured } from './background.js';
export { openAssayApp, rememberRepo, lastRepo, appIcon, appLauncher, canWriteShortcuts, settleAppStartup, settleElectron, setStartupChoice } from './app.js';
export { ELECTRON_VERSION, appReady, appStartsAtSignIn, findElectron, installElectron, removeApp, setAppStartup } from './appshell.js';
