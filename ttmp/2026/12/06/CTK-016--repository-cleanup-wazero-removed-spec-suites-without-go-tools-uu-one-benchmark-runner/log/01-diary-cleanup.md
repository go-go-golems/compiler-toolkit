---
Title: 'Diary: cleanup'
Ticket: CTK-016
Status: active
Topics:
    - cleanup
    - benchmarks
    - infrastructure
    - webassembly
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-06T17:16:25.699336711-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: cleanup

## Step 1: The cleanup ticket, and the three unmerged branches merged in

The cleanup PR (wazero out, spec suites without Go, the uu scripts as `tools/uu/`, one benchmark runner,
housekeeping) has to sit on top of three branches whose PRs have not landed: the vectorizer (ctk-013/vec), the
AArch64 backend (ctk-012/arm64) and real-world C (ctk-011/realworld). Most of what the cleanup touches (the uu
scripts, three of the five benchmark runners, the realworld harness's wazero engine) exists only there. I created
this ticket and its diary, and merged the three branches into `ctk-016/cleanup` in the order given.

### Prompt Context
**User prompt (verbatim):** "make cleanup PR", pasted with the coordinator's proposal, which is the scope:

> 1. Remove wazero.
>    - Code: apps/c/src/wazero.ts, the Go benchmark harness in apps/wasm/bench/wazero/, and the wazero engines in bench/run.ts.
>    - Spec suites: the runner reads its test scripts out of wazero's Go module cache. I'd switch it to a pinned, checksummed download of the official WebAssembly spec test suite, so the checks no longer need Go at all.
>    - Old result files stay as history.
> 2. One benchmark runner and one results format. Today there are five: apps/wasm/bench/run.ts; CTK-008's benchmark scripts; CTK-011's timing scripts (19, 30, 31, 55, 61–63); CTK-013's comparison scripts; the real-world harness's timing. One tool would take workloads × builds × engines, run them on uu and write one JSON format. The dashboard's data would come straight from it.
> 3. Move the uu scripts into the repo (tools/uu/). The setup, sync, checks and timing wrapper (16–19) currently live in a ticket folder, but they're infrastructure now. Also drop the workaround in CTK-006's script 27 that patches files on uu.
> 4. Housekeeping: Delete merged worktrees and branches […]. Close the finished tickets (CTK-006 to CTK-013). Fix stale README counts, such as rv32emu torture 1,453 → 1,455.

**Assistant interpretation:** The coordinator's brief narrows it: worktrees, branches and the pve VMs are the
coordinator's; the tree optimizer and Typed's backend are CTK-015's. Everything else above is mine, on
`ctk-016/cleanup` on top of the three unmerged branches; commit, don't push; gates on uu through the new
`tools/uu` gates script.
**Inferred user intent:** One PR that removes dead weight (wazero, Go), turns ticket-folder infrastructure into
maintained tools, and leaves one way to time things whose output feeds the dashboard.
**Commit (code):** 5faf334, 92ade8f, 4fd68f3 (the three merges)

### What I did
- `docmgr ticket create-ticket --ticket CTK-016 --title "Repository cleanup: wazero removed, spec suites without Go, tools/uu, one benchmark runner" --topics cleanup,benchmarks,infrastructure,webassembly`
  and `docmgr doc add --ticket CTK-016 --doc-type log --title "Diary: cleanup"`.
- `git merge --no-edit ctk-013/vec` (a2bb8b3): clean, 5faf334.
- `git merge --no-edit ctk-012/arm64` (7209250): `CONFLICT (content): Merge conflict in apps/wasm/src/native/bench.ts`,
  the expected one. HEAD passed `vectorize` to `compileToSo`; arm64 wrapped the call in a `try` that skips a module
  with an `UnsupportedError`. Kept both (the `try` with `vectorize` in the options): 92ade8f.
- `git merge --no-edit ctk-011/realworld` (1ebc820): a second, unannounced conflict in `apps/wasm/test/asm.ts`.
  HEAD (via vec/SIMD) added imported and defined globals to the test assembler's `ModuleDef`; realworld added
  imported functions. Both write the import section (2) and shift export indices. Merged into one import section
  (functions, then globals) and exports that offset functions by the imported functions and globals by the
  imported globals: 4fd68f3.

### Why
The cleanup's diff must be only the cleanup once the three PRs land, and the files it changes must exist here.

### What worked
rerere recorded both resolutions (`Recorded resolution for 'apps/wasm/src/native/bench.ts'`), so a re-merge
replays them.

### What didn't work
N/A

### What I learned
`merge.ff` is off in this repository: even the vec merge, which could fast-forward, made a merge commit.

### What was tricky to build
N/A

### What warrants a second pair of eyes
The `asm.ts` resolution: index spaces are separate for functions and globals, so one import section with both
kinds is valid and the offsets are independent.

### What should be done in the future
Merge again when a branch gets new commits (ctk-011/sqlite-lua is not in ctk-011/realworld yet) and merge
origin/main once the three land.

### Code review instructions
`git show 92ade8f -- apps/wasm/src/native/bench.ts`, `git show 4fd68f3 -- apps/wasm/test/asm.ts`.

### Technical details
Base: origin/main 78550ea (PR #5 and PR #9 merged).

## Step 2: wazero out of the code; the spec suites from a pinned download (Option A)

Every wazero engine and runner left the code: apps/c's third engine (`src/wazero.ts`, the Go command
`tools/wazero-run`, its test and the wazero cases of two others), the realworld harness's `wazero` engine, apps/wasm's
Go benchmark harness `bench/wazero/` with run.ts's three wazero engines, `--interp-runs` and the table relative to
wazero, and CTK-008's corpus engine list. The spec runner, which read wazero's converted test scripts out of Go's
module cache, now reads the same files from a pinned, sha256-checked download, so nothing needs Go any more.

### Prompt Context
**User prompt (verbatim):** see Step 1. Mid-task the coordinator relayed (verbatim): "we care about end results, not
correctness or performance at each step. you can even break correctness temporarily if it makes easier for you to
refactor / cleanup / produce high quality simple composable code." — intermediate commits may fail gates; no
compatibility shims.
**Assistant interpretation:** Remove wazero everywhere it is an engine or runner; make the spec data independent of Go,
keeping exactly today's suites and counts.
**Inferred user intent:** No Go toolchain, no wazero maintenance, same conformance evidence.
**Commit (code):** 0634c7e — "Remove wazero from apps/c; the spec suites read a pinned download instead of Go's module
cache"; then the bench/README/CI commit of this step.

### What I did
- **The spec data choice: Option A.** wazero's repository carries the official spec tests converted by wast2json
  (`internal/integration_test/spectest/{v1,v2}/testdata`). Its source release is a GitHub archive:
  `https://github.com/tetratelabs/wazero/archive/refs/tags/v1.9.0.tar.gz`, 4,122,274 bytes, sha256
  `b294ef32baf69cb7ef9be85ecdfa13b0e59a4bac2f1ad58ec21231e7e0d592e0`. Downloaded into an empty scratch directory,
  extracted only the two testdata directories, and `diff -r` against `~/go/pkg/mod/github.com/tetratelabs/wazero@v1.9.0/…`:
  identical, 3,103 files (v1) and 6,052 (v2). Option B (the WebAssembly/spec testsuite at pinned commits, converted
  with wabt) would have to reproduce wazero's Makefile (its spec commits, wabt flags and the perl rewrites of v1's
  .wast files) to keep the counts; Option A keeps them by construction.
- `apps/wasm/src/spec/data.ts` (new): `SPEC_DATA` (URL, archive name, sha256, the two member directories, the file
  counts), `specRoot()` (`$CTK_SPEC_DIR`, else `$CTK_THIRD_PARTY/wasm-spectest-wazero-1.9.0`, default
  `_third_party` beside the repository as realworld's), `specDir(suite)` (throws with the fetch command when missing)
  and `fetchSpecData()`: curl https-only into `$CTK_THIRD_PARTY/archives` (shared with realworld's fetch), sha256 (a
  wrong archive is deleted), `tar --no-same-owner --no-same-permissions --strip-components=6 MEMBER` into a new
  directory, anything not a regular file removed, file counts checked, renamed into place. `npm run spec:fetch`.
  `runner.ts` re-exports `specDir` from it and no longer imports `execFileSync`.
- `scripts/01-spec-data-vs-gomodcache.sh` records the comparison; run on the laptop:
  `v1: 3103 files, identical to …/v1/testdata`, `v2: 6052 files, identical to …/v2/testdata`.
- `npm run -s spec -- v1` on the laptop with the fetched data: `v1: 18830 passed, 0 failed, 430 skipped (text-format
  modules and unsupported values), 0 refused with another message`.
- apps/c: deleted `src/wazero.ts`, `test/wazero.test.ts`, `tools/wazero-run/` (Go), the `build:wazero` script; the
  wazero tests in `sjlj.test.ts` and `wasi-fs.test.ts`; README rows and paragraphs; comments in `fd.c`, `stdio.c`,
  `wasi-host.c`, `memdir.ts`. realworld: `ENGINES = ['interp', 'native', 'rv32emu']` (all are the default), run.ts's
  wazero branch, timeout and error pattern, zlib's roundtrip-full run on `native` only.
- apps/wasm/bench: deleted `wazero/` (Go); `build.ts` no longer builds `bench-wazero` and its `Tools`/`ToolVersions`
  lose `go` and `wazero`; `run.ts` keeps native, native-novec, `--extra` and `--simd` (now only the extras' SIMD
  objects); `test/bench-args.test.ts` (which tested `--simd` adding wazero) deleted. README rewritten without wazero,
  its baseline section replaced by a short "History" that points at the results files and CTK-006's reference.
- CI (`.github/workflows/test.yml`): `npm run spec:fetch -w apps/wasm` instead of `go mod download`.
- CTK-008's `11-corpus.ts`, `12-c-testsuite.ts`, `13-gcc-torture.ts` (still the gate's corpus runners, and imported by
  CTK-011's scripts 22, 23, 40): wazero engine gone; a `THIRD_PARTY` export (`$CTK_THIRD_PARTY`, else `_third_party`
  beside the repository) is the default `--dir` of 12 and 13 instead of the laptop's absolute path.
- Merged ctk-011/realworld again at the coordinator's note (1460c6d: origin/main, sqlite-lua, harness docs): 87aff11,
  no conflict.

### Why
The user ended the wazero comparison on 2026-12-06; the code to run it (a Go harness, a Go WASI runner, test
matrices) and the Go toolchain the spec suites needed were the cost left.

### What worked
`tsc -p apps/wasm`, `tsc -p apps/c` and `tsc -p apps/wasm/bench` are clean; `node --test test/wasi-fs.test.ts` in
apps/c: `pass 4, fail 0`.

### What didn't work
A `sed` to change the pgrep pattern in 11-corpus.ts did not match (backslash escaping); done with a short Python
replacement instead.

### What I learned
GitHub's tag archive holds the same testdata bytes as the Go module zip: the module zip is the repository at the tag,
and that directory has no nested `go.mod` that would drop it.

### What was tricky to build
N/A

### What warrants a second pair of eyes
- Whether a GitHub tag archive keeps its sha256: GitHub states that tag archives are stable; if one ever changes,
  `spec:fetch` deletes it and fails with both hashes, and the pin is updated after checking the files.
- `translate.ts` still says "blocks with parameters … as in Cranelift and wazero": a design lineage, not an engine,
  so it stays.

### What should be done in the future
N/A

### Code review instructions
Start with `apps/wasm/src/spec/data.ts`; then `git show 0634c7e --stat` and this step's bench commit.

### Technical details
Removed: `apps/c/src/wazero.ts` 36, `apps/c/test/wazero.test.ts` 37, `apps/c/tools/wazero-run/` 87,
`apps/wasm/bench/wazero/` 174 lines; plus the cases, branches and docs listed above.

## Step 3: tools/uu — the uu scripts as maintained tools

CTK-011's uu scripts (16 setup, 17 sync and run, 18 gates, 19 timed and its clock probe) and CTK-006's full-gate
wrapper 27 became `tools/uu/{setup,sync,gates,timed}.sh` with `calib.c`, `gates.expected` and a README of the
protocol. Every path is relative to the repository or a variable; the synced copy runs its own tools, so there is no
shared `~/ctk-uu/scripts/` to keep current (17's CANON trick is gone), and nothing new writes there.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Make the uu protocol first-class without disturbing the agents using uu right now
(a SQLite/Lua campaign, CTK-014's gap analysis, which time through `~/ctk-uu/scripts/19-uu-timed.sh`).
**Inferred user intent:** Infrastructure in the repository, reviewed and versioned, instead of in a ticket folder.
**Commit (code):** ef746c4 — "tools/uu: the uu protocol as maintained scripts (setup, sync, gates, timed) instead of
CTK-011's ticket scripts"

### What I did
- `setup.sh`: node v24.18.0 pinned by sha256 (16's pin), no Go; writes the env file without the `GOMODCACHE` line;
  `CTK_UU_ENV` writes it elsewhere; links are replaced only when their target changes (an `ln -sf` of an unchanged
  link would leave a moment without `node` for other agents' commands).
- `sync.sh NAME CMD…`: 17 without the canonical-scripts rsync; refuses names that would rsync `--delete` over shared
  state (`scripts`, `env`, `_third_party`, `results`, `gates`, `tools`, …); excludes `tools/bench/out`.
- `timed.sh`: 19 with the same lock file `~/ctk-uu/.timing.lock` (so a timed run of either never overlaps the other),
  calib built into `~/ctk-uu/tools/calib`, and `CTK_UU_CPU`, `CTK_UU_RESERVED`, `CTK_UU_CALIB` exported to the command.
- `gates.sh [STAGE…]`: ci (npm ci, `spec:fetch`), test, spec (5 engines at once), corpora (c-testsuite and torture on
  interp, native, rv32emu, 4 jobs each, at once: what 27 added), bench (`tools/bench/bench.ts check`), realworld
  (opt-in). Each stage appends `KEY PASSED FAILED` to `~/ctk-uu/gates/NAME/results.txt`; `gates.expected` holds the
  minimum counts; 27's `sed` patch of 11-corpus.ts on uu is gone (the trunk's 11-corpus.ts honours
  `CTK_NO_TIMING_WAIT`).
- Tested `CTK_UU_ENV=ctk-uu/tools/env.test tools/uu/setup.sh`: `env: /home/manuel/ctk-uu/tools/env.test; node v24.18.0;
  npm 11.16.0; gcc 11`, clang-18, gcc, cmake, csmith, cvise present; `diff ~/ctk-uu/env ~/ctk-uu/tools/env.test` shows
  only the `GOMODCACHE` line and comments. The real `~/ctk-uu/env` was left as it is (other agents' branches still
  run `go mod download` through 18).
- First gates run, `tools/uu/sync.sh cleanup bash tools/uu/gates.sh ci test spec corpora` (the bench stage needed
  tools/bench, Step 4): `npm test: exit 0, 1237 passed, 0 failed`; spec on all five engines `v1: 18830 passed, 0
  failed; v2: 52811 passed, 0 failed`; c-testsuite `interp: 216 pass`, `native: 217 pass`, `rv32emu: 217 pass`.

### Why
The scripts were infrastructure every agent used, living in one ticket of one branch, with absolute laptop paths and
a Go step.

### What worked
The spec stage takes 36 s on uu for all five engines at once (17:34:13 to 17:34:49).

### What didn't work
N/A

### What I learned
`nproc` inside a shell that sourced the env file says 24: the pinning applies; setup.sh now prints both
(`cpus 32, 24 for throughput work`).

### What was tricky to build
Not disturbing the running agents: the lock had to stay the same file, the env file could not be rewritten yet, and
`sync.sh` had to be unable to `--delete` over `~/ctk-uu/scripts`.

### What warrants a second pair of eyes
When to run `tools/uu/setup.sh` for real: after the branches that still run 18 (Go) have merged main.

### What should be done in the future
Run `tools/uu/setup.sh` once the other branches no longer need Go on uu.

### Code review instructions
`tools/uu/README.md`, then `gates.sh`.

### Technical details
`gates.expected`: `spec/<engine>/v1 18830`, `spec/<engine>/v2 52811` for interp, native, native-checked, rv32,
rv32-emu; `c-testsuite/interp 216`, `/native 217`, `/rv32emu 217`; `torture/<engine> 1455` for the three.

## Step 4: tools/bench — one benchmark runner

I read the five runners (apps/wasm/bench/run.ts with `npm run bench:build`; CTK-008's 03, 05, 06, 20, 22; CTK-011's
30, 31, 55, 61-63 and 02 with apps/c/realworld/time.ts; CTK-013's 08-14) and wrote one tool,
`tools/bench` (an npm workspace, `@go-go-golems/ctk-bench`, private): workloads × builds × engines, in interleaved
rounds, into one JSON format with Markdown and CSV. The in-repo runners it replaces are gone; the ticket scripts stay.

### Prompt Context
**User prompt (verbatim):** see Step 1; and the coordinator's relay of Step 2 ("the old runners can go once the new
bench tool reproduces their output; there's no need to support both").
**Assistant interpretation:** One runner for the kernels, ctk-c's builds of them and the real-world workloads, on
this machine and the P4 model, with medians over rounds and a spread flag, that runs on uu through tools/uu.
**Inferred user intent:** One place every number comes from, in one format the dashboard can read.
**Commit (code):** 7659f03 — "tools/bench: one benchmark runner (workloads x builds x engines, in rounds, one results
format); the old runners go"

### What I did
- `kernels.ts`: the 13 kernels; builds `clang`, `clang-novec` (apps/wasm/bench/build.ts's objects, which now takes an
  output directory), `gcc` (same flags; all 13 build with gcc 13 and `-Werror`), `ours`, `ours-checked`,
  `ours-novec`, `ours+simd`, `ours-checked+simd`, `ctkc`, `ctkc-checked` (modules through `compileToSo`), and
  `--extra NAME=DIR`; engine `host` (the driver: W untimed, C timed calls, the median is the round's sample) and
  `p4model` (compileRv32Image of the P4-sized module, EmuRuntime with CycleModel(P4_V1) and the board's layout, as
  CTK-007's 81; reference checksum: clang -O2 natively at the same size and n).
- `programs.ts`: time.ts's builds (gcc, clang, `ours` = clang wasm32 with ctk-c's libc, `ctkc`) and one run per round.
- `results.ts`: schema `ctk-bench/1` (cells with samples, median, min, max, spread, noisy, checksum, expected, ok;
  rounds with clock and interference), `combine`, Markdown, CSV. `stats.ts`.
- `bench.ts`: `build`, `run`, `check`, `report`, `list`; `uu.sh NAME LABEL …` syncs, builds on the throughput CPUs,
  runs under `tools/uu/timed.sh`, copies the results back.
- Retired: apps/wasm/bench/run.ts, src/native/bench.ts and `bench:build`; apps/c/realworld/time.ts, the `time`
  command and `timingReport`; realworld's `waitForQuietMachine` (timing happens only on uu's reserved CPUs, where
  the env file switched it off anyway). READMEs point at tools/bench; the four tickets' READMEs list which ticket
  scripts it supersedes.
- Laptop smoke tests (functional, not timing): `bench.ts check --workloads fib,crc32`: `check: 20 of 20 cells equal
  clang's results (2 workloads × 10 builds)`; `run --workloads fib,crc32 --builds ours,ctkc,ours+simd --engines
  p4model --div 64 --jobs 2`: fib 4.45/4.95/4.45 Mcycles, crc32 4.85/5.20/4.86, checks equal; `check --workloads
  programs --offline`: `check: 82 of 84 cells equal clang's results (21 workloads × 4 builds)` (below).
- `npm test` in tools/bench: `pass 4, fail 0` (statistics, options, results and renderings, a fib check end to end).

### Why
Five runners wrote four formats; the comparisons were ticket scripts reading each other's JSON.

### What worked
The p4model checksums equal clang's native ones at the P4 sizes on the first run.

### What didn't work
- The programs check: `WRONG: embench/aha-mont64 ours host: build: rust-lld: error: …/0-mont64.o: undefined symbol:
  __multi3` and `WRONG: embench/cubic ours host: build: rust-lld: error: …/1-libcubic.o: undefined symbol:
  __extenddftf2`: clang's wasm32 reference build needs compiler-rt builtins the harness does not link (the same two
  failed in time.ts's `time` step). Not a regression of this change; they show as failed cells.
- First test run: `kernelBuilds` dropped an `--extra` that `--builds` did not name; extras are now always timed.

### What I learned
GitHub's runners have rustup's stable toolchain, so the end-to-end test also runs in CI (findRustLld finds it).

### What was tricky to build
Keeping programs' builds in the run's process: their run commands are closures over the build, so `--no-build`
applies to kernels only (documented).

### What warrants a second pair of eyes
- The round order (workload, then build) makes drift hit every build of a workload alike, but a slow phase of the
  machine can still hit one workload's builds; the spread flag shows it.
- `ours` means clang's module through our backend in both families; for programs that module links ctk-c's libc.

### What should be done in the future
- QuickJS, SQLite and Lua workloads in their manifests, so tools/bench times them (CTK-011's 55, 61-63).
- compiler-rt builtins for the clang wasm32 reference build (aha-mont64, cubic).

### Code review instructions
`tools/bench/README.md`, `bench.ts` (`runAll`), `kernels.ts`, `results.ts`.

### Technical details
Work directory: `base/` (build.ts), `ctkc/`, `<build>/`, `runtime/`, `p4/`, `programs/`, `results/`.

## Step 5: Housekeeping, AArch64 on bling, and GCC's self-calling memset

Closed the finished tickets, pointed the tickets' READMEs and the repository's at the new tools, ran the runner's
check on AArch64, and fixed what that check found in the new gcc build.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Close CTK-006, 007, 008, 009 and 013, and CTK-012 now that arm64 is merged here; leave
CTK-010 (not merged), 011, 014, 015, 016 open; fix stale counts against the gates; arm64 on bling only in
`~/ctk-arm64/`, if cheap.
**Inferred user intent:** A repository whose status pages and READMEs say what is true.
**Commit (code):** 4410460 — "apps/wasm/bench: with GCC, memcpy, memmove and memset are compiled without loop
distribution"; 4312baf — "Housekeeping: close the finished tickets, …"; 383a698 — "CTK-016: tasks and overview";
d0805df — merge of ctk-011/realworld (60db6f6: a diary step of sqlite-lua).

### What I did
- `docmgr ticket close --ticket CTK-0NN --changelog-entry "Closed by CTK-016 …"` for 006, 007, 008, 009, 012, 013:
  `Ticket status: complete` each, with docmgr's warnings for open tasks (`Not all tasks are done (7 open, 19 done).
  Closing anyway.` for CTK-006, and so on). The open items stay listed as ideas. docmgr writes operation journals
  (`.docmgr-operations/`), now ignored by git: nothing like them was committed before.
- CTK-008 tasks 58-59 (the RV32 backend's torture failures 20021120-1 and pr55875) ticked: rv32emu passes 1455.
- Ticket READMEs of CTK-006, 008, 011, 013: a "Superseded scripts (CTK-016)" section naming the replacement of each.
- Root README (tools/bench, tools/uu, `spec:fetch`, where gates and timing run) and AGENTS.md (gates through
  tools/uu, timing through tools/bench on uu).
- bling (`~/ctk-arm64/cleanup`, an rsync of this worktree, node v26.8.1, clang 18, rustup's aarch64 rust-lld):
  `bench.ts check` gave `check: 128 of 130 cells equal clang's results (13 workloads × 10 builds)`: every build of
  ours (AArch64 backend, NEON for `+simd`) and ctk-c equal clang's; the two failures were `gcc` sieve and matmul:
  `Segmentation fault (core dumped) ./base/bench-native gcc/sieve.so 32 …`.
- The cause: bench.h's own `memset`, `memcpy`, `memmove` are byte loops, and GCC -O2's loop distribution turns such a
  loop into a call of memset, so memset called itself until the stack ran out (bench.h says LLVM does not do that in
  a function of that name; GCC does). bench.h now gives the three GCC's
  `optimize("no-tree-loop-distribute-patterns")` under `#if defined(__GNUC__) && !defined(__clang__)` (ctk-c defines
  neither). Laptop: `check --workloads sieve,matmul,quicksort,binary_trees --builds gcc,ours,ctkc`:
  `check: 16 of 16 cells equal clang's results`.

### Why
The tickets were done; the gcc build is new in this ticket, so its failure was this ticket's to fix.

### What worked
AArch64 needed nothing from the runner: the host engine measures the host target.

### What didn't work
The gcc build of sieve and matmul (above) before the fix; the uu proof run (Step 6) was already building when I
found it, so its gcc column has those two cells failed.

### What I learned
GCC's `-ftree-loop-distribute-patterns` is on at -O2 (GCC 10 and later) and applies inside memset itself.

### What was tricky to build
N/A

### What warrants a second pair of eyes
Closing CTK-012 and CTK-013 here: their PRs are not in main yet; this PR opens only after they land.

### What should be done in the future
N/A

### Code review instructions
`git show 4410460`; the ticket changelogs.

### Technical details
N/A

## Step 6: The gates on uu, through tools/uu/gates.sh

The gates of the whole branch ran on uu through the new script, which is also its test: every stage at the counts
the brief names, and the benchmark checksums of all ten kernel builds equal to clang's.

### Evidence and commits
- Run 1 (stages ci, test, spec, corpora; commit 7659f03's tree, before tools/bench was in the gates):
  `tools/uu/sync.sh cleanup bash tools/uu/gates.sh ci test spec corpora`: `npm test: exit 0, 1237 passed, 0 failed`;
  spec `v1: 18830 passed, 0 failed; v2: 52811 passed, 0 failed` on interp, native, native-checked, rv32 and rv32-emu;
  c-testsuite `interp: 216 pass; native: 217 pass; rv32emu: 217 pass`; torture `interp: 1455 pass; native: 1455 pass;
  rv32emu: 1455 pass`; `all gates passed`.
- Run 2, the full gates (all default stages) at 367b18d (the diary of Step 5 uncommitted in the copy):
  `tools/uu/sync.sh cleanup bash tools/uu/gates.sh`: `npm test: exit 0, 1241 passed, 0 failed` (tools/bench's four
  tests added); the same spec, c-testsuite and torture counts; `check: 130 of 130 cells equal clang's results (13
  workloads × 10 builds)`; `== done 17:58:02`; `all gates passed`; exit 0. From the first stage to the last: 14 minutes.
- `results.txt` of run 2 has one line per key, each at its `gates.expected` count with 0 failed.
- The realworld harness's test is `apps/c/test/realworld.test.ts`, part of npm test (it passed); the opt-in
  `gates.sh realworld` (the whole campaign) was not run.

### Noteworthy decisions or failures
- Run 1 ended with `tools/uu/sync.sh: line 28: syntax error near unexpected token '&&'` and exit 2 after `all gates
  passed`: I had edited sync.sh on the laptop (the `tools/bench/out` exclude) while that run's bash was still reading
  it. Not a defect of the script; run 2, with the file unchanged, exited 0. Do not edit a running shell script.
- The torture breakdown changed since the README was written: 20101011-1 now compiles (signal.h, CTK-011) and traps
  on its division by zero (the test expects SIGFPE); "other compile errors" 11 → 10, failures 5 → 6 (367b18d).

### Remaining requirements and next action
The reproduction of an existing table (Step 7).

## Step 7: tools/bench reproduces CTK-013's uu-median table

The proof that the new runner measures what the old ones did: CTK-013's "Time relative to native clang -O2" table on
uu (three run.ts runs of 2026-12-06, the smallest median per cell) against one tools/bench run of the same builds on
uu, three rounds of nine timed calls. The geometric means agree within 0.6 %, per benchmark the median difference is
0.1-0.4 %, and the largest differences (up to 7.4 %) are sieve and binary_trees, whose cells the run flags noisy.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Reproduce one existing table within noise, then retire the ad-hoc runners.
**Inferred user intent:** Trust the new numbers before the old tools go.
**Commit (code):** the commit of this step (results in `various/timing/`, scripts/02, two fixes below).

### What I did
- `OUT=… tools/bench/uu.sh cleanup-bench ctk016-kernels-1 --builds
  clang,clang-novec,gcc,ours,ours-checked,ours+simd,ours-checked+simd,ctkc --rounds 3 --calls 9 --warmup 1` (tree of
  3426051 plus the uncommitted tools: commit `3426051+`). Built on the throughput CPUs, then waited for the timing
  lock (CTK-014's `ctk014-kernels-3` held it), ran 17:38:34-18:11:01 (1947 s) on CPU 15: clock 3789-3792 MHz over the
  rounds, the other reserved CPUs at most 1.3 % busy; `cpu 15 clock: 3794 MHz before, 3793 MHz after`.
- `scripts/02-compare-ctk013.ts` maps CTK-013's engines (native, native-novec, v2, v2-checked, v2-simd,
  v2-checked-simd, ctkc-v2) to the builds and prints both ratios; output in `various/timing/ctk013-table-reproduced.md`:

| build | geomean CTK-013 | geomean now | now / CTK-013 | median per-benchmark difference | largest |
|---|---:|---:|---:|---:|---:|
| clang-novec | 1.153 | 1.151 | 0.998 | 0.3 % | 3.7 % |
| ours | 1.134 | 1.134 | 1.000 | 0.4 % | 5.8 % |
| ours-checked | 1.156 | 1.149 | 0.994 | 0.1 % | 7.4 % |
| ours+simd | 1.146 | 1.141 | 0.996 | 0.1 % | 7.4 % |
| ours-checked+simd | 1.154 | 1.156 | 1.002 | 0.1 % | 6.6 % |
| ctkc | 1.182 | 1.179 | 0.998 | 0.2 % | 6.3 % |

- The run's own tables: `various/timing/ctk016-kernels-1.{json,md,csv,state.txt}`. gcc (new): geometric mean 1.046×
  clang; binary_trees 0.35× (gcc's code for its pointer chasing), fib 0.74×, matmul and jacobi2d about 1.9× (gcc 11
  does not vectorize at -O2).

### What worked
The interleaved rounds hold: ten of thirteen benchmarks reproduce to the hundredth in every build.

### What didn't work
- The run exited 1: `kernel/sieve gcc host (Command failed: …/gcc/sieve.so 32 …)`, the self-calling memset of Step 5
  (the run had been built before that fix). Because of the exit code, uu.sh's `set -e` skipped copying the results
  back; I copied them with rsync by hand. uu.sh now copies them back whatever the run's exit code and exits with it.
- The Markdown said `load 1.11 2.45 6.66 → 1.11 2.45 6.66`: `machineInfo()` was taken after the rounds, so its
  "start" was the end. It is taken before the rounds now.

### What I learned
CTK-013's cells were the smallest median of three runs, these the median of three rounds; on a quiet reserved core
the two statistics differ by less than the noise.

### What was tricky to build
N/A

### What warrants a second pair of eyes
sieve's clang cell is noisy in this run (274 ms, `~`), which moves every sieve ratio by several percent.

### What should be done in the future
The dashboard (artifact 17c01e0e…) can read the CSV of a run as it is.

### Code review instructions
`various/timing/ctk013-table-reproduced.md`, then `scripts/02-compare-ctk013.ts`.

### Technical details
CTK-013's files: `apps/wasm/bench/results/2026-12-06-ctk013-uu-{1,2,3}.json`.

## Step 8: main with #10 and #11, arm64 again, and the final gates

The coordinator merged PR #10 (ctk-013/vec) and PR #11 (ctk-011/realworld) into main and moved ctk-012/arm64 twice;
this step merged all of them and ran the full gates on the result. They passed on uu and the AArch64 check on bling
passes all 130 cells now.

### Prompt Context
**User prompt (verbatim):** see Step 1. Coordinator: "When convenient, merge origin/main and ctk-011/realworld again.
If you have no other use for ctk-013/vec, you can drop it as a separate input." and later "PR #11 (ctk-011/realworld)
is merged. origin/main is 5a721c7 … merge origin/main. … In your report, include the state of your own gates."
**Assistant interpretation:** Keep the branch current with its inputs; finish on a gated tree.
**Inferred user intent:** A PR that merges cleanly onto main once arm64 lands.
**Commit (code):** f5e7cdd (realworld fef66eb), 05aa932, 9a14e72 (arm64 66d36a3), 8c18366 (main 5a721c7), f5027a9
(arm64 27c1701).

### What I did
- `git merge origin/main` (5e861f4, with #10's a46bb6e): no conflict. `git merge ctk-011/realworld` (fef66eb):
  conflicts in `apps/c/src/memdir.ts` (header comment) and `apps/c/test/wasi-fs.test.ts` (the new PR #11 review test
  beside the sandbox helper's comment); took realworld's text without "wazero". `wasi-fs.test.ts`: `pass 5, fail 0`.
- `tools/bench/test/bench.test.ts`: the unknown-build test used the name `wazero`; now `nonesuch` (05aa932). Outside
  ttmp, `git grep -il wazero` leaves only the READMEs' history notes, data.ts (the download is wazero's repository)
  and a comment in translate.ts about the spec tests' origin.
- ctk-012/arm64 at 66d36a3 (a merge of main): modify/delete conflict on `apps/wasm/src/native/bench.ts` (main's
  `--no-vectorize` option, which tools/bench has as the `ours-novec` build); kept it deleted. Then origin/main
  5a721c7 and arm64 27c1701: no conflicts. Every merge after 05aa932 leaves the tree unchanged (`git diff --stat
  9a14e72 HEAD` empty), so the gates below are of the final tree.
- Gates: `tools/uu/sync.sh cleanup bash tools/uu/gates.sh` at 05aa932, 18:12:14-18:34:28:
  `npm test: exit 0, 1243 passed, 0 failed`; spec `v1: 18830 passed, 0 failed;v2: 52811 passed, 0 failed` on interp,
  native, native-checked, rv32, rv32-emu; `c-testsuite: interp: 216 pass;native: 217 pass;rv32emu: 217 pass`;
  `torture: interp: 1455 pass;native: 1455 pass;rv32emu: 1455 pass`; `check: 130 of 130 cells equal clang's results
  (13 workloads × 10 builds)`; `all gates passed`, exit 0. npm test includes apps/c's realworld harness test.
- bling (`~/ctk-arm64/cleanup`, rsync of 9a14e72's tree): `node --conditions=ctk-source tools/bench/bench.ts check
  --jobs 4`: `check: 130 of 130 cells equal clang's results (13 workloads × 10 builds)` (the gcc fix of Step 5).

### What worked
The merges were quiet; the gates match gates.expected in every line.

### What didn't work
- The first bling run left out `--conditions=ctk-source`: node resolved `@go-go-golems/rv32` to its unbuilt
  `dist/index.js` and stopped (`url: 'file:///home/manuel/ctk-arm64/cleanup/node_modules/@go-go-golems/rv32/dist/index.js'`).
- Correction to Step 5 (cleanup agent): the uu proof run of Step 7 had one failed gcc cell (sieve), not two; gcc's
  matmul passed there (931 ms).

### What I learned
N/A

### What was tricky to build
N/A

### What warrants a second pair of eyes
N/A

### What should be done in the future
Once arm64 is on main, the branch needs only origin/main.

### Code review instructions
`git diff origin/main...HEAD` once arm64 is merged; until then the diff against main includes arm64's commits.

### Technical details
Gate logs on uu: `~/ctk-uu/gates/cleanup/`.
