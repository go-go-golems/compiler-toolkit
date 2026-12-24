# Tasks

## Part A: built-in predicates (P5)

- [x] Guide
- [x] Review by the coordinator, while the work goes on
- [x] Step 1: the work stack, `$unify`, `$same`, `$compare`, comparisons, type tests, `$eval` and `$body` without recursion
- [x] Step 2: rows that grow, `functor/3`, `arg/3`, `=..`, `copy_term/2`, `term_variables/2`, sorting
- [x] Step 3: atoms and their texts
- [x] Step 4: output by a pause, the writer without recursion, the interface and the command line
- [x] Step 5: arithmetic from one table, `set_prolog_flag/2`
- [x] Step 6: `bagof/3`, `setof/3`, `forall/2`, `between/3`, lists; a program's own definition wins outside of the standard
- [x] The round at the end: `npm test`, random programs for a minute, planted mistakes, README, test counts, timing on uu
- [x] Report for the vault (written; the coordinator commits it there)
- [x] After the review: one compiled program answers many questions in the tests, terms that contain themselves, no second test in `$unify`

## Part B: clauses that change (P6), after CTK-PROLOG-002

- [x] Guide: `design-doc/02-clauses-that-change-design-and-implementation-guide.md`
- [x] Review by the coordinator, while the work goes on
- [x] Step 1: reading. The linker's second pass, the image of the store, the readers, `clause/2`
- [x] Step 2: adding. Blocks, `asserta/1`, `assertz/1`, a full store
- [x] Step 3: removing. `retract/1`, `retractall/1`, `abolish/1`, `dynamic/1` as a goal, all errors
- [x] Step 4: random programs that change themselves, against the textbook's machine of Chapter 9
- [x] Step 5: speed. The kind of the first argument, measurements
- [x] The round at the end: `npm test`, random programs for a minute, planted mistakes, README, test counts, timing on uu
- [x] The merges with part A, and tests in which one program answers many questions
- [x] Report for the vault (written; the coordinator commits it there)
