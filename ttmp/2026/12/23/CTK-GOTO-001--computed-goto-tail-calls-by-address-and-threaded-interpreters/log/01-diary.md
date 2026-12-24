---
Title: Diary
Ticket: CTK-GOTO-001
Status: review
Topics:
    - backend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://packages/mid/src/goto.ts
      Note: joinGotos, where the mistake of step 2 was corrected
    - Path: repo://packages/backend/src/rv32/emit.ts
      Note: The late copy of a goto, and slow paths near the handlers
    - Path: repo://packages/backend/src/wasm/reducible.ts
      Note: The limit of step 3
ExternalSources:
    - https://gcc.gnu.org/pipermail/gcc-patches/2005-January/161032.html
Summary: How the computed goto and the interpreters were built and checked, what went wrong, and what to review first.
LastUpdated: 2026-12-23T15:45:00-05:00
WhatFor: Trace the claims of the pull request to commands and results.
WhenToUse: Before reviewing computed goto, tail calls by address, or the interpreters of packages/meaning.
---

# Diary

The work was done by Claude in a chat with Manuel, in a cloud workspace without access to uu and bling. It continues
CTK-MEANING-001. Steps 1 to 4 were written down at the end of the work, from notes. Where they mention a failure, its
exact output was not kept.

## Step 1: Derive interpreters from the meanings of ops

An op's meaning already gives its `eval` and its lowering to Mid. It also gives a handler of a bytecode interpreter:
load the operands, run the meaning, store the result. So the package can make the instruction format, the assembler,
the decoder and the interpreter for an IR whose ops have meanings.

### Prompt Context

**User prompt (verbatim)**

> Could we also derive interpreter / threaded interpreter / predecoding and direct threaded interpretation?

**Assistant interpretation** Build a prototype of all of these from the meanings, and measure them.

**Commit (code)** acdad63, "packages/meaning: prototype of interpreters made from the meanings"

### What I did

- `src/code.ts`: a packed and a decoded layout for an instruction, and an assembler for functions.
- `src/machine.ts`: the interpreter and the decoder as Mid programs. A handler goes on by one shared switch, by a switch
  of its own, or by a tail call.
- Wrote the same interpreters in C, to have something to compare with: `scripts/02-in-c.ts`.

### What worked

- Mid's specializer turns the interpreter and one fixed program into a compiled function, and `compare` proves it equal
  to the program: `scripts/04-specialized.ts`.

### What didn't work

- Direct threading was not possible. Mid had no code addresses, and RV32 had no tail calls. The best interpreter on the
  P4 model was the plain one with a shared switch.
- A switch in every handler made the Wasm emitter take minutes, or not finish.

## Step 2: Computed goto in Mid

Mid now has four operations for code addresses, as a fragment that a program adds to its Mid. The backends for x86-64
and RV32 compile them to jumps through a register. Everything else gets a switch.

### Prompt Context

**User prompt (verbatim)**

> Can we make a mid extension / variant that has computed go to?

**Follow-up (verbatim)**

> Can you explain the wasm issues, and can we improve native tail calls ?

**Assistant interpretation** Add the extension, make indirect tail calls cheaper on x86-64, add them to RV32, and
explain and fix the growth of Wasm code.

**Commit (code)** 5f3adc7, "packages/mid: computed goto as an extension, and tail calls by address"

### What I did

- `packages/mid/src/goto.ts`: `goto.label`, `goto`, `tail.label` and `tail.goto`, and `joinGotos`, which leaves one goto
  per function.
- The emitters copy the block with the goto into the blocks that jump to it, after registers are assigned.
- `packages/backend/src/common/tables.ts`: for a table that never changes, a table of code addresses per type. An entry
  that must not be called is the address of a trap.
- Tail calls on RV32, for arguments that fit in registers.
- Slow paths of bounds checks near the handlers, in RV32 functions with a goto.

### Why

- With several gotos, the moves between a goto and a handler have no place to go. One goto per function solves that for
  the register allocator, and the late copy gives every handler its own jump again. GCC does the same.
- A separate fragment keeps standard Mid small. A tool that does not know the operations gets a switch.

### What worked

- On the P4 model, the threaded interpreter takes 25.5 cycles for a bytecode instruction instead of 29.6
  (`scripts/01-interpreters.ts p4`, a machine of 20 instructions, the middle of three programs).
- An indirect tail call on x86-64 went from 11 instructions with 7 loads to 4, or to 2 when the index is a byte.

### What didn't work

- 10 of 982 random functions computed something else on both native backends. Each had a goto with a single target. A
  backend makes the moves of such an edge before the jump, and one of them overwrote the register with the address.
  `joinGotos` now turns this goto into a plain jump, and there is a test.
- The first random test turned the switches of finished functions into gotos. That broke the dominance of values, so
  the generator in `apps/wasm/test/random-cfg.ts` makes gotos itself.
- With 53 instructions, the first threaded interpreter was no faster than a switch on the P4 model (34.2 cycles).
  Conditional branches reach 4 KiB, and all slow paths were at the end of the function. With the slow paths near the
  handlers it takes 26.2 cycles.

### What was tricky to build

- A bounds check on RV32 can cover a later one in the same block, with labels that exist once. A copy of the block
  makes its checks in full.
- A function without a stack frame on some paths: the copy is made only between blocks that both have the frame, or
  both do not.

### What warrants a second pair of eyes

- The late copy in `case 'jump'` of both emitters.
- `constantTables` in `common/tables.ts`. If it calls a table constant that is not, a tail call goes to an old function
  without a check.
- RV32: `tailjmp` and `tailjmpr` keep the argument registers reserved until the jump.

## Step 3: Wasm code that grows without end

A loop in Wasm has one entry. With a switch in every handler, the handlers form a loop with many, and the emitter
copied blocks until one was left. The limit was on each copy alone.

### Prompt Context

**User prompt** See the follow-up in step 2.

**Commit (code)** d8a79eb, "packages/backend: bound what making a loop reducible for Wasm may copy"

### What I did

- `splittingCost` tries the splits on a sketch of the loop first. Past 4,000 values in all, the loop gets a dispatch.
- The targets of a dispatch share its parameters.

### What worked

- `scripts/03-wasm-splitting.ts` printed this:

```text
7 handlers: 2713 bytes with a limit on each split, 2713 with one on their sum
8 handlers: 8439 bytes with a limit on each split, 8439 with one on their sum
9 handlers: 27747 bytes with a limit on each split, 1187 with one on their sum
10 handlers: 94999 bytes with a limit on each split, 1429 with one on their sum
```

- With 53 handlers, the interpreter went from 843,464 to 42,664 bytes, and one turn of the first loop from 52.8 to 14.2
  ns.

### What I learned

- Tail calls in V8 stay slow for reasons that a Wasm file cannot change. Of the 36 instructions on the usual path of
  the `add` handler, 14 do the handler's work. The rest are a stack frame, a stack check, and the test of the table
  element.

## Step 4: Direct threaded interpreters, and tests of all of them

The generator makes interpreters with both kinds of address now, and every interpreter is tested on every engine.

### Prompt Context

**User prompt** See step 2.

**Commit (code)** d85aa8d, "packages/meaning: direct threaded interpreters, and tests of all of them"

### What I did

- `next: 'goto'` and `next: 'tailgoto'` in `src/machine.ts`.
- `test/machine.test.ts`: eight interpreters for each of two machines run random programs in Mid's interpreter, on V8,
  in the RV32 emulator and as x86-64 code.

### What worked

- With `CTK_MACHINE_PROGRAMS=200` and `CTK_RANDOM_CFGS=2000`, the two random tests pass.
- `scripts/04-specialized.ts` printed this for the default 600 programs and seed 1:

```text
20 instructions, cheap ops: equal
20 instructions, dear ops: equal
20 instructions, branches: equal
20 instructions, 600 random programs: {"equal":600,"different":0,"unknown":0}
53 instructions, cheap ops: equal
53 instructions, dear ops: equal
53 instructions, branches: equal
53 instructions, 600 random programs: {"equal":600,"different":0,"unknown":0}
```

  Seed 2 left one program open on each machine, and seed 3 none.

## Step 5: The guides, this ticket, and the pull request

The guides are in the repository, and their examples are tests. The measuring scripts were cleaned and run again for
this ticket.

### Prompt Context

**User prompt (verbatim)**

> Create another user and implementation guide about that

**Follow-up (verbatim)**

> open PR, we sohuld have github connected now

It answers the question whether to open this work as a second pull request, after the one of CTK-MEANING-001.

**Commit (documents)** d5a9582, "packages/mid: guides to computed goto and tail calls, with their examples as tests"

### What I did

- `packages/mid/docs/computed-goto.md` and `computed-goto-implementation.md`. `packages/meaning/test/guide.test.ts` runs
  their examples, because Mid's own tests have no backend.
- Corrected a sentence in `packages/mid/README.md`. A loop that contains a goto is never copied, but a loop inside one
  handler is optimized as usual. A test function with such a loop showed it.
- Checked the merge with `main` at 1c3b9de, which had just taken in #129 and #130.

### What worked

- `npm run -s gate -- test --base ctk/meaning --suites test,typecheck,spec,bench,jvm,front --arch x64 --here` on the
  final compiler code, d85aa8d, tree 69146889e5f2: "PASS", 695 items. Among them are the tests of the six changed
  workspaces, 20 type-checks, the Wasm spec suites as native code (18,830 and 52,811 assertions, and 205 for
  exceptions), and the checksums of the benchmarks.
- The tests of the apps that depend on these packages passed in `checkpoint` runs on the same compiler code: `apps/c`
  (228 per mode), `apps/common-lisp` (972), `apps/scheme` (105), `apps/elixir` (28), `apps/typed` (43), `apps/halide`
  (18), `apps/jvm`, `packages/jvm`, `apps/scx`, `os/textbook` and `os/pulse`.
- The branch merged with `main` at 1c3b9de, tree 12c2a253120a: a `checkpoint` of 807 items passes. They are the tests
  of all packages, of the apps above and of `os/*`, 40 type-checks, and the Wasm spec suites again. `apps/c` needed a
  second request, with `CTK_THIRD_PARTY` set to the folder where its sources are.

### What didn't work

- `tools/gate` failed first: "the plans differ from fixtures/plans.json in 4 places". The tests of the interpreters had
  made `packages/meaning` depend on `packages/run`, and the recorded plans did not know it. They were recorded again.
- The new section in `packages/mid/README.md` was at the place where #129 added one. It is at the end of the file now,
  and the merge has no conflict. Mid's new `continueAt` copies a part of a function. It refuses a goto, because
  `copyTerminator` does: "no copy for terminator goto".
- These suites did not run here:
  - `ladder/js` and `test/tools/bench-js` need Node 22.23.5 from nodejs.org, and `test/apps/qjs` needs QuickJS from
    bellard.org. This workspace cannot reach either.
  - `realworld/*` and `test/apps/workbench` need the sources of Lua, SQLite, Doom and Zstandard.
  - `test262/js` was stopped after four minutes, because it would have taken hours on two cores. `test/apps/js`,
    `stress/js-gc`, `bench-js` and `bench-js-programs` were not started for the same reason.

### Code review instructions

- Read sections 1 to 4 of the implementation guide with `packages/mid/src/goto.ts` and
  `packages/backend/src/common/tables.ts` open.
- Run `npm test -w packages/mid -w packages/backend -w packages/run -w packages/meaning`.

### What should be done in the future

- Run `npm run gate -- pr` on uu and bling.
- Run an interpreter on a P4 board. Section 8 of the implementation guide lists more.
