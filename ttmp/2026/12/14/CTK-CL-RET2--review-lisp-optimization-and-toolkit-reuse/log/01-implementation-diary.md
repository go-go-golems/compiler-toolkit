---
Title: Implementation diary
Ticket: CTK-CL-RET2
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Evaluating compiler reuse after specialization"
LastUpdated: 2026-12-14T23:20:29.634148131-05:00
WhatFor: "Evaluating compiler reuse after specialization"
WhenToUse: "Read before planning or changing this subsystem."
---

# Implementation diary

Records the design, evidence and implementation decisions for CTK-CL-RET2.

## Step 1 — Advance a review based on two concrete consumers

The earlier review was scheduled after native language support. A closed compiler test already reimplements the native host protocol. The live compiler has verified Core, a persistent fallback and a new reason to need exact signed i64 transport.

### Prompt Context

> ok, create an umbrella docmgr ticket that keeps track of the overall roadmap (and allows us to adjust it down the line), and then create the tickets you have here (or at least enough to be reasonably certain they are the right ones), and Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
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

**Interpretation.** Use a real compiler experiment to identify a shared infrastructure change and measure the value of a second path through the toolkit.

### What I did

Reviewed packages/run/src/native/instance.ts, apps/common-lisp/test/source.test.ts, apps/js/src/tier.ts, apps/elixir/src/native.ts and the Mid program and plan helpers. Revised the umbrella order and designed one bounded experiment.

### Why

A general live native compiler requires calling conventions and safepoints. A pure arithmetic kernel can already test alternate lowering and pass composition without pretending to solve heap or stack interoperability.

### What worked

The standard plan, derived plans and observer hooks exist in packages/mid/src/opt/pipeline.ts. The host already transports hexadecimal words.

### What didn't work

Probing packages/run/src/native/index.ts returned `No such file or directory`. Use the public `@go-go-golems/ctk-run/instance` subpath.

### What I learned

The wrapper converts all non-f64 output through 32-bit number. The Lisp tests compensate with their own batching code.

### What was tricky to build

Program redefinition and primitive redefinition are independent. A retained old function still has valid code but its assumptions about primitive functions can be invalidated.

### What warrants a second pair of eyes

Verify the proof for negative arguments and intermediate products, and the cleanup of native instances held by obsolete pools.

### What should be done in the future

Implement the shared scalar extension, compile a guarded arithmetic domain and compare baseline versus derived Mid plans.

### Code review instructions

Read the revised design first, then the existing node test in packages/run/test/tail.test.ts.

### Technical details

The later general native compiler milestone remains in the roadmap. A follow-up review will cover cross-frame roots and arbitrary calls.

## Step 2 — Keep compilation optional and preserve effects at dispatch

The VM is still the default. A candidate can request an alternate representation through the existing graph. This phase demonstrated a real client of the scalar interface on x64 and exercised the shipped REPL.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Committed the revised scope and guide in `9b7b6cc`. The reviewed PDF upload succeeded with `remarquee upload bundle ttmp/2026/12/14/CTK-CL-RET2--review-lisp-optimization-and-toolkit-reuse/design-doc/01-evaluating-compiler-reuse-after-specialization.md --name "CTK-CL-RET2 Numeric specialization and native scalar reuse" --remote-dir "/ai/2026/12/14/Compiler-Toolkit/Common-Lisp" --toc-depth 2 --non-interactive`.
- Integrated `9079ac1` for kernel selection and proof, `2afd7bc` for the shared runner and JS type guard, and `04a0d9f` for the closed examples. See the separate scalar and kernel diaries in this folder.
- In `7d00043` added Backend, Numeric, Session.use, explicit close, VM dispatch and tests. Linked each module to the pool of the original definition. Wrote an end-to-end CLI check in scripts/01-repl.mjs.
- Replayed `npm run -s gate -- link ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/gate && npm run -s gate -- link ttmp/2026/12/14/CTK-CL-011--common-lisp-execution-and-interactive-evaluation/gate && npm run -s gate -- unlink 76-test262.local.ts && npm run -s gate -- link ttmp/2026/12/14/CTK-CL-RET2--review-lisp-optimization-and-toolkit-reuse/gate && npm run -s gate -- test --here --base 6c90fb0 --no-supersede --suites cl/vm-oracle,cl/repl,test/apps/common-lisp,typecheck/apps/common-lisp; npm run -s gate -- unlink 79-vm-oracle.local.ts; npm run -s gate -- unlink 74-inventory.local.ts; npm run -s gate -- unlink 80-repl.local.ts` and launched `npm run -s gate -- checkpoint --base 6c90fb0 --no-supersede --suites test/apps/js,typecheck/apps/js`.

### Why

A second caller needed signed 64-bit transport. Both use NativeInstance. The machine already owns literal pools and keeps caller packets live while calls allocate. Specialization needs no independent lifetime registry.

### What worked

The new packet type, mixed number and bigint calls, and exact high-bit results worked. The local replay on tree b85680e5fd1507d7 passed 35 items including 230 tests per mode. The actual stdin path returned MAKE-COUNTER, *OLD*, 11, MAKE-COUNTER, 16, 5. The oracle registered 766 prior matches, 24 compiler refusals, ten missing functions and no changed observations. The registry also prints SBCL warnings during discovery. See sources/oracle-summary.txt and the full per-case record in 011.

### What didn't work

The first combined `npm run -s gate -- test --here --base 6c90fb0 --no-supersede --suites test/apps/common-lisp,typecheck/apps/common-lisp` on a3804362cbdc3510 failed with `<string>:0: Cannot convert 19 to a BigInt` and TS2322, TS2345. This was the older runner. A plan query `npm run -s gate -- plan checkpoint --base 6c90fb0 --no-supersede --suites test/apps/common-lisp,typecheck/apps/common-lisp,test/packages/toolkit,typecheck/packages/toolkit,test/packages/run,typecheck/packages/run,typecheck/apps/js,typecheck/apps/elixir,test/apps/elixir` returned `gate: unknown argument --no-supersede`. Removing that submission-only option printed the plan.

### What I learned

The runtime must distinguish the absence of an executable result from an empty packet. The second case returns zero values successfully. An already started operation cannot be replayed as bytecode on error.

### What was tricky to build

A saved function continues to refer to its own literal pool after redefinition. Its arithmetic dependencies can still change independently. The original-closure test is applied at compilation and invocation.

### What warrants a second pair of eyes

Review behavior when the embedding releases a session before collection. A new Session is not a way to resume a previously closed machine's code.

### What should be done in the future

Check differential arithmetic across both plans and qualify the new test minima on both remote hosts.

### Code review instructions

Read backend.ts, numeric.ts and the invoke and run methods in machine.ts. Test numeric.test.ts includes a changed dependency, argument side effects, both signs of a bound, removal of an old pool, explicit closure and switching plans.

### Technical details

The backend passes a verified Mid module and its arity to a caller-supplied linker. Only one call path owns invocation. The graph has no target-specific runtime dependency.

## Step 3 — Use a held-out cancellation to test a smaller pass plan

Measured the standard plan on the complete two-level grammar and added three previously unused expressions. All signed numeric routes were checked against an independent SBCL result. The smallest derived plan lost an optimization.

### Prompt Context

Continuing the request in Step 1.

### What I did

- Added a deterministic SBCL driver and Gate suite. Ran `npm run -s gate -- link ttmp/2026/12/14/CTK-CL-RET2--review-lisp-optimization-and-toolkit-reuse/gate && npm run -s gate -- test --here --base 6c90fb0 --no-supersede --suites cl/grid; npm run -s gate -- unlink 80-repl.local.ts; npm run -s gate -- unlink 81-minima.local.ts; npm run -s gate -- unlink 82-grid.local.ts` for the initial selection and again for the expanded study.
- Kept raw observations in sources/grid.txt and sources/ablation.txt. Ran `python3 ttmp/2026/12/14/CTK-CL-RET2--review-lisp-optimization-and-toolkit-reuse/scripts/03-summary.py` and retained its output.

### Why

A pass can have no effect on a sample yet matter on a combination the sample omits. Only the second comparison exposes the dependency on final simplification.

### What worked

Local Gate trees 35217efbe57730fd and 6befd86a1eebc73e passed. The first compared 3,168 inputs in five configurations. The expanded study compared 3,600 in nine configurations. Each linked configuration recorded 625 calls and 2,975 declines. The three-pass selection preserved the standard module sizes on this study, with 75 executed observer events against 250.

### What didn't work

The initial automatic review of the tmux submission timed out before running it. Retrying once succeeded. `npm run -s gate -- explain r6848 |head -35` printed the queue and then `Error: write EPIPE` when head closed the pipe. The request remained active. On the held-out cancellation the two-pass selection produced 61 WebAssembly bytes versus 53.

### What I learned

A nested module event can report cleanup changes. A module with no calls can still show a changed inline region. The event stream and the output size answer different questions.

### What was tricky to build

Value numbering unifies operands only after the first simplification. A second visit to the same transformation can matter because its input has changed.

### What warrants a second pair of eyes

The coordinate rule explicitly selects the two guard boundaries. These data are unsuitable for estimating guard hit rates in applications.

### What should be done in the future

Keep the standard plan until a workload and timings justify a change.

### Code review instructions

Start with the three FALSE rows for WebAssembly in sources/ablation.txt per plan. Inspect the changed slots and compare the caller's bigint inputs with the signed scalar signature.

### Technical details

No external source is evaluated in this experiment. The only SBCL input is the finite grammar specified in the design.

## Step 4 — Qualify the shared runner and publish the review

Completed the full checkpoint and reran the sole failing suite without modifying any code. The report and measured guide are published.

### Prompt Context

Continuing the request in Step 1.

### What I did

- The full request was `npm run -s gate -- link ttmp/2026/12/14/CTK-CL-RET2--review-lisp-optimization-and-toolkit-reuse/gate && npm run -s gate -- checkpoint --base 6c90fb0 --no-supersede --detach; npm run -s gate -- unlink 80-repl.local.ts; npm run -s gate -- unlink 81-minima.local.ts` followed by `npm run -s gate -- wait r6848`. Gate used tree ba1577662e2f5c39 and the ticket count floors 230 and 12. The client identified the server's scheduler as b24aba9e4bbc and the checkout's as f00d4eacdefd.
- `npm run -s gate -- hosts` showed separate JavaScript jobs for r6844 and r6848. I stopped only my redundant earlier request with `npm run -s gate -- cancel r6844`. Its cancellation log is preserved.
- Uploaded the measured edition using `remarquee upload bundle ttmp/2026/12/14/CTK-CL-RET2--review-lisp-optimization-and-toolkit-reuse/design-doc/01-evaluating-compiler-reuse-after-specialization.md --name "CTK-CL-RET2 Numeric specialization and native scalar reuse - measured edition" --remote-dir "/ai/2026/12/14/Compiler-Toolkit/Common-Lisp" --toc-depth 2 --non-interactive`. The roadmap's `0af21c3` records the consolidated edition. Pushed the project report to go-go-parc in `2a40583` at `Projects/2026/12/15/PROJECT REPORT - CTK-CL-RET2 - Guarded arithmetic in a live Common Lisp compiler.md`.

### Why

The changed scalar interface is shared across applications. The comparison needs the JavaScript and Elixir clients as well as Lisp itself. The ordinary checkpoint also reaches callers of the public toolkit export.

### What worked

All 2,582 items ran. 2,581 passed in the first checkpoint. Lisp, native runner and Elixir passed 230, 12 and 28 tests respectively per mode on both hosts. JavaScript passed 772/665 off/on on uu and 770/663 on bling, with skips recorded in the log. Toolkit passed 87 per mode on uu. The affected typechecks passed.

### What didn't work

r6848 failed. `npm run -s gate -- log r6848 test/apps/gb@x64 --tail 400` reported `base 40800000: the block tables differ from the image's blocks` at tests/image/image.test.ts:41 in checks-off. The checks-on mode passed. `npm run -s gate -- checkpoint --base 6c90fb0 --no-supersede --suites test/apps/gb` was r6944 and passed all 13 per mode with no code changes.

### What I learned

The identical assertion name appears in CTK-MK-002's earlier log. In apps/gb/tests/image/lib.ts, image files distinguish compression modes but the .code and .blocks paths at lines 51–52 omit both compression and checks mode. Concurrent writers could race. The successful rerun does not establish the cause.

### What was tricky to build

The two host submissions did not share all jobs. Cancel only the old scoped request after verifying that the complete one includes both JavaScript architectures and the typecheck.

### What warrants a second pair of eyes

The original failed verdict is separate from the passing rerun. No Game Boy code, workload or assertion was modified.

### What should be done in the future

After CL-016, reassess heap and stack roots and cross-frame transfers with a real allocating workload. Before opening a PR, promote the count floors from this ticket to the shared Gate policy.

### Code review instructions

Read sources/ret2-verdict.txt, gb-r6848.txt and ret2-gb-recheck.txt together. Compare the kernel experiment with sources/ablation-summary.txt. Review the native instance migration and the explicit JS scalar boundary.

### Technical details

This completes the engineering review. Timing of the native pilot remains unmeasured. The three-pass plan is an experimental configuration in the ticket, not an application default.
