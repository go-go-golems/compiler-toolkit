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
