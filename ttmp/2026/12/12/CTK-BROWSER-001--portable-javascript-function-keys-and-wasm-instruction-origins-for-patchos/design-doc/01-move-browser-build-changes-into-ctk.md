---
Title: Move browser build changes into CTK
Ticket: CTK-BROWSER-001
Status: active
Topics:
    - backend
    - tooling
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Replace PatchOS esbuild source rewrites with portable function keys and optional instruction contributors."
LastUpdated: 2026-12-12T19:17:09.234454863-05:00
WhatFor: ""
WhenToUse: ""
---

# Move browser build changes into CTK

## Scope

PatchOS pins CTK and substitutes source strings in esbuild. The Wasm worker applies a three-file patch to a scratch copy. The JavaScript worker swaps out Node crypto in program.ts. PR #85 merged as 91b6357. Its native attribution work tracks direct calls in x64, and its private Mid definitions already use the shared Wasm path. Neither covers this browser use.

Keep both changes at their existing owners. No async language changes, no Node CLI changes and no new dependency in the shared toolkit.

## JavaScript

Use the same synchronous SHA-256 implementation already exercised by PatchOS in the private JS workspace. Hash the same bytes, preserve the name, separator and twelve lowercase hex digits used by profile matching. Verify by comparing to Node crypto and bundling the existing compile, translate and runtime imports for a browser. A Web Crypto digest would make assembly and import asynchronous. A second implementation selected by a bundler would still require special build behavior.

## WebAssembly

For the existing Wasm subset of Mid, retain the direct Mid values that produced each emitted operation when the caller requests origins. Record origins on value instructions after their operands are built, including constants emitted at their use. Keep artificial structure unassigned. Merge contributor lists in order when local.set and local.get fold into local.tee. Keep this side table out of the binary module. Ordinary compilation should not keep the Mid graph alive through the emitted functions.

Use the existing tree builder and final instruction emitter. A separate pass matching opcodes after emission would misattribute repeated constants and fused instructions. The consumer follows origin() through legalized values and clones back to its indexed source graph.

## Evidence

- Bundle and execute a small JavaScript function using the browser platform. Compare its key with the Node digest and verify its result.
- Emit a function from the private Mid definition added in #85. Check identity of the values for the arithmetic operation and its repeated constant, alignment with the body, and absence of the table by default.
- Exercise a fused local pair directly in the tree emitter. Check both contributions and the source location.
- Run the consumer against the branch with no load hooks, then run the repository gate on the changed workspaces and their dependents.
