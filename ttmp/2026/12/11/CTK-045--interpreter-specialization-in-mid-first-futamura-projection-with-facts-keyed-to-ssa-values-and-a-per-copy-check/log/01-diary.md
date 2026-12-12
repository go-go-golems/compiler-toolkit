---
Title: Diary
Ticket: CTK-045
Status: active
Topics:
    - compiler
    - mid
    - specialization
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-11T21:07:00.807844626-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

Entries are in chronological order. Commands are shown with their real output, abridged where marked.

## 2026-12-11 21:00 — The request, and orientation

The user's requests, verbatim, as the coordinator relayed them:

1. "can we modify quickjs to compile its bytecode to our intermediate representation ? like, we can compile quickjs to
   emit our bytecode and then compile quickjs to our bytecode for example, for a full meta loop"
2. "can we translate quickjs bytecode/VM/IR into our own IR with a compiler pass? why pass trough typescript?"
3. "ok make an artifact to explain this to me, in a textbook authoring style, with worked out examples."
4. (after a comparison with pulseengine.eu's Wasm Research Day 2026 talk) "sure, and facts keyed"

The coordinator's brief: design the pass (design-doc/01), then spike step 1 (the toy interpreter, specialized by a mid
pass, optimized, run natively, every copy checked) and step 2 (facts keyed to SSA values on a tagged toy: the loop
counter's tag and overflow checks removed, each fact used validated), stop, and assess QuickJS. The testing rule from
the user: "make sure to tell the workers not to overtest and instead move swiftly with targeted tests (using the gate
runner scripting capabilities to the best of your abilities, and assessing midcourse how well the testing is going or
if it's slowing us down)."

Two messages from the coordinator arrived while I read the code:

- CTK-JS-020 (branch `ctk-js-020/quickjs-futamura`) will apply this pass to QuickJS's `JS_CallInternal` and may merge
  this branch early: record the pass's API (intrinsics, entry point, facts) in the design doc early, push regularly,
  and list in the assessment what QuickJS needs from the pass. Do not start QuickJS here.
- From the user: "functions who exist at build time can also be folded as constants". Add a fact kind "this value is
  the constant object X", proven (constant memory, a const binding, a store-free scan) or guarded (an identity check
  with a fallback edge), attached to the refined value on the guard's success edge like `refine`. Its consumer is the
  interpreter's call handler. Implement on the toy only if cheap; otherwise a design section.

Worktree: `git worktree add -b ctk-045/specialize ../compiler-toolkit-wt/specialize origin/main` at 8be63b2 (local
`main` was behind origin; the base is 8be63b2). `npm install` in the worktree.

What I read: `packages/mid/src/{ir,facts,ssa,legalize}.ts`, `opt/{pipeline,simplify,util,alias,inline,licm,gvn,ranges}.ts`
(headers and the parts named below), the toolkit guide's sections on block parameters, side tables (`tk.attr`), and
`module.run`'s interpreter (packages/toolkit/src/ir.ts), and `apps/c`'s README, `src/index.ts` (compileProgram),
`sema/builtins.ts` and `lower/builtins.ts`. Findings that shape the design:

- mid already has *facts*, but as attributes of operations (`nsw`, `nuw`, `exact`, `inbounds`, …), checked by the
  interpreter as poison. Nothing attaches a property to an SSA value independently of the op that made it.
- `tk.attr(name)` is a side table keyed by value, held weakly; without `follows: 'replace'` an entry does not move to
  a replacement; clones copy entries. That is the storage the facts design wants.
- No pass does scalar replacement of frame slots into SSA (gvn forwards stores to loads within its scope;
  `deadSlots` removes write-only slots). The specializer has to keep the interpreter's private memory abstract itself.
- ctk-c compiles the explainer's toy interpreter as expected: `pc` and `sp` are SSA values (loop parameters),
  `stack[16]`, `locals[3]` and `Ins in` are `stack.slot`s; `Ins in = code[pc]` is a 2-byte `memory.copy` into a slot.

```
$ node apps/c/bin/ctk-c.mjs toy.c -nostdlib --mid -O0     (abridged)
fn run(%0, %1) {
  entry:
    %3 = frame.enter
    %5 = stack.slot %3, size=64, align=4
    %6 = stack.slot %3, size=12, align=4
    %7 = stack.slot %3, size=2, align=1
    ...
    jump loop1(%11, %10)
  loop1:
    %13 = arg
    %116 = arg
    ...
    memory.copy %7, %16, %17
    %18 = i32.load8_u %7 align=1
    switch %18 [0 -> case5(), ..., 7 -> case12()], swexit4(%13, %116)
```

The hosted toy (printf, `sum(0..4)` and `sum(1000)`) runs natively through ctk-c already:

```
$ node apps/c/bin/ctk-c.mjs toy-main.c --run --engine native
0
0
1
3
6
499500
```
