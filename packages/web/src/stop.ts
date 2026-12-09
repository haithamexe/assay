/** Run by the app's window when it closes: stops the dashboard the app started (one started at a terminal stays). */
import { stopAppDashboard } from './background.js';

await stopAppDashboard();
