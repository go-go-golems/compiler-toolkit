# Brief: CTK-DATALOG-004 (package D5)

You own this ticket: its design, its code, its diary and its commits. The coordinator reviews, uploads documents, and publishes the vault report.

**Where.** Worktree `/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/logic-datalog`, branch `ctk/datalog-004`, which starts from `ctk/logic-phase-2` (phase 2 with CTK-DATALOG-003 merged). It goes into the pull request of phase 3, not of phase 2.

**Goal.** Removing a fact from the JavaScript database costs about what the removal changes. Today every group that reads a lost row is computed again.

**Read first**
1. The parent ticket CTK-LOGIC-002: D5 in `reference/01-work-packages.md`, the rules in `ROADMAP.md`, §8 and §17 of the guide in `sources/`. Section 8 has the idea: each derived row gets a height, and a row may stay if a match with lower rows gives it.
2. The trial: patch `0003` in the parent's `sources/trials/patches/`, `removal.ts` in `…/compiler-toolkit-wt/logic-trials/trials/datalog/` (read and run, do not change), and what we reproduced in `reference/02-experiments.md`.
3. `deleteByHeight` in `logic/textbook/lib/19.js`.

## Step 1: the design guide, then stop

A guide in `design-doc/` for a new intern, in the form and with the standards of your two earlier ones. Commit it and report back. Code starts after the review.

Questions the design must answer
- **Insertions must not pay.** The trial keeps a height for each derived row, also in a program that never removes anything. Rows are stored in the order in which they were found. Can the heights come from that order, or be made when the first removal arrives? Measure what each way costs in time and memory. After your work on the text keys, programs without removals may not get measurably slower.
- **What D3 and D4 changed.** The trial is older than both. Rows are now lost in three ways: a fact is removed, a better value replaces a row, and a negated relation gains a row. Which of them can use the repair, and which still start the group again? What does a removal do in a recursive group with best values, where the next best value has to be found? If a kind of group stays with the restart, say why and what it costs.
- **Correctness.** State what must be true of the heights before, during and after a repair, and prove from it that a row stays only if it has a reason. Then say what a test has to look at to notice a wrong height, even when the rows are right.
- **The fallback.** When does a repair give up, and what does it cost until then? What does the database look like at that moment, and how does it come back to a state from which the group can start again? Which counter decides, and can it be wrong for a group whose size has changed much since its last full computation?
- **Failure.** A batch can fail in the middle now, and the undo list must bring everything back, the heights included.
- **Order of goals.** The check for one row knows the variables of the head. How does `strategies.delta` order it, and what do user strategies see?
- **Reports.** What do `report.components[].mode`, `matches` and `changes()` say about a repair? Two existing tests expect `rebuild`.
- **Identity.** A row that goes out and comes back: is it the same object, and does anything depend on it?
- **D6.** The same in linear memory is the next package. Which parts of this design carry over to rows that never move, and is anything here in its way? A paragraph is enough.
- **The trial's results are claims.** Say which defects you found.

## Step 2: build, after the review

Comparison first, then code. Done means the "Done when" list of D5, the README, and the test counts in `.gate.d/10-suites-packages.ts`.

**What the last ticket taught us**
- For each limit in the code, such as the fallback, one generator has to go past it, on both sides.
- A planted mistake that nobody notices means that a test is missing until the opposite is proved.
- A count of matches does not see the cost of a match. Measure instructions on the laptop for programs that do not use the feature, and time them on uu before you report.

## Working rules
- Diary: `log/`, in the investigation format of the skill `diary`, written as you go: exact commands, exact errors, no invented output. Scripts go into `scripts/`, numbered. No raw output above 100 KB.
- Commits at each working step, specific paths only (never `git add -A`), message ending with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`. Do not push, open a pull request or merge. `timing` requests to uu are allowed, other gate requests are not.
- Heavy commands go through `batch`, at most three at the same time, started together when they do not depend on each other. A checking or measuring script should finish in about a minute unless the result needs longer. Test narrowly while building; the app's full `npm test` runs when a package is finished.
- Temporary copies of the app go into a temporary folder that the script removes also when it is stopped.
- Never weaken or skip a test. If a step proves wrong or impossible, write it down and report it.
- Report back briefly: what is done, commits, numbers with the command that made them, what differs from the design, what is open.
