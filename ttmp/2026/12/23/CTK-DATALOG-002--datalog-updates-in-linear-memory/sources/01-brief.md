# Brief: CTK-DATALOG-002 (packages D1 and D2)

You own this ticket: its design, its code, its diary and its commits. The coordinator reviews, uploads documents,
sends the gate request and writes the vault report.

**Where.** Worktree `/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/logic-datalog`, branch `ctk/datalog-002`. Work only there.
The trials, applied to a checkout you may read and run but not change: `/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/logic-trials` (scripts in `trials/`).

**Read first**
1. `AGENTS.md`, and `packages/toolkit/docs/api-design.md` (you add a public interface).
2. The parent ticket `ttmp/2026/12/23/CTK-LOGIC-002--…`: `ROADMAP.md`, `reference/01-work-packages.md` (D1, D2), and in the guide
   `sources/01-logic-engines-on-mid-implementation-guide.md` §1 to §6 and §17.
3. All of `apps/datalog/src`, its tests, `packages/mid/README.md`, `packages/mid/src/control.ts`.
4. The trial: `sources/trials/patches/0001-*.patch`, and `trials/datalog/{delta-first,updates,update-example}.ts`. It is a source to
   learn from. Its known gaps are yours to close.

## Step 1: the design guide, then stop

Write `design-doc/01-…` with docmgr: an analysis, design and implementation guide for a new intern. Then commit and report back; code starts
after the review.

- The reader knows TypeScript and has never seen Datalog, Mid or this repository. Introduce each idea where it is first needed, in the order it is needed.
- Follow one small program with real numbers all the way: rows, marks, index chains, the functions, an update. Print the values by running code; never invent output.
- Contents: what the system is and every part needed to understand it; what is wrong today, measured; the design, with the interfaces in full;
  pseudocode for each algorithm; memory layouts; invariants and why each holds; failure behaviour; alternatives and why not; the implementation
  steps with files and functions; the test plan; API reference; file reference; risks and open questions.
- Prose paragraphs carry the explanation. Bullets, tables and diagrams support it. Diagrams are drawn as text in code blocks, at most 90
  columns wide, because the document is read as a PDF on a reMarkable: no Mermaid. No analogies.
- Style: the skills `textbook-authoring` and `ticket-research-docmgr-remarkable` (its `references/writing-style.md`). Reread it once as the intern and repair what is unclear.

Questions the design must answer:
- **D1.** `Strategy.score` sees atom, view and key, not the phase. What should the default strategy be, for insert and for round variants?
  Decide from measurements on at least path (linear, and with two recursive goals) and same generation. D5 will need "prefer an input relation on a tie".
- **D2 interface.** What does a caller see? Compare with `datalog.open` / `db.apply` and follow `api-design.md`: minimal caller, composed extension, passive inspection. How are new constants, unknown relations, wrong arity, derived relations and duplicates handled?
- **Growth.** What happens when a relation is full, in the middle of a batch? The instance that trapped must not be used again, and the caller must not notice.
- **Integers and constants.** D4 will number integers as 2n + 1. Leave room for that, do not build it.

## Step 2: build

Comparison first, then code, as the roadmap's rules say. Done means the "Done when" lists of D1 and D2, plus: the README of `apps/datalog`
describes the new interface, and `.gate.d/10-suites-packages.ts` has the new test counts (regenerate the planner's fixtures if they change: `npm run plans:update -w tools/gate`).

## Working rules
- Diary: `log/01-diary.md`, in the investigation format of the skill `diary`, written as you go: exact commands, exact errors, no invented output. Scripts go into the ticket's `scripts/`, numbered. No raw output above 100 KB.
- Commits: at each working step, specific paths only (never `git add -A`), message ending with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`. Do not push, open a pull request, merge, or send gate requests.
- Every heavy command goes through `batch CMD…`. Run independent checks at the same time in one call (at most three), instead of one after the other. A measuring or checking script should finish in about a minute unless the result needs longer. Test narrowly while building; run the app's full `npm test` when a package is finished.
- Never weaken or skip a test. If a step proves wrong or impossible, write that down and report it.
- Follow the style of the code around you: compact, no new dependencies, comments only where the code cannot say it.
- Report back briefly: what is done, commits, numbers with the command that made them, what differs from the design, what is open.
