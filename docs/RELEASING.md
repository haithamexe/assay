# Releasing

For maintainers. Back to the [README](../README.md).

Assay is published to npm as **`@haithamexe/assay`** (the plain name `assay` belongs to another package): one package, the CLI, with the core, the dashboard and the MCP server bundled inside it, so `npm install -g @haithamexe/assay` gives the `assay` command, `assay-mcp`, the dashboard and the app's window.

Releases are published by GitHub Actions (`.github/workflows/release.yml`) when a version tag is pushed: no npm token is stored anywhere, and the package carries provenance (which commit and workflow built it).

1. Move the CHANGELOG's *Unreleased* notes under `## X.Y.Z — date` with a one-line intro, and bump `version` in the root and every `packages/*/package.json` (and the lockfile: `npm install --package-lock-only`). The MCP server's version is in `packages/mcp/src/server.ts`.
2. Check the app's Electron is the newest of its line (`ELECTRON_VERSION` in `packages/web/src/appshell.ts`; bump it and try `assay app` if the check says so), then build and test the package:

   ```bash
   npm run check:electron
   ```

   ```bash
   npm run release
   ```

   ```bash
   npm run smoke
   ```

   `release` builds `release/` and packs `release/haithamexe-assay-X.Y.Z.tgz`; `smoke` installs that tarball into a temporary prefix and runs `assay`, the dashboard in the background and the MCP server.
3. Commit "Release X.Y.Z", tag it, and push both:

   ```bash
   git tag vX.Y.Z
   ```

   ```bash
   git push origin main vX.Y.Z
   ```

The workflow then checks that the tag matches every `package.json` and the CHANGELOG, runs the tests, builds and test-installs the package, publishes it, installs it back from npm and runs it, and creates the GitHub release with that CHANGELOG section as its notes. Running it again for the same tag skips what is already done.

## Once

- **npm**: on npmjs.com the package's *Settings → Trusted publishing* must name GitHub Actions with this repository and the workflow file `release.yml`. The package has to exist first, so the very first publish is by hand (below); every one after is the workflow's. Without trusted publishing the publish step fails with a **404**, which is how npm answers an unauthorised publish.
- **GitHub**: Actions must have minutes (the account's quota ran out once; releases can still be done by hand).

## By hand

Uses your own npm login; nothing here ever handles a token:

```bash
npm login
```

```bash
npm publish ./release --access public
```

A scoped package is private unless `--access public` is given. If your account has two-factor authentication on writes, npm asks for the code in the terminal. Then check what was published:

```bash
node scripts/smoke-package.mjs --from-npm
```

and tag the release (`git tag vX.Y.Z`, `git push origin vX.Y.Z`).
