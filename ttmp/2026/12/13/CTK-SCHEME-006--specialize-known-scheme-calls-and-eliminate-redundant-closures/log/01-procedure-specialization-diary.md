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
