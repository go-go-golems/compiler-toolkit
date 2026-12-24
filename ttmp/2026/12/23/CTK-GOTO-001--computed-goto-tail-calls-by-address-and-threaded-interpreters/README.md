# Computed goto, tail calls by address, and threaded interpreters

This is the document workspace for ticket CTK-GOTO-001. Start with [index.md](index.md).

## Scripts

Run them from the repository's root with `node --conditions=ctk-source`. They print the numbers in the
[user guide](../../../../../packages/mid/docs/computed-goto.md) and the
[implementation guide](../../../../../packages/mid/docs/computed-goto-implementation.md). The times are from Node 22.24.0
on a 2.3 GHz Xeon with nothing else running. The cycle counts are the same on every machine.

| Script | What it prints | Takes |
| --- | --- | --- |
| [01-interpreters.ts](scripts/01-interpreters.ts) | the cost of a bytecode instruction for 8 interpreters, 3 programs and 2 machines, on the P4 cycle model, on x86-64 and in Wasm on V8 | 2 min |
| [02-in-c.ts](scripts/02-in-c.ts) | the same for interpreters written in C, without bounds checks; needs clang with a RISC-V target | 1.5 min |
| [03-wasm-splitting.ts](scripts/03-wasm-splitting.ts) | the size of a Wasm interpreter with a switch in every handler, with the old and the new limit | 5 s |
| [04-specialized.ts](scripts/04-specialized.ts) | whether the interpreter, specialized to a program, computes what the program computes, for 3 loops and 1,200 random programs | 40 s |

Three files hold what they share: [engines.ts](scripts/engines.ts) runs an interpreter on each engine,
[programs.ts](scripts/programs.ts) has the three loops, and [machine-c.ts](scripts/machine-c.ts) writes the
interpreters in C.

Three numbers in the guides need a change of the code first:

- **RV32 without bounds checks** (16 to 18 cycles): take `ir.apply(boundsChecks);` out of
  `packages/backend/src/rv32/legal/prepare.ts`, and run `01-interpreters.ts p4`.
- **The old dispatch in Wasm** (843 KB, about 6 ns): on commit 5f3adc7, call `emitModule` with
  `{ reducible: { mode: 'dispatch' } }` for the machine of 53 instructions.
- **Near cold code in every function** (28 to 32 cycles with one switch): take `gotos.size &&` out of the condition for
  `flushCold()` in `packages/backend/src/rv32/emit.ts`.
