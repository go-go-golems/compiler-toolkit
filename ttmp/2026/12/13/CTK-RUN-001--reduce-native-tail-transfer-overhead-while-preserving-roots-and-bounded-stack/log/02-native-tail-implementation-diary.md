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
