import { AI_TOOL_IDS, ago, checkForUpdate, connectAiTools, disconnectAiTools, listAiTools, mcpActivity, parseAiToolId, realAiEnv, UPDATE_COMMAND } from '@assay/core';
import type { AiResult, AiToolId } from '@assay/core';
import { bold, dim, green, red, yellow } from './format.js';

export const SETUP_HELP = `${bold('assay setup')}  connect Assay to your AI tools

  assay setup                connect Assay's MCP server to every AI tool found on this computer
  assay setup <tool>         connect just one (${AI_TOOL_IDS.join(', ')})
  assay setup --list         show which tools are connected, and the last time one called Assay
  assay setup --undo         take Assay out of every tool again (or: assay setup --undo <tool>)

Assay never connects by itself: this command and the dashboard's Connect button are the only things that write to an AI tool's settings.
Each tool's own file is read whole, only the "assay" entry is added or removed, every other server stays, and a copy of the original is kept once next to it (…assay-backup).`;

function table(): string[] {
  const act = mcpActivity();
  return listAiTools().map(t => {
    const state = !t.installed ? dim('not found')
      : t.connected && t.current ? green('connected')
        : t.connected ? yellow('points at an old copy: assay setup updates it')
          : yellow('installed, not connected');
    return `  ${t.name.padEnd(18)} ${state}`;
  }).concat(act.last ? ['', dim(`  Last call to Assay: ${ago(act.last.at)} (${act.last.tool}, from ${act.last.client}). ${act.today} in the last day.`)] : ['', dim('  No AI tool has called Assay yet.')]);
}

function lines(rs: AiResult[]): string[] {
  return rs.map(r => `  ${r.ok ? green('✓') : red('✗')} ${r.name.padEnd(18)} ${r.message}`);
}

export async function runSetup(flags: Record<string, string | true>, pos: string[]): Promise<void> {
  if (flags.help) { console.log(SETUP_HELP); return; }
  const named = pos.slice(1).map(s => ({ s, id: parseAiToolId(s) }));
  const bad = named.find(n => !n.id);
  if (bad) throw new Error(`"${bad.s}" isn't a tool Assay knows. Try one of: ${AI_TOOL_IDS.join(', ')}`);
  const ids = named.map(n => n.id) as AiToolId[];
  if (flags.list) { console.log(['AI tools', ...table()].join('\n')); return; }
  if (flags.undo) {
    const rs = await disconnectAiTools(ids.length ? ids : undefined);
    console.log(rs.length ? lines(rs).join('\n') : 'Assay wasn’t connected to any tool.');
    if (rs.some(r => !r.ok)) process.exitCode = 1;
    return;
  }
  const env = realAiEnv();
  if (!env.script) throw new Error('The MCP server file is missing (packages/mcp/dist). Run npm run build, or reinstall Assay.');
  const before = listAiTools(env);
  if (!ids.length && !before.some(t => t.installed)) {
    console.log(`No AI tool found on this computer. Assay looks for: ${before.map(t => t.name).join(', ')}.\nInstall one, then run assay setup again; or add the server by hand: assay mcp`);
    return;
  }
  const rs = await connectAiTools(ids.length ? ids : undefined, env);
  console.log(lines(rs).join('\n'));
  if (rs.some(r => r.ok && !/Already/.test(r.message))) console.log(dim('\n  Ask your agent: “Review my branch with Assay”. Undo any time: assay setup --undo'));
  if (rs.some(r => !r.ok)) process.exitCode = 1;
}

export async function runUpdate(flags: Record<string, string | true>, current: string): Promise<void> {
  const c = await checkForUpdate(current);
  if (c.error) { console.log(`${yellow('!')} ${c.error}\n  Assay ${current} is installed. To update by hand: ${UPDATE_COMMAND}`); process.exitCode = 1; return; }
  if (!c.newer) { console.log(`${green('✓')} Assay ${current} is the newest release${c.latest && c.latest !== current ? ` (npm has ${c.latest})` : ''}.`); return; }
  console.log(`A newer Assay is out: ${bold(c.latest as string)} (you have ${current}).`);
  if (flags.check) { console.log(`  To update: ${UPDATE_COMMAND}`); return; }
  const env = realAiEnv();
  const npm = env.which('npm');
  if (!npm) { console.log(`  npm isn't on the PATH. Update with: ${UPDATE_COMMAND}`); process.exitCode = 1; return; }
  console.log(dim('  Close the Assay window first if it is open: on Windows a running program can’t be replaced.\n  Running: npm install -g @haithamexe/assay@latest'));
  const r = await env.run(npm, ['install', '-g', '@haithamexe/assay@latest']);
  console.log(r.ok ? `${green('✓')} Updated to ${c.latest}. Run assay app to open it again.` : `${red('✗')} npm said: ${r.out}\n  Try by hand: ${UPDATE_COMMAND}`);
  if (!r.ok) process.exitCode = 1;
}
