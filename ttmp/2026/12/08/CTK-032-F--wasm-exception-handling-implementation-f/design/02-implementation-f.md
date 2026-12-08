---
Title: 'Implementation F: what is done, the design, and what is next'
Ticket: CTK-032-F
Status: active
Topics:
    - backend
    - testing
DocType: design
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Exception handling in the decoder and validator of apps/wasm (tags, exnref, throw, throw_ref, try_table) with the design for interpreter and native unwinding left to the next round."
LastUpdated: 2026-12-08T00:00:00-05:00
WhatFor: ""
WhenToUse: ""
---

# Implementation F

The brief is CTK-032's `design-doc/01-brief.md`; the facts about the code it builds on are `design-doc/02`. The diary
(`log/01-diary.md`) has the order of work, the failures and the commits; this note is the design that survived it.

## 1. Done: the binary format and validity

| what | where |
| --- | --- |
| tag section (13, between memory and global), tag imports and exports (external kind 4), tag type = attribute byte 0 + type index | `apps/wasm/src/binary.ts`, `packages/mid/src/module.ts` |
| `exnref` (0x69) as a value and reference type | `binary.ts` (`valType`, `refType`), `module.ts` (`RefType`, `isRef`) |
| `throw` (0x08), `throw_ref` (0x0a), `try_table` (0x1f) with `catch`, `catch_ref`, `catch_all`, `catch_all_ref` | `packages/mid/src/opcodes.ts`, `Instr.catches` |
| `Features.exceptions` (false in `WASM1`, true in `WASM2`) | `packages/mid/src/module.ts` |
| the tag index space and the spec's validity rules, including "a catch clause's label is resolved *outside* the try_table" and `non-empty tag result type` | `apps/wasm/src/validate.ts` |
| instantiation links tag imports and exports (`Tag`) | `apps/wasm/src/runtime.ts` |
| the Wasm encoder writes tag sections, tag imports and exports (round trips) | `packages/backend/src/wasm/encode.ts` |
| tests | `apps/wasm/test/eh.test.ts` (12 cases), `test/asm.ts` (tags, `exnref`, the three instructions and the clauses) |

Not done, and deliberately reported as *unsupported* rather than wrong: a module that uses `throw`, `throw_ref` or
`try_table` validates and then `translate` raises
`UnsupportedError('exception handling is not implemented by the interpreter: …')`.

## 2. The unwinding design for the next round

The interpreter is `Module.run` in `packages/toolkit` (a block-following loop over mid IR); traps are JavaScript
exceptions. Three options, in the order I would try them:

1. **A handler stack in `Module.run`** — `throw` as a JS exception, the loop catches and jumps to the innermost
   matching handler block. Cleanest to read, but a semantic change to the toolkit (tests in both modes, the guide,
   QuickJS, `test:dist`).
2. **The setjmp-style flag scheme in the translator** (`apps/wasm/src/translate.ts`), no toolkit change, the shape of
   `apps/c/src/lower/sjlj.ts`: the instance carries a pending exception; `throw` publishes it and returns the
   function's dummy results; every call inside a try region is followed by a check that branches into a per-try_table
   dispatch chain (innermost clause match → handler block with the clause's values, `catch` handlers clearing the
   pending slot; else the next enclosing chain; else return with it still pending). Cost: dummy results and one check
   per call inside a try.
3. **Native unwinding** (`packages/backend/src/x64`, `a64`): there is no frame-pointer chain (`rbp` is an ordinary
   allocatable register) and no unwind tables, so either the same flag at the ABI level (a status every call site
   checks, the dispatch emitted per function) or a `setjmp` buffer per try_table registered in the runtime
   (`apps/wasm/src/native/runtime.c`, which already `sigsetjmp`s for traps).

## 3. Tests still to add

- the proposal's `test/core/tag.wast`, `throw.wast`, `throw_ref.wast`, `try_table.wast` pinned by revision and sha256
  in a `g.fetch`/`g.dataPins` entry in the ticket's gate script, plus `assert_exception` support in
  `apps/wasm/src/spec/runner.ts` (today an unknown command is counted as skipped).
- one gate script under `ttmp/…/CTK-032-F--*/gate/` joining `spec/eh` to the `test` and `checkpoint` events with
  `when: 'reached'`.
