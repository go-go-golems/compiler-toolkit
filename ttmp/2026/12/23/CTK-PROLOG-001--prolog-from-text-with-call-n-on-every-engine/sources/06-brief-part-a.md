# Brief: CTK-PROLOG-001, part A (packages P1 and P2)

You build the RV32 engine, the reader, the writer and the public interface `prolog.open(text).query(goal)`. Another agent builds part B (P3: cuts as
values, goals as terms, errors, linking) at the same time in `…/compiler-toolkit-wt/logic-prolog` on `ctk/prolog-001`. Do not touch that worktree.

**Where.** Worktree `/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/logic-reader`, branch `ctk/prolog-001-reader`. It starts from the commit with the
shared start, so do not apply `sources/03-shared-start.patch` again.

**Read first.** `AGENTS.md`; `packages/toolkit/docs/api-design.md`; the design guide in this ticket's `design-doc/`, all of it, with Sections 4, 5, 12, 15, 17 and 18 as
your specification; `apps/prolog/src` and its tests; `logic/textbook/lib/05.js` with `05.md`.

**Build** steps A1 to A5 of Section 17.2, and only the files listed there. The review of the guide decided: the terminal's and `query`'s early `SourceError` for a goal
such as `p, 1` is right; `prolog.library` lists goals in line as well (that is C2, not yours).
- Comparison first: write the tests against the textbook's reader and writer, see them fail, then port.
- Read `LIBRARY` from `sources/02-prototype.patch` in a reader test from the beginning (Section 20, first risk).
- If you need a change in a file that part B owns, do not make it: write it in your report.

**Working rules**
- Diary: `log/02-diary-reader-and-rv32.md`, in the investigation format of the skill `diary`, written as you go: exact commands, exact errors, no invented output. Scripts go into the ticket's `scripts/`, numbered from 20. No raw output above 100 KB.
- Commits at each step, specific paths only (never `git add -A`), message ending with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`. Do not push, open a pull request, merge, or send gate requests.
- Every heavy command goes through `batch CMD…`. Run independent checks at the same time in one call (at most three) instead of one after the other. A checking or measuring script should finish in about a minute unless the result needs longer. While building, run only the test files you work on. The app's full `npm test` runs once, when part A is finished.
- Keep each new test file short in time (under 20 seconds on a quiet machine): node runs test files in parallel, so several small files beat one long one.
- The RV32 emulator may run for this ticket's own checks (`npm run rv32`), never in `npm test`.
- Never weaken or skip a test. If a step proves wrong or impossible, write that down and report it. If the build shows the guide to be wrong, correct the guide's text with an "As built" note.
- Follow the style of the code around you: compact, no new dependencies, comments only where the code cannot say it.
- Report back briefly: what is done, commits, test counts, the conformance rows by group, the cycle table, what differs from the guide, what is open.
