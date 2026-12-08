---
Title: Exception handling implementation
Ticket: CTK-032-A
Status: active
Topics:
    - backend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/wasm/src/native/runtime.c
      Note: Owns native tag identity and pending exceptions
    - Path: repo://apps/wasm/src/translate.ts
      Note: Builds exceptional control-flow edges and handler dispatch
    - Path: repo://apps/wasm/test/exception.test.ts
      Note: Checks native and interpreter agreement
    - Path: repo://ttmp/2026/12/08/CTK-032-A--wasm-exception-handling-implementation-a/gate/91-eh-spec.ts
      Note: Registers the conformance suites
ExternalSources: []
Summary: Exception dispatch, tag identity, native ABI, and conformance inputs.
LastUpdated: 2026-12-08T00:38:43.861701-05:00
WhatFor: Describe the exception handling implementation.
WhenToUse: When reviewing exception lowering or the native runtime ABI.
---

# Exception handling implementation

The translator represents exception paths as ordinary SSA edges. Each active try_table owns a lazily created dispatch block. A throw, or a call with an exceptional result, jumps to the innermost dispatch block. A matching clause clears the pending exception and jumps to its surrounding label with the original payload and optional exception reference. A miss forwards to the next outer dispatch block. Locals use the existing SSA builder and therefore carry the values at the throwing instruction or call.

Exception references preserve identity and contain a tag identity plus typed payload fields. Tag identity belongs to the instance. Linking a tag import shares the exported instance's identity. Traps use the existing runtime path and bypass the dispatch blocks.

Native frames propagate a pending thread-local exception by returning through the usual epilogue. The compiled caller tests the pending state before using the call's results. A host entry reports an uncaught exception separately from traps. This keeps the same CFG in both engines and leaves register restoration to the existing epilogue. Native unwind tables and private setjmp buffers would avoid polling but would require a second control-flow representation and target-specific register restoration. The interpreter uses an exception object at the invocation boundary and an instance-local pending slot when executing an explicit dispatch edge.

The compiler finds potentially throwing direct calls by walking backward from imported functions, indirect calls, and throw instructions. A call outside these paths keeps its normal lowering. An indirect call remains conservative because a table entry can name a function from another instance. Old binary feature presets still permit propagation through calls into separately compiled modules.

A native exception that never becomes an exnref is freed after matching a by-value handler or returning uncaught to the host. A reference exposed by a reference catch is retained for the process lifetime. The native runtime has no general reference collector, and such a reference can outlive the call through a table, global, host result, or another exception's payload. The interpreter uses ordinary garbage-collected objects. The native descriptor ABI is version 2 because descriptors now carry defined and imported tag tables.

## Conformance inputs

The ticket gate verifies SHA-256 for all four WAST inputs from [WebAssembly/spec revision 4be0857](https://github.com/WebAssembly/spec/tree/4be0857b2e017869ed4c1e7e834a08bdada5caf8/test/core/exceptions) and for the x86-64 and AArch64 archives of [wasm-tools 1.264.0](https://github.com/bytecodealliance/wasm-tools/releases/tag/v1.264.0). The gate runs all assertions within the brief's feature set. The preparation script leaves out the cross-proposal cases with tail calls, typed references, and tag types using recursive groups or declared subtyping. The original line numbers are preserved in the resulting scripts. The two quoted malformed modules are checked with the pinned text assembler.

Legacy exception handling is outside this implementation. Adding it would extend the ticket into a separate encoding and control-flow model and is unnecessary for the in-scope conformance fixtures.
