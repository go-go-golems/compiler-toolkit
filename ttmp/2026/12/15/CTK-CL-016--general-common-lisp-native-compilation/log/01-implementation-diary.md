---
Title: Implementation diary
Ticket: CTK-CL-016
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Grow from the scalar pilot to a general backend with checked values, moving-heap roots, multiple values, dispatch and nonlocal transfers."
LastUpdated: 2026-12-15T10:05:23.290007688-05:00
WhatFor: "Grow from the scalar pilot to a general backend with checked values, moving-heap roots, multiple values, dispatch and nonlocal transfers."
WhenToUse: "Read before planning or changing this subsystem."
---

# Implementation diary

## Step 1 — Check the callback fixture and host interfaces before selecting the design

At the RET4 integration commit `0a88cf6` I opened an independent worktree for design measurements. This step adds ticket probes. The application and toolkit source are unchanged. The first task is to establish a reference for effects and to determine which native entry mechanisms actually work.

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

**Assistant interpretation** Revisit the general native compiler guide using the completed runtime and the evidence from the object review before implementing CL-016.

**Inferred user intent** Make compiler choices measurable and keep the semantics of closures, calls, control transfer and collection observable across implementations.

### What I did

I read the verified schedule in `bytecode.ts`, invocation and dynamic control in `machine.ts`, the initial guide and the Node native Run sources. `scripts/00-counter.mjs` inspects the already compiled stages of each top-level form. It compares the example to the required outcomes with forced collection. A separate run asks SBCL for the same values. `00-window.c` and `00-window.mjs` build and load a Node-API function with the installed Node headers and update a bounded subarray. `01-transport.mjs` generates two equivalent functions with `mid.program()` and links the module through `@go-go-golems/ctk-run/native`. The first entry receives scalar i64 arguments. The second uses constant i64 memory offsets. A fixture-specific Node addon invokes the actual array exports on a caller-owned buffer.

### Why

The retained closure changes the same cell across calls. The second invocation abandons the regular result path. The cleanups expose repeated work, and a live value crosses the callback. The host probe distinguishes the existing request protocol from the generated machine code and from the cost of dispatch between host and target.

### What worked

`npm install --offline --ignore-scripts` added 40 packages without a tracked change. The local scheduler passed all three initial cases on `0159650a347660db`. SBCL and CTK returned `(41 42)`, `(42 :STOP)` and `((42 41))`. The VM created one shared cell. The second invocation took 57 VM instructions after the preceding call, including the surrounding source form. The local Node v24.18.0 headers provided Node-API 10. The subarray moved from `0, 1` after the first call to `-2, -1` after the second and the outside words remained `-7, 42`. The same request on both hosts, `r7661`, passed 5/5 including SBCL on uu. The minimal linked module also passed locally on `26c98d5c5b6a7b35`.

### What didn't work

`ls ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/scripts/` returned `No such file or directory` on the fresh worktree because empty directories were absent from Git. I created gate, scripts and sources before writing the probes. `ls -td /home/manuel/.cache/ctk-gate/gated/local-jobs/* | head -1` reported `ls: write error: Broken pipe` after displaying the requested name. I checked the suite name and tree in its job log. No compiler or loader error in the local probes.

### What I learned

The generated descriptor has an array entry for each exported function. Its call ABI is already shared between AArch64 and x86-64. The runtime installation routine also installs signal handlers, reserves a memory and records pointers in process registries. A bounded synchronous call to a compiler-owned leaf function can avoid that global lifetime. The timing study will decide whether this narrower entry is useful.

### What was tricky to build

The C test knows its exact generated module and checks its ABI, arity and view length. Its temporary linkage is a controlled experiment. A production loader needs to validate its supported instruction subset and lifetime separately. A pointer to a subarray can only be used during the synchronous call.

### What warrants a second pair of eyes

The native loader and compiler must agree on the i64 representation and on which operations are legal when no runtime is installed. Read `packages/backend/src/abi.ts`, `packages/run/src/native/runtime.h`, and `scripts/01-transport.c` together.

### What should be done in the future

Measure the scalar pipe, scalar array entry and window entry under the timing scheduler. Use the observations to complete the intern guide. Upload that guide before starting the implementation.

### Code review instructions

Read the three local `sources/00-initial-*.log` files and `sources/01-transport-local.log`. The latter contains checksum observations only. The design file will name the selected mechanism and the failed alternatives.

### Technical details

```sh
git worktree add -b ctk-cl/016-preflight /tmp/ctk-cl-016-preflight 0a88cf6
cd /tmp/ctk-cl-016-preflight
npm install --offline --ignore-scripts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/gate/56-probes.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 235f3ad --no-supersede --suites cl/window-probe,cl/counter-vm,cl/counter-sbcl; npm run -s gate -- unlink 56-probes.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/gate/56-probes.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 235f3ad --no-supersede --suites cl/window-probe,cl/counter-vm,cl/counter-sbcl; npm run -s gate -- unlink 56-probes.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/gate/57-transport.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 235f3ad --no-supersede --suites cl/transport-probe; npm run -s gate -- unlink 57-transport.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/gate/57-transport.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 235f3ad --no-supersede --suites cl/transport-probe; npm run -s gate -- unlink 57-transport.local.ts
```

## Step 2 — Measure the call boundary and complete the pre-implementation guide

The two generated forms from `00b4957` passed both architectures. I replaced the preliminary child-host design with a measured fixed-memory entry for compiler-generated code, completed the implementation guide and uploaded the reading copy before any production work.

### Prompt Context

Continuing the request in Step 1.

### What I did

I compared scalar host calls, the existing array entry and generated loads and stores on a caller-owned scratch view. Six balanced orders used identical inputs and 4,864 calls per batch. I reran the entire timing after the concurrent RET4 requests finished. I read the source schedule in the job log, checked PCs 0 through 27 and described the required continuation and root ownership for each group. I checked prior numeric backend clients before deciding which tests need migration.

### Why

The preliminary plan allowed either growing the process protocol or testing a direct linker. The same CPU made the cost of process transitions measurable. The in-process caller must have a restricted domain and an independent module lifetime. RET4's class callback demonstrated the need to commit state before an unknown operation and reacquire any assumptions it can invalidate.

### What worked

`r7667` passed the native transport on x86-64 and AArch64. `r7672` on CPU 15 reported 16,910.89, 15,618.97 and 16,802.61 ns per call through the scalar host. The fixed memory form took 98.50, 97.08 and 100.68 ns for the same widths. The scalar array form took 103.01, 101.89 and 103.63 ns. All word and bounds checks passed. The in-process forms have similar crossing costs. A single fixed-memory signature supports the extent of a compiled frame. `docmgr doctor` passed. The guide had 7,332 words and 11 balanced examples. The upload reported `OK: uploaded CTK-CL-016 General native compilation after the runtime review.pdf -> /ai/2026/12/15/Compiler-Toolkit/Common-Lisp`.

### What didn't work

`r7670` passed, but the timing state recorded substantial use of neighboring CPUs, including 55.7% on CPU 30. I preserved it as a separate run. The repeat had zero other scheduler cores at its start and end and 0–0.7% observed utilization of adjacent CPUs. The first attempt to assemble the new guide in the orchestration tool failed before executing, with `SyntaxError: missing ) after argument list` in a quoted string replacement. I generated the text in sections and checked the written file. No production paths changed during this step.

### What I learned

The process call measures encoding, marshalling and the round trip. This experiment says little about total runtime with live packets, guards and debugger state. We need independent end-to-end measurements and throughput counters before deciding where generation pays.

### What was tricky to build

The fixture uses exactly two known functions and links them at build time. It can prove the array entry convention without solving arbitrary native module ownership. Production work still has to validate the permitted Mid operations, manage module handles and close them independently.

### What warrants a second pair of eyes

Review platform support and ownership at the loader boundary. Compare the effect table to the source switch in `bytecode.ts` and the expected request timing to `Machine.drive`. Check the counts of a multiple-value packet before attempting an optimization.

### What should be done in the future

Implement the site analysis, loader and lowering in independent worktrees. The coordinator owns the shared contract, application builder, machine integration, cumulative Gate verdict and report.

### Code review instructions

Read `design-doc/01-compiling-live-common-lisp-functions-through-mid-and-native-code.md`, `sources/01-transport-repeat.csv` and the two CPU state files. Recompute with `scripts/01-compare.py`. The ticket's design worktree is `/tmp/ctk-cl-016-preflight`. Its base is the RET4 production commit. Future verification compares to `e888dc4`, the final docmgr closure commit.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/gate/94-transport-timing.ts && PATH="/tmp/ctk-cl-016-preflight/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-cl-016-preflight/ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/sources tools/bench/uu.sh cl16-transport; npm run -s gate -- unlink 94-transport-timing.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/gate/94-transport-timing.ts && PATH="/tmp/ctk-cl-016-preflight/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-cl-016-preflight/ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/sources tools/bench/uu.sh cl16-transport-repeat; npm run -s gate -- unlink 94-transport-timing.local.ts
python3 ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/scripts/01-compare.py cl16-transport-repeat > ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/sources/01-transport-repeat.csv
docmgr doctor --ticket CTK-CL-016 --stale-after 30
cd /home/manuel/code/wesen/go-go-golems/compiler-toolkit
remarquee upload bundle /tmp/ctk-cl-016-preflight/ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/design-doc/01-compiling-live-common-lisp-functions-through-mid-and-native-code.md --name "CTK-CL-016 General native compilation after the runtime review" --remote-dir "/ai/2026/12/15/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
```

## Step 3 — Define the application boundary and publish a complete packet

I coordinated the flow analysis, Mid emitter and Run loader through a typed contract, then implemented the transient frame layout and the transfer of values at a machine request. Commit `a267fee` records the contract and first Gate fixture after merging preflight at `0c908f6`.

### Prompt Context

Continuing the request in Step 1.

### What I did

I added a resolved global callee hint in `bytecode.ts`. The original callable stays on the packet stack. I classified instructions in `native-abi.ts`, defined the two directions of the call in `backend.ts` and built the projection in `native-frame.ts`. Each packet depth has its own width. Direct writes identify themselves with one bit. The activation owns all opaque packet tails.

### Why

A service can call back into the same linked unit and collect garbage. Reuse of a single temporary buffer is sound only once all the live words have a traced owner. Caller-provided multiple values have no static length bound.

### What worked

Local Gate `3b22f285052c392c` passed type checking and the resolved-operation fixture in both modes. Tree `7ace6882f3f07913` passed type checking and all three tests per mode. The example uses widths 1, 3, 1, 1 and preserves an existing five-word packet by identity. A seeded nonzero scratch buffer exposed stale flags in the test design. Negative tests reject direct exits, an uninitialized write, a nonexistent heap handle and an excessive count.

### What didn't work

No failed commands in this step.

### What I learned

The number of packet positions comes from reachable verifier depths. Static widths come from VALUES at its destination, even when that operation consumes other packets. A supplied NIL needs a separate flag.

### What was tricky to build

Debugger-visible active bindings must all be published. Their activation order determines the restoration order when leaving a scope. The statistics count actual supplied and transferred Lisp words and omit metadata.

### What warrants a second pair of eyes

A callee hint must only follow a resolved global function expression. The three collaborators own independent flow, Run and Mid files and diaries under this same ticket.

### What should be done in the future

Connect the unit owner and driver, then compare generated control with live bytecode execution and SBCL.

### Code review instructions

Read `native-abi.ts`, `native-frame.ts` and `test/native-frame.test.ts`. The synthetic fixture describes one interval and deliberately supplies its own control facts. The flow verifier is tested independently.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/gate/58-native.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base e888dc4 --no-supersede --suites cl/native-application,typecheck/apps/common-lisp; npm run -s gate -- unlink 58-native.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/gate/58-native.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base e888dc4 --no-supersede --suites cl/native-application,typecheck/apps/common-lisp; npm run -s gate -- unlink 58-native.local.ts
```

## Step 4 — Link every function and resume the same machine across targets

The first integrated implementation now executes the top-level function, general definitions and guarded arithmetic through the same generated entry convention. The machine remains responsible for operations that can allocate Lisp objects, affect the dynamic environment or call back into a live computation.

### Prompt Context

Continuing the request in Step 1.

### What I did

I merged the flow analysis (`5675a2d`), Run window (`9de4855`) and Mid emitter (`5929e35`). I replaced the old numeric interface with `native(link)`, a graph extension backed by `native-sites.ts` and `native-frame.ts`. The graph snapshots plan selection, the executable snapshots observation, and `Session.use()` reselects the VM for later units. I updated RET2's grid, the CL-015 bytecode assertion and the original arithmetic integration tests. I retained a small Wasm test linker for independent execution of the same Mid programs.

### Why

Falling back at function entry cannot represent mixed control, a failed guard after effects or a callee returning a dynamic packet. The producer and consumer each need a precise machine boundary.

### What worked

Gate tree `92cc0611f7fa570f` passed Common Lisp type checking and 17 focused tests per mode on x86-64. It ran native code and Wasm, exercised redefinition and old callers, collected discarded modules and checked malformed guards, stale slots and a failed target after an observable write. The Step 3 frame commit was `582bbd1`.

### What didn't work

No failures in the integrated Gate request. During source navigation, `rg -n 'export (function|const) .*\\b' packages/run/src/web.ts` yielded `No such file or directory`, `fd -t f 'native|kernel' /tmp/ctk-cl-016-mid/apps/common-lisp/src/world` yielded `zsh:1: command not found: fd`. `rg --files` located `packages/run/src/run/web.ts` and the new files. Searches using `.gate.d/*workspace*`, `apps/common-lisp/test/*{class,slot}*.ts` and `.gate.d/*local*` also hit zsh's no-match check. I used directory searches instead.

### What I learned

The entry frame can be created before the executable exists. Retaining the unit itself on that frame lets linking happen after pool publication. Guards for the current primitive and the evaluated callable can then run at the actual operation.

### What was tricky to build

An observer can force collection. Before observation the machine publishes the service's PC, all packet contents and every new lexical slot. Statistics and events contain numbers, operation names and detached source locations. A throwing request unwinds through existing controls, with no retry.

### What warrants a second pair of eyes

Check that `Machine.drive` handles exactly one service and that bytecode counters remain independent. Review the scratch view lifetime in Run and the literal pool and callable roots in `machine.ts`.

### What should be done in the future

Exercise mixed continuations, relocation, object dispatch, restarts, high-cardinality returns and the generated grid on both architectures. Measure the costs of the policies on real programs.

### Code review instructions

Start with `src/world/backend.ts` and `native.ts`. Read the failure and release tests in `test/numeric.test.ts` and the damaged schedule tests in `test/native-sites.test.ts`. `sources/cl16-combined.log` contains both mode results.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/gate/58-native.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base e888dc4 --no-supersede --suites cl/native-application,typecheck/apps/common-lisp; npm run -s gate -- unlink 58-native.local.ts
```

## Step 5 — Compare compiled calls, source, relocated definitions and independent arithmetic

The live driver landed in `9cf039d`. The mixed call tests and program comparisons exercise it under direct evaluation, file relocation, forced collection, primitive replacement and debugger stops. I recorded which paths the generated code actually took.

### Prompt Context

Continuing the request in Step 1.

### What I did

I incorporated `1faed85` at `41024a4`, `40f16ed` and `1bf183b` through `e3059ac` and the pending-cleanup correction at `88b624c`. I wrote `native-machine.test.ts`, replaced the old backend walkthrough and added a generated-code workload to `scripts/40-program.lisp` and `40-qualify.mjs`. The parser constructs lists from parenthesized decimal expressions before a separate walk. The generic visitor runs :AROUND methods on cons and integer nodes. The four holdouts combine big integers with ratios, GO with cleanup, unsigned vectors and default parameters.

### Why

Source agreement can hide a silent return to the VM. The no-specialization test requires zero new VM instructions and the other tests check native entries, actual requests and transferred values. The long result packet crosses compiled and VM code while collection is forced.

### What worked

`r7687` passed 4/4. Each of nine configurations matched SBCL on 3,600 answers. Each of the eight compiled configurations recorded 625 proved hits and 2,975 rejected interval guards. Local `b229501e0b16ec52` passed 33 tests per mode. `r7702` passed 3/3 with 40 checksums and three parser failures under each policy, plus the 40 SBCL answers. `r7706` passed 3/3 including 37 tests in both modes on both CPUs. In the workload, general and combined execution both entered 2,375 functions. Requests fell from 26,108 to 23,479. Combined execution had 2,519 inline successes, 110 misses and 22 successful and 22 rejected entry kernels. Baseline, standard and Wasm had identical dynamic counts.

### What didn't work

The independent activation observer uncovered `missing transfer 0:23 -> 28` in the flow worktree. An invalid lexical return during pending cleanup can signal CONTROL-ERROR and a handler can take an enclosing CATCH. See `log/04-flow-diary.md` and its exact reproduction. The corrected graph allows the wider destination set in a pending region. In source navigation, `rg -n 'time|duration|observe|profile' packages/toolkit/src/graph.ts` reported `No such file or directory`. The graph is in `src/stages.ts`. Searching for `04-*.sh` in RET4 also hit zsh's no-match check. The previous paired benchmark lives under CL-015.

### What I learned

The unoptimized native path still executes the direct program and resumes more often. Collecting after each service in the closure and debugger cases passed. The wider control analysis is necessary even when over-retaining active roots happens to keep the heap safe.

### What was tricky to build

The callback in the callable-identity test restores the primitive while evaluating a late argument. Inspecting just the current function cell would compute 12. The previously evaluated replacement must compute 6 on the first call.

### What warrants a second pair of eyes

The workload carries a compiled file between two worlds. Review the different number of live units after forced collection. Compare total linked bytes separately from retained bytes. `tk.instrument` observed core, bytecode, flow, kernel, sites, mid and allocate+emit on the actual pipeline.

### What should be done in the future

Profile compiled-file creation, target preparation, assembly and steady-state calls on the reserved host. Retain both regression and speedup evidence.

### Code review instructions

Read `apps/common-lisp/test/native-machine.test.ts` and `sources/cl16-program.log`. Reproduce the corpus with `gate/63-workloads.ts` and inspect `sources/cl16-grid.log` for checksums and pass observations.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/14/CTK-CL-RET2--review-lisp-optimization-and-toolkit-reuse/gate/82-grid.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/gate/58-native.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base e888dc4 --no-supersede --suites cl/grid,cl/native-application,typecheck/apps/common-lisp; npm run -s gate -- unlink 58-native.local.ts; npm run -s gate -- unlink 82-grid.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r7687 cl/grid@x64 --tail 300 > ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/sources/cl16-grid.log
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/gate/58-native.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base e888dc4 --no-supersede --suites cl/native-application,typecheck/apps/common-lisp; npm run -s gate -- unlink 58-native.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/gate/63-workloads.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base e888dc4 --no-supersede --suites cl/native-policies,cl/native-sbcl; npm run -s gate -- unlink 63-workloads.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r7702 cl/native-policies@x64 --tail 70 > ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/sources/cl16-program.log
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/gate/58-native.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base e888dc4 --no-supersede --suites cl/native-application,typecheck/apps/common-lisp; npm run -s gate -- unlink 58-native.local.ts
docmgr task check --ticket CTK-CL-016 --id de0x,66wh
```

## Step 6 — Measure stage work and retain fewer temporary packet stores

The program checks landed at `08cad47`. I merged the measured emitter implementation at `b666679` and the final emitter diary at `2122b4d`. I then added bounded instrumentation to the specific compiler and loader phases that were missing from a stage trace.

### Prompt Context

Continuing the request in Step 1.

### What I did

I observed `tk.instrument` with the workload before relying on it. I added `tk.stage` around the top-level reader, head expansion, verification of the schedule and site map, native target preparation, assembly, first loader build and image opening. Anonymous loader handles are never returned to observers. A failing completion observer closes its new image. I added live mapping and stage assertions plus the public README description.

### Why

An end-to-end compile includes both Lisp work and linker work. The existing stage instrument observes nested passes with total and self time. No new timing framework is necessary.

### What worked

Local tree `c32d900c6a1ef6a2` passed 11/11. After making the loader stage's result opaque and asserting actual phases, `r7722` passed 20/20 including the desktop and ARM workload checks and 20 Run tests per mode per host. The optimized emitter reduced standard-plan static stores from 244 to 196 over six modules. It held loads at 82, Wasm shrank from 4,843 to 4,421 bytes and the counts of attributed assembly lines fell from 795 to 742 and 948 to 858.

### What didn't work

The declared branch probes passed. The emitter worktree's intentional missing store caused seven failures in `sources/36-omit-miss.txt`. See `log/05-mid-diary.md`. During earlier code navigation I looked for `packages/toolkit/src/graph.ts`, which does not exist. `rg -n 'class StageGraph' packages/toolkit/src` located `stages.ts` and the call to `stageStep`.

### What I learned

The standard plan did not remove the original packet stores because the intermediate memory is observable in Mid. The emitter knows the packet stack and the exact branch that needs the old operands, so it can delay writes within a basic block.

### What was tricky to build

An instrument observes the result of a completed stage. Publish a void result for the loader and native handle, and keep ownership inside Run until the open stage completes. The test throws from the completion hook and counts mappings after unwind.

### What warrants a second pair of eyes

The compiler instrumentation is scoped. Observer events have an overhead. Use the uninstrumented measurements to compare programs, and the profile run only for attribution. Static assembly lines are not a latency metric.

### What should be done in the future

Pair the Lisp sources with the existing SBCL worker and measure current policies in fresh processes.

### Code review instructions

Compare `native-mid.ts` to `sources/35-projected.txt`, and `packages/run/src/native/window-image.ts` to the observer test in `packages/run/test/window.test.ts`.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/gate/63-workloads.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base e888dc4 --no-supersede --suites cl/native-policies,typecheck/apps/common-lisp,typecheck/packages/run,test/packages/run; npm run -s gate -- unlink 63-workloads.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/gate/63-workloads.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base e888dc4 --no-supersede --suites cl/native-policies,typecheck/apps/common-lisp,typecheck/packages/run,test/packages/run; npm run -s gate -- unlink 63-workloads.local.ts
```

## Step 7 — Execute the paired experiment and start the full checkpoint

The qualification harness is committed at `fc6f4ef`. I merged the final activation cases at `06f782a` and `a50bb72`. The end-to-end counter, raw observations and reduction are in `555935a`. The implementation uses native machine instructions but takes more time than the VM for every tested program.

### Prompt Context

Continuing the request in Step 1.

### What I did

I reused the CL-015 SBCL worker and compiler/consumer separation. The CTK compiler writes a private, version-local V8 envelope. Each policy starts a new process and reads the same file, preserving the Lisp unit shapes and literal references. Six rotations cover every engine position. Every warmup, result and profile check is asserted. I included a relocated counter whose old closure is called normally and through THROW and a restart. I started the checkpoint `r7739` and the combined test event `r7792`.

### Why

A guard optimization and a decision to deploy native code address different comparisons. Moving a few integer operations into generated code can reduce call traffic without beating the bytecode evaluator. The benchmark has to count both effects.

### What worked

`r7735` passed the untimed protocol test. `r7737` completed with all 600 records. CPU 15's group had at most 0.1% neighboring utilization, with zero other scheduler cores at both endpoints. The call-guard variant beat general native in all 48 pairs, for a duration ratio of 0.7287. Combined native took 2.1818 times VM wall time with standard Mid and 2.1596 times with baseline. The VM won all 48 pairs in each comparison. The build/write medians were 48.35 ms CTK and 21.23 ms SBCL. Fresh load medians were 10.56 ms VM, 1,361.66 ms combined standard native and 0.74 ms SBCL. Local Gate `002580675d6124bb` passed all 43 native tests per mode and type checking. I set that observed minimum in the ticket suite.

### What didn't work

No benchmark command failed. I initially described 2.18 as the best policy ratio. The independent baseline-to-VM reduction corrected that to 2.16, slightly lower. The estimate for the historical replay was much larger than RET4. The changed shared Run package reaches both hosts' Test262 jobs in the test event, accounting for much of the 42,612 listed items. Those are neither all Common Lisp cases nor an ANSI coverage increase.

### What I learned

The parser's 256 elements caused 181,646 region executions and 1,583,645 input words. Its 261,650 direct operations average fewer than two operations per request. Reducing crossing frequency and projection traffic deserves a new experiment. The standard guard policy remains opt-in. The VM is still the default.

### What was tricky to build

CPU time of a Node worker does not measure time spent waiting for the assembler child. Report wall time and raw CPU separately. Instrumented profiles preserve nested totals and self times. Use the ordinary uninstrumented timings for program comparisons. I normalized the final space in the generated CPU state file for the repository whitespace check.

### What warrants a second pair of eyes

Check the domain of each workload, particularly that the unsigned array uses the full byte domain, the parser visits the constructed tree, and the three synthetic parser errors are kept out of the timing loop. The specialist interval proves a symmetric magnitude. The held-out wide product deliberately defeats it.

### What should be done in the future

Observe the complete Gate verdicts, finish the guide and the report, then use the profiles in RET5. The independent architecture review can prepare its measurements during the long scheduler run.

### Code review instructions

Run the summary on the retained JSONL, compare the CPU state and the historical grid ledger, then follow the two final job logs. The planned 48 ordinary checkpoint demands grew to 54 after explicitly adding Mid, toolkit and backend tests and type checks.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/gate/64-paired.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base e888dc4 --no-supersede --suites cl/native-paired; npm run -s gate -- unlink 64-paired.local.ts
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/gate/64-paired.ts && PATH="/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/sources tools/bench/uu.sh cl16-paired; npm run -s gate -- unlink 64-paired.local.ts
python3 ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/scripts/42-summary.py cl16-paired > ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/sources/42-paired.txt
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/gate/58-native.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base e888dc4 --no-supersede --suites cl/native-application,typecheck/apps/common-lisp; npm run -s gate -- unlink 58-native.local.ts
npm run -s gate -- plan checkpoint --base e888dc4 --also test/apps/scheme,typecheck/apps/scheme
npm run -s gate -- plan checkpoint --base e888dc4 --also test/packages/backend,typecheck/packages/backend,test/packages/mid,typecheck/packages/mid,test/packages/toolkit,typecheck/packages/toolkit
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base e888dc4 --no-supersede --also test/packages/backend,typecheck/packages/backend,test/packages/mid,typecheck/packages/mid,test/packages/toolkit,typecheck/packages/toolkit
bash ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/scripts/43-replay.sh
docmgr task check --ticket CTK-CL-016 --id d0ox
```

## Step 8 — Verify the complete checkpoint and publish the native compiler report

The implementation through `ff32cdc` has both a complete cumulative replay and a successful full checkpoint. I uploaded the updated guide and pushed the long-form report to go-go-parc. This closes CTK-CL-016 with native compilation available and the bytecode VM still selected by default.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Reconciled the timeout ledger and the resumed result with the two-host replay. Required Common Lisp, Run, Scheme, Mid, backend and toolkit coverage is visible in the retained files.
- Compared costs per batch to SBCL, then related compile and load time to emitted images and runtime traffic. Preserved the original benchmark rows and the less favorable results.
- Uploaded `CTK-CL-016 Resumable native compiler and measured program results` to `/ai/2026/12/16/Compiler-Toolkit/Common-Lisp`, verified the cloud listing and closed the publication task.
- Pushed `Projects/2026/12/16/PROJECT REPORT - CTK-CL-016 - Native compilation of resumable Common Lisp functions.md` to go-go-parc. Local and remote main both reported `5472576e327fb6b3b32c021c74788992f3ba0fdf`. The report explains the counter, typed graph, host protocol, recovery cases, experiments and measurements. Updated the roadmap.

### Why

A native execution trace alone establishes neither a reusable architecture nor an improvement in time. The closure needs independent evidence for both the runtime and the shared compiler code, plus a clear conclusion about current costs.

### What worked

Cumulative r7792 on `d71162bf0c94fcf8` passed 42,612 of 42,612. Checkpoint r8518 on `e0a9f0ba2d6e693a` passed 2,655 of 2,655 with 60 run and 2,595 already proven. Common Lisp passed 679 in each checking mode on both targets. Both native-application profiles passed 43 per mode. The final docmgr doctor reported all checks passed.

### What didn't work

Checkpoint r7739 left 60 items in `test/apps/js @x64` unresolved. Job j7993 reported `timed out after 80.0 min on uu, attempt 2`. I tried a scheduling budget of the two observed limits combined. This invalidated previous results. I cancelled only my redundant r8440, which had zero completed items, removed the local link, and reused the original planner. The optional budget experiment is archived under `scripts/88-budget.ts` to avoid silent activation by directory linking. No allowance change was used for r8518. Terminal spaces on blank log lines were stripped for Git.

### What I learned

A Gate admission estimate does not measure the time spent executing a particular program. The resumed request was still queued after 85 minutes and finished in 86:34. The paired study uses a reserved timing run to measure compiler and program work.

### What was tricky to build

I checked both that the checkpoint retained its required item count and that the cumulative replay included the native probes and oracle jobs. Adding these counts together would count many tests twice.

### What warrants a second pair of eyes

Check `sources/43-js-timeout.txt` beside `cl16-resume.txt` and compare the VM and compiled counters in `42-paired.txt`. The aggregate 2.1818 ratio is native over VM, so lower is better.

### What should be done in the future

RET5 should isolate the cost of selecting, packing and publishing regions and review the generality of the low-level Run operation. CL-017 owns persisted code and worlds. CL-018 will compare complete workflows.

### Code review instructions

Read `design-doc/01-compiling-live-common-lisp-functions-through-mid-and-native-code.md` from “Implementation record”, then inspect the code table and `scripts/42-summary.py`. Use the report for a worked example across several transfers.

### Technical details

```sh
bash ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/scripts/43-replay.sh
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base e888dc4 --no-supersede --also test/packages/backend,typecheck/packages/backend,test/packages/mid,typecheck/packages/mid,test/packages/toolkit,typecheck/packages/toolkit
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r7739 test/apps/js@x64 --tail 35
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/gate/88-budget.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base e888dc4 --no-supersede --also test/packages/backend,typecheck/packages/backend,test/packages/mid,typecheck/packages/mid,test/packages/toolkit,typecheck/packages/toolkit; npm run -s gate -- unlink 88-budget.local.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate cancel r8440
if test -f .gate.d/88-budget.local.ts; then npm run -s gate -- unlink 88-budget.local.ts; fi; ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base e888dc4 --no-supersede --also test/packages/backend,typecheck/packages/backend,test/packages/mid,typecheck/packages/mid,test/packages/toolkit,typecheck/packages/toolkit
remarquee upload bundle ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/design-doc/01-compiling-live-common-lisp-functions-through-mid-and-native-code.md --name "CTK-CL-016 Resumable native compiler and measured program results" --remote-dir "/ai/2026/12/16/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
remarquee cloud ls /ai/2026/12/16/Compiler-Toolkit/Common-Lisp
test ! -e '../go-go-parc/Projects/2026/12/16/PROJECT REPORT - CTK-CL-016 - Native compilation of resumable Common Lisp functions.md' && test -z "$(git -C ../go-go-parc log --oneline origin/main..HEAD)" && mkdir -p '../go-go-parc/Projects/2026/12/16' && mv ttmp/2026/12/15/CTK-CL-016--general-common-lisp-native-compilation/sources/article.md '../go-go-parc/Projects/2026/12/16/PROJECT REPORT - CTK-CL-016 - Native compilation of resumable Common Lisp functions.md' && git -C ../go-go-parc add -- 'Projects/2026/12/16/PROJECT REPORT - CTK-CL-016 - Native compilation of resumable Common Lisp functions.md' && git -C ../go-go-parc diff --cached --check -- 'Projects/2026/12/16/PROJECT REPORT - CTK-CL-016 - Native compilation of resumable Common Lisp functions.md' && git -C ../go-go-parc commit -m 'Explain resumable native Common Lisp compilation and compare measured programs with SBCL' -- 'Projects/2026/12/16/PROJECT REPORT - CTK-CL-016 - Native compilation of resumable Common Lisp functions.md' && git -C ../go-go-parc push origin main && git -C ../go-go-parc rev-parse HEAD && git -C ../go-go-parc ls-remote origin refs/heads/main
docmgr task check --ticket CTK-CL-016 --id y418 && docmgr doc relate --ticket CTK-CL-016 --file-note "apps/common-lisp/src/world/native.ts:Plan and link the resumable native path" --file-note "packages/run/src/native/window-image.ts:Check and compile the target memory interface" --file-note "apps/common-lisp/test/native-machine.test.ts:Relocation, dynamic callbacks and recovery" && docmgr ticket close --ticket CTK-CL-016 --changelog-entry "Completed native regions, checked activation transfer, both native platforms and paired SBCL study. Replay r7792 and checkpoint r8518 passed. Final guide uploaded and vault article 5472576 pushed." && docmgr doctor --ticket CTK-CL-016 --stale-after 30
```
