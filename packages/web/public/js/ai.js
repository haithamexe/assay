import { ACT, S, render } from './state.js';
import { api, html, ico, morph, timeAgo } from './lib.js';

/* Which AI tools Assay is connected to, one-click connect, what called it last, the get-started list and the update check.
   Connecting writes to another program's settings, so only a press of a button does it (and `assay setup` in a terminal); the page
   sends a tool's id from a fixed list and the server writes only Assay's own entry. */

const cmdline = cmd => html`<div class="cmdline"><code>${cmd}</code><button class="btn btn-sm" data-act="copycmd" data-cmd="${cmd}">${ico.copy} Copy</button></div>`;

export async function loadAi() {
  try { S.ai.data = await api('/api/ai'); S.ai.error = null; } catch (e) { S.ai.error = e.message; }
}

export async function loadStarted() {
  try { S.started = await api('/api/started'); } catch { S.started = null; }
}

const stateOf = t => (!t.installed ? { badge: '', label: 'Not found', cls: '' }
  : t.connected && t.current ? { badge: ico.check, label: 'Connected', cls: 'badge-ok' }
    : t.connected ? { badge: '', label: 'Old copy', cls: 'badge-warn' }
      : { badge: '', label: 'Not connected', cls: '' });

function activityLine(a) {
  if (!a || !a.last) return html`<p class="dim">No AI tool has called Assay yet. Ask your agent to review your branch; its first call shows up here.</p>`;
  const l = a.last;
  return html`<p>${ico.check} <b>Last call ${timeAgo(l.at)}</b> · <code>${l.tool}</code> from <code>${l.client}</code> <span class="dim">· ${a.today} in the last day</span></p>`;
}

export function aiSection() {
  const d = S.ai.data;
  if (S.ai.error && !d) return html`<section class="section"><h2 class="section-title">AI tools</h2><p class="dim">${S.ai.error}</p></section>`;
  if (!d) return html`<section class="section"><h2 class="section-title">AI tools</h2><p class="dim">Looking…</p></section>`;
  const found = d.tools.filter(t => t.installed);
  const todo = found.filter(t => !t.connected || !t.current);
  return html`<section class="section"><h2 class="section-title">AI tools ${found.length && !todo.length ? html`<span class="badge badge-ok">${ico.check} Connected</span>` : ''}</h2>
    <div class="card"><div class="table-wrap"><table class="table"><thead><tr><th>Tool</th><th>State</th><th></th></tr></thead><tbody>${d.tools.map(t => {
      const s = stateOf(t);
      return html`<tr><td><b>${t.name}</b></td><td><span class="badge ${s.cls}">${s.badge}${s.label}</span></td><td class="num">${t.installed
        ? (t.connected && t.current
          ? html`<button class="btn btn-sm" data-act="aiDisconnect" data-id="${t.id}">Disconnect</button>`
          : html`<button class="btn btn-sm btn-primary" data-act="aiConnect" data-id="${t.id}">${t.connected ? 'Update' : 'Connect'}</button>`)
        : html`<span class="dim">Install it first</span>`}</td></tr>`;
    })}</tbody></table></div>
      <div class="card-pad stack-12">${activityLine(d.activity)}
        ${todo.length > 1 ? html`<div class="toolbar"><button class="btn btn-primary" data-act="aiConnectAll">Connect all ${todo.length} found tools</button></div>` : ''}
        ${S.ai.msg ? html`<p role="status"><b>${S.ai.msg}</b></p>` : ''}
        ${d.serverFound ? '' : html`<p class="dim">The MCP server file is missing, so nothing can be connected. Reinstall Assay (npm install -g @haithamexe/assay).</p>`}
        <p class="dim">Connecting adds one entry, <code>assay</code>, to the tool’s own settings. Every other server in that file stays, a copy of the original is kept beside it (<code>…assay-backup</code>), and Disconnect takes only that entry out. Assay never does this by itself. In a terminal: <code>assay setup</code>, <code>assay setup --undo</code>.</p></div></div></section>`;
}

function stepRow(s) {
  return html`<div class="keptrow"><span class="dot-tone ${s.done ? '' : 'todo'}" title="${s.done ? 'Done' : 'To do'}"></span><span class="kept-main"><b>${s.title}</b>${s.optional ? html` <span class="dim">· optional</span>` : ''}<br><span class="dim">${s.why}</span>${!s.done && s.how ? cmdline(s.how) : ''}</span>${!s.done && s.action === 'connect' ? html`<button class="btn btn-sm btn-primary" data-act="aiConnectAll">Connect</button>` : s.done ? html`<span class="badge badge-ok">${ico.check} Done</span>` : ''}</div>`;
}

/** The list of steps, as a card with the prompt to give an agent. */
export function startedCard(title) {
  const g = S.started;
  if (!g) return '';
  return html`<div class="card"><div class="card-head"><span class="card-title">${title || 'Get started'} · ${g.done} of ${g.total}</span><span class="dim">Worked out from what is on this computer; it goes away when it is done.</span></div>
    ${g.steps.map(stepRow)}
    <div class="card-pad stack-12"><span class="dim">Then give your agent this:</span><textarea class="brief" readonly rows="2" aria-label="What to give your agent">${g.prompt}</textarea><div class="toolbar"><button class="btn btn-sm" data-act="copycmd" data-cmd="${g.prompt}">${ico.copy} Copy for your agent</button></div></div></div>`;
}

export function updateSection() {
  const u = S.update;
  const v = S.settings ? S.settings.version : '';
  return html`<section class="section"><h2 class="section-title">Updates</h2><div class="card card-pad stack-12">
    <div class="facts facts-wide"><div class="k">Installed</div><div>Assay ${v}</div></div>
    ${u ? (u.error ? html`<p class="dim">${u.error}</p>` : u.newer ? html`<div class="callout">${ico.branch}<div><b>Assay ${u.latest} is out.</b> You have ${u.current}. Close the Assay window, then run this in a terminal:${cmdline(u.command)}</div></div>` : html`<p role="status">${ico.check} <b>You have the newest release</b> (${u.current}).</p>`) : ''}
    <div class="toolbar"><button class="btn btn-sm" data-act="checkUpdate">Check for updates</button><span class="dim">Asks the npm registry for the newest version. Assay never does this by itself.</span></div></div></section>`;
}

async function after(r) {
  S.ai.data = { tools: r.tools, activity: r.activity, serverFound: r.serverFound };
  S.ai.msg = r.results.map(x => `${x.name}: ${x.message}`).join(' · ');
  await loadStarted();
}

ACT.aiConnect = async el => {
  await morph(el, async () => { const r = await api('/api/ai/connect', { id: el.dataset.id }); await after(r); return { ok: r.results.every(x => x.ok), label: r.results.every(x => x.ok) ? 'Connected' : 'Failed' }; }, { busy: 'Connecting…' });
  render();
};
ACT.aiConnectAll = async el => {
  await morph(el, async () => { const r = await api('/api/ai/connect', { all: true }); await after(r); return { ok: r.results.every(x => x.ok), label: r.results.every(x => x.ok) ? 'Connected' : 'Some failed' }; }, { busy: 'Connecting…' });
  render();
};
ACT.aiDisconnect = async el => {
  await morph(el, async () => { const r = await api('/api/ai/disconnect', { id: el.dataset.id }); await after(r); return { ok: r.results.every(x => x.ok), label: 'Disconnected' }; }, { busy: 'Disconnecting…' });
  render();
};
ACT.checkUpdate = async el => {
  await morph(el, async () => { S.update = await api('/api/update'); return { ok: !S.update.error, label: S.update.error ? 'Couldn’t check' : S.update.newer ? 'Update found' : 'Up to date' }; }, { busy: 'Checking…' });
  render();
};
