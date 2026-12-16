---
Title: Implementation diary
Ticket: CTK-CL-PERF-04
Status: active
Topics:
    - backend
    - frontend
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Implementation evidence and decisions for CTK-CL-PERF-04
LastUpdated: 2026-12-16T11:13:57.68420541-05:00
WhatFor: Record the work and its validation
WhenToUse: Before resuming implementation or interpreting the measurements
---

# Implementation diary

## Step 1: Prove bounded native addressing before emitting stack code

I built a common starting tree with the new resolved definitions and grouped leases, revised the design, and added one verified addressing form to Run. The feature probe runs identical loads and stores on both native architectures before and after the ordinary optimization pipeline.

### Prompt Context

**User prompt (verbatim)**

> Then implement, you can use subagents when appropriate. All should commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> After each milestone / significant work is done:
>  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation**

Let generated callers and callees share a bounded execution stack and publish precise state at service exits.

**Inferred user intent**

Make each performance claim traceable to correct behavior on a reproducible workload.

### What I did

- Merged `67469cc` into `de5728f` at `8f1f0fd`.
- Updated `packages/run/src/native/window-image.ts`, the window README and `window.test.ts`.
- Ran the scoped Run package test and type check via Gate r10657.

### Why

An unrolled sequence duplicates code at every depth. A masked offset permits bounded indexing into the already borrowed array while leaving the C entry point and all permission checks intact.

### What worked

[r10657](../sources/01-window.log) passed all 21 items. Both hosts ran 29 Run tests in each checks mode. The probe exercised a real shared object, an offset view, negative indices and a high-bit input.

### What didn't work

The first tmux launch did not create its log because Git did not carry an empty directory to the new worktree. `tail -10 ttmp/2026/12/16/CTK-CL-PERF-04--native-lisp-activation-records-and-runtime-services/sources/01-window.log` gave `tail: cannot open 'ttmp/2026/12/16/CTK-CL-PERF-04--native-lisp-activation-records-and-runtime-services/sources/01-window.log' for reading: No such file or directory`. Created `gate`, `sources` and `scripts`, then repeated the exact launch below.

### What I learned

The new maximum address is the unsigned mask plus the unsigned displacement. A nonconstant base can be zero, so aligning just the maximum would be incorrect.

### What was tricky to build

Verify the full access after all target preparation. A custom pass can change the constant displacement or simplify an expression after the frontend checks.

### What warrants a second pair of eyes

Inspect the unsigned arithmetic and the distinction between an in-range memory operation and a logically valid frame push. The latter is a separate compiler obligation.

### What should be done in the future

Lower a checked closed set of direct and indirect callees to a single dispatcher, with explicit source-level publication.

### Code review instructions

Review the accepted and rejected masking examples in the two new Run tests, then the checker diff.

### Technical details

```sh
tmux new-session -d -s 'pf04-01-window' -c '/tmp/ctk-perf04-frames' '( ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base de5728f --no-supersede --also typecheck/packages/run,test/packages/run --suites typecheck/packages/run,test/packages/run ) >/tmp/ctk-perf04-frames/ttmp/2026/12/16/CTK-CL-PERF-04--native-lisp-activation-records-and-runtime-services/sources/01-window.log 2>&1'
```

## Step 2: Compile and publish a bounded chain of Lisp calls

Implemented optional nested calls in the same verified window that already carries the machine's activation. The first run found a real unreachable-edge defect, fixed before this commit.

### Prompt Context

**User prompt**

See Step 1.

**Assistant interpretation**

Let generated callers and callees share a bounded execution stack and publish precise state at service exits.

**Inferred user intent**

Make each performance claim traceable to correct behavior on a reproducible workload.

### What I did

- Added `Native.stack(words)`, the contextual setting and build-time selection. Brought the checked layout from `1d883cc` into the lowering.
- Computed the member and service maps from verified bytecode. Used existing arithmetic lowering, a single indexed frame array, the existing machine dispatcher and a transactional synchronous handoff.
- Added twelve assertions at test-case granularity across Linux native and WebAssembly execution.

### Why

Nested calls often need actual runtime services. Replaying a function would repeat observable behavior. Physical native frames alone would not let the Lisp debugger and collector find values when a service executes.

### What worked

`r10697` passed type checking and all 12 cases per mode on both hosts. An input of 8 generated 66 recursive pushes, reached depth 8, published one frame and issued one invocation. A smaller array forced two exact handoffs. Verified indirect calls returning multiple values, zero values, redefinition, cleanup and region observers.

### What didn't work

`ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base de5728f --no-supersede --also typecheck/apps/common-lisp,cl/stack --suites typecheck/apps/common-lisp,cl/stack` failed in `r10693` with `verify-ssa: fn1: 2 problems`, `i64.store (i64.store) in stack0_pc30_82 uses %52, which does not dominate it`. All paths through the tested body suspended, leaving an unreachable return switch. Created it and scheduled the return continuations only when reaching a generated DONE.

### What I learned

A reachable call does not imply a generated return. The machine may resume every such callee.

### What was tricky to build

After publication the parent PC must point beyond the call, with its already consumed operands gone. The leaf PC must still point to the exact service. A control key only becomes necessary when a service can expose the block.

### What warrants a second pair of eyes

Check restoration of block keys, direct and indirect callable identity and the exit through the normal cleanup stack. Check code and stack memory for wider packets.

### What should be done in the future

Exercise collection and recursive reentry inside a service, verify negative inputs and measure the cost of grouping. Keep this mode explicit until evidence supports enabling it.

### Code review instructions

Read `native-stack.ts` then `native-stack-mid.ts`. Follow `Native.compileGroup` to `Machine.adopt`. Compare [the failure](../sources/r10693.txt) with [the repeated command](../sources/03-reachable.log).

### Technical details

Reproduction uses `npm run -s gate -- link ttmp/2026/12/16/CTK-CL-PERF-04--native-lisp-activation-records-and-runtime-services/gate/76-stack.ts`, then the command in the failure note. The two configurations exercise `mid.standard` with the processor and `mid.baseline` with WebAssembly.

## Step 3: Recheck the private call comparison after merging both compiler changes

Combined the first native activation implementation (`b650c78`) with the completed helper work (`f3172eb`) and grouped compilation work (`ee9741a`). Merge commits are `cabaec1` and `46c709a`.

### Prompt Context

**User prompt**

See Step 1.

**Assistant interpretation**

Let generated callers and callees share a bounded execution stack and publish precise state at service exits.

**Inferred user intent**

Make each performance claim traceable to correct behavior on a reproducible workload.

### What I did

Resolved the shared emitter parameter list with named internal options. Adjusted the isolated comparison to use the common verified sites while keeping the get/put exports inside the experiment's own linker.

### Why

Run checks that the linked function list is exactly partitioned into windows. The isolated program contains extra functions for remote inspection. Its implementation details do not belong to a window owner.

### What worked

`r10739` passed all five items. Both processors verified the private comparison including its actual answers and identity checks after redefinition. Three items had previously passed.

### What didn't work

`git merge --no-edit f3172eb` reported `CONFLICT (content): Merge conflict in apps/common-lisp/src/world/native-mid.ts`. After resolving the signature, `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base de5728f --no-supersede --also typecheck/apps/common-lisp,cl/stack,cl/helper-private --suites typecheck/apps/common-lisp,cl/stack,cl/helper-private` produced `r10728`. Both private comparisons failed with `Error: window groups must partition the defined functions`.

### What I learned

An experiment may change a private module's internal call graph. It still owes the original host the exact set of callable Lisp functions.

### What was tricky to build

The secondary lowering had been replacing the graph's Mid result, which previously had a single owner. Moving that choice inside the linker preserves all partition checks.

### What warrants a second pair of eyes

Check that only the experiment invokes the isolated module. Production code still uses the ordinary verified module and does not expose arbitrary internal exports.

### What should be done in the future

Exercise nonlocal transfers and suspended callers across reentry.

### Code review instructions

Inspect [the merged test](../sources/04-join.log), [error](../sources/r10728.txt) and [repeated test](../sources/05-private.log).

### Technical details

The additional Gate configuration is `ttmp/2026/12/16/CTK-CL-PERF-02--native-calls-and-guarded-specialization-across-lisp-functions/gate/52-private.ts`. All three suites can be requested together.

## Step 4: Exercise reentry and establish the matched call workload

The integration adjustment is `9fbb3ea`. The next checks look at the correctness of reconstructed frames under reentry and the amount of work accomplished in one invocation.

### Prompt Context

**User prompt**

See Step 1.

**Assistant interpretation**

Let generated callers and callees share a bounded execution stack and publish precise state at service exits.

**Inferred user intent**

Make each performance claim traceable to correct behavior on a reproducible workload.

### What I did

- Added mutual recursion with tracing, debugger inspection and same-function reentry, cleanup on an indirect exit and promotion through the integer limit.
- Extended CL-022's shared driver to accept its source, case list and oracle together. Added one stack configuration in CL-016's worker, then the actual cases and all checks under this ticket.

### Why

A checksum cannot distinguish completion in native code from immediate fallback to the machine. Count the exact recursive edges and assign each to a generated push or a full segment.

### What worked

`r10767` passed typechecking and twenty tests per mode per host. In the debugger all five frames reported the expected arguments and local, even when calling the same function overwrote its native scratch. `r10780` passed the six SBCL-paired cases and all 27 helper cases in both modes on each host.

### What didn't work

No mismatches in these requests. Assertions apply to the controls in this measurement. They do not prescribe a permanent generated instruction count.

### What I learned

The paired harness already supplied fresh consumers, an oracle and a batch calibration rule. Only the source, task list and answer function were specific to CL-022.

### What was tricky to build

The service at the leaf discards no unpublished packet. After a full segment, a call executed by the normal machine accounts for one missing generated push.

### What warrants a second pair of eyes

Check the expected counts for the recursive tree and the extra wrapping call for indirect and multiple-value cases. Review `07-calls.py` with the application fixture.

### What should be done in the future

Measure in four orders, keeping timings separate from the diagnostic pass traces.

### Code review instructions

See [the debug and reentry tests](../sources/06-effects.log) and [the paired comparison](../sources/07-paired.log).

### Technical details

Use `npm run -s gate -- link ttmp/2026/12/16/CTK-CL-PERF-04--native-lisp-activation-records-and-runtime-services/gate/77-calls.ts`. The linked suite can be repeated with `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base de5728f --no-supersede --also cl/call-paired,cl/helpers --suites cl/call-paired,cl/helpers`. The timing worker uses the same cases.
