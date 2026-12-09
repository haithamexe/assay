// Builds the one package published to npm as "@haithamexe/assay", in ./release, and packs it.
//
// The repository is four workspace packages (core, web, cli, mcp) that aren't published on their own.
// The release is the CLI, with the other three bundled inside it (bundleDependencies), so
// `npm install -g @haithamexe/assay` gives the `assay` command, the dashboard, the app's window and the
// MCP server in one install. Run `npm run build` first; `npm run release` does both.
import { execFileSync, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const NAME = '@haithamexe/assay';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'release');
const rootPkg = readJson(path.join(root, 'package.json'));
const version = rootPkg.version;

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out);

const notTests = f => !f.includes(`${path.sep}__tests__`) && !f.endsWith('.tsbuildinfo');

// The CLI is the package itself.
copy(path.join(root, 'packages', 'cli', 'dist'), path.join(out, 'dist'), notTests);
for (const f of ['README.md', 'LICENSE', 'CHANGELOG.md']) fs.copyFileSync(path.join(root, f), path.join(out, f));

// core, web and mcp are bundled, without their workspace dependency lists (npm would look them up).
const external = {};
for (const name of ['core', 'web', 'mcp']) {
  const src = path.join(root, 'packages', name);
  const pkg = readJson(path.join(src, 'package.json'));
  const dest = path.join(out, 'node_modules', '@assay', name);
  for (const [dep, range] of Object.entries(pkg.dependencies ?? {})) if (!dep.startsWith('@assay/')) external[dep] = range;
  delete pkg.dependencies;
  delete pkg.devDependencies;
  delete pkg.scripts;
  delete pkg.bin;
  pkg.version = version;
  fs.mkdirSync(dest, { recursive: true });
  fs.writeFileSync(path.join(dest, 'package.json'), JSON.stringify(pkg, null, 2) + '\n');
  copy(path.join(src, 'dist'), path.join(dest, 'dist'), notTests);
  // The dashboard's page, the app's window (run by the Electron Assay installs on first use), the core's lenses, packs and fonts.
  for (const folder of ['public', 'shell', 'assets']) if (fs.existsSync(path.join(src, folder))) copy(path.join(src, folder), path.join(dest, folder));
}

// A small entry for running the MCP server by hand or from an AI tool: `assay-mcp`.
fs.mkdirSync(path.join(out, 'bin'));
fs.writeFileSync(path.join(out, 'bin', 'assay-mcp.js'), '#!/usr/bin/env node\nimport "@assay/mcp/dist/index.js";\n');

const cliPkg = readJson(path.join(root, 'packages', 'cli', 'package.json'));
const pkg = {
  name: NAME,
  version,
  description: 'Evidence-first code review: free checks, blind reviewers, nothing counts without proof. A command, an MCP server, a dashboard and a desktop app that opens when you sign in. Needs only git and Node.',
  license: 'MIT',
  type: 'module',
  bin: { assay: 'dist/index.js', 'assay-mcp': 'bin/assay-mcp.js' },
  engines: rootPkg.engines,
  files: ['dist', 'bin', 'node_modules/@assay', 'README.md', 'LICENSE', 'CHANGELOG.md'],
  dependencies: {
    '@assay/core': version,
    '@assay/web': version,
    '@assay/mcp': version,
    ...external,
    ...Object.fromEntries(Object.entries(cliPkg.dependencies ?? {}).filter(([d]) => !d.startsWith('@assay/')))
  },
  bundleDependencies: ['@assay/core', '@assay/web', '@assay/mcp'],
  keywords: ['code-review', 'ai-agent', 'mcp', 'mcp-server', 'cli', 'dashboard', 'testing', 'evidence', 'developer-tools'],
  ...repository()
};
fs.writeFileSync(path.join(out, 'package.json'), JSON.stringify(pkg, null, 2) + '\n');

const tarball = execSync('npm pack --silent', { cwd: out, encoding: 'utf8' }).trim().split(/\r?\n/).pop();
console.log(`Built ${NAME}@${version} in release/ → release/${tarball}`);
console.log('Publish with: npm publish ./release --access public');

/** The GitHub repository this checkout pushes to, for the npm page's links. Read at build time, never stored in the repo. */
function repository() {
  try {
    const url = execFileSync('git', ['remote', 'get-url', 'origin'], { cwd: root, encoding: 'utf8' }).trim();
    const m = /github\.com[:/]([^/]+)\/([^/.]+)/.exec(url);
    if (!m) return {};
    const web = `https://github.com/${m[1]}/${m[2]}`;
    return { repository: { type: 'git', url: `git+${web}.git` }, homepage: `${web}#readme`, bugs: { url: `${web}/issues` } };
  } catch {
    return {};
  }
}

function copy(from, to, keep = () => true) {
  fs.cpSync(from, to, { recursive: true, filter: f => keep(f) });
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}
