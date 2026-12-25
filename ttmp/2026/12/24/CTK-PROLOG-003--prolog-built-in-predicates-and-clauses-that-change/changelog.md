# Changelog

## 2026-12-24

- Initial workspace created
- Part A: the design guide for the built-in predicates
- Part B: the design guide for clauses that change, with a model of the stack of readers
- Part B: `assertz/1`, `asserta/1`, `retract/1`, `retractall/1`, `abolish/1`, `clause/2` and `dynamic/1` as a goal; random programs against Chapter 9 of the textbook; times on uu (r12459)
- The reader keeps two quotation marks that are not the delimiter
- Built-in predicates for terms, order, names and arithmetic; output by a pause; flags: 187 of 210 rows of the conformance table
- `bagof/3`, `setof/3`, `forall/2`, `between/3` and predicates on lists, most of which a program can define itself
- The last round of part A: 119 tests in both modes, 146 random programs, eleven planted mistakes (four of them needed new tests), the README, and the seven programs timed on uu
- After the review: the tests ask many questions of one compiled program (369 instead of about 3,640 s of CPU for `npm test`); the comments say what happens to terms that contain themselves; a binding makes no test for room any more. Twelve planted mistakes, all seen
- Part B is merged with part A: three places where the halves depend on each other have tests; times on uu (r12470)

## 2026-12-24

Merged into main with the pull requests of CTK-LOGIC-002 (#141, #144, #146)
