---
Title: Compiled logic engines on Mid
Ticket: CTK-LOGIC-001
Status: review
Topics:
    - frontend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://logic/textbook/README.md
      Note: The textbook, whose engines are the reference
    - Path: repo://apps/prolog/src/compile.ts
      Note: Clauses to Mid
    - Path: repo://apps/datalog/src/mid.ts
      Note: Datalog plans to Mid
    - Path: repo://apps/datalog/src/demand.ts
      Note: A question as a stage of the graph
ExternalSources: []
Summary: Where each part of the logic engines textbook goes in this repository, how clauses and rules become Mid, which decisions the experiments settle, and in which order to build the rest.
LastUpdated: 2026-12-23T19:30:00-05:00
WhatFor: Choosing what to build next, and knowing which parts have been tried
WhenToUse: Before extending apps/prolog or the two new stages of apps/datalog
---

# Compiled logic engines on Mid

## Executive summary

*Building Logic Engines* is a textbook in twenty chapters. It builds a Prolog engine and a Datalog engine step by step, in plain JavaScript. This document says how that work becomes part of compiler-toolkit.

1. **The book moves in** as `logic/textbook`, beside `os/textbook`. Its engines are slow and simple, which makes them a good reference. `apps/prolog` is compared with them already.
2. **`apps/datalog` grows by stages.** A question goes in front of the planner, and the plans go to Mid behind it. Storage, negation, aggregates and cheaper removal follow.
3. **`apps/prolog` is new.** It compiles clauses to Mid, and one compiler then serves the interpreter, WebAssembly and native code.

The branch of this ticket has the first part complete. For the other two it has experiments with the steps that could have failed. They needed no change in `packages/`.

## Problem

The repository compiles positive Datalog rules, relational queries (miniKanren), pattern matching and equality saturation. It has no Prolog. Prolog asks for something that no compiler to Mid here has needed: calls that can succeed more than once.

Take one clause of naive reverse. It says: to reverse a list with the first item `H` and the rest `T`, reverse `T` to `RT`, then append `[H]` to `RT`.

```prolog
nrev([], []).
nrev([H|T], R) :- nrev(T, RT), app(RT, [H], R).
```

`nrev(T, RT)` in the body is a *goal*, which is a call. Three things set it apart from a call in C:

- **Arguments can be variables that get a value later.** `RT` has none when the call begins. The callee gives it one, by writing into memory that both can see.
- **A goal can succeed again.** If a later goal fails, the engine goes back to the newest goal that has another clause to try. The record of such a goal is a *choice point*. Variables that have got a value since then lose it again, so their addresses are kept in a list, the *trail*.
- **What a clause needs behind a call can be needed twice.** `H` and `R` wait in an *environment* while `nrev(T, RT)` runs. If that goal can succeed again, the environment has to stay after the first return.

The open questions were whether Mid can express this without new operations, and what it costs.

## Where the chapters go

| Chapters | Place |
| --- | --- |
| All: text, engines, checks | `logic/textbook` |
| 5: reader, writer, built-in predicates, errors | The front end of `apps/prolog`. The chapter's table of 210 goals becomes its test |
| 6–9: terms in memory, clauses, control, finding clauses, `assert` | The back end of `apps/prolog`, to Mid |
| 10–11: garbage collection, goals that wait for a variable | The runtime of `apps/prolog`, also written in Mid |
| 12–15: evaluation, joins, storage, negation and aggregates | `apps/datalog`. Chapter 12 is there already |
| 16: tables of answers | `apps/prolog`, once its back end is complete |
| 17: rules limited to a question | `apps/datalog`, the stage `asked` (on this branch) |
| 18: specialisation, generated code | `apps/datalog`, the stage `mid` (on this branch). For Prolog, compiling to Mid is already that step |
| 19: changes to the facts | `apps/datalog`, in place of clearing a component |
| 20: equality | `apps/egraph`, last |

## How a clause becomes Mid

Naive reverse compiles to these functions, among others. `npm run -s example -w apps/prolog` prints such a list for `append`.

| Function | Parameters | What it does |
| --- | --- | --- |
| `nrev/2` | heap top, A1, A2 | Looks at A1. An empty list selects clause 1, a pair selects clause 2 |
| `nrev/2 or 2 #0` | none | Clause 2, for a call in which A1 was a variable and clause 1 has been tried |
| `nrev/2 2.1` | heap top | The rest of clause 2 behind its first goal |
| `$deref`, `$unify`, `$undo` | | Follow references, make two terms equal, empty the trail |

A call of `nrev([1, 2], R)` runs like this:

1. `nrev/2` finds a pair in A1. Only clause 2 can match, so there is no choice point. It reads `H` and `T`, writes an environment with `H`, `R` and the new variable `RT`, and puts the table slot of `nrev/2 2.1` into the register CP. Its last operation is `tail.call nrev/2`.
2. When that goal has succeeded, it ends with `tail.call_indirect` to the slot in CP. `nrev/2 2.1` loads its three variables, gives the environment up, builds `[H]` and ends with `tail.call app/3`.
3. If something fails, the failing function ends with `tail.call_indirect` to the slot in the newest choice point. That function resets the registers and the trail, and goes on with the next clause.

The heap, the environments, the choice points and the trail are four areas of linear memory. Six machine registers are globals. The heap's top is also the first parameter of every predicate.

## How a Datalog rule becomes Mid

[plan.ts](../../../../../../apps/datalog/src/plan.ts) already says for each version of a rule in which order to visit the goals, which columns are known, and which rows to use: old, new in this round, or both. [mid.ts](../../../../../../apps/datalog/src/mid.ts) turns each version into one function of nested loops.

- The host gives every constant a number. A row is a few words.
- A relation is an array of rows that only grows. The old rows, those of this round and those found in it are three ranges of one array, so the next round begins with two assignments and copies nothing.
- A hash table of row numbers finds duplicates. Each index is a chain from the newest row to the oldest.

A question is a stage of its own, between `bound` and `components`. [demand.ts](../../../../../../apps/datalog/src/demand.ts) takes rules and a question and returns rules. The planner, the database and the Mid stage do not know that it was there. The question's constants are a row of the input relation `question`, so an open database takes another question as an ordinary insertion.

## Design decisions

**1. No abstract machine instructions.** The book compiles to the instructions of the WAM, and an interpreter runs them. Here an argument register is a parameter, a temporary register is an SSA value, and the backend's allocator places them. Reading a term and building one are two branches that meet in block parameters. The standard passes of Mid then save 12 to 39 percent of the time on Wasm.

**2. Everything that outlives a call is in linear memory.** Every call, return and failure is a tail transfer, so no frame of the host waits. A loop of a million calls needs no stack. There are no roots for `keepGcRoots` to keep. A table of answers (Chapter 16) has to set a goal aside and go on with it later, and here that is copying frames.

**3. The collector must keep the order of the heap.** Going back to a choice point frees memory by setting the heap's top back. That is only right if newer cells lie above older ones, and a semispace collector such as [the one of apps/elixir](../../../../../../apps/elixir/src/mid/heap.ts) mixes them (§10.8 of the book shows how a right answer is lost). Mark the cells and slide them together instead, or copy the cells between two choice points into an area of their own. The test at each predicate's entry is the place to begin.

**4. Clauses that come at run time need an interpreter.** `assert/1` adds a clause while the program runs, and compiling a module for each would be slow. Such clauses should run on a small interpreter that is itself a Mid program. [Pull request 133](https://github.com/go-go-golems/compiler-toolkit/pull/133) makes interpreters from the meanings of an IR's operations, which is what this needs.

**5. For Datalog, change the storage first.** The textbook also generates code, in JavaScript, with rows as arrays in hash tables. On two workloads it needs 59 and 95 percent of the database's time. The same loops over numbers in linear memory need 3 percent ([05-generated-javascript.txt](../sources/05-generated-javascript.txt)).

**6. Remove rows by height, and start again when much is lost.** `apps/datalog` clears a component when one of its inputs loses a row. Chapter 19 gives each derived row the height of its lowest derivation. For one edge out of a dense graph of 12 nodes that takes 52 units of work where starting again takes 348. For the middle edge of a chain it takes 300 where starting again takes 90. So the database needs both, and an estimate that chooses.

**7. Compare with the book, and the book with other systems.** Tests use the book's machine, because it is here and it is exact about the order of answers. The book itself was compared with SWI-Prolog and Trealla ([harness/oracle](../../../../../../logic/textbook/harness/oracle/README.md)). That found three mistakes in the book, which are corrected.

**8. Nothing moves into `packages/` yet.** Relations in linear memory could serve both Datalog and Prolog's tables. They move when the second user exists.

## What was measured

All on one shared x86-64 machine with two cores and Node 22.24. Times vary by about a fifth. The outputs are in [sources](../sources/).

| Question | Answer |
| --- | --- |
| Do compiled clauses give the right answers? | Those of the book's machine, in the same order, for 7 classic programs and 3,260 random ones: 2,920 as Wasm, 194 on the interpreter and 146 natively. Up to 40 answers of each random program are compared |
| How fast is it? | 2.5 to 11 times as fast as SWI-Prolog's Wasm build, which does much more than this program |
| Which decisions pay? | The switch on A1: up to 5 times. Tests in front of a cut: a quarter of the time of `tak`. The heap's top as a parameter: no difference |
| Do Datalog plans run on Mid? | The same rows as the database for 2,000 random programs. Evaluation takes 1/36 to 1/66 of the database's time, or 1/7 to 1/17 with building the module and reading all rows back |
| Does a question change the answers? | No, for one random question about each of these programs |
| Does it run on RV32? | `main` has no tail transfers for RV32. With pull request 133 merged into a scratch copy, the 7 programs and 199 random ones give the same answers on the emulator |

## Alternatives considered

- **An interpreter only.** It would make `assert/1` easy, and the book has one to copy. It is still needed (decision 4), but as the second way to run a clause.
- **One Mid function for the whole program, with a block for each continuation.** Jumps would be cheaper than transfers through a table, and pull request 133 makes them possible. A program would then be one very large function, and the allocator works on functions. Not tried.
- **`packages/continuations` for calls that return again.** It saves the frames of a computation when a request is made. A Prolog program would have to do that at every goal that can succeed again. It fits calls to the host better: in this scheme no caller is pending, so a request should cost little. Not tried.
- **Rows as JavaScript arrays, with generated loops.** See decision 5.

## Implementation plan

Each step is a ticket of its own. The first one is this branch.

1. **The book and the experiments.** Done.
2. **Datalog on relations in linear memory.** The database first, with its present executor, then the Mid stage for evaluation and insertion. Done when the tests of `apps/datalog` pass on it and its reports stay the same.
3. **Datalog: negation, aggregates and removal** (Chapters 15 and 19). Done when a stratified program and a shortest-path program agree with the book's engine on random inputs, and removal chooses between height and starting again.
4. **Prolog: the front end** (Chapter 5). Terms, operators, errors and positions in TypeScript. Done when the 210 goals have the outcomes of the table.
5. **Prolog: errors, `catch/3`, `call/N`, `findall/3`, larger integers and floats.** Done when the random programs of the checks of Chapter 8, which throw and catch, agree with the book.
6. **Prolog: `assert/1` and its interpreter, the collector, goals that wait** (Chapters 9 to 11). Done when the random programs of Chapter 9 agree, and when a long loop runs in constant memory.
7. **Tables of answers** (Chapter 16), with relations of step 2 as their storage.
8. **Pages in the Workbench's language laboratory, and the RV32 engine** after pull request 133.

Datalog comes first because its steps have been measured, and because it has a user in this repository: rules that find what a pointer can refer to would give Mid's alias analysis its facts for a whole program. [test/analysis.test.ts](../../../../../../apps/datalog/test/analysis.test.ts) is a small version of that analysis.

## Open questions

- What does the collector cost, and how often should it run?
- How fast is the interpreter for asserted clauses, and is it worth specializing it for a clause that runs often?
- Code grows with the number of clauses: 14 clauses of symbolic derivatives become 20 KB of Wasm. Is a table for the switch on A1 enough, or do rarely used predicates belong in the interpreter?
- [Pull request 132](https://github.com/go-go-golems/compiler-toolkit/pull/132) gives the plans of `apps/datalog` a third way to run, SQLite's bytecode. Should the loops be an IR that all of them share?
- The compiled programs have been run on x86-64 and Wasm. The AArch64 code has only been generated.

## References

- [The textbook](../../../../../../logic/textbook/README.md). `npm run build -w logic/textbook`, then open `logic/textbook/dist/index.html`.
- [apps/prolog](../../../../../../apps/prolog/README.md) and [the two stages of apps/datalog](../../../../../../apps/datalog/README.md#two-experiments-that-extend-the-graph).
- [CTK-DATALOG-001](../../../14/CTK-DATALOG-001--incremental-datalog/index.md), whose section "Later" names negation, aggregates and removal.
