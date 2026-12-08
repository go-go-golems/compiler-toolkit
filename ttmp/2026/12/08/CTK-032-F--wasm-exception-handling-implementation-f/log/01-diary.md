---
Title: Diary
Ticket: CTK-032-F
Status: active
Topics:
    - backend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The diary of implementation F of WebAssembly exception handling: what was done, what failed, the decisions and the commits."
LastUpdated: 2026-12-08T00:00:00-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## The request (verbatim)

> You are agent F of a group working on the same feature in separate worktrees. Your ticket is CTK-032-F; create it
> first with:
>
>     docmgr ticket create-ticket --ticket CTK-032-F --title "Wasm exception handling, implementation F"
>
> Your brief is the CTK-032 ticket's design-doc/01-brief.md in this worktree (ttmp/2026/12/07/CTK-032--*/design-doc/01-brief.md);
> its design-doc/02 lists facts about the code as it is. Read both, then do the work the brief describes in this
> session: design what you need, implement it, test it as the brief says, and keep your diary and friction log as you
> go. Your branch started from d02bca240a9a; use that commit as the gate's base (--base d02bca240a9a). Your time is
> limited to about 1 hour; commit working states as you reach them, so that what you have is on your branch when the
> time ends. When you finish, end with a short summary: what works, what does not, your last commit, and the gate
> requests you made.

## 00:00 Reading the brief

Created the ticket (`docmgr ticket create-ticket --ticket CTK-032-F …`, which put it under `ttmp/2026/12/08/` because
of today's date; the brief's examples say `ttmp/2026/12/07`). Read `design-doc/01-brief.md` and
`design-doc/02-landscape-what-exists-for-exception-handling-today.md`.

The scope the brief asks for is large: decoder, validator, interpreter, and two native backends (x86-64, AArch64),
with the proposal's spec tests pinned and passing on all three engines. In one hour that cannot all be done. I decided
the order by what is verifiable and what everything else builds on:

1. **decoder and validator** first (they are the contract every later layer reads, and they are fully testable on
   their own),
2. then the interpreter's unwinding,
3. then native unwinding.

The plan below is the design I started from; what I got through in the hour is marked in "What is done".

## The design (what I chose, and why)

### Module representation (`packages/mid/src/module.ts`)

- `TagType = { type: number }`, the type index of a function type with no results. Tags get their own index space,
  `WasmModule.tags` (the tags the module defines) and `tagTypes(m)` / `tagFuncTypes(m)` (imported tags first), as the
  spec does for functions, tables, memories and globals. This keeps the decoder's `TagType` exactly the binary form and
  leaves the resolution of the type index to the validator, as for a function import.
- `RefType` gains `'exnref'`, so `isRef` and everything that tests reference-ness (locals, results, tables,
  `ref.null`, `select`, `ref.is_null`) follows without a special case.
- `Features.exceptions`, `false` in `WASM1`, `true` in `WASM2`, following how every other proposal is gated. The v1
  spec suite therefore still refuses a tag section (`malformed section id`) and the v2 suite accepts it.
- `Instr.catches?: CatchClause[]` for `try_table`; `CatchClause = { kind, tag?, label }`. The instruction list stays
  flat (the body follows, then its `end`), like `block`/`loop`/`if`.

### Decoder (`apps/wasm/src/binary.ts`)

- Section order becomes `[0,1,2,3,4,5,13,6,7,8,9,12,10,11]` (tag 13 between memory and global, per the spec); ids above 13
  are still `malformed section id`, and 13 needs `Features.exceptions`.
- 0x69 decodes as `exnref` in `valType()` and `refType()` when exceptions are enabled; otherwise `malformed value type`
  / `malformed reference type`, which is what the proposal's `assert_malformed` tests for a 1.0 engine expect.
- Tag imports (kind 4) and tag exports (kind 4), the tag's attribute byte (`0x00`, else `malformed tag attribute` — the
  message is mine, not the spec's) followed by the type index.
- Opcodes 0x08 `throw` (a tag index), 0x0a `throw_ref`, 0x1f `try_table` (block type, clause vector, body, `end`), all
  gated by the `exceptions` feature through the existing `proposal` mechanism in `opcodes.ts`.
- The catch clause's attribute bytes 0x00–0x03 (`catch`, `catch_ref`, `catch_all`, `catch_all_ref`), else
  `malformed catch clause`.

Why: everything above is a mechanical extension of the shapes the decoder already has, and each refusal is a spec
`assert_malformed` case that the spec tests will ask for.

### Validator (`apps/wasm/src/validate.ts`)

- `Context.tags: FuncType[]` — the resolved tag types, imported tags first; `unknown tag N` when out of range.
- `throw x`: pops the tag's parameters, then unreachable. `throw_ref`: pops an `exnref`, then unreachable.
- `try_table bt ct*`: the block type decides the parameters and results; it is then a control frame like `block`
  (branchable, its label types are its results), and it is *unreachable* after a `br` to it, like a block.
- The catch clauses are validated **before** the try_table's own frame is pushed: per the spec's rule
  (`document/core/valid/instructions.rst`, `valid-try_table`), the clauses are validated under the *enclosing* context
  `C`, so the try_table's own label is not in scope for them (`C,\CLABELS\,[t_2^*]` is only used for the body). This
  is the one rule that is easy to get wrong; a test pins it (a `catch_all_ref 0` inside a block whose label is the
  block's, not the try_table's).
- `catch x l`: label types = tag parameters; `catch_ref x l`: tag parameters then `exnref`; `catch_all l`: `[]`;
  `catch_all_ref l`: `[exnref]`; anything else `type mismatch`.
- A tag whose type has results is invalid: `non-empty tag result type` (the proposal test's message).

### Execution: what I would have done, and what is there now

The interpreter runs mid IR through the toolkit's `Module.run`, a block-following loop; traps are JavaScript exceptions
and the only unwinding that exists (`apps/wasm/src/runtime.ts:172`, `Trap` in `packages/mid/src/numeric.ts:15`). Two
candidate designs, which I record for the next round (the second is what I would implement):

1. **A handler stack in `Module.run`.** Add a per-invocation handler stack to the toolkit's run loop and let `throw`
   throw a JS exception that the loop catches and turns into a jump to the innermost matching handler block. Clean, but
   it is a semantic change to `packages/toolkit` (its tests, guide, QuickJS rules and `test:dist` all apply), and the
   mid ops have no way to name blocks generically.
2. **The setjmp-style flag scheme inside `apps/wasm`'s translator**, which needs no toolkit change, the same shape as
   `apps/c/src/lower/sjlj.ts`: the instance (the mid runtime context) carries a *pending exception* (`{tag, values}`);
   `throw` lowers to an op that publishes the exception and returns the function's dummy results; after **every call
   inside a try region** the translator emits a check of the pending slot that branches to a per-try_table *dispatch
   chain*: innermost clause match → the handler block with the clause's values (and an `exnref` for `_ref`), else the
   next enclosing try_table's dispatch, else return with the pending exception still set. `catch` handlers clear the
   pending slot when they take it. `throw_ref` re-publishes a stored exception. Costs: dummy return values, one extra
   block per try_table and a check per call, which is why a backend would rather have real unwinding.
3. **Native unwinding.** With no frame pointer chain and no unwind tables (`x64/ir.ts:28` makes `rbp` an ordinary
   allocatable register), the realistic minimal design is the same flag scheme at the ABI level (an extra status in a
   fixed register or in the runtime's context struct, every call site checking it), with the handler dispatch emitted
   per function; the alternative is a per-try_table `setjmp` buffer registered in the runtime of
   `apps/wasm/src/native/runtime.c`, which costs a call per try entry and needs a hand-written `setjmp` in the
   generated code. Both are multi-day changes across `packages/backend/src/{x64,a64}` and the C runtime, and neither
   fits in this session.

**What is there now:** the translator raises `UnsupportedError('exception handling is not implemented by the
interpreter: …')` for `throw`, `throw_ref` and `try_table`, so a validated module that uses them is reported as
*unsupported* by the spec runner (`apps/wasm/src/spec/runner.ts`) instead of crashing, and `compile()` gives a clear
message. `Tag` objects exist in the runtime (`apps/wasm/src/runtime.ts`) and instantiation links tag imports and
exports, so a module with tags and no exception instructions instantiates.

## What is done in this session

- Decoder: tag section, tag import/export, `exnref`, `throw`, `throw_ref`, `try_table` + 4 catch clauses, feature gate.
- Validator: tag index space, `throw`, `throw_ref`, `try_table`, the catch clauses, `non-empty tag result type`.
- Runtime: `Tag` class, tag imports/exports in instantiation; the wasm encoder (`packages/backend/src/wasm/encode.ts`)
  writes the tag section and tag imports/exports so the round-trip suites keep working; x64 and rv32 refuse tag imports
  (they cannot link them yet).
- Tests: `apps/wasm/test/eh.test.ts` (12 tests: decode, malformed refusals, Wasm 1.0 refusals, the validator's rules),
  `test/asm.ts` extended (tags, tag imports/exports, `exnref`, `throw`, `throw_ref`, `try_table` and its clauses),
  `test/decode.test.ts` updated (0x0d is now the tag section; 0x0e is the first section id that is malformed).

## What failed / what I did not get to

- Not done: interpreter execution, native unwinding, the proposal's spec tests pinned and fetched (the gate data pin
  for `test/core/tag.wast`, `throw.wast`, `throw_ref.wast`, `try_table.wast` and the `assert_exception` command in the
  runner), the legacy instructions.
- `packages/mid/test/opt.test.ts` and `packages/mid/test/profile.test.ts` build a `WasmModule` literal and needed
  `tags: []`; `apps/wasm/test/random-cfg.ts` the same. (Found by `npx tsc --noEmit`.)

## The first gate run found a real mistake: exceptions do not belong in `WASM2`

`npm run -s gate -- test --base d02bca240a9a --detach` submitted as `r1150`; `npm run gate -- wait r1150` failed:

```
fail     test/apps/wasm @x64
  test at test/spec.test.ts:35:5
  ✖ spec v2 binary
    actual: [
      'binary:113 assert_malformed: expected "illegal opcode", got "unexpected end of section or function"',
      'binary:652 assert_malformed: expected "malformed import kind", got "unexpected end of section or function"',
      'binary:662 assert_malformed: expected "malformed import kind", got "unexpected end of section or function"'
    ]
```

and, from the same run, `typecheck/tools/bench @x64` failed with
`apps/c/src/lower/program.ts(318,11): error TS2741: Property 'tags' is missing in type …` (the bench jobs then had no
outcome, because the binary they need was never built).

Both are mine:

1. I had set `exceptions: true` in `WASM2`. But the `v2` suite (`apps/wasm/src/spec/data.ts`) is the *2.0 draft* of
   March 2024, in which opcode 0x08 and import kind 4 are illegal, and its `assert_malformed` cases say `illegal
   opcode` and `malformed import kind`. With exceptions on, 0x08 is `throw` (which then wants a tag index and runs out
   of bytes: "unexpected end of section or function") and kind 4 is a tag import. **Fix:** `WASM2.exceptions` stays
   `false`, and `WASM2_EH = { ...WASM2, exceptions: true }` is the set a 3.0 engine decodes with; the exception tests use
   it. This also matches the brief: the spec tests to pin are the proposal's own scripts, run with a feature set that
   has exception handling — not the v2 suite's.
2. `apps/c/src/lower/program.ts` builds a `WasmModule` literal and needed `tags: []`. (`npx tsc --noEmit -p <workspace>`
   per workspace found it; the typecheck of `apps/wasm` alone did not, because apps/c is a separate workspace that
   `apps/wasm`'s tsconfig does not include.) Lesson for the next round: after changing a type in `packages/mid`, run
   `tsc --noEmit` for every workspace, not just `npm test` of the app being edited.

`apps/wasm/test/decode.test.ts` now records this: the tag section is malformed in 1.0 *and* in the 2.0 draft, and
decodes with `WASM2_EH`.

## Commits

- `1f901ba` CTK-032-F: decode and validate WebAssembly exception handling
- `c5ec054` CTK-032-F: diary, design note and friction log
- `e40bb86` CTK-032-F: exception handling is a 3.0 feature set (WASM2_EH), not part of the 2.0 draft

## Gate requests

- `r1150`: `npm run -s gate -- test --base d02bca240a9a --detach` — **failed**: `test/apps/wasm @x64` (the v2 spec
  suite's three messages) and `typecheck/tools/bench @x64` (`tags` missing in apps/c). Diagnosed and fixed above.
- `r1162`: `npm run -s gate -- test --base d02bca240a9a --detach` after the fix — **PASS** after 4:18, 787 items:

```
pass  test/packages/mid @x64               uu        checks-off 63, checks-on 63
pass  test/packages/backend @x64           uu        checks-off 12, checks-on 12
pass  test/apps/c @x64                     uu        checks-off 221 (1 skipped), checks-on 221 (1 skipped)
pass  test/apps/wasm @x64                  uu        checks-off 276 (2 skipped), checks-on 276 (2 skipped)
pass  test/apps/wasm @arm64                bling     checks-off 278, checks-on 278
pass  typecheck/apps/workbench @x64        uu        ok 1
pass  typecheck/tools/bench @x64           uu        ok 1
pass  spec/native @x64                     uu        v1 18830 (430 skipped), v2 52811 (1112 skipped)
pass  spec/native @arm64                   bling     v1 18830 (430 skipped), v2 52811 (1112 skipped)
pass  bench @x64, bench @arm64             (13 programs each, the same counts as before)
```

  The spec counts are the pinned expectations (`v1: 18830`, `v2: 52811`), unchanged: nothing in the 2.0 suites uses
  exception handling, and a module that does is reported *unsupported* by the translator rather than run.
