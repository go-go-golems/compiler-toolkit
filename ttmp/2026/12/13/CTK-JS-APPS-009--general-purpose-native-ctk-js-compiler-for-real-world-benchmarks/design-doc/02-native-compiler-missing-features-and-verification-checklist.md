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

- [ ] **Exception handling without Proxy.** Acorn and TypeScript produced `uncaught ReferenceError: Proxy is not defined` before lowering. The first driver then handed that text to the assembler. `translateFunction` in `apps/js/src/translate.ts` previously created a Proxy for functions with handlers. Commit 8049a4f wraps the operations listed in `apps/js/src/ir.ts` under `THROWING`. The rebuild succeeded. Verify the emitted catch edges with an actual throw and rerun both inputs. A general Proxy implementation is unnecessary for this use if those checks pass.
- [ ] **Compiler diagnostics and failure status.** `RunMain` in `apps/js/runtime/js.rtq` prints uncaught exceptions on stdout and can return success. Commit 8049a4f catches compiler errors, writes diagnostics on stderr and checks for empty output in the launcher. Verify malformed input through the command-line driver. Ensure the driver exits unsuccessfully before the linker, without presenting a stale target as a new build. Record any remaining direct-host limitation separately.
- [x] **Runtime input.** a876177 provides opt-in `readStdin` with UTF-8 decoding across reads. The test caught a temporary string violating `VerifyString`. Raw scratch space and representation selection fixed it. The targeted native test passed under forced collection.

## Language gaps observed while building the compiler

Both diagnostics below concern interpreter helpers bundled into the compiler. No benchmark has yet been shown to require executing either helper.

- [ ] **Ordinary function `new.target`.** `apps/js/src/classes.ts:29–30` uses it in `ctor`. `apps/js/src/front/generate.ts:1128` refuses the meta-property. Class constructors already have a distinct rewrite in `apps/js/src/front/classes.ts:23`. For general coverage carry the actual constructor target into the function body, including ordinary calls where it is undefined. Test direct calls, construction and a different target passed to Reflect.construct.
- [ ] **Resumable functions.** `apps/js/src/ir.ts:319` declares async `unwrap` for async-from-sync iteration. `apps/js/src/whole.ts` rejects it with `a resumable function`. Determine whether any compiled workload enters a rejected body. Native execution of this helper would need suspension, saved state, resumption and rejection propagation. If the helper is only for the interpreter, isolate it from the compiler build before expanding native language support solely for this case.

## Measurements still needed

- [ ] **Live memory by phase.** The first native process peaked near 2 GiB RSS even for a small input. It used two 1,008 MiB semispaces. Acorn and TypeScript both hit Proxy first. No out-of-memory failure has been established. If a run exhausts the heap, identify the failing stage and which earlier representations remain live before designing changes.
- [ ] **Refusals and fallback stubs.** Record every source refusal, skipped translation and rejected body separately from each output comparison. An output match establishes the path that ran. It cannot show that an unentered function works.
- [ ] **Same compiler across the matrix.** The rebuilt `compiler.so` is 19,016,736 bytes, SHA-256 `e81f88e9de966b79382fe1220015981b0cf8caf60f3c9d6a53241ed646ff705a`. It translated 4,859 functions and reported 4,858 compiled entries. The builder used 14,334,712 KiB peak RSS. No target has been run with this build at the pause.

| Input | First build 3b55a0d2 | Rebuilt e81f88e9 |
|---|---|---|
| Unicode boundary probe | Matched Node | Pending |
| Richards | Matched Node, `Richards 1 2322 928` | Pending |
| Acorn parse | Proxy unavailable | Pending |
| TypeScript transpile | Proxy unavailable | Pending |
| DeltaBlue, Navier-Stokes, Splay, Crypto | Pending | Pending |
| React SSR, Semver, Picomatch, Cookie | Pending | Pending |
| Mustache, Preact SSR, Markdown-it | Pending | Pending |

## Resume here

Run from the worktree root. Set `S` to this ticket's scripts directory. The first command checks the two previously blocked programs. Use the remaining names with the second command once the build is stable. Changing the compiler invalidates earlier rows for the final single-build comparison.

```sh
S=ttmp/2026/12/13/CTK-JS-APPS-009--general-purpose-native-ctk-js-compiler-for-real-world-benchmarks/scripts
batch node --conditions=ctk-source "$S/02-programs.mjs" acorn-parse typescript
batch node --conditions=ctk-source "$S/02-programs.mjs" unicode richards deltablue navier-stokes splay crypto react-ssr semver-many picomatch-many cookie-many mustache preact markdown
```

The runner writes `scripts/work/<name>/result.json`. Preserve small receipts before replacing a build. Publication of the final report remains open until the implementation and comparisons are complete.
