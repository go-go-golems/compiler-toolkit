---
Title: Mid implementation diary
Ticket: CTK-MID-002
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://packages/backend/src/compile.ts
      Note: Required and optional native phases
    - Path: repo://packages/backend/test/local-mid.test.ts
      Note: Target preparation and clone isolation
    - Path: repo://packages/mid/src/opt/pipeline.ts
      Note: Fluent strategies and replay owner
    - Path: repo://packages/mid/test/opt.test.ts
      Note: Differential and instrument fixtures
    - Path: repo://ttmp/2026/12/14/CTK-MID-002--composable-mid-optimization-and-backend-preparation/scripts/02-cost.mjs
      Note: Measurement method
    - Path: repo://ttmp/2026/12/14/CTK-MID-002--composable-mid-optimization-and-backend-preparation/sources/mid-boundary-v1.jsonl
      Note: Native checksum and runtime evidence
    - Path: repo://ttmp/2026/12/14/CTK-MID-002--composable-mid-optimization-and-backend-preparation/sources/mid-boundary-v2.jsonl
      Note: Repeated copy and optimizer costs
    - Path: repo://ttmp/2026/12/14/CTK-MID-002--composable-mid-optimization-and-backend-preparation/sources/mid-census-v1.jsonl
      Note: Changed functions and one-at-a-time omission results
ExternalSources: []
Summary: Editable Mid strategies, replay, target preparation and client policy validation.
LastUpdated: 2026-12-14T12:06:11.327118156-05:00
WhatFor: Record implementation decisions, commits, failures and Gate evidence.
WhenToUse: When reviewing optimizer ownership or reproducing the performance experiments.
---

# Mid implementation diary

## Step 1 — Capture the ordering contract before editing it

The last clean commit was `207a9bd`. The optimizer has a module pass whose after-hook runs a sequence per callee. Instrumentation can skip the module pass altogether. Its fallback walks functions in declaration order. This distinction and conditional continuations both matter to a strategy editor.

### Prompt Context

**User request (verbatim)**

> Ok, impement, parallelize if you want, and have the agents commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

**Interpretation.** Implement CTK-MID-002 in the worktree `/tmp/ctk-arch-mid`. The languages worker owns the Elixir source and will consume this branch's public optimizer API.

**Intent.** Make optional Mid transforms editable and explainable without altering target obligations or granting new language assumptions.

### What I did

- Read the ticket design, repository rules, toolkit manual and design notes, Gate guide and feature playbook.
- Installed the workspaces with `npm install --offline --ignore-scripts --no-audit --no-fund`. It added 36 packages.
- Reviewed `packages/mid/src/opt/{pipeline,util,inline}.ts` and toolkit pass, instrument and replay code. A Node import probe under `--conditions=ctk-source` printed `function function function` for `tk.changes`, `tk.replay` and `tk.pipeline`.
- Extracted the existing inlined-loop fixture in `packages/mid/test/opt.test.ts`. The new test records enclosing actor, target, order and LICM outcome with `tk.instrument`. It uses the existing differential oracle for both choices.

### Why

Pass names repeat. Reconstructing the schedule from `OPT_PASSES` would erase the distinction between the entry GVN and the GVN that runs after LICM changes a function.

### What worked

The existing fixture pairs a changing loop with a straight-line callee. No additional runtime or interpreter harness was needed.

### What didn't work

`npm run -s gate -- plan test --base 207a9bd | head -16` initially failed at `git -C /tmp/ctk-arch-mid add -A` with `error: unable to create temporary file: Read-only file system` and `fatal: updating files failed`. Retrying with permission to write the shared Git metadata produced a two-item plan.

### What I learned

C authorizes memory UB and supplies linked global data. JS makes a separate decision to optimize after lowering. Wasm goes directly from validation and translation to the backend. Elixir inserts precise roots before optimization. These four choices belong to the respective frontends.

### What was tricky to build

A post-pass trace finishes cleanup before reporting completion of inline. A test that recorded only pass names would miss a change from callee-first to module order.

### What warrants a second pair of eyes

Check that toolkit instrument suppression still triggers fallback cleanup once for each function.

### What should be done in the future

Use the captured behavior to test strategy edits and replay, then isolate native preparation.

### Code review instructions

Read `inlineLoop` in `packages/mid/test/opt.test.ts`, then compare the expected parent paths to `inlineCalls` and `optimizeMid`.

### Technical details

The three calls exercise zero iterations, positive inputs and negative inputs. Machine bytes are unrestricted. The expected traces describe the optimizer scheduling contract only.

Gate via `npm run -s gate -- test --base 207a9bd --detach` and `npm run -s gate -- wait r6162` passed on tree `13257a73e7e79ba4`. Gate ran all 23 items. Mid reported 94 checks in each mode and a successful type check.
## Step 2 — Make one editable schedule executable and replayable

**Commit (baseline test)** `96b8287`. Gate confirms the same order under the rewritten implementation. The standard plan and the editor now share actual toolkit pass execution.

### Prompt Context

Same implementation request as Step 1. The coordinator relayed the additional direction to use fluent builders, build-time fragments, runtime callbacks and contextual documentation. A list of raw edit records would have prevented trusted callers from inserting real toolkit passes.

### What I did

- Built `midStrategy` around optional slot objects. It supports before, after, replace and disable, builds fragments with `use`, binds a validated numeric parameter with `configure` and records completion and skip events. Documentation and controls use toolkit facilities.
- Exported the existing `Documented` class as a value in `packages/toolkit/src/index.ts` for the builder. A minimal source import probe checked that a documented pass was an instance and that an integer parameter returned its default. It printed `true 1`. The coordinator covers shared toolkit validation and the manual.
- Reused `tk.changes` for conditional scheduling and `tk.replay` for the boundary between cleanup and function visits. Whole-program facts are copied into the owner. Global escapes are recomputed per working module.
- Added an editable example to `packages/mid/README.md` and differential, skip, documentation, validation, replay and trap cases in the existing Mid test harness.

### Why

A pipeline edit by pass name would remove multiple GVN occurrences. The Mid schedule needs a slot per occurrence, a predicate per continuation and an inline fallback. Analyses, rewrites, parameter validation and replay already exist in the toolkit.

### What worked

`npm run -s gate -- test --base 207a9bd --suites test/packages/mid,typecheck/packages/mid --detach` and `npm run -s gate -- wait r6184` passed on tree `fe21337c561051b6`. Gate ran 23 items, 98 tests per mode, and a successful type check. The late edit avoided the inline region and used one clone instead of the initial run's two. A zero ordinary inline limit preserved both calls in the test module.

### What didn't work

No failures in this targeted run. The suite filter left toolkit and downstream checks for the milestone run.

### What I learned

A false result from `tk.changes` alone cannot distinguish skipped work. The observer also uses the toolkit's after hook. The batch path avoids instrumentation when nobody asks for evidence.

### What was tricky to build

A continuation can contain multiple passes. An inserted child must read the original head's change flag, even after intervening children did nothing. The insertion logic preserves this grouping. A disabled head suppresses its children. A skipped inline invokes fallback cleanup regardless.

### What warrants a second pair of eyes

Custom passes are trusted to preserve linker facts. Captured mutable state in a custom prefix pass is invisible to pass identity comparison. Use `clear()` after changes to that state.

### What should be done in the future

Measure the retained boundary with actual compilation and target costs on uu. Keep native preparation independent of the strategy.

### Code review instructions

Start with `schedule`, `sequence`, `inlineRegion` and `functionRegion` in `packages/mid/src/opt/pipeline.ts`. Follow the same region objects into `midOptimizer` and check the edited/module isolation tests in `packages/mid/test/opt.test.ts`.

### Technical details

The IR owner retains one checkpoint. A late edit runs the whole function region. A changed inline parameter or cleanup operation invalidates the prefix. Changes to the input's tracked revision clear retained checkpoints. Changes to metadata or heap policy require a new owner.

## Step 3 — Isolate the target phases and declare each client's choice

The implementation moved target preparation into `nativePreparation`. This returns a toolkit pipeline, which can be inspected without compiling a program. The compiler constructs its own required pipeline on every invocation. Each target still operates on a private IR.

### Prompt Context

Same prompt as Step 1. The goal is to make actual pass choices available without losing memory permissions or required target behavior.

**Commit (code)** `0fd11f6` — `feat(mid): make the native pass schedule editable and replay inline cleanup`.

**Commit (code)** `a88dcbd` — `feat(backend): separate native preparation and route per-client Mid strategies`.

**Coordinated change** `bd8bec9` in the languages worktree includes the Elixir compiler graph, fresh roots and a custom strategy test.

### What I did

- Added `nativePreparation(opts)` in `packages/backend/src/compile.ts`. Each phase is a toolkit pipeline. Mandatory legalization and checked bounds insertion remain available with optimization off. The compiler verifies after each phase and reports both check phases together in its existing timing map. The x64 streaming route reuses baseline preparation.
- Kept C's specializer and collector preservation before the optimizer. Dead-function removal and root placement still follow it. C controls the linker facts.
- Updated JS tiering and whole-program preparation. The standard result can be shared. Custom strategies bypass the shared cache because builders and observer callbacks can change.
- Added explicit opt-in to the Wasm compiler after validation and translation. The default route still goes straight to the backend.
- Linked the ticket setup with `npm run -s gate -- link ttmp/2026/12/14/CTK-MID-002--composable-mid-optimization-and-backend-preparation/gate` for focused integration checks and the isolated timing family.

### Why

The native backend has a linear sequence after target selection, so toolkit pipelines express its full ordering. There is no need for another conditional scheduling layer. A mandatory pass must remain independent of optional Mid editing.

### What worked

`npm run -s gate -- wait r6208` passed all 25 items on tree `e2b8d74845eaaf85`. Backend tests passed in both modes with 32 each. Backend, C, JS and Wasm type checks and the new policy suite succeeded. The target test ran checked native preparation on private x64 and AArch64 clones, reversing the target order and checking that the source retained its pointer and no checks.

### What didn't work

- The first `npm run -s gate -- test --base 207a9bd --suites test/packages/backend,mid/policies,typecheck/apps/c,typecheck/apps/js,typecheck/apps/wasm,typecheck/packages/backend --detach` ended with `gate: uu unreachable: ssh: connect to host uu.local port 22: Connection timed out`. Repeating that command succeeded as `r6208`.
- `git diff --cached --check` previously warned `ttmp/2026/12/14/CTK-MID-002--composable-mid-optimization-and-backend-preparation/log/02-mid-implementation-diary.md:129: new blank line at EOF.` Appending this diary entry removed the trailing blank. Subsequent staged checks must be clean.
- A lookup of a potential program test with `rg 'program\(' packages/mid/test/program.test.ts -n` returned `rg: packages/mid/test/program.test.ts: IO error for operation on packages/mid/test/program.test.ts: No such file or directory (os error 2)`. Used the real builder example in `packages/backend/test/tail-plan.test.ts`.

### What I learned

The original JS Boolean and a new strategy had overlapping meaning. The follow-up removes the Boolean in JS and migrates the CLI and corpus caller. For C the two settings have distinct scope because the outer phase also removes unreachable functions. A search across `apps`, `tools` and `packages` found no other JS caller using that Boolean. The Workbench retains its own project setting.

### What was tricky to build

The old timing report used one `checks` key with two verified stages. The lap timer accumulates values by name, so both new stages can keep the original key.

### What warrants a second pair of eyes

Review `prepareWhole` ownership assumptions. Baseline and standard results are borrowed. Engines that mutate a program must clone its IR before preparation.

### What should be done in the future

Confirm combined frontend and backend correctness on the coordinator's integration checkpoint. Avoid scheduling a second copy of the large downstream suite.

### Code review instructions

Read the new test in `packages/backend/test/local-mid.test.ts`, then the two `mid-strategy.test.ts` files under JS and Wasm, and C's new `compile.test.ts` case. Compare `apps/elixir/src/mid/lower.ts` in the integration tree for the opposite root order.

### Technical details

The ticket's `gate/78-mid.ts` supplies `mid/policies` for a focused check of frontend choices. Its timing replacement only applies to a linked ticket worktree. Mid changes are qualified on the coordinator's full native integration plan.

**Follow-up validation.** `npm run -s gate -- test --base 207a9bd --suites mid/policies,typecheck/apps/js --detach` submitted `r6317`. The initial `npm run -s gate -- wait r6317` reported `gate: no forwarded socket from manuel@uu.local after 15 s:`. Repeating the wait command confirmed the policy suite and JS type check both passed on tree `7e74e5ae0ea8deb0`.

## Step 4 — Measure private copies, optimizer visits and native behavior

The first timing job passed all native checks. It also exposed noisy single-call compiler measurements. The follow-up uses the same fixtures with repeated optimizer calls, leaving the native measurements intact.

### Prompt Context

Same implementation request as Step 1. The goal is to separate edit latency, the cost of copying IR and the performance of generated programs.

**Commit (code)** `cadab8c` — `refactor(js): select Mid by strategy and remove the redundant optimizer switch`.

### What I did

- Added the isolated timing protocol to `gate/78-mid.ts`, `scripts/01-timing.sh` and `scripts/02-cost.mjs`. Reused `buildKernels`, `runHost` and `compileToSo`. A minimal Node probe with `--expose-gc` printed `function number function` for GC, heap-used bytes and the monotonic clock.
- Ran the measurement under tmux with `OUT=ttmp/2026/12/14/CTK-MID-002--composable-mid-optimization-and-backend-preparation/sources tools/bench/uu.sh mid-boundary-v1`. The ticket configuration uses the standard `tools/uu/timed.sh` slot reservation.
- Repeated the optimizer-only portion with `OUT=ttmp/2026/12/14/CTK-MID-002--composable-mid-optimization-and-backend-preparation/sources tools/bench/uu.sh mid-boundary-v2 --optimizer-only`.
- Added `scripts/03-summarize.mjs` to generate the two tables in the design guide from retained JSONL. It uses the benchmark package's median and spread calculation.
- Extended the original guide with a hands-on example, the implemented API, ownership rules, frontend choices and benchmark interpretation.

### Why

The first edit may be expensive because the owner seals a checkpoint. A late edit might recover that cost by avoiding callee traversal and cleanup. Measuring only the number of avoided visits would miss the cost of copying the whole module.

### What worked

Timing request `r6215` passed on uu, tree `306c22a9380e506a`, in 4 minutes 28 seconds. The program checksums matched Clang on all 27 rounds. Prefix reuse skipped 17 visits in ChaCha20, 14 in binary trees and 13 in SHA-256. Suppressing inline increased the median native duration of ChaCha20 from 731.59 to 2535.86 ms and of SHA-256 from 551.71 to 1405.13 ms.

### What didn't work

- `npm run -s gate -- explain r6215` briefly reported `gate: ssh to manuel@uu.local failed (exit 255): ssh: connect to host uu.local port 22: Connection timed out`. The original detached tmux client continued to wait and retrieved the results.
- The first timing job measured one optimizer call per round. Its spread exceeded the benchmark's 10 percent noisy threshold for most cells. The follow-up uses nine calls per round, the native driver's default. It rotates the order of the three modes.
- `git diff --check` reported `ttmp/2026/12/14/CTK-MID-002--composable-mid-optimization-and-backend-preparation/design-doc/01-making-mid-optimization-editable-without-changing-its-assumptions.md:292: new blank line at EOF.` while the new section was being drafted. Completing the measurement section removed that trailing blank.

### What I learned

The optimizer's elapsed time and target execution time can move in opposite directions. Removing inlining shortens some compiler runs and makes two of these programs substantially slower.

### What was tricky to build

The experiment must isolate Mid transforms from C's index-renumbering completion pass. It lowers once with the outer C phase disabled and supplies the same semantic facts as the compiler. It uses the replay result for native generation, without applying the dead-function removal phase that would mutate the shared module descriptor.

### What warrants a second pair of eyes

The heap delta after `clear()` is an estimate from two garbage collections. It includes VM noise. The count of retained IR values and clone calls is a more direct structural measurement.

### What should be done in the future

The coordinator owns the combined Gate checkpoint, including native correctness on both architectures, workload coverage and the separate toolkit checks.

### Code review instructions

Read section 8 of the design document. Run `node ttmp/2026/12/14/CTK-MID-002--composable-mid-optimization-and-backend-preparation/scripts/03-summarize.mjs` to regenerate its tables from saved results. Re-link the ticket setup before requesting a new timing run.

### Technical details

Three benchmark kernels cover scalar helper calls, recursion, and a load-heavy loop. Batch, fresh with observation, and replay process the same standard, late and early strategies. The source remains borrowed throughout. All timing artifacts are in the ticket's `sources` directory.

## Step 5 — Count useful work by occurrence and compare individual omissions

The coordinator relayed an additional request for evidence about passes that appear to leave no effect. A visit count and a count of recorded transformations answer different questions. I added a case-by-case comparison for independently lowered C and Clang-generated Wasm.

### Prompt Context

**User question as relayed by the coordinator**

> also i noticed that a lot of passes don't see to change anything on the IR that i've seen ... Are there ways for use to run that kind of benchmarks on a codebase, and then be able to specialize the compiler setup ...?

**Interpretation.** Measure how often each occurrence actually executes, reports a change, reports no change or is skipped. Then test one-at-a-time omissions for multiple clients and retain the evidence. Do not automatically modify defaults.

**Commit (measurement code)** `71b0220` — `bench(mid): capture replay costs and add per-slot C and Wasm ablations`.

### What I did

- Added `scripts/04-census.mjs` and `scripts/05-census-report.mjs` under this ticket. Standard and two named strategies each process the binary-trees and SHA-256 kernels through C and validated Wasm.
- A probe of `size --version` and `size -A /bin/true` found GNU size 2.42 and reported `.text` as a separate byte count. The benchmark uses `size -A` on its own compiled objects.
- Ran `OUT=ttmp/2026/12/14/CTK-MID-002--composable-mid-optimization-and-backend-preparation/sources tools/bench/uu.sh mid-census-v1 --census` through the linked timing setup. The coordinator owns the later addition of per-occurrence self time in the integrated API.

### Why

An unchanged result means the executed transform reported no change. A disabled or predicate-skipped occurrence was never evaluated. A benchmark needs separate denominators for these cases. Removing one occurrence can change subsequent opportunities in the pipeline.

### What worked

The linked timing setup accepted both additional jobs and preserved the raw execution records. The languages worker confirmed that Gate `r6201` passed all 80 Scheme, Elixir and Common Lisp items across the two hosts, including Elixir's strategy tests.

### What didn't work

`tail -5 ttmp/2026/12/14/CTK-MID-002--composable-mid-optimization-and-backend-preparation/sources/{repeat,census}.log` returned `tail: option used in invalid context -- 5`. Using `tail -n 5` on multiple files worked. `npm run -s gate -- explain r6348` reported `waiting for uu to quiet: 16 cores of other work running, at most 12 beside a timed run`. Both jobs remained in their original queue.

### What I learned

Promotion requires whole-program facts. The general Wasm optimizer receives none of these. An apparent no-op can also conceal preparatory CFG changes. For example, promotion creates preheaders before returning the count of promoted words.

### What was tricky to build

Instrumentation of pass outcomes must not bias the time being compared. The observed compilation generates the profile and the native output. The timing loop optimizes private, pre-cloned inputs without callbacks. It rotates the candidate order between calls.

### What warrants a second pair of eyes

The Clang-generated Wasm and C inputs are separate experiments. Clang's upstream optimization can alter the number and shape of functions. Compare each omitted occurrence to its own client's standard result.

### What should be done in the future

Validate proposed project strategies against held-out modules and the complete conformance plan. Include the native execution cost of the candidate bundle before changing a user's default.

### Code review instructions

Read section 9 and compare the source visits in `scripts/04-census.mjs` with `MidObservation.status`. The offline report is `node ttmp/2026/12/14/CTK-MID-002--composable-mid-optimization-and-backend-preparation/scripts/05-census-report.mjs`.

### Technical details

The experiment omits `function/promote` or `function/initial-gvn` individually. Each output runs through the checked SSA path and native host against a Clang reference. Reported time in this experiment covers only the Mid optimizer. A single native call is a checksum check.

**Timing receipts.** Gate `r6348` passed on `e8e5e633d066a930` in 15 minutes 57 seconds including queue time. The timed command took 13 seconds. It recorded 729 optimizer samples. The late edit reduced observed median time for each kernel and avoided 17, 14 and 13 visits. Fresh comparisons remained noisy. Sibling CPUs registered 8.7–16.9 percent busy time in the recorded state. The three retained boundaries held 432, 155 and 471 values respectively.

Gate `r6351` passed on `829512eebe1c2557` in 14 minutes 30 seconds including queue time. The timed command took 17 seconds. The standard strategies executed 160 visits, with 122 reporting no change. Another 133 conditional occurrences were skipped. Promotion reported zero changes across 17 visits and omitting it preserved all four text sizes. Entry GVN changed 12 of 17 functions. Removing it caused the later GVN after LICM to change `sha256` in the C client. Despite a larger IR in that variant, executable text shrank from 3,167 to 2,943 bytes. The equivalent Wasm edit produced larger executable text. All 12 native outputs matched Clang. All 12 compiler timings were noisy. The evidence supports further investigation of individual policies and does not establish a faster default.

**Closure.** `npm run -s gate -- unlink` removed the worktree-only setup. `docmgr doctor --ticket CTK-MID-002` passed. The five tasks are checked. The ticket remains active pending coordinated integration. The recorded trees predate the coordinator's addition of `selfMs` to `MidObservation`. Both measurements use the uninstrumented optimizer for the timing comparisons, apart from the explicit observation modes in the replay study.
