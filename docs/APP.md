# The Assay app

Assay in a window of its own, from the Start menu or the Dock, opening on your taskbar when you sign in. It is the [dashboard](DASHBOARD.md), not a second program: the same screens, the same key, the same checks, in a window instead of a browser tab. Back to the [README](../README.md).

## Open it

```bash
assay app
```

Inside a git repository. The first time, Assay gets the app ready: it downloads **Electron** (one pinned version, about 100 MB, once) from npm into `~/.assay/app`. Nothing else is downloaded, and the npm package itself stays small. Then:

- the dashboard starts in the background for this repository (no terminal stays busy);
- the window opens on it;
- Assay sets the app to **open when you sign in**, minimised to the taskbar, and says how to turn that off.

`assay app --repo <dir>` opens it on another repository. With a window already open, running `assay app` in another project moves the window to that project.

## What you get

| | |
|---|---|
| **Windows** | A program called `assay.exe` with Assay's name and icon (Task Manager, the Startup apps list and the taskbar say Assay, not Electron), a **Start menu** entry (pin it to the taskbar and it stays one icon), and a shortcut in your Startup folder |
| **macOS** | `assay.app` (Electron's bundle, renamed, with Assay's name and icon, signed again ad hoc) and a LaunchAgent that starts it when you sign in |
| **Linux** | A launcher entry in the applications menu (`~/.local/share/applications/assay.desktop`) and an autostart entry |

Only Windows has been run here; macOS and Linux are written from Apple's, freedesktop's and Electron's documentation, covered by tests of what is written, and checked on CI for the parts that run there.

## Open and close

- **Open**: the Start menu entry, the Dock icon, `assay app`, or just sign in.
- **Close**: close the window. Closing it **stops the dashboard the app started**, and with it anything the dashboard was running (a test run, a page check). A dashboard you started yourself in a terminal (`assay dashboard`, or `assay dashboard --background`) is not touched.
- **Stop it without the window**: `assay app --stop` (or `assay dashboard --stop`).

Opened from the Start menu or at sign-in, the app shows **the repository you last ran `assay app` in**. With none yet, it says so and tells you to run `assay app` inside a repository once.

## Sign-in

```bash
assay app --startup        # open on your taskbar when you sign in
assay app --no-startup     # stop doing that
```

The first `assay app` turns it on, because that is what an app is for, and your choice with `--no-startup` is remembered: a later `assay app` doesn't turn it back on. The entry starts the app **minimised**, so Assay is a click away without a window in your face at every sign-in.

## Remove it

```bash
assay app --remove
```

Removes the sign-in and Start menu entries and `~/.assay/app` (Electron and the window's own settings). Your cases, memory and settings in `~/.assay` stay. To remove Assay itself, `npm uninstall -g @haithamexe/assay`. Close the app first: on Windows an open program's files are locked.

## Updating

`npm install -g @haithamexe/assay@latest`. A new Assay that pins a newer Electron installs it **next to** the running one in the background the next time the app opens, moves the `current` link when it is ready, and removes old versions once nothing runs from them. An open window is never closed for an update. A dashboard left running by an older Assay is replaced by the new one on the next `assay app` or `assay dashboard --background`.

## How it is kept safe

The app only shows Assay's own dashboard (see [Security](../SECURITY.md)):

- It loads **only the dashboard's own `http://127.0.0.1:<port>` address**. Every other link opens in your browser (http and https only, never with a password in them); nothing else opens at all, and no new window is ever made.
- The page runs **sandboxed with context isolation**: no Node, no preload script, no `<webview>`. The only permission it is given is the clipboard, for the Copy buttons.
- **The dashboard's key never appears on a command line.** The window asks a small script (`ensure.js`, run with Assay's own Node) for the address over a pipe and keeps it in memory; `~/.assay/dashboard.json` that holds it is readable by you only.
- Electron is installed only by `installElectron`: the pinned version (and, on Windows, the pinned rcedit that gives the program its name) from npm with fixed arguments, into `~/.assay/app`. No version, package or command comes from anywhere else.
- The app can't switch on running your code: `assay allow-run` stays a terminal command, as in the dashboard.
- Sign-in entries go only in your own Startup folder, `~/Library/LaunchAgents` or the XDG autostart folder, and **none are written while `ASSAY_HOME` is set** (tests and demos), because an entry can't carry it and would open the app on your everyday `~/.assay`.

## Files

| | |
|---|---|
| `~/.assay/app/runtime/<version>/` | One Electron, installed by npm |
| `~/.assay/app/current` | A link to the one in use (a junction on Windows); shortcuts start the app through it, so their path survives updates |
| `~/.assay/app/state.json` | The repository the app shows |
| `~/.assay/app/launch.json` | Assay's Node and the icon, for when the app starts without a terminal |
| `~/.assay/app/window.json`, `data/` | Where the window was, and Electron's own data |
| `~/.assay/dashboard.json` | The running background dashboard: address (with its key), process id, repository, version; mode 0600 |

## If it doesn't open

- **"Couldn't open the app"**: the download failed. Check your connection (behind a firewall, set `ELECTRON_MIRROR` as [Electron documents](https://www.electronjs.org/docs/latest/tutorial/installation#mirror)) and run `assay app` again; Assay opened the dashboard in your browser in the meantime.
- **The window says "Assay isn't running"**: press *Start Assay*, or run `assay app`. It says why when it can't (no repository yet, Node not found).
- **No window at sign-in**: it starts minimised; look on the taskbar. `assay app --startup` rewrites the entry if the paths changed.
