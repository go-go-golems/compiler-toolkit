---
Title: Diary
Ticket: CTK-SQLITE-001
Status: active
Topics:
    - frontend
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/sqlite/test/random.ts
      Note: Random rules, tables and queries
    - Path: repo://.gate.d/48-sqlite.ts
      Note: The source as a gate fetch
ExternalSources: []
Summary: From a prototype outside the repository to apps/sqlite, its tests and its handout, with what failed on the way.
LastUpdated: 2026-12-23T18:55:00-05:00
WhatFor: Reviewing the change and resuming the work
WhenToUse: Before continuing CTK-SQLITE-001
---

# Diary

Steps 1 to 4 were written down after the work, from notes. Where a failure is described without its output, the output was not kept.

## Step 1: Try it outside the repository

The question was what it would look like to compile Datalog into the inside of SQLite. A prototype in one web page answered it: rules to a small IR, the IR to SQLite's bytecode, the bytecode into a SQLite with one added C function. Then the same IR was compiled to WebAssembly from inside a running statement, and SQLite's own plans were read back into it.

It is not in this repository. What it showed is: SQLite accepts programs that it did not write if its own `sqlite3FinishCoding` finishes them, and the interpreter is not what makes them slow.

### Prompt Context

**User prompt (verbatim)**

> so look at github.com/go-go-golems/compiler-toolkit and now imagine we have a datalog/prolog program and we lower it to custom IRs or so and can then recompile it to SQL, or even better, take sqlite apart and recompile it to the internal SQL IR/VM. what would that look like ?
>
> like imagine we could integrate sqlite + the compiler together at runtime, either by integrating an interpreter into sqlite or like, allowing sending internal VM / sqlite IR planner stuff over

**Assistant interpretation:** Show it with something that runs, not with a sketch.

**Inferred user intent:** Find out whether the toolkit's way of working reaches into a system that has a bytecode of its own.

### What I learned

- SQLite's SQL allows a recursive table once per `SELECT`. The bytecode has no such limit.
- A profile of the bytecode for `reach` gives the interpreter a tenth of the time. The rest is B-trees and comparing rows ([05-profile.txt](../sources/05-profile.txt) repeats it with the final code). So translating operations one by one was not worth trying further, and choosing other storage was.

## Step 2: apps/sqlite in TypeScript

The prototype was plain JavaScript with the toolkit, `apps/datalog` and Mid bundled into one file, and its SQLite was built by clang. Here it is TypeScript against the workspaces themselves, with stage graphs around the steps, and ctk-c builds SQLite. Writing it again also closed gaps in what it could be trusted with: collations, partial indexes, defaults of added columns, `REAL` columns, and runs with more values than the code was made for.

### Prompt Context

**User prompt (verbatim)**

> make a PR?

This answered the question whether the prototype should become `apps/sqlite`.

**Assistant interpretation:** A workspace that follows this repository's rules, on a branch, with tests, a gate suite and documentation.

**Inferred user intent:** Be able to review it and merge it.

**Commit (code):** 5844f89 — "Add apps/sqlite: an IR for the programs that SQLite's virtual machine runs"

### What I did

- `vdbe.ts` defines the IR with `tk.ir`, `tk.frag.edges` and an `eval` for every operation. `model.ts` runs it.
- `lower.ts` turns `apps/datalog`'s plans into loops, with a strategy (`agendaFirst`) that puts the new row first. `assemble.ts` places blocks, registers and addresses. `lift.ts` and `passes.ts` read SQLite's plans and improve them.
- `storage.ts`, `lookup.ts`, `compile.ts` and `native.ts` compile while the statement runs.
- `c/ctk-sqlite.c` includes `sqlite3.c`. `sqlite/ctk-sqlite.patch` adds one operation in the place of `OP_Abortable`, which only a debug build uses.

### Why

- See the [design](../design-doc/01-an-ir-for-sqlites-virtual-machine.md).

### What worked

- Defining the meaning of each operation next to its shape. Random rules could be compared with `apps/datalog` before any bytecode existed.

### What didn't work

- `npm run -s sqlite:fetch -w apps/sqlite` ends here with `curl: (22) The requested URL returned error: 403`: this environment does not allow connections to sqlite.org. The amalgamation was built from the tag `version-3.54.1` of https://github.com/sqlite/sqlite (57520227c95396ce39ba6ecaac8d475b78dd3964, SQLite's 555e07ef33f6), put where the download would have gone, and patched with the same patch. **The pinned archive and its SHA-256 were therefore never used by this app here.** The pin is `apps/c/realworld/sqlite`'s.
- A failed bytecode statement reported `SQL logic error`. SQLite has the real message only after `sqlite3_reset`.
- `module.clone()` copies the module's `meta` deeply, so cursors that were listed there were no longer the cursors in the operations. Cursors are now collected from the operations (`allCursors`), and `meta.answer` is a cursor's number.
- With `TK_CHECKS=1` the toolkit refused an analysis in `dropChecks` that was older than the last change. The pass decides everything first now, and changes the program afterwards.

### What I learned

- A lookup in compiled code is only right if the program asks for one key and stops where the key ends. The first test for that refused many good programs. `lookup.ts` proves it with a small dataflow analysis: which values are known to be equal to the key that the cursor was sent to.
- In a `REAL` column SQLite stores 1.0 as the integer 1 and turns it back when reading. `ALTER TABLE ADD COLUMN` leaves old rows short, and the reader supplies the default. Both have to be done by whoever writes the bytecode.

### What was tricky to build

- An `IdxInsert` can go where a failed `NotFound` left the cursor, which saves a search. That is only right if this search is the only way to the insert. `assemble` follows the blocks backwards, and there is a test with a program in which it is not.
- Errors thrown by the compiler, which is JavaScript, must not pass through SQLite's C frames. `Database` catches them, returns a negative address, and throws them again from `rows()`.
- Sets of bits have a size. A later run can have more values than the code was made for, so the code compares first and gives its place back to the compiler.

### What warrants a second pair of eyes

- `verify` in `vdbe.ts`. It is what stands between a wrong program and undefined behaviour in C.
- `ctk_prepare`, above all what it copies from SQLite's code generator: the key description of `WITHOUT ROWID` tables, defaults, `sqlite3CodeVerifySchema`.
- `assemble.ts`, `loadConstant` and the parallel moves on edges.

### What should be done in the future

- Integers larger than 32 bits as constants in rules, `Count`, and the operations for sorting.

### Code review instructions

- Read `vdbe.ts`, then `test/ir.test.ts`. Run `npm run -s example -w apps/sqlite` and compare its output with chapters 5 and 6 of the [handout](../../../../../../apps/sqlite/docs/handout.md).

### Technical details

- Node 22.24.0, x86-64. SQLite built by ctk-c in 20 seconds: 882,711 bytes.

## Step 3: Gate and workflow

The suite needs SQLite's source and wasi-libc. The source became a fetch of its own, because this app patches it. The workflow on GitHub fetches it before `npm test`.

### Prompt Context

**User prompt (verbatim):** see Step 2.

**Commit (code):** cf0e353 — "Test apps/sqlite in the gate and on GitHub"

### What I did

- `.gate.d/48-sqlite.ts` declares the fetch and its pin. `.gate.d/10-suites-packages.ts` has the workspace, and `npm run plans:update -w tools/gate` wrote the planner's fixtures.
- Added the two entries of the workspace to `package-lock.json` by hand. The npm here is older than the one that wrote the file and would have dropped the `libc` fields of other packages.

### What worked

- `npm run -s gate -- test --base origin/main --suites … --here` with enforced file access: `test/apps/sqlite` (17 and 17), `typecheck/apps/sqlite`, `test/tools/gate` (287, 5 skipped) and `typecheck/tools/gate` passed in 2:55. Step 5 repeats this for the final tree.

### What didn't work

- The enforced run first failed on a `fetch` whose data was there already. `fetchSQLite` now says `there already: …` and ends.

### What warrants a second pair of eyes

- `.gate.d/lib.ts` changed by one entry, and the planner therefore reaches many more suites: every type check, and those of apps/js, apps/jvm and the backends. They were not run here.

## Step 4: Random programs, and breaking the code

A compiler that is wrong returns a row too few. So every random question is answered by `apps/datalog` or SQLite, by the IR in JavaScript, as bytecode, and compiled with and without Mid's passes, and all have to agree.

### Prompt Context

**User prompt (verbatim):** see Step 2.

### What I did

- `test/random.ts` makes rules, tables (keys, indexes, defaults, reals, partial indexes, other collations) and queries. `test/fuzz.ts` runs many of them from a seed.
- [break-on-purpose.mjs](../scripts/break-on-purpose.mjs) changes the code in 27 places, one at a time, and runs random programs and the tests.

### What worked

- 1,500 programs with 4,500 questions, seed 2026: no difference.
- 6,000 queries, seed 2026: no difference. 4,734 plans were read and sent back, 3,247 compiled. Step 7 has the runs that replaced these two.

### What I learned

- Random programs noticed 14 of the 27 changes and tests written by hand 11 more ([04-break-on-purpose.txt](../sources/04-break-on-purpose.txt)). Most of these tests were written because an earlier round had missed something. What random programs rarely make are failed searches with two ways to the insert, texts as rowids, sets that get a row twice, and data that grows between two runs.
- Two changes are not noticed because the rows stay the same: a row that is joined with itself twice, and a `Once` that is read as if it ran every time.

### What didn't work

- In the last round nothing noticed `looksUpOneKey` always saying yes. No plan of SQLite's and no rule makes a lookup that goes on past its key, so the refusal had never been tried. A program written by hand does it now.
- Writing that program showed a gap in `verify`. The IR's `match` asks whether a row begins with the key, and the model in JavaScript answers that. SQLite's `IdxGT` only asks whether the row comes after the key. For a cursor that was sent to another key they differ. `verify` now uses the analysis from `lookup.ts` to refuse such a program. Neither `lower` nor `lift` makes one: the long runs gave the same counts before and after.
- With "a row is appended without room for it", the tests did not end. They were stopped after 11 minutes, and the script has a time limit now.

### What warrants a second pair of eyes

- What the generator does not make: outer joins, sorting, ranges, expressions, triggers, and tables with more than 13 rows. `example:calls` compares the rows of five questions over 6,029.

### Technical details

- Both long runs used `src/` as it was before the review.

## Step 5: A handout for newcomers, and what reading it found

The handout explains the application to someone who knows JavaScript and tables, and nothing else that it uses. Each chapter introduces what the one before has made necessary: joins, rules, one list of new rows, SQLite's machine, a listing in bytecode, the IR, lowering, assembling, reading plans, a profile, storage, compiling in the middle of a statement, tests.

Following it from the repository root as a reader would, with nothing but its own text, found one bug in the command line and one wrong expectation about the tests.

### Prompt Context

**User prompt (verbatim)**

> Write a pedagogical organized handout for a new developer / new to sqlite / new to ctk / new to the techniques where you motivate concepts first and introduce all necessary prerequisite fundamentals needed. /textbook-authoring

**Assistant interpretation:** One text that can be read from the first page to the last, with one small example that stays the same.

**Inferred user intent:** Somebody else should be able to work on this.

### What I did

- Wrote it as a document outside the repository. [handout-from-export.py](../scripts/handout-from-export.py) makes `apps/sqlite/docs/handout.md` from its export, with a Mermaid diagram and a table for the drawing and the chart.
- Took the code blocks out of the file and ran them as the exercises say. `test/ir.test.ts` compares the two long listings with what the code prints.
- Repeated the profile of chapter 10 with [profile-bytecode.mjs](../scripts/profile-bytecode.mjs). The shares are within 3 points of those in the text.

### What didn't work

- `npm run -s sqlite -w apps/sqlite -- run points.tmp.dl --data points.tmp.sql` in the root ended with `Error: ENOENT: no such file or directory, open 'points.tmp.sql'`. npm starts a workspace's script in the workspace's directory. The command line now takes paths from `INIT_CWD`, where npm was started, and has a test. The README had the same command.
- The text suggested that random queries notice a set that keeps rows twice (`guarded = false` in `storage.ts`). `npm run -s fuzz -w apps/sqlite -- sql 500 7` passed with that change. One test failed: `not ok 15 - programs written by hand: values that change places, a set filled without asking, a text as a rowid`. The exercise now asks which of the two notices.

### What I learned

- `fetchProject` was run on an archive made from the source used here: checking, unpacking and patching give the same `sqlite3.c`, byte for byte. Only the download of the pinned archive is left untested.

### What warrants a second pair of eyes

- The text itself. Its author read it twice. No newcomer has read it yet.

### Code review instructions

- Read chapters 1 to 6 with `npm run -s example -w apps/sqlite` beside them.

## Step 6: Hand it over

The branch became pull request 132. While its first run was going on, two others were merged, so main went into the branch.

### Prompt Context

**User prompt (verbatim)**

> also open the PR now

**Assistant interpretation:** Push `ctk/sqlite-001` and open the pull request against `main`.

**Inferred user intent:** Review it on GitHub.

### Evidence and commits

- `npm test -w apps/sqlite` on the final tree: type check, 18 tests with `TK_CHECKS` off and 18 with it on.
- `npm run -s gate -- test --base origin/main --suites test/apps/sqlite,typecheck/apps/sqlite,test/tools/gate,typecheck/tools/gate --here` on fe482a6: PASS after 2:49 with enforced file access ([06-gate.txt](../sources/06-gate.txt)). The files that were not committed then are those of this ticket.
- The workflow's run 51429375152 downloaded the pinned archive, checked it and applied the patch. That closes the open point of step 2.
- ed8f5a4f merges main with #129 and #130. The one conflict was in `package-lock.json`, where both sides had added a workspace in the same place. Both stay. `npm run plans:update -w tools/gate` changed nothing in the merged fixtures. `npm test -w apps/sqlite` passes with the changed Mid, and the same four gate suites pass again, in 3:19.

### Noteworthy decisions or failures

- The first attempt to get push access was answered with "link your GitHub account to let Claude access repositories". It worked after the account was linked.

### Remaining requirements and next action

- The narrowed checkpoint on uu and bling.

## Step 7: What the review found

Both workflow runs passed. A review bot had left two comments, and both were right: two kinds of question got wrong rows, without any error. Neither could have been found by the random tests, because no generated query contained a blob and no generated table had an `INTEGER PRIMARY KEY DESC`.

So the search went on for more of the same kind: what `lift` skips, what TypeScript works out about a table, and what values and column types the generators never made. That found two more.

### Prompt Context

**Source:** two comments of `chatgpt-codex-connector` on pull request 132, about de2896c6. They are a review, not a request of the user.

> Reject Blob operations unless they only initialize a Bloom filter

> Distinguish descending integer primary keys from rowid aliases

**Assistant interpretation:** Check both claims, correct what is wrong, and close the gap in the tests that let them through.

### What I did

- `lift.ts` skips a `Blob` only if it has no content, which is how a Bloom filter starts. Whatever else is skipped in the future, a register that is read and never written ends in `Unread`.
- `ctk_column` in `c/ctk-sqlite.c` returns what SQLite itself holds about a column: the type it prefers, whether it is the rowid, and whether it has a collation of its own. The TypeScript that worked out the first two is gone.
- `toSql` writes `IS` where both sides can be NULL, `+` where SQL would convert a side, and `COLLATE BINARY` where a column folds case.
- `test/random.ts`: blobs, `STRICT` tables, `ANY`, `INTEGER PRIMARY KEY DESC` and constants in the queries; `checkValues` for rules over typed columns with NULL and blobs.

### What worked

- The new generators on the old code: a wrong answer at query 8, 5 and 0 and at program 6, 12 and 20, for the seeds 1, 2 and 3.
- On the new code with seed 2026: 1,500 programs ([01-random-rules.txt](../sources/01-random-rules.txt)), 1,500 programs over typed columns ([07-random-values.txt](../sources/07-random-values.txt)) and 6,000 queries, 4,578 of them read and 2,981 compiled ([02-random-sql.txt](../sources/02-random-sql.txt)). No difference.
- The gate, with enforced file access: `test/apps/sqlite` (21 and 21) and both type checks pass ([06-gate.txt](../sources/06-gate.txt)).

### What didn't work

- `SELECT x'0102'` gave NULL. The table `t(id INTEGER PRIMARY KEY DESC, value)` with the keys 42 and 7 gave 1 and 2, as bytecode and compiled.
- In `s(a ANY, b INTEGER) STRICT`, `WHERE a = b` missed the row with the text 12 and the number 12. In such a table `ANY` converts nothing, and everywhere else it is a numeric type.
- `toSql` missed rows that are equal because both are NULL, and found some that are equal only after a conversion or without regard to case. The bytecode had been right.

- In the same gate run one test of `tools/gate` failed: `real processes: a job that times out is stopped, keeps what it finished, and only the rest runs again`. Its jobs have 400 ms, and the two cores were busy with the other suites. It passed five times alone, and `test/tools/gate` passed when it ran by itself on the same tree.

### What I learned

- A differential test is only as good as its generator. It is worth reading the generator and asking what it never makes.
- In a derived table, a column that comes from a `REAL` column turns integers into floating-point numbers when it is read. 9007199254740993 comes back as 9007199254740992. A `+` in front of the column prevents it.

### What warrants a second pair of eyes

- The list of skipped operations in `lift.ts`. Each of them was checked for a register that it writes.
