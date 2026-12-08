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

A native exception that never becomes an exnref is freed after an ordinary by-value catch or an uncaught return to the host. References exposed by a reference catch enter a retained list. At an outermost array-call return, the native runtime can scan globals, tables, element segments, returned host references, and the payloads of live exceptions. A collection threshold amortizes this work. A long-running guest call can accumulate dead references until it reaches the host. Host references can remain live for the process lifetime, and raw entry points, C imports that receive exception references, and escaped table or global storage inhibit collection because the runtime cannot enumerate references they hold. The interpreter uses ordinary garbage-collected objects.

Tag signatures keep their Wasm reference refinements through validation. Native code erases them to the existing pointer representation. Native descriptor ABI version 3 carries a canonical key for tag linking. A key identifies the whole recursive function group and the index of the type in that group, so separately decoded instances can compare recursive types without sharing an address. The implementation covers the recursive function types and declared function subtyping used by the exception fixtures.

Both engines remove discarded frames before a tail call starts. In the interpreter, the invocation loop replaces the active function. Native code records the target and arguments, exits through its ordinary epilogue, and lets the array-entry trampoline call the next body. This keeps native stack usage bounded and ensures an exception from the new body cannot reach handlers in the discarded frame. When a C import supplies only its ordinary entry, a generated adapter unpacks the saved slots using the tail call’s static signature.

Legacy try uses the same exception edges as final-form try_table. On a match, a catch arm takes its payload and runs with the enclosing handlers active. When a rethrow needs the original exception, its catch also retains a reference to the record. A delegate forwards pending state directly to the dispatch for its selected enclosing try or out of the function.

## Conformance inputs

The ticket gate verifies SHA-256 for the four complete final WAST files and the four legacy WAST files from WebAssembly/spec revision `4be0857b2e017869ed4c1e7e834a08bdada5caf8`. It uses pinned wasm-tools 1.264.0 for the final encoding and WABT 1.0.38's portable WASI build for the legacy syntax. Each converter also validates the quoted malformed text for its own suite. [Final fixtures](https://github.com/WebAssembly/spec/tree/4be0857b2e017869ed4c1e7e834a08bdada5caf8/test/core/exceptions), [Legacy fixtures](https://github.com/WebAssembly/spec/tree/4be0857b2e017869ed4c1e7e834a08bdada5caf8/test/legacy/exceptions/core)

## Clang reference builds

Clang 18 implements WebAssembly setjmp and longjmp with legacy exception instructions. The pinned wasi-libc archive supplies the longjmp throw. The reference link includes a small lazy object for the table helpers that clang 18 emits. A table entry maps a unique jump-buffer cookie to the resume label in the current function activation. If a caught exception names a cookie from an outer activation, the compiler-generated catch rethrows it there. The ctk-c frontend continues to use its existing setjmp lowering.

For MicroPython’s conservative collector, the clang link exports the Wasm shadow stack pointer. The reference runner adds the existing mid root-store pass after Wasm translation. Values that clang left in Wasm locals then appear in the memory regions scanned by the collector, including in the collection stress build.
