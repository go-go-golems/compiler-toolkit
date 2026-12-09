---
Title: What the ctk-js handoff is
Ticket: CTK-038
Status: active
Topics:
    - compiler
    - javascript
    - typescript
DocType: analysis
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "What ~/Downloads/ctk-js-handoff.zip contains and proposes: apps/js, a JavaScript engine in V8's shape on the toolkit (milestone 1 spike patch, tjs and rtq designs), and what was checked against this repository"
LastUpdated: 2026-12-08T17:12:02.382863116-05:00
WhatFor: ""
WhenToUse: ""
---

# What the ctk-js handoff is

## In one paragraph

The zip hands off a new application for this monorepo, `apps/js`: a JavaScript engine written in TypeScript on the
toolkit and built in the same shape as V8. It does not parse JavaScript. It reads the Ignition bytecode that node 22
prints with `--print-bytecode`, turns it into an SSA IR whose ops can evaluate themselves (so that IR is the
interpreter), and compiles the functions that compute only on small integers down through mid to WebAssembly, x86-64,
AArch64 and RV32. Every part of an engine that it doesn't own yet (parser, values, objects, collector, library) is
borrowed from node or from the JavaScript process the toolkit runs in, and a 14-step roadmap replaces the borrowed
parts one at a time. The zip holds a working spike of the first three steps as one uncommitted patch, three long
design documents, and a work order for another agent: land milestone 1 (Phase A), then grow the runtime language rtq
until its first builtin compiles from source (Phase B).

## What is in the zip

| File | What it is |
| --- | --- |
| `README.md` | The work order: setup, Phase A and Phase B, pitfalls, what to report back, and a ready-made prompt for Claude Code |
| `ctk-js-milestone-1-spike.patch` | 54 new files, +4,577 lines, against commit `6e334e7`: all of `apps/js` (about 3,460 lines of source, tests and tools; 7 corpus programs with their captured listings and stdout) plus a `package-lock.json` entry |
| `docs/01-milestone-1-guide.md` | The main design (1,524 lines): roadmap, V8's execution model, the toolkit, one function end to end, the components, and the tasks and definition of done for milestone 1 |
| `docs/02-tjs-typed-js-ir-step-3.md` | tjs, the typed IR between the JavaScript-level IR and mid: representations, checks, frame states, check elimination, lowering |
| `docs/03-rtq-runtime-language-step-4.md` | rtq, a Torque-like language for the runtime (the generic operations), compiled to mid through a TypeScript library |
| `docs/img/*.png` | Five diagrams: roadmap, milestone-1 pipeline, the three IR levels, check-elimination counts, where rtq sits |

A copy is kept in this ticket under `sources/ctk-js-handoff/`. The zip's sha256 is
`9b48af8b8a1a748be8de077301cc3533aea05c18973e5a700a615b45dec23c9c`.

## The idea: borrow everything, then own it piece by piece

A JavaScript engine needs a front end, a value representation, an object model with a collector, a library and an
executor. Building all five before anything runs means months with nothing to test, so the design starts with all five
borrowed:

- **node is the front end.** V8 already compiles every function to bytecode and prints it, so real programs have a
  front end on day one. The bytecode format is internal and changes between V8 versions, so the project pins exactly
  node v22.23.5 (V8 12.4.254.21), and the importer refuses any other version. Only capturing needs that node; everything
  after reads committed `.listing` files.
- **The host process supplies values, objects, GC and library.** A toolkit op carries an `eval`; if the eval of `add` is
  `(a, b) => a + b`, the IR interprets with JavaScript's real semantics. The runtime interface `IgnRuntime` (globals,
  contexts, closures, calls) is the seam: today its one implementation, `HostRuntime`, uses host objects, and closures
  are real host functions, so callbacks into `Array.prototype.map` and the like just work.

Each later step swaps one borrowed part for an owned one, and the test is always the same differential one: every corpus
program prints exactly what node printed, compared as a string, with no normalization.

## The pipeline of milestone 1 (steps 1 to 3)

1. **Capture.** A small driver runs the program under node with `--print-bytecode` and writes `x.listing` and
   `x.stdout` (stdout must go to a file, not a pipe, or listings get cut).
2. **Import.** Parse the listing, decode every instruction from its bytes with a table generated from V8's
   `bytecodes.h`, and require that each decoded instruction prints exactly as V8 printed it. Functions are linked through
   constant pools by their SharedFunctionInfo addresses. Constants the text can't give exactly (fractional numbers,
   non-ASCII strings, array/object literal contents) are refused, not guessed.
3. **Translate to ign.** One ign op per JavaScript operation (48 in the spike), not per bytecode. Registers and the
   accumulator become SSA values via the toolkit's SSA builder, so the 50%+ of bytecode that only shuffles values
   disappears. Feedback-slot numbers are kept as attributes for later steps. The spike translates 113 of the 191
   relevant bytecodes; milestone 1 should reach 150.
4. **Interpret.** `module.run` over ign with a `HostRuntime` context. No interpreter code was written; the evals are
   the interpreter. All 7 corpus programs print what node printed.
5. **Speculate into tjs.** If every value of a function can be an int32 or a bool, it becomes a tjs function: same
   operations, typed, each arithmetic op a *checked* op listing the checks that keep it equal to JavaScript (overflow,
   zero divisor, -0, inexact division, unsigned shift).
6. **Eliminate checks.** A dominator-tree walk learns ranges and non-zero facts from branch conditions and drops checks
   they make impossible (for example `i + 1` after `i < n` can't overflow).
7. **Lower to mid and compile.** Each tjs op becomes a fixed mid sequence; each remaining check branches to a `bail`
   block containing `unreachable`. mid's optimizer and the existing four backends do the rest.

**The contract for compiled code:** for int32 arguments it returns exactly JavaScript's result or traps, never a
different number. A trap makes the caller rerun the whole call on the interpreter. That restart is sound only because
compiled functions have no side effects and call only other compiled functions. `sum(100000)` shows it: the 32-bit
sum overflows, all three compiled forms trap, the interpreter answers `4999950000`. `fib` shows the payoff: one call
into WebAssembly and the recursion stays there, since V8's `Immutable` context-slot marking proves which function the
recursive call reaches.

## tjs (the step-3 document)

Why a third IR: ign has no types and mid has no notion of a JavaScript value, a guard, or where to resume if a guard
fails. The spike's first version lowered ign straight to mid and lost those decisions (for example, mid's optimizer
couldn't remove a zero-divisor check in `gcd` that a loop condition made redundant). tjs makes them explicit:

- every value has a representation (tagged, int32, float64, bit), and conversions are ops;
- every assumption is a checked op whose check list is the unit of optimization;
- every checked op takes a frame state value, which in step 3 is "restart at entry with these args" and in step 10
  becomes "resume at this bytecode offset with these registers" (real deoptimization);
- every op has an eval, so tjs is checked against ign on the toolkit's interpreter.

The design's long-term argument: the baseline compiler (step 7) and the optimizing compiler (step 10) become one
compiler with two speculation policies, "speculate nothing" and "speculate from feedback", instead of V8's separate
Sparkplug and Maglev/TurboFan. It also proposes mid overflow ops (`i32.add_overflow` and friends) so x86-64 and AArch64
can use `jo`/`b.vs` instead of the current four-op test, and side exits as ordinary calls to an imported `deoptimize`,
so no backend has to describe its register allocation.

## rtq (the step-4 document)

The runtime is every operation that isn't one machine instruction: `a + b` on unknown types, ToNumber, ToInt32,
property loads that miss, allocation, library functions. Once values live on the project's own heap (step 5), host
evals can't do this any more, and the runtime must compile to mid so it runs everywhere compiled code runs and can be
inlined.

rtq is a small language shaped after V8's Torque but bound to this project's object model, not V8's C++. It keeps
Torque's useful ideas: types over tagged values (Smi, HeapObject, classes, unions with narrowing), class declarations
as the single source of heap layout, `macro` (inlined) vs `builtin` (called), `extern` bindings, labels with
`otherwise` for fast/slow paths, `typeswitch`, and an implicit context plus `transitioning` marking for calls that may
run JavaScript. It is two layers: a TypeScript library (`src/rtq/lib.ts`) that emits mid for tags, fields, allocation
and labels, and a compiler from `.rtq` source to calls on that library. Only the library exists; NumberAdd was written
against it by hand and agrees with the host's `+` on all 256 pairs of a 16-value grid, on mid's interpreter and as a
267-byte Wasm module. The prototype's tagging is an i32 with 31-bit Smis; whether to switch to i64 with 32-bit Smis is
the first open question, and Phase B starts by measuring it.

## The roadmap

| Phase | Steps | Gate |
| --- | --- | --- |
| Milestone 1 | 1 bytecode model, 2 interpreter, 3 tjs on the integer subset | corpus matches node on four engines |
| Own runtime | 4 rtq, 5 values and heap, 6 object model, 7 baseline compiler, 8 collector | no host value left on any path |
| Speculation | 9 feedback and inline caches, 10 optimizer and deopt, 11 run-time code install | tiers agree under forced bailouts |
| Independence | 12 own front end, 13 library and regexp, 14 self-hosting | the engine compiles itself |

Compatibility with V8's internal formats is explicitly not a goal; V8 is the reference for behaviour and the model for
structure.

## What the handoff asks for

- **Phase A, land milestone 1:** commit the patch as-is, then guide tasks 1-10 (ticket; regenerate the bytecode table
  from V8's header and diff; run the suite on node 24; table-driven translator plus a bytecode coverage test; the 37
  remaining bytecodes; escaped strings; import verifiers; a cap on repeated bailouts; register `apps/js` in
  `tools/gate/suites.ts`; grow the corpus to 20 programs), then tjs tasks 1-3 (review against the doc, random-argument
  test, table-driven speculation), tick the definition of done, gate, PR.
- **Phase B, rtq to a compiled first builtin:** measure and decide the tagged-value width, rtq phase 1 (more Smi ops
  with labels, Float64ToNumber, ToInt32, comparisons, Oddballs, a host-differential harness), rtq phase 2 (parser,
  checker, externs, lowering, `runtime/number.rtq` compiling to the same mid blocks as `number.ts`, error-message
  tests), PR.
- **Out of scope:** anything under `packages/` (so tjs task 6, the mid overflow ops, is deferred: "write it up and
  ask"), tjs tasks 4-6, rtq phases 3-4, step 5.

## What I checked against this repository (2026-12-08)

- **The ticket number in the handoff is stale.** The README guesses CTK-029 and the guide says CTK-029; both CTK-029 and
  every number up to CTK-037 are taken on branches and worktrees (CTK-029 is gated). This ticket is CTK-038.
- **The base is old.** `6e334e7` (the merge of PR #26) is 243 commits behind `origin/main` (`7f56903`, PR #35). The
  patch applies cleanly with `git apply --check` to `6e334e7`, to local `main` and to `origin/main`, but it adds only new
  files, so that says nothing about whether it still builds and passes against today's `packages/mid`,
  `packages/backend` and `apps/wasm`. Not run.
- **`apps/js` does not exist yet** on `main` or `origin/main`.
- **Node on the laptop is v24.18.0.** Captures need exactly v22.23.5, so here the suite would show the README's
  "42 pass, 7 skipped" per mode, not 49.
- **`apps/js` depends on `@go-go-golems/ctk-wasm`** (`apps/wasm`) as well as on the toolkit, mid and backend packages; its
  native path calls through `apps/wasm`'s native host. That's an app-to-app dependency to keep in mind.
- **A few small inconsistencies inside the handoff:** the guide's list of reserved attribute names has 7 entries, the
  README's has 12; "Inside V8", the book the roadmap follows, is a claude.ai artifact link and isn't in the zip (the
  README says nothing depends on it).
