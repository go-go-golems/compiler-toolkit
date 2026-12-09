---
Title: Diary
Ticket: CTK-JS-012
Status: active
Topics:
    - compiler
    - javascript
    - performance
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: ttmp/2026/12/09/CTK-JS-012--apps-js-compiled-code-at-v8-s-speed-a-design-for-training-run-profiles-unboxed-doubles-and-specialized-property-access/design-doc/01-compiled-javascript-at-v8-s-speed-training-run-profiles-guarded-versions-unboxed-doubles-inlining-and-map-specialized-access.md
      Note: The design this diary records
ExternalSources: []
Summary: "The design agent's diary for CTK-JS-012: the request, what was read, the V8 and mid evidence gathered with the ticket's scripts, what failed, and the commits."
LastUpdated: 2026-12-09T18:40:00-05:00
WhatFor: "Following how the speed design was made and what its evidence rests on"
WhenToUse: "Reviewing the design, or repeating its measurements"
---

# Diary

## Step 1: The request, the reading, the evidence, and the design

### Prompt context

The user's request, 2026-12-09, verbatim: **"start design for speed work. (but we will add more to it once we have our
trace-repl tool working on v8 data)"**.

The coordinator's brief (summarized; the full text is in the session): design only, no code outside the ticket
directory; worktree `compiler-toolkit-wt/js-012`, branch `ctk-js-012/speed-design` from origin/main 032d0b0 (ticket
commit 6d09933); push only with an explicit refspec, no PR. The design must contain the strategic decision (AOT with a
training-run profile, a JIT tier, static inference alone) marked as a decision for the user; the profile (what, where,
format, keys, versioning, how tjs reads it); speculation in tjs (int32, float64 and map-checked versions with bailouts
to the generic version; unboxed float64 through mid and the backends; inlining; map-specialized property access;
escape analysis for heap numbers), each with its IR, guard, bailout, collector interaction and a worked example on a
real kernel; the toolkit work it implies; a ticket sequence with expected effects on CTK-JS-008's kernels; a section
"V8 evidence (open)"; risks and open questions. Allowed: node 22.23.5 with V8's flags on the kernels, apps/js's CLI,
read-only; no timed runs; scratch under `/tmp/claude-1000/s/183685462892/scratchpad/js-012/`. trace-repl is read with
`git show` only (a colleague works there).

### What I read

- AGENTS.md; `apps/js/README.md`; the ticket's `index.md` (Why, Scope, Done when).
- CTK-JS-002 design-doc/01 (architecture) and design-doc/02 (generic ops, the policies, the calling convention, §4.9's
  three decisions, among them the int32 version's bailout to the generic one).
- CTK-JS-004 design-doc/01 §5.1 to §5.6 (maps, descriptors, transitions, elements kinds; Smi and double kinds left out).
- CTK-JS-005 design-doc/01 §5.2 to §5.5 and §5.9 (roots, the root stack, the precise mode of gcroots, the derived-pointer
  check, the barrier, as built).
- CTK-JS-007 design-doc/01 §3.2 to §5.7 (feedback vectors per SFI in the image, the named-load and global-load caches).
- CTK-JS-008 design-doc/01, diary Step 4 ("What the numbers say"), `sources/ctk-js-008-uu-2.md` and
  `ctk-js-008-bling-2.md`.
- Code: `apps/js/src/tjs.ts`, `speculate.ts` (the policies, `knownCallee`), `whole.ts` (all of it), `lower.ts` (head,
  `CHECK_TESTS`), `runtime.ts` (head), `ir.ts` (the `slot` attributes), `runtime/generic.rtq` (`GenericAdd`,
  `ToNumber`), `runtime/number.rtq` (`NumberAdd`), `runtime/values.rtq` (`ToPrimitive`), `src/rtq/lib.ts`
  (`allocateHeapNumber`), `src/rtq/gc.ts` (head); `packages/mid/src/opt/pipeline.ts`, `inline.ts` (head),
  `gcroots.ts` (head, both modes), `checks.ts`, `ranges.ts`, `alias.ts` (heads), `instrument/profile.ts` (head),
  `opcodes.ts` (the f64 ops); `packages/backend/src/x64/target.ts`, `a64/abi.ts`, `common/regalloc.ts` (head).
- trace-repl, `git -C ~/code/wesen/go-go-golems/trace-repl show trace-002/v8-design:<path>` of TRACE-002 design-doc/01:
  §1 to §2.9 (V8's pipeline, feedback vectors, ICs and the pc join, maps, tiers, TurboFan's phases and mandel, deopts,
  the flag set), §5.4 (keys), §6 (the ctk join), §8.3 (phase 3 as built).

### What I ran

Setup (the worktree had no `node_modules`):

```text
$ cd compiler-toolkit-wt/js-012 && npm ci --no-audit --no-fund --prefer-offline
added 23 packages in 1s
```

apps/js's CLI on the kernels, captured with `const N = 3;` prepended (scratch copies under `$S`):

```text
$ npm run -s js -- bytecode $S/mandel.js point      # point's 47 instructions; slots match V8's vector
$ npm run -s js -- ir $S/mandel.js point            # ign: mul … slot=2, etc.
$ npm run -s js -- tjs $S/mandel.js point --generic # generic_binary mul …
$ npm run -s js -- bytecode $S/fib.js fib           # LdaImmutableCurrentContextSlot [2] before each call
$ npm run -s js -- coverage $S/mandel.js            # point  int32 and generic; run  generic
$ npm run -s js -- run $S/mandel.js --compiled --stats --check
wasm: int32 calls 0, generic calls 1, int32 bailouts to the generic version none, declined 0
7157
same output as node
```

No CLI command prints a whole program's mid, so I wrote `scripts/04-whole-mid-census.ts`: it compiles with
`compileWhole`, finds `<fn>#call`, and counts values, volatile root-stack stores and loads, and calls, before and after
`optimizeMid`. Output: `sources/01-whole-mid-census.txt`; `point`'s raw mid: `sources/05-mandel-point-mid-raw.txt`.

```text
$ node --conditions=ctk-source scripts/04-whole-mid-census.ts $S/mandel.js point
== raw: point#call: 28 blocks, 267 values, 78 volatile stores, 64 volatile loads (the root stack); calls: GenericLessThan×1, GenericMultiply×6, …
== optimized: point#call: 187 blocks, 1064 values, 115 volatile stores, 90 volatile loads (the root stack); calls: ToPrimitive×10, ToNumber×12, …
```

V8, not timed: `scripts/01-v8-capture.sh` (mandel N=900, fib 200, closures 300000, strbuild 3000, series 500000; every
run exited 0), then `scripts/02-feedback-vectors.py` and `03-turbo-graphs.py` on the logs and Turbolizer files. Outputs:
`sources/02-feedback-vectors.txt`, `03-turbo-graphs.txt`, `04-tiers-and-deopts.txt`. The captures themselves (about
18 MB of v8.log each) stay in the scratch directory.

`git merge-base --is-ancestor` showed that CTK-JS-008's timed commit d52fd32 contains CTK-JS-003's merge but not
CTK-JS-005's (the collector) nor CTK-JS-006's; the design states this as a caution on the baseline.

### What failed

- The first census looked the function up by index in `ir.meta.fnNames` and printed `point#call: 1 blocks, 5 values;
  calls: CreateClosure×1, RunMain×1`, which is `_start`: the index is off by the import (`fd_write`). Fixed by finding
  the function by `fn.name`.
- A loop `for a in "fib.js run" …; do node … wholemid.ts $a; done` printed nothing and exited 1: zsh does not split
  `$a` into words. Fixed with `${=a}`.
- The census script, copied into the ticket, imported `../../../../../apps/js/src/…`, one `../` short of the
  repository root from `ttmp/2026/12/09/<ticket>/scripts/`; fixed to six.

### Findings that shaped the design

- A double `+` in a whole program takes `GenericAdd`'s deferred path: `ToPrimitive` twice, `ToNumber` twice,
  `NumberAdd`, and a HeapNumber allocation; after inlining these stay calls (`ToPrimitive×10, ToNumber×12, NumberAdd×3`
  in optimized `point`). `GenericMultiply` is not inlined. This makes a profile-free first ticket (S0) worthwhile.
- Each generic call saves 5 to 6 tagged words to the root stack and reloads them (`point` raw: 78 volatile stores, 64
  loads; optimized: 115 and 90).
- Every JavaScript call in a whole program is `CallFunction` (indirect), so mid's inliner, which inlines direct calls
  only, never inlines JavaScript functions; `fib`'s callee is known statically all the same.
- V8: `point` all `BinaryOp:Number` except `k`; TurboFan's `point` and `run` (with `point` inlined) have no `Allocate`;
  `fib` is not inlined into itself; closures' `f(i)` is `POLYMORPHIC` with `FeedbackCell[many closures]` (feedback by
  function literal); strbuild's `hash` has `Number` feedback but TurboFan uses `Int32Mul`/`Int32Add` under `| 0`;
  closures and series deopt on overflow, series' because `(k + 1) * (k + 1)` passes 2^31 when k + 1 reaches 46341.
- series' overflow deopt is reported at bytecode offset 13 (the loop header's `TestLessThan`), not at the
  multiplication; noted in the design's §8 for the trace-repl join.

### What warrants a second pair of eyes

- The two-region bailout shape (§5.1): resume blocks inside the same function; in particular how resume points inside
  `try` regions keep the handler structure, and the code-size cost.
- The map cells of §5.6 for maps made at run time, and open question 2 (prototype checks at compile time).
- The estimates in §7.1 are directions and targets, not measurements.

### Commits

- The design document, this diary, the scripts and sources, the ticket's index, tasks and changelog (this step's
  commit, on `ctk-js-012/speed-design`).
