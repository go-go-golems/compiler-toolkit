# Diary — CTK-032-D (Wasm exception handling, implementation D)

Request (verbatim, from the launch prompt): "You are agent D of a group working on the same feature in separate
worktrees. Your ticket is CTK-032-D … Your brief is the CTK-032 ticket's design-doc/01-brief.md … implement the
WebAssembly exception-handling proposal, in its final form, in this repository's WebAssembly compiler … Branch
started from 203187b76a1b."

## Design decisions (made up front, from the landscape doc)

**EH lowering: a pending-flag scheme over the existing mid IR (sjlj-style, like apps/c's lower/sjlj.ts).** No new
control constructs in mid; no interpreter changes to `module.run`; the backends need only new *op* selections, not a
new unwinding mechanism.

- mid ops added (fragment `mid-eh`): `eh.new {tag}` → exnref (allocates the exception, sets it pending);
  `eh.store {index}` (e, v) → void (writes payload word i; v128 payloads are split into two i64 words by the
  translator, floats bitcast with the existing reinterpret ops); `eh.throw_ref` (e) → exnref (null → trap, else
  pending = e); `eh.check` → i32 (1 if an exception is pending); `eh.current` → exnref; `eh.tag` {tag} → i32 (the
  process-global id of the module's tag i); `eh.tag_of` (e) → i32 (the thrown exception's tag id); `eh.payload
  {tag, ty}` (e) → tuple of the tag's params (raw words; the IR's f32/f64 values are bits already); `eh.clear`.
- Pending state: one exception slot per *engine process* (a thread-local in runtime.c; a module-global in the
  interpreter), because a throw in an imported module's function must reach the caller's check.
- Translation: `throw t vs…` = eh.new + eh.store i + br to the innermost enclosing try_table's dispatch block (or
  the function's unwind-return). A `try_table` gets a dispatch block D: `e = eh.current; tg = eh.tag_of(e)`;
  compares against each `catch` clause's `eh.tag {tag}`; a match extracts `eh.payload` and jumps to the clause's
  label; `catch_all` is last; no match propagates to the outer dispatch block or the unwind-return. After every call
  to a *may-unwind* function (computed from the module: throw/throw_ref, call_indirect, or a call to a may-unwind
  function; imports count as may-unwind), `eh.check` branches to D or the unwind-return. Unwind-return returns dummy
  values. The exception object is never freed (a leak, acceptable for tests; noted as a decision).
- exnref is a reference type like externref: null or an exception object (interpreter) / pointer (native, 0 = null).
- Tags: `TagInst {id, type}` per instance (imports resolve to the exporter's object, so identity is shared);
  ids from a process-global counter, both engines.

## Log


## Session log

- Read the brief and landscape doc; designed the pending-flag EH lowering (see the design decisions above).
- Implemented types + decoder + validator + mid EH ops + translation + interpreter: commit bdfca2b. All 6 hand
  tests in apps/wasm/test/eh.test.ts pass (catch across a call, catch_all_ref + throw_ref rethrow with a saved
  exnref, nested try_tables, throw_ref null trap, exnref locals/globals/params).
  Wrong turns, kept here so they are not repeated: the tag section's order is [.. 5, 13, 6 ..] (between memory and
  global; I first put it after the data count section); a tag *import* is `0x04 <attribute byte> <type index>` and
  also needs the features.exceptions gate; asm.ts's `blockType` treats a number argument as a *type index* (sleb),
  so tests must pass the string 'i32'.
- Implemented the native side: ABI v2 (tags in ctx + descriptor), runtime.c EH state and functions, eh.* select
  cases for x64 and a64: commit 7d32054. apps/wasm full local suite green (both modes), npm test green at root.
- Decision: the may-unwind checks (eh.check after calls) are emitted only when features.exceptions — a module
  compiled without EH cannot have a pending exception, and this keeps RV32, the Wasm backend, benches and the
  round-trip suites untouched. Known limitation (noted): a non-EH module calling an imported function that throws
  loses the exception at that boundary; no existing suite does that, and the EH suite compiles every module with
  the feature.
- Decision: exception objects are malloc'd and never freed (native) — a leak, acceptable for the spec tests;
  the interpreter holds them in JS.
- Next: run one EH module end-to-end on the native engine (build path), then pin the spec tests (wabt wast2json)
  and wire the `eh` suite into the gate via the ticket's gate/ scripts; then AArch64 spec run.
- Pinned the spec EH tests (spec repo at 4be0857, wabt 1.0.42, both sha256-pinned; the conversion adjustments are in
  ehdata.ts's header comment) and wired the `eh` suite into the runner; commit e693b3d. Interpreter: 98 passed,
  0 failed (2 message mismatches on throw.wast's detailed type-mismatch texts, which the runner tolerates).
- Native x64 debugging (the long part): the suite initially crashed the host. Root cause, found after bisecting with
  hand-built scenarios (apps/wasm/scratch-eh.ts, since removed): the `rtcall` helper in select prepends the context
  register to every runtime call, but the EH runtime functions that take no context (eh_check, eh_current, eh_clear,
  eh_tag_of, eh_throw_ref, eh_payload1) were declared without one, so `ctkw_eh_tag_of` received the context *as the
  exception*. One more instance of the same shape: ctkw_eh_payload1's C declaration still had a ctx parameter. Fixed
  in x64 and a64 (commit 3b40ae0). Along the way: CTKW_EXCEPTION (4) collided with CTKW_TRAP_INVALID_CONVERSION
  (4), turning trapping float truncations into exceptions in the host — moved to 100.
- Result on x64: tag, throw, throw_ref, try_table all pass natively (98 passed, 0 failed); the whole monorepo's
  `npm test` is green in both modes.
- Next: the a64 engine through the gate (bling), the gate suite wiring, and the final gate requests.
