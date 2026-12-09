// Installs the packed release the way a user would (npm install -g, into a temporary prefix) and checks
// it works: the assay command, the dashboard in the background, the app's pieces and the MCP server.
// Run after `npm run release`; CI runs it on every system. With --from-npm it installs this version from
// the npm registry instead, to check a release once it's published.
import { execFileSync, execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const NAME = '@haithamexe/assay';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const release = path.join(root, 'release');
const fromNpm = process.argv.includes('--from-npm');
let version, spec;
if (fromNpm) {
  version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
  spec = `${NAME}@${version}`;
} else {
  const tarball = fs.existsSync(release) && fs.readdirSync(release).find(f => /^haithamexe-assay-.*\.tgz$/.test(f));
  if (!tarball) fail('No release/haithamexe-assay-*.tgz. Run npm run release first.');
  version = JSON.parse(fs.readFileSync(path.join(release, 'package.json'), 'utf8')).version;
  spec = path.join(release, tarball);
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'assay-smoke-'));
const prefix = path.join(tmp, 'prefix');
const home = path.join(tmp, 'assay-home');
const repo = path.join(tmp, 'shop-website');
fs.mkdirSync(home, { recursive: true });
fs.mkdirSync(repo, { recursive: true });
const gitEnv = { ...process.env, GIT_AUTHOR_NAME: 'octocat', GIT_AUTHOR_EMAIL: 'octocat@example.com', GIT_COMMITTER_NAME: 'octocat', GIT_COMMITTER_EMAIL: 'octocat@example.com' };
const git = (...args) => execFileSync('git', ['-C', repo, ...args], { env: gitEnv, stdio: 'ignore' });
git('init', '-q', '-b', 'main');
git('config', 'commit.gpgsign', 'false');
fs.writeFileSync(path.join(repo, 'README.md'), '# shop\n');
git('add', '-A');
git('commit', '-q', '-m', 'Base');
fs.writeFileSync(path.join(repo, 'config.py'), 'DEBUG = True\n');
git('add', '-A');
git('commit', '-q', '-m', 'Add settings');

step(`npm install -g ${fromNpm ? spec : path.basename(spec)}`);
execSync(`npm install -g "${spec}" --prefix "${prefix}" --no-audit --no-fund`, { stdio: 'inherit' });

const isWin = process.platform === 'win32';
const bin = name => path.join(prefix, isWin ? `${name}.cmd` : path.join('bin', name));
// ASSAY_HOME keeps the test out of the real ~/.assay (and stops the app writing shortcuts).
const env = { ...process.env, ASSAY_HOME: home };
// .cmd shims need the shell on Windows; the arguments here are fixed words, never input.
const assay = (...args) => (isWin ? execSync(`"${bin('assay')}" ${args.map(a => (/\s/.test(a) ? `"${a}"` : a)).join(' ')}`, { env, encoding: 'utf8', cwd: repo }) : execFileSync(bin('assay'), args, { env, encoding: 'utf8', cwd: repo }));

step('assay --version');
const shown = assay('--version').trim();
if (shown !== version) fail(`assay --version printed ${shown}, expected ${version}`);
console.log(shown);

step('assay case (the free checks, on a throwaway repository)');
const out = assay('case', '--json');
if (!JSON.parse(out).case?.id) fail("assay case --json didn't print a case.");

step('assay dashboard --background, then --stop');
console.log(assay('dashboard', '--background').split('\n').slice(0, 3).join('\n'));
const info = JSON.parse(fs.readFileSync(path.join(home, 'dashboard.json'), 'utf8'));
const first = await fetch(info.url, { redirect: 'manual' });
if (first.status !== 302 || !(first.headers.get('set-cookie') ?? '').includes('HttpOnly')) fail(`The dashboard didn't sign the first page load in (status ${first.status}).`);
const noKey = await fetch(`${info.origin}/api/state`);
if (noKey.status !== 401) fail(`The dashboard answered without its key (${noKey.status}).`);
console.log(assay('dashboard', '--stop'));
if (fs.existsSync(path.join(home, 'dashboard.json'))) fail('dashboard.json is still there after --stop.');

step("the app's pieces (the window, its icon, the scripts it runs)");
const installed = isWin ? path.join(prefix, 'node_modules', '@haithamexe', 'assay') : path.join(prefix, 'lib', 'node_modules', '@haithamexe', 'assay');
const web = path.join(installed, 'node_modules', '@assay', 'web');
for (const f of ['shell/main.js', 'shell/package.json', 'dist/shellrules.js', 'dist/ensure.js', 'dist/stop.js', 'dist/serve.js', 'dist/appinstall.js', 'public/index.html']) {
  if (!fs.existsSync(path.join(web, f))) fail(`The package is missing ${f}.`);
}
if (!assay('app', '--help').includes('assay app --startup')) fail("assay app --help didn't print the app's help.");
console.log('assay app --help works');

step('the MCP server, as an AI tool starts it');
const script = path.join(installed, 'bin', 'assay-mcp.js');
if (!fs.existsSync(script)) fail(`No ${script}.`);
const client = new Client({ name: 'smoke', version: '1.0.0' });
await client.connect(new StdioClientTransport({ command: process.execPath, args: [script], env }));
const { tools } = await client.listTools();
await client.close();
for (const t of ['case_open', 'finding_get', 'brief', 'checkup']) if (!tools.some(x => x.name === t)) fail(`The MCP server has no ${t} tool.`);
console.log(`${tools.length} tools`);

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`\n✓ ${NAME} ${version} installs and runs`);

function step(name) {
  console.log(`\n── ${name}`);
}

function fail(message) {
  console.error(`✗ ${message}`);
  process.exit(1);
}
