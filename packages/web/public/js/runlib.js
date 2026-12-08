import { ACT, S, render, sync } from './state.js';
import { api, html, ico, plural, short, timeAgo } from './lib.js';

/* What the Checkups, Tests, Attack and Try screens share: the command with Copy, the card that says how to start a run (and that
   only a person's terminal can allow it), the list-and-detail frame and the pieces of a run. These screens show kept runs and
   start nothing: there is no button here that runs anything, only commands to copy. Every value from a run goes through `html`. */

export const cmdline = cmd => html`<div class="cmdline"><code>${cmd}</code><button class="btn btn-sm" data-act="copycmd" data-cmd="${cmd}">${ico.copy} Copy</button></div>`;
export const sinceBadge = (s, withFirst) => (s === 'new' ? html`<span class="badge badge-warn">New</span>` : s === 'before' ? html`<span class="badge">There before</span>` : s === 'first' && withFirst ? html`<span class="badge">First</span>` : '');
export const toneBadge = (tone, text) => html`<span class="badge ${tone ? `badge-${tone}` : ''}">${text}</span>`;


/** A fact row for the `facts` grid. */
export const fact = (k, v) => html`<div class="k">${k}</div><div>${v}</div>`;

/**
 * How to start a run. `d` is what the server sent: `allowed`, `allowCommand`, `commands` [{label, command}], `extras` [{id, on, label, command}]
 * (the separate yes a kind needs) and `tips`. `o`: `title` ("Running tests"), `why` (one sentence on why a person has to say yes),
 * `needsAllow` (false for a checkup, which only reads git).
 */
export function lockCard(d, o) {
  const cmds = (d.commands || []).map(c => html`<div><span class="dim">${c.label}:</span>${cmdline(c.command)}</div>`);
  const extras = (d.extras || []).map(x => (x.on
    ? html`<p class="dim">${ico.check} ${x.label}: switched on in this project.</p>`
    : html`<div><span class="dim">${x.label}: needs a yes of its own.</span>${cmdline(x.command)}</div>`));
  const tips = (d.tips || []).map(t => html`<p class="dim">${t}</p>`);
  if (o.needsAllow === false) {
    return html`<div class="card card-pad stack-12"><div class="card-title">Run it</div><p class="dim limit-copy">${o.why} Run it in a terminal, in this project:</p>${cmds}${tips}</div>`;
  }
  if (d.allowed) {
    return html`<div class="card card-pad stack-12"><div class="card-title">Run it</div><p class="dim limit-copy">Running this project’s code is switched on. Run it in a terminal, in this project:</p>${cmds}${extras}${tips}</div>`;
  }
  return html`<div class="callout">${ico.lock}<div><b>${o.title} needs your OK first.</b><br><span class="dim">${o.why} Only a person can switch it on, in a terminal. Nothing in this dashboard, and nothing an agent can do, switches it on.</span><br><span class="dim">First, running this project’s code:</span>${cmdline(d.allowCommand)}<span class="dim">Then:</span>${cmds}${extras}${tips}</div></div>`;
}

/** The runs on the left and the open one on the right, or the empty state. */
export const frame = (d, list, detail) => (d.runs.length ? html`<div class="mem"><div class="card"><div>${list}</div></div>${detail}</div>` : html`<div class="zero">No runs kept yet.</div>`);

export const pageHead = (title, sub) => html`<div class="page-head"><div><h1 class="page-title">${title}</h1><p class="page-sub">${sub}</p></div></div>`;

export const errorCallout = message => html`<div class="callout" role="alert">${ico.alert}<div><b>That run couldn’t be read.</b><br><span class="dim">${message}</span></div></div>`;
export const nothing = () => html`<div class="card card-pad"><p class="dim">Nothing to show.</p></div>`;

/** "Compared with" with a link that opens that run, or a line saying there is nothing before it. */
export const comparedWith = (act, previous, what, extra) => (previous
  ? html`<div class="k">Compared with</div><div><button class="linkbtn" data-act="${act}" data-id="${previous.id}">${previous.id}</button> <span class="dim">(${timeAgo(previous.createdAt)}${previous.commit ? `, ${short(previous.commit)}` : ''}${extra || ''})</span></div>`
  : html`<div class="k">Compared with</div><div class="dim">nothing yet: this is the first ${what}</div>`);

/**
 * Loads a screen's list and the run that is open. `st` is the screen's slice of S ({data, run, sel, error}); `listUrl` and `runUrl(id)` are API paths.
 * The open run is remembered between visits and falls back to the newest when it is gone.
 */
export async function loadRuns(st, listUrl, runUrl) {
  st.data = await api(listUrl);
  const ids = st.data.runs.map(r => r.id);
  if (!st.sel || !ids.includes(st.sel)) st.sel = ids[0] || null;
  await loadOne(st, runUrl);
}

export async function loadOne(st, runUrl) {
  st.run = null;
  st.error = null;
  if (!st.sel) return;
  try { st.run = await api(runUrl(st.sel)); } catch (e) { st.error = e.message; }
}

/** The click that opens a run from the list or from "Compared with". */
export function selectAct(name, st, runUrl) {
  ACT[name] = async el => {
    st.sel = el.dataset.id;
    sync();
    await loadOne(st, runUrl);
    render();
  };
}

export { plural, short };
