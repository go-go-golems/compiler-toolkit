# apps/js handoff: milestone 1, tjs (step 3) and rtq (step 4)

This folder hands off a JavaScript engine in progress on
[go-go-golems/compiler-toolkit](https://github.com/go-go-golems/compiler-toolkit). The engine is built in V8's shape. It
takes the Ignition bytecode that node 22 prints, interprets it with the toolkit and compiles its integer subset to
WebAssembly, x86-64, AArch64 and RV32. It also has the first piece of the runtime language. All of it is in one patch
against commit `6e334e7`; none of it is committed to the repository yet.

The work left to do is in two phases. Phase A lands milestone 1. Phase B builds the runtime language, rtq, to the point
where its first builtin compiles from source. The three documents in `docs/` specify both phases; this README says
what to do in what order and what to report back.

## What is in this folder

| Path | What it is |
| --- | --- |
| `ctk-js-milestone-1-spike.patch` | The whole `apps/js` workspace: 54 files, 4,577 lines, against `6e334e7`. Applies with `git apply`. |
| `docs/01-milestone-1-guide.md` | The design and implementation guide for milestone 1 (steps 1 to 3) and the 14-step roadmap. Section 10 lists the tasks and the definition of done. |
| `docs/02-tjs-typed-js-ir-step-3.md` | tjs, the typed IR between ign and mid: ops, checks, check elimination, lowering, deoptimization. Section 10 lists its tasks. |
| `docs/03-rtq-runtime-language-step-4.md` | rtq, the Torque-shaped runtime language: types, callables, labels, effects, the compiler, and a phased plan in section 10. |
| `docs/img/` | The diagrams and the chart of the three documents, as PNG. |

The documents are snapshots, taken on 2026-12-07, of living documents. Where the code and a document disagree, the code
and its tests are the authority; record the difference (see "Report back"). Two links in the guide point to a book,
*Inside V8*, that is not part of this folder. It is background, and nothing below depends on it.

## Read first

1. `AGENTS.md` at the root of the repository. Its rules apply to everything below.
2. `docs/01-milestone-1-guide.md`, sections 1 to 4 (the plan, V8's execution model, the toolkit, one function through
   the pipeline). Sections 5 to 9 are the reference for the components; read each before changing it.
3. `docs/02-tjs-typed-js-ir-step-3.md`, sections 1 to 3.
4. `docs/03-rtq-runtime-language-step-4.md`, sections 1 to 3.

## Set up

```sh
git clone https://github.com/go-go-golems/compiler-toolkit && cd compiler-toolkit
git checkout -b ctk-js/milestone-1 6e334e7
git apply /path/to/ctk-js-handoff/ctk-js-milestone-1-spike.patch
npm install
npm test -w apps/js
```

`npm test` type-checks, then runs the tests twice, with the toolkit's internal checks off and on. Expect:

| Machine | Each of the two runs |
| --- | --- |
| node v22.23.5, Linux x64 or arm64, with `cc` | 49 pass |
| any other node, or `CTK_JS_CAPTURE=0` | 42 pass, 7 skipped (the tests that capture with node) |
| macOS | one more skipped: the native-code test needs Linux and a C compiler, and says so |

Then commit the patch as it is, so that every later change is a reviewable diff:

```sh
git add apps/js package-lock.json
git commit -m "apps/js: milestone 1 spike: import, interpret, compile integers through tjs; rtq library prototype"
```

Captures (`npm run corpus`, or any command on a `.js` file) need exactly node v22.23.5, because the bytecode table is
V8 12.4.254.21's and the importer refuses other versions. Everything else reads the committed listings in
`apps/js/corpus/` and runs on any node from 22.18.

## The work, in order

Commit after every task, with a message that names it (for example `apps/js: tjs task 2, random arguments`). Open a
pull request at the end of each phase. Phase A is already large, and `AGENTS.md` asks for one full gate run per pull
request on its final tree.

### Phase A: land milestone 1

1. **Guide, section 10.4, tasks 1 to 10.** Task 1 asks for a docmgr ticket. The highest existing ticket in `ttmp/` was
   CTK-028 when this was written, so the next free number is probably CTK-029; check before you create it. Add the
   three documents of this folder to the ticket. Task 3 (the suite on node 24) and task 9 (registering `apps/js` in
   `tools/gate/suites.ts`) need the gate hosts. The count for task 9 is what node 24 reports, 42 in each mode unless
   tasks 5 and 10 add tests.
2. **tjs document, section 10, tasks 1 to 3**: review the tjs code against the document, add the random-argument test,
   turn speculation into a table.
3. **Guide, section 10.5**: tick every item of the definition of done.
4. Run `npm run gate -- affected --base 6e334e7` while working and `npm run gate -- full` once on the final tree; open
   the pull request.

### Phase B: rtq to a compiled first builtin

Work on a branch from Phase A's branch.

1. **Decide the width of a tagged value** (rtq document, section 11, first open question): an i32 with 31-bit Smis, as
   the prototype has, or an i64 with 32-bit Smis. Measure before deciding. For example, time NumberAdd in a loop
   whose sums pass 2³⁰ under both layouts, and count boxed results. Record the measurement and the decision in the
   ticket. Whichever wins, keep all tagging inside `src/rtq/heap.ts` and the tag helpers of `src/rtq/lib.ts`.
2. **rtq phase 1** (rtq document, section 10, and its task list): Smi subtraction, multiplication, division and
   remainder with their labels; `Float64ToNumber`; ToInt32 on doubles; comparisons; Oddballs as heap objects; the
   harness `test/rtq-harness.ts` with grids and seeded random inputs. Each builtin is done when it agrees with the
   host's operation on mid's interpreter and as WebAssembly.
3. **rtq phase 2**: `ast.ts`, `syntax.ts`, `types.ts`, `check.ts`, `externs.ts`, `lower.ts`, and `runtime/number.rtq`.
   Phase 2 is done when `number.rtq` compiles, agrees with the hand-written `src/rtq/number.ts` on the grid and has
   the same mid blocks, and each of the ten most common mistakes has a test of its error message.
4. Open the pull request.

### Not in this handoff

The rest of tjs's tasks (4: result ranges, 5: float64, 6: overflow ops in mid), rtq phases 3 and 4, and step 5. Task 6
of tjs changes `packages/mid` and `packages/backend`. Changes under `packages/` are out of scope here: if one seems
needed, write it up in the ticket and ask.

## Things that are easy to get wrong

- **Erasable TypeScript only.** Node runs the sources by stripping types, so parameter properties, enums and
  namespaces fail at load time even though `tsc` accepts them. Assign constructor fields explicitly.
- **Reserved attribute names.** An op's attribute cannot be called `name`, `fn`, `args`, `uses`, `block`, `loc`,
  `kind`, `id`, `ref`, `op`, `attrs` or `spec`; the toolkit refuses them. The spike uses `key`, `target` and `mode`.
- **Fuel.** `module.run` stops after ten million values by default. `HostRuntime` sets `fuel` to `Infinity`; a test
  that runs the reference interpreter on generated inputs should set a bound instead and skip inputs that hit it.
- **Restart is sound only without effects.** A failed check in compiled code makes the caller run the whole call again
  on the interpreter. Do not add an op with an effect to the integer subset before deoptimization exists (guide,
  section 9; tjs document, section 8).
- **Gates check correct output, not identical output.** Never write a test that requires generated code to be byte for
  byte what it was.
- **Listings in the documents are real output.** If a command prints something different after a change, update the
  document's listing in the ticket's copy or note it in the report, rather than leaving the two to disagree.

## Report back

When a pull request is open, send:

- its link;
- the test counts of both modes, and the gate result;
- every place the code now departs from the three documents, by document and section, with one line on what changed and
  why;
- for Phase B, the tagged-width measurement and the decision taken;
- any question the documents did not answer, and what was decided in its place.

The documents are then updated from that report.

## Prompt to start Claude Code with

```text
You are continuing work on apps/js in go-go-golems/compiler-toolkit, a JavaScript engine built on the toolkit in
V8's shape. Everything you need is in ctk-js-handoff/: read its README.md, then AGENTS.md at the repository root,
then the documents the README lists under "Read first". Set up the branch from the patch as the README says and check
the test counts. Then work through Phase A, task by task, committing after each task. Open a pull request at the end
of Phase A, then do Phase B on a branch from it and open a second pull request. Each pull request description lists
what was done, the test counts and gate results, and every place where the code departs from the documents. Changes
under packages/ are out of scope: if one seems needed, stop and ask. When both pull requests are open, write the
report described under "Report back".
```
