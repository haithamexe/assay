import { S } from './state.js';
import { html, ico, loading, plural, problem, secs, short, timeAgo } from './lib.js';
import { cmdline, comparedWith, errorCallout, fact, frame, loadRuns, lockCard, nothing, pageHead, selectAct, sinceBadge } from './runlib.js';

/* Tests: the runs of `assay test` kept for this project, each failure with where it is and what it expected, which ones are new,
   and which failed last time and pass now. Reading is free. Running the project's own tests is code a person has to allow in a
   terminal, so this page shows the command with Copy and has no button that runs it. */

const runUrl = id => `/api/runs/run?kind=test&id=${encodeURIComponent(id)}`;
export const loadTests = () => loadRuns(S.te, '/api/runs?kind=test', runUrl);
selectAct('te-sel', S.te, runUrl);

const count = n => (n === null || n === undefined ? '?' : n);

function listHTML() {
  return html`${S.te.data.runs.map(r => html`<button class="memrow" data-act="te-sel" data-id="${r.id}" aria-pressed="${String(S.te.sel === r.id)}"><span class="mono dim">${short(r.commit)}</span><span><b>${r.ok ? `${count(r.passed)} passed` : `${count(r.failed)} failed`}</b><br><span class="dim sub">${timeAgo(r.createdAt)} · ${r.where === 'here' ? 'your folder' : 'clean copy'} · ${secs(r.secs)}${r.fixedCount ? ` · ${r.fixedCount} fixed` : ''}</span></span><span class="badge ${r.ok ? 'badge-ok' : 'badge-danger'}">${r.ok ? 'Passing' : plural(r.failed ?? 0, 'failure')}${r.newCount ? ` · ${r.newCount} new` : ''}</span></button>`)}`;
}

function failureHTML(f) {
  return html`<div class="card card-pad stack-12"><div class="badges">${sinceBadge(f.since, true)}${f.file ? html`<span class="badge mono">${f.file}${f.line ? `:${f.line}` : ''}</span>` : ''}</div>
    <div><b>${f.name}</b></div>
    ${f.message && f.message !== 'failed' ? html`<code class="wrap">${f.message}</code>` : ''}
    ${f.expected !== undefined || f.actual !== undefined ? html`<div class="facts facts-wide">${fact('Expected', html`<code class="wrap">${f.expected ?? '?'}</code>`)}${fact('Actual', html`<code class="wrap">${f.actual ?? '?'}</code>`)}</div>` : ''}
    ${f.stack && f.stack.length ? html`<ol class="steps">${f.stack.map(l => html`<li><code>${l}</code></li>`)}</ol>` : ''}</div>`;
}

const coverageHTML = c => html`<div><b>Coverage</b><br><span class="dim">${c.lines}% of lines run${c.functions !== undefined ? `, ${c.functions}% of functions` : ''}${c.branches !== undefined ? `, ${c.branches}% of branches` : ''} · ${plural(c.fileCount, 'file')}${c.note ? ` · ${c.note}` : ''}</span>${c.files.slice(0, 5).map(f => html`<div><span class="mono">${f.file}</span> <span class="dim">${f.lines}%</span></div>`)}</div>`;

function detailHTML() {
  const r = S.te.run;
  if (S.te.error) return errorCallout(S.te.error);
  if (!r) return nothing();
  const fresh = r.failures.filter(f => f.since === 'new').length;
  return html`<article class="card"><div class="detail-head"><div class="badges"><span class="mono dim">${r.id}</span><span class="badge ${r.ok ? 'badge-ok' : 'badge-danger'}">${r.ok ? 'Passing' : 'Failing'}</span>${r.previous && r.failures.length ? html`<span class="badge ${fresh ? 'badge-warn' : ''}">${fresh} new</span>` : ''}${r.timedOut ? html`<span class="badge badge-warn">Timed out</span>` : ''}</div></div>
    <div class="tabbody stack-12"><div class="facts facts-wide">
      ${fact('Result', `${count(r.passed)} passed, ${count(r.failed)} failed, ${count(r.skipped)} skipped · ${secs(r.secs)}`)}
      ${fact('Ran', html`${r.framework} · <code class="wrap">${r.command}</code>`)}
      ${fact('Where', r.where === 'here' ? 'In your own folder' : html`A clean copy of ${short(r.commit)}`)}
      ${r.uncommitted ? fact('Not the commit alone', `${plural(r.uncommitted, 'uncommitted change')} ran with it`) : ''}
      ${comparedWith('te-sel', r.previous, 'test run', r.previous ? `, ${count(r.previous.failed)} failed then` : '')}</div>
      ${r.error ? html`<div class="callout" role="alert">${ico.alert}<div><b>${r.error}</b></div></div>` : ''}
      ${r.failures.map(failureHTML)}
      ${r.ok && !r.failures.length ? html`<div class="callout">${ico.check}<div><b>Every test that ran passed.</b> <span class="dim">Tests only show what they look at, so this is not proof that nothing is wrong.</span></div></div>` : ''}
      ${r.fixed && r.fixed.length ? html`<div class="callout">${ico.check}<div><b>${plural(r.fixed.length, 'test')} that failed last time pass now</b>${r.fixed.map(f => html`<br><span class="dim">${f.name}${f.file ? html`: <span class="mono">${f.file}</span>` : ''}</span>`)}</div></div>` : ''}
      ${!r.ok && !r.failures.length && r.outputTail.length ? html`<div><span class="dim">The last lines it printed:</span><ol class="steps">${r.outputTail.slice(-12).map(l => html`<li><code>${l}</code></li>`)}</ol></div>` : ''}
      ${r.coverage ? coverageHTML(r.coverage) : r.coverageNote ? html`<p class="dim">${r.coverageNote}</p>` : ''}
      ${r.notes.map(n => html`<p class="dim">${n}</p>`)}
      <div><span class="dim">Again:</span>${cmdline(r.startCommand)}</div></div></article>`;
}

export function pageTests() {
  if (S.error && !S.te.data) return problem('Tests', S.error);
  if (!S.te.data) return loading('Tests', 'Reading the test runs…');
  const d = S.te.data;
  return html`<div class="page page-wide">${pageHead('Tests', 'The project’s own tests, run in a clean copy of a commit, each failure with where it is and what it expected. Each run is compared with the one before.')}
    ${lockCard(d, { title: 'Running the tests', why: 'The tests are this project’s own code and run with your permissions, so only a person can switch that on, in a terminal.' })}
    ${frame(d, listHTML(), detailHTML())}</div>`;
}
