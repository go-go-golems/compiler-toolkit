---
Title: Work packages
Ticket: CTK-LOGIC-002
Status: active
Topics:
    - frontend
    - backend
    - testing
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The 17 packages D1 to D7 and P1 to P10 with goal, files, steps, traps, evidence and acceptance."
LastUpdated: 2026-12-23T23:45:00-05:00
WhatFor: "Briefing an agent or reviewing its result"
WhenToUse: "When a child ticket starts or ends"
---

# Work packages

Each package is one unit of work for an agent. The [guide](../sources/01-logic-engines-on-mid-implementation-guide.md) explains the design; this file adds the order, the traps and what we checked. The guide's §18 has a shorter brief for each package that can be pasted. Where the two disagree, this file and the [roadmap](../ROADMAP.md) apply.

"Tried" means the guide's author built it in a scratch copy. We have the code and [reproduced its main results](02-experiments.md#what-we-reproduced); the known gaps are listed there too. "Planned after" is our order, not a technical need.

To brief an agent, give it the package below, the guide sections it names, the roadmap's rules, and its part of the [experiments](02-experiments.md).

## Datalog

### D1 · Begin insert variants with the delta

| Size | Phase | Needs | Guide | Tried by the guide's author |
| --- | --- | --- | --- | --- |
| Small | 1 | nothing | §3, §6 | Yes: 423 to 1.47 ms in our run |

**Goal.** After an insertion a rule starts at the new rows, not at the whole relation.

**Files.** `apps/datalog/src/plan.ts` (`Strategy`, `strategies`, `variants`)

**Do**

1. Take the goal with view `delta` first, in insert and in round variants. Measured in CTK-DATALOG-002: with two recursive goals an insertion visits 17,561 rows instead of 66,684. First evaluations visit 15 to 41 percent more rows, and almost four times as many in one small program.
2. When two goals have equally many known columns, and at least one, prefer the input relation. D5 depends on this.
3. Keep the old strategy for users that evaluate a program once: `apps/sqlite` and `apps/hm` compile through this app too.

**Watch out**

- `score` sees atom, view and key, not the phase. A rule for all phases needs no more than that.
- The strategy may change the work, never the rows or the reported changes.

**Done when**

- One new edge in the graph with 400 nodes and 800 edges visits a few hundred rows (our run: 328 instead of 106,357).
- Rows and changes agree under every strategy on random programs.

### D2 · Updates in the Mid version

| Size | Phase | Needs | Guide | Tried by the guide's author |
| --- | --- | --- | --- | --- |
| Medium | 1 | D1 | §4, §6 | Yes, agreed on 1,600 batches. Growing a full relation was not tried |

**Goal.** An open program in Mid takes batches of facts, and the cost of a batch follows the matches that its new rows take part in, not the size of the relations.

**Files.** `apps/datalog/src/mid.ts` (`lower`, `evaluate`), `test/mid.test.ts`

**Do**

1. Keep the insert variants, which `used` filters out today.
2. Give each relation a fourth mark, `start`: where the batch began. Insert variants read from `start`, round variants from `lo`.
3. Export `begin` and `update`. The first evaluation is an update of empty relations, so `evaluate` is not needed.
4. Give each open database its own table of constants.
5. Write `open(lowered)` with the words of `datalog.open`: `apply`, `relation`, `changes`, `report`.
6. When a relation is full, copy the last complete version into a larger module and repeat the batch. Inserting the input rows again, as the guide says, takes three to four times as long and loses which rows the batch added.

**Watch out**

- Inside a group the delta is the last round. For later groups it is the whole batch.
- A view that is too large repeats matches and leaves the rows right. Comparing rows does not show it.
- A trap in the middle of a batch leaves the marks half moved. That instance must not be used again.

**Done when**

- After each of 1,000 random batches, rows and additions equal those of a new database, and the number of matches equals that of the updated database: interpreter and Wasm, with and without `mid.standard`.
- One test makes a relation grow three times.
- 30 single insertions into the graph with 1,000 nodes and 2,000 edges take less than 10 ms together.

### D3 · Negation

| Size | Phase | Needs | Guide | Tried by the guide's author |
| --- | --- | --- | --- | --- |
| Medium | 2 | nothing; planned after D2 | §7, first half | Yes: 76 lines, 1,500 random programs, 4,500 updates |

**Goal.** `not p(X)` works in the database, in Mid and with questions.

**Files.** `parser.ts`, `resolve.ts`, `components.ts`, `plan.ts`, `execute.ts`, `incremental.ts`, `mid.ts`, `demand.ts`

**Do**

1. Follow the table of §7 file by file.
2. Refuse a relation that depends on its own negation, and name it in the message.
3. Refuse a variable that occurs only under `not`.
4. Compute a group from the start when a relation that it negates changes.
5. With a question, keep a negated relation and all that it reads whole.

**Watch out**

- `not(X)` with a bracket directly behind it stays an ordinary relation.
- A negated goal is a test. It never supplies the delta.

**Done when**

- 1,000 random programs with several negated goals agree: database with `Strata.evaluate`, Mid with the database, questions with the matching rows, updates with a new database.
- Programs without `not` make exactly as many matches as before.

### D4 · Best values: min and max

| Size | Phase | Needs | Guide | Tried by the guide's author |
| --- | --- | --- | --- | --- |
| Medium | 2 | D2; planned after D3 | §7, second half | Yes: 116 lines for the database, 38 for Mid, 300 graphs. Not tried together with questions |

**Goal.** `dist(Y, min(C + W)) :- dist(X, C), edge(X, Y, W).` keeps the shortest distance of each node.

**Files.** `parser.ts`, `resolve.ts`, `components.ts`, `relation.ts`, `execute.ts`, `incremental.ts`, `mid.ts`

**Do**

1. Read `min(…)` and `max(…)` with a sum in the last column of a head.
2. Store the best row for each key, with a second map.
3. Report a replaced row as removed and the better one as added.
4. In Mid, append the better row and mark the old one dead.
5. Number integers as 2n + 1 and other constants as even words, so that words compare as integers.
6. Keep such a relation whole for a question.

**Watch out**

- A value that can still change may only be passed on into the same `min` or `max`. Refuse everything else inside the group.
- 2n + 1 takes one bit of the word: decide and test what happens to integers that no longer fit.
- Programs must end: a cycle with a negative length has no shortest distance.

**Done when**

- Random weighted graphs agree with a shortest-path loop through updates that add and remove edges.
- All distances in a graph with 400 nodes and 4,000 edges take less than a second as Wasm.
- Each refusal has a test.

### D5 · Removal by height, in the database

| Size | Phase | Needs | Guide | Tried by the guide's author |
| --- | --- | --- | --- | --- |
| Medium | 3 | D1; planned after D4 | §8 | Yes, 1,800 batches. The fallback was not tried |

**Goal.** A removed row costs about what it changes.

**Files.** `incremental.ts` (`#materialize`), `plan.ts`, `execute.ts`; reference: `deleteByHeight` in `logic/textbook/lib/19.js`

**Do**

1. Add a `check` plan for each rule, with the variables of the head known.
2. Let `join` call a function for each match and stop when told to.
3. Keep a height for each derived row.
4. Write `retract`: follow the lost rows, take rows out, bring back those with another reason.
5. Call it where a group is emptied today.
6. Add the fallback: count matches during a repair, and start again when there are more than in the last full computation.

**Watch out**

- The database finds a delta's rows by identity: a row is the same object in the table and in the delta (`join` in `execute.ts`). A height must not lead to copies of rows.
- A match can have used two lost rows, so they must be in their tables while they are followed.
- A row that goes out and comes back is not reported.
- A lost `min` row may be better than the current one. Put it back without comparing.
- The order of goals decides the cost: 0.21 or 2.7 seconds for the same removal in the trial.

**Done when**

- Rows, changes and row counts equal those of a new database on cyclic graphs, for one and two recursive goals and for two relations that call each other.
- One edge less in the graph with 1,000 nodes and 2,000 edges is at least ten times faster than before.
- The middle edge of a long chain takes about twice as long as starting again, or less. (The guide asked for one and a half. Changed on 2026-12-24: a repair that gives up after it has cost as much as starting again never costs more than twice the better choice, and a lower limit makes ordinary removals slower. Numbers in §10 of the guide of CTK-DATALOG-004.)

### D6 · Removal in the Mid version

| Size | Phase | Needs | Guide | Tried by the guide's author |
| --- | --- | --- | --- | --- |
| Large | 4 | D2, D4, D5 | §8, "The same in Mid" | No |

**Goal.** D2's program also takes rows away.

**Files.** `mid.ts`

**Do**

1. Write a one-page design and have it reviewed.
2. Store a height for each derived row, and generate a function for each check plan.
3. Skip dead rows in loops, and treat them as missing in `insert`.
4. Start again when half of a relation is dead.

**Watch out**

- The hash table still leads to a dead row, so the slot must be able to point to its new copy.
- Index chains rely on falling row numbers. A row that comes back is a new row at the end.

**Done when**

- D5's tests pass with Mid against the database.
- One edge less costs less than a tenth of `evaluate` on D5's graph.

### D7 · count and sum

| Size | Phase | Needs | Guide | Tried by the guide's author |
| --- | --- | --- | --- | --- |
| Medium | 4 | D3 | §7, last paragraph; textbook §15.6–15.11 | No |

**Goal.** `degree(X, count(Y)) :- edge(X, Y).` and `total(X, sum(W)) :- edge(X, Y, W).`

**Files.** As D4

**Do**

1. Decide whether equal values count once or twice, and write it down with examples.
2. Give each such rule a group of its own that reads finished relations only.
3. Compute a key again when one of its rows has changed.

**Watch out**

- A new value is not a better value, so D4’s argument does not hold inside a recursion. Refuse it there.
- Decide what an overflowing sum does.

**Done when**

- Random updates agree with a loop over all rows.
- One new edge changes one key and touches no other.

## Prolog

### P1 · RV32 engine

| Size | Phase | Needs | Guide | Tried by the guide's author |
| --- | --- | --- | --- | --- |
| Small | 1 | nothing | §12 | Yes: six programs and 59 random ones |

**Goal.** An engine `rv32`, in a module of its own (`@go-go-golems/ctk-prolog/rv32`), runs every compiled program on the emulator. In the record `engines` it would make every user load the backend and the emulator.

**Files.** New `apps/prolog/src/rv32.ts`, `bench/targets.mjs`, `packages/backend/src/rv32/emu.ts` and `wrapsplit.ts`

**Do**

1. Add the engine printed in §12. An earlier version is `scripts/01-rv32-emulator.ts` of CTK-LOGIC-001.
2. Remove `RETURN_ADDRESS` (emu.ts, line 22) and `hasCall` (wrapsplit.ts, line 44). Both are unused, and the stricter check of `apps/prolog` refuses them.
3. Measure `heapTop` as argument and as global with the cycle model of `packages/rv32`.
4. Correct the README of `apps/prolog`, which still says that RV32 refuses the programs.

**Watch out**

- The emulator is slow: use small areas and leave `tak` out.
- The change in `packages/backend` widens what the gate selects.

**Done when**

- The six programs and 100 random ones give the answers of Wasm, by a command of their own.
- The README has a table of cycles.

### P2 · Reader, writer, programs as text

| Size | Phase | Needs | Guide | Tried by the guide's author |
| --- | --- | --- | --- | --- |
| Medium | 1 | nothing | §12; textbook ch. 5 | No. The trials used the textbook’s reader |

**Goal.** `prolog.open(text).query(goal)` works without the textbook.

**Files.** New `reader.ts` and `writer.ts`; `index.ts`; port from `logic/textbook/lib/05.js`

**Do**

1. Write the `conform(ask)` adapter first.
2. Port `tokenize`, `Operators`, `Reader` and `Writer`, and keep the names.
3. Turn a term into clauses, and handle `op/3` and `dynamic/1`. Refuse other directives with a message.
4. Add `open`, `query` and a small terminal command.

**Watch out**

- Follow `packages/toolkit/docs/api-design.md` for the public interface.
- Keep the textbook’s reader in the tests as the reference.

**Done when**

- 48 of the 51 rows of the groups tokens, operators and minus pass. The other three need floats, `^` and `compound/1`. Rows that only write a term are run by the host and counted apart.
- Random terms survive writing and reading.
- `test/programs.test.ts` gives the same answers with the new reader.

### P3 · Library in Prolog, cuts in control constructs, call/N

| Size | Phase | Needs | Guide | Tried by the guide's author |
| --- | --- | --- | --- | --- |
| Medium | 1 | nothing | §13, pieces 1 and 2 | In part: the trial has seven defects, listed in the diary of CTK-PROLOG-001 |

**Goal.** `p :- ( q, ! ; r ).` compiles, and `call/1` to `call/8` run any goal.

**Files.** New `library.ts`; `clauses.ts` (`plain`); `compile.ts` (`inline`, `body`)

**Do**

1. Compile `library.ts` in front of every program.
2. Add `$barrier`, `$newest` and `$cut`: a barrier is an address and fits into an integer cell.
3. Write a symbol table from functors to slots into a data segment.
4. Generate `p/n *` for each predicate, and `$run`.
5. Write `$goal` and its helpers in Prolog.
6. Check and convert the whole goal before any part of it runs. A variable in the place of a goal becomes `call(X)` then, not while the goal runs as in the guide.
7. Link: compile only what the query can reach, and turn a call to an unknown predicate into an existence error.
8. Let `throw/1` end the run and give the host the term. P4 puts the search for a catcher in front of this.

**Watch out**

- A cut in the condition of `->` or inside `\+` ends only the choices of that condition.
- `call((fail, 1))` is a type error although `fail` comes first.
- Expand `once(G)`, `\+ G` and `call(G)` at compile time only if no part of G that is a goal is a variable.
- The textbook's Chapter 9 machine does not check the argument of `once/1` and `\+/1`. Compare goals as terms with `Prolog.System`.

**Done when**

- Random programs with cuts in every position of `;`, `->`, `\+` and `call` agree on Wasm, the interpreter and x86-64.
- The seven benchmark programs are not slower. Report size and build time as well.

### P7 · Garbage collection

| Size | Phase | Needs | Guide | Tried by the guide's author |
| --- | --- | --- | --- | --- |
| Large | 2 | P3 | §15; textbook ch. 10 | Yes: seven programs, 1,472 and 596 random ones, also on RV32 |

**Goal.** A program that needs little memory at a time can run forever.

**Files.** `machine.ts`, `compile.ts` (`entry`), `clauses.ts` (`analyse`)

**Do**

1. Build the call trace of §17 if phase 1 has not.
2. Write arities and live variables for each slot into a data segment.
3. Add the slow path in `entry`: a transfer to `$collect/n`, which stores the arguments, collects, and enters the predicate again through its table slot. A continuation that has written cells tests the heap before it returns.
4. Mark, and compare the marked cells with a simple walk on the host’s side before anything moves.
5. Shorten the trail while the choice points are marked, from the newest to the oldest. Then count, update everything outside of the heap, and slide.
6. Set the next limit. Goals that need much room ask for it before the next call.

**Watch out**

- The entry of a predicate loads the arguments behind the seventh from fixed words (`WORDS.args`). It must do so before the heap test, where a collection runs.
- `$body` and `$add` take cells from the heap inside a clause, and `$body` can leave words that were never written.
- Cells must keep their order, because `r < HB` and going back rely on it. A copying collector is wrong here.
- A cut leaves trail entries behind, so the trail must shrink too, before the old values of H are replaced.
- No cell may wait in a global while a predicate is entered.
- What is not a cell, such as `level`, must not be in the lists.
- The heap is not only tested at calls: when a deep recursion ends, one clause after the other can write terms without a call between them. `main` had this defect.
- The marking stack needs room for a third of the heap's cells, and the trail for all of them. A stack for a quarter, as in the trial, overflows for a list of 100,000 elements in 1 MB.

**Done when**

- All tests of the app pass with a collection at every call and freed memory overwritten.
- A long loop runs in 1 MB, and one that cuts in every step keeps a short trail.
- Without a collection the seven programs are not slower.

### P4 · throw, catch/3, arithmetic errors, findall/3

| Size | Phase | Needs | Guide | Tried by the guide's author |
| --- | --- | --- | --- | --- |
| Large | 2 | P3; planned after P7 | §13, pieces 3 to 6 | Yes, with P3 and P6: about 500 lines, more than 4,000 random programs |

**Goal.** Errors are terms that a program can catch, and `findall/3` collects answers.

**Files.** `library.ts`, `machine.ts`, `compile.ts` (`inline`)

**Do**

1. Add the side area, and `$copy`, which must not call itself.
2. Write `$throw`, `$ball`, `$leave` and `catch/3`. The chain of environments says which catch is still running.
3. Add `$eval` and the cold detour behind inline arithmetic.
4. Write `$push` and `$results` for `findall/3`.
5. Copy a term that contains itself. Copying breadth first with forwarding addresses ends for such a term, so it needs no error.
6. Turn the plain messages of P2 and P3 into catchable errors.

**Watch out**

- An error has to keep the answers of a `findall/3` around its `catch/3`, also those that came after the `catch/3` began, and to remove those of a `findall/3` inside of it.
- `throw/1` existed after P3. It stores the term, sets `b` to the bottom choice point and returns 2 to the host. Put the search for a catcher in front of that.
- A `catch/3` that has been left must not catch, even while its choice point exists.
- A throw out of a `findall/3` leaves answers in the side area. `catch/3` must set it back.
- `findall/3` may copy more to the heap than one entry test leaves free: ask for the room first.

**Done when**

- 2,000 random programs agree in answers, errors and order.
- A million steps with a `catch/3` in each run in constant memory.
- Everything passes with a collection at every call.

### P5 · Built-in predicates

| Size | Phase | Needs | Guide | Tried by the guide's author |
| --- | --- | --- | --- | --- |
| Large | 3 | P2, P4 | §13, "What the trial showed"; textbook §5.8, §5.9 | No. The trial had 83 of 210 rows without them |

**Goal.** Term inspection, comparison, sorting, text and output.

**Files.** `library.ts`, `machine.ts`, `symbols` in `cells.ts`

**Do**

1. Comparison: `==`, `@<`, `compare/3`, `sort/2`.
2. Terms: `functor/3`, `arg/3`, `=../2`, `copy_term/2`.
3. A symbol table that can grow, because these can make functors the compiler has not seen.
4. Text: `atom_codes/2` and its relatives.
5. Output to a buffer that the host reads.

**Watch out**

- Write in Prolog what can be written there.
- Add every new predicate to the random generator.

**Done when**

- 180 of the 210 rows of `Prolog.TABLE` pass, with a reason for each other row.

### P6 · Clauses that change

| Size | Phase | Needs | Guide | Tried by the guide's author |
| --- | --- | --- | --- | --- |
| Medium | 3 | P4 | §14, before "An interpreter for clauses" | Yes, but initial clauses and freeing removed ones were missing |

**Goal.** `dynamic/1`, `assertz/1`, `asserta/1`, `retract/1`, `abolish/1` and `clause/2`.

**Files.** `store.ts`, `library.ts`, `link.ts`, `machine.ts`, `compile.ts`

**Do**

1. Add the store, `born`, `died` and the counter.
2. Add `$first`, `$next`, `$fetch` and `$erase`.
3. Compile nothing for a dynamic predicate: `'$stored'(Goal)` in the library serves all of them, also those that appear at run time.
4. Put the program’s own clauses of such a predicate into the store at the start.
5. Keep the kind of the first argument in each record, and skip clauses that cannot match.
6. Keep a stack of the calls that can come back for more clauses. A removed clause waits for the oldest one that can still read it, and its memory is used again.

**Watch out**

- A call sees the clauses that existed when it began.
- A removed clause may go when no running call has noted a counter from its `born` on. All of them have one below its `died`, so a rule with `died` alone keeps it for calls that never saw it.
- `retract/1` that comes back can find that its clause has been removed in the meantime. It must see this before anything gives memory back.
- The body `true` of a fact counts as mentioned when the linker looks for what a goal can call.
- `clause/2` must ask for heap room before it copies.

**Done when**

- Random programs that change themselves agree with the textbook’s machine.
- A million additions and removals take the same time per step throughout.
- Step 5 halves the time for reversing 30 elements with stored clauses (trial: 170 to 65 µs).

### P9 · Tables of answers

| Size | Phase | Needs | Guide | Tried by the guide's author |
| --- | --- | --- | --- | --- |
| Large | 4 | P6, P7 | §16, second half; textbook ch. 16 | No |

**Goal.** `:- table path/2.` makes `path` end, in every order of its goals.

**Files.** `library.ts`, `machine.ts`; reference: `logic/textbook/lib/16.js` and `apps/datalog`

**Do**

1. Write a design that also decides where tables are stored.
2. Add `reset/3` and `shift/1`, with the programs of Interactive 16.3 as tests.
3. Find a table by its goal, up to the names of variables. Add rows and note waiting goals.
4. Port the library of §16.4, first with one table at a time.
5. Add the directive.
6. Finish tables that depend on each other together.

**Watch out**

- `apps/prolog/src/store.ts` has records of two cells, blocks and stamps that a table can use. What is missing is a hash table. It should also serve a call of a dynamic predicate with a known first argument, which looks at all records today.
- A copied environment holds the variables that count for its slot. That list is P7’s table.
- Rebuilding goes from the outermost environment inwards.

**Done when**

- `path` in four forms agrees with the Datalog engine on random graphs.
- Two tabled predicates that call each other work.
- Everything passes with a collection at every call.

### P8 · Goals that wait for a value

| Size | Phase | Needs | Guide | Tried by the guide's author |
| --- | --- | --- | --- | --- |
| Large | 4 | P4, P7 | §16, first half; textbook ch. 11 | No |

**Goal.** `freeze/2`, `dif/2` and `when/2`.

**Files.** All of `src/`; reference: `logic/textbook/lib/11.js`

**Do**

1. Begin with `step/2` from §16 as a test.
2. Add the cell `p << 2 | 15`, and handle it wherever code asks for a variable: `match`, `$unify`, `is`, type tests, the switch on A1, `$copy`, the collector.
3. Add the two new kinds of trail entries.
4. Add the test and the cold block behind heads and inline goals.
5. Write the library.

**Watch out**

- Woken goals must run before the next cut, or a wrong clause stays chosen.
- Old contents on the trail are roots for the collector.
- `p << 2` needs addresses below 2^30.

**Done when**

- Random programs with `freeze/2` before unifications and cuts agree with the textbook’s machine.
- A program without `freeze/2` performs as before.

### P10 · Interpreter for stored clauses

| Size | Phase | Needs | Guide | Tried by the guide's author |
| --- | --- | --- | --- | --- |
| Large | 5 | P6, and a program that needs it | §14, last part; `packages/mid/docs/computed-goto.md` | No |

**Goal.** Stored clauses run at least five times faster than after P6.

**Files.** New files in `apps/prolog/src`

**Do**

1. Measure where the time goes, and stop if a smaller change is enough.
2. Design an instruction set of about 25 instructions (textbook ch. 7 and 8).
3. Translate a stored clause when it is added.
4. Write the handlers by hand, on `$deref`, `$unify` and `assign`.
5. Choose the dispatch for each target in one place.

**Watch out**

- On Wasm use one switch: a tail call for each instruction took four times as long.
- `packages/meaning` cannot generate these handlers, because they use memory.

**Done when**

- The factor is reached on Wasm and x86-64.
- P6’s tests pass with the interpreter on and off, and on the RV32 emulator when requested.
