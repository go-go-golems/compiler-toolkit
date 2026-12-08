---
Title: 'Diary: gb app'
Ticket: CTK-022
Status: active
Topics:
    - gb
    - rv32
    - esp32-p4
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-07T09:41:54.56057915-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: gb app

The move of go-go-golems/gb-riscv32 into this monorepo as `apps/gb` (ticket CTK-022), by the agent working in the
worktree `compiler-toolkit-wt/gb-app` on branch `ctk-022/gb-app` (from `ctk-015/p4b-backend` at 8bd378d, PR #18's
head). Design: [../design/01-design-gb-riscv32-as-apps-gb.md](../design/01-design-gb-riscv32-as-apps-gb.md).

## Step 1: The request, the ticket, and gb-riscv32's history merged under apps/gb

The user asked whether gb-riscv32 should join this repository as an app; the coordinator recommended `apps/gb`, the
user agreed, and this agent was briefed to do the move. This step created the ticket (design doc, this diary) and
brought gb-riscv32's 11 commits along under `apps/gb/`, unchanged except for the path prefix.

The history came by rewriting a scratch clone with `git filter-repo --to-subdirectory-filter apps/gb` and merging it
with `--allow-unrelated-histories`, not by `git subtree add`: a subtree merge keeps the original commits with their
paths at the root, so `git log -- apps/gb` would show only the merge. With the rewrite, it shows all 11.

### Prompt Context
**User prompt (verbatim):** "ok, do you think we should move gb-riscv32 into this repsitory as an app as well (the
other repo is an experimet)" — the coordinator recommended moving it as `apps/gb` (it can then use mid's optimizer and
the RV32 backend from the workspace, which are not on npm; one P4 platform to share instead of two firmwares; the gate
covers it) — and the user answered: "yes".
**Assistant interpretation:** Import gb-riscv32 (main at 1e32fdf) as `apps/gb` with its history; make it a workspace
app on the workspace toolkit (0.2.0) instead of 0.1.0 from npm; keep ROMs out of git with tests that skip without
them; put it in the gate and CI; validate once on the PicoCalc; commit locally, no push, no PR.
**Inferred user intent:** One repository for the compilers and the P4 platform, so that gb can later move onto the
shared mid optimizer and RV32 backend, and so that the gate protects it.
**Commit (code):** c3b6aad — "CTK-022: gb-riscv32 (go-go-golems/gb-riscv32 main at 1e32fdf) with its history, under apps/gb"

### What I did
- Read both repositories' `AGENTS.md` and README, gb-riscv32's `docs/provenance.md`, `package.json`, `Makefile`,
  `.gitignore`, CI and its GBRV-012 ticket layout; this repo's `tools/gate/{suites,types}.ts`, gate README and
  `tools/uu/README.md` (`$CTK_THIRD_PARTY` on uu is `~/ctk-uu/_third_party`).
- `docmgr ticket create --ticket CTK-022 …`, `docmgr doc add --doc-type log --title "Diary: gb app"`, and
  `docmgr doc add --doc-type design --title "Design: gb-riscv32 as apps/gb"`.
- `git clone --no-local -q /home/manuel/code/wesen/go-go-golems/gb-riscv32 /tmp/ctk022-scratch/gb` (the source
  checkout's working tree untouched), then `git filter-repo --to-subdirectory-filter apps/gb --force` there.
- Checked the rewritten history for ROMs: `git log --all --name-only --format= | sort -u | grep -E '\.(gb|gbc|sav|gbimg)$|/roms'`
  printed nothing (the `roms` link was always ignored).
- `git fetch /tmp/ctk022-scratch/gb main:refs/ctk022/gb-history`, `git merge --no-ff --allow-unrelated-histories`,
  then deleted the temporary ref.

### Why
- filter-repo over `git subtree add`: see above; `git log -- apps/gb` is the requirement, and per-file
  `git log --follow` works too because every commit already has the `apps/gb/` paths.

### What worked
- `git log --oneline -- apps/gb` lists the 11 commits (9180018 … 506e996); the merge is c3b6aad.

### What didn't work
- N/A

### What I learned
- The rewrite changes every hash. The map (from `.git/filter-repo/commit-map`) is in the design doc, so the original
  hashes quoted in GBRV-012's diary and in `docs/provenance.md` can be found here.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- That the merge commit (two roots now) is acceptable for this repository's history; the alternative was a squash.

### What should be done in the future
- See the design doc's follow-ups.

### Code review instructions
- `git log --oneline -- apps/gb`; `git show --stat c3b6aad | head`.

### Technical details
- gb-riscv32 main 1e32fdf → 506e996 here; 4d64efd (its first commit) → 9180018.

## Step 2: A workspace app on toolkit 0.2.0, the ROMs outside the repository, GBRV-012 at the root

This step made `apps/gb` a workspace of the monorepo: its `package.json` takes `@go-go-golems/compiler-toolkit` through
the workspace (`*`) instead of 0.1.0 from npm, every node invocation runs with `--conditions=ctk-source` (the
toolkit's TypeScript sources, as the other apps), and the per-repository files the monorepo provides are gone. The ROMs
now come from a directory outside the repository, found the same way by every script, and the checks that need them
skip without them.

Going from 0.1.0 to 0.2.0 broke nothing in the compiler's use of the toolkit. The one breakage was a path:
`compiler/image.js` read the toolkit's version from `apps/gb/node_modules/…/package.json`, which a workspace does not
have. All 1,728 regions of the three games compile to the same machine code as on 0.1.0.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Task items 2 (ttmp), 3 (workspace app) and 4 (ROMs) of the brief.
**Inferred user intent:** gb builds and tests in the monorepo like the other apps, with no ROM ever in git.
**Commit (code):** 4fac303 — "CTK-022: apps/gb is a workspace app on the workspace toolkit; ROMs from outside the repository"

### What I did
- `git mv apps/gb/ttmp/2026/12/05/GBRV-012--* ttmp/2026/12/05/`; `git rm` of `apps/gb/ttmp` (templates, guidelines,
  vocabulary: `diff` showed them identical to the root's), `.ttmp.yaml`, `.github`, `package-lock.json`.
- `apps/gb/package.json`: `@go-go-golems/ctk-gb`, private, toolkit `*`; scripts `check`, `test` (checks off and on),
  `golden`, `cpu-test`, `pie-test`, `image-check`, `gbrv`, all with `--conditions=ctk-source`. Makefile: `NODE`.
- `compiler/image.js` `compilerId()`: `import.meta.resolve('@go-go-golems/compiler-toolkit/package.json')`.
- `tools/check.mjs` (`npm run check`): imports the 29 compiler modules, `node --check` on the 16 scripts.
- `tools/roms.mjs`: `$GB_ROMS`, `$CTK_THIRD_PARTY/gb-roms`, `<repo>/../_third_party/gb-roms` (apps/c's default third-party
  directory), first that exists; `node tools/roms.mjs dir|GAME`. Used by `train.sh`, `gbrv.mjs`, `golden-from-lab.mjs`,
  `fw-build.sh` (→ `-D GBRV_ROMS=…`, read by `firmware/main/CMakeLists.txt`), and `tests/games.mjs` (new: ROM and
  profiles for the two checks; trains when profiles are missing; skips with a reason, or throws with `--require-roms`).
  `tools/gbrv.py` got the same lookup (`rom_dir()`, `rom(game)`).
- ROM rules (`*.gb`, `*.gbc`, `*.sav`, `roms`) in the root `.gitignore`; `apps/gb/.gitignore` keeps build outputs.
- ROMs: `cp -L` from gb-riscv32's `roms/` (a link to the lab's) to
  `/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/_third_party/gb-roms/`, made read-only; `rsync` to uu's
  `~/ctk-uu/_third_party/gb-roms/` (uu's `~/ctk-uu/env` sets `CTK_THIRD_PARTY=$HOME/ctk-uu/_third_party`). sha256
  prefixes on both: `3080bcc2eb9965de`, `42045a1642f77b56`, `49fbd2f61f953d5e`.
- `apps/gb/AGENTS.md` rewritten under the root's rules; README, `docs/architecture.md`, `docs/image-format.md`,
  `docs/provenance.md` updated; root README lists `apps/gb`; the board-lease comments in `apps/wasm/p4/host/p4.ts` and
  `apps/c/realworld/doom/p4.ts` name `apps/gb/tools/board-lock.sh`.

### Why
- GBRV-012 at the root: one docmgr tree; see the design doc.
- `_third_party/gb-roms` beside the checkout as the last default: it is where apps/c keeps its third-party data on the
  laptop, so the worktrees share one copy and nothing needs an environment variable.
- The golden check demoted to a diagnostic: the root `AGENTS.md` forbids gating byte-identical output, and the
  toolkit is shared; gb-riscv32's AGENTS.md rule "the compiler's output is exact" contradicted it.

### What worked
- `npm run check`: `check: 29 compiler modules loaded, 16 scripts parsed (.)`.
- `npm test`: 7 pass, 0 fail with checks off; 7 pass, 0 fail with `TK_CHECKS=1`.
- `make -j4 host` (2.5 s); `make cpu-test`: `check-meta: 500 opcodes, 397896 vectors: 0 opcodes with metadata
  mismatches`, both `cpu_vectors` builds `1462272 vectors … 0 mismatching vectors`, `cpu-test: PASS` (7.6 s);
  `make pie-test`: `2000 random cases, 44128 spans, 0 cases differ`, `PASS` (0.9 s).
- `node --conditions=ctk-source compiler/sm83/gen-interp.js` then `git diff --stat runtime/gen`: empty.
- `npm run golden` (training the three games first): `sml: records equal; 265 regions, 0 differ; 17.5 s`,
  `metroid2: records equal; 521 regions, 0 differ; 21.7 s`, `sml2: records equal; 942 regions, 0 differ; 30.8 s`
  (1:29 wall).
- `npm run image-check`: sml 265 regions / 1602 blocks, metroid2 521 / 2897, sml2 942 / 3888, each "placed at
  4a000000, 4a123454, 40800000: 0 problems" (1:18 wall).
- Without ROMs (`GB_ROMS=/tmp/ctk022-noroms`, an empty directory): `image-check sml: SKIP: no ROM for sml ('Super Mario
  Land (World) (Rev 1).gb') in /tmp/ctk022-noroms`, exit 0; with `--require-roms`, `Error: image-check sml: no ROM …
  (--require-roms)`, exit 1; `golden` skips the same way.

### What didn't work
- My first edit of `tools/gbrv.py` was a Python script with `assert 'ROMS' not in s`, which failed on the new
  `GB_ROMS` text (`AssertionError: ['    """The ROM directory, as tools/roms.mjs finds it: $GB_ROMS, …`); nothing had been
  written. Rerun with the assertion narrowed to `ROMS[`/`ROMS =`.

### What I learned
- The toolkit's 0.1.0 → 0.2.0 change (to TypeScript, `dist/` plus a `ctk-source` export condition) is invisible to a
  JavaScript consumer that uses only `tk` at run time, as long as it runs with the condition (or a built `dist/`).

### What was tricky to build
- `tools/check.mjs` cannot import `compiler/sm83/gen-interp.js`: it is a script that writes
  `runtime/gen/interp_ops.inc` on import. It is syntax-checked instead.

### What warrants a second pair of eyes
- The golden check's demotion from a rule to a diagnostic (apps/gb/AGENTS.md, README, docs/architecture.md).
- `GBRV_ROMS` is a CMake cache variable: a `build/fw` configured once without ROMs keeps `""` until `fw-build.sh` passes
  a value again (it always passes one).

### What should be done in the future
- A host-side behavioural check of compiled code (the design doc's "Later").

### Code review instructions
- `apps/gb/tools/roms.mjs`, `apps/gb/tests/games.mjs`, `apps/gb/package.json`, `apps/gb/compiler/image.js`
  (`compilerId`), `apps/gb/AGENTS.md`.
- `cd apps/gb && npm run check && npm test && make cpu-test && make pie-test`; with ROMs, `npm run image-check`.

### Technical details
- ROM lookup order: `$GB_ROMS` → `$CTK_THIRD_PARTY/gb-roms` → `<repo>/../_third_party/gb-roms`.

## Step 3: apps/gb in the gate and CI

The gate learned four apps/gb suites and CI the gb-riscv32 jobs: `npm test` comes with the root's, three steps add
the generated interpreter check and the Makefile tests, and a new job builds the firmware in ESP-IDF's container.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Task item 5.
**Inferred user intent:** gb is protected by the same gate and CI as the other apps.
**Commit (code):** 75685ad — "CTK-022: apps/gb in the gate and in CI"

### What I did
- `tools/gate/suites.ts`: `apps/gb` in `TESTS` (`checks-off` ≥ 7, `checks-on` ≥ 7; its `typecheck/apps/gb` runs
  `npm run check`), and `gbSuites`: `gb/cpu-test`, `gb/pie-test` (`make`, report `exit`), `gb/image-check`
  (`npm run image-check -- --require-roms`, `data: ['gb-roms']`, 1.5 min).
- `tools/gate/test/select.test.ts`: the suite sanity test lists real workspaces outside its fixture; added `apps/gb`.
- `.github/workflows/test.yml`: two apps/gb steps after the workspace tests, and the `gb-firmware` job
  (`espressif/idf:v5.4.2`; `safe.directory` is `$GITHUB_WORKSPACE`, the checkout's root, now that the app is a
  subdirectory).
- `tools/gate/README.md`: a row for the gb suites.

### Why
- golden is left out of the gate (Step 2's "Why"); image-check is a consistency check of two paths in the same tree
  (the C loader against direct encoding), not a comparison with frozen output.

### What worked
- `npm test` in `tools/gate` after the sanity-test fix: 32 pass, 0 fail.

### What didn't work
- `npm test` in `tools/gate` first: `✖ the suites: unique names, every expectation positive, every workspace real, data
  relative` — `AssertionError [ERR_ASSERTION]: test/apps/gb: apps/gb` (`test/select.test.ts:151`): its allow-list of
  workspaces outside the fixture did not know apps/gb.

### What I learned
- `npm run gate -- affected --base 8bd378d --dry-run` selects every suite: the root lockfile and `tools/gate` changed,
  and those reach everything. So the gb suites go through the harness on their own now (`--suites`) and everything
  once in the full gate at the end, rather than an affected run that is a full run twice.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- CI's `gb-firmware` job and the new steps have not run on GitHub (no push in this ticket).

### What should be done in the future
- N/A

### Code review instructions
- `git show 75685ad`.

### Technical details
- N/A

## Step 4: The gb suites through the gate on uu, then the board: firmware, images, two games against the host

The gb suites went through the gate harness on uu on their own first (`--suites`, see Step 3's "What I learned"). All
five passed. Then one board session ran: build the firmware from `apps/gb` with the ROMs from the new ROM directory,
flash the app partition with `idf.py app-flash`, upload two images compiled on toolkit 0.2.0, and compare compiled and
interpreted play with the host's interpreter. Every frame hash agreed.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Task item 6 (the board, once, at the end) and the gate check of the new suites.
**Inferred user intent:** The moved app still produces a working game on the PicoCalc.
**Commit (code):** N/A (no code change; the suite's minutes and the gate README are in the next commit)

### What I did
- `npm run gate -- affected --base 8bd378d --suites test/apps/gb,gb,test/tools/gate` (log `/tmp/ctk022-gate-gb.log`,
  run record `tools/gate/out/runs/gb-app-20261207-145029-d337.json`).
- `taskset -c 0-3 tools/fw-build.sh` in `apps/gb` (2:00 wall): `build/fw/gbrv-p4.bin` 1,510,384 bytes, sha256
  `fd9f6fd2a113…`; partition table sha256 `72721dc3ce25…`; no `gbrv: no ROM` warning, so all three ROMs were embedded.
- `npm run gbrv -- image sml` (31.5 s), `… image metroid2` (33.5 s).
- `tools/board-lock.sh acquire ctk-022` at 09:52:47 (the lab's script; the same lease as `apps/gb/tools/board-lock.sh`).
  Before flashing, `tools/gbrv.py cmd games` answered `#ERR unknown command: games (info, isa, bench, exec, pie, mmu, w,
  reboot)`: the board ran apps/wasm's P4 firmware, which does not poll the keyboard, so no `hold` was needed.
- `idf.py -C firmware -B build/fw -D SDKCONFIG=… -D GBRV_GAMES=metroid2;sml;sml2 -D GBRV_ROMS=… -p <by-id port>
  app-flash`: `Chip is ESP32-P4 (revision v1.3)`, `Wrote 1510384 bytes (799992 compressed) at 0x00010000 in 18.6
  seconds`, `Hash of data verified.` Only 0x10000 was written; no `--force`.
- `cmd games` (three games, metroid2 running with GBRV-012's old image), `cmd sd` (mounted, `SD32G`), `cmd images`.
- `tools/gbrv.py put build/games/sml/sml.gbimg 2c27ec70/images/sml.gbimg`, `cmd game sml`,
  `compare sml 3000 compiled`; the same for metroid2 (`dee05370/…`); then `compare sml 3000 interp`.
- `tools/board-lock.sh release ctk-022` at 09:54:34.

### Why
- `compare` is the behavioural check of compiled code: the board's compiled run and the host's interpreter on the same
  seeded input must agree on every 100th frame hash and on the cycle count.

### What worked
- Gate: `gate affected: PASS: 5 jobs on uu, 6 records, 48 passed, 1 skipped; 1 min 41 s; tree 80ccaac807ff (HEAD
  75685ad + changes)`: `test/apps/gb` checks-off 7, checks-on 7 (3 s); `gb/cpu-test` ok (8 s); `gb/pie-test` ok (1 s);
  `gb/image-check` ok (1 min 38 s, training included); `test/tools/gate` 31 (1 skipped: the git test in a copy).
- Upload: sml `806016 bytes at 6000000 baud in 1.58 s … crc dabe64a9` (host `dabe64a9`); metroid2 `1183772 bytes … crc
  1885fd9a` (host `1885fd9a`).
- Load: `#IMAGE {"ev":"loaded","name":"sml",…,"regions":265,"blocks":1602,"relocs":19081,"at":"0x4a000000","ms":1459,
  "info":"game=sml;regions=265;rvc=1;compiler=gb-riscv32 0.1.0 (compiler sha256 5d05c0c15238, toolkit 0.2.0)"}`;
  metroid2 the same with 521 regions, 25,681 relocations, 2,140 ms.
- `sml compiled: 30 hashes compared, 0 differ` (`cyc` 210501780, `compiled_share` 0.9543, 547.1 µs/frame);
  `metroid2 compiled: 30 hashes compared, 0 differ` (0.9713, 678.1 µs/frame); `sml interp: 30 hashes compared,
  0 differ` (996.6 µs/frame, the same final hash `3146913e` and cycle count as compiled).

### What didn't work
- The first `cmd games` after the flash printed `unknown command � (try help)` before the answer: a stray byte on the
  line at boot; the answer itself was complete.

### What I learned
- The firmware is the same size as GBRV-012's (1,510,384 bytes) and the images the same sizes; only the info string
  (toolkit 0.2.0) changes the image CRCs.

### What was tricky to build
- `idf.py app-flash` must be given the build's own `-D` values (SDKCONFIG, GBRV_GAMES, GBRV_ROMS) so that it does not
  reconfigure the build directory into a different firmware before flashing.

### What warrants a second pair of eyes
- The µs/frame numbers are reported, not gated, and were not taken under the README's protocol (sound on, unpaced, but
  one run each): 547.1 against the README's 540.1 for SML, 678.1 against 670.9 for metroid2.

### What should be done in the future
- sml2 was not compared in this session (the card still holds GBRV-012's sml2 image).

### Code review instructions
- Repeat: lease, `tools/fw-build.sh`, the `idf.py … app-flash` line above, `npm run gbrv -- image GAME`,
  `tools/gbrv.py put …`, `tools/gbrv.py compare GAME 3000 compiled`.

### Technical details
- The board was left running gb's firmware with metroid2 loaded.

## Step 5: The full gate on the final tree

One `npm run gate -- full` on 05a9d09 (clean tree), native engines only. It passed: every suite of the repository on
uu and bling, the four new apps/gb suites included.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Task item 7: one full gate at the end.
**Inferred user intent:** The move leaves every gate green.

### Evidence and commits
- `npm run gate -- full --md /tmp/ctk022-full.md`: `gate full: PASS: 42 jobs on uu, bling, 95 records, 434208 passed,
  9316 skipped; 9 min 34 s; tree ac6f04b03255 (HEAD 05a9d09)`; run record
  `tools/gate/out/runs/gb-app-20261207-145503-53ab.json`.
- apps/gb: `test/apps/gb` checks-off 7, checks-on 7 (4 s); `gb/cpu-test` ok (16 s); `gb/pie-test` ok (1 s);
  `gb/image-check` ok (2 min 08 s, under the full run's load).
- The rest at their counts, e.g. `test/apps/wasm` 265 / 265, `test/apps/c` 199 / 199, spec v1 18830 and v2 52811 on
  `spec/native`, `corpus/torture/native` 1518, `libc-test/native` 120, `bench` 13 per build.

### Noteworthy decisions or failures
- No failures. A test merge of `ctk-021/backend-package` (c80d52f) into this branch, in a scratch worktree (aborted),
  conflicts in one line only: `tools/gate/test/select.test.ts`'s allow-list, where CTK-021 adds `packages/backend` and
  this branch `apps/gb`; the resolution keeps both.

### Remaining requirements and next action
- Not pushed, no PR (the brief). The follow-ups are the design doc's "Later" and `tasks.md`.

## Step 6: GBRV-013 (gb-riscv32's PR #1, the TypeScript port) merged into apps/gb

The coordinator found that the move had left out gb-riscv32's open PR #1, "GBRV-013: the compiler and tools in
TypeScript (the same machine code: 1,728 golden regions, 0 differ)", branch `gbrv-013/typescript`. The user decided to
archive gb-riscv32, so that work had to come into `apps/gb` first. It came the same way as the first import, and
merged onto it. Then CTK-022's changes were re-applied on the TypeScript files, and `npm run check` became a real
type-check.

Every check passed on the first run after the merge: tsc, 11 + 11 tests, cpu-test, pie-test, image-check, and golden
with 0 of 1,728 regions differing. The image sizes and the firmware are unchanged apart from comments, so no board
session was needed.

### Prompt Context
**User prompt (verbatim):** see Step 1. This step was asked by the coordinator after the first report: bring
gb-riscv32's PR #1 (`gbrv-013/typescript`, 27 commits) into `apps/gb` with its history, re-apply CTK-022's changes on
the TypeScript versions, and make `npm run check` a real type-check with `customConditions: ["ctk-source"]`; don't touch
the GitHub repository or the PR.
**Assistant interpretation:** A second history import and a merge with conflict resolution, then the same checks and
one full gate.
**Inferred user intent:** Nothing of gb-riscv32 is lost when it is archived.
**Commit (code):** 5986abe — "CTK-022: GBRV-013 (gb-riscv32 PR #1, the compiler and tools in TypeScript) merged into apps/gb, on the workspace"

### What I did
- `git clone --no-local` of the local checkout into `/tmp/ctk022-gbrv013/gb`, origin set to the checkout's origin
  URL, `git fetch origin gbrv-013/typescript:gbrv-013/typescript`. That gave 27 commits on main, merge base 1e32fdf;
  `git diff --stat main gbrv-013/typescript` showed `69 files changed, 4571 insertions(+), 1938 deletions(-)`.
- `git filter-repo --to-subdirectory-filter apps/gb --force`: main → 506e996, the same commit as the first import, so
  the branch's merge base is in this repository's history.
- `git fetch` into `refs/ctk022/gbrv013`, `git merge --no-ff --no-commit`. Conflicts:
  - modify/delete: `.github/workflows/ci.yml`, `package-lock.json` (deleted here), `tests/image/check.mjs` (deleted
    there; it became `check.ts`);
  - content: `Makefile`, `README.md`, `compiler/image.ts`, `docs/image-format.md`, `package.json`,
    `tests/golden/check.ts`, `tools/gbrv.ts`, `tools/golden-from-lab.ts`.
- Resolution: `git checkout --theirs` on the content conflicts, `git rm` of the three deleted files, then the CTK-022
  changes re-applied:
  - package.json: `ctk-gb`, toolkit `*`, `--conditions=ctk-source`, `check` = tsc (its `typecheck` renamed), and
    `npm test` = check + tests with checks off and on;
  - tsconfig `customConditions`; the Makefile's `NODE`; image.ts's `import.meta.resolve`;
  - `tools/roms.mjs` → `tools/roms.ts` (typed; reads games.json through `inputs.ts readGames`);
  - `tools/inputs.ts`: `readGame` takes the ROM from `romPath`, and the new `checkedGame` + `checkArgs` replace
    `tests/games.mjs`;
  - golden/image checks, golden-from-lab, train.sh, fw-build.sh, the firmware CMake comment, gbrv.py's comment;
  - README and image-format.md edits redone on the new text;
  - `tools/check.mjs` removed.
- `git mv apps/gb/ttmp/2026/12/05/GBRV-013--* ttmp/2026/12/05/`.
- Stale `.mjs` names in comments (gbrv.ts, gb-layout.ts, `runtime/gb_abi.h`, the firmware's static-assert message,
  compile.test.ts) → `.ts`.
- `tools/gate/suites.ts`: `test/apps/gb` at 11 per mode; `.github/workflows/test.yml`: `gen-interp.ts`.
- `npm install` at the root (the lockfile gains apps/gb's devDependencies `@types/node`, `typescript`, already in it
  for the other apps).

### Why
- `checkedGame` in `inputs.ts` rather than a separate test helper: GBRV-013 had made `inputs.ts` "one reader of a
  game's ROM and profiles", and the skip belongs beside it.

### What worked
- `npm run check` (tsc): no output, exit 0.
- `npm test`: `tests 11`, `pass 11`, `fail 0` with checks off, and the same with `TK_CHECKS=1`.
- After `make clean`: `make -j4 host` ok; `make cpu-test`: both builds `1462272 vectors … 0 mismatching vectors`,
  `cpu-test: PASS`; `make pie-test`: `PASS`; `node --conditions=ctk-source compiler/sm83/gen-interp.ts` leaves
  `runtime/gen` unchanged.
- `npm run golden` (diagnostic; the clean build meant training ran first): `sml: records equal; 265 regions, 0 differ`,
  `metroid2: … 521 regions, 0 differ`, `sml2: … 942 regions, 0 differ` (1:39).
- `npm run image-check -- --require-roms`: sml 806,016-byte image, metroid2 1,183,772, sml2 1,828,668 (as before the
  merge), each `0 problems` (1:30).
- Skips: `GB_ROMS=/tmp/ctk022-noroms` → `golden sml: SKIP: no ROM for sml (…) in /tmp/ctk022-noroms`, exit 0; with
  `--require-roms` image-check throws `Error: image-check sml: no ROM … (--require-roms)`; `tools/roms.ts sml` exits 1.
- `tools/fw-build.sh` (all three ROMs embedded): `gbrv-p4.bin` 1,510,384 bytes, the same size; sha256 `41312bedd6df…`
  (Step 4's was `fd9f6fd2a113…`; the C changes are comments only).

### What didn't work
- N/A (no check failed).

### What I learned
- filter-repo's rewrite is deterministic, so a second import of the same repository maps the shared history onto the
  commits already here, and the merge has a real base.

### What was tricky to build
- `tools/roms.ts` and `tools/inputs.ts` import each other. That is safe because both only call the other inside
  functions. `roms.ts` run as a script still loads `inputs.ts`, and so the compiler's frontend, so it needs
  `--conditions=ctk-source` (train.sh and fw-build.sh pass it).

### What warrants a second pair of eyes
- The firmware hash differs from Step 4's for the same C code apart from comments. I did not chase this: the comment
  edits to `gb_abi.h` and to the CMake message are the only source changes, and IDF embeds build metadata.

### What should be done in the future
- N/A beyond the design doc's "Later" (TypeScript is now done).

### Code review instructions
- `git show 5986abe -- apps/gb/package.json apps/gb/tsconfig.json apps/gb/tools/inputs.ts apps/gb/tools/roms.ts apps/gb/compiler/image.ts`.
- `cd apps/gb && npm test && make cpu-test pie-test`; with ROMs, `npm run image-check -- --require-roms`.

### Technical details
- GBRV-013's commits, gb-riscv32 → here (filter-repo `commit-map`): 1a3b4b6 → b990278, 8604217 → 8479b4a,
  3597466 → f667acf, 231c70a → b655700, 8fafe49 → 4920f02, b9c8919 → 52121a7, a22e361 → 51da9c0, 128fb1d → b33c69c,
  9b22e0f → 4bf7855, a2f3ea0 → 700967c, 8fa2160 → 56419ba, cbe7f74 → 2b047ee, f0c9b08 → ddf946a, 3c112df → 253f1aa,
  39cad1b → f92cde0, c352b82 → fa67ed5, f7b0236 → 999aa0b, 0fe3be2 → d7b1f71, 716df60 → 38a8177, 2c43797 → d652c4c,
  c254dbd → 3247a44, 3989dab → 77285d2, f95282e → 5b51225, 58aa819 → e1bff8d, d0b6f12 → 4b0e3ff, 8c7aa0b → f53468e,
  e9f6bd5 → b0459f0.
- `git log --oneline -- apps/gb | wc -l`: 40 (11 + 27 + CTK-022's 4fac303 and 5986abe).

## Step 7: The full gate after GBRV-013

I ran one `npm run gate -- full` on 0ea0b71, a clean tree with GBRV-013 merged, native engines only. It passed.

### Prompt Context
**User prompt (verbatim):** see Step 1 (the coordinator's GBRV-013 request: Step 6).
**Assistant interpretation:** The full gate on the result.
**Inferred user intent:** The merged TypeScript port keeps every gate green.

### Evidence and commits
- `gate full: PASS: 42 jobs on uu, bling, 95 records, 434216 passed, 9316 skipped; 6 min 56 s; tree 3bb3b8979c2e (HEAD
  0ea0b71)`; run record `tools/gate/out/runs/gb-app-20261207-151434-d722.json`.
- `test/apps/gb`: checks-off 11, checks-on 11; `gb/cpu-test`, `gb/pie-test`, `gb/image-check`: ok. Each other suite is
  at its count, 8 more passes than Step 5's run: apps/gb's 4 new tests in each of the two modes.

### Noteworthy decisions or failures
- None.

### Remaining requirements and next action
- Not pushed; the coordinator archives gb-riscv32.
