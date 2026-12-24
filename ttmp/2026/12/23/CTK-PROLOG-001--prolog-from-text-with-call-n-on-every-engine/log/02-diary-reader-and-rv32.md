---
Title: 'Diary: reader and RV32'
Ticket: CTK-PROLOG-001
Status: active
Topics:
    - frontend
    - backend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/prolog/src/prolog.ts
      Note: prolog.open and queries
    - Path: repo://apps/prolog/src/reader.ts
      Note: The reader
    - Path: repo://apps/prolog/src/rv32.ts
      Note: The RV32 engine
    - Path: repo://apps/prolog/src/writer.ts
      Note: The writer
    - Path: repo://apps/prolog/test/conform.test.ts
      Note: The conformance table and its lists
ExternalSources: []
Summary: 'Part A of the ticket: the RV32 engine, the reader, the writer, prolog.open and the conformance table.'
LastUpdated: 2026-12-24T01:00:32.396723133-05:00
WhatFor: Evidence for part A, and what failed on the way.
WhenToUse: Before changing the reader, the writer, prolog.ts or rv32.ts.
---

# Diary: reader and RV32

Part A of CTK-PROLOG-001 (packages P1 and P2), in the worktree `logic-reader` on the branch `ctk/prolog-001-reader`. The design is Sections 4, 5, 12, 15, 17 and 18 of the guide, the brief is `sources/06-brief-part-a.md`. Oldest entry first. Heavy commands ran through `batch`, on a laptop that other agents use at the same time (load 5 to 10).

## Step 1: The RV32 engine (A1)

The emulator's engine is a port of `scripts/09-rv32.ts` into the app, with a script that compares it with Wasm and the book's machine. It worked at the first run, and its cycles are those that the guide lists.

### Prompt Context
**User prompt (verbatim):** "Then, implement them, in subagents if appropriate, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)"

**Assistant interpretation:** Build part A of this ticket, steps A1 to A5 of Section 17.2, with a commit and a diary entry for each step.

**Inferred user intent:** Prolog that is usable from text, on every engine, with evidence that the answers are right.

**Commit (code):** `ca775f4`, "prolog: an engine for RISC-V code on the emulator, and its cycles on the P4 model"

### What I did
- `packages/backend/src/rv32/emu.ts`: removed the import `RETURN_ADDRESS`. `wrapsplit.ts`: removed `hasCall`.
- `src/rv32.ts` with `rv32` and `rv32Model`; the type `EngineFactory` in `src/engines.ts`; the export `./rv32`; the dependency `@go-go-golems/rv32` in `package.json` and `package-lock.json` (one line by hand).
- `test/rv32.ts` and the script `npm run rv32`. `bench/targets.mjs` now compiles all seven programs for RV32 instead of one.
- README: the last paragraph said that the RV32 backend refuses the program. New section "Engines".

### Why
- `load` in `rv32.ts` clones the functions, because `compileRv32Mid` changes them. The script makes two engines from one program to hold that.

### What worked
- `batch npm run -s rv32 -w apps/prolog`: 9 of 9 checks in 65.6 s, 47.8 s of them for the 100 random programs.
- `npm run -s check` in `apps/prolog` (6.7 s) and in `packages/backend` (3.9 s).
- The cycles are the guide's: nrev 31,860, deriv 17,681, qsort 66,032, primes 115,810 with `heapTop: 'argument'`. The code is 12 to 36 bytes smaller than in the guide's table, which was made with the prototype. I did not look for the cause.
- Code sizes from `npm run -s targets`: 3,408 B (tak) to 49,556 B (deriv).

### What didn't work
- `tail -40 file1 file2 file3`: `tail: option used in invalid context -- 4`. Read the files one by one.

### What I learned
- Loading the package takes 0.26 s and `rv32.ts` alone 0.29 s, measured with an `import()` in an empty script. Most of the time is Mid and the backends that both need.

### What was tricky to build
- `region.bytes` is a view into a larger buffer, so the `DataView` needs its offset and length.

### What warrants a second pair of eyes
- `rv32Model` uses the board's memory map, with 48 MB for the program's areas. Larger areas fail when the engine is made.

### What should be done in the future
- N/A

### Code review instructions
- `apps/prolog/src/rv32.ts`, then `npm run -s rv32 -w apps/prolog`.

### Technical details
- The table of cycles is in the README, "Engines".

## Step 2: The reader (A2)

I wrote the tests first: tokens, clauses and goals against the textbook's reader, a table of messages with their places, and texts with random mistakes. They failed because `src/reader.ts` did not exist, and then I ported the reader. The library of the prototype patch is one of the programs from the start (risk 1 of Section 20). It reads without a change: 43 clauses.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Port `KINDS`, `tokenize`, `Operators` and `Reader` with places, and refuse what the engine has no values for.
**Inferred user intent:** A mistake in a program is reported where it stands.
**Commit (code):** `a7ba096`, "prolog: a reader for programs and goals, with a place for every clause and every mistake"

### What I did
- `src/reader.ts`, `test/reader.test.ts`, exports in `src/index.ts`.
- `node --conditions=ctk-source --stack-size=4000 --test apps/prolog/test/reader.test.ts`, with `TK_CHECKS` empty and 1.

### Why
- `text([head, ...body])` of `test/reference.ts` numbers variables by identity, so equal texts mean the same term with the same shared variables. The textbook's writer is the judge, not ours.
- Tokens are read one at a time while parsing. The textbook splits the whole text first, so a stray quote on the last line hides a mistake on the first.

### What worked
- 8 of 8 tests in both modes, 2 s each. 4,000 texts with one random mistake give the same term as the textbook's reader or an error at the same place.
- `op/3` has the textbook's error in 945 combinations of arguments, and leaves the same table. This also gives the six rows of the conformance table that the guide lists as "still to do".
- 50,000 clauses (3.7 MB) in 2.5 s.

### What didn't work
- `43 !== 49` and `189 13` where I expected 49 clauses in the library and 16 refused goals: my own counts were guesses. The library has 43 clauses.
- `line 4, column 16: expected a full stop but found q` for `:- dynamic q/2, r/0.` The standard's table has no operator `dynamic`, and neither has the textbook.
- `the operator = allows at most 699 on its left, but the term there has priority 1200` for `p :- a = b = c.` The textbook reports the outermost level, and the useful number is 700.
- `error TS2339: Property 'at' does not exist on type 'never'`: TypeScript keeps the narrowing of a private field across a method call. The field now has a value that means "none" instead of `undefined`.

### What I learned
- The textbook's reader cannot read `'\x41\'`: its expression for quoted names takes `\'` for an escaped quote. The same holds for `0'\x41\`.
- `/* ...` without an end is read by the textbook as a name. Here it is an error.

### What was tricky to build
- Which reason to give when an operator does not fit. Every level of the parser that ends at the operator comes by. The innermost one that has room for the operator's priority is right; if there is none, the outermost is.
- `:- dynamic p/1.` works without making `dynamic` an operator elsewhere. Otherwise `writeq(dynamic(a))` would change.

### What warrants a second pair of eyes
- The order of the tests in `Operators.declare`.

### What should be done in the future
- `test/reader.test.ts` reads `LIBRARY` from the patch in `sources/`. Step C1 should import it from `library.ts`.

### Code review instructions
- `src/reader.ts` from `#expr` and `#primary`, then the table of messages in `test/reader.test.ts`.

### Technical details
- Refused with a place: floats, integers outside of 28 bits, unknown escapes, characters above 0x10ffff, terms nested beyond the host's stack, `-->`, `?-` in a program, heads that are variables or numbers, unknown directives and flags.

## Step 3: The writer (A3)

The writer is the smaller half of the port. The test came first again: random terms with random operators have to give the textbook's text, and reading that text has to give the term. All 4,000 passed at the first run of the port.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Port `join`, `Writer`, `writeq`, `writeCanonical` and `naming`.
**Inferred user intent:** Answers that can be pasted back as goals.
**Commit (code):** `00c9f08`, "prolog: a writer whose text reads as the same term"

### What I did
- `src/writer.ts`, `test/writer.test.ts`.
- `writeBinding(x, t)` for `X = t`, where t is an operand of `=`: `O = (=)`, `G = (a,b)`.

### Why
- `naming()` recognises variables that `Symbols.read` made by their name `_G65536`, because it makes an object for each place where a variable stands. All others count by identity.

### What worked
- 4 of 4 tests in both modes, 2 s. A list of 200,000 elements is written without using the host's stack.

### What didn't work
- `1288891 !== 1088891`: my expected length of that list left out the commas.

### What I learned
- The names of the pool with the most effect were `|`, `''`, `/*`, `.` and `😀`: each needs quotes for a different reason.

### What was tricky to build
- N/A: the hard cases (`(fy 1)yfx 2`, `(a & b)+c`) were solved in the textbook already.

### What warrants a second pair of eyes
- `operand` asks for the operator names of both tables. A name that is only a postfix operator gets brackets too, as in the textbook.

### What should be done in the future
- N/A

### Code review instructions
- `Writer.#operator` in `src/writer.ts`.

### Technical details
- A term that is nested deeper than the host's stack raises `a term is nested too deeply to be written`.

## Step 4: prolog.open and the terminal command (A4)

`src/prolog.ts` puts the parts together as Section 12 describes: a program is read at once, a goal is read when the query is made, and compiled when the first answer is asked for. Trying it with machine code and the default areas showed that each answer took 1.1 seconds, because the engine copied all 104 MB of memory for it.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** The three callers of Section 12.1, the moments of Section 12.3, and `bin/prolog.mjs`.
**Inferred user intent:** Prolog that can be used without knowing the compiler.
**Commit (code):** `d15a58e`, "prolog: prolog.open(text).query(goal), and a command for the terminal", and `264b357`, "prolog: an answer from machine code copies the pages that it needs, not all of memory"

### What I did
- `src/prolog.ts`, `bin/prolog.mjs`, `test/prolog.test.ts` (12 tests), the README section "From text".
- `src/engines.ts`: `paged` copies a page of 64 KB when something in it is read for the first time.

### Why
- The texts of answers follow the textbook: a variable of the goal without a value is not listed, and of two that were made equal the first name counts (`X = Y` gives `Y = X`). The conformance table expects these texts, and each can be read as a goal.
- `bindings` has every variable of the goal, and a variable is one object in all terms of an answer. `Symbols.read` makes one object for each place.
- `all()` fills `Uncaught.found`, and `next()` does not: its caller has the answers already, and a search that never ends would keep all of them.

### What worked
- 11 of 12 tests in both modes (6 s and 9 s). The twelfth is marked `todo`: `query('p, 1')` has to be a `SourceError`, and the test of goals in `check` is step B1 of the other part. `prolog.ts` already passes each goal to `check`, so the test passes when the parts meet.
- Milliseconds for one more answer of `p(0). p(N) :- p(M), N is M + 1.`:

| Engine | Default areas (104 MB) | Small areas (1.6 MB) |
|---|---:|---:|
| wasm | 0.02 | 0.01 |
| native, before | 1,111 | 16.9 |
| native, now | 1.9 | 1.0 |

### What didn't work
- Three wrong expectations in my tests: the message of the trap is `unreachable` and not `divide by zero`, the column of the full stop in ` p(2.` is 5, and `X likes likes Y` fails at `Y`, because `likes` alone is an atom.
- `String(p.query('long(20000, L)').first())` fails with `Maximum call stack size exceeded`, and without `--stack-size=4000` a list of 3,000 elements fails already. The cause is `Symbols.read` in `src/cells.ts`, which calls itself for the rest of a list. That file belongs to part B, so I did not change it.

### What I learned
- The native engine talks to its process in lines of hexadecimal text, 64 KB of memory for each request.

### What was tricky to build
- `solutions` cannot tell a trap from a mistake in the host. `explained` wraps `start` and `redo` of the engine, so only errors from there get the sentence about full areas.
- `named` walks the terms with a list of its own instead of calling itself, because a list can be longer than the host's stack is deep.

### What warrants a second pair of eyes
- `paged` returns a `Proxy` around a `DataView`. Every reading method goes through it; `buffer` shows zeros for pages that were not read.

### What should be done in the future
- `Symbols.read` should go through the last argument in a loop.
- `prolog.library` is step C2.

### Code review instructions
- `class Run` in `src/prolog.ts`, then the test "the engine is closed at the end, by first, all, close and break, and after an error".

### Technical details
- `prolog.ts` passes dynamic predicates to `check` as heads without a body, so that `:- dynamic('$p'/1).` is refused with its place.

## Step 5: The conformance table, and a look at both parts together (A5)

`test/conform.ts` answers a question of the textbook's table with this system, and `test/conform.test.ts` holds the outcome of all 210. A row that fails has to stand in the list of the package that will answer it, and a row that passes must not. Before part B this gives 90 rows. A trial merge with the state of part B after its step B3 worked without a conflict.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** `ask(program, goal)`, the list of expected failures, the round trip, and the programs of the benchmark from text.
**Inferred user intent:** A number for how much of the standard works, which cannot become wrong unnoticed.
**Commit (code):** `3602453`, "prolog: the textbook's conformance table, 90 of 210 rows before goals as terms"

### What I did
- `test/conform.ts`, `test/conform.test.ts`; in `test/writer.test.ts` a round trip of every clause of the programs.
- `batch npm test -w apps/prolog`, once.
- `git worktree add --detach` in the scratchpad, `git merge --no-commit ctk/prolog-001` at `68fdfef`, the type check, four test files and `npm run rv32` there. The scratch worktree is removed again.
- "As built" notes in the guide: Sections 4.1, 4.2, 5.3, 5.4, 12.3, 12.5, 18.3 and 19.1.

### Why
- Rows that the reader, the writer or `op/3` answers are counted apart, because the engine does not run for them.

### What worked
- Full test run: 52 tests in each mode, 51 pass, 0 fail, 1 `todo` (Step 4). 134 s with checks off, 231 s with checks on, on the busy laptop.
- Rows by group:

| Group | Right | On the engine | By the reader and the writer | The rest |
|---|---:|---:|---:|---|
| tokens | 10 of 11 | 5 | 5 | a float |
| operators | 25 of 26 | 7 | 18 | `^` (P5) |
| minus | 13 of 14 | 8 | 5 | `compound/1` (P5) |
| writing | 20 of 21 | 0 | 20 | `write/1` (P5) |
| quoted text | 4 of 10 | 4 | 0 | P5 |
| order | 0 of 16 | | | P5, floats |
| types | 7 of 23 | 7 | 0 | P5, floats |
| errors | 0 of 22 | | | `no_such(1)` with part B, P5, a float, modules |
| arithmetic | 8 of 18 | 8 | 0 | P4, P5, floats |
| control | 3 of 41 | 3 | 0 | 23 with part B, 13 P4, 2 P5 |
| modules | 0 of 8 | | | not planned |
| all | 90 of 210 | 42 | 48 | |

- In the trial merge 17 of the 24 rows of part B pass already, and none fails that is not in a list. The `todo` test passes. The emulator gives the same answers and the same cycles.

### What didn't work
- `npm test` ran for 11 min 55 s of wall time, because `batch` shares the laptop with the jobs of other agents.
- In the trial merge `assert.ok(size() < before)` failed: my test expected that `optimize` makes a program smaller. With the linker the program for `X likes tea` is small from the start, and `optimize` did not shrink it. The assertion is gone, and the answers after `optimize` are the test.

### What I learned
- The guide expected 110 rows at the end. It will be 114, because the reader carries out `set_prolog_flag(double_quotes, ...)`, which the prototype's adapter did not.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- The assignment of the failing rows to packages, above all the 14 rows with floats. The roadmap has no package for floats, so they stay.

### What should be done in the future
- C1: `test/reader.test.ts` imports `LIBRARY` from `library.ts`; `todo` goes in `test/prolog.test.ts`; `library` in `Options` gets its default, and `prolog.ts` needs no change for that.
- C3: empty the list "P3" in `test/conform.test.ts`. The message of the failing test names the rows.
- `examples/splits.mjs` still reads its program with the textbook. `prolog.open` can take its place.

### Code review instructions
- `test/conform.test.ts`, then `node --conditions=ctk-source --stack-size=4000 --test apps/prolog/test/conform.test.ts`.

### Technical details
- The table on the interpreter without the optimizer gives the same outcomes for all rows that pass on Wasm, and the group "control" also in machine code.
