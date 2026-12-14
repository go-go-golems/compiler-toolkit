---
Title: Implementation diary
Ticket: CTK-NANOPASS-001
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/scheme/src/nanopass/languages.ts
      Note: Core grammar and scope verification
    - Path: repo://apps/scheme/src/nanopass/passes.ts
      Note: Sequence normalization and ordered reads
    - Path: repo://apps/scheme/src/nanopass/pipeline.ts
      Note: Named graph from expansion through L3
    - Path: repo://apps/scheme/test/chibi/whole.ts
      Note: Shared oracle
    - Path: repo://apps/scheme/test/nanopass.test.ts
      Note: Invariant failures and full corpus comparison
    - Path: repo://ttmp/2026/12/13/CTK-NANOPASS-001--nanopass-scheme-compilation/scripts/03-measure.mjs
      Note: Paired compiler and observer timings
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T21:01:45.830172196-05:00
WhatFor: ""
WhenToUse: ""
---

# Implementation diary

## Step 1 — Confirm the existing Scheme boundary

I isolated the experiment at `532e962` and reviewed the production pipeline against the design. The research question is whether independently checked grammar restrictions preserve all of the existing compiler’s observations, including those in programs that reify continuations.

### Prompt Context

**User prompt (verbatim)**

> then implement all 6 (in parallel i guess? in worktrees or so?), telling them to ccommit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill) and when finished,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation** This branch implements CTK-NANOPASS-001. The parent integrates the other studies and publishes the combined report.

**Inferred user intent** Validate the toolkit on the full compiler, with auditable intermediate representations and measured evidence.

### What I did

- Created `ctk-repro/nanopass` at `/tmp/ctk-repro-nanopass` with `git worktree add -b ctk-repro/nanopass /tmp/ctk-repro-nanopass 532e962`.
- Reviewed expansion, continuation transformation, lowering, the Chibi harness and the Gate policy.
- Created this diary using `docmgr doc add --ticket CTK-NANOPASS-001 --doc-type log --title 'Implementation diary'`.

### Why

Core already tracks declarations by object identity. Typed checks on this representation can enforce smaller languages without reparsing source or modifying the shared Mid backend.

### What worked

`npm install --offline --no-audit --no-fund` installed 32 packages after escalation. A public `node --conditions=ctk-source` probe with a constant graph input and a dependent stage returned 2 from input 1.

### What didn't work

The first `npm install --offline --no-audit --no-fund` failed with `Error: spawnSync /tmp/ctk-repro-nanopass/node_modules/esbuild/bin/esbuild EPERM` in the sandbox. Retrying the same command with the permission necessary for the install script succeeded.

### What I learned

`continuations.ts` computes the procedure captures of transformed expressions. Its roots have fixed addresses. A procedure verifier must recognize these references even without corresponding closure slots.

### What was tricky to build

The lowered Core form of a nonrecursive initializer group can encode both parallel and sequential source binding. Resolution gives each binding its own identity. The validator can follow the lowerer's established sequential visibility after checking each right hand side.

### What warrants a second pair of eyes

Inspect temporaries created for mutable reads and the handling of roots inside procedures.

### What should be done in the future

Implement the checked stages, compare both paths with the whole-file Chibi fixture and record structural metrics.

### Code review instructions

Read `src/core.ts` and `src/lower.ts` in the Scheme workspace beside the guide’s restrictions L0 through L3.

### Technical details

This branch starts at the parent design commit. All Gate plans and requests use `--base 532e962`. No validation verdict was requested during setup.

## Step 2 — Check each grammar and preserve operand evaluation

The new graph exposes the production Core and three restricted languages. A small structural probe now shows exactly where expressions and bindings grow. The host entry point and Mid lowerer are common to both routes.

### Prompt Context

See Step 1. The goal here is an inspectable implementation in the existing Scheme workspace.

### What I did

- Added a postorder traversal, scope and grammar verifiers, three transformations and a toolkit stage graph in `apps/scheme/src/nanopass/`.
- Factored the original execution path into `emit` and exposed `experiment` and `compileNanopass`.
- Used `node --conditions=ctk-source --input-type=module` with `experiment('(import (scheme base)) (let ((x 40)) ((lambda (y) (+ x y)) 2))')` and read the four stage results.

### Why

An input binding already has a unique object, owner and storage mode. Fresh temporaries reuse that structure and cannot be captured because they are introduced within a single expression. The copied binding array keeps earlier cached stages stable.

### What worked

The closure example retained 58 procedures at each stage. The verifier visited 1,824 expressions at L0 and L1, 1,912 at L2 and 3,408 at L3. Binding totals were 289, 289, 333 and 1,327 respectively.

### What didn't work

No error in the structural probe. This checkpoint has no Gate verdict yet.

### What I learned

Even this small example brings in enough library code that the number of administrative bindings is substantial. Mid operation counts must be recorded separately from Core size.

### What was tricky to build

The guide sketched nested singleton lets. I used one nonrecursive group in operand order. The existing lowerer evaluates the group sequentially and each initializer's introduced binding is fresh, so this preserves the same reads while avoiding added nesting proportional to call arity. Each synthetic binding and read has its own source location.

### What warrants a second pair of eyes

`verify` follows scope and inspects closure sites as well as bodies. A binding referenced by the correct numeric ID but the wrong object must fail.

### What should be done in the future

Add checks for illegal intermediate forms, mutable operator and argument reads, recursive groups and full Chibi behavior.

### Code review instructions

Start at `src/nanopass/pipeline.ts`. Follow `freeze` in `passes.ts` through the nonrecursive group emission in `src/lower.ts`.

### Technical details

L2 leaves atomic predicates unchanged. L3 names all operators and operands once, including an atomic cell read, so later writes cannot move ahead of earlier reads. The existing call fields `spread` and `small` survive reconstruction.

## Step 3 — Prepare differential tests and isolate a fixture error

The first implementation commit is `4c567b6`, “Scheme: add checked nanopasses between expansion and Mid lowering”. I gave the shared whole-file test a compiler parameter. The experimental and production routes now feed the same ordered reference checker in separate executions.

### Prompt Context

See Step 1. The parent requested structural metrics and independent whole-file observations on both architectures.

### What I did

- Added `apps/scheme/test/nanopass.test.ts` for all four grammar checks, binding identity, evaluation order, hygiene, recursion, rest arguments, continuations and the Chibi oracle.
- Added a Mid-value count to `test/chibi/whole.ts`, alongside its existing event, procedure and memory counts.
- Used `npm run -s gate -- plan test --base 532e962` and submitted `npm run -s gate -- test --base 532e962 --suites test/apps/scheme,typecheck/apps/scheme`.
- Prepared a ticket-local timing family based on the ELIXIR-002 replacement of `bench/timed`. The new scripts measure both paths inside the same reservation in opposite pair orders. Fresh processes isolate JIT state.

### Why

The plan listed 28 demands because changing the shared minimum affected the configuration read by other workspace typechecks. The Scheme implementation only affects the one application. The integration branch covers the final shared configuration.

### What worked

The plan selected both test architectures and x64 typechecking. `npm run -w tools/gate plans:update` reported 19 cases and 154 families without a fixture diff. `bash -n` and `node --check` accepted the two timing scripts. The public imports exposed the compiler and existing Chibi observer callback.

### What didn't work

The first sequence fixture was `(begin (begin 1 2) (if (not #t) 3 (cons 4 (cons 5 6))))`. Reading the expander showed it splices leading begins. A `node --conditions=ctk-source --input-type=module` probe calling `expand(read(source, 'language.scm'))` printed `begin [ 'literal', 'literal', 'if' ] undefined`. The case did not create the intended illegal L1 input. Moving the nested group to the predicate printed `if undefined [ 'begin', 'primitive' ]`.

I ran `npm run -s gate -- cancel r5574` before any job started. The result read `CANCELLED  test ctk-repro/nanopass (r5574) on tree 454e5f91a26c331b after 2:24: 25 items, 0 run, 0 shared, 0 already proven, 25 not run`. The local follow-up is `npm run -s gate -- test --here --base 532e962 --suites test/apps/scheme,typecheck/apps/scheme`.

### What I learned

Counting direct tests misses 18 generated Chibi section checks. The production minimum of 47 had fallen behind the 74 passing tests reported by CTK-SCHEME-005. The six added tests bring this to 80 per mode.

### What was tricky to build

A counterexample must reach the relevant stage in its intended shape. The three negative grammar checks now pass deliberately malformed inputs to their individual verifiers, including a nested sequence below expression level.

### What warrants a second pair of eyes

Confirm that introducing the callback preserves the same source digest check, virtual process settings and immediate decoding before subsequent mutations.

### What should be done in the future

Collect the final verdict, record actual stage counts and compare the timing measurements.

### Code review instructions

Inspect `test/nanopass.test.ts` beside `test/chibi/whole.ts`, then inspect the gate count and ticket scripts.

### Technical details

The timing experiment measures caller-visible compile time and separately the invocation including reference observation. Fixture generation, instance creation and structural accounting are outside those intervals.

## Step 4 — Observe the checked languages on the full program

Commit `bd4c984`, “Scheme: compare both compiler routes with Chibi and measure each checked language”, captures the compiler, tests and benchmark commands. The first complete dual-mode job is j5599 on bling. It passed all 80 workspace checks in each mode and retained the same per-stage counts as the local x64 observations.

### Prompt Context

See Step 1. Measure the cost of the added representation separately from runtime output and scheduling delays.

### What I did

- Submitted `npm run -s gate -- test --base 532e962 --suites test/apps/scheme,typecheck/apps/scheme` on the corrected tree `6ed9ad87ba8c37f1` as r5597. The same tree was committed as `bd4c984`.
- Collected the arm64 job using `npm run -s gate -- log r5597 test/apps/scheme@arm64 --tail 2000`. Saved the observations in `sources/chibi-results.txt` using `scripts/04-evidence.sh`.
- Confirmed the ticket family with `npm run -s gate -- link "$T/gate"`, `npm run -s gate -- timing --dry-run --label scheme-np-bd4c984` and `npm run -s gate -- unlink`, where T is the ticket directory.
- Linked the family again and submitted the independent timing request r5653 with `OUT="$T/sources" tools/bench/uu.sh scheme-np-bd4c984`. The timing client unlinks the family after collecting results.

### Why

Structural counts require no assumptions about CPU frequency or warmup. Test batch elapsed time includes competing work, tool startup and the observer. The separate reservation isolates both compilation and invocation under the official protocol.

### What worked

- Both routes reached 1,240 observations, 4,927 procedures and 173,798 Mid values. The instance’s linear memory occupied 8,388,608 bytes at the end. These are measured counts. No test requires a fixed number of Mid values or bytes.
- The arm64 node test processes reported the new test file in 20.3 s with toolkit checks off and 69.9 s with them on, including the six cases. The full-file Nanopass test itself took 12.45 s and 41.56 s respectively in those ordinary Gate runs.
- All new tests passed with checks off and on in local Gate job f7bfdc-j2. The full local workspace verdict and the dual-host verdict were still pending at this point.

### What didn't work

The original estimates varied widely. `npm run -s gate -- explain r5597` reported `waiting for memory on uu: 6.3 GiB predicted, 47.4 GiB of 50.2 GiB planned` and `waiting for 2.67 cores on bling`. The initial estimate of about two hours changed to ten minutes once jobs started. The first ad hoc count on the indented Gate output used the wrong columns and produced `node 0`. Summing the actual pass field by mode gave 80 each.

### What I learned

L0 and L1 each visit 50,996 expressions and retain 16,796 bindings, so this particular expanded program has no removable sequence overhead. L2 names 43 predicates. L3 adds 20,884 bound reads and 8,937 let groups. The total increase is 29,907 expression occurrences, about 58.65 percent. Direct helper references make the extra structure unnecessary in Mid.

### What was tricky to build

The two orderings of fresh, standalone processes balance which compiler runs first without relying on the other compiler's warmed JIT state. Each observation still decodes a live memory view. That work belongs to the invocation interval for both paths.

### What warrants a second pair of eyes

The added structure can affect compile latency and host allocation even when Mid value counts match. Compare timings only after examining their calibration file.

### What should be done in the future

Record remaining Gate results, calibrated timings and any limitations. The parent coordinates the integrated checkpoint.

### Code review instructions

Compare the two whole-file result lines in each mode in `sources/chibi-results.txt`. Follow `verifyWholeFile` for the event counter and `passes.ts` for how each extra let group arises.

### Technical details

The normalized route used all of the declared fixture. Neither the observation loop nor individual semantic cases dispatch back to direct compilation. Timing is a distinct measurement under the task `timing/scheme-np-bd4c984`.

## Step 5 — Confirm the independent x64 observation

Local Gate request r1 passed on tree `bf91b83362450172` after 13:50. This is the corrected test and compiler source before the later README and diary additions. The x64 and arm64 whole-file observations both agree with the pinned reference in both toolkit check modes.

### Prompt Context

See Step 1. The comparison is a record of behavior across architectures and modes.

### Evidence and commits

- `npm run -s gate -- test --here --base 532e962 --suites test/apps/scheme,typecheck/apps/scheme` passed 13 of 13 items, including 80 tests per mode and typechecking. Local job f7bfdc-j2 ran the new test file in batches of 89.0 s and 356.3 s. These durations reflect laptop contention and include independent reference checks. They are not benchmark timings.
- `bash "$T"/scripts/04-evidence.sh < /home/manuel/.cache/ctk-gate/gated/local-jobs/f7bfdc-j2/log` extracted the whole-file observations beside the arm64 output in `sources/chibi-results.txt`. Both modes printed the same expression and binding counts.

### Noteworthy decisions or failures

The largest local batch was the existing checks-on Chibi suite at 703.8 s, including its individual section runs. Its duration cannot be compared directly with the Nanopass test, which runs the whole file once alongside focused cases.

### Remaining requirements and next action

Shared r5597 is waiting for its x64 Scheme test job and r5653 is awaiting the calibrated timing slot. The parent will run the shared checkpoint.

## Step 6 — Reproduce the entire comparison on both shared hosts

Remote request r5597 passed on the same exact tree on both architectures. All 25 items ran. The elapsed time of 23:34 starts at submission and includes the queue.

### Prompt Context

See Step 1. The parent is responsible for the checkpoint on the combined work. My request exercises both architectures of the Scheme suite and the TypeScript check.

### What I did

- Committed the arm64 and independent x64 captures in `070285a`.
- Ran `npm run -s gate -- log r5597 test/apps/scheme@x64 --tail 2000` and piped the log through `bash "$T"/scripts/04-evidence.sh` for the corresponding uu evidence. I appended the Gate summary to `sources/chibi-results.txt`.

### Why

The two shared hosts exercise the same source and test set. Their results can reveal behavior specific to the supporting platform.

### What worked

Both compiled routes observed all 1,240 Chibi results in order on both hosts and in both modes. Scheme passed 80 tests per mode per host. The uu typecheck succeeded. The new test file ran in 35.0 s and 102.9 s on uu with checks off and on respectively. The corresponding bling times were 20.3 s and 69.9 s.

### What didn't work

No failure in r5597. The separate timing request r5653 is awaiting a reservation. At 19.4 minutes `npm run -s gate -- explain r5653` printed `waiting for uu to quiet: 16 cores of other work running, at most 12 beside a timed run`.

### What I learned

Changing the observation host did not change the recorded counts. Ordinary job durations depend on machine load, test selection and scheduling. They cannot isolate the cost of grammar verification.

### What was tricky to build

Each test file is a separate batch. Their completion order changes across hosts. The extraction script reads the test name from the batch header and tracks the check mode.

### What warrants a second pair of eyes

A passing observation is defined by the existing `judge` in `apps/scheme/test/chibi/survey.ts`. Review the pinned cases alongside its comparison rules when interpreting coverage.

### What should be done in the future

Collect the calibrated timings when the reserved group becomes available. Keep them separate from the Gate test durations.

### Code review instructions

Review the stage rows, both `events` lines per mode and the final verdict in `sources/chibi-results.txt`. Match the job identifiers with r5597.

### Technical details

The submitted code was `bd4c984`, tree `6ed9ad87ba8c37f1`. The Gate verdict named the configuration `a28daf91a2c2`. The compiler and tests were unchanged while this request ran.

## Step 7 — Exercise ordered effects and continuation re-entry

The previous matrix included individual mutations and a single transfer to a continuation. It did not exercise combinations of operator replacement, repeated operand effects, or the replay of a suffix after a saved continuation returns a second time.

### Prompt Context

**User prompts (verbatim)**

> don't skimp on proper implementations either, btw, we don't want to just do toy studies.

> could eac example benefit from more testing, how many shortcuts did you take / what do you know needs to still be addressed?

**Assistant interpretation** Identify the exact boundaries of the evidence and strengthen cases that can expose an incorrect change to evaluation order.

**Inferred user intent** Evaluate the experimental route against meaningful failures, preserving direct and independent comparisons.

### What I did

Commit `5fe6d7b` adds three tests in `apps/scheme/test/nanopass.test.ts`. Together these bring the Scheme count to 83 per mode. The coordinator owns the Gate count and the next integrated request.

- Generated all triples of a read, a direct write and a captured increment, with repetition. Each generated call first sets the shared cell to 1 in the operator. A direct write replaces the procedure in the operator’s cell before writing 8 to the data cell. The observable result is the sequence of three operand values and the final data cell.
- Held a reader and writer from one escaping factory while modifying a second independent activation and shadowing the original parameter. Both routes should report `(10 12 42 12 42 99)`.
- Saved a continuation in the middle argument of a call. Two transfers should keep the first argument’s effect count at one and increment the third argument’s count to three. The expected output is `(1 3 (1 12 3))`.

### Why

Three positions are the minimum for an effect between two reads. The three operations distinguish passive observation, replacing a mutable operator and changing a cell through a captured reference. The Cartesian product has 27 cases and includes repeated operations. The write value 8 lies above any value obtained by adding at most three to the initial 1, so an omitted write is visible.

### What worked

The direct and experimental compilers share a single comparison helper. Both must agree with a host state model for the generated calls, which also checks the final value at procedure entry. `git diff --cached --check` passed.

### What didn't work

The earlier r5597 verdict predates these cases. Its 80 per mode cannot be used as evidence for the additional tests.

### What I learned

Checking ordered observations on the full corpus still leaves a reason to write adversarial cases. A test with only a final result can miss duplicated effects in earlier argument positions.

### What was tricky to build

The continuation test counts effects independently on each side of the captured continuation. Two transfers distinguish reusable continuations from implementations that resume successfully once.

### What warrants a second pair of eyes

Left-to-right call evaluation is a property of this compiler. Scheme does not generally require that particular call order. Tests distinguish changes to CTK behavior. Each trial constructs closed code and observes Mid results, so a defect shared in expansion, lowering or the host may escape detection outside the expected observations.

### What should be done in the future

Exercise the experimental route on separate Wasm and native execution paths. Add independent outcomes for interacting exception handlers and dynamic extents. Measure peak memory to complement the existing expression, binding and emitted-value counts.

### Code review instructions

Review the three tests after the full Chibi test in `apps/scheme/test/nanopass.test.ts`. Follow `nameOperands` in `apps/scheme/src/nanopass/passes.ts` to see why even an atomic read of the operator must be saved.

### Technical details

The 27 cases run in one closed Scheme program to avoid 27 compiler startups per route. The integrated Gate trial will supply the runtime outcomes. The separate timing request uses only the unchanged Chibi fixture.

## Step 8 — Confirm the expanded gate count

The coordinator ran the expanded Scheme suite on the integrated tree. All 13 selected items ran and passed in 4:33 on local x64.

### Prompt Context

See the follow-up requests quoted in Step 7. My scope was the Scheme tests while the coordinator maintained the integrated Gate threshold.

### Evidence and commits

- `08b2f4f` recorded the three additional tests and their evidence limits.
- `npm run -s gate -- test --here --base 532e962 --suites test/apps/scheme,typecheck/apps/scheme` on `053911d93f0bb04b` passed 83 tests with checks off and 83 with checks on, plus typechecking. I extracted the summary from `/tmp/ctk-repro-integration-test-effects.txt` into `sources/chibi-results.txt`.

### Noteworthy decisions or failures

The coordinator’s integrated checkpoint is r5676. `npm run -s gate -- log r5676 test/apps/scheme@arm64 --tail 400` did not yield a final batch log at this stage. The timing request was still queued at 43.7 minutes despite the scheduler reporting a reservation.

### Remaining requirements and next action

Record the measurements when the timing client returns. The coordinator tracks remote integrated results in the parent ticket.

## Step 9 — Separate source-to-Mid time from observed execution

Request r5653 completed after 52:07, including the queue. The timed command ran for 83 seconds on CPU 15. Both compiler routes matched all observations in both pairs.

### Prompt Context

See Steps 1 and 7. The calibrated comparison makes it possible to distinguish the structural cost of the stages from elapsed compilation and execution time.

### What I did

- Linked `npm run -s gate -- link "$T/gate"`, submitted `OUT="$T/sources" tools/bench/uu.sh scheme-np-bd4c984` and verified that `npm run -s gate -- unlink` removed the worktree configuration.
- Stored the raw data in `sources/scheme-np-bd4c984.jsonl` and the calibration in `sources/scheme-np-bd4c984.state.txt`. Removed trailing whitespace in the state file for `git diff --check`.
- Updated the index with a table in acquisition order and the execution assumptions.

### Why

Each pair places a different implementation first. Two pairs are the smallest arrangement that balances order for both routes. Independent processes prevent one route from inheriting runtime warmup from the other.

### What worked

All four observations reported 1,240 events, 4,927 procedures, 173,798 Mid values and 8,388,608 bytes of final linear memory capacity. Both experimental runs reproduced the complete stage counts from r5597.

### What didn't work

The timings did not resolve a stable cost. The Nanopass compilation interval exceeded the direct interval by 724.0 ms in the first pair and was 245.0 ms shorter in the second. The observed execution intervals were 386.3 and 3,624.7 ms shorter respectively. Two pairs do not establish a reliable speed change.

### What I learned

The clock probe recorded 3,796 MHz before and 3,759 MHz after the run. Other logical CPUs sharing the L3 were 3.5–10.4 percent busy. The 12 charged cores of other jobs and measured interference are material to interpreting the intervals.

### What was tricky to build

The observer is part of the invocation. If the reference checks were moved outside the interval, values referring to mutable memory could be decoded differently. Keeping immediate decoding preserves exactly the existing reference comparison.

### What warrants a second pair of eyes

The observed execution measurements include reference comparisons. They cannot isolate VM execution or imply that more intermediate expressions necessarily speed up or slow down the program.

### What should be done in the future

For a performance decision, repeat on several independent reservations with less measured interference, compare distributions and record peak compiler memory.

### Code review instructions

Compare `scripts/02-measure.sh` and `scripts/03-measure.mjs` with the four JSON records. The calibration file uses the same stem. See the index for the interval boundaries.

### Technical details

Gate tree `8ec93cc969c9c614`, configuration `4bff205c7090`, timing job j5654, Node v24.18.0. The label `bd4c984+` predates the later adversarial tests. The timed compiler and whole-file reference harness are unchanged.
