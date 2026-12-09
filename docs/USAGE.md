# Usage

Every command and flag. Back to the [README](../README.md). New here? Start with [Getting started](GETTING-STARTED.md).

```
assay <command> [range] [options]
```

All commands act on the repository in the current folder, or on `--repo <dir>`.

## Ranges

A range says which commits to review.

| You write | Meaning |
|---|---|
| nothing | This branch since it left the default branch (`origin/HEAD`, `main`, `master`, `develop`, `trunk`: the first one found). On the default branch itself: the last 5 commits. |
| `A..B` | The commits in `B` that are not in `A` |
| `A...B` | `B` since `A` and `B` last met |
| one revision (`3c9f118`, `HEAD~2`, a branch) | Just that commit |
| `--last N` | The last `N` commits (instead of a range) |

Merge commits are left out, because their diff is a combined one (the report says how many). A range may hold at most 200 commits (`--max` raises it, up to 1000). Anything that looks like an option, or isn't a commit or branch name, is refused before it reaches git.

## Reviewing

| Command | What it does |
|---|---|
| `assay case [range]` | Runs the free checks over the range and prints the verdict and the ranked findings. Reads git only, uses no tokens. Saves the case. |
| `assay timeline` | One row per recent commit: files, lines, findings by tier, risk. Instant for commits seen before. |
| `assay checkup` | The project as it is, not a change: what is wrong in the committed files now, each marked new or already there since the last checkup, and the pages, endpoints and flows the project describes. Reads git only, runs nothing. Flags: `--url`, `--pages`, `--har`, `--flow`, `--openapi`, `--ref`, `--fail-on new\|any`, `--no-save`, `--json`, `--all`. `assay checkup list` shows the ones kept. [Project mode](PROJECT-MODE.md) |
| `assay secrets` | Only the secrets check of a checkup: keys, key files and `.env` files committed in tracked files |
| `assay show <finding>` | One finding in full: the changed lines (the marked line is the one it is about), what was observed against what is only inferred, why it ranks where it does, each piece of evidence and how to replay it. |
| `assay brief [range]` | The short list an agent should work from: must fix, should fix, ask the person. Hints are left out. About 200 tokens. |
| `assay report [range]` | Writes a one-file HTML case file (fonts embedded, nothing to host). |
| `assay replay <evidence>` | Runs the check that produced a piece of evidence again from scratch and says whether it reproduces. Exit code 1 if it does not. |
| `assay resolve <finding> dismissed\|intended\|reopen` | Your call on a finding. `dismissed` is a false alarm, `intended` means it is meant. Either stops it counting against the verdict. A proven finding can only be dismissed here, by you; an agent can't. |
| `assay cases` | The cases kept so far. |

Options for these:

| Option | |
|---|---|
| `--repo <dir>` | The repository (default: the current folder) |
| `--last <n>`, `--max <n>` | See ranges |
| `--json` | Machine-readable output |
| `--all` | List every finding (default: the top 10) |
| `--fresh` | Ignore the saved analysis of each commit and run the checks again |
| `--fail-on blocked\|mergeable` | Exit with code 2 if the verdict is blocked, or is anything but clear |
| `--case <id>` | For `show`, `replay`, `resolve`: use this case instead of the newest one that has the finding |
| `--ref <rev>`, `--limit <n>` | For `timeline`: where to start and how many commits (default 20) |
| `--out <file>`, `--open` | For `report`: where to write it, and open it when done (default `~/.assay/reports/<case>.html`) |

A finding can be written with or without its `f-` prefix (`f-1a2b3c4d` or `1a2b3c4d`). Evidence ids add a number: `f-1a2b3c4d.2`.

## Proof

| Command | What it does |
|---|---|
| `assay allow-run` | Your opt-in for this repository. Prints what Assay found (test command, dev server, pages, browser) and what it will do. Settings are kept in `~/.assay/repos.json`. |
| `assay try <package>[@version]` | Installs a new version of one dependency in a throwaway copy and says what breaks or changes: the type check, the build, the tests and the pages, before and after, in two copies of a commit. A tag (`next`) or a partial version (`19`) is resolved by the package manager. Flags: `--ref`, `--pages`, `--no-pages`, `--no-tests`, `--scripts` (let install scripts run), `--fail-on breaks\|changes`, `--json`. Needs `assay allow-run` **and** `assay allow-run --network`. [Project mode](PROJECT-MODE.md#try-an-upgrade-assay-try) |
| `assay gremlins [--url <address> \| --ref <commit> [--base <commit>]]` | A headless browser clicks and types nonsense through your app, seeded, and reports each problem with the steps that led to it. `--url` goes through an app that is already running; with a commit, Assay starts your dev server in a clean copy, and with `--base` runs the same seed at both and reports only what is new. Flags: `--actions`, `--seed`, `--page`, `--phone`, `--bold`, `--no-save`, `--fail-on high\|medium\|low`, `--json`, `--all`. A session for a signed-in app goes in `ASSAY_SESSION_COOKIE` / `ASSAY_SESSION_AUTHORIZATION` (with `--url` only). Each run is kept and compared with the last: `assay gremlins list`, `show [<run>]`, and `replay <run> [--finding g-…] [--url …]` does the recorded steps again exactly. Needs `assay allow-run` **and** `assay allow-run --writes`. [Project mode](PROJECT-MODE.md#gremlins-assay-gremlins) |
| `assay attack --url <address>` | A security pass on your running app (on this computer only): headers, cookies, CORS, script in the address, stack traces and SQL errors; with a session in `ASSAY_SESSION_COOKIE`, calls that answer without it and other ids; with `--writes`, also saved script, CSRF, wrong passwords and broken bodies. Flags: `--pages`, `--har`, `--openapi`, `--ref`, `--no-browser`, `--fail-on high\|medium\|low`, `--json`, `--all`. Needs `assay allow-run`; `--writes` also needs `assay allow-run --writes`. [Project mode](PROJECT-MODE.md#attack-my-app-assay-attack) |
| `assay test` | Runs the project's own tests once, at one commit (HEAD by default) in a clean copy, and reads the runner's own report: how many passed, and each failure with its file, line, message, expected and actual (vitest, jest, node:test, pytest and go in full; other runners from what they print). `--coverage` adds the share of lines the tests ran and the least covered files. Exit code 1 when a test fails. [Below](#assay-test) |
| `assay prove [range]` | Runs the project's own tests at the base and at the head. A regression is proven, and traced to the first commit where the tests fail. If the head is green, it also reverts risky hunks and mutates the changed lines. |
| `assay look [range]` | Opens the pages in a real browser at the base and at the head and reports what is new at the head: layout, contrast, accessibility, errors, failed requests, a slower or heavier page, a call made more often, a new warning, text a changed line wrote that no translation file has. It also lists what changed underneath (calls, warnings, title). |

`allow-run` options:

| Option | |
|---|---|
| `--command "<cmd>"` | The test command to run, typed by you and run exactly as typed through the shell. Without it, Assay finds one: `npm`/`pnpm`/`yarn`/`bun test` when `package.json` has a `test` script, `python -m pytest` when it looks like a pytest project, `go test ./...`, `cargo test`, `dotnet test`, `mvn -B -q test`, Gradle, `deno test`, `bundle exec rspec`, `make test`. |
| `--timeout <seconds>` | How long one run may take (default 300) |
| `--serve "<cmd>"` | The command that starts the dev server for `look`. `{port}` is replaced and `PORT` is set. Without it: `dev` or `start` from `package.json`, else the HTML files are served as they are. |
| `--pages "/,/cart"` | Paths to open (default: the HTML files the range changed, or `/` for a dev server) |
| `--browser <path>` | A Chromium-based browser, if Assay can't find one (also `ASSAY_BROWSER`) |
| `--here` | Also let `assay test --here` run the tests in this folder, uncommitted work included (without it, `assay test` only runs in a clean copy) |
| `--writes` | Also let `assay attack --writes` send requests that change data (without it, `assay attack` only reads), and let `assay gremlins` click and type (without it, gremlins won't run) |
| `--no-save` | With `assay test`, `assay attack`, `assay try`, `assay gremlins` and `assay checkup`: don't keep this run. Runs are kept by default (the last 30 of each kind, under `~/.assay`) and each is compared with the one before: what is new, what was already there, what is fixed or gone. The dashboard's Checkups, Tests, Attack, Try and Gremlins screens show them |
| `--network` | Also let `assay try` make the package manager reach its registry, to look up and install a version in a throwaway copy (without it, `assay try` won't run) |
| `--off` | Turn it off again (`--here`, `--writes` and `--network` too) |

Running `allow-run` again changes only what you pass; the rest stays.

<a id="assay-test"></a>`test` options:

| Option | |
|---|---|
| `--match "<name>"` | Only tests whose name matches (vitest and jest `--testNamePattern`, pytest `-k`, go `-run`, node `--test-name-pattern`) |
| `--files "a.test.js,b.test.js"` | Only these test files (vitest, jest, pytest) or packages (go), relative to the repository |
| `--coverage` | Also measure how much of the code the tests run: vitest (with `@vitest/coverage-v8` or `-istanbul` installed), jest, node:test (V8's own coverage, nothing to install), pytest (with `pytest-cov`), go. Where it can't, it says what to install. |
| `--ref <commit>` | Test another commit (default HEAD) |
| `--here` | Run in your own folder, uncommitted work included. Needs `assay allow-run --here`. |
| `--changed` | With `--here`: only the tests for uncommitted changes (vitest `--changed`, jest `--onlyChanged`) |
| `--timeout <seconds>` | Stop the run after this long (default: the `allow-run` setting, 300) |
| `--json` | The report as JSON, `"schema": "assay.test/1"` (fields are only added within a version) |
| `--all` | Every failure in full |

A name filter or a file is an argument, never a command: vitest, jest, pytest and go are started without a shell, and a filter or file that starts with `-`, a file outside the repository, or one with `..` is refused. A command you typed with `allow-run --command` runs as typed and is read from its output; a filter, a file list or coverage can't be applied to it, and it says so.

`prove` options:

| Option | |
|---|---|
| `--mutants <n>` | Deliberate changes to try, one test run each (default 8) |
| `--reverts <n>` | Hunks to put back, one test run each (default 3) |
| `--no-mutation`, `--no-revert` | Skip them |
| `--no-behaviour` | Don't compare the functions the change touched before and after (JavaScript and Python; a difference never blocks) |
| `--no-bisect` | Don't search for the first commit where the tests fail (a regression is still proven; the search costs about log2 of the commits in test runs) |
| `--budget <seconds>` | Stop starting new runs after this long (default 600). What was done is kept; run it again to continue. |
| `--fresh` | Run again even where a result is cached |
| `--fail-on …` | As above |

`look` options:

| Option | |
|---|---|
| `--pages "/,/cart"` | Open these paths for this run |
| `--no-probe` | Don't type the probe marker into fields and query strings |
| `--no-screens` | Don't keep before/after pictures |
| `--no-speed` | Don't load each page three more times at each end to compare how fast it is |
| `--budget <seconds>` | Stop opening new pages after this long (default 300) |
| `--fail-on …` | As above |

## The dashboard

| Command | |
|---|---|
| `assay dashboard` | Starts the [dashboard](DASHBOARD.md) for this repository and prints its address. It answers on `127.0.0.1` only, behind a key that only this run knows. `Ctrl+C` stops it |
| `assay dashboard --background` | Starts it detached (no terminal stays busy), prints the address, and reuses one that is already running for the same repository. `assay dashboard --stop` stops it. The address is kept in `~/.assay/dashboard.json` (readable by you only) |
| `assay app` | Opens the dashboard in [its own window](APP.md). Flags: `--repo <dir>`, `--startup` / `--no-startup` (open when you sign in), `--stop`, `--remove`, `--browser` (just open it in the browser), `--help`. The first run downloads Electron (about 100 MB, once) into `~/.assay/app` |
| `assay --version` | Prints the version |
| `--port <n>` | A fixed port. Without one, a free port is picked |
| `--open` | Open the address in your browser |
| `--repo <dir>` | A repository other than the current folder |

## Reviewers

Who is worth their tokens for this case, and what each is handed. The [reviewers guide](REVIEWERS.md) explains the panel. Assay never calls a model: the reviewers are your own agent's sub-agents.

| Command | |
|---|---|
| `assay reviewers [range]` | The plan: which reviewers would run, why, and what each costs. Nothing is kept or spent. `--budget 40k\|free\|<tokens>`, `--request "what was asked"` |
| `assay reviewers plan [range]` | The same, kept with the case so an agent can run it |
| `assay reviewers brief <lens> [range]` | What one reviewer is handed, to paste into any agent. `--round 2` for cross-examination, `--page <n>` for a long change. Lenses: triage, security, correctness, ui, tests, supply-chain, performance; and `attack`, the attack pass, when the plan lists it (budgets of 80k and more) |
| `assay reviewers status [range]` | Who has reported and what is next |
| `assay reviewers budget [40k\|free]` | Show, or set, the budget for this project from now on |
| `--include <lens,…>` | Bring back a reviewer that [calibration](CALIBRATION.md) left out of the plan |
| `assay hook install` | Prints what to add to your agent's settings for the Stop hook. Assay doesn't edit them |
| `assay hook stop` | The Stop hook itself: reads the agent's JSON on standard input, answers with JSON. `--always`, `--require-panel`, `--max-blocks <n>` |

## Calibration

Plant known bugs in a throwaway repository and score the free checks and each reviewer. The [calibration guide](CALIBRATION.md) explains it. Assay never calls a model: your agent runs the reviewers.

| Command | |
|---|---|
| `assay calibrate` | What would be planted in this project, or the newest run's scoreboard |
| `assay calibrate start` | Makes the throwaway repository, scores the free checks at once, and prints what to give your agent. `--budget <tokens>` (200k) |
| `assay calibrate score [run]` | The scoreboard of a run; it moves as your agent's reviewers report. `--json` |
| `assay calibrate clean [--all]` | Removes old throwaway repositories (what each showed is kept) |
| `assay calibrate history [start\|score\|clean]` | Real bugs from your own history: the lines your fix commits removed and the commit each came in at. Plain: what would be replayed. `start` opens those commits as cases and scores the free checks; `score` shows the scoreboard; `clean` forgets it. `--limit <n>` (12), `--budget <tokens>` (100k a commit) |

## Memory

What Assay remembers about this project. The [memory guide](MEMORY.md) explains each part.

| Command | |
|---|---|
| `assay memory` | What is in memory, and which entries are crying wolf |
| `assay memory list` | Every entry on, with its status and hits. `--kind standard\|learned\|questions`, `--all` includes the ones that are off |
| `assay memory show <entry>` | One entry: what finds it, its stats, the last twelve weeks, an example |
| `assay memory packs` | The standards packs and whether each is on |
| `assay memory pack <id> on\|off` | Switch a whole pack for this repository |
| `assay memory on <entry>` / `off <entry>` | Switch one entry. An entry that cries wolf switches itself off; this turns it back on |
| `assay memory mine` | Reads the git history for what fix commits keep removing, and suggests patterns. Adds nothing. `--limit <n>` (600, up to 2000) |
| `assay memory add <suggestion>` | Adds one of those suggestions. `--name "…"` renames it |
| `assay memory add --name "…" --pattern "…"` | A pattern of your own. `--langs "TypeScript,JavaScript"`, `--good "…"`, `--bad "…"`, `--ref "…"` |
| `assay memory remove <L-n>` | Forgets a learned entry and its stats |
| `assay memory questions` | What a reviewer should ask that no check can decide. `--langs "Python,CSS"` |
| `assay memory import <file>` | Checks a pack file and copies it into `~/.assay/packs` |
| `--json` | On `list`, `show`, `packs`, `mine` and `questions`: machine readable |

## Other

| Command | |
|---|---|
| `assay setup` | Connects Assay to the AI tools it finds (Claude Code, Claude Desktop, Cursor, Windsurf, VS Code, Codex, Gemini CLI): one `assay` entry each, the original kept as `<file>.assay-backup`. `assay setup <tool>` for one, `--list` to only look, `--undo` to take it out ([guide](SETUP.md)) |
| `assay update` | Asks the npm registry for the newest version and installs it; `--check` only asks (the one internet request Assay makes, and only when you run this) |
| `assay doctor` | Checks git, Node, the state folder, memory, whether an AI tool is connected, the browser and the optional tools; each row that needs something shows the command to run (the dashboard shows the same list in Settings) |
| `assay mcp` | Prints the command that adds the MCP server by hand (`assay setup` does it for you) |
| `assay help` | The short version of this page |

## Exit codes

| Code | Meaning |
|---|---|
| 0 | Done |
| 1 | An error (a bad range, not a git repository, proof not allowed, no browser, …), `replay` did not reproduce, `assay test` had a failing test |
| 2 | `--fail-on` tripped (for a case `blocked` or `mergeable`; for a checkup `new` or `any`; for an attack or gremlins `high`, `medium` or `low`) |

Errors are one line: `error: …`. Set `ASSAY_DEBUG=1` for the stack.

## Environment

| Variable | |
|---|---|
| `ASSAY_HOME` | Where Assay keeps its state (default `~/.assay`) |
| `ASSAY_BROWSER` | Path to a Chromium-based browser, if Assay doesn't find yours (it looks for Chrome, Edge, Brave and Chromium where each system puts them) |
| `CHROME_PATH` | The same, read after `ASSAY_BROWSER` (other tools set it too) |
| `NO_COLOR` | No colour in the output |
| `ASSAY_DEBUG` | Print stack traces |

Assay sets `CI=1`, `NO_COLOR=1`, `FORCE_COLOR=0` and `ASSAY_RUN=1` for the commands and servers it starts, and removes `NODE_TEST_CONTEXT` (a `node --test` run started from inside another would otherwise print the wrong format).

## Examples

```bash
assay case --fail-on blocked                  # a pre-push hook: a second or two
assay case main..HEAD --json | jq .verdict    # for scripts
assay prove --mutants 4 --reverts 1           # a quicker proof on a big suite
assay look --pages "/,/checkout"              # two pages, this run only
assay report main..HEAD --out review.html     # a page to attach to a pull request
assay show f-1a2b3c4d                         # why it ranks where it does
assay replay f-1a2b3c4d.1                     # run that check again
assay resolve f-1a2b3c4d dismissed            # your call, recorded
```
