---
Title: 'Diary: pass instrumentation'
Ticket: CTK-027
Status: active
Topics:
    - toolkit
    - passes
    - instrumentation
    - provenance
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-07T13:38:55.401483407-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: pass instrumentation

## Step 1: The brief, the baseline, and tk.instrument in the toolkit

CTK-027 gives the toolkit one hook around every pass: `tk.instrument({ before, after }, f)`, scoped like the actor
(`withBy`), which observes and may skip a pass and never rewrites the IR. The worktree is
`compiler-toolkit-wt/instrument`, branch `ctk-027/instrument` from main 0f36cec (the workbench, PR #21, merged). I read
AGENTS.md (the toolkit's rules, Gates, Refactors), the design doc and tasks.md, the observe hooks of commit 579bcaa
(mid's `OptOptions.observe`, apps/c's `CompileOptions.observe`, the backends' `observe`, the Wasm emitter's), and the
workbench adapter (`apps/workbench/src/ctk.ts`) that uses them. Then I measured provenance as it is, and built the
toolkit half: `src/instrument.ts`, Pass and Lowering through it, `tk.ifChanged`, `tk.stage`, the six built-ins, tests,
types tests, the guide's new section 14.

### Prompt Context
**User prompt (verbatim):** "ok, add a new ticket for instrumentation" — and, for the work being scheduled: "ok,
schedule all these, i'm ging to run errands, you can work as you want, and merge PRs once you address their code
review comments." The question that led here: "how does the observe work? could we do like a middleware pattern? or
would that just be muddying the waters". (Relayed by the coordinating agent.)
**Assistant interpretation:** Build CTK-027 as the design says: tk.instrument plus built-ins (trace, time, verify,
skip, only, fuel) in packages/toolkit; mid's optimizer and ctk-c's lowering as toolkit passes/stages so provenance names
them; replace `optimizeSkip`/`optimizeFunctions`/`observe` with instruments (no shims); the workbench's trace on
instrumentation; measure that it costs nothing unused. Commit, don't push.
**Inferred user intent:** Make observing, timing, verifying and bisecting passes a toolkit feature every compiler gets,
instead of callbacks threaded by hand, and make lineage name the pass that made each value.
**Commit (code):** 2591d78 — "CTK-027: tk.instrument, tk.stage, tk.ifChanged and the built-in instruments in the toolkit"

### What I did
- `npm install` in the worktree (no node_modules; exit 0).
- The baseline: `scripts/01-provenance-histogram.ts` compiles a small loop ctk-c inlines into `main` and prints who
  the mid values' histories credit. At 0f36cec: `20 created by build`, `15 created by user`, `6 user: …`; every value
  of `main` is "created by build" (the lowering) or "created by user" (the optimizer), e.g.
  `%25 = i32.mul %24, %24, nsw=true  created by user` (/tmp/ctk027-prov-before.txt).
- `packages/toolkit/src/instrument.ts`: `step(name, kind, target, run, changed)` is the one place every step runs
  through. Without instruments it is `withBy(name, run)` after one `active.length` check. With them: build the event,
  call each `before` (outermost first, stopping at the first `false`), run under the actor, time it (inclusive `ms`,
  and `self` = minus nested steps), call each `after`. Hooks run with no instrument installed, so a verifier pass in
  `after` is no event.
- `Pass.applyTo` → `Pass._apply(target): boolean`, one step per function (kind `pass` or `rules`), one per module for
  `.module`; changed = the body's boolean or number (`changedBy`), else the revision. `Lowering.run` is a step of kind
  `lowering` (its new module in `e.result`). `tk.stage(name, f, target)` is a step of kind `stage` and pushes the
  actor; a stage graph's node is a stage step that does not push one.
- `tk.ifChanged(pass, then)` (the design's suggested combinator for "rerun gvn if licm changed").
- Built-ins: `trace({ fns, print, same })`, `time()`, `verify(check)`, `skip(names)`, `only([lo, hi] | pred)`,
  `fuel(n)`.
- `Module.fn` credits the running actor instead of always `build` (a function built inside a pass, lowering or stage
  is that actor's; outside any it is still `build`).
- Tests: `test/instrument.test.ts` (12), a types case in `test/types.test.ts`; guide section 14 "Instrumentation"
  (sections 14–18 renumbered to 15–19, and the README's and design.md's "section 17" links), the reference tables, a
  README section, a design decision in docs/design.md §5 (added, nothing rewritten).

### Why
- One call site: the toolkit already pushes the actor exactly where a pass starts and ends, so the hook goes there.
- Skipping a lowering or a stage would leave later steps without input, so an instrument that tries throws.
- `self` time is computed by the core (each step adds its `ms` to its parent's `inner`), so `time()` keeps no stack and
  a skip by a later instrument cannot unbalance one.

### What worked
- `npm test` in packages/toolkit: `ℹ tests 48 … pass 48 … fail 0` in both modes after the first round, 49 after the
  types case; `npm run test:dist`: `tests 49, pass 49, fail 0` twice; QuickJS
  (`QJS=/home/manuel/code/wesen/2026-12-04--gb-riscv32/.claude/worktrees/agent-a1293fe412b26d593/build/qjs/qjs-run npm run test:quickjs`):
  every file `passed N, failed 0` with checks off and on (instrument.test.ts: 12 and 12).

### What didn't work
- My first stage graph change pushed each node's name as the actor. examples.test.ts's example 14 then failed:
  `+   'mini    %i1 = add %6, %i       mini\n' + -   'mini    %i1 = add %6, %i\n'` — the design doc's documented trace
  changed. A node is now a step instruments see (`time` per stage) but not an actor (`stageStep(…, actor = false)`).
- Two of my own test expectations were wrong, not the code: `skip(['select'])` does not throw (skip only answers for
  passes; a lowering of that name runs), and peephole on `f` gives as many values, so a size print says "same".
- The diary path in a zsh variable assignment with a glob did not expand (`cat: 'ttmp/2026/12/07/CTK-027*/log/…': No
  such file or directory`); a `find /` I started to locate it ran into the 120 s timeout and I stopped it.

### What I learned
- `Fn.revision` and `Module.revision` already make "changed" cheap; the passes' own counts are still needed to keep
  mid's pipeline exactly as it is (licm may touch the IR and report 0).

### What was tricky to build
- The trace has to attribute changes the way a reader expects. An inliner (a module pass) changes a caller and then
  runs simplify on it inside itself; the trace's `before` of a nested step snapshots its target quietly and credits a
  change to the enclosing step. Outside any step, a first sight is `input` and a change is `user`'s, as in provenance.

### What warrants a second pair of eyes
- `Module.fn`'s actor change (`build` only outside any actor): every app's provenance output changes where functions are
  built inside passes or stages.
- The open questions of the design, decided: a fixpoint reports each round's passes as their own steps (trace sees
  each, time sums); analyses are not events (not needed yet).

### What should be done in the future
- N/A for this step.

### Code review instructions
- Start at `packages/toolkit/src/instrument.ts` (`step`), then `Pass._apply` in `src/pass.ts`; run
  `cd packages/toolkit && npm test`.

### Technical details
- Event: `{ name, kind: 'pass'|'rules'|'module'|'lowering'|'stage', target, depth, parent }`, completed for `after`
  with `{ changed, ms, self, result }`.

## Step 2: mid's optimizer, ctk-c, the backends and the workbench on instrumentation

With the toolkit half committed (2591d78), the users moved over, replacing the ad-hoc hooks directly (AGENTS.md
"Refactors": no shims). mid's `optimizeMid` is now a pipeline of toolkit passes (`tk.pass(name).run(…)`, the
conditional reruns as `tk.ifChanged`), so each change is credited to its pass; ctk-c's front-end stages, link and lowering
run under `tk.stage`, the dead-function removal and gc-roots as module passes; the backends' non-pass steps are stages
or passes; and the workbench's tracer is a pair of instruments (`tk.instruments.trace` plus a self-time aggregator).
`OptOptions.skip/functions/observe`, `CompileOptions.optimizeSkip/optimizeFunctions/observe`, `CompileObserver`, and
the backends' `observe` options are gone.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Steps 2–3 of the brief: mid and ctk-c as toolkit passes with provenance, then replace the
observe options; keep the workbench's trace, diff, lineage and smoke test working.
**Inferred user intent:** One mechanism instead of three, and a lineage view that names passes.
**Commit (code):** see the commit after this entry ("CTK-027: mid, ctk-c, the backends and the workbench on the toolkit's instruments").

### What I did
- `packages/mid/src/opt/pipeline.ts`: the passes as `tk.pass` values inside `optimizeMid` (they read `opts` when they
  run, since `opts.globals` is set after inlining); `cleanup = seq(simplify, ifChanged(tre, simplify))` runs inside
  `inline` (a module pass) on each caller; `perFunction = seq(gvn, ifChanged(licm, gvn), ifChanged(idiom, simplify),
  ifChanged(promote, seq(simplify, gvn)), ifChanged(unswitch, seq(simplify, gvn)), ifChanged(sr, gvn), simplify)` on
  each function in module order, as before. With `inline` skipped, each function still gets `cleanup` (as the old
  `skip: ['inline']` did): a flag set by inline's body tells. `OptOptions.skip`, `.functions`, `.observe` deleted;
  opt.test.ts's two `skip: ['inline']` cases use `tk.instrument(tk.instruments.skip(['inline']), …)`.
- A new mid test, "provenance: optimizeMid's changes name their passes": a loop calling a small callee, optimized; the
  module log of `f` names inline, simplify, gvn and licm and never `user`; a value's history has `licm: moved to entry`.
- apps/c `src/index.ts`: `tk.stage` for preprocess, parse, analyze, libc, link, lower (the stage returns the program's
  module, so a trace sees the functions after `lower`); `tk.pass('dead').module(…)`, `tk.pass('gcroots').module(…)`.
  `optimizerBisection(env)` now returns instruments: `CTK_OPT_SKIP` → skip, `CTK_OPT_FUNCS` → only, and a new
  `CTK_OPT_FUEL` → fuel. Its callers (cli.ts, realworld/build.ts, corpus/corpus.ts) compile under
  `tk.instrument(optimizerBisection(process.env), …)`. The CLI got `--time-passes` (report on stderr) and
  `--verify-each` (verifySSA + verifyMid after each changing step). docs/internals.md says so.
- packages/backend: `observe` removed from `compileMid`, `compileRv32Mid` and `emitModule`/`emitFunction`;
  `duplicateReturns` and RV32's `inlineCalls` run as module passes (`retdup`, `inline`); the RV32 legalization and
  both emitters run as stages (`legalize`, `allocate+emit`); the Wasm emitter's `prepare`, `reducible`, `split-edges`
  are stages on each function. The selections already were lowerings (`select-x64`, `select-a64`, `select-rv32`).
- apps/workbench `src/ctk.ts`: `Tracer(names, group, irOf)` gives `instruments()`: a timing instrument (self time per
  step, by group) and `tk.instruments.trace({ fns, print: printFunction, same: by text })`; `result()` maps the trace's
  steps to the page's `FnStep`s. Progress comes from a third instrument (`analyze`, `libc`, `link`, `lower`, `dead`).
  The selected machine IR for the lineage comes from the lowering's `after` (`e.result`). The trace test's backend
  stage is now `select-rv32` (the lowering's own name) instead of `select`.
- Task 7: Typed (`passes/pass.ts` wraps its passes as `tk.pass`), Q1 (rules and strategies as `tk.pass`, a `tk.graph`)
  and Tix (`tk.pass`, rules, `tk.seq`) already run as toolkit passes: instrumentation reaches them with no change.

### Why
- Keeping the per-function loop in module order (not `perFunction.applyTo(module)`, which would run gvn on every
  function before licm on any) keeps the pipeline exactly as it was, which is why the output is identical.
- The workbench's old tracer timed the gap between observe calls; self time per step is what the instruments give and
  it adds up to the whole.

### What worked
- `npm test` in packages/mid: `ℹ tests 56 … pass 56 … fail 0` (both modes). packages/backend: check, then
  `node --conditions=ctk-source --test --test-concurrency=2 test/*.test.ts`: `tests 10, pass 10, fail 0`. apps/c:
  `tsc` clean; compile, programs and gcroots tests: `tests 46, pass 46, fail 0`. apps/workbench: trace.test.ts
  `pass 9, fail 0`; `npm run build -- --full` then `node --conditions=ctk-source build/smoke.ts --skip sqlite,doom`:
  `smoke: all passed` (served and file://; "the trace has 26 steps").
- Same output: `scripts/03-compile-time-and-hash.ts sqlite doom` before (at 2591d78) and after: the Wasm hashes are
  identical (speedtest1 a36acc850db664e0, sqltest 4655a56701374b2c, doom 52718ef74528869b), and the mid text is
  identical once two process-global name counters are normalized (below).
- Provenance, `scripts/01-provenance-histogram.ts`: before `20 created by build, 15 created by user, 6 user: …`;
  after `20 created by lower, 14 created by inline, 4 simplify: …, 2 inline: …, 1 created by simplify` (no `user`, no
  `build`). E.g. `%18 = i32.const 0`: before `created by user; user: moved to entry`, after `created by inline;
  simplify: moved to entry`. The workbench's lineage (`scripts/04-workbench-lineage.ts loops main`): `created by
  lower`, `created by simplify`, `lower: moved to loop1` — before, every line said `created by build`.
- `ctk-c /tmp/ctk027-t.c --time-passes --verify-each` prints the table (libc 441 ms, link 25, lower 25, simplify 13 in 14
  runs, inline 5.1 self / 18.3 total, …); `CTK_OPT_SKIP=inline,gvn … --run` exits 29 as without.

### What didn't work
- The mid text hashes differed (`mid 46634aac30442afd` → `d55e65fb22fe755b` for speedtest1) though the Wasm did not. A
  diff of the JSON showed only names: global symbols' suffixes (`stderr.42915` vs `stderr.269107`, sema's process-global
  `symIds`) and, in sqltest, tre's peeled block names (`then1.p17` vs `then1.p7`, tre.ts's module-level `peeled`
  counter). Both count what the process compiled before (my baseline ran 3 rounds per program, the check 1), not
  this change. With both normalized the three programs' mid is identical. The script now normalizes the symbol suffixes.
- My first probe of sum_squares' lineage failed: `Error: sum_squares is not in the mid IR` — it is inlined everywhere
  and removed by `dead` (its last trace step); `main` has the lineage to show.

### What I learned
- The trace's attribution works for the inliner: `mid/inline*` is a step of `main` before `mid/simplify*`, the cleanup
  inline runs inside itself.

### What was tricky to build
- ctk-c's `lower` returns a `Lowered` (module description + IR), not a module; the stage returns `program.ir` (the
  program is assigned in the closure) so instruments see the module the stage made.

### What warrants a second pair of eyes
- `only([lo, hi])` now restricts every function pass, including the cleanup inside inline, where `CTK_OPT_FUNCS` used
  to restrict only the per-function passes. It is still a bisection of the functions, just a stricter one.
- The workbench's stage names for the backends are now the passes' own (`legalize-mid`, `hoist-constants`, …,
  `select-x64`) rather than the hand-picked ones of the observe calls.

### What should be done in the future
- tre's `peeled` and sema's `symIds` make names depend on what a process compiled before; harmless for correctness, but
  output hashes across processes need normalizing until they are per-module.

### Code review instructions
- `packages/mid/src/opt/pipeline.ts` (the pipeline), `apps/c/src/index.ts` (stages, `optimizerBisection`),
  `apps/workbench/src/ctk.ts` (`Tracer`). Run `npm test -w packages/mid`, `node --conditions=ctk-source --stack-size=4000
  --test apps/workbench/test/trace.test.ts`.

### Technical details
- Hash runs: /tmp/ctk027-base-time.txt (before), /tmp/ctk027-after-hash.txt (after); mid files in /tmp/ctk027-IVXFNf and
  /tmp/ctk027-RxAxUB.

## Step 3: The one gate on the final tree, the full smoke test, and timing on uu

The code is final at 1f2dcf6 (the scripts' commit c0be906 after it changes only ttmp/): no API or pass changes are to come, so the
gate I started is the PR's one gate. `npm run gate -- affected --base 0f36cec --dry-run` had shown that it selects
nearly everything (uu: 45 suites, bling: 5; mid and the toolkit reach every app), so I ran it once, detached on the
laptop (`setsid nohup npm run gate -- affected --base 0f36cec > /tmp/ctk027-gate.log`), uu run
`gate-instrument-20261207-190952-3ab4`. The coordinator relayed the user's "are we still overtesting?" while it ran:
the tree is final, so I let it run (their instruction for that case) and run nothing on top of it.

### Prompt Context
**User prompt (verbatim):** see Step 1; and, relayed while the gate ran: "are we overtesting again?", then "are we
still overtesting?" (with the coordinator's rule: package tests and the smoke test while working, one gate at the end).
**Assistant interpretation:** One gate on the final tree; no second full run; timing reported, not gated.
**Inferred user intent:** Keep uu free for the other agents' work.
**Commit (code):** N/A (no code change in this step).

### What I did
- Full smoke test on the laptop after `npm run build -- --full`: `node --conditions=ctk-source build/smoke.ts`:
  `smoke: all passed` — served and file://: hello, "the trace has 26 steps", x86-64 output 10911 lines, SQLite compiles
  (11105 ms, 1702 functions) and answers `42|xyz`, Doom compiles (6039 ms, 648 functions) and runs 20 frames
  (hash 3867676485).
- Timing: `scripts/05-uu-compile-time.sh 0f36cec 5` copies 0f36cec (git archive) and this worktree to uu
  (`~/ctk-uu/ctk027-base`, `ctk027-head`) and runs `scripts/03-compile-time-and-hash.ts sqlite doom --rounds 5` under
  `tools/uu/timed.sh` (the reserved CPU, the timing lock): base, head, head with `trace` (every function), head with
  `time`, then base and head again. Detached (`setsid nohup`) on uu; results in `~/ctk-uu/results/ctk027-*.txt`.

### What didn't work
- My first wait loop for the gate used `pgrep -f "tools/gate/gate.ts affected --base 0f36cec"`, which matches its own
  command line (the memory note warns about exactly this); I stopped it before it could spin and wait on the gate's
  PID (`kill -0 2334998`) instead.

### What worked
- The gate: `gate affected: PASS: 50 jobs on uu, bling, 113 records, 435302 passed, 9315 skipped; 31 min 59 s; tree
  e39cb8f53b1d (HEAD c0be906)` (run record `tools/gate/out/runs/instrument-20261207-190952-3ab4.json`). Among its lines:
  `test/packages/toolkit: checks-off 49, checks-on 49`, `test/packages/mid: checks-off 56, checks-on 56`,
  `test/packages/backend: checks-off 10, checks-on 10`, `test/apps/c: checks-off 212, checks-on 212`,
  `test/apps/workbench: checks-off 16, checks-on 16`, `test/apps/wasm: checks-off 255, checks-on 255` (bling 257),
  `spec/native: v1 18830, v2 52811` (uu and bling; native-checked and rt-native the same),
  `corpus/c-testsuite/native: native 219 (1 known failures)`, `corpus/torture/native: native 1518 (126 known failures)`,
  `libc-test/native: native 120`, `bench: … ctkc 13 …` (uu and bling), every `realworld` and `realworld-rt` rung
  (sqlite 4/ref 5, doom 8/ref 9, micropython 387, xz 20, zstd 14, lua 8, quickjs 8, …), `gb/cpu-test`, `gb/pie-test`,
  `gb/image-check` ok. Native only (57 interpreter and RV32-emulator suites not run, as the rule says).

## Step 4: What instrumentation costs (laptop, rough; uu queued)

The uu timing runs (Step 3) wait for the timing lock behind other agents' timed benchmark runs (p4c, p4cr), so I took
rough numbers on the laptop, idle once the gate was done: 0f36cec copied with `git archive` to /tmp/ctk027-base
(`npm ci` there), the same scripts in both trees, runs alternated base/head so drift hits both. Laptop numbers are
rough only (AGENTS.md: timing belongs on uu).

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** "instrumentation must cost nothing when unused"; measure SQLite or Doom compile time with
ctk-c, and the trace's overhead when on.
**Inferred user intent:** No regression in compile speed for everyone who doesn't instrument.
**Commit (code):** N/A (measurement; scripts 05 and 06 are in the ticket).

### What I did
- Whole compile, `scripts/03-compile-time-and-hash.ts` (4 rounds; median of rounds 2–4), alternating:

  | run | sqlite/sqltest | doom |
  |---|---|---|
  | base 0f36cec | 16227 ms | 6386 ms |
  | head | 13076 ms | 6733 ms |
  | base 0f36cec | 10718 ms | 5848 ms |
  | head | 13389 ms | 7194 ms |

  The same program differs by up to 50 % between two runs of one tree: the laptop cannot resolve a few percent.
- mid's optimizer alone, `scripts/06-optimizer-time.ts sqlite sqltest 7` (optimizeMid on clones of the -O0 mid, no
  front end), alternating: base median 7045 ms (min 6230), head 8424 (min 7389), base 6924 (min 6220), head 6414
  (min 6284). The second pair has head faster; the mins of the second pair are 1 % apart. No difference above the noise.
- Instruments on, Doom, head, `--instrument trace|time`, alternating twice: none 5851 / 5595 ms, `trace` of every
  function (14051 trace steps) 6223 / 6121 ms (+6 % / +9 %), `time` 5536 / 6190 ms (within the noise).
- Output: base and head give the same Wasm (sqltest 4655a56701374b2c, doom 52718ef74528869b) and the same mid
  (normalized sha 29dfaa7ba52f5492, 1c3a5a109f86e0be) in the same process sequence. The generated code is the same,
  so the benchmark kernels' run time cannot change; I did not rerun `tools/bench`.

### Why
- Unused, a step is one `active.length` check plus the actor push mid's passes did not do before (a push and a pop per
  pass per function: about 20,000 for SQLite). Nothing measurable is expected, and nothing measurable was seen.

### What didn't work
- The uu timing (`scripts/05-uu-compile-time.sh 0f36cec 5`) never got the timing lock: after 50 minutes its first
  `timed.sh` was still in `flock 9` behind seven other agents' timed runs (p4c-ia-a1, p4cr-p0, p4cr-p1, p4c-v4, p4c-p1,
  …). Its six runs would then have held the lock for about half an hour. With the user asking whether we overtest, I
  cancelled it (`kill -- -2760852`, my process group only) and removed `~/ctk-uu/ctk027-{base,head}` and
  `~/ctk-uu/results/ctk027-*`. The script stays in the ticket for when a precise number is wanted.

### What warrants a second pair of eyes
- The numbers above are the laptop's, rough. A precise "costs nothing unused" needs uu: `scripts/05-uu-compile-time.sh
  0f36cec 3` (or only base and head) when the timing queue is short.
