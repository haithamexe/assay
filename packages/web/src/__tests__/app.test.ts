import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'assay-app-home-'));
process.env.ASSAY_HOME = home;
const shellrules = await import('../shellrules.js');
const appshell = await import('../appshell.js');
const shortcuts = await import('../shortcuts.js');
const icons = await import('../icons.js');
const app = await import('../app.js');
const { assayHome } = await import('@assay/core');

test('the window loads only the dashboard’s own loopback address', () => {
  const { dashboardOrigin, isDashboardPage, outsideUrl, RETRY_URL } = shellrules;
  assert.equal(dashboardOrigin('http://127.0.0.1:4000/?token=abc'), 'http://127.0.0.1:4000');
  assert.equal(dashboardOrigin('http://localhost:4000/'), 'http://localhost:4000');
  for (const bad of ['https://127.0.0.1:4000/', 'http://example.com/', 'http://user:pw@127.0.0.1:4000/', 'file:///etc/passwd', 'javascript:alert(1)', 'not a url', 'http://127.0.0.1.evil.test/']) assert.equal(dashboardOrigin(bad), undefined, bad);
  assert.equal(isDashboardPage('http://127.0.0.1:4000/#/cases', 'http://127.0.0.1:4000'), true);
  assert.equal(isDashboardPage('http://127.0.0.1:4001/', 'http://127.0.0.1:4000'), false, 'another port is another program');
  assert.equal(isDashboardPage('http://127.0.0.1:4000/', undefined), false);
  // What goes to your browser: http(s) only, never with a password, never the retry link.
  assert.equal(outsideUrl('https://example.com/a?b=1'), 'https://example.com/a?b=1');
  for (const bad of ['file:///c:/x', 'javascript:alert(1)', 'https://u:p@example.com/', RETRY_URL, 'ftp://example.com/']) assert.equal(outsideUrl(bad), undefined, bad);
});

test('the only permission is the clipboard, on the dashboard’s own main frame', () => {
  const { allowPermission } = shellrules;
  const origin = 'http://127.0.0.1:4000';
  assert.equal(allowPermission('clipboard-read', { isMainFrame: true, requestingUrl: `${origin}/` }, origin), true);
  assert.equal(allowPermission('clipboard-read', { isMainFrame: false, requestingUrl: `${origin}/` }, origin), false, 'not a frame');
  assert.equal(allowPermission('clipboard-read', { isMainFrame: true, requestingUrl: 'http://127.0.0.1:9/' }, origin), false);
  for (const p of ['geolocation', 'media', 'notifications', 'midi', 'openExternal']) assert.equal(allowPermission(p, { isMainFrame: true, requestingUrl: `${origin}/` }, origin), false, p);
});

test('the window never takes an address on its command line, and opens where you left it', () => {
  const { readShellArgs, windowBounds, WINDOW_SIZE } = shellrules;
  assert.deepEqual(readShellArgs(['electron', 'shell', '--minimized']), { minimized: true });
  assert.deepEqual(readShellArgs(['electron', 'shell', '--url=http://127.0.0.1:1/?token=x']), { minimized: false });
  const screen = { x: 0, y: 0, width: 1920, height: 1040 };
  assert.deepEqual(windowBounds({ x: 100, y: 80, width: 1000, height: 700 }, [screen], screen), { x: 100, y: 80, width: 1000, height: 700 });
  const centred = windowBounds({ x: 5000, y: 80, width: 1000, height: 700 }, [screen], screen);
  assert.equal(centred.width, WINDOW_SIZE.width, 'a screen that is gone: centred at the usual size');
  assert.ok(centred.x >= 0 && centred.x + centred.width <= screen.width);
});

test('the stopped page is static, escapes its message and has one link', () => {
  const html = shellrules.stoppedPage('<img src=x onerror=alert(1)> & more', false);
  assert.ok(!html.includes('<img'), 'the message is text');
  assert.ok(html.includes('&#60;img'));
  assert.ok(!/<script/i.test(html));
  assert.match(html, /default-src 'none'/);
  assert.equal((html.match(/<a /g) ?? []).length, 1);
  assert.ok(html.includes(shellrules.RETRY_URL));
});

test('main.js only imports names that shellrules exports', () => {
  const main = fs.readFileSync(fileURLToPath(new URL('../../shell/main.js', import.meta.url)), 'utf8');
  const m = /import \{([^}]+)\} from '\.\.\/dist\/shellrules\.js'/.exec(main);
  assert.ok(m, 'main.js imports shellrules');
  for (const name of m[1].split(',').map(s => s.trim()).filter(Boolean)) assert.ok(name in shellrules, `${name} is exported`);
  // No node integration, no webview, no preload, and the key never rides a command line.
  assert.match(main, /nodeIntegration: false/);
  assert.match(main, /sandbox: true/);
  assert.match(main, /webviewTag: false/);
  assert.ok(!/preload\s*:/.test(main));
});

test('the mark is drawn as a PNG, an .ico of several sizes and an .icns', () => {
  const png = icons.markPng(32);
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.equal(png.readUInt32BE(16), 32);
  assert.equal(png.readUInt32BE(20), 32);
  const ico = icons.icoFile([16, 32, 256]);
  assert.equal(ico.readUInt16LE(2), 1, 'an icon file');
  assert.equal(ico.readUInt16LE(4), 3, 'three images');
  assert.equal(ico[6], 16);
  assert.equal(ico[6 + 16 * 2], 0, '256 is written as 0');
  const icns = icons.icnsFile();
  assert.equal(icns.subarray(0, 4).toString('ascii'), 'icns');
  assert.equal(icns.readUInt32BE(4), icns.length);
  const px = icons.markPixels(16);
  assert.equal(px.length, 16 * 16 * 4);
  assert.ok(px.some((v, i) => i % 4 === 3 && v === 255), 'something is drawn');
  assert.equal(px[3], 0, 'the corner is clear');
  assert.match(icons.markSvg(), /^<svg [^>]*viewBox="0 0 12 12"/);
});

test('a Windows shortcut says what it starts, and one that says the same is left alone', () => {
  const launch = { command: 'C:\\Home\\user\\.assay\\app\\current\\assay.exe', args: ['C:\\app\\shell', '--minimized'], icon: 'C:\\icons\\assay.ico' };
  const bytes = shortcuts.shortcutBytes(launch, 'Assay', { minimised: true });
  assert.equal(bytes.readUInt32LE(0), 0x4c);
  assert.equal(shortcuts.shortcutMatches(bytes, launch, 'Assay', { minimised: true }), true);
  assert.equal(shortcuts.shortcutMatches(bytes, { ...launch, args: ['C:\\other'] }, 'Assay', { minimised: true }), false);
  assert.equal(shortcuts.shortcutArgs(['a b', 'c"d', 'e\\']), '"a b" "c\\"d" e\\');
  assert.throws(() => shortcuts.shortcutBytes({ ...launch, command: 'C:\\' + 'x'.repeat(300) }, 'Assay'), /too long/);
});

test('sign-in and launcher entries: where they go and what they hold', () => {
  const env = { HOME: '/home/octocat', APPDATA: 'C:\\Home\\user\\AppData\\Roaming', USERPROFILE: 'C:\\Home\\user' };
  assert.equal(appshell.appSignInEntry(env, 'linux'), path.join('/home/octocat', '.config', 'autostart', 'assay.desktop'));
  assert.equal(appshell.appSignInEntry(env, 'darwin'), path.join('/home/octocat', 'Library', 'LaunchAgents', 'assay.dashboard.plist'));
  assert.match(String(appshell.appSignInEntry(env, 'win32')), /Startup[\\/]Assay\.lnk$/);
  const launch = { command: '/opt/a b/assay', args: ['/shell dir', '50%'], icon: '/icons/assay-256.png' };
  const entry = appshell.desktopEntry(launch, { autostart: true });
  assert.match(entry, /^Exec="\/opt\/a b\/assay" "\/shell dir" 50%% --minimized$/m);
  assert.match(entry, /StartupWMClass=assay/);
  assert.match(entry, /X-GNOME-Autostart-enabled=true/);
  assert.ok(!/--minimized/.test(appshell.desktopEntry(launch)), 'the launcher entry opens a window');
  const plist = appshell.launchAgentPlist({ command: '/Apps/a&b', args: ['<x>'] });
  assert.match(plist, /<string>\/Apps\/a&amp;b<\/string>/);
  assert.match(plist, /<string>&lt;x&gt;<\/string>/);
  assert.match(plist, /<key>RunAtLoad<\/key>\s*<true\/>/);
  assert.match(plist, /<string>--minimized<\/string>/);
});

test('Electron is installed by fixed words and the pinned versions only', () => {
  const win = appshell.electronInstallArgs('win32');
  assert.equal(win[0], 'install');
  assert.ok(win.includes(`electron@${appshell.ELECTRON_VERSION}`));
  assert.ok(win.includes(`rcedit@${appshell.RCEDIT_VERSION}`));
  assert.ok(!appshell.electronInstallArgs('linux').some(a => a.startsWith('rcedit')));
  for (const a of win) assert.match(a, /^[-@\w.=]+$/, 'only plain words');
  assert.match(appshell.ELECTRON_VERSION, /^\d+\.\d+\.\d+$/);
  const args = appshell.nameProgramArgs('assay.exe.tmp', 'assay.ico');
  assert.deepEqual(args.slice(0, 3), ['assay.exe.tmp', '--set-icon', 'assay.ico']);
  assert.ok(args.includes('Assay'));
  assert.deepEqual(appshell.macPlistValues().map(([k]) => k), ['CFBundleName', 'CFBundleDisplayName', 'CFBundleIdentifier', 'CFBundleIconFile']);
});

test('the app lives under Assay’s own folder, and no shortcut is written while ASSAY_HOME is set', () => {
  assert.equal(appshell.appHome(), path.join(assayHome(), 'app'));
  assert.equal(app.canWriteShortcuts(), false);
  assert.equal(app.settleAppStartup(), undefined);
  assert.ok(path.isAbsolute(app.appIcon('win32')));
  assert.ok(fs.existsSync(path.join(appshell.appHome(), 'icons', 'assay.ico')));
});

test('sign-in entries are written and taken away again', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'assay-signin-'));
  const env = { HOME: dir, XDG_CONFIG_HOME: path.join(dir, 'config') };
  const launch = { command: '/opt/assay', args: ['/shell'] };
  const on = appshell.setAppStartup(true, launch, env, 'linux');
  assert.equal(on.ok, true);
  assert.equal(appshell.appStartsAtSignIn(env, 'linux'), true);
  assert.match(fs.readFileSync(path.join(dir, 'config', 'autostart', 'assay.desktop'), 'utf8'), /--minimized/);
  assert.equal(appshell.setAppStartup(true, undefined, env, 'linux').ok, false, 'no app, no entry');
  assert.equal(appshell.setAppStartup(false, undefined, env, 'linux').ok, true);
  assert.equal(appshell.appStartsAtSignIn(env, 'linux'), false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('the app remembers the repository it last showed', () => {
  assert.equal(app.lastRepo(), undefined);
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'assay-app-repo-'));
  assert.throws(() => app.rememberRepo(repo), /./, 'a folder that is not a repository is refused');
  assert.equal(app.lastRepo(), undefined);
  fs.rmSync(repo, { recursive: true, force: true });
});

test('removing the app takes its folder, its entries and nothing else', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'assay-remove-'));
  const appDir = path.join(dir, 'app');
  const dist = path.join(appDir, 'runtime', '1.0.0', 'node_modules', 'electron', 'dist');
  fs.mkdirSync(dist, { recursive: true });
  fs.writeFileSync(path.join(dist, 'x'), 'x');
  fs.symlinkSync(dist, path.join(appDir, 'current'), process.platform === 'win32' ? 'junction' : 'dir');
  const keep = path.join(dir, 'cases');
  fs.mkdirSync(keep);
  const env = { HOME: dir, XDG_CONFIG_HOME: path.join(dir, 'config'), XDG_DATA_HOME: path.join(dir, 'data') };
  appshell.setAppStartup(true, { command: '/x', args: [] }, env, 'linux');
  const r = appshell.removeApp(env, appDir, 'linux');
  assert.equal(r.ok, true);
  assert.equal(fs.existsSync(appDir), false);
  assert.equal(fs.existsSync(path.join(dir, 'config', 'autostart', 'assay.desktop')), false);
  assert.equal(fs.existsSync(keep), true, 'nothing outside the app folder goes');
  fs.rmSync(dir, { recursive: true, force: true });
});
