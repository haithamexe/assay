import { S } from './state.js';
import { html, ico, loading, plural, problem, secs, short, timeAgo } from './lib.js';
import { cmdline, comparedWith, errorCallout, fact, frame, loadRuns, lockCard, nothing, pageHead, selectAct } from './runlib.js';

/* Try: the upgrades `assay try` tried for this project: the package, the versions, what breaks first, what only changes, and what the
   last try of the same package said. Reading is free. A try installs a package, and the package manager reaches the internet, so it
   needs a yes of its own that only a terminal can give: the page shows the commands (with Copy) and runs nothing. */

const runUrl = id => `/api/runs/run?kind=try&id=${encodeURIComponent(id)}`;
export const loadTry = () => loadRuns(S.tr, '/api/runs?kind=try', runUrl);
selectAct('tr-sel', S.tr, runUrl);

const VERDICT = {
  breaks: ['danger', 'Breaks'], changes: ['warn', 'Changes'], same: ['ok', 'Nothing seen'], unclear: ['', 'Unclear']
};
const verdictBadge = v => html`<span class="badge ${VERDICT[v][0] ? `badge-${VERDICT[v][0]}` : ''}">${VERDICT[v][1]}</span>`;
const steps = (from, to) => `${from ?? '?'} → ${to}`;

function listHTML() {
  return html`${S.tr.data.runs.map(r => html`<button class="memrow" data-act="tr-sel" data-id="${r.id}" aria-pressed="${String(S.tr.sel === r.id)}"><span class="mono dim">${short(r.commit)}</span><span><b>${r.package}</b><br><span class="dim sub">${steps(r.from, r.to)}${r.major ? ' · a major version' : ''} · ${timeAgo(r.createdAt)} · ${secs(r.secs)}</span></span>${verdictBadge(r.verdict)}</button>`)}`;
}

/** One check, before and after. */
function checkHTML(c) {
  const side = (label, o) => (o ? html`<div><span class="badge ${o.ok ? 'badge-ok' : 'badge-danger'}">${o.ok ? 'Passes' : 'Fails'}</span> <span class="dim">${label}${o.passed !== undefined ? ` · ${o.passed} passed, ${o.failed ?? 0} failed` : ''} · ${secs(o.secs)}</span><br><code class="wrap">${o.command}</code></div>` : html`<div class="dim">${label}: not run</div>`);
  const head = c.after ?? c.before;
  const before = new Set(c.before ? c.before.errors : []);
  const fresh = c.after ? c.after.errors.filter(e => !before.has(e)) : [];
  const failing = c.after && c.after.failing ? c.after.failing.filter(n => !(c.before && c.before.failing && c.before.failing.includes(n))) : [];
  return html`<div class="card card-pad stack-12"><div><b>${head ? head.label : c.name}</b></div>${side('Before', c.before)}${side('After', c.after)}
    ${failing.length ? html`<div><span class="dim">Failing now, not before:</span>${failing.map(n => html`<div><code class="wrap">${n}</code></div>`)}</div>` : ''}
    ${fresh.length ? html`<div><span class="dim">New errors:</span><ol class="steps">${fresh.slice(0, 8).map(e => html`<li><code>${e}</code></li>`)}</ol></div>` : ''}</div>`;
}

function pageRowHTML(p) {
  const bits = [
    ...(!p.ok ? [html`<span class="badge badge-danger">No longer opens</span>`] : []),
    ...(p.looks ? [html`<span class="badge badge-warn">Looks different · ${(p.looks.ratio * 100).toFixed(1)}% of the ${p.looks.view} picture</span>`] : []),
    ...(p.slower ? [html`<span class="badge badge-warn">Slower</span>`] : []),
    ...(p.heavier ? [html`<span class="badge badge-warn">Heavier</span>`] : [])
  ];
  return html`<div class="card card-pad stack-12"><div class="badges"><span class="badge mono">${p.path}</span>${bits}</div>
    ${p.error ? html`<p class="dim">${p.error}</p>` : ''}
    ${p.problems.map(x => html`<div><span class="badge">${x.kind}</span> <code class="wrap">${x.detail}</code></div>`)}
    ${p.calls.map(c => html`<div><span class="badge ${c.tone === 'worse' ? 'badge-warn' : ''}">${c.kind}</span> <span class="dim">${c.text}</span></div>`)}
    ${p.slower ? html`<p class="dim">${p.slower}</p>` : ''}${p.heavier ? html`<p class="dim">${p.heavier}</p>` : ''}</div>`;
}

function detailHTML() {
  const r = S.tr.run;
  if (S.tr.error) return errorCallout(S.tr.error);
  if (!r) return nothing();
  const t = r.target;
  const prev = r.previous;
  return html`<article class="card"><div class="detail-head"><div class="badges"><span class="mono dim">${r.id}</span>${verdictBadge(r.verdict)}${t.major ? html`<span class="badge badge-warn">Major version</span>` : ''}${t.dev ? html`<span class="badge">Dev dependency</span>` : ''}</div></div>
    <div class="tabbody stack-12"><div class="facts facts-wide">
      ${fact('Package', html`<b>${t.name}</b> <span class="mono">${steps(t.from, t.to)}</span>`)}
      ${fact('Tried on', html`${short(r.commit)} with ${r.pm} · ${secs(r.secs)} · ${timeAgo(r.createdAt)}`)}
      ${fact('Install scripts', r.scripts ? 'Run' : 'Off')}
      ${comparedWith('tr-sel', prev, 'try of this package', prev ? `, ${steps(prev.from, prev.to)}: ${VERDICT[prev.verdict][1].toLowerCase()}` : '')}</div>
      ${r.summary.length ? html`<div class="callout">${r.verdict === 'breaks' ? ico.alert : ico.check}<div><b>${VERDICT[r.verdict][1]}</b>${r.summary.map(s => html`<br><span class="dim">${s}</span>`)}</div></div>` : ''}
      ${r.install.before.ok ? '' : html`<div class="callout" role="alert">${ico.alert}<div><b>The project did not install before any change.</b><br><span class="dim">So nothing could be compared.</span>${r.install.before.tail.slice(-6).map(l => html`<br><code class="wrap">${l}</code>`)}</div></div>`}
      ${r.install.after && !r.install.after.ok ? html`<div class="callout" role="alert">${ico.alert}<div><b>It did not install with the new version.</b>${r.install.after.tail.slice(-6).map(l => html`<br><code class="wrap">${l}</code>`)}</div></div>` : ''}
      ${r.checks.length ? html`<div class="stack-12"><div class="card-title">Checks, before and after</div>${r.checks.map(checkHTML)}</div>` : ''}
      ${r.pages.length ? html`<div class="stack-12"><div class="card-title">Pages compared · ${plural(r.pages.length, 'page')}</div>${r.pages.map(pageRowHTML)}</div>` : ''}
      ${r.notes.map(n => html`<p class="dim">${n}</p>`)}
      <div><span class="dim">Again:</span>${cmdline(r.startCommand)}</div></div></article>`;
}

export function pageTry() {
  if (S.error && !S.tr.data) return problem('Try', S.error);
  if (!S.tr.data) return loading('Try', 'Reading the tries…');
  const d = S.tr.data;
  return html`<div class="page page-wide">${pageHead('Try', 'One package at a newer version in a throwaway copy, and what changes: what breaks first, then what only looks, calls or performs differently. Your own folder is never touched.')}
    ${lockCard(d, { title: 'Trying an upgrade', why: 'The package manager has to reach its registry to install it, so only a person can allow that, in a terminal.' })}
    ${frame(d, listHTML(), detailHTML())}</div>`;
}
