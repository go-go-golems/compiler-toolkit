---
Title: Specialize known Scheme calls and eliminate redundant closures
Ticket: CTK-SCHEME-006
Status: active
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T21:00:43.007375788-05:00
WhatFor: ""
WhenToUse: ""
---

# Specialize known Scheme calls and eliminate redundant closures

## Overview

Measure how much dispatch and allocation can be removed from Scheme applications. Start at the [design](design-doc/01-direct-scheme-calls-tail-transfers-and-closure-identity.md), [implementation diary](log/01-procedure-specialization-diary.md) and [SICP baseline](sources/baseline.jsonl). The inherited behavior is documented in [CTK-SCHEME-005](../CTK-SCHEME-005--implement-r7rs-small-scheme-through-the-complete-chibi-suite/index.md).

## Implementation and evidence

[The planner](../../../../../apps/scheme/src/calls.ts) separates callee identity from closure allocation. [Lowering](../../../../../apps/scheme/src/lower.ts) declares individual Mid procedures, sends known calls to their function index, and uses the typed function table for first-class calls. A self-tail call transfers new parameters to the entry block.

| Measurement over the same 55 inputs | [Original](sources/baseline.jsonl) | [Specialized](sources/direct.jsonl) |
| --- | ---: | ---: |
| Core procedures, including repeated library definitions | 3,695 | 3,695 |
| Mid switches | 487 | 0 |
| Dynamic arena bytes | 303,544 | 157,224 |
| Wasm bytes | 1,349,655 | 979,553 |

All 55 programs used less arena memory. The largest saving, 42,288 bytes, occurred in `compile-factorial`. Wasm shrank for 54 programs. The `register` input grew by 184 bytes. A total of 1,570 indirect call sites remain, including code in the library. Static counts do not measure the number of invocations at run time.

The [chapter run](sources/chapters.jsonl) compares Guile, Mid, Wasm and native x64. The [initial workspace](sources/workspace.txt) includes the [Chibi observations](sources/chibi.txt) in both modes. A later [negative probe](sources/unused.txt) reproduced a missing rest parameter during compilation of an unused variadic initialization. The regression is in [calls.test.ts](../../../../../apps/scheme/test/calls.test.ts).

## Reproduce

From the repository root in tmux, use the ticket configs to add the observation suites. The SICP script needs the chapter snapshots and a local Guile installation. The native timing request runs on uu. Use a new label for each new measurement.

```sh
npm run -s gate -- link ttmp/2026/12/13/CTK-SICP-001--compile-the-mit-press-sicp-programs-with-ctk-scheme/gate
npm run -s gate -- link ttmp/2026/12/13/CTK-SCHEME-006--specialize-known-scheme-calls-and-eliminate-redundant-closures/gate
npm run -s gate -- test --here --base 5490a1b --suites scheme/calls,typecheck/apps/scheme,scheme/sicp,test/apps/scheme
OUT=ttmp/2026/12/13/CTK-SCHEME-006--specialize-known-scheme-calls-and-eliminate-redundant-closures/sources tools/bench/uu.sh LABEL
npm run -s gate -- unlink 72-sicp.local.ts
npm run -s gate -- unlink 77-scheme-calls.local.ts
```

Use `802c1f9` for the baseline. The later probe also imports `planCalls` to record the number of known applications, procedures with table slots and omitted bindings. Each `SICP` line in the `scheme/calls` job contains one JSON measurement. Join by program name and check the expected value before comparing metrics. The compiler checks behavior on each target independently.

## Review rerun

The [corrected selection](sources/variadic.txt) passed 15/15 locally, including 82 tests per checks mode, all 1,240 Chibi events in isolation and in one program, the SICP comparisons and typechecking. The [remote submission](sources/final-submit.txt) is r5672.
