# Brief: CTK-PROLOG-005 (package P8, goals that wait for a value)

You own this ticket: its design, its code, its diary and its commits. The coordinator reviews, uploads documents, and publishes the vault report.

**Where.** Branch `ctk/prolog-005`, from `ctk/logic-phase-2`, which has the collector, errors and built-in predicates. Clauses that change (P6) are in the last merge on `ctk/prolog-003-clauses`, in the worktree `../logic-prolog`: read them there (`git show ctk/prolog-003-clauses:apps/prolog/src/store.ts`), and merge `ctk/logic-phase-2` when the coordinator announces them. Tables of answers (P9, CTK-PROLOG-004) are built at the same time on `ctk/prolog-004`, in another worktree. This ticket belongs to phase 4 and goes on top of the pull request for phases 2 and 3.

**Goal.** `freeze/2`, `dif/2`, `when/2` and `frozen/2`. A goal waits until its variable has a value, and runs before the next cut. A program that names none of them is compiled without any test for them, and is as fast as before.

**The user's rule for testing:** no more than needed. Targeted tests while you build, on one engine. The big testing comes at the end of the phase, and the coordinator does it.

**Read first**
1. `AGENTS.md` of the repository, and `apps/prolog/README.md`.
2. The parent ticket CTK-LOGIC-002 in `ttmp/2026/12/23/`: P8 in `reference/01-work-packages.md`, the rules in `ROADMAP.md`, the first half of §16 of the guide in `sources/`. The guide's author did not try this package.
3. The design guides of CTK-PROLOG-001 (goals that are terms, `$goal`), 002 (the collector, the trail, the side area, errors) and 003, both parts (walks over terms, the store).
4. `logic/textbook`, chapter 11 and `lib/11.js` with `lib/11.md`: the reference for behaviour. Its machine interprets instructions and can stop between any two. Compiled code cannot, and that is the main difference.
5. The design guide of CTK-PROLOG-004 (`git show ctk/prolog-004:ttmp/2026/12/24/CTK-PROLOG-004--prolog-tables-of-answers/design-doc/…`), Section 4.3 and 6.1: tables use the same free kind of cell, `1111`, for other things.

## Step 1: the design guide

One guide in `design-doc/`, for a new intern: what the reader needs of the system, one small example with real values (`step(4, X)` of the guide's §16, from the `freeze/2` to the second clause), interfaces in full, pseudocode, text diagrams of at most 90 columns, invariants with their reasons, failure behaviour, alternatives, steps, tests, API and file references. Prose paragraphs, with bullets where they help. No analogies. As long as it has to be and no longer. Commit it, report in one line, and **start building at once**. The coordinator reviews while you build.

For each word that you keep in memory, say what it states, when that becomes false, and who reads it. In the last phases, the mistakes that the tests did not see were nearly all of this kind.

What the design must decide
- **The cell.** The guide proposes `p << 2 | 15` for a variable at p with goals, the goals in the cell behind it. Go through every place that asks for a variable or takes one apart, and list them: `deref`, `match`, `$unify`, `is` and comparisons, type tests, the switch on A1, `==/2` and the order of terms, `$copy` and copies in the store, `term_variables/2`, `copy_term/2`, writing, reading back in the host, the collector. Compare it with the textbook's way (a plain reference to a pair of cells that is marked otherwise). Tables use `1111` with contents below the heap: one function has to say what such a word is.
- **The trail.** Two new kinds of entries: a variable with goals got a value, and a goal was added to a variable, which needs the old content. An old content is a root for the collector, and the collector drops and corrects entries. Which entry does it drop when, and which old contents does it reset early?
- **Two variables with goals become equal.** Which one is bound, whose goals run, and what happens to the goals of both?
- **The moment.** Goals run behind a head and behind a goal in line that gives a value, before the next cut. List the places in the compiled code where a variable can get a value: heads, `=/2`, `is/2`, each inline goal that calls `match`, the results of leaves (`$answers`, `$ball`, `retract/1`, …). What about a goal in the condition of `->` and inside of `\+`? In which order do several woken goals run?
- **The detour.** The rest of the body as a term, run by `$goal` with the barrier of the clause. How does it find room in the heap, and what does the collector see at this moment? The rest can contain library goals beginning with `$`, and raw words (a barrier, a reader, a choice point): can it always be written as a term? If not, say what else you do.
- **An error or a failure in a woken goal**, and a woken goal that leaves choices.
- **`findall/3`, `copy_term/2`, `assertz/1`, tables**: copies hold a plain variable, as in the textbook. Say so in the README.
- **`dif/2`**: which variables carry it, when it is done, and how it goes away when the terms are already different. `when/2`: `nonvar`, `ground`, `?=`, `,` and `;`.
- **What the user sees**: goals that are left over at the end belong to the answer. The textbook shows them.
- **What programs without these names pay**: nothing in the code. What do programs with them pay in clauses that never wake a goal? Count instructions.
- **What stays out**, with a reason: attributed variables for programs (`put_attr/3`), finite domains. Say whether the design leaves room for them.

## Step 2: build

In the order of the work package, `step/2` first. The tests that count:
- Random programs with `freeze/2` and `dif/2` in front of unifications and cuts, beside the textbook's machine of chapter 11: the same answers in the same order.
- `dif/2` beside a test at the end of the program: the same set of answers.
- Everything with a collection at every call, and with small areas.

At the end: one `npm test` of `apps/prolog` with checks off and on, one minute of random programs, a handful of planted mistakes where the argument is subtle, the README, the test counts in `.gate.d/10-suites-packages.ts`, and one `timing` request on uu: the seven programs, to see that they do not pay, and one program with `freeze/2` (queens with tests that wait) beside the same program without it.

Then a vault report in the style of the earlier ones (`Projects/2026/12/24` in `/home/manuel/code/wesen/go-go-golems/go-go-parc`, textbook style, no analogies). Do not commit or push it there.

## Working rules
- Diary: `log/`, in the investigation format of the skill `diary`, written as you go: exact commands, exact errors, no invented output. Scripts go into `scripts/`, numbered. No raw output above 100 KB.
- Commits at each working step, specific paths only (never `git add -A`), message ending with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`. Do not push, open a pull request or merge into other branches. No gate requests except the one `timing` request.
- Heavy commands go through `batch`, at most two at the same time: other agents use this laptop. A checking script should finish in about a minute.
- A script that plants mistakes takes the app from a commit, once, and runs it without a mistake first. A mistake counts as noticed by a time limit only if the same run without it stays far below the limit. A planted mistake that does not compile or does not pass the verifier proves nothing.
- One compiled program answers many questions (`test/together.ts`). A test that compiles a program with the whole library for each question is too expensive.
- This repository never requires identical output: no test compares generated code byte by byte.
- Never weaken or skip a test. A run that ends with `out of bounds` or `unreachable` is a failure, never a reason to skip a program. If a step proves wrong or impossible, write it down and report it.
- Report back briefly: what is done, commits, numbers with the command that made them, what differs from the design, what is open.
