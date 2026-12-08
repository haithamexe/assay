import { S } from './state.js';
import { html, ico, loading, plural, problem, secs, short, sevBadge, tierBadge, timeAgo } from './lib.js';
import { cmdline, comparedWith, errorCallout, fact, frame, loadRuns, lockCard, nothing, pageHead, selectAct, sinceBadge } from './runlib.js';

/* Attack: the runs of `assay attack` kept for this project: what was proven against an app that was running, the request that shows
   each, which are new, and which the last run found and this one didn't. Reading is free. Sending requests to a running app is not
   done here: the page shows the command (with Copy) and, for the checks that change data, the separate yes only a terminal can give. */

const runUrl = id => `/api/runs/run?kind=attack&id=${encodeURIComponent(id)}`;
export const loadAttack = () => loadRuns(S.at, '/api/runs?kind=attack', runUrl);
selectAct('at-sel', S.at, runUrl);

function listHTML() {
  return html`${S.at.data.runs.map(r => html`<button class="memrow" data-act="at-sel" data-id="${r.id}" aria-pressed="${String(S.at.sel === r.id)}"><span class="mono dim">${short(r.commit)}</span><span><b>${r.url}</b><br><span class="dim sub">${timeAgo(r.createdAt)} · ${plural(r.requests, 'request')} · ${r.writes ? 'reads and writes' : 'reads only'}${r.goneCount ? ` · ${r.goneCount} gone` : ''}</span></span><span class="badge ${r.proven ? 'badge-danger' : r.findings ? 'badge-warn' : 'badge-ok'}">${r.proven ? `${r.proven} proven` : r.findings ? `${r.findings} to look at` : 'Nothing found'}${r.newCount ? ` · ${r.newCount} new` : ''}</span></button>`)}`;
}

function findingHTML(f) {
  return html`<div class="card card-pad stack-12"><div class="badges">${tierBadge(f.tier)}${sevBadge(f.severity)}${sinceBadge(f.since, true)}<span class="badge">${f.check}</span>${f.where ? html`<span class="badge mono">${f.where}</span>` : ''}</div>
    <div><b>${f.title}</b></div>
    <div><span class="dim">Shown by:</span><br><code class="wrap">${f.proof}</code></div>
    <p class="dim">${f.fix}</p></div>`;
}

function detailHTML() {
  const r = S.at.run;
  if (S.at.error) return errorCallout(S.at.error);
  if (!r) return nothing();
  const proven = r.findings.filter(f => f.tier === 'proven');
  const rest = r.findings.filter(f => f.tier !== 'proven');
  const fresh = r.findings.filter(f => f.since === 'new').length;
  return html`<article class="card"><div class="detail-head"><div class="badges"><span class="mono dim">${r.id}</span><span class="badge ${proven.length ? 'badge-danger' : 'badge-ok'}">${proven.length ? `${proven.length} proven` : 'Nothing proven'}</span>${r.previous && r.findings.length ? html`<span class="badge ${fresh ? 'badge-warn' : ''}">${fresh} new</span>` : ''}${r.writes ? html`<span class="badge badge-accent">Reads and writes</span>` : ''}</div></div>
    <div class="tabbody stack-12"><div class="facts facts-wide">
      ${fact('App', html`<span class="mono">${r.url}</span>`)}
      ${fact('Endpoints from', html`${short(r.commit)} <span class="dim">(the app is whatever was running then)</span>`)}
      ${fact('Sent', `${plural(r.requests, 'request')} · ${secs(r.secs)} · ${timeAgo(r.createdAt)}`)}
      ${comparedWith('at-sel', r.previous, 'attack on this address', r.previous ? `, ${plural(r.previous.findings, 'finding')} then` : '')}</div>
      ${proven.length ? html`<div class="stack-12"><div class="card-title">Proven · ${proven.length}</div>${proven.map(findingHTML)}</div>` : ''}
      ${rest.length ? html`<div class="stack-12"><div class="card-title">To look at, it depends on what was meant · ${rest.length}</div>${rest.map(findingHTML)}</div>` : ''}
      ${r.findings.length ? '' : html`<div class="callout">${ico.check}<div><b>Nothing found.</b> <span class="dim">It only tried what is listed below, so this is not proof that the app is safe.</span></div></div>`}
      ${r.gone && r.gone.length ? html`<div class="callout">${ico.check}<div><b>${plural(r.gone.length, 'finding')} found last time and not now</b>${r.gone.map(g => html`<br><span class="dim">${g.title}</span>`)}</div></div>` : ''}
      ${r.tried.length ? html`<div><b>Tried</b>${r.tried.map(t => html`<div class="dim">${t}</div>`)}</div>` : ''}
      ${r.skipped.length ? html`<div><b>Not tried</b>${r.skipped.map(t => html`<div class="dim">${t}</div>`)}</div>` : ''}
      <div><span class="dim">Again:</span>${cmdline(r.startCommand)}</div></div></article>`;
}

export function pageAttack() {
  if (S.error && !S.at.data) return problem('Attack', S.error);
  if (!S.at.data) return loading('Attack', 'Reading the attack runs…');
  const d = S.at.data;
  return html`<div class="page page-wide">${pageHead('Attack', 'A security pass on an app that is already running on this computer: headers, cookies, script in the address, error pages, other people’s records. Each run is compared with the one before.')}
    ${lockCard(d, { title: 'Attacking an app', why: 'It sends real requests to the app you name, so only a person can switch it on, in a terminal.' })}
    ${frame(d, listHTML(), detailHTML())}</div>`;
}
