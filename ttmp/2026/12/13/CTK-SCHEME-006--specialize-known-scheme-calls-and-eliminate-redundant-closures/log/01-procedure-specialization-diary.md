---
Title: Procedure specialization diary
Ticket: CTK-SCHEME-006
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T21:00:48.446440015-05:00
WhatFor: ""
WhenToUse: ""
---

# Procedure specialization diary

## Step 1. Measure the current procedure dispatcher

Baseline 5490a1b contains the full Chibi implementation and the original shared apply function.

### Prompt Context

“whats the procedure switch?”

“can this be compiled away?”

“yes, go ahead. make tickets or design docs if you think you need them.”

### What I did

Inspected Mid program construction, table entries, direct and indirect tail instructions, Scheme lowering and the SICP scripts. Added a ticket-only probe and timing configuration.

### Why

The dispatch loop protects tail recursion. Separate Mid procedures must preserve that behavior on the actual execution paths.

### What worked

`npm run -s gate -- test --here --base 5490a1b --suites scheme/calls` passed. 182196-j2 returned 42 through the indirect tail probe and checked 55 SICP results.

### What didn't work

The existing nativeInstance wrapper only accepts i32 and f64 across the host boundary. The timing measurement therefore uses the existing buildHost protocol used for SICP, which accepts a raw i64.

### What I learned

Across all programs the baseline has 487 switches and 3,695 procedure bodies. The arena cursor advances by 303,544 bytes.

### What was tricky to build

Distinguish a known target from a known environment. Closure identity can be observed by a procedure value comparison.

### What warrants a second pair of eyes

Review the use of recursive initialization and captured locations.

### What should be done in the future

Measure the identical workloads again after lowering changes.

### Code review instructions

Read the design beside apps/scheme/src/lower.ts and packages/run/test/tail.test.ts.

### Technical details

Ticket-only scripts use the pinned chapter loader from CTK-SICP-001. Native timing measures repeated invocations with each result checked.

## Step 2. Replace the global procedure switch with individual Mid functions

The baseline at `802c1f9` preserves the earlier dispatcher. The first revision passes all SICP comparisons. The final version also restricts the shared argument prefix to functions that actually need a slot.

### Prompt Context

Continue the approved Scheme work alongside the ANSI inventory and JS verification.

### What I did

Added `src/calls.ts` and changed named-let expansion so the recursive initializer and the call share an enclosing lexical scope. Declared each Mid function before emitting its body. Allocated table slots only for functions that need a procedure value. Added six targeted tests and a multi-engine re-entry test.

### Why

A call can have a known code identity even when its closure has to exist. Separating those questions allows direct calls through an escaping immutable binding and still preserves the captured environment.

### What worked

`npm run -s gate -- test --here --base 5490a1b --suites scheme/calls,typecheck/apps/scheme,scheme/sicp` passed on tree `4628bd9766b41a9c`. Native baseline `OUT=ttmp/2026/12/13/CTK-SCHEME-006--specialize-known-scheme-calls-and-eliminate-redundant-closures/sources tools/bench/uu.sh scm-before` passed on uu as r5578. Six focused cases passed with checks off in `28f84c-j2`.

### What didn't work

No compilation failures in the first focused run. Reading two gate receipts with `tail -2` emitted `tail: option used in invalid context -- 2`. Use `tail -n 2` for multiple inputs.

### What I learned

Only a prefix of lambda initializers is automatically safe to specialize in a recursive group. Another initializer may call an earlier function which reads a later binding.

### What was tricky to build

After eliminating a procedure binding, callers may need to relay a mutable cell through other lambdas. Propagate the free sets back to creators and direct callers, stopping at the owner. A self edge passes new values to the entry before installing fresh parameter cells.

### What warrants a second pair of eyes

Review the different reasons for boxing. A rest or spread call needs the calling convention, an escape needs identity, and a write additionally invalidates the callee proof.

### What should be done in the future

Compare the new prefix width with the initial result, check whole-source and isolated Chibi, and time the same four native programs.

### Code review instructions

Start with `planCalls`, then inspect `entries`, `invoke` and `pack` in `src/lower.ts`. Read the saved-operator and continuation tests before changing evaluation order.

### Technical details

The general signature is a tagged procedure word, a 32-bit count, a list tail and the fixed prefix. Lifted procedures receive captured words followed by source parameters. Both produce a tagged 64-bit value.

## Step 3. Reconcile the optimized corpus and both Chibi runs

Implementation `1f643dc` passed the local workspace checks and the SICP comparison. Baseline `802c1f9` and the updated compiler compiled the same 3,695 Core procedures across the 55 programs.

### Prompt Context

Verify the approved optimization with the entire reference set.

### What I did

Saved the SICP measurements as direct.jsonl, the Guile comparison as chapters.jsonl and selected gate log lines from 28f84c-j2 as chibi.txt. Submitted the two-host Scheme selection after removing both worktree links.

### Why

Measure separately how many instructions are emitted, how many bytes are allocated and which behavior is observed.

### What worked

`npm run -s gate -- test --here --base 5490a1b --suites test/apps/scheme,typecheck/apps/scheme` passed 13/13 on b97d242d2868b9a8 in 12:17. Checks off and on each reported 81 passed. Both whole-program records contain 1,240 events and 4,927 procedures. Every isolated section matched. `npm run -s gate -- test --here --base 5490a1b --suites scheme/calls,typecheck/apps/scheme,scheme/sicp` passed all three items on 0bc8c7fc9842919a. `docmgr doctor --ticket CTK-SCHEME-006` was clean.

### What didn't work

One size result was negative. register grew by 184 Wasm bytes, from 2,748 to 2,932, with ten boxed procedures out of fifteen. Looking up the job timeout with `rg '"timeout"|timeLimit' .../job.json -o '.{0,10}timeout.{0,16}'` gave `rg: .{0,10}timeout.{0,16}: No such file or directory (os error 2)`. Put the pattern directly after -o.

### What I learned

The 14,073 statically known sites and 2,769 omitted bindings count repeated library code. The 1,570 indirect calls still implement higher-order behavior. Static counts cannot determine runtime frequency.

### What was tricky to build

A cursor delta excludes fixed storage and reserved capacity. All 55 deltas fell, from 303,544 to 157,224 bytes in total. Wasm decreased for 54 of 55 programs, from 1,349,655 to 979,553 bytes in total.

### What warrants a second pair of eyes

The merged native path uses a table for general calls. Check both architectures, especially mutual or indirect tail calls that use stack arguments.

### What should be done in the future

Collect r5651 for timing and r5655 for the distributed verdict.

### Code review instructions

Compare baseline.jsonl with direct.jsonl by name. Check that the expected scalar is identical before aggregating the measurements. Compare the SICP engine results independently.

### Technical details

`npm run -s gate -- plan checkpoint --base origin/main` identified only test/apps/scheme x64 and arm64 plus typechecking on x64. `npm run -s gate -- checkpoint --base origin/main --suites test/apps/scheme,typecheck/apps/scheme --no-supersede --detach` submitted 25 items as r5655. `OUT=ttmp/2026/12/13/CTK-SCHEME-006--specialize-known-scheme-calls-and-eliminate-redundant-closures/sources tools/bench/uu.sh scm-after` is r5651.

## Step 4. Preserve the rest parameter when no call site exists

The review on PR #111 identified an untested case after b09b007. Every Core procedure gets a body, even when the lexical binding is never read.

### Prompt Context

Follow up on review findings before merging the optimized compiler.

### What I did

Injected `(let ((unused (lambda xs (car xs)))) 42)` into the existing ticket probe, reproduced the failure, removed the temporary assertion and moved it into test/calls.test.ts alongside a dotted-parameter example. Seeded the boxed set with every procedure that declares a rest parameter.

### Why

The old test for a non-exact call did not run if the procedure was never invoked. The lifted signature then omitted the rest list but still attempted to lower a reference to it.

### What worked

The first batch of e858d2-j2 passed seven checks-off call tests, including both new source examples. The 55 records from e858d2-j5 agree with direct.jsonl including allocation and size. No SICP program in this measurement changes its plan counts.

### What didn't work

`npm run -s gate -- test --here --base 5490a1b --suites scheme/calls` failed in 763ce9-j2 with `TypeError: i64.and takes 2 args, got 0` in tagged, reached from car. sources/unused.txt is the failed verdict.

### What I learned

A use-based condition cannot supply a parameter on a body with no uses. The general convention constructs that rest list for all variadic definitions.

### What was tricky to build

Omitting the unused body instead would also need to account for nested lambda creation and every early declaration. The compiler already supports one general calling convention.

### What warrants a second pair of eyes

Review the distinction between ABI selection and escape. Variadic code can still have a known target even though it uses a closure.

### What should be done in the future

Keep the permanent probe in the workspace test suite. The distributed selection is repeated for the corrected tree.

### Code review instructions

Compare the initial boxed set in src/calls.ts and the installation of fn.rest in src/lower.ts. Review the saved whole-source comparison separately from the one-function test.

### Technical details

The corrected local request is `npm run -s gate -- test --here --base 5490a1b --suites scheme/calls,typecheck/apps/scheme,scheme/sicp,test/apps/scheme`. A diagnostic comparison of the 55 measurement records used `sed -n 's/^SICP //p' .../e858d2-j5/log`. No generated binary equality is required.

### Review verification and merge decision

“merge all PRs as they go and you think is reasonable”

The corrected compiler in `f1d8ecf` passed all 15 items on tree `76bacd4c8151a167`. Job `e858d2-j2` reported 82 tests per mode including all Chibi sections and 1,240 events twice on the complete program. The Guile, Mid, Wasm and x64 comparison passed in `e858d2-j4`. The calls probe passed in `e858d2-j5`. I resolved the variadic review after both source probes passed. The final `npm run -s gate -- checkpoint --base origin/main --suites test/apps/scheme,typecheck/apps/scheme --no-supersede --detach` is r5672 and includes the changed source and test on tree `52b531958eb3b604`. Keep the cross-host verdict separate from the successful local decision. The uu timing run is still waiting for capacity.

## Step 5. Investigate the difference between allocation savings and native execution cost

The results of timing r5651 arrived after #111 merged. The shrinking Scheme arena does not account for native host allocations. I inspected the implementation of tail transfers and added an interleaved comparison for the same finite inputs.

### Prompt Context

Measure the approved Scheme optimization. The user also asked to merge PRs as they become reasonable. #111 is on main as 05f5e6a.

### What I did

Saved r5655 and the r5651 results. Calculated median microseconds per invocation as 1000 times the median elapsed milliseconds divided by the batch count. Used the existing profileMid block counters to measure dynamic calls. Built an optional timing comparison using temporary sources recovered from 802c1f9 and a diagnostic ordinary-call variant.

### Why

The timing process recorded more activity on sibling CPUs than in the baseline. The comparison runs the same four binaries per implementation on one reserved lane, rotating the order of the variants. An ordinary-call control tests the cost of the runtime transfer path. It cannot replace proper tail calls.

### What worked

The scoped `npm run -s gate -- test --here --base 5490a1b --suites scheme/calls` passed in e7417a-j2. Each profiled program returned its previous result and stayed below the counter region. The four programs executed 0, 300, 551 and 6,079 direct plus indirect tail instructions respectively. Other calls include allocation helpers.

### What didn't work

The independent timing of 1f643dc showed increases of 71.3%, 99.6% and 179.8% for prime-stream, metacircular and compile-factorial. fib was 3.2% faster. `bash -n ttmp/2026/12/13/CTK-SCHEME-006--specialize-known-scheme-calls-and-eliminate-redundant-closures/scripts/prepare-comparison.sh` initially gave `line 15: unexpected EOF while looking for matching \"`. Corrected the quoted sed expression and checked the emitted invoke line. `rg ... packages/run/src/index.ts` reported `No such file or directory (os error 2)`. The instrumentation belongs to packages/mid/src/instrument/profile.ts.

### What I learned

Native prepare_tail uses calloc for the request and slots. The driver invokes an array entry and frees requests during transfer or return. These allocations are not charged to Scheme's arena.

### What was tricky to build

Reserve the high-water memory size observed during uninstrumented execution before placing profile counters. Otherwise a program growing beyond the initial arena could overwrite them.

### What warrants a second pair of eyes

A block counter measures dynamic Mid transfers. It cannot isolate the fraction spent inside calloc. The diagnostic control also loses the entry wrapper and slot marshalling.

### What should be done in the future

Collect timing r5694 before recommending a runtime change. Preserve the proper tail behavior of production code.

### Code review instructions

Read packages/run/src/native/runtime.c around prepare_tail and ctkw_tail_invoke and packages/backend/src/x64/module.ts around tailEntry. The generated comparison sources are not tracked and are never used in application compilation.

### Technical details

`bash ttmp/2026/12/13/CTK-SCHEME-006--specialize-known-scheme-calls-and-eliminate-redundant-closures/scripts/prepare-comparison.sh` followed by `OUT=ttmp/2026/12/13/CTK-SCHEME-006--specialize-known-scheme-calls-and-eliminate-redundant-closures/sources tools/bench/uu.sh scm-paired` on the disposable Scheme worktree. The three rounds rotate order, use one common batch size per input and check every answer.

## Step 6. Compare all three variants on the same native lane and publish the results

The interleaved timing r5694 confirmed that fewer Scheme allocations did not imply lower end-to-end native cost. The companion runtime investigation is CTK-RUN-001.

### Prompt Context

Complete the measurement, report publication and diary after the optimistic merge.

### What I did

Preserved raw timing data, checked every answer against Guile and computed medians normalized by the common batch length per program. Wrote the textbook report and the shared runtime investigation.

### Why

The earlier independent samples had different host occupancy. Rotating the execution order in one job is a stronger comparison.

### What worked

Timing r5694 passed. Original versus specialized medians in microseconds were 12.24 and 11.64, 21.16 and 35.69, 21.59 and 43.77, and 189.46 and 487.06. The project report in go-go-parc was pushed and verified as 89f8f1f.

### What didn't work

Three examples took longer. The ordinary-call control reduced the compiler example to 126.59 microseconds while losing the stack guarantee. It stays outside production.

### What I learned

The transfer cost includes the entry wrapper, slot shuffling, request management, dispatch and return. The counters cannot identify one as the sole cause.

### What was tricky to build

The generated comparison files existed only in the disposable snapshot. Commit the reproducible preparation script, not a second lowering implementation.

### What warrants a second pair of eyes

The first four-program run preceded the variadic fix. The paired comparison uses the corrected compiler, and the earlier diagnostic showed no difference in the 55 measured allocation and module sizes.

### What should be done in the future

Use CTK-RUN-001 for the shared runtime experiment. The implementation remains an independent work item.

### Code review instructions

Read the table in index.md, then compare the individual ms arrays and n in sources/scm-paired.jsonl. The three medians rotate order across the timed batches.

### Technical details

Commits 210442f and 05f5e6a carry the final implementation evidence and merge. Commit b0a3494 records the profiling and timing scripts. The remote checkpoint of the preceding 81-case version passed 25/25 as r5655. The corrected tree is r5672.

### Final distributed result

`npm run -s gate -- wait r5672` exited 0 after 78:04. All 25 items passed on tree `52b531958eb3b604`. Both uu and bling ran 82 cases in each checks mode. Typechecking passed on uu. The go-go-parc report now includes these counts in `94c137f`. Commit `49061b8` records the controlled timing, the result interpretation and the independent shared runtime follow-up.
