---
Title: 'Diary: ctk-c tidy'
Ticket: CTK-025
Status: active
Topics:
    - compilers
    - architecture
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-07T10:43:01.640477137-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: ctk-c tidy

## Step 1: The brief, the current state, and what the other agents are editing

CTK-025 tidies ctk-c (`apps/c`): a short README that introduces the compiler, with the long reference material moved
into `apps/c/docs/`, and `apps/c/src` (21 flat files) organized by the pipeline. The worktree is
`compiler-toolkit-wt/c-tidy`, branch `ctk-025/c-readme-layout` from `ctk-022/gb-app` at b016d0e (PR #19's head). I read
AGENTS.md (Gates, How much to run, Refactors), the 752-line README, every file header in `src/`, the import graph of
`src/`, and every importer of `apps/c/src` in the repository, then created the ticket, this diary and the design doc.

Before choosing what to split out of `sema.ts` and `lower.ts`, I looked at what the two ladder branches change in
`apps/c/src`, since content moved into new files conflicts with their edits where rename detection cannot help.

### Prompt Context
**User prompt (verbatim):** "Clean up the README for the C compiler, it's quite a mess now, it should be a clean simple
elegant introduction and overview to the program and its implementation.

Also, go over apps/c/src and see if we can maybe organize things a bit more cleanly / elegantly as well. it's a bit
confusing." (relayed by the coordinating agent, quoted verbatim in its brief)
**Assistant interpretation:** Rewrite `apps/c/README.md` as a textbook-style introduction (what ctk-c is, use it, the
pipeline in one diagram, the source tree as a map, where next), move the long reference material into `apps/c/docs/*.md`
without losing information, and reorganize `apps/c/src` into directories that follow the pipeline with `git mv`,
updating every importer, no shims. Split `sema.ts`/`lower.ts` only where a part is self-contained and not under edit by
the ladder agents (CTK-023, CTK-024); write the full split plan for later. Generated code must be identical before and
after. Gates: apps/c tests in both modes and a type-check, `npm run gate -- affected --base b016d0e`, one
`npm run gate -- full`. Commit in steps; no push, no PR.
**Inferred user intent:** A compiler whose front page a newcomer can read in a few minutes and whose source tree
explains itself, without disturbing the ladder work that is going on in the same files.

### What I did
- Mapped `src/`'s imports (`grep '^import' src/*.ts`) and the importers of `apps/c/src` across the repo (`git grep`):
  apps/c's `test/`, `corpus/`, `realworld/` (build, run, realworld, doom/build, doom/p4, doom/web/serve.ts, which
  reads `src/wasi-host.ts` by path), `libc/` (build, library, members, pack, test), `bin/ctk-c.mjs` (path to
  `src/cli.ts`), `package.json` (`ctk-c` script), and `tools/bench/{kernels,programs}.ts`. Nothing in tools/gate imports
  `apps/c/src`.
- Found the modules that locate files relative to themselves: `src/native.ts` and `src/resolve.ts`
  (`join(dirname(fileURLToPath(import.meta.url)), '..')`, the app directory) and `src/cli.ts` (prints its own header
  comment as `--help`). These need one more `..` when they move down a directory.
- Diffed the ladder branches against their merge base with b016d0e (8bd378d) in `apps/c/src`:
  - `ctk-023/ladder-chibicc-zstd-xz`: `pp.ts` +5 lines;
  - `ctk-024/ladder-micropython`: `lower.ts` (+29 −9), all in the setjmp code (`FuncLower.sjSplit`, `findSetjmp`, a new
    `sjCommas` field, the `comma` cases of `gen` and `genVoid`); its worktree also has uncommitted edits to `cli.ts`
    and `index.ts`.
- `npm ci` in the worktree (it had no node_modules): "added 16 packages, and audited 29 packages in 2s".
- `docmgr ticket create --ticket CTK-025 …`, `docmgr doc add` for this diary and the design doc.

### Why
- The setjmp lowering was the brief's first example of a part to split out, but CTK-024 is editing exactly that code,
  so it stays in `lower.ts` in this branch.

### What worked
- The dependency graph inside `src/` is close to a pipeline already; the exceptions are small: `archive.ts` imports
  `walk` (a typed-tree walker) from `lower.ts`, and `lower.ts` imports `constValue`/`ConstVal` from `sema.ts`.

### What didn't work
- N/A so far.

### What I learned
- `sema.ts` is one class `Sema` (lines 112–2159) plus free functions; its constant evaluation (`ConstVal`, `wrapInt`,
  `constValue`, `addrConst`, `constBinary`, `truth`, `bigToF32`) is free functions with no reference to `Sema`.
- `lower.ts` is two classes: `ProgramLower` (the module: reachability, unwind analysis, types, data) and `FuncLower`
  (one function's code, about 1,850 lines).

### What was tricky to build
- N/A (survey).

### What warrants a second pair of eyes
- N/A yet.

### What should be done in the future
- See the design doc's follow-up split plan.

### Code review instructions
- N/A (no code yet).

### Technical details
- Baseline commit: b016d0e. Ladder merge base: 8bd378d.

## Step 2: The moves, and an identity check that first said "different"

I moved the 21 files of `src/` into `front/`, `sema/`, `link/`, `lower/` and `run/` with `git mv`, renaming
`wasi.ts` to `run/interp.ts` and `host.ts` to `run/test-host.ts`, and rewrote every importer with a small script that
resolves each relative specifier against the importer's old location and maps moved targets
(`/tmp/ctk025/tools/fix-imports.py`, 44 files). `interp.ts` no longer re-exports `wasi-host.ts`; its importers take
the host's names from `wasi-host.ts`. Type-check clean, the CLI runs on interp and native. Committed as 4001000.

The identity check compiles 705 programs with the tree before and after and compares sha256s of mid at -O0, mid after
the optimizer, and the Wasm binary. Its first run reported 639 programs different. The Wasm was identical in every
case; only mid's text of hosted programs differed, and the cause was the state of the C library's index cache, not
the moves.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Do the directory moves with git mv, update every importer, prove the output unchanged.
**Inferred user intent:** A source tree that follows the pipeline, with no behaviour change.
**Commit (code):** 4001000 — "ctk-c: apps/c/src organized by the pipeline (front, sema, link, lower, run); every importer updated (CTK-025)"

### What I did
- `git mv` into the five directories; `python3 /tmp/ctk025/tools/fix-imports.py .` (rewrote 44 files' specifiers).
- Fixed the modules that find files relative to themselves: `run/native.ts` and `front/resolve.ts` (`APP` is now
  `join(dirname(…), '..', '..')`), `realworld/doom/web/serve.ts` (serves `src/run/wasi-host.ts`).
- Updated comments naming old paths (corpus, libc/library.ts, libc/overlay/src/setjmp.c, native/wasi-host.c,
  realworld/run.ts, tests, tools/bench/kernels.ts).
- `npx tsc -p tsconfig.json`: no output (clean). `./bin/ctk-c.mjs /tmp/ctk025/hi.c --run` printed `hi 42`, exit 3;
  the same with `--engine native`.
- Wrote `scripts/01-output-snapshot.ts`. Exported b016d0e to `/tmp/ctk025-base` (`git archive | tar -x`, node_modules
  symlinked) and ran the snapshot there and on the moved tree, 4 shards each (1 min 47 s for 705 programs).

### Why
- A script for the import rewrite, because 44 files with paths relative to both the importer and the target are
  error-prone by hand; resolving against the old location makes it exact.

### What worked
- After both trees had their libc index on disk, the two lists were identical except one line, an error message that
  contains the index's directory name:
  `torture/user-printf.c mid-O0=error: …/_third_party/ctk-c-libc-15da9641bba89ba0464a/include/stdio.h:152:7: error: undefined reference to 'tmpnam'`
  (base) against `…/ctk-c-libc-2dae39b32cb9b6708196/…` (moved). The script now writes that directory as
  `ctk-c-libc-KEY`.

### What didn't work
- First comparison: `diff before.txt moves.txt` → 639 programs differ (219 c-testsuite, 17 libc, 11 sjlj, 392
  torture), all in `mid-O0=` and `mid=`, none in `wasm=`. A single program compiled in a fresh process with each tree
  (c-testsuite 00001.c, `-O0`) gave identical mid and Wasm, which pointed at per-process state.
- Cause: the libc index's key hashes ctk-c's sources (`libc/library.ts`, `filesUnder(join(APP, 'src'))`), so every
  edit of `src/` makes a new index directory, and the first process to use it builds it. Building analyzes every
  member in index order; loading analyzes members on demand. Sema numbers symbols with a process-global counter
  (`symIds`), and mid's text shows those numbers, so the two orders print different (equivalent) programs. Rerunning
  the moved tree with its index on disk changed nothing (`diff moves.txt moves2.txt` empty) because the first
  base run had been the one that built its index; rerunning the base with its index on disk (`before2.txt`) matched.

### What I learned
- The gcd example in the README was stale: `ctk-c gcd.c -nostdlib --mid` (with or without `-O0`) has no `cont2` block
  and no `jump cont2()` any more.
- Any comparison of ctk-c's mid text across processes must hold the index state fixed.

### What was tricky to build
- See "What didn't work": the difference looked like a refactor bug until the Wasm hashes and a single-program run
  showed it was numbering.

### What warrants a second pair of eyes
- `realworld/doom/web/serve.ts` reads `src/run/wasi-host.ts` by path; nothing type-checks that path. Checked by reading.

### What should be done in the future
- N/A.

### Code review instructions
- `git show -M --stat 4001000`; every `R` line is a rename. `grep -rn "src/run\|src/front\|src/sema\|src/link\|src/lower" apps/c tools/bench`.

### Technical details
- Snapshot files: `/tmp/ctk025/before2.txt` (base, index on disk), `/tmp/ctk025/moves2.txt` (moved).

## Step 3: The split of what nobody else is editing, and the index's node import

Out of `sema.ts` I moved constant evaluation into `sema/const.ts`; out of `lower.ts` I moved the typed-tree walker
(`walk`, with its key filter `SKIP`) into `sema/tast.ts`. Both were free functions with no reference to the classes,
neither is touched by CTK-023 or CTK-024, and both removed an import that ran against the pipeline (`lower` from
`sema`, `link/archive` from `lower`). Then `index.ts` stopped re-exporting `run/midfile.ts`, which loads `node:fs`
into what is meant to be the node-free API. The full output-identity check passed: 705 programs, three outputs each,
identical to b016d0e.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Split the big files only where self-contained and not under edit; plan the rest.
**Inferred user intent:** Smaller modules without merge pain for the ladder agents.
**Commit (code):** d43c934 — "ctk-c: constant evaluation into sema/const.ts, the typed-tree walker into sema/tast.ts (CTK-025)";
fa5f779 — "ctk-c: index.ts no longer re-exports run/midfile.ts; the CLI's help names today's modules (CTK-025)"

### What I did
- `sema/const.ts` (250 lines): `ConstVal`, `wrapInt`, `bigToF32` (now exported: sema uses it), `truth`,
  `constValue`, `addrConst`, `constBinary`, moved by a script that cut the exact text; `sema.ts` imports
  `bigToF32, constValue, wrapInt`; `lower.ts` imports `constValue`/`ConstVal` from `../sema/const.ts`.
- `walk` and `SKIP` appended to `sema/tast.ts` (SKIP exported: `vlaScopes` in lower.ts filters with it).
- `index.ts`: dropped `export { readProgram, writeProgram } from './run/midfile.ts'`; `realworld/build.ts` and
  `test/realworld.test.ts` import `writeProgram` from `run/midfile.ts` (an import-path change only in realworld/).
- `cli.ts`'s help (printed by `--help` from its header) said "rv32emu (apps/wasm's RV32 backend" and "mid (lower.ts)":
  now ctk-backend's and `lower/lower.ts`. These lines are 5+ lines away from CTK-024's insertion in the same header.
- apps/c tests on the laptop, `--test-concurrency=4`, after the split: checks off `tests 200 … pass 200 … fail 0`
  (91.6 s); checks on `tests 200 … pass 200 … fail 0` (182.1 s). `npx tsc -p tsconfig.json` clean in apps/c and
  tools/bench (after the index change).
- Identity: one hosted compile first (`ctk-c hi.c --run` → `hi 42`) so the new index was on disk, then the snapshot,
  4 shards: `diff before2n.txt after.txt` → `IDENTICAL` (705 lines; 36 programs refused with the same first error
  line in both). Saved as `various/01-snapshot-b016d0e.txt` and `various/01-snapshot-after.txt`.

### Why
- The brief's example (setjmp lowering) is CTK-024's work area: kept whole. Builtins and initializers are methods of
  the classes; splitting them means moving method bodies, which ladder fixes are likely to touch.

### What worked
- Everything above; no failures in this step.

### What didn't work
- N/A.

### What I learned
- CTK-024's committed work also edits `index.ts`'s import block (adds `keepGcRoots`) and options; the moves rewrote
  that block's paths, so the merge will have a small, obvious conflict there.

### What was tricky to build
- N/A.

### What warrants a second pair of eyes
- `SKIP` is now exported from `tast.ts` for `vlaScopes`; the name is short for an export. Left as is to keep
  `vlaScopes` unchanged until the lowering's split.

### What should be done in the future
- The class splits in the design doc, after CTK-023/CTK-024 merge.

### Code review instructions
- `git show d43c934 -- apps/c/src/sema/const.ts` against `git show b016d0e:apps/c/src/sema.ts` lines 31–42 and
  2184–2412: the bodies are the same text.

### Technical details
- Snapshot command: `node --conditions=ctk-source --stack-size=4000 scripts/01-output-snapshot.ts TREE --shard i/4`.

## Step 4: The README and apps/c/docs

The README is now 164 lines: what ctk-c is, "Use it", the pipeline (one diagram and the gcd example), the source tree
with a line per part, and "Where to go next". The rest went to five pages in `apps/c/docs/` (969 lines with the
README), rewritten in shorter sentences, with the historical CTK-008 tables kept but labelled as history at the end of
`testing.md`. Every command the README shows was run.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** A textbook-style introduction; long reference material in docs, nothing lost, numbers
from records.
**Inferred user intent:** A front page a newcomer can read, with the detail one click away.
**Commit (code):** 9dffe63 — "ctk-c: a short README that introduces the compiler; the reference material in apps/c/docs (CTK-025)"

### What I did
- `docs/language.md`, `docs/internals.md`, `docs/libc.md`, `docs/testing.md`, `docs/gaps.md`; mapping in the design doc.
- Numbers: carried over from the old README (which cites CTK-008/011/015/018 scripts and `various/` records), or from
  `tools/gate/suites.ts` (the real-world table, the test count 199, the corpus counts). The one number of my own is
  "200 passed on the laptop in CTK-025" (Step 3's run).
- Corrections of stale statements (each checked):
  - gcd example: `ctk-c gcd.c -nostdlib --mid` and `--trace` today have no `cont2` block or `jump cont2()`; the README
    shows the current output (diffed against the CLI: identical but for the CLI's trailing blank line).
  - "-O0, -O1, -O2: accepted, ignored": `cli.ts`'s help says `-O0` is no optimization and the others run mid's optimizer.
  - "static data is laid out smallest first (`codegen.ts`)": it is `lower.ts`'s `items.sort((x, y) => x.size - y.size)`.
  - Known gaps: "inline assembly (69)" → 21 and "three torture tests" for wide bit-fields → four, per CTK-018's torture
    table and its list of seven failures (bitfld-3, bitfld-5, pr32244-1, pr34971).
- Links checked with a small script (every relative link exists, every `#anchor` matches a heading).
- README commands run: `npm run libc:fetch` ("extracted already: …" ×3), `./bin/ctk-c.mjs hello.c -o hello.wasm`
  (19,755 bytes), `--run` (`hi 42`, exit 3), `--run --engine native` and `--engine rv32emu` (same), `gcd.c -nostdlib
  --mid` / `--trace` (match), `--help`, `-E`, `--tokens`, `--ast`, `--typed`, `npm run ctk-c -- … --run`, `npm test`
  (Step 3).
- `package.json`: `files` gains `docs/`; the description names today's targets. `tools/gate/suites.ts`'s text and
  `libc/overlay/include/setjmp.h`'s comment point at the docs instead of the README (the header's line count kept).

### Why
- The historical tables measure a code generator that no longer exists; deleting them would lose CTK-008's record, so
  they are kept, last, under a heading that says so.

### What worked
- See above.

### What didn't work
- N/A.

### What I learned
- The real-world ladder had no table in the old README; the gate's per-project minimum counts are the best current
  record, so `testing.md` shows those and says where they come from.

### What was tricky to build
- Keeping information while shortening: each old paragraph was mapped to a page (design doc, "Docs" table) before
  rewriting, and the old README's sections were checked off one by one.

### What warrants a second pair of eyes
- `docs/testing.md`'s interp and rv32emu counts are pre-CTK-018, as the old README and suites.ts say; they are
  labelled so.

### What should be done in the future
- Refresh the slow engines' counts the next time someone runs them (`--engines interp,rv32emu`).

### Code review instructions
- Read `apps/c/README.md` top to bottom, then skim each docs page against the old README (`git show b016d0e:apps/c/README.md`).

### Technical details
- N/A.

## Step 5: The affected gate

`npm run gate -- affected --base b016d0e` passed on uu and bling: 24 jobs, 65 records, 2950 passed, in 10 min 11 s,
tree `dda4932d7c3b` (HEAD 9dffe63 plus the untracked ticket files). Counts are the gate's minimums or above
everywhere; the full table is `various/gate-affected-9dffe63.md`.

### Evidence and commits
- `npm run -s gate -- affected --base b016d0e --md /tmp/ctk025/gate-affected.md` →
  `gate affected: PASS: 24 jobs on uu, bling, 65 records, 2950 passed, 60 skipped; 10 min 11 s; tree dda4932d7c3b (HEAD 9dffe63 + changes)`,
  run `c-tidy-20261207-160029-3727`.
- Highlights: test/apps/c checks-off 199, checks-on 199 (1 skipped each on uu; the laptop ran 200); c-testsuite native
  219; torture native 1518; libc-test native 120; bench 13 per build on uu and bling; every realworld and
  realworld-rt native suite at its count (Doom 8/ref 9, SQLite 4/ref 5, Lua 8/ref 5, …).

### Noteworthy decisions or failures
- None failed. Slow engines not run (native only by default).

### Remaining requirements and next action
- One `npm run gate -- full` on the final tree.

## Step 6: The repository's framing (an addition from the coordinator)

While the full gate ran, the coordinator added a task to this docs-and-cleanup branch: fix the monorepo's top-level
framing, which still presented RV32 and the ESP32-P4 as the aim. The root README now opens with the goal and shows
how the parts serve it; its stale rows are corrected against the code; AGENTS.md states the goal; two package
descriptions follow. Committed as 2cf0ccf.

### Prompt Context
**User prompt (verbatim):** "the whol e project btw doesn't aim at rv32, that's a left over. [...] The goal of the
project is a powerful compiler toolkit that can support many not just traditional compiler setups (different languages
frontends and binary backends), but make it easy to iterate on different optimizations or different IRs or different
new compiler architectures." (relayed by the coordinator, with the ellipsis in brackets as relayed)
**Assistant interpretation:** Root README opens with that goal and how the monorepo's parts show it; fix stale table
rows against the code; check AGENTS.md, packages/toolkit/README.md and package.json descriptions for RV32/P4-as-aim
framing; leave technical P4 content alone; commit separately quoting the user.
**Inferred user intent:** The repository should introduce itself as what it is now: a toolkit for building and
iterating on many kinds of compiler.
**Commit (code):** 2cf0ccf — "The repository's framing: a toolkit for many kinds of compiler and for iterating on them; RV32 is one backend"

### What I did
- README.md: a goal paragraph, then front ends / shared IR / backends / tools for iterating, each with links.
- Checked each claim: only apps/c and apps/wasm import `@go-go-golems/ctk-mid`/`ctk-backend` (apps/typed and apps/gb
  depend on the toolkit only: Typed has its own IR and RV32 images, gb its own SSA IR); `optimizeMid` is in
  `packages/mid/src/opt/pipeline.ts`; the gate's realworld suites run natively by default (`tiers: ALL`, Step 5 ran them).
- Rows fixed: apps/c ("built as wasm trees" → lowered to mid, mid's optimizer, packages/backend); packages/mid ("C and
  Typed in CTK-015's later phases" → C and WebAssembly today, Typed has its own IR; holds the optimizer);
  packages/backend (RV32 images "for the ESP32-P4" → they also run there); tools/gate ("the real-world ladder on
  request" → natively by default, slow engines on request); apps/gb described as a binary translator; tools/bench
  timed on uu.
- AGENTS.md: a goal paragraph before the layout. `package.json` (root) and `packages/backend/package.json`
  descriptions. packages/toolkit/README.md's opening has no RV32 framing (its rv32 mentions are an example IR and
  QuickJS on the P4: technical), so unchanged.

### Why
- Kept apps/gb's, packages/rv32's and apps/typed's P4/RV32 descriptions: those are what those parts are.

### What worked
- N/A beyond the above; documentation only.

### What didn't work
- N/A.

### What I learned
- Of the six front ends, two (C, WebAssembly) share mid today; the README says so rather than implying all do.

### What was tricky to build
- N/A.

### What warrants a second pair of eyes
- The wording "beyond the traditional arrangement" in AGENTS.md paraphrases the user; the verbatim quote is here and
  in the commit message.

### What should be done in the future
- When Typed or another front end lowers to mid, update the README's "shared IR" bullet.

### Code review instructions
- `git show 2cf0ccf`.

### Technical details
- The full gate (Step 7) runs on 45ed44d; 2cf0ccf and cc6b271 (the README diagram) change only Markdown and package
  descriptions.

## Step 7: The full gate

One `npm run gate -- full` on the branch's tree at 45ed44d (every code change of this ticket): PASS on uu and bling,
43 jobs, 97 records, 434,200 passed, 10 min 11 s. Native engines only (the default). The record is
`various/gate-full-45ed44d.md`. The two later commits, cc6b271 (the README diagram) and 2cf0ccf (the repository's
framing), change only Markdown and package.json descriptions.

### Evidence and commits
- `npm run -s gate -- full --md /tmp/ctk025/gate-full.md` →
  `gate full: PASS: 43 jobs on uu, bling, 97 records, 434200 passed, 9316 skipped; 10 min 11 s; tree b6eb5bf0a417 (HEAD 45ed44d)`,
  run `c-tidy-20261207-161100-ee2c`.
- Commits of the ticket: 4001000 (moves), d43c934 (const.ts, walk), fa5f779 (index.ts without midfile), 9dffe63
  (README and docs), 4c93b49 and 45ed44d (ticket, diary), cc6b271 (diagram), 2cf0ccf (framing), and this entry's.

### Noteworthy decisions or failures
- None failed.

### Remaining requirements and next action
- Not pushed, no PR (as briefed). After CTK-023 and CTK-024 merge: the class splits in the design doc. Expect a small
  conflict in `apps/c/src/index.ts`'s import block with CTK-024 (`keepGcRoots`), and CTK-024's `lower.ts` setjmp edit
  to follow the rename to `src/lower/lower.ts`.
