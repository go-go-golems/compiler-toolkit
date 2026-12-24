# Brief: CTK-PROLOG-003, part A (package P5, built-in predicates)

You own this part: its design, its code, its diary and its commits. Part B (P6: `assertz/1`, `retract/1`, `clause/2`) belongs to the agent that built CTK-PROLOG-002, and starts later. The coordinator reviews, uploads documents, and publishes the vault report.

**Where.** Worktree `/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/logic-reader`, branch `ctk/prolog-003-builtins`. It starts from `4609b34` of `ctk/prolog-002`, where the garbage collector, `catch/3`, `findall/3` and arithmetic errors are built. That ticket is still being finished in another worktree, so expect small changes there. Merge `ctk/prolog-002` when it is done.

**Goal.** Ordinary Prolog programs run: they inspect, build, compare and sort terms, take text apart, and write output. About 180 of the 210 rows of `Prolog.TABLE` pass, with a reason for each other row (131 in the prototype of CTK-PROLOG-002).

**The user's rule for testing:** no more than needed. Targeted tests while you build, on one engine. The big testing comes once, at the end of phase 3, and the coordinator does it.

**Read first**
1. `AGENTS.md` of the repository, and `apps/prolog/README.md`.
2. The parent ticket CTK-LOGIC-002 in `ttmp/2026/12/23/`: P5 in `reference/01-work-packages.md`, the rules in `ROADMAP.md`, §13 of the guide in `sources/`. The guide's author did not try this package.
3. The design guides of CTK-PROLOG-001 (`ttmp/2026/12/23/`) and CTK-PROLOG-002 (`ttmp/2026/12/24/`): the machine, chunks and continuations, the library and how names decide what is compiled, the collector's table of live words, the side area, errors. Your code runs under this collector, so the rules for memory matter most.
4. `logic/textbook` §5.8 and §5.9, and the conformance adapter `apps/prolog/test/conform.ts`.

## Step 1: the design guide

One guide in `design-doc/`, for a new intern: what the reader needs of the system, one small example with real values, interfaces in full, pseudocode, text diagrams of at most 90 columns, invariants with their reasons, failure behaviour, alternatives, steps, tests, API and file references. Prose paragraphs, with bullets where they help. No analogies. As long as it has to be and no longer. Commit it, report in one line, and **start building at once**. The coordinator reviews while you build.

What the design must decide
- **What is written in Prolog and what in Mid.** Prefer Prolog. A program must not pay for built-ins that it does not use, in size or in time.
- **Symbols.** `functor/3`, `=../2` and `atom_codes/2` make names and functors that the compiler has not seen. Where does the table live, how does it grow, how do the host's reader and writer see it, and what happens when it is full?
- **Recursion.** `$unify`, `$eval` and `$body` recurse on the host's stack, so a deep term can exhaust it. The review of CTK-PROLOG-002 moved this here. New walks over terms (`compare/3`, `copy_term/2`, output) have the same question. One answer for all of them.
- **Room.** Which built-ins need heap, how do they ask for it before they write, and what happens in the middle of a list that turns out longer than the heap?
- **Order of terms**, and the order of variables, which a sliding collector has to preserve.
- **Output.** `write/1`, `writeq/1`, `write_canonical/1`, `print/1`, `nl/0`: who formats, where the buffer lies, how the host gets it, and what an answer that arrives later means for the order. The host has a writer already (`src/writer.ts`).
- **Arithmetic** that is missing, such as `rem`.
- **What stays out**, with a reason: files and streams, floats (the user decides about them after phase 3), `op/3` while a program runs, others.

## Step 2: build

In the order that unlocks most rows of the conformance table. Every new predicate goes into the random generator where the textbook's machine has it, and into a directed test with a collection at every call. At the end: one `npm test` of `apps/prolog` with checks off and on, one minute of random programs, a handful of planted mistakes where the argument is subtle (room, symbols, order), the README, the test counts in `.gate.d/10-suites-packages.ts`, and one `timing` request on uu for the seven programs, to see that programs without built-ins do not pay.

Then a vault report in the style of the earlier ones (`Projects/2026/12/24` in `/home/manuel/code/wesen/go-go-golems/go-go-parc`, textbook style, no analogies). Do not commit or push it there.

## Working rules
- Diary: `log/`, in the investigation format of the skill `diary`, written as you go: exact commands, exact errors, no invented output. Scripts go into `scripts/`, numbered. No raw output above 100 KB.
- Commits at each working step, specific paths only (never `git add -A`), message ending with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`. Do not push, open a pull request or merge into other branches. No gate requests except the one `timing` request.
- Heavy commands go through `batch`, at most two at the same time: two other agents use this laptop. A checking script should finish in about a minute.
- Temporary copies go into a temporary folder that the script removes also when it is stopped.
- Never weaken or skip a test. A run that ends with `out of bounds` or `unreachable` is a failure, never a reason to skip a program. If a step proves wrong or impossible, write it down and report it.
- Report back briefly: what is done, commits, numbers with the command that made them, what differs from the design, what is open.
