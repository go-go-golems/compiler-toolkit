---
Title: 'Design: exception handling in apps/wasm and mid (CTK-032-C)'
Ticket: CTK-032-C
Status: active
Topics:
    - backend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "How this branch represents an exception (a tag identity and a payload of values, held by the runtime), how it unwinds (a pending flag and a check after every call, the setjmp/longjmp scheme), and why; the alternative designs considered."
LastUpdated: 2026-12-08T06:20:00-05:00
WhatFor: ""
WhenToUse: ""
---

# Design: exception handling in apps/wasm and mid

The brief (CTK-032's `design-doc/01-brief.md`) leaves everything inside the proposal open: representation in mid,
unwinding in the interpreter and in native code, runtime support, tests. This document is implementation C's answer,
the alternatives it rejected, and what a reader must know to extend it (the native backends: §7).

## 1. The shape of the feature

The final (3.0) form, exactly:

- the **tag section** (id 13), between the memory and global sections, gated on `Features.exceptionHandling`;
  tag imports (external kind 4, whose type is a *tag type*: an attribute byte, then the type index) and tag exports;
- `try_table` (0x1f): a block type and a vector of catch clauses — `catch tag label`, `catch_ref tag label`,
  `catch_all label`, `catch_all_ref label` — then a body;
- `throw` (0x08, a tag index) and `throw_ref` (0x0a, an exnref);
- the reference type `exnref` (0x69) as `RefType`'s third value, so it is a local, parameter, result, table element and
  `ref.null exn` type.

Also decoded, because the pinned `try_table.wast` needs it: **tail calls** (`return_call` 0x12,
`return_call_indirect` 0x13, `Features.tailCall`).

A new presets constant, `WASM_EH = WASM2 + exceptionHandling + tailCall`, is the feature set of the
exception-handling suite. `WASM2` does *not* gain the flags: the v1/v2 suites are the 1.0 spec and the 2.0 draft, the
2.0 draft has no tag section, and `apps/wasm/test/decode.test.ts` asserts that section id 0x0d is malformed with the
default features.

## 2. What an exception is

`(tag (param t*)) throw t*` — an exception is **a tag identity and a payload of *n* values** (*n* = the tag type's
parameter count). Mid's representation (`packages/mid/src/runtime.ts`, `MidEh`):

- an exception is a runtime object; mid never looks inside it — it is a reference;
- an exception is *pending* while it travels, and *taken* once a handler has decided to handle it;
- the payload slots are numbered 0..n-1 and typed by the tag: slot *i* holds a value of the tag's parameter *i*;
  `f32` and `f64` slots hold the *bits* of the value (the translator reinterprets them: `i32.reinterpret_f32` before
  `eh.arg_i32`, `f32.reinterpret_i32` after `eh.get_i32`);
- **tag identity** is a process-wide number on the tag instance. An imported tag *is* the exporter's tag, so an alias
  of an import (`catch-imported-alias` in `try_table.wast`) is the same tag; a locally defined tag of the same type is
  a different one (`catch-complex-1` needs that). Mid compares the numbers (`eh.tag_of` against `eh.tag_id`), because
  an immediate in the IR cannot name a per-instance object.

The `eh.*` ops (`packages/mid/src/ir.ts`): `eh.begin {tag}`, `eh.arg_i32/i64/ref {slot}` (build), `eh.go` (make
pending), `eh.pending` (i32: is one pending?), `eh.take` (take it: an exnref), `eh.throw_ref` (make one pending
again), `eh.tag_of` (i32), `eh.tag_id {tag}` (i32), `eh.get_i32/i64/ref {slot}` (read a payload slot). An `exnref` at
the mid level is `externref`-shaped: an opaque handle; the Wasm validator keeps the two types apart before mid sees the
program.

**Alternatives.** (a) Make mid's exception a *first-class IR concept* — a `try`/`catch` region in the CFG. Rejected:
it needs every pass, every backend and the verifier to understand regions, for a feature one front end uses. (b) Keep
the exception in the *Wasm* module and let the interpreter throw JavaScript exceptions (as `Trap` does) while native
code used something else. Rejected: two semantics for one instruction is exactly what `spec/native` cannot survive.
(c) A payload of *any* type including `v128`: rejected for now (see §6).

## 3. How it unwinds

**An exception crosses a frame by returning.** The translator emits, at each point where an exception can appear:

- `throw`: `eh.begin`, the `eh.arg_*` calls, `eh.go`, then an unconditional branch to the **innermost enclosing
  try_table's dispatch block** (if this function has one) or to the function's **unwind block**;
- `throw_ref`: `eh.throw_ref`, then the same branch;
- after **every** `call`/`call_indirect`: `cond = eh.pending()`, `br cond → dispatch-or-unwind, next` — the callee
  returned normally, having left the exception pending.

The **unwind block** of a function returns dummy results (zeros, `ref.null`) with the exception still pending, so the
caller's check sees it. The **dispatch block** of a try_table takes the exception, compares its tag id with each
clause's in order, and branches to the clause's label with the tag's parameters (and the exception itself for the
`_ref` kinds); if no clause matches, it makes the exception pending again (`eh.throw_ref`) and branches to the enclosing
handler, or unwinds.

The chain is static: a try_table's "enclosing handler" is the next try_table outward in the *same function*, and
otherwise the function's unwind block. Nothing is pushed on any shadow stack, so there is nothing to unwind in native
code: no unwind tables, no personality routine, no frame-pointer chain (this repository has none), no landing pads.

**This is apps/c's setjmp/longjmp scheme** (`apps/c/src/lower/sjlj.ts`), generalized: that one keeps a token and a
target in globals, this one keeps a pending exception in the runtime.

**Cost.** One load and test per call, and only in a module that uses exception handling (`ModuleMeta.usesEh`): a module
without tags, `exnref` or an EH instruction translates exactly what it translated before, and the check is not emitted
at all. That is the price of not having unwind tables; it is `att`-like in size (a load of a thread-local, a test, a
jump) and it is measured with the benchmarks, not gated.

**Alternatives.** (a) **DWARF CFI + `_Unwind_RaiseException`**: two backends, two emitters, a personality routine in
the runtime, and unwinding through frames with no frame pointer; a month of work, and the RV32 backend would have to be
taught too. (b) **A shadow stack of handler records** (wasmtime's old EH): every `try_table` pushes a record, every
throw pops to the innermost matching record and jumps there through a computed jump; needs a per-frame jump-target
table and a `setjmp`-per-try in C, i.e. more runtime state and per-try cost, to save the per-call test. (c) **A return
flag per call** (apps/c's token): strictly less general than the pending exception (no payload of arbitrary type, no
nested exceptions, no exnref), and it is what the pending flag already is, done worse. (d) **Compiling each function
that may throw into two entries** (a fast one and one that returns the exception): more code, more complexity, same
asymptotics.

## 4. The interpreter

`apps/wasm/src/runtime.ts`:

- `ehState` (module-level, i.e. thread-level in the interpreter): the exception being built and the pending one. It is
  **not** per instance: an exception crosses instances with the call, exactly as in native code where it is a
  thread-local in the runtime (`catch-imported`).
- `TagInst` (a tag's type and its process-wide id), `Exn` (a tag and its payload), and `Instance.tags` (the tag index
  space: imported tags first).
- `Instance.eh` implements `MidEh` over `ehState`.
- `invoke()` — the boundary of a call into compiled code, exactly like `ctkw_call` in the native runtime — turns a
  still-pending exception into a thrown **`WasmException`** (not a `Trap`: the spec distinguishes them, and
  `assert_exception` is a different assertion from `assert_trap`).

## 5. Validation

Spec chapter 3, with the reference algorithm's messages:

- a tag's type must exist and have no results — `non-empty tag result type`;
- `throw x`: pops the tag's parameters, then unreachable; `throw_ref`: pops an `exnref`;
- `try_table bt catch*`: the body is validated like a `block` of type `bt`, and **each clause's label must have exactly
  the tag's parameter types (plus `exnref` for `catch_ref`/`catch_all_ref`)**.
- **The label indices of the clauses are resolved in the context *outside* the try_table**: the try_table's own label
  is *not* counted. This is the one place the proposal's indices surprise: I implemented the other reading first and
  `throw.0.wasm`, `throw_ref.0.wasm` and `try_table.1.wasm` failed validation; `try_table.wast`'s
  `(try_table (catch_ref $e 0) …)` in a function whose result is `exnref` (a *valid* module) settles it.

## 6. What this branch does not do

- ~~The native backends do not select the `eh.*` ops.~~ **Done in the continuation** (§7 below is what was built):
  both backends select the thirteen `eh.*` ops as `ctkw_eh_*` runtime calls, the descriptor carries the tags, and an
  uncaught exception is the host protocol's `exception` answer. The scripts pass on x86-64 and AArch64, plain and
  checked. What a reader should know: the runtime's exception state is a thread-local, exceptions are never freed (an
  `exnref` may outlive its handler), and a tag is linked by its type's canonical id *and* its rec-group key
  (`abi.ts` `recKey`), because the spec's type identity tells a rec group's member from a standalone type.
- **A `v128` in a tag's parameters**: the translator refuses the module (`UnsupportedError`), because a payload slot is
  one 8-byte word and a v128 is two.
- **Typed function references** (0x63/0x64 value types, `(ref $t)`): one module of `try_table.wast` needs them; the
  decoder calls it unsupported, and the runner counts those 8 commands as unsupported, not as a verdict on validity.
- **The legacy exception instructions** (`try`, `catch`, `catch_all`, `rethrow`, `delegate`) — the optional stretch:
  not attempted. Why (as the brief asks me to say): the only thing that needs them in this repository is clang 18's
  setjmp/longjmp reference build (design-doc/02 §6), and a correct implementation means a second unwinding form with
  `delegate`, a `rethrow` that must find the *original* exception of a try, and a re-validation of the level rules of a
  form the proposal abandoned. With the interpreter's scheme it is another translation of the same CFG shapes (the
  handler chain becomes a stack), but it is not free, and the 4 hours of this session went into the final form, which
  is what the brief gates.
- **The round trip through mid** (`--roundtrip`, the structurizer): the Wasm emitter writes no tag section and no
  `eh.*` op, so an EH module does not round-trip. The suite does not ask for it.

## 7. The native backends (what was built)

1. **A tag in the module descriptor.** `ctkw_module` (`apps/wasm/src/native/runtime.h`, `packages/backend/src/abi.ts`,
   `src/x64/module.ts`, `src/a64/module.ts`) gains `ntags` and a `ctkw_tag { uint32_t id; }` array: the instantiation
   allocates the module's tags (imported ones first) and gives each a process-wide id, as `ctkw_type_id` does for
   types. An imported tag is the exporter's `ctkw_tag`, so identity is the pointer and the id is its counter value.
2. **Runtime helpers** in `apps/wasm/src/native/runtime.c`, thread-local, next to `current_jmp`:
   `ctkw_eh_begin(ctx, tag)`, `ctkw_eh_arg_i32/i64(ctx, slot, bits)`, `ctkw_eh_arg_ref(ctx, slot, value)`,
   `ctkw_eh_go(ctx)`, `ctkw_eh_pending(ctx)` (i32), `ctkw_eh_take(ctx)` (an exn\*), `ctkw_eh_throw_ref(ctx, exn)`,
   `ctkw_eh_tag_of(ctx, exn)` (i32), `ctkw_eh_tag_id(ctx, tag)` (i32), `ctkw_eh_get_i32/i64/ref(ctx, exn, slot)`.
   The exception objects live in a per-thread arena and are never freed (an `exnref` may outlive its handler — the
   scripts store one in a local and throw it after the block); a throw that escapes every `ctkw_call` is reported by
   `host.c` as `exception` instead of results, which is the one new reply the host protocol needs.
3. **Selection**: eleven `op('eh.…')` cases in `src/x64/select.ts` and `src/a64/select.ts`, each one an `rtcall` of the
   helper of the same shape — the `eh.arg_i64`/`eh.get_i64` ones pass a 64-bit integer in the second integer register,
   which `rtcall` already does for `ctkw_memory_fill`'s arguments.
4. **Nothing else**: the check after a call is `eh.pending` + a branch, which the backends already select (an i32 load
   of a thread-local via the call, then a compare and a jump); the unwind block is `ret` of zeros; the dispatch is a
   chain of compare-and-branch. No new calling convention, no new terminator, no change to the register allocator.
5. **The suite**: `spec/eh-native` and `spec/eh-native-checked` on x64 and arm64, in the ticket's gate file next to
   `spec/eh-interp`, with the counts the scripts give. `apps/wasm/test/native.test.ts` has a small script of its own
   (payload, `catch_ref`, `throw_ref`, an uncaught exception, and a call after it) so the compiled engine is covered by
   the package tests too, not only by the spec suite.

Everything else in that list is what the code does; one correction to it, found while implementing: the tag import
carries the rec-group key in the descriptor's spare `c` field (there is no room for a new field without moving every
other offset), and the tag section's entries are `ctkw_tagdecl { type, reckey }`.

## 8. Tests

- `apps/wasm/test/eh.test.ts` (both checks modes): ten cases — the tag section with tag imports and exports and an
  `exnref` local; the feature gate; three invalids; `throw`/`catch` with the payload arriving at the label; payloads of
  every scalar type; an exception across a call and a caught one leaving no state; `catch_ref`/`throw_ref`;
  tag identity through an import and its alias, and a local tag of the same type; a tail call leaving its handler; and
  that a module without EH translates no `eh` op.
- `apps/wasm/test/asm.ts` grew the tag section, tag imports and exports, `exnref` and the EH instructions, so the tests
  write the binaries by hand.
- The spec scripts: `npm run spec -- eh` (`apps/wasm/src/spec/data.ts`'s `EH_DATA`, wazero v1.12.0's testdata,
  sha256 `81afcc55…e7ba`): 92 passed, 0 failed, 2 skipped (text-format modules), 8 unsupported (typed function
  references). `npm run spec:fetch` gets the archive; `node apps/wasm/src/spec/data.ts eh` gets just this one.
- The gate: `spec/eh-interp` in this ticket's `gate/95-eh-spec.ts`, with the data pin and the fetch, and a take row for
  the `test` and `checkpoint` events.
