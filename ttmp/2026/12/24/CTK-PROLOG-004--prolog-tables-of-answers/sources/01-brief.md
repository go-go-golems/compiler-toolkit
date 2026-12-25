# Brief: CTK-PROLOG-004 (package P9, tables of answers)

You own this ticket: its design, its code, its diary and its commits. The coordinator reviews, uploads documents, and publishes the vault report.

**Where.** Branch `ctk/prolog-004`, from `ctk/logic-phase-2`. That has the collector, errors, `findall/3` and the built-in predicates. Clauses that change (P6) come from `ctk/prolog-003-clauses`: read them there until the coordinator has merged them, and merge `ctk/logic-phase-2` when that is announced. This ticket belongs to phase 4 and goes on top of the pull request for phases 2 and 3. Do not merge it there.

**Goal.** `:- table path/2.` makes `path` end, in every order of its goals, on every graph, with each answer once. Two predicates with tables that call each other work. A program without the directive is compiled to the same code as today.

**The user's rule for testing:** no more than needed. Targeted tests while you build, on one engine. The big testing comes at the end of the phase, and the coordinator does it.

**Read first**
1. `AGENTS.md` of the repository, and `apps/prolog/README.md`.
2. The parent ticket CTK-LOGIC-002 in `ttmp/2026/12/23/`: P9 in `reference/01-work-packages.md`, the rules in `ROADMAP.md`, the second half of §16 of the guide in `sources/`. The guide's author did not try this package.
3. The design guides of CTK-PROLOG-002 (environments, the table of live words, the side area, errors) and CTK-PROLOG-003, both parts (symbols, walks without recursion, the store).
4. `logic/textbook`, chapter 16 and `lib/16.js` with `lib/16.md`: `reset/3` and `shift/1` on a compiled machine, the library, and groups of tables that end together. This is the reference for behaviour. §16.7 (best answers), §16.8 (negation) and §16.9 matter for the limits.

## Step 1: the design guide

One guide in `design-doc/`, for a new intern: what the reader needs of the system, one small example with real values (`path(a, X)` on a graph with a circle, from the first call to the last answer), interfaces in full, pseudocode, text diagrams of at most 90 columns, invariants with their reasons, failure behaviour, alternatives, steps, tests, API and file references. Prose paragraphs, with bullets where they help. No analogies. As long as it has to be and no longer. Commit it, report in one line, and **start building at once**. The coordinator reviews while you build.

For each word that you keep in memory, say what it states, when that becomes false, and who reads it. In the last two phases, the mistakes that the tests did not see were all of this kind.

What the design must decide
- **Where tables live.** They outlive backtracking and die with the run. Candidates: records in the store of P6, an area of their own, or the relations of `apps/datalog`. Compare them honestly: rows here can hold any term, with variables. Sharing with Datalog would move code into `packages/`.
- **How a table is found**, by its goal up to the names of variables, and how a second equal row is noticed. Both need a hash over terms. The same function should later find a stored clause by a known first argument, which is a scan today. Build only the function here, not that index.
- **`reset/3` and `shift/1`.** An environment holds values that count for its slot, and raw words that are no terms: the cut barrier, and in `$catch/4` the address of a choice point. What does each of them mean in a copy that is run later, and more than once? Say what happens with a cut, with `catch/3` and with `findall/3` between the `reset` and the `shift`, and test each.
- **What a waiting goal costs.** A copy of its environments for each consumer, and work for each answer that it takes. How much is copied again and again, for a chain of 1,000 nodes?
- **When a table is complete**, for tables that ask each other. Answers leave a table only when it is complete, so a cut behind it cannot leave a table half done. What does an error do to tables that are open?
- **Negation**, `\+ path(X, Y)`: right if the table is complete. If it belongs to the same group, there is no right answer: refuse with an error that names both predicates, or say why not.
- **Memory.** Who gives back waiting goals when a group is complete, and what does the collector have to know? The store has no roots into the heap. Keep it so.
- **What stays out**, with a reason: best answers (`path(_, _, min)`), tables that follow changes of clauses, others. `abolish_all_tables/0` is small and useful.

## Step 2: build

In the order of the work package: `reset/3` and `shift/1` first, with the six programs of Interactive 16.3, then one table at a time, then groups. The tests that count:
- `path` in four forms (left, right, double recursion, two predicates that call each other) beside `apps/datalog` on random graphs. Compare sets of rows, and that no row comes twice.
- Random programs beside the textbook's machine of chapter 16, where it has the feature.
- Everything with a collection at every call.

At the end: one `npm test` of `apps/prolog` with checks off and on, one minute of random programs, a handful of planted mistakes where the argument is subtle, the README, the test counts in `.gate.d/10-suites-packages.ts`, and one `timing` request on uu: the seven programs, to see that they do not pay, and `path` on the graphs that `apps/datalog` is timed with, so that both engines stand side by side.

Then a vault report in the style of the earlier ones (`Projects/2026/12/24` in `/home/manuel/code/wesen/go-go-golems/go-go-parc`, textbook style, no analogies). Do not commit or push it there.

## Working rules
- Diary: `log/`, in the investigation format of the skill `diary`, written as you go: exact commands, exact errors, no invented output. Scripts go into `scripts/`, numbered. No raw output above 100 KB.
- Commits at each working step, specific paths only (never `git add -A`), message ending with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`. Do not push, open a pull request or merge into other branches. No gate requests except the one `timing` request.
- Heavy commands go through `batch`, at most two at the same time: two other agents use this laptop. A checking script should finish in about a minute.
- A script that plants mistakes takes the app from a commit, once, and runs it without a mistake first. A mistake counts as noticed by a time limit only if the same run without it stays far below the limit.
- One compiled program answers many questions (`test/together.ts`). A test that compiles a program with the whole library for each question is too expensive.
- Never weaken or skip a test. A run that ends with `out of bounds` or `unreachable` is a failure, never a reason to skip a program. If a step proves wrong or impossible, write it down and report it.
- Report back briefly: what is done, commits, numbers with the command that made them, what differs from the design, what is open.
