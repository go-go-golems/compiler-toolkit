# Brief: CTK-PROLOG-002 (packages P7 and P4)

You own this ticket: its design, its code, its diary and its commits. The coordinator reviews, uploads documents, sends gate requests, and publishes the vault report.

**Where.** Worktree `/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/logic-prolog`, branch `ctk/prolog-002`, which starts from `ctk/logic-002` (phase 1, pull request #141).

**Order.** P7 (garbage collection) is built first and P4 (`catch/3`, arithmetic errors, `findall/3`) second, so that everything in P4 is tested with a collection at every call. The guide covers both, because the collector has to know the cells that P4 keeps outside of the heap.

**Read first**
1. The parent ticket CTK-LOGIC-002: P7 and P4 in `reference/01-work-packages.md`, the rules in `ROADMAP.md`, and §13, §15 and §17 of the guide in `sources/`.
2. The trials: patches 0006, 0007, 0008 and 0010 in the parent's `sources/trials/patches/`, and `collector*.ts`, `control*.ts`, `long-loops.ts`, `memory.ts`, `what-stays.ts` in `…/compiler-toolkit-wt/logic-trials/trials/prolog/` (read and run, do not change). What we reproduced, and the gaps we found, are in `reference/02-experiments.md`.
3. Chapter 10 of `logic/textbook`, and its complete system, which is the reference for errors and `findall/3`.

## Step 1: the design guide, then stop

One guide for both packages in `design-doc/`, for a new intern, in the form and with the standards of your guide for CTK-PROLOG-001: every part of the system that is needed, one small example with real addresses and cells before, during and after a collection, interfaces in full, pseudocode, text diagrams of at most 90 columns, invariants with their reasons, failure behaviour, alternatives, steps, tests, API and file references, risks, open questions. Repeat what the reader needs from the earlier guide, so that this one stands alone. Commit it and report back. Code starts after the review.

Questions the design must answer
- **P7, roots.** Name every place that can hold a cell when a collection runs: arguments behind the seventh in `WORDS.args`, the error term in the first page, words that `$body` never writes, the goal of a starred function, barriers, the query's own variables that the host reads. For each: is it a root, and why is that right?
- **P7, liveness.** Which slots of an environment are live at each continuation, how is this put into a data segment, and what does it add to the size of the seven programs?
- **P7, order.** Why the cells must keep their order, and what that means for the trail, for `HB` and for the tops of the heap that choice points store. In which order are the phases done, and which one would be wrong if two were swapped?
- **P7, limits.** The marking stack was fixed in the trial. What happens with a list of a million elements, and with a term nested a million deep? What does the user see when memory is really full: a Prolog error or the engine's?
- **P7, large requests.** `findall/3` and `$copy` can need more room than one entry test leaves free. The trial does not collect first. Decide how room is asked for.
- **P4, errors.** Which errors become terms, with the exact form that the standard gives them, for arithmetic, unknown procedures, wrong goals and full memory? How is the cold path kept out of the hot code of `is/2` and the comparisons? Measure it.
- **P4, catch.** How does `throw/1` find a catcher that is still running, when the catcher's choice point can outlive it, or be gone before it is left? Show the states.
- **P4, terms.** A term that contains itself must not fill the memory in `$copy`, `throw/1` or `findall/3`.
- **All engines.** The machine code backends and RV32 run the same code. Say what is different for them, if anything.
- **Native `tak`** is 3.6% slower since phase 1 (`sources/prolog-001-speed.md` of CTK-PROLOG-001), and the cause is not known. P7 changes `entry`, so compare the machine code of both versions first and explain the difference, or say what you ruled out.
- The trials' reported results are claims. Say which defects you found in them.

## Step 2: build, after the review

Comparison first, then code, P7 before P4. Done means the "Done when" lists of P7 and P4, the README, the conformance table with its new count, and the test counts in `.gate.d/10-suites-packages.ts` (`npm run plans:update -w tools/gate` if the planner's fixtures change). The marked cells are compared with a simple walk on the host's side. For each kind of root, planting its omission makes a test fail. For each new construct, extend the random generator, and measure with a planted mistake how often it shows (Section 9 of your report).

## Working rules
- Diary: `log/`, in the investigation format of the skill `diary`, written as you go: exact commands, exact errors, no invented output. Scripts go into `scripts/`, numbered. No raw output above 100 KB. Commit the output of every run whose numbers you will cite.
- Commits at each working step, specific paths only (never `git add -A`), message ending with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`. Do not push, open a pull request, merge, or send gate requests.
- Heavy commands go through `batch`, at most three at the same time, started together when they do not depend on each other. A checking or measuring script should finish in about a minute unless the result needs longer. Test narrowly while building; the app's full `npm test` runs when a package is finished.
- Never weaken or skip a test. If a step proves wrong or impossible, write it down and report it.
- Report back briefly: what is done, commits, numbers with the command that made them, what differs from the design, what is open.
