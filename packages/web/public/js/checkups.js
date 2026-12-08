import { S } from './state.js';
import { html, ico, loading, plural, problem, secs, short, sevBadge, tierBadge, timeAgo } from './lib.js';
import { comparedWith, errorCallout, fact, frame, loadRuns, lockCard, nothing, pageHead, selectAct, sinceBadge } from './runlib.js';

/* Checkups: the project checked as it is at one commit, kept, and compared with the checkup before. Reading is free. A checkup
   only reads git and runs nothing, so there is nothing to allow: the page shows the command (with Copy) and starts no run. */

const runUrl = id => `/api/checkups/run?id=${encodeURIComponent(id)}`;
export const loadCheckups = () => loadRuns(S.ck, '/api/checkups', runUrl);
selectAct('ck-sel', S.ck, runUrl);

const TONE = { act: ['danger', 'Something is proven'], decide: ['warn', 'To decide'], clear: ['ok', 'Clear'] };
const TIERS = [['proven', 'Proven'], ['corroborated', 'To decide: two signals agree'], ['hint', 'Hints']];

function listHTML() {
  return html`${S.ck.data.runs.map(r => html`<button class="memrow" data-act="ck-sel" data-id="${r.id}" aria-pressed="${String(S.ck.sel === r.id)}"><span class="mono dim">${short(r.commit)}</span><span><b>${TONE[r.tone][1]}</b><br><span class="dim sub">${timeAgo(r.createdAt)} · ${plural(r.findings, 'finding')}${r.goneCount ? ` · ${r.goneCount} gone` : ''}</span></span><span class="badge badge-${TONE[r.tone][0]}">${r.tone === 'act' ? `${r.proven} proven` : r.tone === 'decide' ? `${r.corroborated} to decide` : 'Clear'}${r.newCount ? ` · ${r.newCount} new` : ''}</span></button>`)}`;
}

function findingHTML(f) {
  return html`<div class="card card-pad stack-12"><div class="badges">${tierBadge(f.tier)}${sevBadge(f.severity)}${sinceBadge(f.since, true)}<span class="badge">${f.check}</span><span class="badge mono">${f.file}:${f.line}</span></div>
    <div><b>${f.title}</b></div>
    ${f.evidence.map(e => html`<div><span class="badge badge-accent">${e.kind}</span> <span class="dim">${e.source}</span><br><code class="wrap">${e.what}</code></div>`)}
    ${f.observed.map(t => html`<p class="dim">${t}</p>`)}</div>`;
}

const inventoryHTML = inv => {
  if (!inv) return '';
  const nothingFound = !inv.pages.length && !inv.endpoints.length && !inv.flows.length;
  return html`<details class="card commits"><summary>Pages and endpoints it found: ${plural(inv.pagesTotal, 'page')}, ${plural(inv.endpointsTotal, 'endpoint')}</summary><div class="tabbody stack-12">
    <div class="facts facts-wide">${fact('App', inv.url ? html`<span class="mono">${inv.url}</span>` : html`<span class="dim">no address given</span>`)}${fact('Frameworks', inv.frameworks.length ? inv.frameworks.join(', ') : html`<span class="dim">none recognised</span>`)}</div>
    ${nothingFound ? html`<p class="dim">No pages or endpoints were found in the files, and none were handed to it.</p>` : ''}
    ${inv.pages.length ? html`<div><b>Pages</b>${inv.pages.map(p => html`<div><span class="mono">${p.path}</span> <span class="dim">${p.from.join(' + ')}${p.file ? ` · ${p.file}` : ''}${p.dynamic ? ' · needs a value' : ''}</span></div>`)}${inv.pagesTotal > inv.pages.length ? html`<p class="dim">${inv.pagesTotal - inv.pages.length} more are kept but not listed here.</p>` : ''}</div>` : ''}
    ${inv.endpoints.length ? html`<div><b>Endpoints</b>${inv.endpoints.map(e => html`<div><span class="mono">${e.method} ${e.path}</span> <span class="dim">${e.from.join(' + ')}${e.file ? ` · ${e.file}` : ''}</span></div>`)}${inv.endpointsTotal > inv.endpoints.length ? html`<p class="dim">${inv.endpointsTotal - inv.endpoints.length} more are kept but not listed here.</p>` : ''}</div>` : ''}
    ${inv.flows.length ? html`<div><b>Flows</b>${inv.flows.map(f => html`<div><span class="mono">${f.name}</span> <span class="dim">${plural(f.steps, 'step')}${f.skipped ? `, ${f.skipped} left out` : ''} · from ${f.file}</span></div>`)}</div>` : ''}
    ${inv.notes.map(n => html`<p class="dim">${n}</p>`)}</div></details>`;
};

function detailHTML() {
  const r = S.ck.run;
  if (S.ck.error) return errorCallout(S.ck.error);
  if (!r) return nothing();
  const s = r.summary;
  const tone = TONE[s.tone];
  return html`<article class="card"><div class="detail-head"><div class="badges"><span class="mono dim">${r.id}</span><span class="badge badge-${tone[0]}">${tone[1]}</span>${r.previous ? html`<span class="badge ${s.new ? 'badge-warn' : ''}">${s.new} new</span>` : html`<span class="badge">First checkup</span>`}</div></div>
    <div class="tabbody stack-12"><div class="facts facts-wide">${fact('Checked', html`${short(r.commit)}${r.branch ? html` on <span class="mono">${r.branch}</span>` : ''} · ${timeAgo(r.createdAt)}`)}
      ${fact('Found', `${plural(s.proven, 'proven problem')}, ${s.corroborated} to decide, ${plural(s.hints, 'hint')}`)}
      ${r.uncommitted ? fact('Not included', `${plural(r.uncommitted, 'uncommitted change')}: a checkup reads the commit, not the folder`) : ''}
      ${comparedWith('ck-sel', r.previous && { ...r.previous, commit: r.previous.head }, 'checkup', r.previous && r.previous.head === r.commit ? ', the same commit' : '')}</div>
      ${TIERS.map(([tier, label]) => { const list = r.findings.filter(f => f.tier === tier); return list.length ? html`<div class="stack-12"><div class="card-title">${label} · ${list.length}</div>${list.map(findingHTML)}</div>` : ''; })}
      ${r.findings.length ? '' : html`<div class="callout">${ico.check}<div><b>Nothing proven or corroborated.</b> <span class="dim">A checkup only knows what its checks look for, so this is not proof that nothing is wrong.</span></div></div>`}
      ${r.gone.length ? html`<div class="callout">${ico.check}<div><b>${plural(r.gone.length, 'finding')} gone since the last checkup</b>${r.gone.map(g => html`<br><span class="dim">${g.title}: <span class="mono">${g.file}</span></span>`)}</div></div>` : ''}
      ${inventoryHTML(r.inventory)}
      <div><b>Checks that ran</b>${r.checks.map(c => html`<div><span class="mono">${c.id}</span> <span class="dim">${plural(c.files, 'file')} · ${secs(c.secs)}</span>${c.notes.map(n => html`<br><span class="dim sub">${n}</span>`)}</div>`)}</div></div></article>`;
}

export function pageCheckups() {
  if (S.error && !S.ck.data) return problem('Checkups', S.error);
  if (!S.ck.data) return loading('Checkups', 'Reading the checkups…');
  const d = S.ck.data;
  return html`<div class="page page-wide">${pageHead('Checkups', 'The whole project checked as it is at one commit: committed keys and secrets today, more checks as they join. Each checkup is compared with the one before.')}
    ${lockCard(d, { needsAllow: false, why: 'A checkup only reads what git holds at that commit and runs nothing, so it needs no yes.' })}
    ${frame(d, listHTML(), detailHTML())}</div>`;
}
