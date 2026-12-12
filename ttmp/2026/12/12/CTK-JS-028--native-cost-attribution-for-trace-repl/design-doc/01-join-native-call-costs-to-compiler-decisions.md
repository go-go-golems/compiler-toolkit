---
Title: Join native call costs to compiler decisions
Ticket: CTK-JS-028
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-12T12:27:38.744189913-05:00
WhatFor: ""
WhenToUse: ""
---

# Join native call costs to compiler decisions

## Decision

A developer should be able to select the first comparison in React's getChildFormatContext and see the native calls the compiler emitted for that operation, how often each ran, and the instructions spent inside it. CTK-JS-027 manually matched literal values and disassembly. That breaks when the image, register allocation or layout changes. Instead, let the compiler identify calls at the last point where both the instruction and its origin are available.

The first release covers Linux x86-64, whole-program apps/js builds of deterministic JavaScript programs with Node reference output, and direct calls with JavaScript bytecode origins. Use the existing CTK stages capture. Cost collection explicitly runs the compiled input under Callgrind. Ordinary captures should continue to work without a native toolchain.

~~~text
bytecode key@offset ─── ign → tjs → mid → selected call after allocation
       │                                        │
       │                             local label + value origin
       │                                        │
       │                            linked ELF → nm → relative PC
       │                                        │
       │                             Callgrind edge at caller PC
       └──── native stage ← caller, target, PC, count, inclusive Ir
~~~

## Producer

1. Use the existing optimized program in apps/js/src/stages.ts. Its siteOfValue walks origin links. The toolkit's lowering and clone operations already keep these links. Resolve the site from the allocated x64 call. Avoid a parallel source map based on the order of IR operations, which changes when code is copied or moved.
2. In packages/backend/src/x64/emit.ts label direct call instructions only during requested collection. Let the linker resolve addresses. An ordinary local symbol occupies no machine code. Emitting a debug line table for every instruction would require an encoding of synthetic bytecode locations and inline stacks beyond this question.
3. Use the existing native build and WASI host. Match caller object and address in the uncompressed instruction profile to the same linked file's symbols. Only calls= records and their following cost lines supply descendant Ir. The adjacent self line measures the call instruction itself. Keep different PCs for duplicated code, including unexecuted copies. Verify stdout against Node before publishing costs.
4. Store rows in the existing stages file as an optional native track, with a content digest for the measured binary. Aggregate only repeated records for the same call PC. Sum executions of distinct copies for one site and target when asking about total invocations. Inclusive costs along nested calls overlap. No elapsed time, hardware cycles or savings are implied by these counts.

## Consumer

Extend trace-repl's pkg/ctk track list and query fragment. Reuse stages, typed site filters, node attributes and archive verification. A standalone postprocessor could print a table, but would lose the persistent query session and site joins. Keep cost collection opt-in on the capture command. Ordinary queries must distinguish an absent track from an observed zero.

## Acceptance

Use the six-render program in the neighboring ticket's pinned inputs. Compare Node stdout and the two consecutive string comparisons at offsets 10 and 20. CTK-JS-027 reported 9,942 calls and 904,722 inclusive Ir at each. Check separate addresses, a common target, and zero-cost cold copies where present. These are observations for this workload, not code generation guarantees. Test the cost parser with overlapping object-relative addresses and repeated entries. Exercise a real query in the Go domain.

## Later

- Attribute self cycles and arbitrary instructions after the backend can emit ranges for guards, spills and other operations.
- Extend to indirect calls and other targets once target identity and relocation rules are defined.
- Build paired flamegraphs after costs can be partitioned without summing nested inclusive edges.
