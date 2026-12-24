# Brief: CTK-DATALOG-003 (packages D3 and D4)

You own this ticket: its design, its code, its diary and its commits. The coordinator reviews, uploads documents, sends gate requests, and publishes the vault report.

**Where.** Worktree `/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/logic-datalog`, branch `ctk/datalog-003`, which starts from `ctk/logic-002` (phase 1, pull request #141).

**Read first**
1. The parent ticket CTK-LOGIC-002: D3 and D4 in `reference/01-work-packages.md`, the rules in `ROADMAP.md`, and §7 and §17 of the guide in `sources/`.
2. The trials of D3 and D4: their patches in the parent's `sources/trials/patches/`, their scripts in `…/compiler-toolkit-wt/logic-trials/trials/datalog/` (read and run, do not change), and what we reproduced in `reference/02-experiments.md`.
3. `logic/textbook`, the chapter with `Strata.evaluate`: the reference for negation.

## Step 1: the design guide, then stop

One guide for both packages in `design-doc/`, for a new intern, in the form and with the standards of your guide for CTK-DATALOG-002: every part of the system that is needed, one small example with real values, interfaces in full, pseudocode, text diagrams of at most 90 columns, invariants with their reasons, failure behaviour, alternatives, steps, tests, API and file references, risks, open questions. Refer to the earlier guide for the marks and views, but repeat what the reader needs so that the guide stands alone. Commit it and report back. Code starts after the review.

Questions the design must answer
- **D3, updates.** The package recomputes a group when a relation that it negates changes. In linear memory rows only grow. How does a group start again there, what happens to the marks, to `changes()` and to snapshots that were taken before, and what does it cost? Measure how often this happens in the random programs.
- **D3, questions.** Which relations stay whole with `demand.ts`, and why is that enough?
- **D4, meaning.** Which programs are accepted, exactly, and what does each refusal say? What ends a program with a cycle of negative length?
- **D4, words.** 2n + 1 leaves 31 bits. What happens to integers that do not fit, at compile time, in a batch, and in a sum that the program computes? Constants are handed out by `Constants`; phase 1 promises only that equal values have equal words.
- **D4, dead rows.** They have a row number and stay in the index chains. What do the views, the match counts, `changes()`, snapshots, growth and `restore` do with them? When does an update that improves many rows become slow, and is compaction needed now?
- **Both together.** A negated relation with best values, best values over a negated relation, and both with questions, growth, and removal in the JavaScript database.
- **Identity.** `join` finds a delta's rows by object identity (`execute.ts`, commit e1483fe). A replaced row must not break that.
- **Users of the app.** `apps/sqlite` and `apps/hm` compile through this app. Say what changes for them.
- The trials' reported results are claims. Say which defects you found in them, as you did for D2.

## Step 2: build, after the review

Comparison first, then code. Done means the "Done when" lists of D3 and D4, the README, and the test counts in `.gate.d/10-suites-packages.ts` (`npm run plans:update -w tools/gate` if the planner's fixtures change). Tests count matches as well as rows, and planted mistakes show that the tests notice them.

## Working rules
- Diary: `log/`, in the investigation format of the skill `diary`, written as you go: exact commands, exact errors, no invented output. Scripts go into `scripts/`, numbered. No raw output above 100 KB.
- Commits at each working step, specific paths only (never `git add -A`), message ending with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`. Do not push, open a pull request, merge, or send gate requests.
- Heavy commands go through `batch`, at most three at the same time, started together when they do not depend on each other. A checking or measuring script should finish in about a minute unless the result needs longer. Test narrowly while building; the app's full `npm test` runs when a package is finished.
- Never weaken or skip a test. If a step proves wrong or impossible, write it down and report it.
- Report back briefly: what is done, commits, numbers with the command that made them, what differs from the design, what is open.
