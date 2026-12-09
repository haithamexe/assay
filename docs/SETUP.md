# Connect your AI tool

Assay is most useful when your coding agent can call it: the agent reviews its own work before it says it is done. This page is the short way to connect it, check that it is connected and take it out again. Back to the [README](../README.md).

## The short way

```bash
npm install -g @haithamexe/assay
assay setup
```

`assay setup` looks for the AI tools on your computer and connects Assay to each one it finds. It says what it did for every tool, and which ones need a restart to pick it up. `assay setup --list` shows what it found without changing anything.

| Tool | How Assay connects | Restart |
|---|---|---|
| Claude Code | `claude mcp add` (user scope) | No: a new session picks it up |
| Claude Desktop | one entry in `claude_desktop_config.json` | Yes |
| Cursor | one entry in `~/.cursor/mcp.json` | Yes |
| Windsurf | one entry in its `mcp_config.json` | Yes |
| VS Code (Copilot) | one entry in the user `mcp.json` | Yes |
| Codex | `codex mcp add` | No: a new session picks it up |
| Gemini CLI | `gemini mcp add` (user scope) | No: a new session picks it up |

One tool only: `assay setup cursor`. Take Assay out again: `assay setup --undo` (or `assay setup cursor --undo`).

## In the dashboard

Open the dashboard (`assay dashboard`, or the desktop app) and go to **Settings → AI tools**. Each tool is a row: *Connected*, *Old copy* (it runs another copy of Assay, so Update points it at this one), *Not connected* or *Not found*, with a Connect, Update or Disconnect button. A line under the table says when an agent last called Assay and which one. On the **Timeline** a *Get started* card walks through the same steps (connect, review a branch, have your agent use it) and gives you the sentence to hand your agent; it goes away when it is done.

## What it does to your settings

Connecting is the one place Assay writes to another program's settings, so it is deliberately small:

- **Only when you ask.** A click on Connect or a command you type. Assay never does it by itself, not at install and not when it starts.
- **One entry.** It adds a server called `assay` and nothing else; every other server in the file stays exactly as it was, and so do your comments, other settings and Windows line endings.
- **A copy first.** The first time, the original is kept beside the file as `<file>.assay-backup`.
- **Whole or not at all.** The file is replaced in one step, so a crash can't leave half of it. A file that is not valid JSON is left alone, with the reason.
- **Disconnect takes only that entry out.**
- Assay can't switch on running your code this way: that stays a terminal command ([`allow-run`](GETTING-STARTED.md#2-turn-on-proof-once-per-repository)).

## Check that it works

```bash
assay doctor
```

Every row says what it found; a row that needs something shows the command to run (`fix: assay setup`). In Settings the same rows have a *Copy* button. Then ask your agent to *review the current branch with Assay (call the case_open tool)*. When it does, **Settings → AI tools** shows "Last call just now". The log behind that line is `~/.assay/mcp-calls.jsonl`: the tool's name, the client's name, how long it took and whether it worked, never what was asked or answered; it is trimmed to the last few hundred calls.

## Updates

```bash
assay update --check   # asks the npm registry for the newest version
assay update           # the same, then installs it: npm install -g @haithamexe/assay@latest
```

The dashboard has the same under **Settings → Updates**, as a *Check for updates* button. This is the only request Assay makes to the internet by itself, and only when you ask; it reads one version number and sends nothing about you or your project. After an update, run `assay setup` again if the dashboard shows an *Old copy*.

## Not on the list?

Any other MCP client: run `assay-mcp` as a stdio server (`assay mcp` prints the exact command for your install). More in the [MCP guide](MCP.md).
