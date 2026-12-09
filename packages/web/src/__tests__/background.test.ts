import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { makeRepo, request } from './helpers.js';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'assay-bg-home-'));
process.env.ASSAY_HOME = home;
const bg = await import('../background.js');

const a = makeRepo([{ files: { 'README.md': '# a\n' }, message: 'Base' }], 'shop-website');
const b = makeRepo([{ files: { 'README.md': '# b\n' }, message: 'Base' }], 'api-gateway');
after(async () => { await bg.stopDashboard(); });

test('nothing runs until it is asked for, and a stale file is cleared', async () => {
  assert.equal(await bg.findDashboard(), undefined);
  fs.writeFileSync(bg.infoFile(), JSON.stringify({ pid: 2 ** 22 + 7, url: 'http://127.0.0.1:9/?token=x', origin: 'http://127.0.0.1:9', port: 9, repo: a.dir, version: '0', startedAt: '' }));
  assert.equal(await bg.findDashboard(), undefined, 'a dead process is not a dashboard');
  assert.equal(fs.existsSync(bg.infoFile()), false);
  fs.writeFileSync(bg.infoFile(), 'not json');
  assert.equal(bg.readInfo(), undefined);
  fs.rmSync(bg.infoFile(), { force: true });
  assert.equal(await bg.stopDashboard(), false);
});

test('it starts by itself, is reused, follows another repository and stops', { timeout: 60_000 }, async () => {
  const first = await bg.ensureDashboard(a.dir, 'app');
  assert.equal(first.reused, false);
  assert.equal(first.by, 'app');
  assert.match(first.url, /^http:\/\/127\.0\.0\.1:\d+\/\?token=/);
  assert.equal(path.basename(first.repo), 'shop-website');
  const file = fs.readFileSync(bg.infoFile(), 'utf8');
  assert.ok(file.includes(first.url));
  if (process.platform !== 'win32') assert.equal(fs.statSync(bg.infoFile()).mode & 0o077, 0, 'only you can read the key');

  // It is the real dashboard: no key, no data; with the key, the repository.
  assert.equal((await request(first.port, 'GET', '/api/state')).status, 401);
  const login = await request(first.port, 'GET', `/?token=${new URL(first.url).searchParams.get('token')}`);
  assert.equal(login.status, 302);

  const again = await bg.ensureDashboard(a.dir, 'cli');
  assert.equal(again.reused, true);
  assert.equal(again.pid, first.pid);
  assert.equal(again.by, 'app', 'who started it does not change');

  // Another repository replaces it.
  const other = await bg.ensureDashboard(b.dir, 'app');
  assert.equal(other.reused, false);
  assert.notEqual(other.pid, first.pid);
  assert.equal(path.basename(other.repo), 'api-gateway');
  assert.equal(other.replaced?.repo, first.repo);
  assert.equal((await request(first.port, 'GET', '/favicon.ico').catch(() => ({ status: 0 }))).status, 0, 'the old one is gone');

  // Closing the app's window stops what the app started, and only that.
  assert.equal(await bg.stopAppDashboard(), true);
  assert.equal(await bg.findDashboard(), undefined);
  assert.equal(fs.existsSync(bg.infoFile()), false);

  const mine = await bg.ensureDashboard(a.dir, 'cli');
  assert.equal(await bg.stopAppDashboard(), false, 'one started at a terminal stays');
  assert.equal((await bg.findDashboard())?.pid, mine.pid);
  assert.equal(await bg.stopDashboard(), true);
  assert.equal(await bg.findDashboard(), undefined);
});

test('a folder that is not a repository is refused before anything starts', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'assay-bg-none-'));
  await assert.rejects(() => bg.ensureDashboard(dir), /./);
  assert.equal(await bg.findDashboard(), undefined);
  fs.rmSync(dir, { recursive: true, force: true });
});
