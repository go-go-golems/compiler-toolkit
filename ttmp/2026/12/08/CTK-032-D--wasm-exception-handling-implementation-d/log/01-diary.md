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

