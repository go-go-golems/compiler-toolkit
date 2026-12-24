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
RelatedFiles: []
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

**Commit (code):** see the changelog of the ticket, "A1".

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
- The cycles are the guide's: nrev 31,860, deriv 17,681, qsort 66,032, primes 115,810 with `heapTop: 'argument'`. The code is 12 to 36 bytes smaller than in the guide's table, because this branch has not got the prototype's seventh global.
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
**Commit (code):** "prolog: a reader for programs and goals, with a place for every clause and every mistake"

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
**Commit (code):** "prolog: a writer whose text reads as the same term"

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
