# Tasks

## Roadmap

- [x] Import the implementation guide unchanged
- [x] Write the roadmap, the work packages and the experiments page
- [x] Record the baseline of both apps, and measure D1's effect
- [x] Receive the author's trials and import them
- [x] Reproduce the claimed results ([table](reference/02-experiments.md#what-we-reproduced))

## Phase 1: foundations

- [x] Test tools: conformance adapter, program shrinker, call trace (CTK-PROLOG-001)
- [x] D1 Begin insert variants with the delta (CTK-DATALOG-002)
- [x] D2 Updates in the Mid version (CTK-DATALOG-002)
- [x] P1 RV32 engine (CTK-PROLOG-001)
- [x] P2 Reader, writer, programs as text (CTK-PROLOG-001)
- [x] P3 Library, cuts in control constructs, call/N (CTK-PROLOG-001)
- [x] Pull request for phase 1: verdict `pr`, GitHub CI ([#141](https://github.com/go-go-golems/compiler-toolkit/pull/141), r12294), merged 2026-12-24
- [x] Vault reports for CTK-DATALOG-002 and CTK-PROLOG-001
- [x] Vault report for phase 1 as a whole

## Phase 2: robust core

- [x] D3 Negation (CTK-DATALOG-003)
- [x] D4 min and max (CTK-DATALOG-003)
- [x] P7 Garbage collection (CTK-PROLOG-002)
- [x] P4 throw, catch/3, arithmetic errors, findall/3 (CTK-PROLOG-002)
- [x] Vault report for CTK-DATALOG-003
- [x] Vault report for CTK-PROLOG-002
- [x] Vault report for phase 2 as a whole

## Phase 3: usable languages

- [x] D5 Removal by height, in the database (CTK-DATALOG-004)
- [x] P5 Built-in predicates (CTK-PROLOG-003): 187 of 210 rows. Follow-ups done: `npm test` in 6 CPU minutes, terms that contain themselves
- [x] P6 Clauses that change (CTK-PROLOG-003)
- [x] Vault report for CTK-DATALOG-004
- [x] Vault report for CTK-PROLOG-003 part A
- [x] Vault report for CTK-PROLOG-003 part B
- [x] Vault report for phase 3 as a whole
- [x] Before the big round: a few random programs as machine code in `npm test` of apps/prolog, for AArch64
- [x] Big testing of phases 2 and 3 on the merged tree: 358 long random runs on x86-64 (r12472), 84 as machine code on AArch64 (r12485), RV32 11 of 11, no difference
- [x] One pull request for phases 2 and 3 ([#144](https://github.com/go-go-golems/compiler-toolkit/pull/144)): narrowed checkpoint r12500
- [x] #144: GitHub CI passes, ready. Merged only by the user's word
- [x] Decide whether phase 4 is worth it: yes, the user, 2026-12-24 ("continue all the way to phase 4")

## Phase 4: untried features

- [x] D6 Removal in the Mid version (CTK-DATALOG-005): `24dfcc2` on `ctk/datalog-005`, merged after the pull request for phases 2 and 3
- [x] D7 count and sum (CTK-DATALOG-005): `845da9e` on `ctk/datalog-005`, merged after the pull request for phases 2 and 3
- [x] Vault reports for CTK-DATALOG-005 (two parts)
- [x] P9 Tables of answers (CTK-PROLOG-004): `d78a89c`, with its vault report
- [x] P8 Goals that wait for a value (CTK-PROLOG-005): `bbfc943`, with its vault report
- [x] Tables and goals that wait, together (CTK-PROLOG-006): `af36b67` on `ctk/logic-phase-4`, where all parts of phase 4 are merged
- [x] Vault report for phase 4 as a whole
- [x] What the long random round found (r12524: 11 of 208 items): two mistakes in the engines and two in the tests, `9c4372f`
- [x] The narrowed checkpoint on the final code of `ctk/logic-phase-4` (r12532: PASS, 177 items), then its pull request ([#146](https://github.com/go-go-golems/compiler-toolkit/pull/146), a draft on top of #144)
- [x] #146: merged by the user on 2026-12-25 (UTC), before GitHub's test job on it had finished. r12543: Prolog on both machines, PASS
- [ ] GitHub's test job on `main` at `8641b84`, the first code that has #143 and #146 together

## Phase 5: on demand

- [ ] P10 Interpreter for stored clauses (a ticket of its own)

Phase 4 ends with a report for each ticket and one for the phase, too.

## Proposals for the user, not started

- A predicate whose last goal calls itself becomes a loop in Mid. `nrev` as Wasm lost 21% because V8 no longer inlines `app/3` (513 bytes, and the limit is 500).
- Registers that only a rare error path needs are saved there and not at the beginning of the function (`packages/backend/src/rv32/wrapsplit.ts` is a start for RV32). `primes` lost 5.8% as native code.
- Floating-point numbers in Prolog: 14 rows of the conformance table.
- A Prolog prompt that keeps its clauses from one query to the next. Each query has a database of its own now (Section 9 of the guide on clauses that change).
- A Prolog library that is compiled once and linked to each program. A program that makes names and calls terms contains all of it now: 140 KB of Wasm and about a second until the first answer.
- `:- use_module(library(lists)).` is refused, although the predicates are there. Accepting it for the libraries that exist is a small step.
- P10, an interpreter for stored clauses, if a real program needs it.
