---
Title: Logic engines roadmap
Ticket: CTK-LOGIC-002
Status: active
Topics:
    - frontend
    - backend
    - testing
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://.gate.d/10-suites-packages.ts
      Note: Expected test counts of both apps
    - Path: repo://apps/datalog/src/mid.ts
      Note: Datalog plans as Mid; D2, D3, D4 and D6 change it
    - Path: repo://apps/prolog/src/compile.ts
      Note: The Prolog compiler; most P packages change it
ExternalSources: []
Summary: Five phases, two lanes, dependencies, child tickets, exit criteria and open decisions for the logic engines.
LastUpdated: 2026-12-23T23:45:00-05:00
WhatFor: Deciding what to build next and in which ticket
WhenToUse: Read first after a context reset, and before opening a child ticket
---

# Logic engines roadmap

## Goal

Two logic engines on the shared Mid pipeline that are complete enough to use:

- **Datalog**: an open database in linear memory that takes insertions and removals at a cost close to what they change, with negation and aggregates.
- **Prolog**: programs from text, with errors, `call/N`, `findall/3`, built-in predicates, changing clauses, and memory that is collected.

They also test the toolkit. Prolog's control is built only from tail transfers, and Datalog is a database written as a Mid program.

Out of scope: floats and integers above 28 bits, modules, files and streams, finite-domain constraints. CTK-LOGIC-001 listed larger numbers under its step 5. The guide leaves them out because they change cells, arithmetic, unification and the collector together. They need a ticket of their own after P7.

## Baseline

Measured on `main` at `4664768`. `apps/datalog` and `apps/prolog` are unchanged since `996918b9`, the commit the guide links to.

| Check | Result |
| --- | --- |
| `apps/datalog` tests | 28 of 28, checks off and on |
| `apps/prolog` tests | 16 of 16, checks off and on |
| One edge inserted, 1,000 nodes and 2,000 edges, default strategy | 423 ms, 693,165 rows visited (medians of 15) |
| The same, starting at the delta (D1) | 1.47 ms, 827 rows visited |

The last two rows come from [01-delta-first.mjs](scripts/01-delta-first.mjs), output in [02-delta-first.txt](sources/02-delta-first.txt). The guide reports 162.7 and 11.1 ms on another machine and another graph. The direction agrees; do not compare the times.

Not established: #137 reported that nothing of `apps/prolog` had run on AArch64. We did not run the RV32 emulator, which this repository runs only on request.

## Phases

The Datalog lane and the Prolog lane touch different files and run in parallel. Inside a lane the work is serial, because the packages change the same files: `mid.ts`, `execute.ts` and `incremental.ts` for Datalog, `compile.ts` for Prolog.

| Phase | Datalog | Prolog |
| --- | --- | --- |
| 1 Foundations | D1, D2 | P1, P2, P3 |
| 2 Robust core | D3, D4 | P7, then P4 |
| 3 Usable languages | D5 | P5, P6 |
| 4 Untried features | D6, D7 | P9, then P8 |
| 5 On demand | | P10 |

### Phase 1: foundations

First build what every later package is tested with: the conformance adapter for `Prolog.TABLE`, the program shrinker and the call trace (guide §17). Then the packages.

**Exit**
- An open Mid program takes 1,000 random insertion batches and agrees with a new database after each.
- `prolog.open(text).query(goal)` works without the textbook's reader.
- `call/1` to `call/8` and cuts inside control constructs agree with the textbook's machine.

#### Results of phase 1

| Condition | Result |
| --- | --- |
| 1,000 random insertion batches in the Mid program | 7,604 batches of 1,901 programs agree with a naive evaluator that shares no code with the app ([script](scripts/03-naive-check.mjs)) |
| 30 insertions in the graph with 1,000 nodes, less than 10 ms | Median 3.95 ms on uu, 44 of 45 runs below 10 ms ([output](sources/timing/logic-datalog-1.md)) |
| `prolog.open(text).query(goal)` | Works on the interpreter, Wasm, native code and RV32 |
| `call/1` to `call/8`, cuts in control constructs | 2,843 random programs agree with the textbook's system, and 54 goals written by hand have the outcome that the standard gives them ([script](scripts/05-iso-goals.mjs)) |
| Conformance table | 114 of 210 rows, 66 of them on the engine |
| Speed of the seven Prolog programs on uu | Wasm between 0.996 and 1.009 of the time before; native between 0.988 and 1.036, the largest for `tak` |
| Tests | Datalog 28 → 40, Prolog 16 → 82, both with checks off and on |

### Phase 2: robust core

The collector comes before `catch/3` and `findall/3`. Then P4, P5 and P6 are each tested with a collection at every call, where a forgotten root shows at once. The cost is that error handling arrives later.

**Exit**
- Shortest paths and stratified negation agree with their references, also after updates.
- A long loop runs in 1 MB, and the tests pass with a collection at every call.
- 2,000 random programs with errors, nested catches and `findall/3` agree in answers, errors and order.

### Phase 3: usable languages

**Exit**
- Removing one edge from the 1,000-node graph is at least ten times faster than before.
- 180 of the 210 conformance rows pass, and each remaining row has a written reason.
- A program can add and remove a clause a million times at constant cost per step.

**Then decide on phase 4.** It depends on whether anybody uses the engines, and for what.

### Phase 4: untried features

Nobody has built these here, so each begins with a short design in its ticket, reviewed before code. P9 comes before P8: tables have an exact reference in the Datalog engine, while P8 changes what counts as a variable everywhere in the machine.

**Exit** as in each [package](reference/01-work-packages.md).

### Phase 5: on demand

P10 starts only when a real program is too slow with stored clauses, and it begins by measuring where the time goes.

## Dependencies

```text
Datalog                               Prolog
D1 -> D2 ---------+                   P1            (independent)
                  +-> D6              P2 -----------------+
D4 -> D5 ---------+                   P3 -> P7 -> P4 -> P5 (also needs P2)
D3 -> D7                                          P4 -> P6 -> P10
                                                  P4 -> P8
                                                  P6, P7 -> P9
```

This differs from the guide's §18 on purpose:

| Change | Why |
| --- | --- |
| P9 also needs P6 | The brief names P4 and P7. Its step 2 keeps tables "in the store of Section 14", which P6 builds |
| P5 also needs P4 | Built-ins throw catchable errors, and `copy_term/2` is P4's `$copy` with the heap as target |
| Unknown predicates and an uncatchable `throw/1` are in P3 | `call/N` has to raise errors before `catch/3` exists |
| P7 before P4 | The guide allows P3 and P7 in either order. This order puts later packages under the stress test |
| D4 before D5 and D6 | D5 has a special case for lost `min` rows, and D6 uses D4's word for dead rows |

## Child tickets

One ticket per row, created when its work starts, so that its design reflects the code at that time. Ids of later phases are reserved and do not exist yet. The two tickets of a phase are built on branches of their own, merged into one integration branch, and go to `main` as one pull request with one final checkpoint.

| Ticket | Packages | Phase |
| --- | --- | --- |
| CTK-DATALOG-002 | D1, D2 | 1 |
| CTK-PROLOG-001 | P1, P2, P3 and the test tools | 1 |
| CTK-DATALOG-003 | D3, D4 | 2 |
| CTK-PROLOG-002 | P7, P4 | 2 |
| CTK-DATALOG-004 | D5 | 3 |
| CTK-PROLOG-003 | P5, P6 | 3 |
| CTK-DATALOG-005 | D6, D7 | 4 |
| CTK-PROLOG-004 | P9 | 4 |
| CTK-PROLOG-005 | P8 | 4 |
| CTK-PROLOG-006 | P10 | 5 |

At most three agents build at once on the laptop. In phase 1 that is one for D1 and D2, one for P3, and one for P1 and P2. The last two share only small parts of `index.ts` and the front of `compile.ts`.

## Rules for every child ticket

The guide's "Rules for every brief" (§18) applies, together with [AGENTS.md](../../../../../AGENTS.md). In addition:

1. **Comparison first.** Connect the reference and see it fail before writing the feature. Add the feature to the random generator, so it occurs together with the others.
2. **Look at the trial first**, if there is one for the package ([how](reference/02-experiments.md)). The patches are in [sources/trials](sources/trials/README.md).
3. **Testing (changed on 2026-12-24 by the user: no more than needed while building, the big testing at the end).** A ticket runs targeted tests while it is built, and ends with one `npm test` of its app, one minute of random programs and one `timing` request. It sends no checkpoint. Phases 2 and 3 share one pull request. The coordinator then does the big testing once, on the merged tree: long random runs, all planted mistakes, `npm run rv32`, the gate's full verdict on x86-64 and AArch64, and GitHub's CI. Phase 1 got the full `pr` verdict (r12294).
4. **Test counts** in `.gate.d/10-suites-packages.ts` rise with the tests: 40 for Datalog and 82 for Prolog after phase 1.
5. **RV32 emulator tests** are a command of their own, never part of `npm test`.
6. **Speed** is reported, not gated. Programs that do not use a new feature are measured before and after, alternately, in one process.
7. **At the end**, update the package's row in [tasks](tasks.md) and correct the package text here if the work showed it wrong.

## Open decisions

| Decision | Proposal | Needed by |
| --- | --- | --- |
| Does the Mid program replace the JavaScript database? | Keep both. The database is D2's and D6's reference, and it is easier to extend first. CTK-LOGIC-001 wanted linear memory under the database itself; the guide supersedes that | D2 |
| Do two equal values count once or twice in `count` and `sum`? | Undecided. Write the choice and examples into the design | D7 |
| Where do Prolog's tables live? | In P6's store, as the guide says. CTK-LOGIC-001 proposed Datalog's relations. Compare both in the design, because sharing would move relations into `packages/` | P9 |
| Is phase 4 worth it? | Decide after phase 3 | Phase 4 |
| Floats? | 14 rows of the conformance table need them, and no package has them | End of phase 3 |

One more point where the guide replaces the older design: CTK-LOGIC-001 expected `packages/meaning` to generate the clause interpreter. The guide says it cannot, because those instructions read and write memory. P10 therefore plans handlers written by hand.

## Risks

| Risk | Answer |
| --- | --- |
| A collector that forgets a root is wrong once in a million calls | Collect at every call and overwrite what was freed; test marking alone before anything moves |
| `compile.ts` is one file of 451 lines that every Prolog package changes | One Prolog package at a time in it. Split it when P3 starts if that makes the library and the inline goals clearer |
| Prolog's generated code grows with the number of clauses, and the library adds clauses to every program | Report Wasm size and build time in P3, and compile only the library predicates a program can reach if needed |
| The trials work on their author's machine and have known gaps | Treat their results as claims until our own tests reproduce them |
