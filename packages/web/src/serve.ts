/**
 * The dashboard as a background process (started by background.ts, never by hand): listens on a free
 * loopback port for one repository, writes ~/.assay/dashboard.json, and removes it again when it ends.
 */
import fs from 'node:fs';
import { assayVersion, infoFile, readInfo, writeInfo } from './background.js';
import { startDashboard } from './server.js';

const repo = process.argv.find(a => a.startsWith('--repo='))?.slice(7);
if (!repo) { console.error('assay serve needs --repo=<folder>'); process.exit(2); }

const by = process.argv.includes('--by=app') ? 'app' : 'cli';
const d = await startDashboard({ repo });
writeInfo({ pid: process.pid, url: d.url, origin: d.origin, port: d.port, repo, version: assayVersion(), startedAt: new Date().toISOString(), by });

let ending = false;
const end = (): void => {
  if (ending) return;
  ending = true;
  // Only this run's file: a newer dashboard may have written its own already.
  if (readInfo()?.pid === process.pid) fs.rmSync(infoFile(), { force: true });
  void d.close().finally(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
};
process.on('SIGTERM', end);
process.on('SIGINT', end);
