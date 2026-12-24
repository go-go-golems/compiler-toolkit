---
Title: Diary of part A
Ticket: CTK-PROLOG-003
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
Summary: "The built-in predicates of apps/prolog: design, building, failures and measurements."
LastUpdated: 2026-12-24T09:30:00-05:00
WhatFor: Evidence for the design guide and the report.
WhenToUse: To see how a decision was reached, or to repeat a measurement.
---

# Diary of part A

Commands in this diary run in the worktree `logic-reader`.

## Step 1: The design

I read what the brief names and wrote the design guide. No code has changed. The questions of the brief have answers in the guide: what is a clause and what a function (Section 3), names (4), recursion (5), room (6), order (7), output (8), arithmetic (9), and what stays out (11).

### Prompt Context
**User prompt (summary, from the coordinator's brief; the brief is `sources/01-brief-builtins.md`):** build package P5, the built-in predicates, on the branch `ctk/prolog-003-builtins`. First a design guide for a new intern, then the building, without waiting for a review. The user's rule: "please make sure we don't tst any more than needed, and instead plow ahead, we can do big testing at the end."

**Assistant interpretation:** One guide, then small commits in the order that makes most rows of the conformance table right. One round of tests at the end.

**Inferred user intent:** Ordinary Prolog programs run on the compiler.

**Commit (code):** none

### What I did
- Printed the 210 rows of `Prolog.TABLE` with their groups, and compared them with the list `LATER` in `test/conform.test.ts`: 132 are right, 55 belong to P5, 14 need floats, 9 need modules.
- Read `apps/prolog/src`, its tests, and the guides of CTK-PROLOG-001 and 002.

### What was tricky to build
- **Output.** An import would be the usual way, but the native engine is another process that answers one command at a time, and the emulator has no imports here. Every call is already a transfer with the whole state in memory, so a goal can end the run with a new result and be entered again. That needs one more export and nothing in the engines.
- **Names at run time break an argument of CTK-PROLOG-001.** Which predicates are compiled follows from the names in the program, "because nothing makes a new name". `atom_codes/2` does. The guide compiles everything for programs that both make names and call terms. The cost has to be measured.

### What warrants a second pair of eyes
- Section 5.2: the work stack shares the area of the trail. The test in front of each push is what keeps them apart.

### Code review instructions
- Start with Sections 3, 5 and 8 of the guide.

## Step 2: The reader dropped a character from quoted names

The coordinator passed on a finding of the automatic review of pull request 141: `'a""b'` was read as the name `a"b`, and two single quotes inside double quotes lost one. The cause was `unquote` in `apps/prolog/src/reader.ts`. It made one character of `''` and of `""` whatever the delimiter was, but only the delimiter stands for one character if it is doubled.

### Prompt Context
**User prompt (summary, from the coordinator):** fix our reader, correct the textbook's reader as well if its text and tests allow it without a rewrite, and test that names and texts of all combinations of up to four characters from `'`, `"`, `\` and `a` stay the same through the writer and the reader.

**Commit (code):** 6827a5d — "prolog, logic: only the quotation mark around a text stands twice in it"

### What I did
- `unquote(s, mark, fail)` gets the delimiter. For `0'''` it is the single quote.
- The textbook's `unquote` in `logic/textbook/lib/05.js` had the same mistake; ours was a port of it. One condition corrects it. The text of the chapter does not show the function, so nothing else changes. `checks/05.js` has new assertions.
- `test/writer.test.ts`: the 341 texts, each as a name, as a text in double quotes, and quoted by hand.

### What worked
- `node --test checks/05.js` in `logic/textbook`, and `test/writer.test.ts`, `test/reader.test.ts` in `apps/prolog`.

### What I learned
- The comparison of our reader with the textbook's could not find this, because both had the mistake. A port needs a test that does not come from the original.

## Step 3: Terms, order, names, arithmetic

Steps 1, 2, 3 and the arithmetic of step 5 of the guide are built. The conformance table has 182 right rows on Wasm; 132 before. The parts depend on each other more than the guide's order says: `$compare` needs the texts of atoms, `functor/3` needs rows that grow, and both are in the first library clauses worth testing. So they were built together.

### Prompt Context
**User prompt (summary):** the brief, "Build in the order that unlocks most rows of the conformance table".

### What I did
- `src/walk.ts`: the work stack in the free end of the trail's area, and every function that walks through terms: `$unify`, `$same`, `$compare`, `$ground`, `$occurs`, `$unify_checked`, `$free`, `$variables`. None of them calls itself.
- `src/names.ts`: rows and texts that grow, `$atom` with buckets, and the initial data. `src/terms.ts`: `$functor`, `$arg`, `$name`, `$arity`, `$count`. `src/direct.ts`: the table of goals that are a call of one function. `src/arithmetic.ts`: one table for compiled arithmetic and for `$eval`.
- `src/library.ts`: 35 predicates more.
- `src/link.ts`: a program that makes names and calls terms can reach every predicate.
- `test/conform.test.ts`: the rows that are right have left `LATER`. `syntax_error(illegal_number)` and `syntax_error(...)` of the textbook are the same outcome, since the standard leaves the argument to the system.
- `scripts/01-rows.mjs` counts the right rows; `scripts/02-beside-the-textbook.mjs` runs the goals of `02-goals.txt` here and on the textbook's machine.

### Why
- The guide has the reasons. Where the code differs, see below.

### What worked
- `01-rows.mjs wasm`: 182 of 210. The other 28: 14 have floats, 9 modules, 5 need output or flags.
- `02-beside-the-textbook.mjs`: the outcomes with a collection at every call are the same as without. Where the textbook's machine has the predicate, five goals of 121 differ, each for a known reason: our integers have 28 bits (three goals), `2 ^ (-1)` is a `type_error(float, 2)` in the standard, and `number_chars(X, ['1', ' '])` is a syntax error in the standard.

### What didn't work
- `X is -100 >> 3` was refused:

```text
verify-ssa: $query/1: 1 problem
  jump (jump) in ok16 uses %43, which does not dominate it
```

  The table said that a shift can always go wrong, so the code generator evaluated it on the path that has labels for errors. With a literal amount of 0 to 30 a shift to the right cannot fail and has no such labels. `partial` is a function of the amount now.
- The first version of `$eval` was refused with `has no terminator`, for labels such as `fraction` that no function of the program used. A label that is made has to be bound. They are made when the first goal needs them.

### What was tricky to build
- `$unify` was recursive on the first argument and looped on the last. As a loop it needs a place for the pairs that wait. That is the work stack, and its test in front of a push is also what the trail relies on: a binding inside of `$unify` can push onto the trail while pairs wait.

### What warrants a second pair of eyes
- `walk.ts`, `apart`: the distance that is kept between trail and work stack.
- `names.ts`: the free text has no owner. Any function that adds characters must begin with `$begin`, and no goal in between may make a name.

### Code review instructions
- `walk.ts` first, then `names.ts`, then the clauses in `library.ts`.
- From `apps/prolog`: `node --conditions=ctk-source --stack-size=4000 ../../ttmp/2026/12/24/CTK-PROLOG-003*/scripts/01-rows.mjs wasm`.

### Technical details
- Argument orders that differ from the guide: `'$char'(C, A, I)`, `'$code'(N, A, I)`. The function that finds or makes an atom is `$atom`.
