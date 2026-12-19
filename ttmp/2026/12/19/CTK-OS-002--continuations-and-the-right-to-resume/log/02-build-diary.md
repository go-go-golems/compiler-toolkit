---
Title: Build diary
Ticket: CTK-OS-002
Status: active
Topics:
    - backend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The study of alternatives and the build of os/courier, step by step, with failures and measurements."
LastUpdated: 2026-12-19T17:37:02.49724902-05:00
WhatFor: "Follow why the design and code are as they are, and repeat the measurements."
WhenToUse: "When reviewing or continuing os/courier."
---

# Build diary

The [design diary](01-design-diary.md) records how document 01 was written, by another author. This one covers the study in [document 02](../design-doc/02-choosing-how-to-stop-compiled-code-and-how-to-hand-it-over.md) and the build. Entries are in the order the work happened.

## Step 1: Study the alternatives before building

A review of document 01 had ended with four suggested changes. Two rested on a small probe and two on reading. This step tested all four against their alternatives. Three held. The fourth, committing captured images, was replaced by a simpler argument, and the first changed in a detail that matters: the status word belongs in a global.

### Prompt Context

**User prompt (verbatim):** "ok, epand the scope to study your suggestions and alternatives. \n\nThen, implement, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)"

**Assistant interpretation:** Widen the ticket from a design for a colleague to a study of the suggestions against their alternatives, then build the result, with focused commits and this diary.

**Inferred user intent:** See portable continuations working, with choices that rest on evidence.

**Commit (docs):** 68d66f3, "docs(os): import the CTK-OS-002 design for portable continuations as handed over"

### What I did

- Made the worktree `compiler-toolkit-wt/courier` on branch `ctk-os-002/courier` from `b09a630`, and committed the ticket as it was handed over, so that later changes show as diffs.
- `scripts/01-probe-status-lowering.mjs`: the live sets of document 01's example, and a hand-written status lowering.
- `scripts/02-lowering-costs.mjs`: five lowerings of one kernel. `check` compares results on this laptop, `time` runs on uu through a `timing` request, with `gate/75-lowering-costs.ts` linked for this worktree. Request r11656, job j11657.
- `scripts/03-handoff-model.mjs`: every schedule of one hand-off under document 01's rules and under a one-decision variant.
- Wrote document 02 and marked the sections of document 01 it supersedes, leaving their text unchanged.

### Why

A lowering decides the cost of every call in every guest, and a protocol decides which failures lose a process. Both are expensive to change after the code around them exists.

### What worked

- The liveness analysis keeps `multiplier` and `n, i, s1`, as document 01 derived by hand. With `n` used after the call, `n` joins the outer frame.
- The search found both strands the review had predicted, and none under one decision.

### What didn't work

- The first run of `02-lowering-costs.mjs check` failed with `CompileError: WebAssembly.Module(): Compiling function #0:"leaf" failed: immutable global #0 cannot be assigned @+79`. A Mid `GlobalType` says `mutable`, and the script said `mut`.
- `gate wait r11656` reported PASS without copying the results. They were on uu under `~/ctk-uu/results/` and came back with `scp`.
- The first probe gave a void call the type `'void'`. Mid's is `''`. Nothing had verified that function.

### What I learned

- **A second result is not free natively.** Status as a result took 3.32 ns per call against 1.58 for a plain call. Status in a global took 1.58. I had expected the opposite.
- A driver transition costs 342 ns in process and 12.2 µs through `nativeInstance`. A measurement of document 01's design through that API would have measured the pipe.

### What was tricky to build

The search needs a definition of a stranded process. "No schedule continues to a run" also counts a winner that crashed after starting, which no hand-off rule can prevent. Excluding the states where the admitted worker is dead leaves exactly the losses the rules cause.

### What warrants a second pair of eyes

- My reading of document 01's rules in `03-handoff-model.mjs`. It takes "reading a past decision never produces another start" literally.
- The kernel in `02-lowering-costs.mjs` has a well-predicted branch and one cached global. It is close to the best case for a status check.

### What should be done in the future

Measure the generated lowering on a real program, where cold code and frame writes compete for space. Step 11.5 of document 02 plans it.

### Code review instructions

Start with document 02 §1. Run `node --conditions=ctk-source SCRIPT check` for script 02 and `node SCRIPT` for script 03, from the repository root.

### Technical details

Timing ran on uu's CPU 15 at 3,797 MHz with no other work in its cache group ([state](../sources/os002-lowering.state.txt)).

## Step 2: Continue a function from any block, in Mid

The lowering needs the code after a call as a function of its own. This step added that operation to Mid with the two others a finished module needs, and moved the collector's use repair to where both can share it. The property test is stronger than the examples in the design: it continues random programs from every block their runs enter.

### Prompt Context

**User prompt (verbatim):** see Step 1

**Assistant interpretation:** Build what document 02 §6 asks of Mid before anything depends on it.

**Inferred user intent:** Shared compiler operations in the shared package, with their own tests.

**Commit (docs):** 960dfa6, "docs(os): measure and model-check the alternatives, and specify portable continuations"

**Commit (code):** 3bdd203, "feat(mid): continue a function from any block, and extend a finished module"

### What I did

- `packages/mid/src/opt/continue.ts`: `continueAt`. `program.ts`: `appendFunction`. `opt/dead.ts`: `removeUnusedImports`. `ssa.ts`: `repairUses`, moved from `opt/gcroots.ts` unchanged but for its name and types. `functions.ts`: `internType`, which `addFunctionImport` now uses too.
- `packages/mid/test/continue.test.ts`: 60 random programs with branches, counted loops and early returns. At every block entry of two runs, the continuation from the values live there must give the run's result.
- Ran Mid's 116 tests with `TK_CHECKS` off and on.

### Why

A value kept across a stop inside a loop has two definitions in the continuation: the parameter it arrives in and the loop's own. The precise collector solves the same problem for reloaded roots.

### What worked

The test fails without the repair (`run rest2: out of fuel (ctx.fuel) in block end9`), so it does check it.

### What didn't work

- `TypeError: Cannot read properties of undefined (reading '0')` in `repairUses`. A parameter's type is read from the function's `meta.params`, which `appendFunction` sets after the body is built. The repair now runs after `appendFunction` returns.
- The test first called `v.op.eval` (it is `v.spec.eval`) and compared a result list with a single value.

### What I learned

Every use of a kept value can read the parameter first, with copied definitions added afterwards. That needs no order between copying a definition and copying its uses, which a loop does not give.

### What was tricky to build

Deciding what `keep` must contain. It is not "values defined outside the copy", because a loop can define a value after a use that the parameter feeds. It is the values live into the block, constants aside. An omission is an error that names the value.

### What warrants a second pair of eyes

- `repairUses` with the parameter as the primary value and the copied definitions as the others. The collector uses it the other way round.

### What should be done in the future

N/A

### Code review instructions

Read `continue.ts` from its header. Run `node --conditions=ctk-source --test test/continue.test.ts` in `packages/mid`.

### Technical details

`continueAt` copies blocks in reverse postorder from the given block. Constants defined outside the copy are made again in the new entry.

## Step 3: Stop, freeze and thaw compiled programs

Courier's core works. Compiled programs stop under nested, recursive, indirect and tail calls, and continue on another engine at every stop. At each of those stops the native image and the WebAssembly image are equal.

### Prompt Context

**User prompt (verbatim):** see Step 1

**Assistant interpretation:** Build document 02 §§5 to 7.

**Inferred user intent:** A real continuation, not a program written to be stopped.

### What I did

- `os/courier/src/`: `plan.ts`, `lower.ts`, `engine.ts`, `image.ts`, `process.ts`.
- `examples/programs.ts`: document 01's sum with several stops, a binary tree that asks at every node, all numeric types with two results from one request, table and tail calls. `examples/wc.wat` is the textbook's Chapter 18 program, copied from what `programs-16.js` generates.
- Three test files, 57 tests, checks off and on. The expected results come from the original programs on Mid's interpreter, whose imports answer directly.

### Why

`wc` tests the claim that matters most. It was written with no thought of being stopped, its requests read and write its memory, and the book already states its output.

### What worked

- The first complete run of the process tests passed on all six programs.
- `wc` prints `........\\n12 244\\n` after moving at all of its requests.

### What didn't work

- `calls:8:28: error: opcode not allowed: return_call`. wabt needs `{ tail_call: true }`. The message was hard to find: wabt is one minified line, and Node prints the throwing line first.
- `TypeError: v.replace is not a function`. Mid values have `replaceUses` and `erase`.
- The reference run failed inside `invoke` because I had passed a plain object where the interpreter wants a `FuncInst`.
- Two wrong tests. The sum computed `i + 1` before its stop, because JavaScript evaluates arguments in order. The forged-image test looked for the line count in a frame that keeps only the byte count.

### What I learned

- **Every import as a request** removed an option from the API and a class of errors. There is no import that runs natively and might hold state.
- Encoding a decoded image again and comparing the bytes rejects unknown fields, repeated fields and unchanged memory with one check.

### What was tricky to build

**Values that are replaced while sites are lowered.** Ending a block at a call turns its result into a block parameter. A later site may keep that result. `lower` records what replaced each value and looks it up when it writes a frame and when it makes the entry.

### What warrants a second pair of eyes

- The frame area lies just past the guest's memory. A guest access there, which would have trapped, reads or writes the area instead.
- `analyse`: the functions an indirect call can reach are those with the same type whose address is taken anywhere.

### What should be done in the future

Growing memories are the first refusal a C program will meet.

### Code review instructions

Start with `plan.ts`, then the header of `lower.ts`. Run `npm test -w os/courier`.

### Technical details

`wc` grows from 124 to 266 Mid values when it can stop at its ten sites, both counted after optimization.
