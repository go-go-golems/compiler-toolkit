---
Title: 'Diary: query port'
Ticket: CTK-003
Status: active
Topics:
    - compiler
    - typescript
    - query
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-05T18:53:11.131218731-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: query port

The diary of CTK-003: the compiler-workbench's Q1 query language ported onto the compiler toolkit as
`apps/query` (`@go-go-golems/ctk-query`). Steps are in chronological order.

## Step 1: Survey of the workbench's Q1 and of the toolkit

I read the toolkit's manual and the workbench's query compiler to decide how each stage of Q1 maps onto the
toolkit, before writing any code. The outcome is a design: plan operators are toolkit values, scalar expressions are
immutable data in their attributes, the reference evaluator and the executor are the two IRs' `eval` lambdas, and
two small toolkit additions are needed (as-patterns in rules, and a per-function `tk.choose`).

### Prompt Context
**User prompt (verbatim), the five requests in order:**
1. "ok, can we port the typed / tensor language / query language from the compiler-workbench as concrete examples of the new compiler-toolkit in like, examples/ or something? to sow ow things work / give concrete examples? would you put them into compiler-toolkit.git or in a separate repository"
2. "can we make the toolkit typescript, actually?"
3. "i do want full featured ports, minus the checking complexity and such. but input language and output should be solid, and they should be more tan examples more like \"real applications of the toolkit\""
4. "different packages thoughi guess ?"
5. "ok,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).      \n Commit and push the bsidian vault when done (go-go-parc vault).   \n\nThen, build all 3 compilers. each with their own ticket. Make a PR before that"

**Assistant interpretation:** This ticket is the query compiler of request 5: a full port of the workbench's Q1
(`src/query/`) as `apps/query`, a TypeScript workspace package on the toolkit, without the workbench framework's
checking machinery (certificates, evidence, contracts, per-step checks, observation stores, replay), with a CLI like
`tools/query.mjs`, a README, and tests that show every corpus query's executed physical plan equals the reference
evaluator on generated databases.
**Inferred user intent:** A real application that exercises the toolkit (IRs, rules, passes, analyses, lowering,
stage graph) on a non-trivial compiler, and that finds what the toolkit lacks.
**Commit (code):** N/A (survey)

### What I did
- Read `packages/toolkit/README.md`, `docs/guide.md` sections 2, 5–10, 12–14, 17–18, and `AGENTS.md`.
- Read the toolkit sources that decide the design: `src/rules.ts` (pattern parser, matcher, greedy driver),
  `src/pass.ts` (`choose`), `src/lower.ts`, `src/ir.ts` (`IR.eval`, `Module.run`, `clone`, `adopt`).
- Read the workbench at 49c5da5 (`/tmp/claude-1000/s/143966256292/scratchpad/wb-main`, read-only): all of
  `src/query/` (parser, bind, ir, evaluate, values, rules, passes, normal-form, planning, reorder, planner, cost,
  physical, lower, execute, generate, print, index, observe, contract), `src/stdlib/graph/dpccp.ts`,
  `src/stdlib/num/exact-sum.ts`, `src/stdlib/num/error-bound.ts` (`sumBound`, `BINARY64`), `seededRandom`
  (mulberry32), `tools/query.mjs`, `tests/query/corpus.test.mjs`, the four corpus schemas (shop, uni, graph, star:
  10 queries each, 40 in all).
- Ran the original: `node tools/query.mjs corpus/query/shop/main.sql --query revenue --rows 3` (it prints every
  revision's plans, a per-query strategy line, the certificate and choices, then the results on the third generated
  database of seed 138).

### Why
- The port must be a rewrite onto the toolkit, so the mapping of each workbench stage onto a toolkit feature had to
  be decided first.

### What worked
- The mapping (the design):
  - **Parser:** plain code (the toolkit has no parsing support); positions `line:column` on every syntax node.
  - **Logical IR:** `tk.ir('q1.logical').use(tk.frag.cfg)` with ops `scan`, `select`, `project`, `join`,
    `aggregate`, `distinct`, `sort`, `limit`. A module holds one function per query (one block, the root returned
    with `ret`); node ids (`n1`, `n4.1`) are value names; the catalog is `mod.meta`, a query's output and order are
    `fn.meta`. Scalar expressions are the workbench's immutable `Expr` data in `any` attributes.
  - **Reference evaluator:** the logical ops' `eval` lambdas: `mod.run(query, [], { db, catalog })` is the
    definitional interpreter. A value passed between ops is a relation `{ types, bounded, rows }`, because `eval`
    receives arguments and attributes but not the value, so the static column types travel with the rows.
  - **Rewrite rules R1–R7, R9:** `tk.rules` over the logical IR, driven by `tk.pass(…).rules(…)`; R8 (column
    pruning) is a `.run` pass (a walk from the root, not a local rewrite).
  - **Normal form, blocks, cardinalities:** `tk.analysis` (cached per function revision).
  - **Join order:** a `.run` pass that needs the block and cardinality analyses and rebuilds each block on the
    DPccp/greedy planner's tree.
  - **Physical choice:** a pass that records each join's and aggregate's operator in a `tk.attr` side table.
  - **Lowering:** `tk.lower(Logical, Physical)`, enforcer sorts built inside the cases.
  - **Executor:** the physical ops' `eval` lambdas, with work counted in the run context.
  - **Strategy choice:** `tk.choose` among `optimizer`, `syntactic` and `naive`, the cost being the lowered plan's
    estimated cost (or counted work).
  - **The compiler:** a `tk.graph` stage graph from the source text to the physical module.

### What didn't work
- No failures in this step; two toolkit gaps found by reading (below).

### What I learned
- **Gap 1, rules:** a pattern binds only its leaves and, for an op with one attribute and no sub-patterns
  (`const c`), that attribute. A plan rewrite like R2, `σ_p(E ⋈_c F) → σ_p(E) ⋈_c F`, needs the matched selection
  (its predicate, its name) and the inner join (its condition, its name). `select p` cannot be combined with
  sub-patterns, and the matched value is not passed to `.when`/`.to`. Planned toolkit change: as-patterns,
  `s@select(j@join(E, F))`, which bind a value and match its shape.
- **Gap 2, choose:** `tk.choose` keeps one alternative for the whole module; the workbench chooses per query by
  default (`eachPart`). `Module.adopt` replaces every function, so an application cannot assemble a module from
  several clones. Planned toolkit change: `tk.choose(alternatives, cost, { per: 'fn' })`, with `cost(fn)`.
- `eval(args, attrs, ctx)` does not receive the value, so an op whose meaning depends on static information about
  its inputs (here: column types, for overflow) has to carry that information in its run-time values.
- `Module.run` evaluates every value of the block, dead or not, in block order: dead plan nodes must be erased
  (`tk.std.dce`) before running, and the block order is the evaluation order (it decides which error, and how much
  counted work, a failing query reports).
- The greedy rule driver visits values in block order and sees values a rule creates only in the next round; the
  workbench normalizes innermost-first. The final plans should agree where the rule tables are confluent; the
  reference outputs will show it.

### What was tricky to build
- N/A (survey).

### What warrants a second pair of eyes
- Scalar expressions are not a toolkit IR. A toolkit expression graph is mutable and one graph per builder: a
  predicate assembled from conjuncts of two graphs needs a copy, and a graph shared by a module and its clone
  (attributes are copied shallowly) would be changed in both by a pass. Immutable data avoids both.

### What should be done in the future
- N/A

### Code review instructions
- N/A (no code yet).

### Technical details
- Reference CLI: `cd /tmp/claude-1000/s/143966256292/scratchpad/wb-main && node tools/query.mjs
  corpus/query/star/main.sql --rows 3`.

## Step 2: Toolkit change — as-patterns in rules and `tk.choose` per function

The two toolkit gaps of Step 1 were closed in one commit before any app code: a rule pattern can now bind the value
an op pattern matches (`s@select(j@join(E, F))`), and `tk.choose(alternatives, cost, { per: 'fn' })` keeps, for each
function, the alternative whose `cost(fn)` is lowest. Both are small, have tests in the toolkit's own suites, a
types test, a guide section and a README line.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Make the toolkit changes the port needs, each small, tested, typed and documented.
**Inferred user intent:** The toolkit grows only where a real application shows a need.
**Commit (code):** 48c9bc0 — "toolkit: as-patterns in rules (x@op(...)) and tk.choose per function"

### What I did
- `packages/toolkit/src/rules.ts`: the pattern tokenizer accepts `@`; `Pattern` gains `as`; `parsePattern` parses
  `w@p` with three errors (a non-name before `@`, no op pattern after it, two names on one value); matching binds
  `as` (the same name twice must be the same value).
- `packages/toolkit/src/ir.ts`: `Module.adopt(other, names?)` adopts only the named functions;
  `choices` entries carry `fn`.
- `packages/toolkit/src/pass.ts`: `choose` is overloaded; `{ per: 'fn' }` clones the module once per alternative,
  ranks each function separately (the first alternative wins a tie) and adopts the winner per function.
- Tests in `test/more.test.ts` and `test/types.test.ts`; guide sections 7 and 8, the reference tables, the README.
- `scripts/01-guide-examples-check.ts` runs the two new guide examples.

### Why
- Rules for selection pushdown must read the selection and the join it sits on; without as-patterns a guard could
  only reach them through `args`, and the replacement could not keep the matched values' ids.
- Q1 chooses a strategy per query: the module-wide `choose` would make one choice for all ten queries of a schema.

### What worked
- `npm test` and `npm run test:dist` in `packages/toolkit`: pass 34, fail 0 in both modes (with and without
  `TK_CHECKS=1`).
- The script printed `run t 30`, `TkError: pattern 'add(s@x, y)': 's@…' needs an op pattern after the @`, and
  `[["sum","O1",[11,11]],["k","O1",[2,2]]]`.

### What didn't work
- My first test expected `'b@…' needs an op pattern` for `a@b@add(x, y)`; the parser (correctly) reports
  `'a@b@…' binds two names to one value`. The test was wrong.
- `tsc`: `src/rules.ts(61,7): error TS2322: Type ... is not assignable to type 'Pattern'` — fixed by returning the
  `fail(…)` call so TypeScript narrows.
- The choose test expected costs [2,4]/[4,2]/[3,3]; `fn.size` does not count parameters, so they are [1,3]/[3,1]/[2,2].
- The types test failed with `5 !== 3` because my new cases applied a pass to the module the later cases read;
  moved them to a fresh module.
- The QuickJS check could not run: there is no runner at `/home/manuel/code/wesen/2026-12-04--gb-riscv32/build/qjs/qjs-run`
  and no `qjs` on PATH. Not run.

### What I learned
- `Fn.size` counts the values of the blocks, not the parameters.

### What was tricky to build
- Per-function adoption must keep the target module's identity (other passes hold it) while replacing function
  objects; `adopt(other, names)` swaps entries in the function table and logs one change per function.

### What warrants a second pair of eyes
- A per-function choice prices each function in its alternative's clone: a cost function that reads other functions
  of the module sees the alternative's versions of them, not the winners'.

### What should be done in the future
- Run the toolkit tests under QuickJS when a runner is available.

### Code review instructions
- `git show 48c9bc0`; run `npm test` and `npm run test:dist` in `packages/toolkit`.

### Technical details
- N/A

## Step 3: The query compiler — every stage, and all 40 corpus queries against the workbench

The plan was a vertical slice on one schema first. It went faster than planned: the binder and the reference
evaluator were checked against reference outputs of the workbench for all four schemas at once, so the slice
became the whole pipeline — parse, bind, the rewrite passes, join ordering, the strategy choice, lowering and
execution — and every one of the 40 queries is compared with the workbench at every stage. The plans, the
estimates, the join orders, the strategy's choices and costs (by estimate and by counted work) are the workbench's;
the executed results equal the reference evaluator's on 100 random databases per schema and on exhaustive small
databases.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Build the compiler on the toolkit with the workbench's semantics, and prove it on the
  corpus.
**Inferred user intent:** A real application of the toolkit whose output can be trusted.
**Commit (code):** 7db8d07 — "apps/query: Q1 on the toolkit, every stage, all 40 corpus queries equal to the workbench"

### What I did
- `apps/query/src`: `parser.ts`, `bind.ts` (logical functions, value names = the workbench's node ids, `b.loc`
  positions), `logical.ts` (the logical IR; its `eval` lambdas are the reference evaluator), `rules.ts` (R1–R7 and
  R9 as `tk.rules` with as-patterns, R8 as a `.run` pass, a `sequence` pass), `cost.ts` (estimates as the
  `cardinality` analysis, the cost table, `planCost`), `planning.ts` / `dpccp.ts` / `planner.ts` (blocks, DPccp,
  greedy, the `join-order` pass, the operator planners), `lower.ts` (planners as passes writing the
  `physical-operator` side table, `tk.lower` with enforcer sorts), `physical.ts` (the physical IR; its `eval`
  lambdas are the executor), `compile.ts` (the stage graph and the per-query `tk.choose`), `compare.ts`,
  `generate.ts`, `print.ts`.
- `scripts/02-reference-outputs.mjs` runs the built workbench (read-only) and writes
  `apps/query/test/reference/<schema>.json`: per query the origin and rewritten plans with estimates, the planner's
  join orders, the physical plan with costs, the strategy's choice and costs by estimate and by work (catalog rows
  / 200), and the evaluator's results on 40 databases of seed 138.
- Tests: `reference.test.ts` (12 tests), `differential.test.ts` (8), `checks.test.ts` (4, run again with
  `TK_CHECKS=1`).

### Why
- Byte-equal plans against the workbench are a stronger statement than "the results agree": they show every stage
  (binder ids, rule order, estimates, DP tie-breaking, operator choice) is the same algorithm.

### What worked
- `node --conditions=ctk-source --test test/reference.test.ts`: 12 pass. `test/differential.test.ts`: 8 pass, 9 s.
  `npm test` in `apps/query`: 24 + 4 pass, 0 fail.
- The exhaustive databases cover 36 of 40 queries (`EXHAUSTIVE_LIMIT` 20 000 databases per query); the 4 skipped
  are star queries over 4 or more tables.
- A mutation check: letting a filter keep rows whose predicate is NULL (`!== false` for `=== true` in
  `physical.ts`) fails the shop and uni differential tests; restored afterwards.

### What didn't work
- First run of the binder test: `uni ... AssertionError [ERR_ASSERTION]: active_students: results` — the generated
  databases differed. The workbench stores records with sorted keys, so its generator walks tables (and the plan
  nodes that supply constants) in name order; mine walked them in declaration order. `generate.ts` now sorts tables
  by name and operators by id.
- The first differential run hung (moved to the background after 180 s): `compile(source, { cost: 'work' })`
  executes the naive alternative on a sample database with the catalog's row counts (100 000 edges). The workbench
  has the same cost; the tests and the fixtures use the catalog's rows / 200.
- I stopped it with `pkill -f "differential.test.ts"`, which also matched (and killed) the shell running the
  command: `Exit code 144`, and the edits in that command were not applied. Re-applied them.
- The exhaustive test first asserted every schema had a query over at most two tables: `star ... The expression
  evaluated to a falsy value` (star queries read three or more). It now covers every query whose exhaustive set is
  within the limit.
- Strategy costs: `garden_regions: strategy ... syntactic: 204977.66666666666` against the workbench's
  `204977.6666666667`. Both plans and per-operator costs are identical; the workbench adds a plan's costs in the
  order of node ids (sorted record keys), the port in post-order. The test compares costs to a relative 1e-12 and
  the choices exactly; all choices agree.

### What I learned
- The toolkit lowering does not carry `module.meta` or `fn.meta`; `lower()` copies them.
- A pass that only writes a side table (`plan-cost`) is an ordinary `.run` pass, and `module.clone()` copies the
  table's entries, so the strategy's clones keep their decisions.

### What was tricky to build
- A merge join's enforcer sorts run only when both inputs have rows, but `module.run` evaluates the block in order.
  An enforcer's `eval` returns its input with the order still pending; its consumer (`force`) sorts it, and a merge
  join forces only when neither side is empty. Work and errors then match the workbench.
- Evaluation order is block order. After rule rewrites and the join-order rebuild, a `sequence` pass moves every
  operator into post-order from the root, which is the order of the workbench's recursive executor.
- The join-order rebuild compares the rebuilt block with the current one as records (`canonical`) and only then
  builds values (`fn.builder(root)`, `root.replaceWith`, `dce`).

### What warrants a second pair of eyes
- `physical.ts` `hashjoin` mutation (a residual keeping NULL rows) was not caught by the differential test: no
  corpus hash join has a residual that is NULL on generated rows. The residual path is covered only by the
  workbench-equal plans, not by a failing case.

### What should be done in the future
- CLI, README, diary steps for them.

### Code review instructions
- Start with `apps/query/src/compile.ts`, then `rules.ts`, `planner.ts`, `lower.ts`, `physical.ts`.
- `cd apps/query && npm test`.
- Regenerate the fixtures: build the workbench, then
  `node ttmp/2026/12/05/CTK-003--*/scripts/02-reference-outputs.mjs <workbench> apps/query/test/reference`.

### Technical details
- The work-cost database: `sampleDatabase(origin, seededRandom(1))`, as in the workbench.

## Step 4: The CLI, language tests, the README, and the toolkit under QuickJS

The application now has its command line (`npm run q1`), tests for the input language and the CLI, and a README that
covers the language, how to run it, the pipeline and the toolkit feature behind each stage. The CLI's results on the
workbench's CLI database equal the workbench CLI's output for all four schemas. The toolkit change of Step 2 also
passed under QuickJS, which Step 2 could not run.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Finish the deliverables: CLI, README, tests of errors and positions.
**Inferred user intent:** A usable application with documentation, not only a library.
**Commit (code):** 69cbb85 — "apps/query: CLI, language tests, README"

### What I did
- `src/cli.ts`: options `--cost`, `--choice`, `--query`, `--rows`, `--stage`, `--trace query/id` (the toolkit's
  `v.trace()`: lowering, rules, binder, SQL line), `--listing` (`module.print()`). Source errors print as
  `file:line:column: message` and exit 1.
- `src/index.ts` exports the whole pipeline.
- `test/language.test.ts`: 15 source errors with positions, three-valued logic, NULL ordering, exact sums, overflow
  in the evaluator and the executor, a provenance trace, the CLI.
- `apps/query/README.md`; a row for `apps/query` in the root README.
- Ran the toolkit's QuickJS check with a QuickJS found on this machine.

### Why
- The error messages and positions were compared with the workbench before writing the test: the same 15 inputs
  give the same messages and positions in both (only the error class differs: `Error` there, `SourceError` here).

### What worked
- For each schema, the `Result …` sections of `npm run q1 -- corpus/<schema>.sql` and of the workbench's
  `node tools/query.mjs corpus/query/<schema>/main.sql` are identical (`diff` empty; 40, 45, 53, 29 lines).
- `npm test` at the root: toolkit 34 + 34 (checks off, on), app 28 + 4, fail 0.
- `QJS=/home/manuel/code/wesen/2026-12-05--software-flexibility-quickjs/flexjs/engine/build/qjs/qjs
  OUT=<scratchpad> npm run test:quickjs` in `packages/toolkit`: 8 runs (4 test files, checks off and on), each
  `failed 0`, including "as-patterns bind the values a pattern matches, inner ones included" and "tk.choose per
  function keeps the cheapest alternative of each function".

### What didn't work
- N/A

### What I learned
- The toolkit's trace already links a lowered operator to the SQL text through every rule that touched it, with no
  extra code in the application beyond `b.loc` in the binder.

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- The QuickJS used is QuickJS 2026-06-04 from the flexjs repository, not the gb-riscv32 runner the script names
  (`build/qjs/qjs-run`). The script runs bundled global scripts, which a plain `qjs` also runs.

### What should be done in the future
- N/A

### Code review instructions
- `cd apps/query && npm run q1 -- corpus/shop.sql --query local_orders` and `--trace local_orders/n3`.

### Technical details
- N/A

## Step 5: The SPJ normal form as an analysis and a test oracle

The brief lists the normal form among the pipeline's stages. In the workbench it is a translation validator, part of
the checking machinery this port leaves out, but it is also the argument that join ordering is correct. I ported it
as a toolkit analysis (`normalForm`) and use it in a test: the join-order pass keeps every corpus query's normal form,
while reordering 11 of the 40 queries.

### Prompt Context
**User prompt (verbatim):** see Step 1.
**Assistant interpretation:** Keep the normal form, without the certificate machinery around it.
**Inferred user intent:** The port should carry the workbench's ideas, not only its outputs.
**Commit (code):** 64c4882 — "apps/query: the SPJ normal form as an analysis"

### What I did
- `src/normal-form.ts`: `exprText`, `skeleton`, and `normalForm = tk.analysis('normal-form', skeleton)`; ported from
  the workbench's `normal-form.ts` without the check wrappers (`spjNormalFormOf`, `spjNormalForm`).
- `test/normal-form.test.ts`: the join-order pass keeps every query's normal form; pruning keeps it; replacing a
  join condition with `TRUE` changes it.
- README: a paragraph in the pipeline section, a testing bullet, a files row.

### Why
- A test that the reordered plans give the same results (the differential test) samples databases; the normal form
  states why every database gives the same result.

### What worked
- `node --conditions=ctk-source --test test/normal-form.test.ts`: 2 pass, diagnostic `11 of 40 queries reordered`.
- `npm test` in `apps/query`: 30 + 4 pass, 0 fail.

### What didn't work
- N/A

### What I learned
- N/A

### What was tricky to build
- N/A

### What warrants a second pair of eyes
- The skeleton renders a non-SPJ operator with `canonical(v.attrs)`; the workbench rendered its node record
  including `op`. The texts differ from the workbench's, which is why the fixtures do not include them.

### What should be done in the future
- N/A

### Code review instructions
- `apps/query/src/normal-form.ts`, `apps/query/test/normal-form.test.ts`.

### Technical details
- N/A

## Step 6: Hand-off

The port is complete on branch `ctk-003/query`; nothing was pushed, published or merged.

### Evidence and commits
- 48c9bc0 toolkit change (as-patterns, `tk.choose` per function); 7db8d07 the compiler; 69cbb85 CLI, language tests,
  README; 64c4882 the normal form.
- Root `npm test` (after 69cbb85): toolkit 34 + 34, app 28 + 4, fail 0. App `npm test` (after 64c4882): 30 + 4,
  fail 0. Toolkit `npm run test:dist` (at 48c9bc0): 34 + 34, fail 0; QuickJS: 8 runs, failed 0.

### Noteworthy decisions or failures
- Left out, as asked: certificates, evidence, contracts, per-step checks, observation stores, replay, and the
  workbench's measured-time cost (`--cost time`, which needs its sampling session).
- Strategy costs agree with the workbench to a relative 1e-12, not bit for bit (summation order; Step 3).

### Remaining requirements and next action
- None for this ticket. Open: no corpus hash join has a residual that is NULL on generated rows (Step 3).

## Step 7: The README as a showcase of the toolkit, the language and the compiler

The coordinator asked for a new README for each of the three compilers, written for a developer who knows compilers
but not this toolkit. This step rewrites `apps/query/README.md` around one query followed through every stage, with
real output and real code, and adds a script that regenerates or checks every output block and code excerpt in it.
(Written as the work proceeds; the outcome is at the end of the step.)

### Prompt Context
**User prompt (verbatim):** "4for each, also make a really nice ReADME to showcase the framework and the language and the way its compiller works"
**Assistant interpretation:** "for each" means each of the three compilers (query, tensor, typed); this is the query
  compiler's README. The coordinator's brief fixes the audience, the textbook style (no analogies, real output, real
  code), the seven sections, and the rule that output is never written by hand: a numbered script regenerates or
  checks it.
**Inferred user intent:** The three apps should show, to someone arriving on GitHub, what the toolkit makes possible.
**Commit (code):** cef72a4 — "toolkit: b.origin(...values), the origin of the values a builder makes next";
  e5e64d9 — "apps/query: a README that follows one query through every stage, with checked output"

### What I did
- Picked `member_categories` (`corpus/star.sql`, four tables) as the walkthrough query: DPccp turns the binder's
  left-deep `((f ⋈ p) ⋈ c) ⋈ b` (cost 167 522) into the bushy `(f ⋈ b) ⋈ (p ⋈ c)` (cost 72 422).
- Rewrote `src/cli.ts`: named sections chosen with `--stage a,b`; a `joins` section (`describeBlocks` in
  `src/planner.ts`: each block as bound, the tree chosen with its cost, or the reason it is not reordered);
  `--db random|sample`, `--data file.json` (new `src/database.ts`, `readDatabase`, checks tables, arity, types,
  NULLs in NOT NULL columns, duplicate keys), `--rows n`; a source error prints `file:line:column: message`.
- Added `examples/tour.sql`, `examples/tour.json` (five people, six visits; one NULL city, one NULL age) and
  `examples/error.sql` for the language section.
- Fixed provenance so that a trace reaches the SQL (see What I learned). This needed a toolkit change, committed
  separately as cef72a4 with a test, a types test, a guide paragraph and a README sentence: `b.origin(...values)`.
- Wrote `scripts/03-readme-blocks.mjs`. A `<!-- q1: args -->` marker is followed by the output of
  `node --conditions=ctk-source src/cli.ts args` run in `apps/query`; a `<!-- code: file "first line" n -->` marker is
  followed by n lines of the file from the first line starting with that text. Without `--write` it checks and exits
  1 on a stale block. `test/readme.test.ts` runs the check (skipped when the ticket folder is absent).
- Wrote the README (829 lines, 29 generated blocks: 16 excerpts, 13 outputs), then checked every claim in its prose
  against the code: cost formulas against `src/cost.ts`, refusal conditions against `src/planning.ts`, the id rules
  against `src/planner.ts`, test parameters against the test files, the workbench commit against the fixtures.
- Added a test for the join planner's refusal and its greedy fallback (`test/language.test.ts`).
- Ran: app `npm test` 34 + 4 pass; root `npm test` (toolkit 35 + 35, app 34 + 4) pass; the script reports
  `29 blocks, 0 stale`. Changing `estimated work 73792` to `73793` in the README made the check report two stale
  blocks and exit 1; restoring it made it pass again.

### Why
- Output written by hand drifts. Every output block and every excerpt is regenerated from the code, and the test
  fails when the README and the code disagree.
- The walkthrough query has to make each stage visible: a pushed selection, a join reordering that is not just a
  swap, hash joins with a build side, a strategy with three different costs.

### What worked
- The estimate and the counted work agree closely on the sample database: 73 792 estimated, 74 117 counted.
- Every stage's output in the README comes from one command with a different `--stage`, so the prose can refer to
  the same ids (`n5`, `n7`, `n8`) throughout.

### What didn't work
- `member_categories` returns no rows on the default random CLI database (0–6 rows per table, the generated strings
  rarely equal `'member'`). The walkthrough therefore runs on `--db sample` (the row counts of the STATS statements).
- Earlier in this step, the readDatabase test assumed a column `f FLOAT` was NOT NULL; the run failed with
  `Missing expected exception`. Changed the case to a NULL in key column `a`:
  `data: table t, row 2: column a is INT NOT NULL, got null`.
- The toolkit test's regex expected `got 1`; the error text is `TypeError: origin(…) takes values, got number 1`.
  The first Edit of the test was refused because the file had not been read in that session.
- The trace test had guessed value ids (`%5`, `%4`); the real ones are `%4 = add %a, %2` and `%3 = add %2, %a`.
- The first Write of the README was refused: `File has not been read yet. Read it first before writing to it.`
- After the first `--write`, six excerpts were cut mid-statement or ran into the next one; I adjusted their lengths.
- My first refusal/greedy test guessed that `FROM a JOIN c … JOIN b` would be reordered; the run failed with
  `The input did not match the regular expression /chosen +\(a ⋈ b\) ⋈ c/`, the actual block being
  `as bound  (a ⋈ c) ⋈ b  [cost 2261]` / `kept: no tree is cheaper`. I ran three FROM orders through the CLI and used
  `FROM c JOIN b … JOIN a`, which DPccp changes from `(c ⋈ b) ⋈ a` (2540) to `c ⋈ (b ⋈ a)` (2270).
- The commit message of cef72a4 says the guide's `b.origin` paragraph is in "section 5"; it is in section 4.

### What I learned
- Provenance broke at two places, found only by printing a trace for the README. (1) The join-order pass rebuilds a
  block with a fresh builder, so the trace of a reordered join stopped at `join-order`. (2) A rule's replacement
  values traced only to the matched root, so a join rebuilt by `push-selection-join-right` traced to the WHERE
  clause. Both are fixed by naming the values a new one stands for: `b.origin(j)` in the rules, and in the rebuild
  the old joins and selections whose conjuncts the new operator applies. The trace of `n5` now ends at
  `star.sql:37:40`, the `JOIN buyers b ON f.buyer = b.id` clause.
- An id is a name, not an identity. After reordering, `n5` names `sales ⋈ buyers`, while the binder's `n5` was
  `(f ⋈ p) ⋈ c`: the rebuild follows the workbench's id rules (root keeps its id, a join over the same leaves keeps
  its id, the rest take the spare old ids). The README says so, and points to the trace for what an operator stands
  for.
- No corpus block is refused by the join planner and none is planned greedily; no test covered either path before
  this step.

### What was tricky to build
- The check script must reproduce the CLI's output byte for byte: stdout and stderr concatenated, trailing
  whitespace trimmed, arguments split on spaces (no quoting; no README command needs it).
- Excerpts are located by the text their first line starts with, not by line numbers, so edits above them do not
  invalidate them; the count of lines still has to be adjusted when a quoted function grows.

### What warrants a second pair of eyes
- The refusal "the order of its rows reaches the observation" has no test. The binder adds every output column to an
  ordered query's sort keys, so I could not quickly write a query that reaches it; it may be unreachable from the
  language. Worth a look before relying on it.
- Still open from Step 4: no corpus hash join has a residual that is NULL on generated rows.
- `test/readme.test.ts` depends on a script in the ticket folder; a copy of the package alone skips it.

### What should be done in the future
- Decide whether the order-reaches refusal is reachable; test it or remove it.
- The tensor and typed READMEs could use the same marker convention and check script.

### Code review instructions
- Start with `apps/query/README.md`, then run
  `node ttmp/2026/12/05/CTK-003--*/scripts/03-readme-blocks.mjs` (expect `29 blocks, 0 stale`).
- Provenance: `src/rules.ts` (R2–R6 replacements), `rebuild` in `src/planner.ts` (`originsOf`), and the trace
  assertion in `test/language.test.ts` (`member_categories` n5).
- CLI: `src/cli.ts`, `src/database.ts`; `npm run q1 -- examples/tour.sql --data examples/tour.json --stage results`.

### Technical details
- Walkthrough numbers (all from the README's generated blocks): optimizer 73 792, syntactic 168 892, naive
  38 153 344; counted work 74 117 on `--db sample`; hash join `n5` costs 2·300 + 25 000 + 1 250 = 26 850.
- `endpoint_weights` (`corpus/graph.sql`) shows an enforcer: a sort aggregate is chosen because `HAVING` reads a
  FLOAT sum, and its enforcer sort of 100 000 rows costs 1.7 million.
