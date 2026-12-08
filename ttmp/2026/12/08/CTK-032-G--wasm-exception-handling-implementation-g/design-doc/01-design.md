---
Title: WebAssembly exception handling design
Ticket: CTK-032-G
Status: active
Topics: []
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources:
  - https://github.com/WebAssembly/spec/tree/123ac59cb650e9537ce129bb2977243bcbe9a773/test/core
Summary: Lowering and runtime design for final-form WebAssembly exception handling.
---

# Exception handling design

The decoder keeps tags as indices into the function type section. Instantiation assigns one identity to every defined tag and preserves identity through imports and re-exports. The validator checks handlers against labels surrounding the try, before pushing the try's own control frame.

Translation builds one dispatcher for each protected region with a reachable exceptional predecessor. Dispatchers match clauses in order. They clear the pending exception before branching with the typed payload and optional exception reference. A miss passes through to the next enclosing dispatcher. Handler edges go through the existing SSA builder so local variables retain the values they had at the throw or call.

A call that can throw checks the pending reference before using its results. Direct reachability from throws, imports and indirect calls determines which direct calls need that check. An indirect call may reach another instance through a table, so it always checks in the EH feature mode. Exceptional returns use the usual epilogue and dummy ABI results. The interpreter and native host entry points surface uncaught exceptions separately from traps.

A native thread-local pending reference crosses instance boundaries. Normal returns reuse the existing calling convention. Native setjmp at each try would make the allocator and SSA state at each handler harder to preserve. A dedicated return register would save the pending check helper call but change both native calling conventions.

Legacy EH is deferred until the final proposal and regression gates pass.

The focused gate pins the four original upstream final-form scripts at 123ac59cb650e9537ce129bb2977243bcbe9a773, before later suites combined EH with GC and typed-function subtyping. It adds a repository-authored integration script for nullable references and cross-module unwinding. The two upstream malformed text assertions exercise a WAT parser and are skipped by the binary runners.

Native payloads occupy 64-bit words, with v128 occupying two words. Typed reinterpretation preserves bit patterns, including NaN payloads. A catch without a reference and an uncaught exit release an exception that has never been captured by reference. Captured exceptions follow the native runtime's process lifetime because a reference may survive in any linked instance or host result.

The native descriptor gains tag metadata and uses ABI version 2. The public C call boundary returns `CTKW_UNCAUGHT` for escaped exceptions, and the interpreter throws a `WasmException` with its instantiated tag. The two tail-call opcodes in the upstream EH cases forward exceptions past the current function's handlers. This lowering uses ordinary native calls and returns, so it does not provide general tail-call stack elimination.
