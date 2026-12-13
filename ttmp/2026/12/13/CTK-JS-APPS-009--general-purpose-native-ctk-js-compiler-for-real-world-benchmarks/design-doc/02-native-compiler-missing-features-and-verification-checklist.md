---
Title: Native compiler missing features and verification checklist
Ticket: CTK-JS-APPS-009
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
LastUpdated: 2026-12-13T10:32:30.874640935-05:00
WhatFor: ""
WhenToUse: ""
---

# Native compiler missing features and verification checklist

Keep this list current as each program reaches a new stage. For each new blocker record the first failing input, diagnostic, code location, smallest correction and verification. Promote a risk to an implementation task when a run demonstrates it.

## Confirmed compiler work

- [x] **Exception handling without Proxy.** Acorn and TypeScript produced `uncaught ReferenceError: Proxy is not defined` before lowering. The first driver then handed that text to the assembler. `translateFunction` in `apps/js/src/translate.ts` previously created a Proxy for functions with handlers. Commit 8049a4f wraps the operations listed in `apps/js/src/ir.ts` under `THROWING`. The native catch test exercised both paths under GC stress. Acorn now matches Node and the separate TypeScript check remains below. A general Proxy implementation is unnecessary for this use if those checks pass.
- [x] **Compiler diagnostics and failure status.** `RunMain` in `apps/js/runtime/js.rtq` prints uncaught exceptions on stdout and can return success. Commit 8049a4f catches compiler errors, writes diagnostics on stderr and checks for empty output in the launcher. scripts/05-driver.sh verified that a syntax error stops before linking even when RunMain returns normally. Use the shell driver to check completion.
- [x] **Runtime input.** a876177 provides opt-in `readStdin` with UTF-8 decoding across reads. The test caught a temporary string violating `VerifyString`. Raw scratch space and representation selection fixed it. The targeted native test passed under forced collection.

## Language gaps observed while building the compiler

Both diagnostics below concern interpreter helpers bundled into the compiler. No benchmark has yet been shown to require executing either helper.

- [ ] **Ordinary function `new.target`.** `apps/js/src/classes.ts:29–30` uses it in `ctor`. `apps/js/src/front/generate.ts:1128` refuses the meta-property. Class constructors already have a distinct rewrite in `apps/js/src/front/classes.ts:23`. For general coverage carry the actual constructor target into the function body, including ordinary calls where it is undefined. Test direct calls, construction and a different target passed to Reflect.construct.
- [ ] **Resumable functions.** `apps/js/src/ir.ts:319` declares async `unwrap` for async-from-sync iteration. `apps/js/src/whole.ts` rejects it with `a resumable function`. Determine whether any compiled workload enters a rejected body. Native execution of this helper would need suspension, saved state, resumption and rejection propagation. If the helper is only for the interpreter, isolate it from the compiler build before expanding native language support solely for this case.

## Measurements and earlier attempts

- [ ] **Live memory by phase.** The first native process peaked near 2 GiB RSS even for a small input. It used two 1,008 MiB semispaces. Acorn and TypeScript both hit Proxy first. No out-of-memory failure has been established. If a run exhausts the heap, identify the failing stage and which earlier representations remain live before designing changes.
- [x] **Refusals and fallback stubs.** Record every source refusal, skipped translation and rejected body separately from each output comparison. An output match establishes the path that ran. It cannot show that an unentered function works.
- [x] **Identify the earlier binary and keep its results separate.** The rebuilt `compiler.so` is 19,016,736 bytes, SHA-256 `e81f88e9de966b79382fe1220015981b0cf8caf60f3c9d6a53241ed646ff705a`. It translated 4,859 functions and reported 4,858 compiled entries. The builder used 14,334,712 KiB peak RSS. Both runs of that version were stopped manually. See sources/03-interrupted.json.

## Streaming build at 3d2384a

- [x] Declare every source function and emit one body at a time with a shared x64 emitter.
- [x] Verify the generic calling convention and precise roots across a protected call. The targeted test used collection and verification at every allocation.
- [x] Compare Acorn and React SSR with Node. Both passed with the same compiler and neither printed any refusal.
- [x] Complete the other eight registered programs. Track the four APPS-001 packages separately below.
- [x] Exercise an invalid source through the shell driver. It must reject incomplete output before linking.

The compiler fingerprint and results are in sources/04-streaming.json. A complete output comparison uses matching compilerSHA values and scripts/02-programs.mjs. Keep the source digests, exit statuses, diagnostics and RSS with each row. Review design-doc/01 for the change in representation and design-doc/03 for the report.

## Initializer changes

- [x] Record the syntax census for the four relevant programs. See sources/05-initializers.json.
- [x] Preserve nested array identities by materializing the image data on each evaluation. Exercise double, tagged and holey elements with GC verification.
- [x] Partition eligible declarations and literal properties before scope allocation. Test mutable captures, declaration order, function names and writes to the original binding.
- [x] Rebuild and measure the full target matrix. Preserve the results by compiler hash. The first streaming compiler stopped part way through the Markdown-it and TypeScript initializers by operator intervention.

## Corrected mixed-array build at f513789

- [x] Confirm in TJS that Markdown-it uses array recipes even with object and computed rows. See sources/07-table.json.
- [x] Verify all ten registered programs, the independent Unicode probe and Mustache, Preact and Markdown-it. All 14 passed with compiler 2561d24e and the pinned v22.23.5 script-mode reference.
- [x] Account for all TypeScript declarations. The current binary emitted 22,043 source bodies and reported 17 resumable functions. See sources/10-typescript-partial.json.
- [ ] **Finish the TypeScript application.** The retry ended by operator interrupt after the final implemented user function. Record entry and exit for finishImage, RuntimeModule.finish, keepRoots, runtime instruction selection and writer.finish before repeating this long compilation. Complete linking and compare with Node. APPS-005 used a trained subset.
- [ ] **Complete self-hosting.** Produce a second native compiler with the first, then use it on independent programs. The current build still uses Node for the first compiler.
