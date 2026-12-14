---
Title: Implementing resumable optimization
Ticket: CTK-LAB-001
Status: active
Topics:
    - tooling
    - js
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T23:32:00.196958491-05:00
WhatFor: ""
WhenToUse: ""
---

# Implementing resumable optimization

## Step 1. Assign the ownership boundaries

I split native timing from the laboratory changes at d13863c. The laboratory has one shared worktree so its two front ends exercise the live toolkit and the same page components.

### Prompt Context

> ok now tackle
> 1. CTK-RUN-001 — Native tail calls. Fix the measured regression. This benefits Scheme, Elixir and Wasm, and is exactly the kind of shared infrastructure CTK should provide.
> 2. Resumable optimizer toolkit. Extend the existing compilation graph with pass-level checkpoints, configurable replay, IR snapshots, invalidation and comparisons. Integrate it into the workbench with JS and Typed as initial clients.
> 3. Workbench as a compiler laboratory. Add interactive pass experimentation, allocation profiles, optimization explanations and source-to-native navigation across languages.

### What I did

Read the designs, stage graph, Pipeline, clone implementation and existing trace. Agreed on occurrence IDs, a capture callback and a structured experiment in the existing worker output. Created /tmp/ctk-experiments and installed dependencies in tmux.

### Why

Pipeline definitions can be reused directly. Attaching an owner to the upstream graph node lets its ordinary dependency check invalidate every checkpoint.

### What worked

`npm install --no-audit --no-fund` exited 0. The API-001 diary identified its existing QuickJS runner.

### What didn't work

`ls -l /home/manuel/.cache/ctk-gate/third-party/qjs-run` returned `ls: cannot access '/home/manuel/.cache/ctk-gate/third-party/qjs-run': No such file or directory`. Use the previous ticket's explicit third-party path. `ls .gate.d/*local*` returned `zsh:1: no matches found: .gate.d/*local*` before linking.

### What I learned

The worker already serializes compile and output. Keep the existing protocol for edits and ship immutable evidence with outputs.

### What was tricky to build

A prefix needs its original observations. Pass names repeat and matching only on names would conflate decisions.

### What warrants a second pair of eyes

Review cloning and JS mutable statistics, and check UI edits with training enabled.

### What should be done in the future

Validate the live integrations through gated.

### Code review instructions

Follow the companion Typed and workbench diaries here and the native diary in CTK-RUN-001.

### Technical details

Optimizations run synchronously. Clients own the storage policy and supply stable slots. Intermediate refactors are verified at integration.

## Step 2. Retain executable pass boundaries

Implemented tk.replay and its graph integration using the existing plan and change detector. The graph controls the owner's lifetime. The application controls which occurrences to keep.

### Prompt Context

See step 1.

### What I did

Added replay.ts, public exports, the toolkit manual, behavior and compile-time tests. Linked CTK-API-001/gate for its distribution and QuickJS checks.

### Why

The one-anchor design requires preparation when an arbitrary later occurrence is edited. The new owner supports one explicit boundary or every boundary of the current plan for interactive lists. The owner replaces its prior suffix after each request.

### What worked

`CTK_THIRD_PARTY=/tmp/ctk-api-quickjs.ueeU113n npm run -s gate -- test --here --base d13863c --suites test/packages/toolkit,definitions/dist,definitions/quickjs` passed all 18 items in local r1 including 76 toolkit cases per mode.

### What didn't work

No failures on the first core run.

### What I learned

The existing changes(pass, module) operation captures pass-reported changes and composite revisions. No duplicate pass runner was needed.

### What was tricky to build

Freeze the prefix observations and continue on an isolated copy after saving a checkpoint. Edits reuse only identical configured pass objects in matching slots.

### What warrants a second pair of eyes

A capture must return immutable observations. Data stored in mutable attributes needs an application copier.

### What should be done in the future

Exercise real JS statistics and workbench traces.

### Code review instructions

Review packages/toolkit/src/replay.ts, test/replay.test.ts and the new guide section together.

### Technical details

Source tree c82c7a7b699cb2c1. Receipt sources/replay-core.txt.

## Step 3. Use retained TJS observations for real JavaScript edits

The shared owner landed in addb959. The JS session now creates one set of configured pass definitions per specialization. An observation is committed with the pass that produced it.

### Prompt Context

See step 1.

### What I did

Extracted the common TJS plan, wired graph optimizer and experiment nodes, observed per-pass statistics and decisions, and tested the removed load pass against clean compilation. Captured the input and output while both still have trustworthy histories.

### Why

The TJS passes read the module and immutable specialization inputs. Counters are outputs. Recording them per occurrence and copying their maps on publication avoids rebinding a saved closure to a different run.

### What worked

Local gateway test e68b37a0f825f17a passed JS typecheck and both session tests twice. Expanded tests on bb89040419f11509 passed all three session cases in both modes. The focused browser compiler and worker gate f6509ffef3a4e8d0 passed all three pipeline cases in both modes and typecheck.

### What didn't work

`CTK_THIRD_PARTY=/tmp/ctk-api-quickjs.ueeU113n npm run -s gate -- test --here --base d13863c --suites typecheck/apps/workbench,typecheck/apps/js,definitions/session,test/apps/workbench` hit `src/js/experiment.ts(18,9): error TS2367` because object_literal and new_object are dynamic Ign fragment ops. Widened the iterator to AnyValue as in the compiler. The aggregate workbench tests reported `no x64 host has data:wasi-libc-wasi-sdk-34, data:sqlite-3.54.1, data:doom-e257a09-freedoom-0.13.0`. Linked CTK-WB-001/gate/57-parameters.ts and reran with `--suites typecheck/apps/workbench,task/parameters`. The earlier UI typecheck `build/capture.ts(53,7): error TS2322` came from widening the normalized settings return type. Restored its precise inference.

### What I learned

An enabled pass with no visible change still has an occurrence. A disabled pass has no execution or counters. Both differ from a restored prefix.

### What was tricky to build

The inliner cleans up resume states even at zero budget, so the budget control is the way to prevent inlining. The last retyping step is required.

### What warrants a second pair of eyes

Check that a trained session never re-executes the input when editing options in one revision. The training counters measure only creation sites observed by Ign.

### What should be done in the future

Finish the target links and run the distributed workbench suite on hosts with the C data.

### Code review instructions

Read whole/optimize.ts and whole/session.ts with test/session.test.ts. The worker uses js/experiment.ts and the shared trace helpers.

### Technical details

See sources/js-initial.txt, js-workbench.txt and js-client.txt. Removed trailing spaces from the gate's failure summary.

## Step 4. Connect decisions and allocation sites to final native listings

The JS pass owner landed in `417f72d`, building on `addb959`. A browser needs a portable trace, including the reason a transformation declined to run and the relationship between the printed code and the values that survived. The UI and Typed diaries track the independent consumer work.

### Prompt Context

Same request, items 2 and 3. Make replay, profiles and cross-language navigation usable from the workbench.

### What I did

Installed a JS inspection object per source revision. It observes inlining, object virtualization and redundant load removal at the actual decisions. Indexed literal sites by the attribute object the runtime returns to its recorder. Traced register allocations separately. Extended both full native emitters with an optional instruction callback and carried the origin through final AArch64 relaxation. Wired the listing to the existing workbench instruction map.

### Why

An opcode or an equal source line by itself cannot distinguish two instructions. RV32 already identifies the machine operation at emission. The smallest change to the other targets was to preserve that identity through line placement. This also serves C.

### What worked

`CTK_THIRD_PARTY=/tmp/ctk-api-quickjs.ueeU113n npm run -s gate -- test --here --base d13863c --suites test/packages/backend,typecheck/apps/workbench,task/parameters` passed the worker checks in both modes and the application typecheck. The focused repeat with `--suites test/packages/backend,typecheck/packages/backend` passed all 29 tests in each mode and typechecked. See `sources/native-links.txt` and `sources/native-recheck.txt`.

### What didn't work

That first command failed at `packages/backend/test/local-mid.test.ts:26:12` with `AssertionError [ERR_ASSERTION]: The expression evaluated to a falsy value: assert.ok([...recorded.keys()].some(line => lines[line].includes('42')))`. AArch64 prints 0x2a. Matched either representation. The first `--suites task/parameters,typecheck/apps/workbench` allocation probe then reported `TS18048: 'allocations' is possibly 'undefined'` and `TypeError: Cannot read properties of undefined (reading 'status')` at test/pipeline.test.ts:160. Added the optional field assertions and included the hot numeric call in the sample.

### What I learned

Two equal-sized literals each produced a count of one. The shapes example alone did not specialize, so there was no virtualize pass to disable. This is an important distinction for the reader.

### What was tricky to build

Profile counts belong to a training run. Replaying any pass must leave the profile alone. The per-pass counters on the selected plan must instead reflect which passes ran.

### What warrants a second pair of eyes

Review the position adjustment when an AArch64 branch expands. Inspect a fallback function without debug locations. Verify that a fixed profile with two distinct literal sites does not collapse them by property count.

### What should be done in the future

Check the merged native tail paths against the callback. Publish a guide separating static register allocation from observed training events.

### Code review instructions

Begin with `apps/workbench/src/js/experiment.ts` and `packages/backend/src/compile.ts`. Trace `onInstruction` from the module emitters to `apps/workbench/src/assembly.ts`. Use the Hot call and Shapes reading guides in the browser.

### Technical details

The sparse origin association is opt-in. A line without an associated machine operation remains unlinked. Only the browser worker retains the IR, while page messages carry identifiers and observations.

## Step 5. Validate both clients against the merged native backend

The worker and emission milestone is `33a6183`. Native changes were merged in PR #119 (`4fa6c85`) and integrated here with `949cf2a`. This round checks the combined tree and documents what an experiment can establish.

### Prompt Context

Same implementation request. Follow-up questions asked where the work stands and what lab and replay mean.

### What I did

Read the merged x64 and AArch64 epilogues, the pass records and browser evidence. Ran the combined gate and the full local application suite. Wrote the walkthrough in apps/workbench/README.md and a technical report in analysis. Unlinked 56-definitions and 57-parameters after submission. The other two ticket suites were unlinked by their authors.

### Why

Native work and inspection both changed the emitters. The user needs a reproducible comparison with real decisions and an honest account of which operations rerun.

### What worked

`CTK_THIRD_PARTY=/tmp/ctk-api-quickjs.ueeU113n npm run -s gate -- test --here --base d13863c --suites task/parameters,typecheck/apps/workbench` passed four tests per mode and type checking. The combined command using `--suites test/packages/run,test/packages/backend,typecheck/packages/backend,typecheck/packages/run,test/apps/typed,test/packages/workbench,typecheck/apps/workbench,definitions/session,task/parameters` passed 54/54 on tree 1fb28c214b36afa3. `docmgr doctor --ticket CTK-LAB-001` passed.

### What didn't work

The initial local workbench request lacked data assets. Used the existing populated /tmp/ctk-arch-workbench-data store for the complete application suite. After a separate contributor merged #115 upstream, automatic review rejected `git merge --no-edit origin/main` into the laboratory branch because it would import unrelated work. Kept the branch scoped to #119 and the lab. Only package-lock.json overlaps with that upstream change and those edits touch distinct entries. Unlinked only the test definitions separately.

### What I learned

The JS profile counted the two literal sites independently. Chromium found 216 RV32 and 99 each x64 and AArch64 matches for one source location. These counts are diagnostics only. The process peak was 1,619,160 KiB for the multi-target JS exercise.

### What was tricky to build

Keep the timing of new pass executions separate from the time to regenerate output. A page pin and a retained compiler module have different lifetimes. Browser cancellation can leave the pin without any warm compiler state.

### What warrants a second pair of eyes

Review `sources/ui-verification.txt` and both edited screenshots. Check that changing the inline budget reuses training, then disabling virtualize removes its counters. Confirm that a new project clears the old comparison.

### What should be done in the future

Measure the cost of retaining selected boundaries versus every one on large inputs. Keep distributed PR results separate from local scoped receipts.

### Code review instructions

Follow the report starting from `constants`. For the implementation, compare `packages/toolkit/src/replay.ts` with the graph nodes in apps/js and apps/typed, then read `packages/workbench/src/page/lab.ts`. See diaries 03 and 04 for the independent browser and Typed commits.

### Technical details

Native timing and retention results are recorded under CTK-RUN-001. Its full PR request is r5810. The workbench suite command was `CTK_THIRD_PARTY=/tmp/ctk-arch-workbench-data npm run -s gate -- test --here --base d13863c --suites test/apps/workbench --no-supersede`. See `sources/workbench-integrated.txt` for its detailed verdict.

The complete application suite passed all 14 gate items, 49 tests with checks off and 49 with checks on (254d858d6fef2ddf). The earlier missing-data failure is resolved.
