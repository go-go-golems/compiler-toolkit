---
Title: Design diary
Ticket: CTK-ELIXIR-002
Status: active
Topics:
    - backend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Compile the executable Elixir subset to native code through Mid with exact terms, bounded tail-call stack use and precise roots."
LastUpdated: 2026-12-13T10:32:26.558146698-05:00
WhatFor: "Compile the executable Elixir subset to native code through Mid with exact terms, bounded tail-call stack use and precise roots."
WhenToUse: "Resume the design and trace decisions to the source snapshot."
---

# Design diary

## Step 1 — Establish the initial scope

Compile the executable Elixir subset to native code through Mid with exact terms, bounded tail-call stack use and precise roots. Take the reference cases from 08, Mid artifact from 07 and the runtime decision from 09. Start with a direct call and the guarded list sum.

### Prompt context

> Ok, create the tickets, and then create a design doc for each ticket. Start with a top-level parent ticket that contains a detailed ROADMAP.md so that we have a full context file to refer to, especially as we flesh out the tickets after a compaction.

This ticket owns item 10 in the [parent roadmap](../../CTK-ROADMAP-001--composable-compilers-and-elixir/ROADMAP.md). The request covers design and planning.

### Evidence and decisions

I reviewed `packages/mid/src/opt/gcroots.ts`, `packages/mid/src/opt/tre.ts`, `apps/js/src/rtq/gc.ts` at `39f7e27` and wrote the [design](../design-doc/01-terms-calls-and-collection-in-compiled-elixir.md). Demonstrate equivalent values, failures and tail behavior before reporting allocation, code size and throughput changes.

### Remaining work

No implementation, compiler gate or commit yet. The [task list](../tasks.md) tracks the work. See the [parent diary](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md) for workspace setup and validation.

## Step 2. Lift anonymous functions into the existing Ex decision graph

I added the frontend half of the new calling convention and checked the new outcomes with Elixir before building the machine representation.

### Prompt Context

See [the implementation request](../../CTK-ROADMAP-001--composable-compilers-and-elixir/log/01-roadmap-diary.md#step-4-restart-the-implementation-on-the-merged-compiler). The aim here is to make artifact ownership explicit while preserving every supported input path.

### What I did

Extended quote.exs, the normalized AST, Ex, the term model and compiler. Lifted nested functions into a queue with captures preceding explicit parameters. New rows reuse the existing pattern and guard logic. Added nested calls, guard fallthrough, nonfunction and arity errors, mutual recursion and large integer cases.

### Why

A closure can keep a list tail alive after other allocations. This makes lifetime and root repair observable when native lowering arrives.

### What worked

A minimal `elixir -e` quote probe showed that guarded arguments occupy one :when node and anonymous invocation wraps a dot form. Regenerated demo.json and reference.json with both README commands. `npm run -s gate -- test --here --base bbaa365 --suites live/elixir,test/apps/elixir,typecheck/apps/elixir` passed 7 per mode, TypeScript and all 33 comparisons under Elixir 1.15.1 OTP 26.

### What didn't work

No failing closure comparisons in this step. A separate GitHub finding about sibling bindings is tracked for the original frontend.

### What I learned

A deferred Map traversal can emit nested functions after their lexical parent. Every lifted body can use ordinary rows, including guards.

### What was tricky to build

Lifted calls must pass captures before user arguments. Wrong arity and non-function errors are different Elixir categories.

### What warrants a second pair of eyes

The initial representation captures the whole visible environment. It can retain unrelated values and over-distinguish closure equality. Trim captures during lowering.

### What should be done in the future

Implement native tagged terms, collection, calls and failures. Reuse the 33 cases for differential execution.

### Code review instructions

Read src/quote.exs and src/compiler.ts, then inspect the two rows in Demo.capture. The two invocations choose different rows with the same captured list tail.

### Technical details

Workspace registration was committed as 9178503. Job 7162b5-j4 printed `Elixir 1.15.1 OTP 26: 33 outcomes agree`. Gate log in sources/ex-closures.txt.

## Step 3. Import Kernel cases and preserve keyword pair locations

The same function bodies now execute as normalized input to Ex and as a trusted fixture under Elixir. I preserved the original assertions as literal pattern matches.

### Prompt Context

> ok, can we pull in some coverage tests? what are the test suites for each language that people commonly use?

### What I did

Pinned the two test files by Git commit and blob hashes. Extracted five reassignment cases and one signed literal example. Wrote the source transformations and provenance in test/upstream/README.md. Preserved the Apache license.

### Why

The first cases directly exercise binding order. Unary plus on a literal and the keyword pair encoding also occur in the imported examples.

### What worked

`npm run -s gate -- test --here --base bbaa365 --suites test/apps/elixir,typecheck/apps/elixir,live/elixir` passed all eight gate items, 14 workspace cases per mode and type checking. Job 1e4a9f-j4 verified 33 earlier outcomes plus the six new Kernel examples on BEAM.

### What didn't work

`elixir src/quote.exs kernel.ex < test/upstream/kernel.ex >test/upstream/kernel.json` initially reported `kernel.ex:unsupported {{0, [format: :keyword, line: 26, column: 10], :a}, {:=, [line: 26, column: 17], [{:var, [line: 26, column: 13], nil}, {0, [line: 26, column: 19], 1}]}}`. Probed quote shapes with `Code.string_to_quoted!` and repeated the command after normalizing raw pairs and bracketless lists.

### What I learned

A keyword list is a list of tuples, but the literal encoder receives different outer forms in a call and in a bracketed list. The existing tuple and cons operations suffice.

### What was tricky to build

Pattern checks replace the ExUnit assertions with a literal left side so multiple assertions in one case all run. The extractor reads syntax only.

### What warrants a second pair of eyes

This selection excludes concatenation in patterns, sigils and the other groups. It measures a small sequential kernel profile.

### What should be done in the future

Replay these cases through Mid once native lowering is complete.

### Code review instructions

Run the two regeneration commands in test/upstream/README.md. Compare test/live.ts and test/upstream.test.ts. See sources/exunit.txt.

### Technical details

The pinned revision is f1e5d770eaa6841cc9536be35794c867774d0dbc. Gate minima track exactly six new named cases.

## Step 4. Restrict captures to lexical reads and retain the defining program

I reproduced two observable faults reported in #101 and carried into #102. The first changed equality when an unused argument differed. The second sent a closure to a different function with the same internal name in the receiving program.

### Prompt Context

> ok, where are we at overall? common lisp / scheme / jvm are a bit "stretch projects" don't make them the priority. and of them, scheme is the most important.

> you can work on them in parallel all you like, that's not a problem.

### What I did

I added a minimal module with six makers. I captured its quoted forms with `cd apps/elixir && elixir src/quote.exs closures.ex <examples/closures.ex >examples/closures.json` and used the existing live comparison to check equality on BEAM. I added a two-module test with deliberately colliding lifted IDs.

### Why

The names of Elixir functions lifted to Ex are unique only within a compilation. A caller can pass terms between programs. A local call lookup must remain associated with the defining module.

### What worked

`npm run -s gate -- test --here --base bbaa365 --suites test/apps/elixir,typecheck/apps/elixir,live/elixir` passed all 10 [items](../sources/review-closures.txt), including 16 tests per mode. The fixture produced `true true true false false false` on Elixir 1.15.1 and in Ex. The Elixir compiler warns about the deliberately unused variables.

### What didn't work

`npm run -s gate -- test --here --base bbaa365 --suites test/apps/elixir,test/packages/jvm` failed both new tests in both modes before the change. The first assertion failed on make/1, and the second program dispatched the original function as its own. See [the regression receipt](../../CTK-ROADMAP-001--composable-compilers-and-elixir/sources/review-repro.txt).

### What I learned

The environment of a closure affects function equality. An unused binding can also keep an arbitrarily large list alive.

### What was tricky to build

Nested lambdas pass unbound reads through the enclosing lambda. Clause patterns shadow names. A match binds only after its right operand has been read. Siblings see the same incoming bindings. I implemented the walk on the existing normalized Elixir AST because this scope rule is language-specific.

### What warrants a second pair of eyes

The lexical walk and expression lowering must stay in sync when new AST forms are added. Read the sibling example and the guard fixture together. Check the identity comparison for closures produced by different compilations.

### What should be done in the future

Preserve the same capture order in the native lowering. The host callback is for executable Ex only.

### Code review instructions

Read apps/elixir/src/captures.ts and the fn branch in compiler.ts. Check the function dispatch in ir.ts and the identity check in terms.ts. Review apps/elixir/test/closures.test.ts and test/live.ts.

### Technical details

The closure stores the existing call callback. It does not duplicate the module lookup. The new tests raise the checks-on and checks-off minima from 14 to 16.

## Step 5. Build a moving heap and exact integer runtime in Mid

After the six merges I started `ctk-elixir/native` at `f5dfe78`. I picked up the two local layout and emission helpers and built the runtime in the existing Mid program builder. The first two probes executed generated IR through the toolkit runtime.

### Prompt Context

The ongoing implementation request is recorded in step 1. The updated priority is in step 4. I chose native Elixir as the next core task given the lower priority of the stretch projects.

### What I did

I checked the [earlier representation comparison](../../CTK-RTQ-001--runtime-language-separation/sources/terms.ndjson), the Mid direct builder, precise root pass, native tail regression and the Elixir observations. I implemented semispace collection, exact addition and subtraction, canonical equality, and root repair tests. The host-facing methods stage the input graph as words and expose heap and collector statistics.

### Why

The direct i32 fixture used 36 bytes compared with 72 for i64. The root stack uses eight bytes per slot in either case. Storing a 30-bit signed immediate and using base-2^30 limbs gives a precise bound for each digit sum. Two maximal digits plus one are 2^31 minus one. An arithmetic shift produces either carry 1, carry 0 or borrow minus one.

### What worked

`npm run -s gate -- test --here --base f5dfe78 --suites test/apps/elixir,typecheck/apps/elixir` passed [17 tests per mode](../sources/ex-heap.txt) and typechecking, then [18 per mode](../sources/ex-integers.txt). Twelve operands cover signed zero and unit values, the two immediate limits, a full limb, and carry or borrow over three limbs. Their Cartesian product under both operations produced 288 BigInt comparisons. The first heap test observed three copies after three allocations, a shared tail, poisoned old space and a released root frame.

### What didn't work

There was no failing gate in these two probes. They establish behavior in the Mid evaluator. Neither probe has yet exercised the native selector or the WebAssembly emitter.

### What I learned

One live tail can occur in a root slot and in several fields of an already copied object. Replacing a source header with its odd destination pointer preserves identity without a side map.

### What was tricky to build

The collector must treat an integer digit or a closure code index as a scalar even when its low bits resemble a reference. A new allocation can move either operand of a large arithmetic operation. Keep the tagged operands live and calculate field addresses after allocating the result.

### What warrants a second pair of eyes

Review the entire sign and normalization path in integers.ts. The magnitude comparison puts the larger operand first. Its sign selects the result sign, even when subtraction has logically inverted the second sign. Trimming to one limb permits the asymmetric negative immediate endpoint.

### What should be done in the future

Lower Ex through the runtime and compare the full observation corpus. Measure actual live data and allocation behavior before interpreting the default one-page space as application capacity.

### Code review instructions

Inspect layout.ts and the queue in heap.ts first. Then compare test/heap.test.ts with the store and reload insertion in packages/mid/src/opt/gcroots.ts. Examine the forced movement mode before the ordinary exhaustion path.

### Technical details

One page is reserved for root slots. Two equally sized spaces follow it. Aligned, nonempty spaces fit up to 2^28 words including a header, whose top 28 bits store the payload length. Tags 00, 01, 10 and 11 denote a signed immediate, a reference, an atom and a special result respectively. Empty list is the zero payload in the final group. Failure categories have nonzero payloads.

`git diff --cached --check` reported `apps/elixir/src/mid/layout.ts:40: new blank line at EOF.` I removed that extra line before committing.

## Step 6. Track collector reachability through tail transfers

The first heap and arithmetic work is in `5b41997`. While fitting Ex to the runtime, I found a gap in the shared root pass. The allocator is reachable through a tail call from a numeric helper or a dispatcher. An ordinary caller can still have a live root at that point.

### Prompt Context

This follows the native Elixir scope in step 5. The shared correction also applies to other Mid producers.

### What I did

Added two regression cases to packages/mid/test/gcroots-precise.test.ts. Both have an outer caller, an intermediate function and a collector. One intermediate function tail-calls directly and the other uses a table. Updated the existing reverse call graph. Removed the numeric helper names from the Elixir test so it names the actual allocator alone.

### Why

The earliest arithmetic test named both helpers as possible collectors. That bypassed the incomplete propagation. Teaching the shared pass about the two existing transfer operations serves numeric helpers, lifted closure dispatch and any other Mid client.

### What worked

`npm run -s gate -- test --here --base f5dfe78 --suites test/apps/elixir,typecheck/apps/elixir,test/packages/mid,typecheck/packages/mid` eventually passed [36 items](../sources/ex-lower.txt) with both typechecks, 93 Mid tests and 19 Elixir tests per mode. The latter includes a new direct and mutually recursive Ex lowering probe.

### What didn't work

Before the change `npm run -s gate -- test --here --base f5dfe78 --suites test/apps/elixir,typecheck/apps/elixir,test/packages/mid,typecheck/packages/mid` [failed in both modes](../sources/ex-tail-root-red.txt), observing zero stores where one was expected. After the change the [first rerun](../sources/ex-tail-root.txt) passed all unit tests but the Mid typecheck job 5baf52-j4 failed with `strace: ptrace(PTRACE_LISTEN,pid:1891492,sig:0): Input/output error`. I repeated the same gate without disabling enforcement.

### What I learned

A tail operation is an exit for the function that emits it. It remains an edge for the analysis of its ordinary callers.

### What was tricky to build

Counting the tail operation itself as a saving call would reintroduce a frame that should be released. Only the traversal over incoming callers changes.

### What warrants a second pair of eyes

Review the two changes to reaching and the unchanged CALLS set. Check the counters after the new precise tests have run in both modes.

### What should be done in the future

Include shared compiler suites at the distributed milestone. No final target qualification follows from this local probe.

### Code review instructions

Inspect packages/mid/src/opt/gcroots.ts alongside the regression in packages/mid/test/gcroots-precise.test.ts. The Ex lowering probe will land with the source bridge.

### Technical details

The root pass now follows direct tail edges and treats functions containing an indirect tail transfer as potentially collecting. The result still goes through the existing live-across analysis and repair pass.

## Step 7. Share persistent execution and preserve tail transfers in Wasm

The second native client exposed which execution machinery belonged to the toolkit. The Elixir prototype exercised both persistent instances through the same Mid program.

### Prompt Context

Continues the native implementation and consolidation request in step 1.

### What I did

Moved the synchronous native host from apps/js into ctk-run/instance and updated all JS clients. Exposed instantiateWeb in the existing web executor. Translated both Mid tail opcodes at the Wasm structurizer and removed unused backend locals.

### Why

A second language needs persistent globals and a series of named calls. The JS host already supported both.

### What worked

`npm run -s gate -- test --here --base f5dfe78 --suites test/apps/elixir,typecheck/apps/elixir,typecheck/apps/js,test/packages/run,typecheck/packages/run,typecheck/packages/backend,test/packages/backend` ran all 38 selected items on x64, including checks on and off for backend, run and Elixir. The ordinary caller observes 104 through either tail transfer in the shared regression.

### What didn't work

`npm run -s gate -- test --here --base f5dfe78 --suites test/apps/elixir,typecheck/apps/elixir,typecheck/apps/js,test/packages/run,typecheck/packages/run` failed in both modes with `encode: unknown instruction 'tail.call'` and TS6133 for immV, legalizeMid and f32Bits. See sources/ex-engine.txt.

### What I learned

The Mid operation names and wire opcodes differ. Mapping them at the existing translation boundary keeps the emitter independent of Ex.

### What was tricky to build

The test must observe a continuation following a call into the forwarding function. A top-level return alone would miss a lost continuation.

### What warrants a second pair of eyes

The synchronous host requires Linux, a C compiler and named pipes. Its interface currently transports i32 and f64.

### What should be done in the future

Check the native path on AArch64 through the shared scheduler.

### Code review instructions

Read the two arms of packages/backend/src/wasm/structure.ts then packages/run/test/tail.test.ts. Compare the instance implementation to the deleted JS file.

### Technical details

sources/ex-engine-fixed.txt records the passing selection. No timing claim follows from gate duration.

## Step 8. Lower Ex graphs and run portable terms through three engines

Shared execution landed in `715bfbc`. The Elixir frontend now reuses Ex block structure, defers calls until after declaration and exposes a common invocation interface.

### Prompt Context

Continue CTK-ELIXIR-002 and keep the implementation diary.

### What I did

Lowered Ex block arguments, tests, projections, arithmetic, local calls, lifted closures and observable errors. Added a portable term bridge and CLI selection. Declared native test tools and both host architectures.

### Why

Compiling the existing graph preserves decision order across execution engines. Explicit tail operations already serve mutual recursion on the selected targets.

### What worked

`npm run -s gate -- test --here --base f5dfe78 --suites test/apps/elixir,typecheck/apps/elixir,live/elixir` passed all 14 selected items on x64 after linking the CTK-ELIXIR-001 gate. This includes the live Elixir comparison, native CLI sum, 33 recorded outcomes on each compiled engine, and identity of a shared tail after movement.

### What didn't work

The earlier Wasm and typecheck failures are recorded in step 7. No failure in the CLI rerun.

### What I learned

The host can stage a shared DAG ahead of time when loading cannot collect. A new invocation resets its heap, so only portable data crosses this boundary.

### What was tricky to build

Tail calls have no result to test locally. Ordinary calls need an immediate check to prevent evaluation after an error.

### What warrants a second pair of eyes

Inspect the treatment of raw code indices in the closure scanner and the distinction between empty list and failures.

### What should be done in the future

Measure allocation elimination, memory pressure and deep tail recursion.

### Code review instructions

Start at apps/elixir/test/mid.test.ts then follow lower.ts, session.ts and native.ts. Run the shell example in apps/elixir/README.md through the live suite.

### Technical details

Each space defaults to one Wasm page. Failure payloads share tag 3 with the empty list. The first page contains root slots. See sources/ex-cli.txt.

## Step 9. Use Ex use lists to remove nonescaping constructors

Lowering and the CLI landed in `58d7b8d`. Specialization now operates before root insertion so liveness follows the fields that survive.

### Prompt Context

Continue the native ticket, measuring the optimization separately from execution correctness.

### What I did

Identified tuples, list cells and closures used solely by matching projections or known-arity invocation. Passed their operands directly and ran optimizeMid after root insertion. Added Allocation, a bounded-heap test, an iterative host list reader, a live-set counter and a measurement script.

### Why

Discarding field evaluation could suppress an arithmetic failure. Only the constructor is removed. Returning a cell or sending it over an edge keeps its allocation.

### What worked

`npm run -s gate -- test --here --base f5dfe78 --suites test/apps/elixir,typecheck/apps/elixir` passed the initial optimizer probe. `npm run -s gate -- test --here --base f5dfe78 --suites test/apps/elixir,typecheck/apps/elixir,live/elixir` then passed all 14 items, 26 tests per mode plus typecheck and live comparison. Three allocations per iteration became zero. A 24-byte space allowed churning and trapped on retaining a third cell. Native mutual recursion reached 2²⁰ transfers.

### What didn't work

`npm run -s gate -- test --here --base f5dfe78 --suites test/apps/elixir,typecheck/apps/elixir` on the new tests passed at runtime but job 77dd24-j3 reported `TS2304: Cannot find name 'WebAssembly'`. Checked the observable RuntimeError name without adding DOM types.

### What I learned

The graph already records users including edge arguments. Its use lists suffice for this conservative local optimization.

### What was tricky to build

Direct invocation is unsafe when the same closure also occurs among the arguments. Wrong arity must reach the ordinary dispatcher. Tail-transferring functions follow the Wasm frontend’s noinline convention.

### What warrants a second pair of eyes

Review source.arg(field) and closure captures in lower.ts, with special attention to any future op carrying an edge.

### What should be done in the future

Collect scheduled timing, generated sizes and spills, then submit the shared checkpoint.

### Code review instructions

Read examples/allocation.ex and test/mid.test.ts together. Inspect sources/ex-limits-live.txt.

### Technical details

The workload length 32767 is the largest n for which n(n+1)/2 is a positive signed 30-bit immediate. The timing script measures a warm invocation including host calls.

## Step 10. Measure the native program and compare the full recorded corpus

The specialization and measurement code landed in `2b90b32`. I separated a program designed to expose local allocations from Demo, which returns or shares many objects.

### Prompt Context

“merge optimistically, since those will all run again anyway, and we want to move on.”

### What I did

Ran `OUT=ttmp/2026/12/13/CTK-ELIXIR-002--native-elixir-compilation/sources tools/bench/uu.sh ctk-elixir1` with the ticket override, unlinked the override and submitted `npm run -s gate -- checkpoint --base f5dfe78 --no-supersede`. The distributed checkpoint is r5466 for both hosts, 2,373 items.

### Why

A focused workload shows how much work the transformation can avoid. Demo tests whether the same transformation changes behavior or matters for programs with escaping objects.

### What worked

Timing r5464 on uu passed both variants at all three tail depths under a 2 MiB stack. `npm run -s gate -- test --here --base f5dfe78 --suites test/apps/elixir,typecheck/apps/elixir,typecheck/apps/js,test/packages/run,typecheck/packages/run,typecheck/packages/backend,test/packages/backend,test/tools/gate,typecheck/tools/gate,test/packages/mid,typecheck/packages/mid` passed 91 selected local items. See sources/ex-shared.txt.

### What didn't work

No failure in these selections. The distributed run remained in progress at this writing. It includes JS, real-world and cross-host suites.

### What I learned

Of 77 boundary integer occurrences 66 fit immediate range. The stress corpus allocated 40 then 38 objects, moved 75 then 70, and reached 60 live bytes in both variants. The maximum static per-function reservation stayed at 24 bytes.

### What was tricky to build

Keep static root statistics, whole-module spill slots and dynamic heap counts separate. The timing workload has no live objects at collection, while the corpus intentionally preserves shared tails.

### What warrants a second pair of eyes

Neither the 2 MiB limit nor the peak root reservation measures exact stack consumption. 1,048,576 x64 return addresses alone would require 8 MiB with ordinary calls.

### What should be done in the future

Follow r5466 for regressions. Extend coverage before inferring any general throughput ratio.

### Code review instructions

Inspect sources/ctk-elixir1.jsonl and scripts/02-measure.mjs. The initial call checks 536854528, then two ABBA sequences record warm invocations including transport and reset.

### Technical details

The median of four observations each fell from 3.718313 to 2.178261 ms. The 32,767-step walk eliminated 98,301 allocations and 18 collections. Demo Wasm fell from 8,265 to 8,057 bytes with three aggregate spill slots unchanged. No BEAM timing or startup comparison.

## Step 11. Check native Elixir with the integrated Mid and run packages

The implementation is merged. This entry records the final scoped review on the integrated code at 5490a1b and distinguishes the older distributed results.

### Prompt Context

Complete consolidation and keep the implementation record with the ticket.

### What I did

Compare the session interface in apps/elixir/src/native.ts with the JS use of ctk-run/instance. Both preserve module state across calls.

### Why

Confirm that the boundary still works after the native instance and tail-transfer work.

### What worked

The integrated Elixir tests passed 26 per mode plus typechecking. The earlier r5464 measurements cover the tail and allocation experiments. The project report is published in go-go-parc.

### What didn't work

The first job limit interrupted js/link, rtq/sources and rtq/collector. The scheduler retried all three successfully. The separate r5385 checkpoint failed in test/apps/c, jvm/jtreg and jvm/openjdk. Its JS rows are individually green.

### What I learned

Separate suites report separate observations. The earlier two-host JS receipts predate the host move.

### What was tricky to build

An old timeout does not establish a failure of any individual outstanding case. r5572 tracks the full x64 JS suite on the merged implementation.

### What warrants a second pair of eyes

Preserve root coverage when changing allocation. A workload with scalar projections can eliminate every allocation even though the demo still allocates.

### What should be done in the future

Record the outstanding distributed outcomes in CTK-ROADMAP-001.

### Code review instructions

Read the integration review at commit 0c16328 alongside the new handoffs.txt and public-api.txt receipts in the roadmap sources.

### Technical details

Local test requests with base 1aa481b passed 73/73 on dc4eb52a2fdb24f4 and 60/60 on 7ab023d98d833f0e. The parent diary records both selections.
