# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

> **Monorepo note (read first).** This package now lives at `clients/typescript-axios/`
> in the [`nemtus/symbol-rest-api-client`](https://github.com/nemtus/symbol-rest-api-client)
> polyglot monorepo and is published as **`@nemtus/symbol-rest-api-client-axios`** (was
> `@nemtus/symbol-sdk-openapi-generator-typescript-axios`). Where the text below says "root
> directory", it means **this client directory** (`clients/typescript-axios`) — there is no
> root `package.json`. Shared tooling (`.editorconfig`, `.prettierrc`, `cspell.json`,
> `.coderabbit.yaml`, `socket.yml`, `.pinact.yaml`, and the Claude/Gemini/VS Code configs
> incl. `.claude/` hooks) is hoisted to the **repo root**, not per-client. CI/CD are the
> root workflows **`ci-typescript-axios.yml` / `cd-typescript-axios.yml`** (not
> `ci-nodejs.yml` / `cd-publish-to-npm.yml`). Release tags are prefixed
> **`typescript-axios-vX.Y.Z`** (set via this client's `.npmrc` `tag-version-prefix`), and
> versions track the spec at MAJOR.MINOR with PATCH as this client's own lane. The axios
> runtime-dependency security notes below still apply.

## Project Overview

This is the Symbol SDK for TypeScript with OpenAPI Generator typescript-axios. It generates a TypeScript client library for the Symbol blockchain REST API using OpenAPI specifications.

Unlike the sister `typescript-fetch` package (which has no runtime dependencies), **axios is a runtime
(`dependencies`) dependency here**. Its code — and its transitive tree (`follow-redirects`, `form-data`,
`proxy-from-env`, …) — is bundled into the published package and inherited by every consumer. Supply-chain
hardening therefore has an extra job: keep a *known-CVE-free axios* out of the public artifact, not just out
of CI. See "Security: axios floor & monitoring" below.

## Architecture

### Code Generation Pipeline
1. **OpenAPI spec as an npm devDependency** - The spec ships as the `@nemtus/symbol-openapi` package; the
   generator reads its bundled `node_modules/@nemtus/symbol-openapi/openapi3.yml`. That package is built and
   published from the `nemtus/symbol` fork (a mirror of upstream `symbol/symbol`, whose `openapi/` dir is the
   modular source of truth). This replaced the old `fetch-openapi.js` download-and-checksum flow: the upstream
   `symbol/symbol-openapi` release repo was **archived 2026-05-05** (frozen at v1.0.4) and no longer tracks the
   spec. Pinning is now ordinary npm dependency pinning — the package version replaces `SPEC_VERSION` and the
   `package-lock.json` integrity hash replaces `SPEC_SHA256` (verified by `npm ci`). It is a `devDependency`
   (generation-time only) and never ships to consumers.
2. **OpenAPI Generator** - Uses the typescript-axios generator at **7.26.0**, with **no custom templates**:
   `openapi-generator-config.yml` sets only `useSingleRequestParameter: true`. 7.26.0 ships the explicit
   `: Promise<R>` return annotation on `createRequestFunction` that axios >= 1.19.0 needs (without it
   `type:check` fails with TS2527), so the short-lived `custom-templates/common.mustache` backport that
   carried it on 7.14.0 is gone. Keep it that way: a `templateDir` override freezes that template at the
   generator version it was copied from and silently withholds every later upstream fix to it.
3. **Generated API code** (`src/api/`) - Auto-generated, DO NOT edit manually.
4. **Build outputs** (`dist/`) - Contains CJS, ESM, and CDN bundles. The CDN bundle is self-contained: webpack
   bundles axios into `index.min.js`.
   - **`build:cjs` passes `--resolvePackageJsonExports false` — keep it.** The package has no
     `types`/`exports`, so `cjs/**/*.d.ts` is what EVERY TypeScript consumer gets, whatever its
     `module`/`moduleResolution`. Compiled as `--module commonjs`, TS resolves axios through its
     `exports` "require" condition (`index.d.cts`, `export = axios` + `namespace axios`), and the
     declaration emitter then prints inferred return types of the generated `*RoutesApi` methods
     as `globalAxios.AxiosResponse<...>` (via the default import). That only resolves for
     consumers that also land on `index.d.cts` (node16/nodenext); under bundler and TS<=5
     `module: commonjs` (node10) it was 81 x TS2503 (#51). Ignoring `exports` makes the CJS
     compile see axios's top-level `types` (`index.d.ts`), like the ESM build, so it emits
     `import("axios").AxiosResponse<...>`, which resolves under every mode. The emitted JS is
     unchanged, and `dist/cjs` / `dist/esm` declarations are byte-identical. Regression guard:
     `npm run test:types` in `tests/nodejs-typescript` (see `tests/CLAUDE.md`).

### Key Components
- **API Routes** (`src/api/api.ts`) - Generated `*RoutesApi` client classes for each endpoint group.
- **Runtime base** (`src/api/base.ts`, `common.ts`, `configuration.ts`) - `BaseAPI`, `Configuration`, the
  request builder, and `RequiredError`. The barrel (`src/api/index.ts`) re-exports `./api` + `./configuration`
  (the low-level `base.ts` internals are intentionally not re-exported).
- **Test Suites** (`tests/`) - Separate npm projects for Node.js JavaScript, TypeScript, and browser CDN.

## Development Commands

### Build Commands
```bash
# Generate API client code (run in root directory)
npm ci                        # Installs @nemtus/symbol-openapi (the spec) + tooling
npm run openapi:set:version   # Set OpenAPI generator version to 7.26.0
npm run openapi:generate      # Generate TypeScript code from @nemtus/symbol-openapi's openapi3.yml
npm run build                 # Build CJS, ESM, and CDN bundles
```

To bump the OpenAPI spec version, bump the `@nemtus/symbol-openapi` devDependency in `package.json`
(and the lockfile) — e.g. via Dependabot or `npm install @nemtus/symbol-openapi@<version>` — then
regenerate. If the target spec release is < 7 days old, the `.npmrc` `min-release-age` cooldown blocks
that local `npm install` (`ENOVERSIONS`); add `--min-release-age=0` for that one command (`npm ci` and
Dependabot are unaffected). Java is required for the OpenAPI Generator itself. The spec is now OpenAPI
**3.1.0**, which requires OpenAPI Generator **7.x** (6.x cannot parse 3.1) — see `openapi:set:version`.

### Test Commands
```bash
# Deterministic unit tests (in root directory) — mocked axios adapter, no network
npm run test

# Consumer / live-node tests (each is a separate npm project; build the root first)
cd tests/nodejs-javascript && npm ci && npm test
cd tests/nodejs-typescript && npm ci && npm test
cd tests/nodejs-typescript && npm run test:types   # shipped .d.ts, skipLibCheck: false (no network)
cd tests/browser-cdn && npm ci && npx playwright install chromium && npm run test
```

The `nodejs-*` suites import the package by its **published name**
(`@nemtus/symbol-rest-api-client-axios`) to exercise it exactly as a consumer does. The
built `./dist` is copied into the suite's `node_modules` under that name by
`scripts/link-dist.mjs`, which each suite's `test` script runs before vitest — so the
build must exist first, and the copy must be refreshed after every `npm ci` (which
wipes `node_modules`). Because the copied `dist` declares `axios` as a runtime
dependency, each `nodejs-*` suite also declares `axios` itself, with **the same range as
the client's `package.json`** — keep the two in sync when that range changes. It is a
copy and not a symlink for a reason Node's resolver makes non-negotiable; see
`tests/CLAUDE.md` before changing it.

**Do not** reintroduce this as a `"@nemtus/symbol-rest-api-client-axios": "../../dist"`
dependency in a suite's `package.json`. `./dist` is an uncommitted build artifact, so
Dependabot's file fetcher cannot resolve it and aborts the **entire** update job with
`path_dependencies_not_reachable` — which, because `.github/dependabot.yml` groups several
manifests per job via `directories:` globs, silently blocked every npm update in this
repo (security updates included) from 2026-08 to 2026-10. The linking script exists
specifically to keep that path dependency out of the manifests.

### Quality Checks (lint / format / type-check)
```bash
npm run format:check   # Prettier check (code only; src/api & build outputs ignored)
npm run format         # Prettier write
npm run lint           # ESLint
npm run lint:fix       # ESLint --fix
npm run type:check     # tsc --noEmit
```
The `lint` CI job runs `format:check`, `lint`, and `type:check`. ESLint uses the flat
config `eslint.config.js` (ESLint 9+, `@eslint/js` + `typescript-eslint` + `eslint-config-prettier`);
generated `src/api` and build outputs are excluded via its `ignores` (and `.prettierignore`
for Prettier).

### CI/CD Workflows

The project uses GitHub Actions. Both workflows build, lint, publish and run the live-node suites on a
single runtime: **Java 21** and **Node.js 26.x** (Active LTS since 2026-10-28). The one exception is
**`test-unit`**, which runs the deterministic suite on **22.x / 24.x / 26.x** to actually exercise the
`engines.node: ">=22"` floor this package publishes. `.nvmrc` pins local development to 26.

- **CI** (`ci-typescript-axios.yml`) - On pull requests and pushes to `main`: builds the client, runs all test suites in
  parallel (unit, nodejs-javascript, nodejs-typescript, browser-cdn), plus a `dry-run-publish` and a `pinact`
  job that verifies every action is SHA-pinned.
- **CD** (`cd-typescript-axios.yml`) - Runs on a `typescript-axios-vX.Y.Z` tag: dispatched by the repo-wide
  `release-tag.yml` after a release PR is merged (a tag pushed by hand also triggers it). Builds, tests, then publishes to npm via **OIDC Trusted Publishing**
  (no `NPM_TOKEN`; provenance attached). The whole pipeline is serialized via a `concurrency` group, and the
  `publish` job is gated by the `npm-production` GitHub Environment (manual approval).

Releasing goes through a PR: on a clean, up-to-date `main`, `npm run release:minor` (or `:patch` / `:major`)
bumps the version on a `release/typescript-axios-vX.Y.Z` branch and opens a PR. Merging it releases: once CI
passes on the merge commit, `release-tag.yml` creates the `typescript-axios-vX.Y.Z` tag and dispatches CD,
which then waits for the `npm-production` approval.

Both workflows:
1. Build once and share `dist/` via a uniquely-named artifact; test jobs download it instead of rebuilding.
2. Run tests in parallel; live-node jobs are `continue-on-error: true` (non-gating). `dry-run-publish` only
   `needs: build` and validates the publishable `./dist` tarball with `npm pack --dry-run`.
3. Use `npm ci` for reproducible installs, gated by the full `npm audit --package-lock-only` (prod + dev, fails
   on any severity). The gating `test-unit` job additionally asserts the resolved axios is at/above the security
   floor — a check `npm audit` can't make when no advisory is filed yet. (A prod-only `--omit=dev` audit is
   intentionally NOT added: it is a strict subset of the full audit and would catch nothing extra.)
4. Pin all third-party actions to full commit SHAs (`pinact` / `.pinact.yaml`); Dependabot updates npm +
   actions daily with a 7-day cooldown.

### Maintenance watchdog (`maintenance-watchdog.yml`)

A repo-root, daily (03:17 UTC) scheduled workflow — the only thing in this repo that runs
without a push. It exists because `main` has twice sat red for weeks unnoticed
(2026-06-30 -> 2026-08-13, 2026-08-13 -> 2026-10-31):

1. **`npm audit` on every manifest** (globbed from `clients/**/package-lock.json`, so new
   clients and new test suites are covered the day they land). CI/CD only run on
   `pull_request` / `push: main`, but a newly **published** advisory reds `main` with no
   commit — so without a schedule the breakage is first discovered by whoever opens the
   next PR and inherits a failure they did not cause.
2. **Dependabot updater health.** Updater failures gate no status check and appear only
   under Insights -> Dependency graph -> Dependabot. In 2026-08 they failed on 40+
   consecutive runs and no npm update of any kind landed for 2.5 months. The job flags only
   "every one of the last 10 runs failed" — a repo-level misconfiguration — so single
   transient failures stay quiet. Note that finer-grained `dependabot.yml` entries would NOT
   prevent this: Dependabot batches security updates across directories regardless.

Either failure files (or refreshes) one tracking issue rather than opening a new one daily.

**When `npm audit` and the cooldown conflict.** The gate fails on *any* severity, including
dev-only findings, while `.npmrc` `min-release-age=7` refuses versions published in the last
7 days. These can deadlock — widening an `overrides` entry to the only patched release then
fails with

```text
npm error code ETARGET
npm error notarget No matching version found for minimatch@>=11.0.1 with a date before <date>
```

Re-run that one command with `NPM_CONFIG_MIN_RELEASE_AGE=0`, and prefer the OLDEST patched
version that clears the advisory so the bypass stays as narrow as possible. Exempting a
known CVE — but not a routine bump — from the cooldown is the policy
`.github/dependabot.yml` already applies to Dependabot itself.


## Security: axios floor & monitoring

- **Single source of truth**: the `axios` range and the `overrides` block in the root `package.json`. The
  published `package.json` is the hand-managed root one (`bundle.js` copies it into `dist/`), so the axios
  pin lives there — not in generator output. The two `tests/nodejs-*` consumer projects declare `axios`
  with **the same range**, because they consume a COPIED `dist` that must resolve its own runtime
  dependency; keep them in sync.
- **Floor**: `axios ^1.20.0`. 1.20.0 is the first release patching twelve advisories (seven high) covering
  prototype-pollution gadgets, HTTP/2 DNS/proxy bypass, ReDoS, header injection, and `maxRedirects: 0` not
  being enforced by the fetch adapter. The floor is enforced by `npm audit --package-lock-only`, which gates
  every build/lint/test job. (Earlier revisions of this file claimed the `test-unit` job additionally asserts
  the resolved axios version; no such assertion exists in `src/**.spec.ts` — do not rely on it.)
- **Never cap axios to dodge a type error.** `>=1.17.0 <1.19.0` was added in 2026-08 to work around TS2527
  from axios 1.19.0's non-exported `unique symbol`; by 2026-10 that cap was the only thing blocking all
  twelve advisories above. The fix belonged in the generator template (it is in stock 7.26.0), not in the
  dependency range.
- **On every spec/dependency change, re-verify**: `npm audit` (optionally `--omit=dev` just to read the
  prod-only subset locally), the GitHub Advisory Database for `axios` / `form-data` / `follow-redirects`, and
  `npm view axios version`. Update the floor to the latest
  known-CVE-free 1.x.
- **Continuous**: Dependabot (security fixes are exempt from the 7-day cooldown) + the CI audit gates.
  This also tracks the `@nemtus/symbol-openapi` spec devDependency, whose lockfile integrity hash is the
  spec's tamper check (the role the old `SPEC_SHA256` played).
- **Install-time**: `.npmrc` sets `ignore-scripts=true` (blocks malicious postinstall in the deeper axios
  transitive tree) and `min-release-age=7` (local cooldown; `npm ci` is unaffected and gated by `npm audit`).
- **Behavioural supply-chain layer (Socket.dev, free for this public repo)**: complements `npm audit`, which
  only sees *CVE-registered* flaws. Two layers, zero cost, no API token:
  - **Socket GitHub App** (`socket.yml` at root) — reads only dependency manifests (never source) and
    comments supply-chain risk on PRs (malware, typosquats, install scripts, obfuscation, network/shell
    access, maintainer changes). Primary target: Dependabot PRs. Installed once via the GitHub Marketplace
    (org-admin action, outside the repo).
  - **Socket Firewall Free (`sfw`)** in CI/CD — `SocketDev/action@<sha>` (`mode: firewall-free`, SHA-pinned
    for `pinact`, tracked by the github-actions Dependabot) installs `sfw`; every `npm ci` / `npx` is run as
    `sfw npm ci` so *confirmed malware* is blocked at fetch time (gates the gating jobs; AI-only detections
    warn, not block, so no false-positive build breaks). The container `test-browser-cdn` job applies it too
    but is `continue-on-error`, so an sfw download failure there never reds CI.
  - **NOT used**: `socket optimize` (its `@socketregistry` overrides would fight the hand-managed `overrides`
    block above).

## Important Notes

- **DO NOT manually edit** files in `src/api/` - they are auto-generated.
- The OpenAPI spec comes from the `@nemtus/symbol-openapi` npm devDependency (built/published from the
  `nemtus/symbol` mirror of upstream `symbol/symbol`); it is version-pinned in `package.json` and
  integrity-verified by `package-lock.json` (no git submodule, no manual SHA-256).
- Java is required for OpenAPI Generator CLI.
- Deterministic tests inject a custom `axios.create({ adapter })` instance as the **3rd `*RoutesApi`
  constructor argument** to capture requests without a network (see `src/*.spec.ts`).

## AI assistant configuration

This repo is set up so multiple coding agents share the same project instructions.

- **Instructions are single-sourced in `CLAUDE.md`.** `AGENTS.md` (OpenAI Codex CLI) and `GEMINI.md`
  (Gemini CLI) are symlinks to `CLAUDE.md` at each level (root, `src/api/`, `tests/`). Edit `CLAUDE.md`;
  the others follow automatically.
- **Claude Code** (`.claude/settings.json`): `permissions` deny/ask rules plus hooks — a PreToolUse guard
  that blocks catastrophic/RCE shell commands (`.claude/hooks/guard-bash.mjs`), a PostToolUse Prettier/ESLint
  auto-format, and a Stop-time `type:check` + `lint`.
- **Gemini CLI** (`.gemini/settings.json`): `tools.exclude` blocks dangerous shell commands. This is coarse
  prefix matching, so it is weaker than the Claude guard.
- **Codex CLI**: command safety is enforced by Codex's built-in OS sandbox and `approval_policy` in the
  user-global `~/.codex/config.toml` (no committed per-project deny-list).
