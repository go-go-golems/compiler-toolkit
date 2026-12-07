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

## Step 2: Toolkit 0.2.0 published; gb-riscv32 will use packages/rv32 once it is published

The publish of toolkit 0.2.0 failed twice more before it succeeded. Each time the cause was on npm's side, in the
trusted-publisher entry, and the user fixed it there. The third run from the tag `v0.2.0` published the package with
provenance. The user also decided that gb-riscv32 will use compiler-toolkit's `packages/rv32` once that package is
ready and published.

### Prompt Context
**User prompts (verbatim):** "it's setup, status: pending validation"; "yes, gb-riscv32 could use that package once
it's ready and published"; then npm's status page, pasted: "Permissions: npm stage publish … Status: Pending
validation … Publish once before Dec 8, 2026, 3:00 AM UTC to validate this configuration." with "is what it says";
then "i allowed npm publish"
**Assistant interpretation:** Rerun the publish after each change to the npm configuration; record the decision about
`packages/rv32`.
**Inferred user intent:** 0.2.0 on npm for the port, and one RV32 encoder for both projects later.
**Commit (code):** N/A

### What I did
- Run 47601028757 (`gh workflow run publish-npm.yml --ref v0.2.0 -f npm_tag=latest -f dry_run=false`), after the
  trusted publisher was set: failure.
  ```
  npm notice publish Signed provenance statement with source and build information from GitHub Actions
  npm error code E403
  npm error 403 403 Forbidden - PUT https://registry.npmjs.org/@go-go-golems%2fcompiler-toolkit - OIDC permission denied for this action
  ```
  The OIDC identity was now accepted (the provenance was signed), but the entry allowed only "npm stage publish".
  npm's documentation (https://docs.npmjs.com/trusted-publishers) says that stage publish is always allowed and that
  direct `npm publish` must be enabled per configuration.
- The user enabled `npm publish`. Run 47601227107: success; `+ @go-go-golems/compiler-toolkit@0.2.0`, "Provenance
  statement published to transparency log: https://search.sigstore.dev/?logIndex=4274871231".
- The registry showed the version after about 70 s: `npm view … dist-tags` → `{"latest":"0.2.0"}`; integrity
  `sha512-QFqdWIPnIZzSQjA+qC2++NQ/J7w4qhusWYkLxBkNz88dBfjtlMNb0rbyPqVxNJNmcVQjmB1nu8lebvt535Pq4Q==`. That is the same
  integrity the failed run's tarball reported, so the published tarball is the one the workflow tested.
- Told the port agent, which installs 0.2.0 with a one-off `--before` and gates the switch with `npm run golden`.
- Told the agent building `packages/rv32` (CTK-007) to lay the package out for publishing like `packages/toolkit`:
  exports, `dist/` with declarations, `files`, a README and a LICENSE. It stays `private` until the user decides to
  publish it, and keeps an encoding entry point that gb-riscv32 can adopt without changing its output.

### Why
- Dispatching on the tag kept the published contents fixed across the three attempts.

### What worked
- Trusted publishing with provenance, from the tag.

### What didn't work
- The two publish failures above (E404, then E403). Both were npm configuration, not the workflow.

### What I learned
- npm trusted-publisher entries can allow only `npm stage publish`; direct `npm publish` has to be enabled per
  entry, or OIDC publishes fail with E403 "OIDC permission denied for this action".
- A new entry is "Pending validation" until its first successful publish, within two days of its creation.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- N/A

### What should be done in the future
- When `packages/rv32` is published, switch gb-riscv32's `compiler/rv32/{isa,rvc,encode}` to it, gated by
  `npm run golden`.

### Code review instructions
- N/A

### Technical details
- Tag `v0.2.0` → `77ed3c7` (compiler-toolkit `main`, "Merge pull request #1 from go-go-golems/ctk-002/typescript").

## Step 3: The port verified independently

The port agent reported the port finished at 8c7aa0b (its diary `02-diary-typescript-port.md`, Steps 1–8). I checked
the evidence it rests on, then reran every gate myself.

### Evidence and commits
- `git diff --name-status main..HEAD -- tests/golden/`: only `R063 check.mjs → check.ts`. The three golden tables
  (`sml.json`, `metroid2.json`, `sml2.json`) are unchanged. The checker's comparison is unchanged too: ROM CRC,
  `regionsSha256` of the inputs, size and CRC per region, with and without RVC. Only the ROM and profile reading moved
  into `tools/inputs.ts` `readGame`, which reads `build/games/GAME/prof/*.txt` in name order as before and fails
  when there are none.
- No `.js`/`.mjs`/`.cjs` remain in `compiler/`, `tests/` or `tools/` (44 `.ts` files); `roms/` is ignored and no
  ROM is tracked.
- Gates on 8c7aa0b, each after the timing-marker wait (23:32–23:36):
  - `npm run typecheck`: exit 0;
  - `npm test`: 11/11;
  - `npm run golden`: sml 265, metroid2 521, sml2 942 regions, 0 differ, records equal;
  - `npm run image-check`: 0 problems for all three;
  - `npm run cpu-test`: PASS, 0 metadata findings, 0 mismatching vectors of 1,462,272 in both bus modes.
- The `callsIn` finding checked: in toolkit 0.2.0, `Block.values()` takes no argument, while `Fn.values(kind?)`
  filters. So `b.values('call')` in the lab's code returned every value, as the agent says, and
  `f.values('faddr')` (passes.ts:139) is correct.

### Noteworthy decisions or failures
- The `callsIn` fix is left to the user; it changes nothing on the three games.

### Remaining requirements and next action
- The user decides on `callsIn` and on a PR for `gbrv-013/typescript`. Switching to `@go-go-golems/rv32` waits for
  its publication.
