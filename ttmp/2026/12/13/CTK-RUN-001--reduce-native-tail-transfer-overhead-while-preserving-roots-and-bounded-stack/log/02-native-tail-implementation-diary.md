---
Title: Native tail implementation diary
Ticket: CTK-RUN-001
Status: active
Topics:
    - backend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T23:32:21.507845456-05:00
WhatFor: ""
WhenToUse: ""
---

# Native tail implementation diary


## Step 1. Reproduce the comparison under the current Scheme heap

CTK-SCHEME-007 changed memory operations and placed precise root-stack saves around collecting calls. Comparing a current executable with an old number would conflate that work and the cost of tail dispatch.

### Prompt Context

> ok now tackle
> 1. CTK-RUN-001 — Native tail calls. Fix the measured regression. This benefits Scheme, Elixir and Wasm, and is exactly the kind of shared infrastructure CTK should provide.
> 2. Resumable optimizer toolkit. Extend the existing compilation graph with pass-level checkpoints, configurable replay, IR snapshots, invalidation and comparisons. Integrate it into the workbench with JS and Typed as initial clients.
> 3. Workbench as a compiler laboratory. Add interactive pass experimentation, allocation profiles, optimization explanations and source-to-native navigation across languages.

### What I did

Created `/tmp/ctk-tail` at `d13863c` on `ctk-run/native-tail`. Installed the workspace offline. Read the existing design, CTK-SCHEME-006's rotating benchmark and CTK-SCHEME-007's root handling. Inspected native array entries, table checks, trap restoration and exception scanning.

### Why

Determine which costs we can remove without changing the Mid contract or Scheme lowering.

### What worked

`npm install --offline --no-audit --no-fund` linked 32 packages. Both native targets already use the same tail driver and expose all calling convention facts at selection.

### What didn't work

A source lookup at `packages/run/src/native.ts` failed with `cat: packages/run/src/native.ts: No such file or directory`. The implementation is split across `src/native/build.ts` and `src/run/native.ts`.

### What I learned

The first active and pending requests overlap. A nested call can retain additional active requests. Longjmp bypasses any automatic cleanup placed only in the driver.

### What was tricky to build

A native jump into a target that might allocate a wider outgoing argument list can overwrite a caller's frame. Jumping to a public wrapper that recursively enters another driver can grow the stack without bound.

### What warrants a second pair of eyes

Review the relationship of request retirement to exception scanning and the path out of a trapped host invocation.

### What should be done in the future

Measure request reuse in isolation and select machine-level sibling jumps for provable local calls.

### Code review instructions

Trace `ctkw_call`, `ctkw_tail_invoke` and `prepare_tail` through `packages/run/src/native/runtime.c`, then inspect `packages/backend/src/common/entries.ts`.

### Technical details

The existing investigation diary covers the original experiment. Subsequent steps here refer to the current heap, identical benchmark source for every variant and the same Guile oracle.

## Step 2. Bound the number of native request objects

The reusable storage belongs to the thread's outer driver invocation. A request remains either pending, active or spare. Moving a retired request to the spare list never exposes its contents to exception collection.

### Prompt Context

Continue item 1 in Step 1. The user asked for the measured regression to be fixed in shared infrastructure.

### What I did

Added capacity and a reusable list to `runtime.c`. A too-small spare is replaced. Each reuse clears the logical slot count. The outermost driver releases all spare buffers. A trapped host invocation restores the prior depth, active and pending requests. The new C probe includes the runtime directly to check ownership, so no test exports enter the ABI.

### Why

Each native entry called the allocator even for an unchanged signature. Ordinary nested calls can reuse storage once a previous chain has completely retired.

### What worked

`npm run -s gate -- test --here --base d13863c --suites test/packages/run,typecheck/packages/run` passed six tests in each mode, including the nested host trap and deterministic exception scan in `tail-driver.c`. The separate `run/tail-counts` gate found 6,079 allocations in the original compiler workload and 18 using the pool. Of these, seven replaced smaller buffers. The peak simultaneous request count was 11.

### What didn't work

The pool still issues 6,079 driver requests for that program. Avoiding malloc alone leaves the wrappers, slot copies, signature scans and driver transitions intact. A shell log lookup `tail -4 …/sources/{counts,paired}.txt` reported `tail: option used in invalid context -- 4`. I read each file with `tail -n 5`.

### What I learned

The original program's transfer counts match the prior Mid profile exactly despite the new Scheme heap. Retained buffers can safely outlive driver frames when their list remains separate from the active scan.

### What was tricky to build

A host can reenter while a request is suspended. The nested host must expose that suspended request to collection without consuming it as its own pending successor.

### What warrants a second pair of eyes

Check the empty list after both a nested trap and an outer trap. The C probe verifies that the exception collector sees the sole active slot even with conservative stack matches excluded.

### What should be done in the future

Select native tail jumps for calls where we can prove the entire cycle is compatible, and retain this driver for the other paths.

### Code review instructions

Review `prepare_tail`, `discard_tail_frames`, `ctkw_tail_invoke` and `ctkw_call` in that order. Read the C probe's `active_body` before `main`.

### Technical details

Ran `bash ttmp/2026/12/13/CTK-RUN-001--reduce-native-tail-transfer-overhead-while-preserving-roots-and-bounded-stack/scripts/prepare.sh` to materialize temporary baseline C and an ordinary-call variant. Linked the ticket gate and submitted `OUT=ttmp/2026/12/13/CTK-RUN-001--reduce-native-tail-transfer-overhead-while-preserving-roots-and-bounded-stack/sources tools/bench/uu.sh tail-pool` as r5748. Timed hosts use uninstrumented libraries. One-shot diagnostic builds count requests and allocations independently.

## Step 3. Select checked native jumps for closed tail chains

The first timing run confirmed that spare buffers leave a substantial cost per transfer. Added a complete-module proof for sibling transfers. The same plan applies to both native targets and leaves the driver in charge of ineligible modules.

### Prompt Context

Continue the request in Step 1. The coordinator additionally asked about external callers, exported tables and preserving the checked indirect path.

### What I did

Added `NativeEntries.planJumps`, reserved a private argument area at ordinary call sites, and lowered eligible tail-plus-return pairs to native terminators using each target's existing argument register assignment. Factored indirect target checks out of ordinary calls and reused them for tail jumps. Added nine-integer, ninth-vector, imported multi-result, invalid index, wrong type, null element and external-visibility tests.

### Why

An arbitrary jump to a public driver wrapper could build a new driver on every cycle. The proof selects the entire chain together, preserves all callee saves and keeps every nonlocal path on the runtime driver.

### What worked

`npm run -s gate -- test --here --base d13863c --suites run/tail,typecheck/packages/backend,typecheck/packages/run` passed. `npm run -s gate -- test --here --base d13863c --suites run/tail-counts` confirmed no native requests in the jump variant. `OUT=ttmp/2026/12/13/CTK-RUN-001--reduce-native-tail-transfer-overhead-while-preserving-roots-and-bounded-stack/sources tools/bench/uu.sh tail-jump` passed as r5751 with all answers checked against Guile. The full local package test and typecheck request passed 8 run tests and 31 backend tests in each mode.

### What didn't work

For a controlled fault I replaced the active-root scan's starting pointer with NULL and ran `npm run -s gate -- test --here --base d13863c --suites test/packages/run`. Both modes failed at `tail-driver.c:65` with `Assertion ‘retained_count == 1 && (uintptr_t)retained_exceptions == slots[2]’ failed`. See `sources/fault-excerpt.txt`. Restored the exact driver committed in `f9c3279` before running the final tests.

### What I learned

On the Chapter 5 compiler the pool reduced 6,079 allocations to 18. Eliminating the requests also removed the marshalled entries. In r5751 medians were 566.89 µs original, 483.68 µs pooled, 198.15 µs jumps and 204.41 µs finite control.

### What was tricky to build

The indirect target register must survive restoring the old frame. x64 uses rax and AArch64 x9. On x64 a shrink-wrapped frame must exist when a stack argument is written. Treat the new store as frame-dependent.

### What warrants a second pair of eyes

Review the exclusion of narrow exported entries, referenced functions, and externally accessible tables. The planner test exercises both register counts. Calls through mutable tables continue to use the driver.

### What should be done in the future

Inspect the dual-host checkpoint and independent PR gate before attributing a full shared pass to the change.

### Code review instructions

Follow the proof in the design doc, then compare the new terminal instructions in both selectors and emitters. The final local command was `npm run -s gate -- test --here --base d13863c --suites test/packages/run,test/packages/backend,typecheck/packages/backend,typecheck/packages/run`.

### Technical details

The ticket's `scripts/prepare.sh` reconstructs the temporary d13863c runtime and finite-control variant for a repeat. Removed both generated inputs and unlinked the ticket suite before `npm run -s gate -- plan checkpoint --base d13863c`. Submitted all 46 demands in tmux using `npm run -s gate -- checkpoint --base d13863c --no-supersede --detach`.

The checkpoint submitted successfully as `r5763`, 2,179 items across both hosts on tree `5f92a1f53aaf310b`. The recorded estimate was about one hour. Trimmed trailing spaces from the two machine-state text files. The JSON samples are unmodified.

## Step 4. Record the ABI proof and the paired result

The [project report](../analysis/01-compiling-native-tail-jumps-across-scheme-elixir-and-webassembly.md) follows the experiment from the original 6,079 allocations through the reusable driver to the selected native transfer. The report distinguishes measured x64 times from eligibility on other clients and architectures.

### Prompt Context

Complete the measurement and reporting work for item 1 in Step 1.

### What I did

Recorded implementation commit `78a423d`, the final focused verdict, paired samples, test limits and instructions to regenerate temporary comparison sources. Related the primary source files with docmgr.

### Why

The first design measured the frontend before the Scheme collector. A new paired run is necessary to attribute differences to the transfer path under the present compiler.

### What worked

R5751 matched Guile on each timed invocation. Medians for the three tail-heavy inputs fell by 52.3%, 62.9% and 65.0%. The final package gate passed 31 backend and eight runtime tests in each mode.

### What didn't work

The no-transfer Fibonacci input showed a 0.8% higher median with overlapping ranges. No improvement claim applies there. The historical 189.46 µs measurement for an older version of the Chapter 5 compiler remains lower than the GC-enabled 198.15 µs run.

### What I learned

The ordinary-call control under the current heap took 204.41 µs, so the protected implementation no longer has a residual penalty relative to that finite control on this workload.

### What was tricky to build

The earlier specializer and the current collector use different memory protocols. The report names the comparison boundary and states what is included in the timed interval.

### What warrants a second pair of eyes

Review the stack-area induction and the conservative module-wide exclusions before trying to extend the planner to partially open modules.

### What should be done in the future

The coordinator will publish the report, follow the shared checkpoint and run the PR gate. A component-level proof and architecture-specific timing beyond x64 remain future work.

### Code review instructions

Start with the report and the `sources/tail-jump.jsonl` rows. Cross-check the transfer counts with the preceding Scheme ticket's Mid profile.

### Technical details

Compute median microseconds as `1000 * median(ms) / n`. Both timing logs and their CPU state files were returned by the uu wrapper. The independent counter run used no elapsed-time measurements.
