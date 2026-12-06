---
Title: Diary
Ticket: GBRV-013
Status: active
Topics:
    - compiler
    - typescript
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-05T21:45:47.262745018-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1: The request, toolkit 0.2.0 on npm, and the port's ground rules

The user asked whether the TypeScript toolkit is on npm and whether gb-riscv32 can be ported to TypeScript. npm had
only 0.1.0, the JavaScript version without type declarations; 0.2.0 (CTK-002, PR #1) was on `main` unpublished. The
user chose to publish it now. The tag and a dry run went through; the real publish failed with E404, the response npm
gives when the workflow's OIDC identity is not a trusted publisher of the package. That setting is on npmjs.com and is
the user's to make. The port starts on the modules that do not import the toolkit.

### Prompt Context
**User prompt (verbatim):** "have we published the typsescript version? Can we port gb-riscv32 to typescript to make
it more readable / robust?"
**Answer to my question "Should I publish … 0.2.0 to npm?" (verbatim):** "Publish 0.2.0 now (Recommended)"
**Assistant interpretation:** Publish toolkit 0.2.0; port gb-riscv32's compiler, tests and tools from JavaScript to
TypeScript with types that make the code easier to read and catch errors, without changing any machine code.
**Inferred user intent:** gb-riscv32 on the typed toolkit, easier to change safely.
**Commit (code):** N/A (this step: ticket workspace and diary)

### What I did
- `npm view @go-go-golems/compiler-toolkit versions` → `["0.0.0-stage", "0.1.0"]`; `origin/main`
  (`77ed3c7`, "Merge pull request #1 from go-go-golems/ctk-002/typescript") has `packages/toolkit` at `0.2.0`.
- In compiler-toolkit: `git tag -a v0.2.0 77ed3c7 -m "compiler-toolkit 0.2.0: the toolkit in TypeScript …"`,
  `git push origin v0.2.0`, then `gh workflow run publish-npm.yml --ref v0.2.0 -f npm_tag=latest -f dry_run=true`
  (run 47599841888): success; the tests ran four times (sources and `dist/`, checks off and on), each
  "tests 32 / pass 32 / fail 0"; tarball 85 files, 151.7 kB, with `dist/index.d.ts`, `dist/index.js`, `src/index.ts`.
- The real run, `… -f dry_run=false` (run 47599897630): failure in the publish step:
  ```
  npm error code E404
  npm error 404 Not Found - PUT https://registry.npmjs.org/@go-go-golems%2fcompiler-toolkit - Not found
  npm error 404  The requested resource '@go-go-golems/compiler-toolkit@0.2.0' could not be found or you do not have permission to access it.
  ```
  `npm view` afterwards: `{"dist-tags":{"latest":"0.1.0"},"versions":["0.0.0-stage","0.1.0"]}`.
- gb-riscv32: `docmgr ticket create-ticket --ticket GBRV-013 …`, this diary, and `log/02-diary-typescript-port.md`
  for the port's subagent; worktree `~/code/wesen/go-go-golems/gb-riscv32-wt/typescript` on `gbrv-013/typescript`
  from `main` (`1e32fdf`), with the `roms` link (same target as the main checkout) and a copy of `build/games` (7.0 MB,
  the training profiles that `npm run golden` reads); `npm ci`.

### Why
- The workflow is dispatched on the tag (`--ref v0.2.0`), not on `main`, so a PR merged in between cannot end up in
  a package labelled 0.2.0.

### What worked
- Tag, dry run, the package's contents.

### What didn't work
- The real publish (E404 above). CTK-001's diary lists setting the trusted publisher (repository
  `go-go-golems/compiler-toolkit`, workflow `publish-npm.yml`, environment `npm-production`) as a step for the user
  after 0.1.0; npm rejecting the OIDC publish is consistent with that step not having been done.

### What I learned
- gb-riscv32 is 42 JavaScript files, 8,886 lines. Ten of them import the toolkit (`compiler/hir/{ir,hir,cleanup,passes}.js`,
  `compiler/rv32/{liveness,freq,mclean,backend,mir,regalloc}.js`), using `tk.pass`, `tk.std.{dominators,loops,
  depthFirst,dataflow}`, `tk.frag.edges`, `tk.ir`, `tk.fragment`, `tk.lattice.sets`, `tk.seq`.
- `npm run golden` compares all 1,728 regions of three games, with and without RVC, to `tests/golden/`: an exact gate
  for a port that must not change the machine code.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- After the user sets the trusted publisher: rerun `gh workflow run publish-npm.yml --ref v0.2.0 -f npm_tag=latest
  -f dry_run=false`, then tell the port agent.

### Code review instructions
- N/A

### Technical details
- The port's subagent writes `log/02-diary-typescript-port.md`.
