# Tasks

The steps are described in Section 17 of the design guide.

## Design

- [x] Experiments for the design decisions, in `scripts/`
- [x] Design guide
- [x] The shared start as a tested patch (`sources/03-shared-start.patch`)
- [x] Review by the coordinator

## Shared start

- [x] Apply and commit `sources/03-shared-start.patch`; both parts begin from it

## Part A: P1 and P2

- [x] A1 RV32 engine: `src/rv32.ts`, the two unused names in `packages/backend`, `npm run rv32`, cycles, README
- [x] A2 Reader with positions, operators and directives
- [x] A3 Writer
- [x] A4 `prolog.open(text).query(goal)` and the terminal command
- [x] A5 Conformance adapter and round-trip tests

## Part B: P3

- [x] B1 Linking: `src/link.ts`, `check`, positions in errors
- [x] B2 Cuts as values, in every position
- [x] B3 `throw/1` and the result 2 on all engines
- [x] B4 `call/1` to `call/8`: `src/goals.ts`, the symbol table, `src/library.ts`
- [x] B5 Trace, shrinker, random generator
- [x] B6 Measure size, build time and speed on the finished code

## Together

- [x] C1 Merge; the library is read by the new reader. `test/reader.test.ts` then imports `LIBRARY` instead of reading the prototype patch, and the `todo` mark in `test/prolog.test.ts` goes
- [x] C2 `prolog.library`, `dynamic` through `Program.compile`
- [x] C3 Conformance table: 114 of 210 rows. Empty the list 'P3' in `test/conform.test.ts`
- [x] C4 README, number of tests in `.gate.d`, full `npm test`; goals as terms on RV32: arguments behind the seventh go through memory (guide, Section 5.4)
- [x] Timing run of the seven programs on uu (`sources/prolog-001-speed.md`)
- [x] Project report for the vault, as a draft. The coordinator reviews and publishes it
