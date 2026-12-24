# Brief: CTK-PROLOG-001 (test tools, packages P1, P2 and P3)

You own this ticket's design. The code is split afterwards: one agent builds P3, another P1 and P2. The coordinator reviews, uploads documents,
sends the gate request and writes the vault report.

**Where.** Worktree `/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/logic-prolog`, branch `ctk/prolog-001`. Work only there.
The trials, applied to a checkout you may read and run but not change: `/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/logic-trials` (scripts in `trials/`).

**Read first**
1. `AGENTS.md`, and `packages/toolkit/docs/api-design.md` (you add a public interface).
2. The parent ticket `ttmp/2026/12/23/CTK-LOGIC-002--…`: `ROADMAP.md`, `reference/01-work-packages.md` (P1, P2, P3), and in the guide
   `sources/01-logic-engines-on-mid-implementation-guide.md` §1, §2, §9 to §13 and §17.
3. All of `apps/prolog/src` and its tests, `logic/textbook/lib/05.js` with `05.md`, `packages/mid/README.md`, `packages/mid/src/control.ts`.
4. The trials: `sources/trials/patches/0006-*.patch` (a library, `call/N`, and also `catch/3`, `findall/3` and stored clauses, which belong to later
   tickets), `0008-*.patch` (the trace), and `trials/prolog/{rv32,control,control-random,conformance,trace,programs}.ts`. They are a source to learn from. Their known gaps are ours to close.

## Step 1: the design guide, then stop

Write `design-doc/01-…` with docmgr: an analysis, design and implementation guide for a new intern. Then commit and report back; code starts
after the review.

- The reader knows TypeScript and has never seen Prolog, Mid or this repository. Introduce each idea where it is first needed, in the order it is needed.
- Follow one small program with real values all the way: text, tokens, terms, clauses, chunks, functions, memory after a call, answers. Print the values by running code; never invent output.
- Contents: what the system is and every part needed to understand it; what stops today; the design, with the interfaces in full; pseudocode for
  each algorithm (tokenizer, operator parser, writer, clause conversion, `$goal`, `$run`, barriers); memory layouts; invariants and why each holds;
  failure behaviour; alternatives and why not; the implementation steps with files and functions, split into the two parts above with what they share;
  the test plan; API reference; file reference; risks and open questions.
- Prose paragraphs carry the explanation. Bullets, tables and diagrams support it. Diagrams are drawn as text in code blocks, at most 90
  columns wide, because the document is read as a PDF on a reMarkable: no Mermaid. No analogies.
- Style: the skills `textbook-authoring` and `ticket-research-docmgr-remarkable` (its `references/writing-style.md`). Reread it once as the intern and repair what is unclear.

Questions the design must answer:
- **Errors before `catch/3`.** `$goal` must raise instantiation, type and existence errors, and `catch/3` is a later ticket (P4). The proposal to examine: `throw/1` exists now, nothing can catch it, the run ends and the host gets the error term. Say how P4 extends this without replacing it.
- **The whole goal is checked before it runs**: `call((fail, 1))` is `type_error(callable, (fail, 1))`. The trial does not do this.
- **`call/1` to `call/8`**, and adding arguments to a goal.
- **What a user's program may define.** Library names, control constructs, `$` names. What if a program defines `append/3` or `once/1`?
- **Cost of the library** in code size and build time for a program that does not use it, and whether only reachable predicates are compiled.
- **The interface**: `prolog.open(text).query(goal)`. Follow `api-design.md`: minimal caller, composed extension, passive inspection. Answers one by one, closing, errors with positions, engine and optimizer options, the relation to today's `compile`/`answers`.
- **The symbol table** must be able to grow later (P5): choose a layout that allows it.
- **The RV32 engine**: what the emulator engine needs, and how its tests stay out of `npm test`.

## Working rules
- Diary: `log/01-diary.md`, in the investigation format of the skill `diary`, written as you go: exact commands, exact errors, no invented output. Scripts go into the ticket's `scripts/`, numbered. No raw output above 100 KB.
- Commits: at each working step, specific paths only (never `git add -A`), message ending with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`. Do not push, open a pull request, merge, or send gate requests.
- Every heavy command goes through `batch CMD…`. Run independent checks at the same time in one call (at most three), instead of one after the other. A measuring or checking script should finish in about a minute unless the result needs longer. Test narrowly while building; run the app's full `npm test` when a package is finished.
- Never weaken or skip a test. If a step proves wrong or impossible, write that down and report it.
- Follow the style of the code around you: compact, no new dependencies, comments only where the code cannot say it.
- Report back briefly: what is done, commits, numbers with the command that made them, what differs from the design, what is open.
