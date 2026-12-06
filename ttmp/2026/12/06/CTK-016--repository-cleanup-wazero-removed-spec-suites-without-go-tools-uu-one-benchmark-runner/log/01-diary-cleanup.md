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
