---
Title: Diary
Ticket: CTK-001
Status: active
Topics:
    - compiler
    - packaging
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-05T14:23:57.155355506-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

The diary of CTK-001: the composable compiler toolkit leaves compiler-workbench (`toolkit/`) for a repository of its
own, `go-go-golems/compiler-toolkit`, published as the npm package `@go-go-golems/compiler-toolkit`. Steps are in
chronological order.

## Step 1: The toolkit's history out of compiler-workbench

gb-riscv32's toolkit port is merged (gb-riscv32 PR #1), and the user wants one clean version of everything: a fresh
`go-go-golems/gb-riscv32`, and the toolkit as its own repository and npm package. This step starts that repository
from the toolkit's own history, so `git log` and `git blame` keep working, and checks that the tests pass there.

### Prompt Context
**User prompt (verbatim):** "go-go-golems/gb-riscv32 sorry, and ake separate repo with npm package for toolkit and
call it like go-go-golems/compiler-toolkit @go-go-golems/compiler-toolkit"
**Assistant interpretation:** Create `go-go-golems/compiler-toolkit` from the toolkit in compiler-workbench and make
it the npm package `@go-go-golems/compiler-toolkit`; the gb-riscv32 rewrite goes to `go-go-golems/gb-riscv32` (not
`go-go-golems/riscv32`, as said a message earlier).
**Inferred user intent:** The toolkit is a product in its own right, versioned and installable, and the new
gb-riscv32 depends on it as a package instead of a vendored copy.
**Commit (code):** see Step 2.

### What I did
- `git subtree split --prefix=toolkit origin/main` in the compiler-workbench worktree `irwb-143-blocks` (at
  49c5da5, PR #6's merge): 976 commits scanned, a split head `cf3e8fc` with the 16 commits that touched `toolkit/`,
  from `d6cbb27` (the prototype) to `cf3e8fc` (setAttr and orderBlocks). Paths lose the `toolkit/` prefix.
- `git init -b main` here, fetched `cf3e8fc` from the worktree and reset to it. 16 commits, the files `README.md`,
  `docs/guide.md`, `package.json`, `src/` (13 files) and `test/` (3 files).
- `npm test`: `tests 27, pass 27, fail 0` with checks off and again with `TK_CHECKS=1`.
- `docmgr configure --root ttmp`, `docmgr init --seed-vocabulary`, this ticket and diary.

### Why
- A split keeps each commit's message, author and date, so the toolkit's design history stays readable here; a fresh
  single commit would lose it. Both source repositories are public, so the history exposes nothing new.

### What worked
- The split history is self-contained: no source file imports anything outside `toolkit/`.

### What didn't work
- My first `git subtree split` ran in the compiler-workbench main checkout, which is on branch `research/r5`, where
  `toolkit/` does not exist: `fatal: 'toolkit' does not exist; use 'git subtree add'`. The shell's `$(...)` swallowed
  that, `$S` was empty, and `git pull <workbench> ctk-split` then pulled the whole workbench history (951 commits,
  head `1a404177`) into the new directory. I deleted that directory and split again from the `irwb-143-blocks`
  worktree, which is on main. The temporary branch `ctk-split` was deleted from the workbench.

### What I learned
- The workbench's main checkout is not on main. `git subtree split` checks that the prefix exists in the working
  tree, not only in the commit it splits, so it must run in a checkout of a branch that has `toolkit/`.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- That the 16 commits are all of the toolkit's history: `git log --oneline origin/main -- toolkit/ | wc -l` in the
  workbench gives 16 as well.

### What should be done in the future
- The workbench's own `toolkit/` becomes a dependency on the package, or is removed, once the package is published
  (the workbench's decision).

### Code review instructions
- `git log --stat` here: every commit touches only toolkit files; `npm test`.

### Technical details
- Split command: `git -C <workbench>/.claude/worktrees/irwb-143-blocks subtree split --prefix=toolkit origin/main`.

## Step 2: A standalone package, and the repository on GitHub

The split history still pointed into the workbench: the README and guide named the IRWB-143 ticket for the design
doc and the QuickJS check, the QuickJS command held a path on the development machine, and `package.json` was the
private `@irwb/toolkit`. This step moves those pieces in, makes the package `@go-go-golems/compiler-toolkit`, and
publishes the repository as `go-go-golems/compiler-toolkit` (public, like both repositories it came from).

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Make the split a repository and package that stand alone.
**Inferred user intent:** A package that gb-riscv32 installs by name, with its documentation and checks inside it.
**Commit (code):** dbd5ea2 — "A repository of its own: @go-go-golems/compiler-toolkit"

### What I did
- **Moved in from the workbench's IRWB-143 ticket:**
  - the design doc → `docs/design.md`, without its docmgr front matter, paths made repository-relative, and a note
    that its sections 6 and 7 are as they stood;
  - `01-quickjs-check.mjs`, `02-checks-cost.bench.mjs`, `02-doc-outputs.mjs` → `scripts/quickjs-check.mjs`,
    `scripts/checks-cost.bench.mjs`, `scripts/doc-outputs.mjs`, their root and imports changed to this layout.
- **README and guide:** install and import by package name, the new files in the layout table, testing with
  `npm run test:quickjs`, status (0.1; gb-riscv32 as first user), releasing, licence. The guide's setting-up section
  imports `@go-go-golems/compiler-toolkit`.
- **package.json:** name, version 0.1.0, MIT, repository, `files` (`src/`, `docs/`, README, LICENSE), `exports`
  (`.` and `./package.json`), node >= 22, `publishConfig.access` public, scripts `test`, `test:quickjs`,
  `bench:checks`. **LICENSE** (MIT, as the other go-go-golems repositories), **.gitignore**, **AGENTS.md**.
- **CI** (`.github/workflows/test.yml`): node 22 and 24, `npm test`, the design doc's listings, and a check that the
  packed files are only `src/`, `docs/`, README, LICENSE and `package.json`.
- **publish-npm** (`.github/workflows/publish-npm.yml`): manual, `dry_run` on by default, in the environment
  `npm-production` with `id-token: write`; it runs the tests, refuses a version already on npm or without its
  `v<version>` tag, then `npm publish --access public`. Modelled on go-go-os-frontend's `publish-npm.yml`.
- `gh repo create go-go-golems/compiler-toolkit --public --source . --remote origin`, `git push -u origin main`;
  created the environment `npm-production` (`gh api -X PUT …/environments/npm-production`) and set the topics.

### Why
- Trusted publishing keeps npm tokens out of the repository, as the org's other npm packages do.
- `ttmp/` and `scripts/` stay out of the package: users install the library, its manual and its licence.

### What worked
- `npm test`: pass 27, fail 0, with checks off and on.
- `QJS_STACK=57344 QJS=<gb-riscv32 worktree agent-a82d0f832c2bb2eb4>/build/qjs/qjs-run npm run -s test:quickjs`:
  exit 0, 54 `ok`, 0 `FAIL` (each of the three test files: `passed 10|13|4, failed 0` in both modes).
- `node scripts/doc-outputs.mjs`: exit 0, 41 lines. `npm run -s bench:checks`: exit 0
  (`checks off: build 30 ms, cse 19 ms, dce 22 ms (3 clones); 13360 values, 9220 after cse+dce`).
- `npm pack --dry-run`: 20 files, 72.3 kB packed, 227.1 kB unpacked.
- The packed tarball installed into an empty scratch project: `import { tk, TkError } from
  '@go-go-golems/compiler-toolkit'` built and ran a function (`run 40 TkError function`); `require(...)` also loads it
  under node 24, and `require('@go-go-golems/compiler-toolkit/package.json').version` is `0.1.0`.
- GitHub Actions `test`, run 47559693832 on dbd5ea2: `test (22) success`, `test (24) success`; both print
  `@go-go-golems/compiler-toolkit@0.1.0: 20 files, 72272 bytes`.

### What didn't work
- N/A

### What I learned
- `"provenance": true` in `publishConfig` would make a manual first publish from a laptop fail (provenance needs a CI
  identity); trusted publishing adds provenance in CI by itself, so the field is not set.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- The publish workflow's first real run: npm only offers trusted-publisher settings on a package that exists, so
  0.1.0 is published once by hand (`npm login`, `npm publish --access public`), then the trusted publisher is set to
  repository `go-go-golems/compiler-toolkit`, workflow `publish-npm.yml`, environment `npm-production`.

### What should be done in the future
- Publish 0.1.0 (the user's npm account).
- The workbench's `toolkit/` and gb-riscv32's vendored `imports/irwb-toolkit` are now copies of this repository;
  the new gb-riscv32 depends on the package instead.

### Code review instructions
- `git show dbd5ea2 --stat`; `npm test`; `npm pack --dry-run`.

### Technical details
- Repository: https://github.com/go-go-golems/compiler-toolkit (public, default branch `main`).

## Step 3: v0.1.0 tagged; the publish workflow's dry run

Tagged `v0.1.0` (annotated, on bddab49) and pushed it, then ran publish-npm with `dry_run=true` to check the workflow
before the first real publish. It passed every step: the tests, the check that 0.1.0 is not on npm and that
`v0.1.0` exists, and `npm publish --dry-run`.

### Evidence and commits
- `git ls-remote --tags origin`: `refs/tags/v0.1.0^{}` → bddab49.
- `gh workflow run publish-npm.yml -f dry_run=true -f npm_tag=latest`: run 47559763770, exit 0; its log ends
  `npm notice Publishing to https://registry.npmjs.org/ with tag latest and public access (dry-run)` and
  `+ @go-go-golems/compiler-toolkit@0.1.0` (20 files).

### Noteworthy decisions or failures
- Nothing is on npm yet: `npm whoami` here gives `E401`, and trusted publishing cannot be set up before the package
  exists.

### Remaining requirements and next action
- The user publishes 0.1.0 by hand from a clean checkout of `v0.1.0` (`npm login`, `npm publish --access public`),
  then sets the package's trusted publisher (repository `go-go-golems/compiler-toolkit`, workflow `publish-npm.yml`,
  environment `npm-production`). Later versions go through the workflow.

## Step 4: 0.1.0 on npm

The user published 0.1.0 by hand. Their first attempt ran in the gb-riscv32 directory (`npm error enoent Could not
read package.json: … /home/manuel/code/wesen/2026-12-04--gb-riscv32/package.json`); the second ran in this clone,
whose packaged files are identical to `v0.1.0` (`git diff v0.1.0 HEAD -- src docs README.md LICENSE package.json` is
empty). The registry took about 4.5 minutes to show it.

### Evidence and commits
- **User prompt (verbatim):** "done" (after running `npm publish --access public` in this clone).
- **npm's log** (`~/.npm/_logs/2026-12-05T19_54_04_521Z-debug-0.log`): cwd this clone, `notice name:
  @go-go-golems/compiler-toolkit`, `notice version: 0.1.0`, `PUT 401` (the login step), then `PUT 202`.
- **The registry:** `npm view` gave `E404` for about 270 s after the `202`, then `version = '0.1.0'`,
  `dist-tags.latest = '0.1.0'`, `dist.fileCount = 20`, `dist.unpackedSize = 227052`, `license = 'MIT'`.
- **Installed from the registry** into an empty scratch project: `import { tk } from '@go-go-golems/compiler-toolkit'`
  built and ran a function (`from npm: run 40`).

### Noteworthy decisions or failures
- **The first registry install failed:** `npm error notarget No matching version found for
  @go-go-golems/compiler-toolkit@0.1.0 with a date before 11/28/2026, 2:59:17 PM`. The user's `~/.npmrc` sets
  `min-release-age = 7`, so npm installs only versions at least 7 days old. 0.1.0 installs normally from 2026-12-12.
  For the check I overrode it once (`npm install --before="$(date -u +%Y-%m-%dT%H:%M:%SZ)"`) in the scratch project
  only; the setting itself is the user's and unchanged.

### Remaining requirements and next action
- **The user sets the trusted publisher** on npmjs (package settings): repository `go-go-golems/compiler-toolkit`,
  workflow `publish-npm.yml`, environment `npm-production`. Later versions are published by the workflow.
- **The new gb-riscv32 meets the 7-day rule** when it adds this package and each new version of it: a lockfile made
  with a one-off `--before`, a project `.npmrc`, or waiting. To decide with the user.
