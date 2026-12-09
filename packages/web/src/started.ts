import { listAiTools, listCases, loadCase, mcpActivity, repoSettings } from '@assay/core';
import { appStartsAtSignIn } from './appshell.js';

/**
 * "Get started": the few things that make Assay useful, each worked out from what is really there (a tool's file, a kept case, a
 * setting, the call log), so nothing is stored and the card goes away by itself when they are all true.
 */

export interface StartStep {
  id: 'ai' | 'case' | 'agent' | 'allow' | 'app';
  title: string;
  why: string;
  done: boolean;
  /** Not needed for Assay to be useful: the card on the timeline doesn't wait for it. */
  optional?: boolean;
  /** What to run, when it is a command. */
  how?: string;
  /** What a button on the card does (the dashboard knows these names). */
  action?: 'connect';
}

export interface Started { steps: StartStep[]; done: number; total: number; /** The steps that matter are all done: the timeline stops showing the card. */ ready: boolean; prompt: string }

const same = (a: string, b: string): boolean => (process.platform === 'linux' ? a === b : a.toLowerCase() === b.toLowerCase());

export function gettingStarted(repo: string): Started {
  const ai = listAiTools().filter(t => t.installed);
  const connected = ai.filter(t => t.connected && t.current);
  const activity = mcpActivity();
  const steps: StartStep[] = [
    {
      id: 'ai', title: 'Connect your AI tool', done: connected.length > 0,
      why: ai.length ? `Found ${ai.map(t => t.name).join(', ')}. Connecting lets your agent call Assay itself.` : 'No AI tool found on this computer. Install one (Claude Code, Codex, Gemini CLI, Cursor, VS Code…) and Assay can connect to it.',
      ...(ai.length ? { action: 'connect' as const, how: 'assay setup' } : {})
    },
    { id: 'case', title: 'Review a branch', done: listCases().some(k => { const c = loadCase(k.id); return !!c && same(c.repo, repo); }), why: 'Open a case file from the timeline: the free checks have already run on every commit.', how: 'assay case' },
    { id: 'agent', title: 'Have your agent use it', done: activity.last !== null, why: 'Ask your agent the prompt below. When it calls Assay, it shows up under Settings → AI tools.' },
    { id: 'allow', title: 'Let Assay run this project’s tests', optional: true, done: repoSettings(repo).allow === true, why: 'Tests, mutation and page checks run this project’s own code, so only you can switch them on, in a terminal.', how: 'assay allow-run' },
    { id: 'app', title: 'Open Assay from your desktop', optional: true, done: appStartsAtSignIn(), why: 'A window of its own, with a Start menu or Dock entry, opening when you sign in.', how: 'assay app' }
  ];
  const done = steps.filter(s => s.done).length;
  return { steps, done, total: steps.length, ready: steps.filter(x => !x.optional).every(x => x.done), prompt: 'Review my current branch with Assay (call the case_open tool). Fix everything it says MUST FIX, then run it again before you tell me you are done.' };
}
