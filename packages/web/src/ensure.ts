/**
 * Run by the app's window (web/shell/main.js) with Assay's own node, when it was opened from the Start
 * menu or at sign-in: finds the dashboard for the repository the app last showed, starting it in the
 * background when it isn't running, and prints its address as one JSON line. Also starts an Electron
 * update when this Assay pins a newer one. The address has the dashboard's key in it, so it goes to the
 * window over this pipe and nowhere else.
 */
import { lastRepo, updateAppInBackground } from './app.js';
import { ensureDashboard } from './background.js';

try {
  const repo = lastRepo();
  if (!repo) throw new Error('Open Assay once from a project: run  assay app  inside a git repository.');
  const d = await ensureDashboard(repo, 'app');
  updateAppInBackground();
  // Writes to a pipe finish later on Windows: exit once the line is out.
  process.stdout.write(JSON.stringify({ url: d.url }) + '\n', () => process.exit(0));
} catch (err) {
  process.stdout.write(JSON.stringify({ error: (err as Error).message }) + '\n');
  process.exitCode = 1;
}
