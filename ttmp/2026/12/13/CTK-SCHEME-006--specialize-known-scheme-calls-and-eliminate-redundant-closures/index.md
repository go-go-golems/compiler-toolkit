---
Title: Specialize known Scheme calls and eliminate redundant closures
Ticket: CTK-SCHEME-006
Status: complete
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T22:19:31.678342176-05:00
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

The [corrected selection](sources/variadic.txt) passed 15/15 locally, including 82 tests per checks mode, all 1,240 Chibi events in isolation and in one program, the SICP comparisons and typechecking. The [remote submission](sources/final-submit.txt) [passed all 25 items](sources/r5672.txt) with 82 tests in each checks mode on x64 and AArch64. The earlier [r5655 receipt](sources/r5655.txt) covers the 81-case version.

## Native performance

The independent runs [r5578](sources/scm-before.jsonl) and [r5651](sources/scm-after.jsonl) revealed a regression. The [interleaved comparison](sources/scm-paired.jsonl) r5694 repeated the original, specialized and ordinary-call variants on one reserved uu CPU. Values are median microseconds per invocation. Dynamic Mid counts come from the separate [block profile](sources/transfers.jsonl).

| Program | Original µs | Specialized µs | Change | Ordinary-call control µs | Direct tails | Indirect tails |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| fib | 12.24 | 11.64 | −5.0% | 11.49 | 0 | 0 |
| prime-stream | 21.16 | 35.69 | +68.7% | 16.89 | 181 | 119 |
| metacircular | 21.59 | 43.77 | +102.8% | 14.99 | 471 | 80 |
| compile-factorial | 189.46 | 487.06 | +157.1% | 126.59 | 2,627 | 3,452 |

The ordinary-call control loses proper tail recursion. It is only a diagnostic on these four finite inputs. For the [full explanation and runtime work](../CTK-RUN-001--reduce-native-tail-transfer-overhead-while-preserving-roots-and-bounded-stack/index.md), see CTK-RUN-001. The Scheme deep dive is in go-go-parc at `89f8f1f`.

For the three-variant experiment, use a fresh disposable worktree. Before the timing command above run `bash ttmp/2026/12/13/CTK-SCHEME-006--specialize-known-scheme-calls-and-eliminate-redundant-closures/scripts/prepare-comparison.sh`. The script extracts the old expander and lowerer from `802c1f9` and builds a diagnostic source file under `scripts/variants` for the timing snapshot. Leave those generated files out of commits. Without that directory the timing script measures the current compiler alone. Each round checks all answers, rotates the order and uses the same batch length for every variant of a program.
