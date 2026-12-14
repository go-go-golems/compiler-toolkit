---
Title: Reclaim unreachable Scheme objects in compiled programs
Ticket: CTK-SCHEME-007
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
LastUpdated: 2026-12-13T23:13:30.854741391-05:00
WhatFor: ""
WhenToUse: ""
---

# Reclaim unreachable Scheme objects in compiled programs

## Overview

Compile a moving collector into Scheme programs. Keep proper tail recursion, shared cells, cyclic values and host services correct under repeated collection.

- [Design](design-doc/01-tracing-scheme-roots-and-heap-graphs.md)
- [Diary](log/01-implementation-diary.md)
- [Tasks](tasks.md)
- [Change log](changelog.md)
- [Technical report](analysis/01-compiling-a-precise-copying-collector-for-scheme.md)

## Evidence and reproduction

The pressure example allocates 4,096 transient pairs with an active capacity of 512 bytes. Each of two invocations reclaims 98,208 bytes across 1,024 collections. The [pressure observations](sources/pressure.txt) include the remaining linear-memory capacity. The [full Chibi program](sources/chibi.txt) observes 1,240 results and uses 524,288 bytes. The [SICP comparison](sources/sicp.jsonl) lists Guile, Mid, Wasm and native results for each program.

From the repository root use the two ticket suites for focused verification. The workspace includes the permanent heap and engine tests as well as Chibi.

```sh
npm run -s gate -- link ttmp/2026/12/13/CTK-SCHEME-007--reclaim-unreachable-scheme-objects-in-compiled-programs/gate
npm run -s gate -- link ttmp/2026/12/13/CTK-SICP-001*/gate
npm run -s gate -- test --here --base 30aa102 --suites scheme/heap,typecheck/apps/scheme,scheme/sicp
npm run -s gate -- unlink
```

The [checkpoint plan](sources/plan.txt) reaches this application alone. The [submission record](sources/checkpoint.txt) identifies dual-host request `r5740`. The record documents successful submission only. See `npm run -s gate -- status r5740` for the current verdict.
