---
Title: Flow diary
Ticket: CTK-CL-016
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/bytecode.ts
      Note: Shared verifier and region identities
    - Path: repo://apps/common-lisp/src/world/native-flow.ts
      Note: Active slots, transfers, liveness and map validation
    - Path: repo://apps/common-lisp/test/native-flow.test.ts
      Note: Native flow and mutation cases
    - Path: repo://ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/scripts/20-flow-probe.mjs
      Note: Backward dataflow coverage probe
    - Path: repo://ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/scripts/21-activation-observer.mjs
      Note: Observed machine frames and protected activation transfers
    - Path: repo://ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/sources/29-flow-observations.txt
      Note: VM and native observer records on both hosts
ExternalSources: []
Summary: Control regions, active slots, liveness and resume verification for CTK-CL-016
LastUpdated: 2026-12-15T21:09:39.517548277-05:00
WhatFor: Review static execution facts before lowering Lisp to Mid.
WhenToUse: Use alongside the control representation section of the design guide.
---

# Flow diary

## Step 1 — Establish the analysis boundary

I started with the schedule and the actual activation driver in worktree `/tmp/ctk-cl-016-flow` at `a267fee`. The VM already computes the packet depth and identity of the control stack on every reachable instruction during verification. A separate invocation for the native stage can collect that information on demand.

### Prompt Context

**User prompt (verbatim)**

> ok, the goal is to create an industrial-grade lisp compiler. continue following the roadmap and for whatever tickets ahead of you Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
> As you then go trough the tickets and work (in parallel subagents or serially), before you start a ticket, make sure to flesh out the design document in full with all the gained new knowledge, and then start working on them, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> After each ticket is done,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>
> Do add some "retrospective" tickets in there that are used to assess and refactor and tighten up things and take a step back, to stay in line with building a powerful reusable toolkit, using common lisp as a pressure point to make the thing coherent, elegant, reusable, consistent, around a set of sound core components.
>
> Leverage the fact that we can so easily define IRs and compiler passes and different approaches to be bold and not hesitate to run experiments and try different avenues.
>
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation** Implement the flow analysis and map verifier for the first milestone of [CTK-CL-016](../design-doc/01-compiling-live-common-lisp-functions-through-mid-and-native-code.md). The coordinator owns the stage graph, layout, driver, publication and integrated qualification.

**Inferred user intent** Keep Common Lisp execution correct through a service or control transfer. Reuse the toolkit for generic graph analysis and retain language decisions in the application.

### What I did

- Read `bytecode.ts`, `machine.ts`, `native-abi.ts`, the graph and dataflow manual sections, the Gate working loop and test playbook. The design was refreshed at `95ae771`.
- Ran `npm install --offline --ignore-scripts` and `docmgr status --summary-only`. The installation added 40 packages without a tracked change. `docmgr doc add --ticket CTK-CL-016 --doc-type log --title 'Flow diary' --summary 'Control regions, active slots, liveness and resume verification for CTK-CL-016'` created log 03. Renamed it to 04 for independent integration.
- Added [a solver probe](../scripts/20-flow-probe.mjs) and [its Gate declaration](../gate/61-flow-probe.ts). Linked `58-native.ts` for later application tests and `61-flow-probe.ts` for the experiment with `npm run -s gate -- link`.

### Why

A single normal entry would be the simplest graph. But a verified continuation can be entered by a control record even when no ordinary successor points to it. I compared the solver's two coverage policies on a five-node graph with a branch, a backedge, a terminating use and a separate resume entry that leads to that use.

### What worked

`CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base a267fee --no-supersede --suites cl/flow-probe` in tmux passed one local x64 item on tree `3783dbd3f4a8d40f`. Node v24.18.0 loaded the toolkit sources. Local job `095718-j2` reported the following solver visits and sets at entry to each instruction.

```text
reachable 6 [[7,8],[7,8],[7,8],[8],[]]
all 7 [[7,8],[7,8],[7,8],[8],[8]]
```

### What didn't work

Sandboxed `npm run -s gate -- plan test --base a267fee --suites cl/flow-probe` exited 2. Gate stages a temporary index against the enclosing repository's object store, which requires access beyond the worktree. The approved equivalent succeeded with two architecture demands.

```text
gate: Command failed: git -C /tmp/ctk-cl-016-flow add -A
error: unable to create temporary file: Read-only file system
error: package-lock.json: failed to insert into database
error: unable to index file 'package-lock.json'
fatal: updating files failed
```

### What I learned

The standard union lattice handles the tagbody cycle and separate entry with `coverage: 'all'`. This coverage should apply only to the verified PCs. The schedule can also contain unreachable instructions that require immediate checks but no native state.

### What was tricky to build

`Machine.bind` fills an existing reserved function cell and creates a new slot for an ordinary lexical or boxed variable. A special binding belongs to the dynamic stack. Conflating those cases would corrupt restoration order. `Machine.unwind` can retain the target tagbody or pop a block. The normal cleanup path and a transfer share a pending control record.

### What warrants a second pair of eyes

Keeping active slots independently from computationally live slots is necessary for debugger visibility. Ordinary fallthrough and transfer destination declarations also need different treatment in the analysis.

### What should be done in the future

Expose successful verifier states to native compilation, derive the binding sets, then challenge the checker with damaged maps.

### Code review instructions

Read the [probe](../scripts/20-flow-probe.mjs) and the logged assertions above. Re-run with the ticket's `61-flow-probe.ts` linked. I unlinked it with `npm run -s gate -- unlink 61-flow-probe.local.ts` after the experiment.

### Technical details

The minimal caller is `nativeFlow(program)`. A compiler can compose `graph.node('flow', ['bytecode'], nativeFlow)`, then inspect `graph.stages().describe()` without solving anything. The builder owns dependency evaluation. The function producing flow maps has no mutable runtime state.

## Step 2 — Share the verifier and compute native roots

I implemented the internal analysis over the verified instruction schedule. The first tests exercised optional defaults, guarded calls and a nonlocal exit that reaches a lexical value only through cleanup. The initial local Gate passed. I sent the implementation commit to the coordinator and Mid author for integration while expanding coverage.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Preserve VM compilation cost and compile enough verified state for a native entry and every resumption.

**Inferred user intent** Keep semantics that are specific to Lisp close to the existing driver and apply the toolkit's solver directly.

**Commits** `330d0b4` — Probe backward liveness across Lisp loops and separate resume entries. `a431403` — Derive native Lisp resume entries and lexical liveness from verified packet flow.

### What I did

- Kept the public `verifyBytecode(program)` signature. It calls the shared `walkBytecode`. An internal visitor receives packet depths, opener identities and normal and implicit target edges. With no visitor the VM verifier allocates none of these additional program-point maps or successor arrays.
- Added `nativeFlow` and `verifyNativeFlow` to `src/world/native-flow.ts`. They read the existing `effect` classification and use the same per-function analysis. The check derives requirements from the schedule independently of the supplied candidate maps.
- Inspected the changed files, staged the three application paths explicitly and ran `git diff --cached --check`. Sent `a431403` to the integration and Mid worktrees.

### Why

The schedule already models normal and exceptional stack depths. A second implementation of optional arguments, protected packets and branch joins would need to evolve in lockstep. Keeping declarations separate from transfers preserves the distinction between a valid destination and a runtime edge. An ordinary bind can overwrite a previously dead value before any call transfers to such a destination.

### What worked

`npm run -s gate -- plan test --base a267fee --suites cl/native-application,typecheck/apps/common-lisp` listed one typecheck and both architecture variants of the native suite. In tmux, `CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base a267fee --no-supersede --suites cl/native-application,typecheck/apps/common-lisp` passed both local x64 items on `937f593284e0f58a`, with 3 tests per mode. See [the narrowed result](../sources/21-flow-initial.txt).

### What didn't work

No compiler or test failures on this initial tree. While looking up follow-up examples, `rg -n 'declare \(special|special.*mv|multiple-value-bind|tagbody|unwind-protect' apps/common-lisp/test/{bytecode,lexical,control,reader,world,machine,bindings}*.test.ts` gave `zsh:1: no matches found: apps/common-lisp/test/lexical*.test.ts`. `rg -n -i 'declare \(special' apps/common-lisp/test` located examples by source syntax.

### What I learned

The verifier's execution order is not ascending PC order. Every newly visited point has a predecessor in the traversal or is the entry. This permits immediate propagation of slot sequences, including restoring the opener's exact sequence at a leave. The resulting maps are emitted in PC order.

### What was tricky to build

Normal transfer to a branch target shares the input packet depth after consuming a test. An optional argument instead pushes an available packet only on the supplied edge. To keep the Mid authoring convention uniform, a two-way normal list always begins with the fallthrough and ends at the explicit target. Every service and guard is followed by a possible resume. The immediate nonlocal edge out of a protected call reaches its innermost cleanup. Any pending transfer that continues reaches an enclosing destination from the cleanup's resume.

### What warrants a second pair of eyes

Verify that every nonlocal edge corresponds to a reachable declaration and a compatible active-slot prefix. The compiler conservatively includes enclosing destinations at operations that can enter a handler, including an unbound lookup. A direct assignment kills a lexical value. A store through a captured cell uses the handle.

### What should be done in the future

Exercise shadowing, mixed special groups, recursive reservations, packet joins and control across multiple closures. Mutate individual facts while leaving the schedule unchanged and show the verifier catches each omission.

### Code review instructions

Start at `walkBytecode` in `bytecode.ts`. Compare `transfers`, `storage` and `analyze` with `Machine.unwind`, `Machine.bind` and `Machine.restore`. Read the two cases in `test/native-flow.test.ts` at `a431403`.

### Technical details

The solver bound is the number of verified PCs plus the number of edges times the number of binding identities in the program. After the initial visit each additional enqueue requires a newly observed binding at one successor. The lattice only grows. This avoids capping a legitimate large program at the solver's default visit count. Before publishing roots in active-slot order the analysis checks that every live identity has active storage.

## Step 3 — Verify malformed maps and remove the nonlocal edges experimentally

The full flow matrix passed. I then removed transfer edges from the solver's input while leaving successor reports intact. Three tests failed, including the one where the only remaining reference to a cons is in the cleanup. Restoring the edges gave a passing remote result on both hosts.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Validate lexical identities, activation layout and all transfer paths where the language-specific analysis matters.

**Inferred user intent** Corrupting a map should disprove the verifier's acceptance independently of any generated machine code.

**Commit** `1faed85` — Exercise native slot lifetime, transfer targets and corrupted flow maps.

### What I did

- Added shadowing with mixed special groups, PROGV and MULTIPLE-VALUE-BIND, direct versus indirect assignment, recursive LABELS and transitive capture. Control cases include GO, local and captured exits, nested cleanup, replacement of a pending transfer, a discard target and conditional initialization.
- Changed active, live, normal, nonlocal, depth, effect, PC, resume, membership and identity facts independently and checked rejection. A separate test alters an operand to read an out-of-scope binding and another damages an unreachable literal.
- Compared the full solver to one deliberate fault in the graph view. Restored `return [...point.normal, ...point.nonlocal]` and confirmed with `git diff --exit-code apps/common-lisp/src/world/native-flow.ts`.

### Why

Comparing a candidate with a freshly derived map detects a corrupted candidate. It cannot by itself demonstrate that the derivation includes a critical edge. Source-level assertions on known lexical demand give independent expectations.

### What worked

The same local command as Step 2 passed [12 tests in each checks mode](../sources/22-flow-matrix.txt) on x64 tree `912f8a3b7575ffa6`. After the deliberate fault and restoration I ran:

```sh
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base a267fee --no-supersede --suites cl/native-application,typecheck/apps/common-lisp
```

[Gate r7683](../sources/24-flow-remote.txt) passed all three items on `2536b5831aec1e91`. The Common Lisp typecheck ran on uu. Both uu and bling passed 12 tests per mode, consisting of the ABI test and the 11 flow cases. The reported job `j7685` on uu recorded 76.706 ms and 61.860 ms as the sums of the individual flow-case times with checks off and on. Whole native suite time including the other test and process startup was 1087.856 ms and 1019.706 ms respectively. These are Gate load observations. Compiler benchmarks require reserved CPUs. Gate reported server revision `b24aba9e4bbc` versus local tools revision `f00d4eacdefd`.

### What didn't work

With the intentional replacement `return [...point.normal]`, [the reduced test request](../sources/23-flow-fault.txt) failed on x64 tree `2d0bba4a529c712e`.

```sh
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base a267fee --no-supersede --suites cl/native-application
```

The checks-off process had nine passes and three failures. The command stops before checks-on after the first failure. These excerpts are from local job `3ba06e-j2`.

```text
test at apps/common-lisp/test/native-flow.test.ts:57:1
  AssertionError [ERR_ASSERTION]: Expected values to be strictly deep-equal:
    actual: [],
    expected: [ 0 ],

test at apps/common-lisp/test/native-flow.test.ts:145:1
  AssertionError [ERR_ASSERTION]: Expected values to be strictly deep-equal:
    actual: [ 2 ],
    expected: [ 0, 1, 2 ],

test at apps/common-lisp/test/native-flow.test.ts:220:1
  AssertionError [ERR_ASSERTION]: Missing expected exception.
    expected: /live map/,
```

### What I learned

The damaged solver still used the tagbody key at GO. It lost the value read on the next iteration and the block key needed for eventual exit. The checker also accepted a map missing the only cleanup use because it shared that damaged derivation.

### What was tricky to build

An active slot can be visible under a shadowing binding. The two IDs share their printed symbol and must retain their restoration order. Recursive cell binding preserves its original position. A per-name set or an extra append would both change the active list.

### What warrants a second pair of eyes

`verifyNativeFlow` deliberately uses the same derivation as the producer. Keep semantic checks that compare actual executions and known lexical sets independent of that derivation. Transfers to a captured destination in another frame must be represented at the suspended caller.

### What should be done in the future

Cross-check every observed machine operation with its static facts in both tiers. The coordinator integrated the work at `41024a4` including driver commit `9cf039d`. The coordinator handles the integrated checkpoint.

### Code review instructions

See [the mutation matrix](../../../../../../apps/common-lisp/test/native-flow.test.ts) and the three Gate results linked above. The `58-native.ts` suite grew after this work. Use the `1faed85` version to reproduce these exact cases.

### Technical details

To obtain the per-case test times I used `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r7683 cl/native-application@x64 --tail 65`. Neither timing a full application on the laptop nor invoking a direct test runner was necessary.

## Step 4 — Check actual activations and correct abandoned lexical targets

The coordinator supplied the integrated driver. I used it to check that each observed VM operation or generated service request had the packet depth, lexical order and predecessor that the static maps promised. The first thirteen programs passed both directly and through relocated files. A test I then added found a missing transfer caused by a lexical exit attempted from cleanup.

The bug was in the computed control graph. The VM signaled CONTROL-ERROR as expected. The service still retained the complete active lexical state. After the fix, all seventeen examples produced the expected values and all observed transfers agreed with the maps on both execution architectures.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Use the two implementations to test the analysis against actual dynamic behavior and inspect any missing edge.

**Inferred user intent** Record enough executable evidence that a new engineer can reproduce the finding and verify the repair.

**Commits** `79ee8a5` — Probe actual Lisp slots and packet depths at VM and native service boundaries. `2fd30a0` — Keep recovery targets live when cleanup uses an abandoned Lisp exit.

### What I did

The coordinator confirmed `41024a4` contained driver `9cf039d` and test commit `1faed85`. `git merge-base --is-ancestor 1faed85 41024a4` succeeded, then `git merge --ff-only 41024a4` advanced only my branch. A second `npm install --offline --ignore-scripts` reported the installation up to date. I kept the experiment in [the ticket](../scripts/21-activation-observer.mjs) and registered [a separate experiment suite](../gate/61-flow-observe.ts). This probe reads the internal machine step on its own session. No production observer hooks or public APIs were added for it.

First I verified that a single frame could be observed. The minimal form throws two values through a cleanup that changes its local slot. The VM reported 17 steps, the native tier reported seven service requests and both returned `8 17`. [Local Gate](../sources/25-flow-observe-probe.txt) passed on `72a6148ead1ef8a0` with job `31028c-j2`. The minimal version is in `79ee8a5`.

The expanded experiment prepares the four shipped Lisp library modules. A compiler session produces the files and closes before either target uses them. Each target starts in a fresh heap with stress collection and heap verification enabled. The test loads all four modules and evaluates each case from source, then loads its compiled version. This covers all five examples under `apps/common-lisp/examples/`, plus library functions, nested transfers, defaults, recursive calls, dynamic bindings, recovery and bounded arithmetic.

### Why

Comparing final results alone could miss a transfer used by the VM and absent from the compiler's liveness graph. The handler fixture targets exactly that case. Direct inspection at the common machine boundary is sufficient for the question. Adding an instruction-by-instruction tracing interface to generated code would change the protocol under study.

### What worked

I ran the following commands in the isolated worktree, using dedicated tmux sessions for test requests. The first application link was removed after r7683. The first command below links the observer. The third command restores the integrated application suite for the correction.

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/gate/61-flow-observe.ts
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 41024a4 --no-supersede --suites cl/flow-observe
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/gate/58-native.ts
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 41024a4 --no-supersede --suites cl/flow-observe,cl/native-application,typecheck/apps/common-lisp
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 41024a4 --no-supersede --suites cl/flow-observe,cl/native-application,typecheck/apps/common-lisp
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r7716 cl/flow-observe --tail 12
```

| Stage | Tree | Result |
|---|---|---|
| [Thirteen initial cases](../sources/26-flow-observe-local.txt) | `bb20d9633c96588e` | Local observer passed with 3,719 VM steps and 1,255 native requests. |
| [Corrected abandoned block](../sources/28-flow-fix.txt) | `a6e1a2b8afc5b439` | Local app typecheck and 27 tests per checks mode passed. The observer passed with 15 cases. |
| [Added abandoned GO and dynamic binding](../sources/29-flow-remote.txt) | `dbeb2e13591cbf83` | r7716 passed all five narrowed demands, including typecheck on uu, 27 checks in each mode on each host, and the observer on each host. |

### What didn't work

With the initial transfer rule, adding the `abandoned` fixture to the observer caused [this failure](../sources/27-flow-abandoned.txt). The exact failing command was `CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 41024a4 --no-supersede --suites cl/flow-observe`. The earliest mismatch came from the VM before native execution on tree `6971e9418e5253f6`. Local job `4f5fa5-j2` reported:

```text
Error: abandoned:0: missing transfer 0:23 -> 28
  [cause]: AssertionError [ERR_ASSERTION]: missing transfer 0:23 -> 28
```

Here is the relevant form, preserved in the experiment.

```lisp
(handler-bind ((control-error
                 (lambda (c) (declare (ignore c)) (throw :recover :caught))))
  (catch :recover
    (block outer
      (block inner
        (unwind-protect (return-from outer :bad)
          (return-from inner :wrong))))))
```

### What I learned

`Machine.target` deactivates intervening destinations before `Machine.unwind` runs the cleanup. The first RETURN-FROM targets OUTER. It abandons INNER. The request at PC 23 still has the lexical key for INNER and a pending control record. Searching for the key signals CONTROL-ERROR. The handler transfers to the enclosing CATCH and execution continues at PC 28. A declaration's lexical identity is insufficient to prove that its exit remains available.

### What was tricky to build

The handler can select a destination established inside the cleanup too. If the target search crosses a pending record, the static analysis must consider all available destinations starting at the original instruction. Selecting alternatives only outside the pending record misses exits created inside the cleanup. When the target is provably local before crossing a pending region, the next stop is the nearest intervening protect or the exact destination.

```text
on GO or RETURN-FROM
    look outwards until reaching a pending cleanup
    remember the first intervening protect
    if the matching key is found, use that protect or the exact destination
otherwise
    scan again from the request's own innermost active region
    add possible handler and transfer destinations
    stop after adding the first protect
```

The static regression uses a value overwritten on the ordinary path. Only recovery needs the old value. It covers both GO and RETURN-FROM. The dynamic GO variant verifies that the original cons remains present under forced collection.

### What warrants a second pair of eyes

A successful visit demonstrates compatibility of the runtime slot sequence and packet count with the graph. It does not prove all possible branches, all value contents or minimal liveness. The native test checks reachability from the reported entry through the stated number of direct operations, allowing both edges at a conditional. A successful entry kernel has its own check at DONE. The observer relies on the private name `Machine.step` at this revision. Its purpose is a reproducible ticket experiment.

### What should be done in the future

Keep the integrated checkpoint and full performance comparisons with the coordinator. This isolated request narrows the test event and establishes no release verdict.

### Code review instructions

Read `transfers` and the final case in `native-flow.test.ts`. Then inspect `checkRegion` and `observe` in [the activation experiment](../scripts/21-activation-observer.mjs). Compare the [raw per-host job records](../sources/29-flow-observations.txt).

### Technical details

The two hosts reported the same counts. Each tier encountered 102 compiled programs, 210 function bodies and 3,838 verified PCs. The bodies include closures that were defined but never called. The following rows aggregate observed boundaries, including repeats, over the four modules and both submission modes.

| Observation | VM | Native |
|---|---:|---:|
| Actual frame entries | 208 | 208 |
| Machine operations checked | 3,943 | 1,365 |
| Observed active slot occurrences | 16,015 | 4,570 |
| Computationally live slot occurrences | 11,167 | 2,852 |
| Packets at observed boundaries | 5,106 | 1,781 |
| Boundaries inside pending cleanup | 240 | 88 |

The native tier executed 2,562 direct operations, including 82 fast calls. It accepted two kernel guards and declined two. It executed zero VM instructions in these target sessions. Each tier recorded 66 non-ordinary transitions, comprising 10 from THROW, 14 from a suspended CALL, 26 from GO, eight from RETURN-FROM and eight from RESUME. Dynamic counts describe this corpus only. The lower number of observed native boundaries is not a speed measurement.

## Step 5 — Preserve cleanup demand if an observer interrupts a service

The native driver publishes the stopped operation, then calls an observer, then invokes the requested machine service. Inspecting that order identified one more case. The original analysis treated a frame operation such as SCOPE as incapable of transfer. It could still be interrupted by an observer failure before the operation ran.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** The coordinator confirmed observer failures belong to the service boundary. Preserve the nearest cleanup's inputs and continue to list debugger-visible locals separately.

**Inferred user intent** A diagnostic callback can trigger collection or throw. Established cleanup semantics must remain valid.

**Prior commit** `e9f97f8` — Check VM and native control transfers against flow maps under forced collection.

### What I did

- Added a test with an overwrite after several successful frame operations. The old slot is required only if an interrupted operation runs the cleanup before the overwrite. A second, unused local remains active for inspection throughout.
- Added a real native observer that forces collection and throws when entering a nested SCOPE. The cleanup publishes the original cons. The test checks the propagated error, one resume and the surviving pair after another collection.
- Introduced `withFailure` in `transfers`. It reads the pre-operation control stack. A local GO or RETURN-FROM can have both an exact lexical successor and an error successor if the lexical target is inside the protected expression.

### Why

Treating every service as an arbitrary Lisp call would also add unrelated tagbody entries and outer block exits. An observer throwing an ordinary host error first reaches the innermost established protect. A pending control is already running its cleanup, so the search skips it. The active list remains the source of debugger visibility.

### What didn't work

Before the fix, the following request passed the typecheck and 28 checks-off cases including the actual observer test, but failed the static assertion for SCOPE. The existing driver kept all active slots in the frame. The computational demand map lacked the failure edge. [Local result](../sources/29a-flow-host-before.txt) on `4c1a9fa964a849f5`, job `4808ba-j3`:

```sh
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 41024a4 --no-supersede --suites cl/native-application,typecheck/apps/common-lisp
```

```text
test at apps/common-lisp/test/native-flow.test.ts:294:1
  AssertionError [ERR_ASSERTION]: scope
    actual: false,
    expected: true,
```

### What worked

**Commit** `106ea75` — Retain active cleanup demand when a native Lisp observer interrupts service dispatch.

```sh
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 41024a4 --no-supersede --suites cl/flow-observe,cl/native-application,typecheck/apps/common-lisp
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r7729 cl/flow-observe --tail 12
```

[Gate r7729](../sources/29b-flow-host-remote.txt) on tree `ca0a1111916971f4` passed all five narrowed items. This includes 29 checks in each mode on both architectures, the app typecheck and both activation runs. The [per-host records](../sources/29b-flow-host-observations.txt) reproduce the totals from Step 4. I removed the worktree links with `npm run -s gate -- unlink 58-native.local.ts` and `npm run -s gate -- unlink 61-flow-observe.local.ts`.

### What I learned

The live interpreter test passed before and after the correction because the runtime already retains the active lexical sequence. Only the targeted dataflow assertion demonstrated the missing computational demand. That precision matters if a later optimizer uses these maps to reduce the copies it sends to scratch memory.

### What was tricky to build

A native request for PROTECT has yet to establish its record. A request for CLEANUP still has the protected record. A request for RESUME is already executing the pending cleanup. Looking at the record stack after the operation would point at the wrong cleanup for each of these cases. The tests include both a protect nested inside another one and an interrupted scope.

### What warrants a second pair of eyes

When a lexical transfer targets a block inside the protected expression, normal destination search does not cross that protect. Host failure at the service still invokes it. Check both the direct destination and the extra error edge in `withFailure`.

### What should be done in the future

The coordinator has the code and verdicts for the integrated checkpoint. `docmgr doctor --ticket CTK-CL-016 --stale-after 30` at this integration base listed one design-document warning, `[WARNING] missing_related_file — related file not found: repo://apps/common-lisp/src/world/numeric.ts`. I sent that finding to the guide's owner because the native backend replaced that file.

### Code review instructions

Look at the final two cases in `apps/common-lisp/test/native-flow.test.ts`. One tests the static roots for an otherwise dead value, the other exercises genuine native execution and collection. Use the linked scripts and commands above for both architectures.

### Technical details

The service entry map covers host failure at the original operation. Published fields belong to the frame before the callback. This test asserts one cleanup resume, the propagated message `observer stopped before scope` and the final value `(4 . 7)` after collection.
