import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { makeRepo, tempHome } from './fixtures.js';

/* D68: kept runs of the test, attack and try checks. The reports here are made up (the real runners are covered in their own tests);
   what is checked is the store (kept, listed, found by a start of the id, pruned, a broken file skipped) and each comparison
   with the newest earlier run. */
tempHome();
const core = await import('../index.js');
const repo = makeRepo('shop-website');
repo.commit({ 'package.json': '{}' }, 'Base');
const commit = repo.git('rev-parse', 'HEAD').trim();
let tick = 0;
const at = (): string => new Date(Date.UTC(2026, 10, 1, 10, 0, tick++)).toISOString();

const testReport = (failures: string[], where: 'copy' | 'here' = 'copy', passed = 10): import('../index.js').TestReport => ({
  schema: 'assay.test/1', repo: repo.dir, name: 'shop-website', commit, where, framework: 'node', command: 'npm test', ok: failures.length === 0,
  passed, failed: failures.length, skipped: 0, secs: 2, failures: failures.map(name => ({ name, file: `${name}.test.js`, line: 3, message: 'expected 3, got 2' })), outputTail: [], notes: [], createdAt: at()
});
const attackReport = (titles: string[], url = 'http://localhost:3000'): import('../index.js').AttackReport => ({
  schema: 'assay.attack/1', repo: repo.dir, name: 'shop-website', commit, url, writes: false, tried: [], skipped: [], requests: 20, secs: 3, createdAt: at(),
  findings: titles.map(t => ({ id: `a-${t}`, check: 'headers' as const, severity: 'medium' as const, tier: 'proven' as const, title: t, fix: 'Add it.', proof: 'GET / → 200' }))
});
const tryReport = (pkg: string, to: string, verdict: 'breaks' | 'changes' | 'same' | 'unclear'): import('../index.js').TryReport => ({
  schema: 'assay.try/1', repo: repo.dir, name: 'shop-website', commit, pm: 'npm', target: { name: pkg, from: '1.0.0', to, dev: false, major: true }, scripts: false,
  install: { before: { ok: true, tail: [] } }, checks: [], pages: [], verdict, summary: [], notes: [], secs: 9, createdAt: at()
});

test('a test run is kept, and each failure is first, new or failed before; what passes now is listed as fixed', () => {
  const first = core.finishKept('test', testReport(['adds up', 'rounds']), true);
  assert.match(first.id!, /^te-\d{14}-[0-9a-f]{6}$/);
  assert.equal(first.previous, null);
  assert.deepEqual(first.failures.map(f => f.since), ['first', 'first']);
  const second = core.finishKept('test', testReport(['adds up', 'totals'], 'copy', 11), true);
  assert.equal(second.previous?.id, first.id);
  assert.equal(second.previous?.failed, 2);
  assert.deepEqual(second.failures.map(f => [f.name, f.since]), [['adds up', 'before'], ['totals', 'new']]);
  assert.deepEqual(second.fixed, [{ name: 'rounds', file: 'rounds.test.js' }]);
  // Another place is another history: a run in the folder is not compared with one in a copy.
  const here = core.finishKept('test', testReport(['adds up'], 'here'), true);
  assert.equal(here.previous, null);
  assert.equal(core.listKept('test', repo.dir).length, 3);
  assert.deepEqual(core.listKept('test', repo.dir).map(r => r.id), [here.id, second.id, first.id], 'newest first');
});

test('a run that never started is not kept, and save false keeps nothing but still compares', () => {
  const before = core.listKept('test', repo.dir).length;
  const none = { ...testReport([]), passed: null, failed: null, ok: false, error: 'No test command found.' };
  const r = core.finishKept('test', none, true);
  assert.equal(r.id, undefined);
  assert.equal(core.listKept('test', repo.dir).length, before);
  const loose = core.finishKept('test', testReport(['adds up']), false);
  assert.ok(loose.id && loose.previous, 'it is compared with the last kept run of the same place');
  assert.equal(core.listKept('test', repo.dir).length, before, '…and not kept');
});

test('attack findings are first, new or there before on the same address; what the last run had and this one lacks is gone', () => {
  const a = core.finishKept('attack', attackReport(['No CSP', 'No HSTS']), true);
  assert.match(a.id!, /^at-\d{14}-[0-9a-f]{6}$/);
  assert.deepEqual(a.findings.map(f => f.since), ['first', 'first']);
  const b = core.finishKept('attack', attackReport(['No HSTS', 'Open CORS']), true);
  assert.deepEqual(b.findings.map(f => [f.title, f.since]), [['No HSTS', 'before'], ['Open CORS', 'new']]);
  assert.deepEqual(b.gone?.map(g => g.title), ['No CSP']);
  assert.equal(b.previous?.id, a.id);
  assert.equal(b.previous?.findings, 2);
  // Another address starts its own history.
  const other = core.finishKept('attack', attackReport(['No CSP'], 'http://localhost:4000'), true);
  assert.equal(other.previous, null);
  assert.equal(other.findings[0].since, 'first');
});

test('a try remembers what the last try of the same package said', () => {
  const a = core.finishKept('try', tryReport('react', '18.3.0', 'changes'), true);
  assert.equal(a.previous, null);
  const b = core.finishKept('try', tryReport('react', '19.0.0', 'breaks'), true);
  assert.deepEqual(b.previous && { to: b.previous.to, verdict: b.previous.verdict, from: b.previous.from }, { to: '18.3.0', verdict: 'changes', from: '1.0.0' });
  const c = core.finishKept('try', tryReport('left-pad', '2.0.0', 'same'), true);
  assert.equal(c.previous, null, 'another package, another history');
  assert.equal(core.listKept('try', repo.dir).length, 3);
});

test('a run is found by its id or the start of it, and a broken file or a file of another kind is only a run fewer', () => {
  const all = core.listKept('attack', repo.dir);
  const id = all[0].id!;
  assert.equal(core.loadKept('attack', repo.dir, id)?.id, id);
  assert.equal(core.loadKept('attack', repo.dir, id.slice(0, -1))?.id, id);
  assert.equal(core.loadKept('attack', repo.dir, id.slice(0, 8)), null, 'a start shared by several runs says nothing');
  assert.equal(core.loadKept('test', repo.dir, id), null, 'an id of one kind is not a run of another');
  assert.equal(core.isKeptId('attack', id), true);
  assert.equal(core.isKeptId('test', id), false);
  assert.equal(core.isKeptId('attack', '../../etc/passwd'), false);
});

test('only the last 30 are kept', () => {
  for (let i = 0; i < 33; i++) core.finishKept('try', tryReport('many', `${i}.0.0`, 'same'), true);
  const kept = core.listKept('try', repo.dir);
  assert.equal(kept.length, core.KEPT_RUNS_MAX);
  assert.ok(!kept.some(r => r.target.to === '0.0.0'), 'the oldest went');
  assert.ok(kept.some(r => r.target.to === '32.0.0'));
});

test('a file that is not JSON, or has the wrong shape, is skipped', async () => {
  const { assayPath } = await import('../config.js');
  const { repoKey } = await import('../git.js');
  const dir = assayPath('runs', 'test', repoKey(repo.dir));
  fs.writeFileSync(`${dir}/te-20260101000000-abcdef.json`, '{ not json');
  fs.writeFileSync(`${dir}/te-20260101000001-abcdef.json`, JSON.stringify({ schema: 'assay.attack/1', id: 'te-20260101000001-abcdef', createdAt: at() }));
  fs.writeFileSync(`${dir}/notes.txt`, 'x');
  const kept = core.listKept('test', repo.dir);
  assert.ok(kept.every(r => r.schema.startsWith('assay.test/')));
});
