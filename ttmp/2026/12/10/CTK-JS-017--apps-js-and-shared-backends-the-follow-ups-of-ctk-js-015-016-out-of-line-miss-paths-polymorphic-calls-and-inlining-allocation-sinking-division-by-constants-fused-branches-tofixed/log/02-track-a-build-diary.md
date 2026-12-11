---
Title: Track A build diary
Ticket: CTK-JS-017
Status: active
Topics:
    - compiler
    - javascript
    - performance
    - backend
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Track A of CTK-JS-017 (shared compiler code): the precise collector's root traffic (no per-call zero stores) and division by constants in mid (i64.mulh_u/mulh_s, magic numbers), built, measured on uu and bling, checkpointed."
LastUpdated: 2026-12-10T19:00:00-05:00
WhatFor: "What Track A did, in order, with every command, failure and measurement."
WhenToUse: "Reviewing Track A's PR; a later change to gcroots, the collector's root stack or division lowering."
---

# Track A build diary

Track A's build agent. Worktree `compiler-toolkit-wt/js-017a`, branch `ctk-js-017/track-a`, from 3b0b671 (origin/main
80a7cd2 plus the ticket's design). Chronological, oldest first. `$T` is the ticket's folder.

## Step 0 — the request (the coordinator's brief, abridged)

> You are the build agent for **Track A** of ticket **CTK-JS-017** in compiler-toolkit: shared compiler code (root
> traffic of the precise collector, and division by constants in mid). Two other agents build Tracks B (native fused
> branches) and C (apps/js calls, inlining, allocation sinking) in parallel. Your job: implement Track A end to end, up
> to an opened pull request. […] Read the design doc (`design-doc/01-…`) in full: it is the spec; Track A is A0–A5,
> decisions D1, D2, D8, D9, and Q1, Q2, Q4, Q6. […]
>
> Decisions (the user, 2026-12-10: "Then build the same way, with light testing / making progress"):
> - Every recommendation in the design stands as decided.
> - Q6, the RV32 emulator run: **no**. […] Cover the RV32 lowering of `i64.mulh_u`/`i64.mulh_s` with a focused unit
>   test […].
> - Standing rules from the user: "we can break any backwards compatibility that would make the design more elegant /
>   streamlined / composable / consistent", so no shims and no old paths kept, and each break listed. "minimize test
>   burden … things will be tested in full at integration time, and tests really should be focused on the work at hand
>   to make progress quickly."
>
> How to work: own diary; don't edit tasks.md, changelog.md, index.md; in the design doc only Track A's sections (fix a
> section first if the code shows it wrong); keep `mulh` changes local to their own cases in x64/a64 select.ts (Track B
> edits `br` there); Track C edits apps/js `src/`, `ics.rtq`, `js.rtq`, Track A `gc.rtq` and `conversions.rtq`. Small
> commits by phase, pushed. Light testing: focused tests only, no gate requests during the work; at the end one
> checkpoint limited to the reached suites, x86-64 only, with a few real-world C suites (sqlite, lua). Measurements:
> A0 and A5 timing on uu and bling (kernels, the real-program set, React's compile-time table); Q1's decision on A2
> depends on uu's allocation slope after A1.
>
> Finishing: checkpoint, PR "CTK-JS-017 Track A: …", GitHub Actions green, vault report, final message. Don't merge.

## Step 1 — A0: the timing before

Read first: AGENTS.md, the design doc in full, the design diary, `scripts/02-no-zero-stores.patch`,
`sources/compile-time/`, the gate guide's chapters 1 and 8, tools/uu/README.md, tools/bench and tools/bench-js READMEs,
CTK-JS-016's build diary (how it timed). `npm install` at the worktree's root first (a new worktree has no
node_modules).

Submitted from the clean tree 3b0b671 (tree 50ad3a06f31cd49d), before any edit, so that the uploads are the "before":

    OUT=$PWD/$T/sources/timing tools/bench-js/uu.sh js017a-before --rounds 3 --builds node,ours,ours-pgo,ours-wasm
      → submitted r3563: timing timing/js017a-before: 1 items, expected about 40 min (measured times)
    OUT=$PWD/$T/sources/compile-time tools/bench-js/uu.sh js017a-ct-before compile-time --rungs react --ics both --workloads programs
      → submitted r3565: timing timing/js017a-ct-before: 1 items, expected about 1 h 15 min
    OUT=$PWD/$T/sources/timing tools/bench/uu.sh js017a-c-before --workloads kernels,programs --builds clang,ours,ctkc --rounds 3
      → submitted r3561: timing timing/js017a-c-before: 1 items, expected about 40 min

The C benchmarks include `ctkc` (ctk-c → mid → our backend): it is the build whose divisions go through mid's simplify;
`ours` starts from clang's Wasm, where clang has already strength-reduced them.

bling (AArch64), CTK-JS-008's and CTK-015's detached scripts:

    ttmp/2026/12/09/CTK-JS-008*/scripts/01-bling-bench-detached.sh start . js017a-js js017a-bling-before --rounds 3 --builds node,ours,ours-pgo,ours-wasm   → pid 3412049
    ttmp/2026/12/06/CTK-015*/scripts/24-bling-bench-detached.sh start . js017a-c js017a-bling-c-before --workloads kernels,programs --builds clang,ours,ctkc --rounds 3   → pid 3413292

3 rounds rather than CTK-JS-016's 5: three tracks share uu's two timing CPUs today; bling, idle, is the reference for
small differences.

### The before runs fail: node's heap in the build step

`timing/js017a-before` r3563: "FAIL … timed fail: exited 134"; `npm run gate -- log r3563`: after the kernels and
richards … crypto were built, "train: js/acorn-parse N2-INPUTreact.production: recorded in 13869 ms, 204 functions",
then "FATAL ERROR: Ineffective mark-compacts near heap limit Allocation failed - JavaScript heap out of memory" (the
build process at 4 GB). bling's `js017a-bling-before` the same ("Aborted (core dumped) taskset -c 0-3 $n
tools/bench-js/bench.ts build"). One `bench.ts build` process builds every workload and its memory grows with each;
CTK-JS-016's full run passed before CTK-JS-015 merged. Not this track's to fix; recorded as a finding (a build process
per workload would remove it).

bling's C run stopped at "build: chibicc/chibicc ctkc: build: internal: Error: no wasi-libc-wasi-sdk-34 in
/home/manuel/ctk-arm64/_third_party/wasi-libc-wasi-sdk-34": killed (`kill -- -3413292`), then on bling
`CTK_THIRD_PARTY=~/ctk-arm64/_third_party npm run -s libc:fetch -w apps/c` in its copy.

By then this worktree had edits, so the before runs come from a second worktree at 3b0b671,
`compiler-toolkit-wt/js-017a-base` (`git worktree add … 3b0b671`, `npm install`), the JS set split in two:

    tools/bench-js/uu.sh js017a-before-k --rounds 3 --builds node,ours,ours-pgo,ours-wasm --workloads kernels,richards,deltablue,navier-stokes,splay,crypto
    tools/bench-js/uu.sh js017a-before-p --rounds 3 --builds node,ours,ours-pgo,ours-wasm --workloads acorn-parse,react-ssr,semver-many,picomatch-many,cookie-many
    24-bling-bench-detached.sh start . js017a-c js017a-bling-c-before --workloads kernels,programs --builds clang,ours,ctkc --rounds 3   → pid 3419659
    01-bling-bench-detached.sh start . js017a-js js017a-bling-before-k … (as uu's -k)   → pid 3421099
    01-bling-bench-detached.sh start . js017a-jsp js017a-bling-before-p … (as uu's -p)   → pid 3422168

## Step 2 — A1: no zero stores; the root stack's limit as a high-water mark

**The design was wrong in one place, corrected first** (design §2.2 D1, R5, §10): it took the root stack to be 64 KiB
(`src/lower.ts:149`, CTK-JS-002's tier); a whole program's is 1 MiB (`ROOT_STACK_BYTES = 1 << 20`, `src/whole.ts:62`).
Filling `[top, end)` would write 1 MiB per collection: 6 GB for semver-many's 6 067 collections, and a MiB per
allocation under `--gc-interval 1`. R5's fallback ("the collector tracks the highest top it has seen") cannot work: the
words to clear were written by frames that returned before the collection. So the existing reservation check carries
the bound: `root_limit` becomes the end of the part in use (every word at or above it zero), a reservation past it calls
`RootStackOverflow(top)` (raise by 8 KiB, abort past the end), and a collection fills `[top, root_limit)` and sets
`root_limit = top`. The hot path is the same compare.

Built:

- `packages/mid/src/opt/gcroots.ts`: the zero-store loop is gone; the header's contract (words a call does not keep
  keep what they hold; the collector keeps every word zero or valid); `rootStack.overflow` is `(i32 top) → ()`, called
  in the cold block, which then goes on to the reservation (`b.call(top, …)`, `b.jump(body.to())`); without it a trap.
- `apps/js/src/rtq/lib.ts`: `root_limit` starts at the base; `reserveRoots`/`reserveRootsDynamic` share
  `reserveRootBytes`, which calls `RootStackOverflow(next)` instead of aborting.
- `apps/js/src/rtq/gc.ts`: `defineRootStackOverflow` (ROOT_STACK_SLACK = 8 KiB, capped at the end; abort past it), an
  aborting one in a module without a root stack that declares it; `resetHeap` (CTK-JS-002's boundary entry) clears
  `[base, root_limit)` and lowers the limit to `root_sp`, since every word there points into the heap it empties (the
  entry's own words included: it has not written them yet); externs `RootStackLimit`, `SetRootStackLimit`.
- `apps/js/runtime/gc.rtq`: after the swap, `MemoryFill(rootsEnd, 0, RootStackLimit() - rootsEnd)` and
  `SetRootStackLimit(rootsEnd)`; the verifier's rule 6 walks the root stack to the limit, not the top.

Tests:

- packages/mid `test/gcroots-precise.test.ts`: the mock collector now counts words below the top that are neither zero
  nor a cell of the current half (`stale`), and clears `[sp, limit)` (switchable); the overflow function raises the
  limit or traps past an end. New case: h leaves two words, a collection runs with them above the top, then k's first
  collecting call keeps one root of two: `stats.stores` 5 (was 6 with the zero store), result 356, `stale` 0; with a
  collector that does not clear, `stale` > 0. The recursion case: 11 overflow calls for 11 frames, then a trap past a
  small end. `node --conditions=ctk-source --test test/gcroots-precise.test.ts`: pass 8, fail 0; with TK_CHECKS=1:
  pass 8; `tsc -p tsconfig.json` and `tsconfig.src.json`: clean.
- apps/js `test/gc.test.ts`: the tests that set `root_sp` by hand now reserve (`reserveTo`: the limit at least the top).
  New: on the interpreter and Wasm, a collection clears the words above the top up to the limit and lowers the limit;
  `RootStackOverflow` raises it to the end and aborts past it (`abort 4`); the verifier rejects a pointer into the
  other space above the top and accepts a valid one.
  First run of the new test failed: "the words above the top are zero" (`[111137n, 1529n]`) and the limit back at the
  end. The verifier's own frames (VerifyObject reserves root words: it may reach the collector) wrote above the top
  after the fill, during `VerifyHeap(1)`, and raised the limit: correct behaviour. The test uses the module without
  the verifier. Then pass 11, fail 0; TK_CHECKS=1: pass 11.
- Stress (`--gc-interval 1 --verify-heap`), by hand, 4 of the 30 files: `test/stress/gc-mixed-wasm`, `gc-mixed-native`
  (the boundary entry's resetHeap), `gc-wasm-1`, `gc-native-2`: tests 26, pass 26.
- The planted fault: the fill commented out in gc.rtq, `gc-wasm-1` and `gc-mixed-wasm`: "fail 3": collections.js,
  tofixed.js, objects.js with "ctk-js: heap verifier: broken rule 2 at address 205544 / wasm trap: unreachable".
  Reverted (`git diff` of gc.rtq shows only the change).
