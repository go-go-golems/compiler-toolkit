---
Title: Diary
Ticket: CTK-JS-014
Status: active
Topics:
    - compiler
    - javascript
    - performance
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-09T17:33:02.924938501-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

CTK-JS-014: profiles and guarded code for apps/js's compiled JavaScript (CTK-JS-012's design, S1, S2, S4, S7). Entries
in order, oldest first. Scratch: `/tmp/claude-1000/s/183685462892/scratchpad/js-014/`.

## Step 0 — the request (verbatim)

The coordinator's brief, 2026-12-09:

> You are building ticket **CTK-JS-014** in the compiler-toolkit monorepo: profiles and guarded code for apps/js's compiled JavaScript (the speed design's S1, S2, S4 and S7).
>
> ## Where
> - Worktree: `/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/js-014`, branch `ctk-js-014/profiles`.
>   - It starts from origin/main c2ead36 (with #50 and #56), plus CTK-JS-012's design branch merged in, plus the ticket commit d31f895.
>   - Push only with an explicit refspec: `git push origin refs/heads/ctk-js-014/profiles:refs/heads/ctk-js-014/profiles`.
>   - Push at meaningful points: CI runs on each push once a PR exists.
>   - Open no PR and merge nothing into main; the coordinator does that.
> - Ticket: `ttmp/2026/12/09/CTK-JS-014--…/`. Read its `index.md` first.
> - **The design you implement:** `ttmp/2026/12/09/CTK-JS-012--…/design-doc/01-…md`, all of it. §10.1 holds the decisions, delegated by the user, and the three-ticket split. Your parts are S1, S2, S4, S7, and the parts of S3/S5 that need a profile.
>   - **D2:** the ign interpreter records the first profiles; training builds come later with CTK-JS-007.
>   - **D3:** bailouts jump into a cold generic region of the same function.
> - **The test playbook:** `tools/gate/docs/playbook-feature-tests.md`. It is on PR #54's branch (`origin/ctk-js/test-playbook`) until that merges; read it with `git show origin/ctk-js/test-playbook:tools/gate/docs/playbook-feature-tests.md`. Follow it: properties at the cheapest level, tier 0 local at about 1 minute, a tier-1 suite of your own linked from the ticket's `gate/`, one narrowed checkpoint at the end. Record a "Playbook findings" section in your diary; CTK-JS-013 owns the playbook file, so send corrections in your final message rather than editing it.
> - Also read AGENTS.md, `apps/js/README.md`, CTK-JS-002's architecture doc, CTK-JS-005 §5.9 (roots, derived pointers), CTK-JS-008's benchmark protocol and `tools/bench-js/README.md`.
>
> ## Order (important)
> 1. **S1 first, now:**
>    - profile recording in the ign interpreter (per feedback slot: operand and result kinds, call targets, maps as map paths, elements kinds, hotness);
>    - the `ctk-js-profile/1` format, its keys and versioning, and the merge of runs;
>    - tjs reading a profile, without acting on it yet;
>    - a training step in tools/bench-js: a training size, never the timed size.
>    This part touches the interpreter, a new profile module, tjs's input and the benchmark. It doesn't touch the speculation, the generic builtins or mid's passes.
> 2. **S2, S4, S7 and the profile-dependent float64 work start only after CTK-JS-013 (PR #54) merges into main.** That ticket is rewriting the generic builtins' fast paths, direct calls and unboxed doubles in tjs, mid and runtime/. Building guarded regions on top of code that is changing would be wasted work.
>    - When S1 is done and #54 hasn't merged, stop and report S1 (with its tests and the profiles it records for the 12 kernels), saying you're waiting for #54. The coordinator will resume you.
>    - Once #54 is in, merge `origin/main` and continue.
>
> ## Gates and constraints
> - **Correctness, not identical output.** Every corpus program and benchmark kernel prints node's output on mid, Wasm and native, also under the collector's stress mode, and with a deliberately wrong profile (every guard failing → every bailout path taken).
> - **Timing:** this is a speed ticket. Measure the benchmark set once before your first guarded-region change and once after your last, with CTK-JS-008's protocol (tools/bench-js through a gate `timing` request on uu; bling as documented). Include a training-size sensitivity check: series' int32 overflow at k+1 = 46341. In between, judge changes from the compiled code (`npm run js -w apps/js -- mid … -O`, `asm`).
> - **Native engines only.** One gate request outstanding at a time. No gate-configuration edits while your checkpoint runs. Check GitHub Actions on your pushed head.
> - **The gate since #56** runs workspace tests per file and checks mode, elastically (`tools/gate/node-tests.ts`). A test file must not write the same path in both checks modes (user guide §3.2). The recorded plans are `tools/gate/test/fixtures/plans.json`: regenerate them with `npm run -w tools/gate plans:update`.
> - **Toolkit changes** (mid, backends) go into `packages/` with their own tests in both modes (QuickJS-compatible). Keep them general and in separate commits. They reach the real-world suites, which your checkpoint then includes.
> - Corpus captures only under node 22.23.5. Commits end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
> - **The diary:** keep it in the ticket's `log/` (`docmgr doc add --ticket CTK-JS-014 --doc-type log --title "Diary"`). Record the request verbatim, what you did, failures with the exact command and error, and the commits. Never invent output. Scratch: `/tmp/claude-1000/s/183685462892/scratchpad/js-014/`.
> - **Other agents in parallel:**
>   - CTK-JS-013 (numbers; tjs, mid, runtime/generic*);
>   - CTK-JS-011 (the library; runtime/, src/).
>   Merge rather than rewrite.
>
> ## Final message (S1 report, or the whole ticket)
> - What was built.
> - The profiles recorded for the kernels (a summary).
> - Tests and tier timings against the playbook.
> - The gate runs and CI.
> - If the whole ticket: the before/after timing table, with each kernel explained from its compiled code.
> - Playbook findings; open questions.

## Step 1 — reading, and the shape of S1

Read: the ticket's index, CTK-JS-012's design-doc/01 (all of it; §4 is S1's), the playbook on PR #54's branch
(`git show origin/ctk-js/test-playbook:tools/gate/docs/playbook-feature-tests.md`), apps/js's README, `src/ir.ts`,
`src/runtime.ts`, `src/translate.ts`, `src/program.ts`, `src/whole.ts`, `src/cli.ts`, tools/bench-js (`README.md`,
`js.ts`, `bench.ts`, its test), the toolkit's interpreter (`Module.run` in `packages/toolkit/src/ir.ts`), and
trace-repl's function ids (branch `trace-002/v8-design`: `pkg/v8/model.go` computes `name#sha256(bytes)[:12]`, ranked
`.k` on repeats; `pkg/v8/stdout.go` `Listing.Bytes()` is the instruction bytes as the listing prints them).

Decisions, S1 (each in the code's head comments):

- **Where the interpreter tells the recorder.** The toolkit's `Module.run` passes each value's own `attrs` object to
  its op's eval (`_create` copies attrs per value, so no two values share one). A recorder keyed by that object needs
  no change to the toolkit and no function stack: `ir.ts` wraps the eval of every op with a feedback slot (all ops with
  a `slot` attr except `ctx_get`/`ctx_set`, whose `slot` is a context slot) and of the slotless tests (to_boolean,
  typeof, not) — inside THROWING's wrapper, so an exception an `eh` op catches is not recorded as an undefined result —
  and Ign's `jump` control (it receives the value) for back edges. Without a recorder the cost is one property read.
- **Function keys** in `program.ts` (`functionKey`, `BytecodeFunction.key`, `fn.meta.key` after translate), the same
  as trace-repl's: the listing's name, `#`, 12 hex digits of SHA-256 of the instruction bytes, `.k` on repeats.
- **Kinds**: smi = int32 and not -0 (node 22's V8 has 32-bit Smis, and apps/js's i64 tagging too).
- **Map paths** from host objects: root = type and prototype name (`object:Object.prototype`,
  `object:<fn key>.prototype`), transitions = own non-index keys with CTK-JS-004's attribute bits, elements kind
  PACKED/HOLEY (non-arrays HOLEY, as maps.rtq's new maps). Provisional until CTK-JS-007's agreement test.
- **tjs reads, does not act**: `speculateWhole(module, { profile })` and `compileWhole(…, { profile })` return a
  `ProfileMatch` (each function's entry by key, unprofiled functions, unused entries); the tjs is unchanged.
- **bench-js**: a `train` size per kernel (never n, never ign n), `trainJs`, builds `ours-pgo`/`ours-pgo-wasm`
  compiled with the profile, *not* default builds yet (they equal ours until S2, and adding them to the defaults would
  change the gate's bench-js items); `bench.ts train`, `--train-n N`.

## Step 2 — recorder, format, keys; the corpus program; first runs

Measured the recording's cost on the kernels at their ign n (scratch script, ign with and without the recorder, both
outputs node's): fib x1.04, loop x1.35, mandel x1.12, series x1.27, strbuild x1.87, closures x1.28.

`bench.ts train --work …/scratchpad/js-014/bench`: all 12 kernels trained in 7.0 s wall, each run printing node's
output. mandel's `point` key is `point#55160ecf8fad`, the id trace-repl's guide (pkg/doc/06) shows for the same
function: the keys agree across tools. mandel's point: slot 0 (`k < 50`) and 12 (`k++`) Smi, every other arithmetic
slot smi|heapnumber — V8's own feedback (CTK-JS-012 §2.4). series at 50000: slot 10 (`(k+1)*(k+1)`) smi ->
smi|heapnumber, overflow — V8's deopt.

New corpus program `corpus/profiles.js` (captured under node 22.23.5 with capture()+programListing for this file
only: main's `npm run corpus` captures every program): overflow past 46341, x/2, mono/poly/megamorphic calls, many
closures, string and object loads and stores, a program function's instances, holes and out-of-bounds keyed loads,
typeof and to_boolean. ign `--check`, and whole on mid, wasm, native: node's output; native under
`--gc-interval 1 --verify-heap` too. Added to whole.test.ts's WHOLE.

Failures, fixed:

- `node --conditions=ctk-source --test test/interp.test.ts` (corpus with recording): 4 of 87 failed.
  bits/oddballs/text: `ProfileError: ops#3803f2e835fa@139: a test to_boolean in one profile, a test not in the other`
  — ToBooleanLogicalNot makes two tests at one offset; the site is the first (on the bytecode's operand).
  logic: `postfix#598e627d00b2/0: a unary to_numeric in one profile, a unary inc in the other` — V8 gives a postfix
  `x++`'s ToNumeric and Inc one slot; slots now unite ops of one kind (`op: "inc|to_numeric"`), as V8's slot does.
- bench-js test: `every runner but the native one times itself` failed for `ours-pgo` (a native runner): the test
  asked for `build !== 'ours'`; now by runner.

Planted fault (playbook §4.4): `after()` recording overflow only for unary ops →
`node --conditions=ctk-source --test test/profile.test.ts`: 2 failures ("arithmetic kinds, and Smi inputs that
overflowed", "series: … the training-size sensitivity"), 10 pass; reverted from a copy.

Tier-0 timings (laptop): profile.test.ts 2.5 s (checks off), 4.8 s (TK_CHECKS=1); interp.test.ts 49 s with recording
(44 s before, without); tools/bench-js tests 31 s (fib's eight builds end to end, the profiled ones trained).

## Step 3 — kernels' profiles, the profiled builds checked, commits, tier 1

- `bench.ts train --work …/bench` again after the fixes (all 12 print node's output, 7 s), and
  `--workloads series --train-n 40000`: slot 10 of series' `run` is `smi -> smi` at 40000 and
  `smi -> smi|heapnumber (Smi inputs overflowed)` at 50000; `profile merge` of the two gives the overflow (2 runs,
  90000 back edges). Kept in `sources/s1-kernel-profiles/` (JSON and text).
- `bench.ts check --builds ours-pgo,ours-pgo-wasm --work …/bench-check`: "check: 26 of 26 cells print node's output
  (13 workloads × 2 builds)", 1:36 wall (12 trainings, 24 compiles).
- Commits: c079064 (tools/gate plans.json regenerated, the coordinator's request), 63346c0 (apps/js profiles),
  fe8c812 (tools/bench-js training step), 3f4adde (ticket). Pushed 3f4adde.
- Tier 1: `npm run gate -- link <ticket>` (`.gate.d/46-profiles.local.ts`), then
  `npm run gate -- test --base origin/main --suites js/profiles,test/tools/bench-js,typecheck/apps/js,typecheck/tools/bench-js,test/tools/gate`
  → r3175: `PASS test ctk-js-014/profiles (r3175) on tree 217f2b16c0bc4562 after 9:05: 34 items, 34 run`;
  test/tools/bench-js x64 5, test/tools/gate x64 266 (5 skipped), typecheck apps/js and bench-js ok,
  js/profiles x64 (uu) and arm64 (bling) 99 and 99 in both checks modes. 9:05 wall is over tier 1's 5 minutes: the
  last item (js/profiles, interp.test.ts in both modes, ~50 s a mode on the laptop) ran past its configured 2 minutes
  for about 5 minutes; the gate had no measured time for the new suite.
- PR #54 still open: S1 stops here (the brief's order), waiting for it before S2.

## Playbook findings

1. §4.1 says `npm run corpus -w apps/js -- NAME` captures only the programs named: true on PR #54's branch, not on
   main (main's capture-corpus.ts captures every program). Until #54 merges, a ticket on main captures one program by
   hand (`capture()` + `programListing()`), which is what this ticket did.
2. A property that must hold for *every* corpus program and costs one interpreter run (here: recording changes
   nothing, and the profile reads back) is cheapest added to the corpus loop that already runs each program
   (interp.test.ts), not a new file that runs the corpus again: "compile once" generalizes to "run once". Cost: 44 s →
   49 s for interp.test.ts.
3. On main, whole.test.ts has no program selector (`CTK_JS_WHOLE_PROGRAMS` comes with #54), so a ticket that adds
   one corpus program cannot run just it whole in tier 1; it ran it by CLI (`run … --whole --engine E --check`, and
   with `--gc-interval 1 --verify-heap`) and leaves the file to the checkpoint.
4. The stress suite (`test/stress/gc-programs.test.ts`) compiles and runs every corpus program at load to decide what
   to skip, so `CTK_JS_GC_ENGINES` narrows engines but not the file's fixed cost; a program selector would let tier 1
   run one program's stress.
5. Tier 1 ran 9:05 wall against a 5-minute budget, with one item (the new suite's) the long pole and every other
   item done in about 3 minutes: a first run of a new suite has no measured time, so its `minutes` is a guess; the
   playbook could say to set a new suite's `minutes` from the laptop's time of its files times the checks modes.
6. A suite of the ticket's own that reads `bench/**` (a test that captures bench kernels) needs it in `inputs.own`
   and `fetch: ['node-22.23.5']`; the playbook's example has neither because its tests do not capture.

7. (S2) A whole program carries the runtime, so a variant of a corpus program costs about 2 s to compile, 3.4 s on
   mid, 5–6 s natively and 5.4 s as Wasm, almost all of it the runtime's. A test of N variants × M programs ×
   engines is minutes even for small M. "Compile once" does not cover variants of one program: each needs its own
   compile. Here: one engine per checks mode (native, or wasm under TK_CHECKS), variants split over three files so
   the gate runs them side by side, and a cheapest-level file (`guards.test.ts`: narrowing, liveness, the regions'
   shape over tjs only, 7 s) as tier 0's core. The playbook could name this shape for "variants of compiled
   programs" and suggest, as a toolkit item, reusing the runtime's compiled code between programs.
8. A ticket's `.local` gate link makes tools/gate's own tests fail locally (10 failures: the planner's plans differ
   from the recorded ones, which do not know the ticket's suites); `gate unlink` before running them, or before
   `plans:update` (which otherwise records the ticket's suite into plans.json: 7168 lines of difference after the
   merge of #54). The playbook's §3.x on plans.json could say to unlink first.
9. Variants that change code size by construction (a wrong profile that makes every function hot) found a bug no
   right profile showed: a quadratic generic region, an assembly too long for the emitter. Adversarial inputs are
   worth running at tier 0 for a speculation change, not only at the checkpoint.

## Step 4 — resumed: main's #55 merged; the profiles against V8's feedback

The coordinator, while S1 waited (verbatim): "main now has #55 (82502c2), trace-repl for apps/js, which puts V8's
feedback, TurboFan's code and apps/js's code side by side for each bytecode instruction (`apps/js/docs/trace-repl.md`,
`trace-repl help trace-repl-v8-guide`). … Merge `origin/main` when you continue (a merge, not a rebase). Use its
feedback per slot to cross-check your ign profiles against V8's feedback vectors. Use the comparison of two variants
(doc §8) to show each guarded-region change instruction by instruction. One finding from the colleague is yours to take
in S2/S4: on mandel's `point`, TurboFan computes `zr*zr` and `zi*zi` once each, through value numbering after typed
lowering makes the multiplies pure. apps/js computes each twice. That's value numbering of pure float ops in mid, a
toolkit change with its own tests."

PR #54 still open (`gh pr view 54`: OPEN), so S2 has not started.

- `git merge origin/main`: conflicts in `program.ts` (#55 added `BytecodeFunction.key` too, ranked by first source
  position: kept main's, with `functionKey` exported again and used by it), `whole.ts` (main's `rejectedAt` and my
  `profile`, both kept) and `cli.ts` (`stages` and `profile`, both). tsc clean; `profile.test.ts` and
  `stages.test.ts`: 19 pass. Merge commit a02f4fc.
- Mistake: `pkill -f "trace-repl serve --archive arch"` inside a longer command matched the command's own shell and
  killed it (exit 144), as the memory note on self-matching patterns warns; the server is stopped by port since.
- zsh does not split `$o="-o all"`: `unknown flag: --into all` for 11 kernels; written out per branch.
- `scripts/01-v8-feedback.sh` (the twelve training programs captured under node 22.23.5 into one trace-repl archive,
  each slot's feedback by `01-v8-feedback.js`) and `02-compare-feedback.ts`: 165 slots with V8 feedback, 152 agree,
  7 V8 logged before the run ended (series), 1 unexecuted by both, 5 differ: integral doubles (V8 keeps `-0 + 1` and
  `0.125 * 8` as HeapNumbers; the interpreter's host numbers are Smis by value) and string maps (V8 has two string
  maps where we record one kind). The first comparison reported 8 differences more: V8 records SignedSmallInputs only
  for Div and Mod and Number for an overflowing Add, Sub, Mul, Negate; the comparison's mapping was wrong, not the
  profile. Written into CTK-JS-012's §8.1 with the S2 decision it implies: `untag_int32`'s cold path accepts a HeapNumber
  holding an int32 before bailing out.
- Noted for S2/S4: GVN of pure f64 operations in mid (mandel's `zr*zr`, `zi*zi`), and trace-repl's two-variant
  comparison to show each guarded-region change.

## Step 5 — resumed after #54: merge, the "before" timings, S2's design as built, guards and generic regions

The coordinator (verbatim): "PR #54 (CTK-JS-013) has merged into main as 142696c. Merge `origin/main` (a merge, not a
rebase; regenerate `tools/gate/test/fixtures/plans.json` with `npm run -w tools/gate plans:update` if `.gate.d` changed
on either side), then continue with S2, S4, S7 and the profile-dependent float64 work." With it: value numbering of
pure f64 ops is not needed (mid's gvn already merges mandel's products once they are pure), gcd (x64 508 → 611 ms: `a`
and `b` doubles, `float64_mod`'s test two saturating truncations) and collatz (3.0–3.7× V8: `x` a double phi) are mine;
`2 * zr`, numbers through properties and elements and direct calls to escaping closures if cheap; the baseline is main
after #54.

- Merge of 142696c: conflicts in `whole.ts` (CTK-JS-013's two passes, untyped then typed, with the profile matched
  once) and `whole.test.ts` (both `numbers` and `profiles` in WHOLE). `.gate.d` changed on main's side;
  `plans:update` with my ticket's `.local` link present wrote a plans.json 7168 lines different from main's (it
  records the linked `js/profiles` suite): regenerated with the link removed (`gate unlink`, `plans:update`: "19
  cases, 131 families"), equal to main's, then relinked. Merge commit 16c958e.
- "before" timings from merged main: `tools/bench-js/uu.sh ctk-js-014-uu-before --rounds 5 --builds
  node,node-sparkplug,ours,ours-wasm` (uu job j3212; at its end 5 cores of other work: j3214 test/apps/js, j3220
  ladder/js) and CTK-JS-008's `01-bling-bench-detached.sh start . js014 ctk-js-014-bling-before …`. Geometric mean of
  ours/node run time: uu 1.432 (CTK-JS-013's after: 1.440), bling 1.177 (1.197). Saved in `sources/timing/`.
- Read CTK-JS-013's `numbers.ts` (static types, an optimistic fixed point), `whole.ts` (direct entries, unboxed
  conversions), `tjs.ts`'s unboxed ops. Its static types change S2's design in three places; written first into
  CTK-JS-012 §5.9 ("As built"), before code, as the memory note on design changes asks:
  - T0 (static) and T1 (with a profile) types; a narrowed value is guarded once where it is defined, not at each use;
  - signatures stay T0's (a caller's generic region must not have to guard an argument; a callee's generic region
    returns T0 values); what T1 knows crosses calls as guards (parameters at entry, results after the call);
  - the generic region's blocks take every live-in ign value as a parameter, so a resume edge can enter it anywhere.
- Built: `narrow.ts` (a profile's narrowing: result kinds of an op, operand kinds of a parameter's uses through the
  block parameters it is passed to; hot functions without a handler); `numberTypes(…, {base, narrow, callTarget})`
  (narrowed values with their unnarrowed types; signatures from the base); tjs ops `bailout_state {to}`,
  `untag_int32`, `untag_float64`, `checked_float64_to_int32`, `check_closure {target}`; `wholeFunction` with two
  regions (`ignLiveness`, resume blocks per guard, the generic region made on demand, both `COLD`); their lowering
  (`bailIf` to the resume block; the checked ops with lower.ts's CHECK_TESTS; untag with a cold HeapNumber path that
  accepts an int32 value); `--profile` for `tjs/mid/asm --whole` and `stages`; forced bailouts (`--bail all|SEED`,
  `WholeOptions.bailouts`) and `adversarialProfile` (`profile wrong P smi|heapnumber|seed:N`).
- First failures:
  - the zsh loop over `"--profile $P/$k-*.profile.json --bail all"` printed `Node.js v24.18.0` for every bail variant:
    `${=v}` splits but does not glob, so the file did not exist; rerun with the profiles copied to fixed names: all 24
    runs (gcd, collatz, primes × bail all, 1, 2, 3 × mid, native) "same output as node".
  - `doubles.js` with a profile of Smis only printed `1 -1` for `remainder(half(11), 2), remainder(-7, half(5))`
    (node: `1.5 -2`): `remainder`'s parameters were narrowed, but `numberTypes` narrows a parameter lazily, when a
    rule first reads it, and nothing in `remainder` read it before `wholeFunction` collected the narrowed values; the
    parameter's use then converted the unguarded double with ToInt32. Fixed: every declared parameter's narrowing is
    computed before the fixed point.
- Toolkit, commit 7456584: x64's signed `trunc_sat` (i32 and i64) as one `cvtt*2si`, the NaN and high-side cases only
  when it gives the integer indefinite (`cmp d, 1; jno`). The guards and `float64_mod`'s inline test use it in hot
  loops. `apps/wasm/test/trunc-sat.test.ts`: the edges against the reference interpreter, natively, both builds (pass
  in both checks modes; a planted wrong maximum fails it with `t32(2) = [7ffffffe]`).
- Tests: `test/guarded.ts` with three files, `guarded-right` (own profile, and under gc stress), `guarded-wrong`
  (Smis only, doubles only, seeded), `guarded-bailouts` (every guard failing, seeded failures under gc stress).
  Measured: one variant of gcd is a compile of ~2.1 s, mid ~3.4 s, native ~5–6 s, wasm ~5.4 s (the runtime is in
  every program), so the files run native only by default (wasm under TK_CHECKS) and split for the gate.

## Step 6 — first full runs, the code-size failure, S7, call guards, where an int32 pays

- `node --test test/guarded-{right,wrong,bailouts}.test.ts` (all 12 programs, native): 32 pass, 4 fail, 9:12 wall.
  doubles and mixed failed with `RangeError: Maximum call stack size exceeded` at
  `packages/backend/src/x64/module.ts:237` (`text.push(...body)`): one function's assembly too long to spread. Cause:
  each resume block translated the rest of its ign block, so a long block with many guards (doubles' top level, made
  hot by the wrong profile) was copied once per guard, quadratic. Fixed by design (§5.9 updated in spirit, the text
  already said "made only for the ign blocks a resume block reaches"): the generic region's blocks are ign blocks from
  a resume point to the next one (`cuts`), each op in the region at most once; a resume block only converts and
  jumps. Rerun of doubles and mixed (wrong and bailouts): 4 pass.
- `bench.ts check --builds ours-pgo,ours-pgo-wasm`: "26 of 26 cells print node's output".
- `profile.test.ts`'s S1 test "the tjs is the same" with a profile no longer holds: now a stale entry's function
  compiles as without a profile, and a wrong profile changes it.
- S7 built: `countBailouts` (a counter per bailout state in an image ByteArray, incremented on the way to the resume
  block; `DumpBailouts` at exit prints `ctk-js-bailout <i> <count>` to stderr), `bailoutCounts`, `withBailouts`, the
  CLI's `--count-bailouts -o`. series trained at 40000 and run at 50000: `bailout run#a9dce0301c7a@65
  checked_int32_mul x1`; recompiled with the fed-back profile: no bailout, same output.
- S4's call-target guard: a call whose slot saw one function of the program (`targets` of one, all calls) gets
  `check_closure` (runtime `IsClosureOf`: a JSFunction whose shared function info is the target's) and a direct call;
  closures' `f(i)`, `inc()` and compose's `g(f(x))`.
- Toolkit, commit 5dd61ce: mid's simplify turns `x * 2.0` into `x + x` (f64, f32), mandel's `2 * zr`.
- From the compiled code: fib with its profile got a guard at entry, two result guards and four conversions per call,
  where the static types' code is all doubles with no check at all. An unboxed double already computes without calls,
  so narrowing `number` to an int32 pays only where the int32 reaches a bitwise op, a remainder or a keyed access, or
  is itself a remainder (`int32Pays` in narrow.ts); a Smi-only `any` that does not pay becomes a double. fib keeps
  the static code; gcd, collatz, primes keep their integer loops. Context slots (closures' `k`, the counter's `c`) are
  narrowed by their uses' operand kinds as parameters are.
- `steps#direct` and `isPrime#direct` are not inlined into `run` (two call sites each, one in the generic region);
  a call there costs a few ns against loops of hundreds: profile-weighted inlining not built (open question).
- Gate r3222 (`test --base origin/main`, on f0be4f2 + 1c10568): submitted, 1129 items, about 2 h expected.

## Step 7 — trace-repl's two variants, the profiled builds by default, profile-weighted inlining

- trace-repl's ctk captures run `npm run js -- stages` with no flags, so the CLI now reads `$CTK_JS_PROFILE` when
  `--profile` is absent. `scripts/03-two-variants.sh KERNEL N PROFILE FN…` captures a kernel without and with its
  profile into one archive and compares the functions per bytecode instruction after mid's optimizer
  (`03-two-variants.js`, the recipe of apps/js/docs/trace-repl.md §8). First tries: `q.variant` does not exist (the
  archive is `a`: `a.variant(name)`); a row without a site has no `.site.text` (TypeError), guarded.
  Results in `sources/two-variants/` (gcd, collatz, primes, closures, fib), for example gcd's `Mod a0, [1]`: 17 → 23 ops,
  `i32.rem_s: 0 → 1` (the speculative region) beside the static `float64Mod` (now the generic region's); collatz's
  `MulSmi [3]`: `i32.mul: 0 → 1, i32.mul_overflow: 0 → 1`; fib: no change (int32Pays).
- The x86-64 code of collatz's steps: `imul eax, edx, 3` and, for the overflow branch, `imul r11d, edx, 3; jo`: the
  selector's `bro` does the operation again on r11 rather than reuse the result (two instructions per checked op; not
  changed: the backend's branch cannot define a value).
- bench-js: the profiled builds are default builds now, and the gate's bench-js suite expects their 13 workloads
  (`.gate.d/35-suites-bench.ts`, committed 073b6e4; plans.json regenerated without the `.local` link: unchanged).
  tools/gate's own tests fail locally while my `.local` link is present (10 failures, e.g. "the planner's plans are the
  recorded ones"); unlinked: 271 pass.
- Toolkit, commit 4c94c0a: mid's inliner takes callees up to `maxHotCallee` (default 4 × maxCallee) at a call marked
  `HOT_CALL`; apps/js marks the direct calls of call slots that ran at least HOT times in a speculated function
  (commit after it). collatz's `steps` and primes' `isPrime` are inlined into run's speculative loop now; closures'
  `f1` (compose's inner function, with its guards) is still above 160.
- Gate r3222 superseded by r3248 (the narrowing changes), r3248 by r3260 (HOT_CALL): each `test --base origin/main`.
- Not built: the derived-pointer check after mid's optimizer (§5.8's gap). After keepRoots the tagged values are
  reloaded from the root stack, and telling a derived address from any i32 then needs the precise pass's root sets,
  which the optimizer does not keep. Left open.

## Step 8 — r3260's failures, a remainder of a call, every corpus program under the guarded variants

- Gate r3260 (`test --base origin/main`, HOT_CALL commit) FAILED, 14 of 1129 required items, on both hosts:
  - `generic.test.ts`: "Expected values to be strictly equal: 117 !== 108" and the coverage `[339, 86, 117]` against
    `[320, 77, 108]`; `tjs.test.ts`: "86 !== 77". profiles.js (S1) adds 19 functions to the corpus; the counts were
    never updated (S1's tier 1 did not run these files). Updated, with the history in their comments.
  - `profile.test.ts` (also js/profiles): the stale-entry test's `assert.notEqual(square(smi profile), square(stale))`.
    Under int32Pays square's product is a double with or without a profile, so square no longer differs.
  - js/guarded passed: 77 per checks mode on each host; ladder/js, spec/native, bench, js typechecks passed.
- Looking at squares under its own profile: `%15 = float64_mod %12, %14` (`%12` square's result, a double by its
  signature), then `checked_float64_to_int32 %15` and `int32_to_float64` back for `s +=`. A remainder "paid for
  itself" even when it was computed as fmod. Now a remainder with a call's result as an operand pays only through its
  uses (narrow.ts). With that, profiles.js's profile changes only `main` (14 `untag_float64`), and the test checks
  main. Kernels: gcd, collatz, primes, mandel take no call result into a remainder: unchanged.
- `CTK_JS_GUARDED_PROGRAMS=all` (test/guarded.ts): every corpus program, the reference being the same program
  compiled without a profile (some programs print an uncaught error where node does not, whole.test.ts's list).
  The first run's output was lost: `… 2>&1 | grep -E "…|Error" | head -40` let the programs' own "Error" lines fill
  the 40 and the summary never showed. Rerun with the whole log in the scratchpad.
- Gate r3302 (test fixes) superseded by r3312 (the remainder change).
- `CTK_JS_GUARDED_PROGRAMS=all node --conditions=ctk-source --test test/guarded-right.test.ts test/guarded-wrong.test.ts
  test/guarded-bailouts.test.ts` (native, checks off; started before the remainder change, so on 4c94c0a's narrowing):
  "ℹ tests 126 … ℹ pass 126 ℹ fail 0 … ℹ skipped 0", 1083 s. Every one of the 42 corpus programs compiles whole and
  prints the unprofiled compile's output under its own profile, its own profile with gc interval 7, Smis only,
  HeapNumbers only, a seeded random profile, every guard failing, and seeded failures with gc interval 5.

## Step 9 — the "after" timings; the coordinator's compile-time fixes (prune the runtime, optimize once)

- "after" timings on uu: `OUT=…/sources/timing tools/bench-js/uu.sh ctk-js-014-uu-after --rounds 5 --builds
  node,node-sparkplug,ours,ours-wasm,ours-pgo,ours-pgo-wasm` (r3325, PASS; at its start 2 cores of other work, at its
  end none). Geometric mean of run time against node: ours 1.367 (before: 1.432), ours-wasm 1.454, ours-pgo 1.148,
  ours-pgo-wasm 1.298. bling started detached (`01-bling-bench-detached.sh start . js014 ctk-js-014-bling-after
  --rounds 5 --builds …`, pid 1848149).
- Training-size sensitivity: `tools/bench-js/uu.sh ctk-js-014-uu-series-train40000 --rounds 5 --workloads series
  --train-n 40000 --builds ours,ours-pgo,ours-pgo-wasm` (r3327): series 19.5 / 19.9 / 21.3 ms against 19.8 (ours-pgo)
  and 21.4 (ours-pgo-wasm) trained at 50000. No difference: series' profile narrows nothing either way (its squares
  reach no op where an int32 pays, and at 50000 they overflow), so a too-small training run costs nothing here.

### The coordinator's message (verbatim, first lines)

> From the coordinator, at the user's direction: stop S2/S4/S7 at a clean point (commit or stash what you have,
> noting it in your diary), and implement these two compile-time fixes first, in your branch `ctk-js-014/profiles`,
> so they ship with your PR. […] 1. Prune unreachable functions before mid's optimizer. […] 2. Optimize once per
> program, not once per engine. […] Then resume S2.

S2/S4/S7 were at a clean point: everything committed and pushed (0eeebae; gate r3312 PASS).

### What keeps every runtime function alive

- whole.ts already ran mid's `removeDeadFunctions` after `keepRoots`; its roots are the module's exports, start
  function and table segments. On fib (this branch: 411 functions, 2 imports): from `_start` alone 71 functions are
  reachable through calls; the table's one segment has 174 entries, and with them 413 (all of them).
- The table holds every built-in function of the image: `installBuiltins` asks `image.tableIndex(builtin)` for each
  method, getter and constructor of BUILTIN_OBJECTS (172 of the 174; the rest are the program's `callName` adapters
  and the stubs), since an image JSFunction's code is its table index and `CallFunction` calls through the table.
  There are no `func.addr` uses in the reachable code, no `ref.func` globals, one export function (`_start`).
- So the table is the only reason: 342 functions are reachable only through built-in functions' table slots (the
  `Refuse`/abort paths, the collector's visitors and the generic ops' dispatch are reached from `_start` anyway).

### Fix 1: prune what the program cannot reach (commit 7d36c97)

- `src/prune.ts`, run in compileWhole before keepRoots and removeDeadFunctions. A program reaches a built-in function:
  - by a property key its reachable code names (an image string constant of reachable code, the program's or the
    runtime's);
  - by the image JSFunction as a constant (`image.builtinFunctions`);
  - by enumerating (only enumerable properties: none of the image's built-ins).
- Every built-in stays when:
  - a keyed load's key may be a string (`speculateWhole`'s `dynamicKeys`: `get_keyed` whose static key type is not a
    number);
  - or ObjectGetOwnPropertyDescriptor(s) is reachable.
- The other table slots run `PrunedBuiltin` (Abort 8: "a built-in function the build found unreachable was called"),
  so a wrong analysis stops loudly. mid's removeDeadFunctions then drops them and the code only they call. No mid
  change was needed.
- Function counts with everything kept → pruned (this branch's runtime: 411 on fib; the coordinator's 504 is
  CTK-JS-011's tree):
  - corpus: fib 411 → 206 (40 built-ins kept, 132 left out); arrays 424 → 229; maps 414 → 218; numbers 481 → 292;
    order 470 → 334 (76 kept);
  - every program that prunes: 204–334;
  - kept whole: coercions, conversions, forin, machine and strmethods (a keyed load with a string key), and indexed
    (reaches getOwnPropertyDescriptor);
  - kernels: closures 427 → 222, collatz 416 → 211, fib 413 → 208, gcd 414 → 209, loop 409 → 204, mandel 414 → 209,
    numstr 416 → 213, primes 416 → 211, series 411 → 206, startup 407 → 202, strbuild 418 → 215,
    strsearch 416 → 225, trycatch 418 → 214. json.js is not in this branch (CTK-JS-011's).
- Correctness:
  - native, every corpus program pruned: the 36 in whole.test.ts's list print node's output. The 6 others
    (boilerplates, construct, conversions, exceptions, literals, strings) print exactly what they print unpruned;
  - whole.test.ts: 38 of 38 pass (local, checks off);
  - `bench.ts check --builds ours,ours-wasm,ours-pgo,ours-pgo-wasm`: 52 of 52;
  - prune.test.ts (new, 3 tests).

### Fix 2: optimize once per program (commit 0ca7284)

- `engines.ts`'s runWhole optimized a fresh copy for mid and for Wasm. Native got the functions **unoptimized**: the
  backend (packages/backend `compileMid`) runs legalize, hoisting, the vectorizer, unrolling and retdup, never
  optimizeMid. So "the native path optimizes internally again" in the request is not the case; native tested code
  that the benchmarks' builds (which run optimizeMid first) do not ship.
- Now one optimizeMid per program (a WeakMap on the WholeProgram), and every engine takes a copy, native included.
  apps/wasm and the backend needed no option.

### Measurements

Laptop, `scripts/04-compile-time.ts` (ms; one run each; arrays with checks on ran beside other tests, noisy):

| program | checks | compileWhole all → pruned | optimizeMid all → pruned | mid | wasm | native (opt.) | before total → after total |
|---|---|---|---|---|---|---|---|
| fib | off | 1402 → 909 | 2188 → 1315 | 665 → 313 | 1654 → 832 | 2955 → 1774 | 12395 → 5143 |
| arrays | off | 881 → 965 | 2484 → 1393 | 419 → 197 | 1994 → 783 | 3435 → 1591 | 12898 → 4929 |
| strmethods (keeps all) | off | 753 → 947 | 1571 → 2075 | 319 → 380 | 1286 → 1458 | 3582 → 2966 | 8403 → 7826 |
| fib | on | 3745 → 2616 | 9854 → 4646 | 906 → 746 | 3217 → 1776 | 6029 → 3422 | 35655 → 13206 |

- "before total" is the old flow: compile, two optimizer runs, mid, Wasm, native unoptimized.
- "after total" is compile pruned, one optimizer run, the three engines on optimized functions.

uu, per test file (gate r3312 job j3313 before, r3329 job j3330 after; seconds; other work on the hosts differed):

| file | checks off | checks on |
|---|---|---|
| whole.test.ts | 892 → 515 | 1136 → 760 |
| guarded-right.test.ts (native; Wasm with checks) | 255 → 305 | 693 → 519 |
| guarded-wrong.test.ts | 483 → 441 | 1096 → 741 |
| guarded-bailouts.test.ts | 328 → 333 | 779 → 552 |

- The native-only files without checks pay one optimizer run they never had.
- The stress file (laptop, before): 905 s, "ℹ pass 92 ℹ fail 0 ℹ skipped 12". The after run was stopped: the user,
  "it's fine, no need for tests anymore".
- Gate r3329 (`test --base origin/main`, 0ca7284): PASS, 1129 items.
- Timings after, bling (`01-bling-bench-detached.sh … ctk-js-014-bling-after`): geometric mean against node:
  - ours 1.186 (before 1.177);
  - ours-wasm 1.766 (1.782);
  - ours-pgo 0.996;
  - ours-pgo-wasm 1.497.

## Step 10 — the pull request

- The user, verbatim: "it's fine, no need for tests anymore." and "diary and open PR". The stress run after the fixes
  was stopped. No narrowed checkpoint was run; the last verdict is gate r3329 (`test --base origin/main`, PASS, on
  0ca7284). This diary entry and the PR are the last steps.
- The ticket's gate configuration (`gate/46-profiles.ts`, suites js/profiles and js/guarded) was unlinked
  (`npm run gate -- unlink`: "removed .gate.d/46-profiles.local.ts"). Main does not need it: test/apps/js runs every
  test file of apps/js, per file and checks mode, since #56, and these suites ran a subset of those files.
  plans.json was regenerated without the link earlier and is main's.
- Not done:
  - the derived-pointer verifier after mid's optimizer (step 7);
  - escape analysis for closures;
  - x86-64 computing a checked op twice (step 7);
  - a remainder of a call's result stays fmod (step 8).
- The coordinator's brief said the coordinator opens PRs; the user asked for it directly.

## Playbook findings (continued)

10. A tier-1 suite that runs files the workspace suite already runs (here js/profiles, js/guarded) only orders them
    earlier. Since #56 runs files elastically, the playbook could say to use a selector (`CTK_JS_GUARDED_PROGRAMS`)
    rather than a second copy of the same files.
11. `grep … | head -40` on a test run whose programs print "Error" lines loses the summary (step 8). The playbook's
    tier-0 commands could write the log to a file and grep the `ℹ` lines from it.

## Step 11 — #57's review: two Codex findings

The coordinator: "your PR is open as #57. Codex left two findings on 5d1300f, and the user wants them fixed before #57
is merged. Fix both … each with a test that fails before and passes after, in its own commit. … Run only the affected
test files locally, both checks modes. No gate request."

- **P1, numbers.ts: a closed function as a stale profile's call target** (commit 4c2deff).
  - The problem: whole.ts skipped guarded calls to closed functions and emitted an unguarded `call_js`, but the type
    rule still gave the call the closed function's result type.
  - The fix: numberTypes drops closed targets from `guardedCallees` once `closed` is known, so the guarded calls and
    the typed results are the same set. whole.ts's own closed check goes.
  - The test (guards.test.ts): a captured program. `caller(str)` is trained, then the profile's target is rewritten
    to the closed `num`. Before the fix: "AssertionError: no guarded call to a closed function" (actual false). After:
    the call is typed `any` and the program prints node's output natively.
  - First try: the test's program had `function main()`, and translate failed with "TypeError: module already has a
    function 'main'" (the top-level code is `main`): renamed `run`.
- **P2, profile.ts: Proxy traps while recording** (commit 7ef340b).
  - The ign interpreter's values are host values, so a program's `new Proxy` is node's. The recorder's map path
    (ownKeys, isExtensible, descriptors, protoName's constructor descriptor), holder walk (hasOwnProperty,
    getPrototypeOf) and keyed bounds (an array proxy's length, hasOwnProperty) were traps.
  - The fix, with node:util `types.isProxy`:
    - a Proxy receiver makes the slot megamorphic;
    - the holder walk stops at a proxy ('unknown');
    - a Proxy prototype is named 'proxy';
    - keyed bounds skip proxies.
  - Call targets, constants, kinds and operands read no properties (WeakMap or Map lookups, typeof).
  - The test (profile.test.ts): a captured program with logging traps, ownKeys throwing, and a proxy as a
    prototype. Before the fix: "Got unwanted exception … InternalError: function ownKeys (never compiled) has no IR"
    (the recorder ran a trap node never ran). After: the recorded run prints node's output, and the proxies' sites
    list no receivers, holder or bounds.
  - First version of the test: its recorded output was '' because `{ out, profile: recordProfile(…) }` read `out`
    before the run; fixed in the test.
- Local runs, both checks modes:
  - guards.test.ts: 6 pass, 6 pass;
  - profile.test.ts: 13 pass, 13 pass;
  - interp.test.ts (records every corpus program): 89 pass, 89 pass.
