---
Title: Native compiler bootstrap
Ticket: CTK-JS-APPS-006
Status: active
Topics:
    - testing
    - tooling
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T00:28:40.778711915-05:00
WhatFor: ""
WhenToUse: ""
---

# Native compiler bootstrap

## Input and question

Can a CTK-built native program run CTK's own lowering and generate code for another program? Start with the closed, synchronous input `function twice(x) { return x+x; } console.log(twice(21))`. The observable result is `42` followed by a newline. The host can package a fixed input and the ordered runtime sources, supply WASI, assemble and link. All compiler stages claimed for the native program must execute there.

## Plan and evidence

1. Use the Node-hosted compiler to build a native program containing the frontend and `translate`. The frontend emits bytecode. Translation splits control flow into blocks and gives each register definition its own value in Ign. Compare the native result with Node. Counting functions alone would miss incorrect operations.
2. Include `compileWhole` from `apps/js/src/whole.ts`. It lowers Ign through typed JavaScript operations into Mid, constructs the runtime image and identifies live references for collection. Keep the existing passes. Supply runtime texts when packaging the compiler and separate host-only services where needed. Running this piece on Node would tell us nothing about memory in the native compiler.
3. Exercise the existing backend on that Mid and pass generated assembly to the normal external tools. The acceptance check is executing the result and comparing stdout. Different valid code generation is acceptable.
4. Separate the peak RSS of the Node builder, the native compiler and the compiled application. Assess larger inputs only after the small case works. The previous APPS-005 10.11 GiB was the first quantity for the TypeScript workload.

APPS-004 `scripts/03-boundary.mjs` identified missing globals, two interpreter-only bodies, and three host imports. Establish the actual use of each before adding runtime features. Reuse the entered-function selection from APPS-005 when limiting an experiment to one fixed input. Every omitted body must be accounted for.
