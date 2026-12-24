---
Title: Diary
Ticket: CTK-LOGIC-001
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/prolog/test/random.ts
      Note: Random programs in layers, and the comparison with the textbook's machine
    - Path: repo://logic/textbook/harness/oracle/README.md
      Note: The textbook beside SWI-Prolog and Trealla
ExternalSources: []
Summary: From a finished book to three commits - the book as a workspace, two stages for Datalog and a Prolog experiment - with what failed on the way.
LastUpdated: 2026-12-23T19:45:00-05:00
WhatFor: Reviewing the change and resuming the work
WhenToUse: Before continuing CTK-LOGIC-001
---

# Diary

The book was written before this ticket, outside the repository. Steps 1 to 5 were written down after the work, from notes. Where a failure is described without its output, the output was not kept.

## Step 1: Read the repository and find out what could go wrong

The question was asked with the finished book open. An answer from reading alone would have been a guess in two places: whether Mid can carry Prolog's control, and whether a compiled Datalog is faster for the reason that everybody gives. So both were tried first.

### Prompt Context

**User prompt (verbatim)**

> Ok, how would you implement this / extend github.com/go-go-golems/compiler-toolkit with all the work you did here?

**Assistant interpretation:** Say what goes where, in which order, and which parts are proven. Try the risky parts on a local branch.

**Inferred user intent:** Have the book and its engines continue as real compilers in this repository.

### What I learned

- `apps/datalog` has the plans that a compiler needs, and its design names negation, aggregates and removal as "Later". Nothing here has Prolog, tables of answers or constraints.
- Mid has `tail.call_indirect` on x86-64, AArch64 and Wasm. That is all the control that Prolog needs.

## Step 2: The book as a workspace

The sources of the book (text, engines, figures, interactives, checks, build) went to `logic/textbook`, after the pattern of `os/textbook`.

### Prompt Context

**User prompt (verbatim):** see Step 1.

**Commit (code):** "logic/textbook: Building Logic Engines as a workspace"

### What I did

- Took the paths of the machine on which it was written out of the harness, and wrote a guide.
- `.gate.d/46-logic.ts` builds the page and runs the checks of all chapters. `logic/*` is a workspace folder like `os/*`, and the gate's events take both by the same rules.

### What didn't work

- The npm here is older than the one that wrote `package-lock.json` and dropped the `libc` fields of other packages. The new entries were kept, and every other entry was put back.

### What warrants a second pair of eyes

- `.gate.d/lib.ts` and `.gate.d/90-events.ts` changed by one entry each. The planner therefore reaches every type check, and suites that have nothing to do with this change.

## Step 3: Clauses to Mid

`apps/prolog` compiles the clauses that the book's reader has read. The first version was tried on `append` and naive reverse. Seven classic programs and random ones followed.

### Prompt Context

**User prompt (verbatim):** see Step 1.

**Commit (code):** "prolog: clauses to Mid, compared with the textbook's machine (an experiment)"

### What worked

- Predicates as functions with the heap's top and the arguments as parameters. The [design](../design-doc/01-compiled-logic-engines-on-mid.md) explains the scheme.
- Random programs in layers, in which a predicate calls only those below it. Every run ends, so all answers can be compared.

### What didn't work

Random programs found all of these:

- Labels that were made and never bound, and code behind a `fail` that nothing reaches.
- A clause that begins with a cut and has no test in front of it.
- An if-then-else inside the left branch of `;` was flattened into the outer one, and its cut then removed the wrong alternatives.
- When the switch had found a constant in A1, `match` returned early even for a clause that has a variable there. That variable then had no value.

Going through the code once more before the pull request found these, which the random programs cannot make:

- `X is foo + 1` gave 1. An atom in an expression was used as the number 0. It is refused now.
- `X is 134217727*16 + 134217727*16 + 37` gave 5, because the sum went around 32 bits. Every step is tested for overflow now, and Mid's range analysis removes most of these tests again.
- A fact with a list of 5,000 items used up the machine's memory during compilation. Write mode builds all of a term that read mode takes apart level by level, so the code grew with the square of the length. Terms of more than 32 cells are built first now, and `$unify` compares them.
- Several large terms in one clause could together write past the space that the heap test keeps free. The bound is now on the clause.

The comparison itself had two mistakes:

- `values.some(L.hasCycle)` passes the position as a second argument, and `hasCycle` has one. About a quarter of the programs were skipped as cyclic. The test that at least 90 percent are compared noticed it.
- The random numbers came from `seed = (seed * 1103515245 + 12345) & 0x7fffffff`. The product does not fit in a double, so its low bits are lost, and the sequence soon repeats the same 10,466 numbers. Three different seeds each compared 983 of 1,000 programs, which looked wrong and was. The generator is mulberry32 now, everything random was run again, and the numbers in this ticket are from those runs. `packages/workbench/test/diff.test.ts` uses the same formula.

### What was tricky to build

- `;`, `->` and `\+` become predicates of their own. The cut that ends a condition is then the ordinary cut of such a clause.
- A clause whose head binds nothing and which has only tests in front of its cut needs no choice point. Whether the head binds something depends on what the switch on A1 has found out.

### What warrants a second pair of eyes

- `guards` and `choose` in `compile.ts`. If `guards` says yes too often, a binding survives a failure.
- `room` in `compile.ts`. It decides where a new environment may begin, above everything that the newest choice point still needs.

### Technical details

- The RV32 backend stops with `rv32-i64: app/3: tail.call_indirect (tail.call_indirect): the legalized IR has no builder method for it`. Pull request 133 adds what is missing. [01-rv32-emulator.ts](../scripts/01-rv32-emulator.ts) ran on a scratch merge of both branches: the same answers for the 7 programs and 199 random ones ([04-rv32-emulator.txt](../sources/04-rv32-emulator.txt)). That merge had no conflict.
- Times and sizes: [01-speed-prolog.txt](../sources/01-speed-prolog.txt), [03-targets.txt](../sources/03-targets.txt). Random programs with the final code: [06-random-programs.txt](../sources/06-random-programs.txt).

## Step 4: Datalog plans to Mid, and a question as a stage

### Prompt Context

**User prompt (verbatim):** see Step 1.

**Commit (code):** "datalog: a question and Mid as two more stages (experiments)"

### What worked

- Both fit into the graph with `node`, and nothing in `src/` had to change for them. A new question runs only `asked` and what comes behind it again.
- The plans of `plan.ts` were enough to generate the loops.
- 2,000 random programs, each with a random question: no difference to the database ([03-random-datalog.ts](../scripts/03-random-datalog.ts), [10-random-datalog.txt](../sources/10-random-datalog.txt)).

### What I learned

- Generated code is not what makes it fast. The book's generated JavaScript, with rows as arrays, takes 59 and 95 percent of the database's time on two workloads. With numbers in linear memory it is 3 percent ([02-generated-javascript.mjs](../scripts/02-generated-javascript.mjs), [05-generated-javascript.txt](../sources/05-generated-javascript.txt)).
- The first comparison was too kind to Wasm. It left out building the module and reading the rows back. `npm run -s speed -w apps/datalog` prints both numbers now ([02-speed-datalog.txt](../sources/02-speed-datalog.txt)).

### What didn't work

- A question about an input relation returned the program unchanged, and the relation with the answers did not exist. A program with a relation of its own named `question` was mixed up with the stage's. Both were found by reading, and both have a test now.

## Step 5: The book beside SWI-Prolog and Trealla

A reference has to be right itself. SWI-Prolog and Trealla exist as Wasm packages, so they can answer the same goals in the same Node.

### Prompt Context

**User prompt (verbatim):** see Step 1.

### What I did

- [harness/oracle](../../../../../../logic/textbook/harness/oracle/README.md) asks both the 210 goals of Chapter 5's table, and gives SWI-Prolog the random programs of the checks of Chapters 8 and 9.

### What I learned

- Three mistakes in the book: the error of `op/3` for a third argument that is neither a name nor a list, one row of the table, and `retract/1` for a clause that another goal has just removed. All three are corrected.
- SWI-Prolog 10.1.21 has a mistake too. With `k(4, 5).` and `t(X) :- ( X = 2, Z = 3 -> true ; true ), k(Z, Z).` the goal `t(1)` succeeds.
- 28,889 random programs of two seeds: 3 differences. One is that mistake, one is `catch/3` in SWI-Prolog, and one builds a term that contains itself ([09-programs-swi-prolog.txt](../sources/09-programs-swi-prolog.txt)).

### What didn't work

- SWI-Prolog hangs on some endless programs. It prints `ERROR: Out of global-stack.` and `ERROR: No room for exception term.  Aborting.` again and again. The script leaves out every program on which the book's machine runs out of steps or space.

## Step 6: From a spike to a pull request

### Prompt Context

**User prompt (verbatim)**

> open a PR once you're done

**Assistant interpretation:** Bring the branch to the rules of this repository, push it as `ctk/logic-001` and open the pull request against `main`.

**Inferred user intent:** Review it on GitHub.

### What I did

- Rebased the three commits onto `main` with #129 and #130. The one conflict was in `package-lock.json`. The planner's fixtures were made again for each commit.
- Wrote this ticket with docmgr, and the [design](../design-doc/01-compiled-logic-engines-on-mid.md) with what was tried and what comes next.
- Repeated the measurements on the rebased code.
- Read the code of both experiments once more as a reviewer would. That found the last mistakes that Steps 3 and 4 list.

### What worked

- The checkpoint with `--here` and enforced file access, narrowed to the workspaces that this change reaches through code and to every type check: 92 items passed in 6:22 ([11-gate.txt](../sources/11-gate.txt)).
- The branches of pull requests 131 to 135 each merge into this one without a conflict. With 132 and with 133, `npm run plans:update -w tools/gate` changes nothing in the merged fixtures.

### What didn't work

The branch became pull request 137. Its automatic review found two mistakes. Both have a test now that fails without the correction:

- `answers(c, e, 1)` asked for a second answer before it looked at the limit. With `p. p :- loop. loop :- loop.` it never returned the first one.
- A relation named `memory` or `evaluate` collided with an export of the generated module: `TypeError: module already has a function 'evaluate'`. The functions of a relation have a space in their names now.

Looking for more of the same kind found that `lower` took a number of rows that is no power of two, which its hash tables cannot work with, that a question took a JavaScript number, and that a program could define `'$query'`. All three are refused now.

### What warrants a second pair of eyes

- The order of the steps in the design. Datalog first is a proposal.

### What should be done in the future

- The narrowed checkpoint on uu and bling. Nothing here has run on AArch64.
- Once pull request 133 is merged: an `rv32` engine in `apps/prolog`, after [01-rv32-emulator.ts](../scripts/01-rv32-emulator.ts).
