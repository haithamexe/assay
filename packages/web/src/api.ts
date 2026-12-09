import fs from 'node:fs';
import path from 'node:path';
import {
  assayHome, assayPath, branchSpan, describeStep, listGremlinRuns, loadGremlinRun, briefOf, commitInfo, detectCommand, doctor, findBrowser, findingState, git, GitError, isKeptId, isKeptKind, isOpen, languageOf, listCases, listCheckups, listKept,
  calibration, loadCase, loadCheckup, loadKept, lookCase, memory, openCase, proveCase, redactSecrets, replayEvidence, repoSettings, resolveFinding, resolveRev, reviewBudget, reviewers, setRepoSettings, timeline, verdictOf
} from '@assay/core';
import { checkForUpdate, connectAiTools, disconnectAiTools, listAiTools, mcpActivity, mcpScript, parseAiToolId } from '@assay/core';
import type { Case, Checkup, FindingState, KeptKind } from '@assay/core';
import { gettingStarted } from './started.js';
import type { Jobs } from './jobs.js';

export class HttpError extends Error {
  constructor(readonly status: number, message: string, readonly extra: Record<string, unknown> = {}) { super(message); }
}

/** A handler that answers with a file instead of JSON. */
export class Binary { constructor(readonly data: Buffer, readonly type: string) {} }

export interface Ctx {
  repo: string;
  name: string;
  version: string;
  jobs: Jobs;
}

export interface ApiReq { query: URLSearchParams; body: Record<string, unknown> }

const same = (a: string, b: string): boolean => (process.platform === 'linux' ? path.resolve(a) === path.resolve(b) : path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase());

/** A case that belongs to this project. A case id from outside is only ever the fixed shape, and a case from another repository is not shown here. */
function own(ctx: Ctx, id: unknown): Case {
  if (typeof id !== 'string' || !id) throw new HttpError(400, 'Which case?');
  const c = loadCase(id);
  if (!c || !same(c.repo, ctx.repo)) throw new HttpError(404, 'There is no such case for this project. Open it again from the timeline.');
  return c;
}

const text = (v: unknown, what: string, max = 200): string => {
  if (typeof v !== 'string' || !v || v.length > max) throw new HttpError(400, `${what} is missing or not valid.`);
  return v;
};
const int = (v: unknown, min: number, max: number): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : undefined);

const allowCommand = (repo: string): string => `assay allow-run --repo "${repo}"`;

function notAllowed(ctx: Ctx, what: string): HttpError {
  return new HttpError(403, `${what} needs your OK first. A person has to switch it on, in a terminal: ${allowCommand(ctx.repo)}`, { code: 'not-allowed', command: allowCommand(ctx.repo) });
}

/** The case as the page needs it: what is stored, the verdict computed by the core (the page never works it out again), and a state for every finding. */
export function caseView(c: Case): Record<string, unknown> {
  const v = verdictOf(c);
  const ids = (xs: Array<{ id: string }>): string[] => xs.map(f => f.id);
  const states: Record<string, FindingState> = {};
  for (const f of c.findings) states[f.id] = findingState(c, f);
  const open = c.findings.filter(f => isOpen(c, f));
  const closed = c.findings.filter(f => !isOpen(c, f));
  let remembered: ReturnType<typeof memory.summariesFor> = {};
  try { remembered = memory.summariesFor(c); } catch { /* memory is a help: a case shows without it */ }
  return {
    memory: remembered,
    case: {
      ...c,
      findings: c.findings.map(f => ({ ...f, lang: languageOf(f.file) })),
      runs: c.runs.map(({ findings, signals, ...r }) => ({ ...r, findingIds: findings.map(f => f.id), signalIds: signals.map(s => s.findingId) }))
    },
    verdict: { tone: v.tone, headline: v.headline, must: ids(v.must), should: ids(v.should), decide: ids(v.decide), hints: ids(v.hints) },
    states,
    order: ids([...open, ...closed])
  };
}

/** A refusal from memory (an unknown pack, a pattern that could hang) is the person's mistake to fix, not a server fault. */
function asked<T>(fn: () => T): T {
  try { return fn(); } catch (err) { throw err instanceof HttpError ? err : new HttpError(400, err instanceof Error ? err.message : String(err)); }
}

/** Everything the Memory screen shows: the packs, every entry with its stats, and what the last reading of the history suggested. */
function memoryView(ctx: Ctx): Record<string, unknown> {
  const st = memory.memoryStatus();
  const { packs, problems } = memory.listPacks(ctx.repo);
  const mined = st.available ? memory.lastMined(ctx.repo) : { report: null, added: {} };
  return {
    available: st.available, why: st.why, packs, problems, packsDir: memory.packsDir(), entries: memory.listEntries(ctx.repo),
    expiry: memory.EXPIRY, mined: mined.report, minedAdded: mined.added
  };
}

const DROP_WHY: Record<string, string> = { 'no-location': 'It cited no file and line in the change.', 'outside-diff': 'It cited a line that is not in the change.', empty: 'It said too little to judge.' };

/** What the Reviewers screen shows: the plan (kept, or only worked out), where it stands, and what the gate did with what came back. */
function panelView(ctx: Ctx, c: Case, request?: string): Record<string, unknown> {
  // The kept plan is the case's panel, whatever budget an agent planned it with: its progress must never be hidden by a setting.
  const repoBudget = reviewBudget(ctx.repo);
  const kept = c.panel ?? null;
  const plan = kept ?? reviewers.previewPanel(c, { budget: repoBudget, request: request ?? null });
  const budget = plan.budget;
  const cross = kept ? reviewers.openCross(c) : null;
  const first = c.findings.filter(f => f.origin !== 'claim' && f.tier === 'proven').length;
  const claimed = c.findings.filter(f => f.origin === 'claim').length;
  const ask = plan.request ? ` and request "${plan.request.slice(0, 200).replace(/"/g, "'")}"` : '';
  const prompt = `Review case ${c.id} with Assay's reviewer panel. Call the assay tool reviewers_plan with case "${c.id}", budget ${plan.budget}${ask}, and follow what it says: start one sub-agent per reviewer it lists, in parallel, each told only to call reviewer_brief for its own lens (the attack pass, if it lists one: lens "attack") and follow it. Don't show the reviewers each other's work. When reviewers_plan says the panel is done, call case_open again and tell me the verdict.`;
  return {
    caseId: c.id, budget, repoBudget, kept: !!kept, panel: plan, status: reviewers.statusOf(kept), cross: cross ?? plan.cross,
    disputes: (kept?.cross.disputes ?? []).map(d => ({ ...d, title: c.findings.find(f => f.id === d.finding)?.title ?? d.finding })),
    freeProven: first, freeTotal: c.findings.filter(f => f.origin !== 'claim').length, reviewerFindings: claimed,
    claims: c.claims.length, dropped: c.dropped.map(d => ({ title: d.claim.title, file: d.claim.file, line: d.claim.line, by: d.claim.source.replace(/^reviewer:/, ''), why: DROP_WHY[d.reason] ?? d.reason })),
    prompt: budget > 0 ? prompt : '', tokensReported: plan.reviewers.reduce((n, r) => n + (r.reportedTokens ?? 0), 0) + (plan.attack?.reportedTokens ?? 0)
  };
}

/** The replay of the project's own history (D52): the last replay's scoreboard, scored from its cases each time. Read only: starting one is a command, because it opens cases and plans panels. */
function pastView(ctx: Ctx): Record<string, unknown> {
  const run = calibration.latestHistory(ctx.repo);
  let board: ReturnType<typeof calibration.scoreHistory> | null = null;
  let problem: string | null = null;
  if (run) { try { board = calibration.scoreHistory(run); } catch (err) { problem = err instanceof Error ? err.message : String(err); } }
  return { board, problem, prompt: run && board ? calibration.historyPrompt(run) : '', command: `assay calibrate history start --repo "${ctx.repo}"` };
}

/** The scoreboard of the newest calibration run, or what a run would plant. Scored from the two cases each time, so it moves as an agent's reviewers report. */
function calibrationView(ctx: Ctx): Record<string, unknown> {
  const run = calibration.latestRun(ctx.repo);
  let board: ReturnType<typeof calibration.scoreRun> | null = null;
  let problem: string | null = null;
  if (run) { try { board = calibration.scoreRun(run); } catch (err) { problem = err instanceof Error ? err.message : String(err); } }
  const left = [...calibration.routedOut(ctx.repo)].map(([lens, why]) => ({ lens, why }));
  return {
    board, problem, run: run ? { id: run.id, createdAt: run.createdAt, budget: run.budget } : null, prompt: run && board ? calibration.handoffPrompt(run.planted.case, run.control.case) : '', routedOut: left,
    history: calibration.history(ctx.repo).length, preview: board ? null : calibration.previewCalibration(ctx.repo), past: pastView(ctx)
  };
}

function branchName(repo: string): string {
  return git(repo, ['symbolic-ref', '--short', '-q', 'HEAD'], { allowFail: true }).trim() || 'detached HEAD';
}

// ---- the Checkups, Tests, Attack and Try screens (D68): kept runs, read only. Nothing here starts a run.

const LIST_MAX = 30;
const CHECKUP_ID = /^ck-\d{14}-[0-9a-f]{6}$/;
/** A kept run of any kind: each branch below reads only the fields its kind has (the three reports have different shapes, so no one type fits). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type KeptRun = any;

/** A run id from a request is only its fixed shape: it never reaches a file name otherwise. A run of another repository is simply not found. */
function runId(v: unknown, re: RegExp | null, what: string, kind?: KeptKind): string {
  if (typeof v !== 'string' || !v) throw new HttpError(400, `Which ${what}?`);
  if (re ? !re.test(v) : !isKeptId(kind as KeptKind, v)) throw new HttpError(400, `That is not the id of a ${what}.`);
  return v;
}
function keptKind(v: unknown): KeptKind {
  if (!isKeptKind(v)) throw new HttpError(400, 'Which kind of run? test, attack or try.');
  return v;
}

/** Free text from a kept run goes through the secrets mask once more on its way out, in case a file holds what an older Assay let through. Ids and hashes are left alone. */
const FREE_TEXT = new Set(['message', 'expected', 'actual', 'stack', 'outputTail', 'error', 'notes', 'coverageNote', 'proof', 'tried', 'skipped', 'tail', 'errors', 'detail', 'text', 'summary', 'what', 'observed', 'inferred', 'why', 'title', 'fix']);
function masked<T>(value: T, free = false): T {
  if (typeof value === 'string') return (free ? redactSecrets(value) : value) as T;
  if (Array.isArray(value)) return value.map(x => masked(x, free)) as T;
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, masked(v, free || FREE_TEXT.has(k))])) as T;
  return value;
}

// What a stored file says goes into a command shown with Copy only when it has the shape of a loopback address, a package name or a version.
const LOOPBACK = /^https?:\/\/(?:localhost|127\.0\.0\.1|\[::1\])(?::\d{1,5})?$/;
const PKG = /^(@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*$/;
const VERSION = /^[0-9a-z][0-9a-z.-]{0,40}$/i;

function checkupRow(c: Checkup): Record<string, unknown> {
  const s = c.summary;
  return { id: c.id, createdAt: c.createdAt, commit: c.head, tone: s.tone, proven: s.proven, corroborated: s.corroborated, hints: s.hints, findings: c.findings.length, newCount: s.new, goneCount: s.gone, first: !c.previous };
}

function checkupView(ctx: Ctx, c: Checkup): Record<string, unknown> {
  const inv = c.inventory;
  return masked({
    id: c.id, name: c.name, createdAt: c.createdAt, commit: c.head, branch: c.branch, uncommitted: c.uncommitted, summary: c.summary, previous: c.previous, checks: c.checks,
    gone: c.gone.slice(0, 50),
    findings: c.findings.slice(0, 200).map(f => ({
      id: f.id, key: f.key, since: f.since, check: f.check, lens: f.lens, title: f.title, severity: f.severity, tier: f.tier, file: f.file, line: f.line, risk: f.risk,
      observed: f.observed, inferred: f.inferred, why: f.why,
      evidence: f.evidence.map(e => ({ id: e.id, kind: e.kind, source: e.source, what: e.what, file: e.file, line: e.line }))
    })),
    inventory: inv && {
      url: inv.url, frameworks: inv.frameworks, notes: inv.notes, flows: inv.flows,
      pages: inv.pages.slice(0, 100).map(p => ({ path: p.path, from: p.from, file: p.file, dynamic: p.dynamic === true })), pagesTotal: inv.pages.length,
      endpoints: inv.endpoints.slice(0, 100).map(e => ({ method: e.method, path: e.path, from: e.from, file: e.file })), endpointsTotal: inv.endpoints.length
    },
    command: `assay checkup --repo "${ctx.repo}"`
  });
}

/** The commands that start a run of this kind, and the separate yes each needs. The page shows them; only a person's terminal can say yes. */
function kindCommands(ctx: Ctx, kind: KeptKind, s: ReturnType<typeof repoSettings>): Record<string, unknown> {
  const r = `--repo "${ctx.repo}"`;
  const yes = (flag: string): string => `assay allow-run --${flag} ${r}`;
  if (kind === 'test') {
    return {
      commands: [{ label: 'The tests at the latest commit, in a clean copy', command: `assay test ${r}` }],
      extras: [{ id: 'here', on: s.here === true, label: 'In your own folder, uncommitted work included (--here)', command: yes('here') }],
      tips: ['Add --coverage to measure how much of the code the tests run.']
    };
  }
  if (kind === 'attack') {
    return {
      commands: [{ label: 'Reads only, on an app that is already running', command: `assay attack --url http://localhost:3000 ${r}` }],
      extras: [{ id: 'writes', on: s.writes === true, label: 'The checks that change data (--writes)', command: yes('writes') }],
      tips: ['A signed-in session only goes in through ASSAY_SESSION_COOKIE or ASSAY_SESSION_AUTHORIZATION in the environment, never on the command line.']
    };
  }
  return {
    commands: [{ label: 'One package at a newer version', command: `assay try <package> ${r}` }],
    extras: [{ id: 'network', on: s.network === true, label: 'Letting the package manager reach its registry (--network)', command: yes('network') }],
    tips: ['Name a version or a tag after the package: assay try react@19. The package must be one package.json lists. Install scripts are off.']
  };
}

function runRow(kind: KeptKind, r: KeptRun): Record<string, unknown> {
  const base = { id: r.id, createdAt: r.createdAt, commit: r.commit };
  if (kind === 'test') {
    return { ...base, where: r.where, framework: r.framework, ok: r.ok, passed: r.passed, failed: r.failed, skipped: r.skipped, secs: r.secs, newCount: r.failures.filter((f: { since?: string; tier?: string; severity?: string }) => f.since === 'new').length, fixedCount: (r.fixed ?? []).length, uncommitted: r.uncommitted ?? 0, coverage: r.coverage?.lines ?? null, first: !r.previous };
  }
  if (kind === 'attack') {
    return { ...base, url: r.url, writes: r.writes, findings: r.findings.length, proven: r.findings.filter((f: { since?: string; tier?: string; severity?: string }) => f.tier === 'proven').length, high: r.findings.filter((f: { since?: string; tier?: string; severity?: string }) => f.tier === 'proven' && f.severity === 'high').length, newCount: r.findings.filter((f: { since?: string; tier?: string; severity?: string }) => f.since === 'new').length, goneCount: (r.gone ?? []).length, requests: r.requests, first: !r.previous };
  }
  return { ...base, package: r.target.name, from: r.target.from ?? null, to: r.target.to, major: r.target.major, verdict: r.verdict, secs: r.secs };
}

function runView(ctx: Ctx, kind: KeptKind, r: KeptRun): Record<string, unknown> {
  const { repo: _repo, ...rest } = r;
  const flag = `--repo "${ctx.repo}"`;
  let again: string;
  if (kind === 'test') again = `assay test ${r.where === 'here' ? '--here ' : ''}${flag}`;
  else if (kind === 'attack') again = `assay attack --url ${LOOPBACK.test(r.url) ? r.url : 'http://localhost:3000'} ${flag}`;
  else again = `assay try ${PKG.test(r.target.name) ? r.target.name : '<package>'}${VERSION.test(r.target.to) ? `@${r.target.to}` : ''} ${flag}`;
  return masked({ kind, ...rest, startCommand: again });
}

const ROUTES: Record<string, (ctx: Ctx, req: ApiReq) => unknown | Promise<unknown>> = {
  'GET /api/state': ctx => {
    const head = git(ctx.repo, ['rev-parse', 'HEAD'], { allowFail: true }).trim();
    const s = repoSettings(ctx.repo);
    return {
      name: ctx.name, path: ctx.repo, branch: branchName(ctx.repo), head, headShort: head.slice(0, 7), version: ctx.version,
      allowed: s.allow === true, test: detectCommand(ctx.repo, s.command)?.label ?? null, browser: findBrowser(s.browser) ? true : false,
      job: ctx.jobs.active()
    };
  },

  'GET /api/timeline': (ctx, { query }) => {
    const limit = Math.min(200, Math.max(1, Number(query.get('limit')) || 30));
    const rows = timeline({ repo: ctx.repo, limit });
    return { rows, branch: branchSpan({ repo: ctx.repo }), limit };
  },

  'POST /api/open': (ctx, { body }) => {
    if (body.mode === 'branch') {
      const b = branchSpan({ repo: ctx.repo });
      return caseView(openCase({ repo: ctx.repo, span: { base: b.base, head: b.head } }));
    }
    if (body.mode === 'span') {
      // "from" is the oldest commit picked and "to" the newest: the case is everything after the parent of "from", up to "to".
      const from = resolveRev(ctx.repo, text(body.from, 'The first commit', 80));
      const to = resolveRev(ctx.repo, text(body.to, 'The last commit', 80));
      const [info] = commitInfo(ctx.repo, [from]);
      return caseView(openCase({ repo: ctx.repo, span: { base: info?.parent ?? null, head: to } }));
    }
    throw new HttpError(400, 'Open the branch, or give the first and last commit.');
  },

  'GET /api/case': (ctx, { query }) => caseView(own(ctx, query.get('id'))),

  'GET /api/cases': ctx => listCases()
    .map(k => loadCase(k.id))
    .filter((c): c is Case => !!c && same(c.repo, ctx.repo))
    .slice(0, 20)
    .map(c => {
      const v = verdictOf(c);
      return { id: c.id, createdAt: c.createdAt, base: c.base, head: c.head, commits: c.commits.length, findings: c.findings.length, verdict: { tone: v.tone, headline: v.headline }, subject: c.commits[0]?.subject ?? '' };
    }),

  'POST /api/resolve': (ctx, { body }) => {
    const c = own(ctx, body.case);
    if (ctx.jobs.busyCase(c.id)) throw new HttpError(409, 'A run is using this case. Resolve findings when it has finished, or stop it.');
    const how = body.how;
    if (how !== 'dismissed' && how !== 'intended' && how !== 'reopen') throw new HttpError(400, 'Dismiss it, mark it intended, or reopen it.');
    const id = text(body.finding, 'The finding', 60);
    if (!c.findings.some(f => f.id === id)) throw new HttpError(404, 'That finding is not in this case.');
    resolveFinding(c, id, how === 'reopen' ? null : how);
    return caseView(c);
  },

  'GET /api/brief': (ctx, { query }) => {
    const c = own(ctx, query.get('case'));
    const t = briefOf(c);
    const words = t.split(/\s+/).filter(Boolean).length;
    return { text: t, words, tokens: Math.round(words * 1.4) };
  },

  'POST /api/replay': (ctx, { body }) => {
    const c = own(ctx, body.case);
    const evidence = text(body.evidence, 'The evidence', 80);
    const f = c.findings.find(x => x.evidence.some(e => e.id === evidence));
    const ev = f?.evidence.find(e => e.id === evidence);
    if (!f || !ev) throw new HttpError(404, 'That evidence is not in this case.');
    if (ev.replay?.run && !repoSettings(ctx.repo).allow) throw notAllowed(ctx, 'Running it again');
    return ctx.jobs.start({ kind: 'replay', caseId: c.id, label: `Replaying ${evidence}` }, async () => {
      const fresh = own(ctx, c.id);
      return replayEvidence(fresh, evidence);
    });
  },

  'POST /api/prove': (ctx, { body }) => {
    const c = own(ctx, body.case);
    if (!repoSettings(ctx.repo).allow) throw notAllowed(ctx, 'Running this project’s tests');
    const opts = { mutants: int(body.mutants, 0, 30), reverts: int(body.reverts, 0, 10), budgetSeconds: int(body.budget, 30, 1800), bisect: body.bisect !== false, behaviour: body.behaviour !== false, fresh: body.fresh === true };
    return ctx.jobs.start({ kind: 'prove', caseId: c.id, label: 'Running the project’s tests' }, async ({ say, signal }) => {
      const fresh = own(ctx, c.id);
      const report = await proveCase(fresh, { ...opts, signal, onProgress: say });
      return { report, ...caseView(fresh) };
    });
  },

  'POST /api/look': (ctx, { body }) => {
    const c = own(ctx, body.case);
    if (!repoSettings(ctx.repo).allow) throw notAllowed(ctx, 'Opening the pages in a browser');
    const pages = Array.isArray(body.pages) ? body.pages.filter((p): p is string => typeof p === 'string' && p.length < 200).slice(0, 6) : undefined;
    const opts = { pages, probe: body.probe !== false, screens: body.screens !== false, budgetSeconds: int(body.budget, 30, 900) };
    return ctx.jobs.start({ kind: 'look', caseId: c.id, label: 'Looking at the pages' }, async ({ say, signal }) => {
      const fresh = own(ctx, c.id);
      const report = await lookCase(fresh, { ...opts, signal, onProgress: say });
      return { report, ...caseView(fresh) };
    });
  },

  'GET /api/job': (ctx, { query }) => {
    const j = ctx.jobs.get(query.get('id') ?? '');
    if (!j) throw new HttpError(404, 'No such job.');
    return j;
  },

  'POST /api/stop': (ctx, { body }) => {
    const j = ctx.jobs.stop(text(body.id, 'The job', 40));
    if (!j) throw new HttpError(404, 'No such job.');
    return j;
  },

  'GET /api/shot': (ctx, { query }) => {
    const c = own(ctx, query.get('case'));
    const name = query.get('name') ?? '';
    // Only a picture this case recorded, under a plain file name: a name taken from a case file is never joined to a path unchecked.
    const known = c.runs.flatMap(r => r.shots ?? []).some(s => name === s.base || name === s.head || name === s.diff);
    if (!known || !/^[A-Za-z0-9._-]{1,120}\.jpg$/.test(name) || name.includes('..')) throw new HttpError(404, 'No such picture.');
    try { return new Binary(fs.readFileSync(assayPath('shots', c.id, name)), 'image/jpeg'); } catch { throw new HttpError(404, 'That picture is no longer on disk. Look at the pages again to take it.'); }
  },

  'GET /api/gremlins': ctx => {
    const s = repoSettings(ctx.repo);
    return {
      allowed: s.allow === true, writes: s.writes === true, allowCommand: allowCommand(ctx.repo), command: `assay allow-run --writes --repo "${ctx.repo}"`,
      runs: listGremlinRuns(ctx.repo).map(r => ({
        id: r.id, createdAt: r.createdAt, mode: r.mode, url: r.url ?? null, commit: r.commit, seed: r.seed, actions: r.actions, signedIn: r.signedIn, phone: r.phone,
        findings: r.findings.length, newCount: r.findings.filter(f => f.since === 'new').length, goneCount: r.gone.length
      }))
    };
  },

  'GET /api/gremlins/run': (ctx, { query }) => {
    const r = loadGremlinRun(ctx.repo, text(query.get('id'), 'The run', 60));
    if (!r) throw new HttpError(404, 'There is no such run for this project.');
    const { trail, ...rest } = r;
    const replay = (finding?: string): string => `assay gremlins replay ${r.id}${finding ? ` --finding ${finding}` : ''} --repo "${ctx.repo}"`;
    return {
      ...rest, repo: undefined, trailLength: trail.length, replayCommand: r.replay + ` --repo "${ctx.repo}"`,
      findings: r.findings.map(f => ({ ...f, stepsText: f.steps.map(describeStep), replayCommand: replay(f.id) }))
    };
  },

  'GET /api/checkups': ctx => {
    const s = repoSettings(ctx.repo);
    return {
      repo: ctx.name, allowed: s.allow === true, allowCommand: allowCommand(ctx.repo),
      commands: [{ label: 'A checkup of the latest commit', command: `assay checkup --repo "${ctx.repo}"` }],
      tips: ['Add --url http://localhost:3000 and --pages /,/cart to put the app’s pages in the list the later checks use.'],
      runs: listCheckups(ctx.repo).slice(0, LIST_MAX).map(checkupRow)
    };
  },

  'GET /api/checkups/run': (ctx, { query }) => {
    const id = runId(query.get('id'), CHECKUP_ID, 'checkup');
    const c = loadCheckup(ctx.repo, id);
    if (!c) throw new HttpError(404, 'There is no such checkup for this project.');
    return checkupView(ctx, c);
  },

  'GET /api/runs': (ctx, { query }) => {
    const kind = keptKind(query.get('kind'));
    const s = repoSettings(ctx.repo);
    return {
      kind, repo: ctx.name, allowed: s.allow === true, allowCommand: allowCommand(ctx.repo), ...kindCommands(ctx, kind, s),
      runs: (listKept(kind, ctx.repo) as KeptRun[]).slice(0, LIST_MAX).map(r => runRow(kind, r))
    };
  },

  'GET /api/runs/run': (ctx, { query }) => {
    const kind = keptKind(query.get('kind'));
    const id = runId(query.get('id'), null, 'run', kind);
    const r = loadKept(kind, ctx.repo, id) as KeptRun | null;
    if (!r || r.id !== id) throw new HttpError(404, 'There is no such run for this project.');
    return runView(ctx, kind, r);
  },

  'GET /api/memory': ctx => memoryView(ctx),

  'POST /api/memory/pack': (ctx, { body }) => {
    asked(() => memory.setPack(ctx.repo, text(body.id, 'The pack', 60), body.on === true));
    return memoryView(ctx);
  },

  'POST /api/memory/entry': (ctx, { body }) => {
    asked(() => memory.setEntry(ctx.repo, text(body.id, 'The entry', 100), body.on === true));
    return memoryView(ctx);
  },

  // Only a suggestion Assay made from this project's history can be added from here: the page never sends a pattern of its own.
  'POST /api/memory/add': (ctx, { body }) => {
    const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 140) : undefined;
    asked(() => memory.addMined(ctx.repo, text(body.id, 'The suggestion', 40), name));
    return memoryView(ctx);
  },

  'POST /api/memory/remove': (ctx, { body }) => {
    asked(() => memory.removeLearned(ctx.repo, text(body.id, 'The entry', 40)));
    return memoryView(ctx);
  },

  'POST /api/memory/mine': (ctx, { body }) => {
    if (!memory.memoryStatus().available) throw new HttpError(409, 'Memory is off here, so there is nowhere to keep what the history teaches.');
    const limit = int(body.limit, 20, 2000);
    return ctx.jobs.start({ kind: 'mine', caseId: null, label: 'Reading the git history' }, async ({ say, signal }) => {
      const report = await memory.mineHistory(ctx.repo, { limit, signal, onProgress: say });
      return { report };
    });
  },

  'GET /api/panel': (ctx, { query }) => panelView(ctx, own(ctx, query.get('case'))),

  'GET /api/calibration': ctx => calibrationView(ctx),

  // Makes the throwaway repository and scores the free checks at once. It reads git and writes only under Assay's own folder; the reviewers are run by the person's agent.
  'POST /api/calibration/start': ctx => ctx.jobs.start({ kind: 'calibrate', caseId: null, label: 'Planting known bugs in a throwaway repository' }, async ({ say }) => {
    say('Building the throwaway repository and its clean twin…');
    calibration.startCalibration(ctx.repo);
    say('Scoring the free checks…');
    return calibrationView(ctx);
  }),

  'POST /api/calibration/clean': ctx => { calibration.cleanRuns(ctx.repo, true); return calibrationView(ctx); },

  // Plans the panel and keeps it with the case, so an agent that is told to run it finds the same plan. Nothing is spent and no model is called.
  'POST /api/panel/plan': (ctx, { body }) => {
    const c = own(ctx, body.case);
    if (ctx.jobs.busyCase(c.id)) throw new HttpError(409, 'A run is using this case. Plan the reviewers when it has finished, or stop it.');
    const request = typeof body.request === 'string' ? body.request.trim().slice(0, 2000) : undefined;
    reviewers.planPanel(c, { budget: reviewBudget(ctx.repo), request: request ?? c.panel?.request ?? null });
    return panelView(ctx, loadCase(c.id) ?? c);
  },

  // The budget is only a number: it runs nothing, so the page may set it. It never touches what may be run.
  'POST /api/panel/budget': (ctx, { body }) => {
    const n = int(body.budget, 0, 400000);
    if (n === undefined) throw new HttpError(400, 'Give the budget as a number of tokens.');
    setRepoSettings(ctx.repo, { budget: n });
    return { budget: reviewBudget(ctx.repo) };
  },

  /** Which AI tools Assay is connected to, and the last time one called it. Reads files only. */
  'GET /api/ai': () => ({ tools: listAiTools(), activity: mcpActivity(), serverFound: mcpScript() !== undefined }),

  /** Connect to one tool, or every installed one. Only a click does this: the id is one of a fixed list, and only Assay's own entry is written. */
  'POST /api/ai/connect': async (_ctx, { body }) => {
    const id = body.all === true ? undefined : parseAiToolId(text(body.id, 'The tool', 40));
    if (body.all !== true && !id) throw new HttpError(400, 'That isn’t a tool Assay knows.');
    const results = await connectAiTools(id ? [id] : undefined);
    return { results, tools: listAiTools(), activity: mcpActivity(), serverFound: mcpScript() !== undefined };
  },

  'POST /api/ai/disconnect': async (_ctx, { body }) => {
    const id = parseAiToolId(text(body.id, 'The tool', 40));
    if (!id) throw new HttpError(400, 'That isn’t a tool Assay knows.');
    const results = await disconnectAiTools([id]);
    return { results, tools: listAiTools(), activity: mcpActivity(), serverFound: mcpScript() !== undefined };
  },

  'GET /api/started': ctx => gettingStarted(ctx.repo),

  /** Asks the npm registry for the newest release. Only when a person presses the button: it is the one request Assay makes by itself. */
  'GET /api/update': ctx => checkForUpdate(ctx.version),

  'GET /api/settings': ctx => {
    const s = repoSettings(ctx.repo);
    const exe = findBrowser(s.browser);
    return {
      name: ctx.name, path: ctx.repo, branch: branchName(ctx.repo), version: ctx.version, home: assayHome(),
      settings: { allow: s.allow === true, command: s.command ?? null, timeout: s.timeout ?? 300, serve: s.serve ?? null, pages: s.pages ?? null, browser: s.browser ?? null },
      test: detectCommand(ctx.repo, s.command)?.label ?? null,
      browserFound: exe ? path.basename(exe) : null,
      doctor: doctor(),
      budget: reviewBudget(ctx.repo),
      hookCommand: 'assay hook install',
      allowCommand: allowCommand(ctx.repo),
      allowOff: `assay allow-run --repo "${ctx.repo}" --off`
    };
  }
};

export async function handleApi(ctx: Ctx, method: string, pathname: string, req: ApiReq): Promise<unknown> {
  const route = ROUTES[`${method} ${pathname}`];
  if (!route) throw new HttpError(404, 'No such request.');
  try {
    return await route(ctx, req);
  } catch (err) {
    if (err instanceof HttpError) throw err;
    if (err instanceof GitError) throw new HttpError(400, err.message);
    throw new HttpError(500, err instanceof Error ? err.message : String(err));
  }
}
