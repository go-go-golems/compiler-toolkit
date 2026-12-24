---
Title: An IR for SQLite's virtual machine
Ticket: CTK-SQLITE-001
Status: review
Topics:
    - frontend
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/sqlite/c/ctk-sqlite.c
      Note: The way in and out, and what compiled code calls
    - Path: repo://apps/sqlite/sqlite/ctk-sqlite.patch
      Note: The one operation added to SQLite's interpreter
    - Path: repo://apps/sqlite/src/lift.ts
      Note: Coroutines disappear because addresses in registers are known
    - Path: repo://apps/sqlite/src/native.ts
      Note: The compiler that puts its result in its own place
    - Path: repo://apps/sqlite/src/storage.ts
      Note: What each cursor's rows are kept in
    - Path: repo://apps/sqlite/src/vdbe.ts
      Note: The IR and its checker
ExternalSources:
    - https://sqlite.org/opcode.html
    - https://sqlite.org/lang_with.html
Summary: Why programs enter SQLite as bytecode and through one added operation, why the IR keeps SQLite's cursors, and why compiling waits until the statement runs.
LastUpdated: 2026-12-23T15:10:00-05:00
WhatFor: The reasons behind apps/sqlite
WhenToUse: Before changing where programs enter SQLite or what the IR can say
---

# An IR for SQLite's virtual machine

## Summary

`apps/sqlite` gives SQLite's bytecode an IR. Datalog rules are lowered to it, SQLite's own plans are read back into it, and both return to SQLite as bytecode or as WebAssembly that one added operation calls. SQLite's planner, B-trees and transactions are used as they are.

The [handout](../../../../../../apps/sqlite/docs/handout.md) teaches the parts. This document keeps the reasons.

## The problem

`apps/datalog` evaluates rules in JavaScript, over facts it is given. Data usually lives in a database. The direct way is to turn rules into SQL, and it ends early. SQLite allows a recursive table once per `SELECT`, so `reach(X, Z) :- reach(X, Y), reach(Y, Z)` cannot be said, nor can most analyses in which two predicates need each other. Of 4,500 random questions, 1,731 have no single SQL statement.

What SQLite does accept, it runs in its own way. In a recursive query each row is packed, looked up in a B-tree, added to it, added to a queue, and deleted from the queue. Nothing in SQL can ask for anything else.

## Where a program can enter SQLite

| Way in | What it allows | What it costs | Used |
| --- | --- | --- | --- |
| SQL text | What SQL can say | Nothing | To compare with (`toSql`) |
| A virtual table | Any rows, computed outside | The program is outside too. It reads SQLite's tables through SQL, and SQLite's own plans cannot be changed | No |
| The parser's or the planner's structures | Any query plan | Large private structures. Recursion has the limits of SQL | No |
| Bytecode, through `sqlite3FinishCoding` | Any loops over any cursors | One C function in SQLite's translation unit. Bytecode is private to a release | Yes |
| An operation that calls a function | Anything | A patch of 17 lines. Whoever calls it is responsible for everything | Yes, for compiled code |

## Decisions

**The IR keeps SQLite's cursors.** A value is defined once, but a cursor moves. Turning the cursor's position into a value would have made every operation on a B-tree take and return one, and the way back to bytecode would have had to prove that the positions never overlap. A cursor is an object with a description (a table, a set or a list, and the order of its columns). Finding all uses of a cursor is then a walk over the operations, and that walk is what chooses the storage in compiled code.

**Every operation has a meaning in JavaScript.** `Model` runs a program over sorted arrays. Lowering, the passes and reading plans can be tested without SQLite, and an error shows up in the first form that has it.

**One list of new rows, not rounds.** Rounds need two sets that are swapped and emptied. With a list, `Next` finds rows that were added since, and each row is taken once. It becomes visible to lookups when it is taken, so two rows meet exactly once, also in a rule that uses the recursion twice.

**Programs are checked before SQLite sees them.** SQLite trusts its bytecode. A column read before its cursor stands on a row is undefined behaviour in C. `verify` follows every way through the blocks, and `assemble` always calls it. It also refuses what SQLite would run in another way than the IR means it: `match` asks whether a row begins with a key, and `IdxGT` only whether it comes after the key, so the key has to be the one that the cursor was sent to.

**SQLite says what its columns are.** Whether a key is the rowid, which type a column prefers and how it compares do not follow from the declaration alone. `ctk_column` reads them from SQLite's own description of the table. Working them out in TypeScript gave wrong rows for `INTEGER PRIMARY KEY DESC` and for `ANY` in a `STRICT` table.

**Reading a plan may fail, and then nothing is lost.** `lift` knows 60 of 191 operations. The others end in `Unread` with the operation's name, and the statement runs as SQLite planned it. An operation can only be skipped if nothing reads what it writes, so a register that is read and never gets a value ends in `Unread` too. The same holds for `NotCompiled` and `NotSql`.

**A coroutine is control flow, not data.** SQLite keeps return addresses in registers. `lift` works through pairs of an address and the known contents of those registers, so every `Yield` goes to a known block. Code that is reached with two contents is written twice.

**Compiling waits until the tables were read.** A set of pairs is one bit per possible pair if there are few different values, and a hash table if there are many. That number is known only in the middle of the statement. So the operation calls the compiler at first, and the compiler puts the function it makes in its own place. Code for bits checks the number again in each run and gives its place back if it has become too large.

**SQLite reads the tables and hands out the rows.** Compiled code never touches a page of the database. This costs one pass over every table in each run. In return, transactions, the check of the schema and result rows stay SQLite's, and compiled code only knows numbers.

**ctk-c builds SQLite.** `c/ctk-sqlite.c` includes `sqlite3.c`, which makes SQLite's private functions visible. The source is the archive that `apps/c/realworld/sqlite` pins. The build is kept in `apps/sqlite/out`, by a hash of everything it is made from.

**Speed is reported, not tested.** The numbers in the README come from one machine. The suites compare rows.

## What this does not decide

- **When to compile.** Making the code takes 10 to 70 ms. For the smallest question in `example:calls` that is many times what running it takes. A rule needs the number of rows, which the statement knows by then.
- **Other releases of SQLite.** The operations' numbers are read from the build and `database.ts` compares which of them jump. What they mean was tested with 3.54.1.
- **Databases on disk.** The module keeps everything in memory. A native build would need the same operation and one of the toolkit's machine-code backends in place of WebAssembly.
- **Order.** Rows from compiled code come in the order in which they were found. A plan that needs sorted rows is refused.
