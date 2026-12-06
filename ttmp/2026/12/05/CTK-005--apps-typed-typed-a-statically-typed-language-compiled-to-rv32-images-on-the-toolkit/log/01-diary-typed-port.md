---
Title: 'Diary: typed port'
Ticket: CTK-005
Status: active
Topics:
    - compiler
    - typescript
    - rv32
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-05T18:57:10.1917448-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: typed port

<!-- Log entries in reverse chronological order (newest first) -->

## 2026-12-05 - Entry Title

<!-- Log entry content -->

## 2026-12-05 - Entry Title

<!-- Previous log entry -->

The diary of CTK-005: the compiler workbench's Typed compiler ported onto the toolkit as `apps/typed`
(`@go-go-golems/ctk-typed`), on branch `ctk-005/typed` (worktree `compiler-toolkit-wt/typed`), based on
`ctk-002/typescript`. The reference is the workbench at `origin/main` 49c5da5, checked out read-only.

## Step 1: The request, a survey of the workbench's Typed compiler and of the toolkit, and the port plan

I read the toolkit's README, guide and sources, then the workbench's `src/typed/` (file headers, the model, the
evaluator, the pass registry and pipelines, the rule tables), its vendored front end and emulator, and the corpus. The
outcome is the port plan in `design/01-port-plan-typed-on-the-toolkit.md`; this step records the decisions behind it.

### Prompt Context
**User prompt (verbatim):** (1) "ok, can we port the typed / tensor language / query language from the compiler-workbench as concrete examples of the new compiler-toolkit in like, examples/ or something? to sow ow things work / give concrete examples? would you put them into compiler-toolkit.git or in a separate repository"
(2) "can we make the toolkit typescript, actually?"
(3) "i do want full featured ports, minus the checking complexity and such. but input language and output should be solid, and they should be more tan examples more like \"real applications of the toolkit\""
(4) "different packages thoughi guess ?"
(5) "ok,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).      \n Commit and push the bsidian vault when done (go-go-parc vault).   \n\nThen, build all 3 compilers. each with their own ticket. Make a PR before that"
**Assistant interpretation:** This ticket is the Typed compiler: the whole input language, the IR, the optimizer with
its `r0`, `O2` and `speed` pipelines, the RV32 backend and image, the emulator and a CLI, written on the toolkit as a
private package `apps/typed`, without the workbench's checking machinery. The report, the vault push and the PR of
request 5 are done by the main agent.
**Inferred user intent:** A real compiler that exercises the toolkit end to end, so that the toolkit's fit (and misfit)
is shown by use, and so the toolkit has a serious application in its own repository.
**Commit (code):** N/A (survey and plan only)

### What I did
- Read `packages/toolkit/README.md`, `docs/guide.md` (all of it), `src/ir.ts` (values, mutations, `Module.run`),
  `src/frag.ts`, `src/lower.ts`, `src/std/passes.ts`, `src/index.ts`.
- Read the workbench's `src/typed/model.ts` (the native model), `evaluate.ts` (whole), the headers of every file in
  `src/typed/`, `PIPELINES` and the pass registry in `passes.ts`, `rules/handwritten.ts`, `rules/simplify.ts`,
  `rules/identities.ts`, `vendor/ds-js-os/compiler/typed/tape.js`, the declarations and the start of the expression
  parser in `typed-wasm.js`, and `bench/host/rv32-interp.js`.
- Looked at how gb-riscv32 (`compiler/rv32/mir.js`) uses the toolkit for its machine IR.
- Surveyed which language features the corpus uses (`grep` over `corpus/projects/*/*.typed` and
  `corpus/candela-gallery/*.typed`: records 6 files, value records 2, `new Int32Array` 5, `getF32` 3, `u32` 3, `f32` 6,
  `match` 2, `distinct` 1; no `methods`, `namespace` or `async`). Candela is 7,164 lines of Typed in five files.
- Created the diary and the plan with `docmgr doc add`.

### Why
- **The front end is ported, not rewritten.** It is one pass that checks and writes the tape; its error messages and
  positions, literal typing rules (`LITERAL`, `U32_LITERAL`), u32 and distinct types and value records are the
  language. A fresh parser would have to rediscover all of them; a faithful port keeps the workbench's lifter input,
  so the evaluator can be compared with the workbench's on the corpus.
- **`typed` keeps locals and value trees.** Every workbench pass (licm, lvn, bce, subst, rotate, inline, pe) is written
  over that form; an SSA-only IR would mean writing new passes rather than porting them. SSA is an analysis, as in the
  workbench, and the backend builds SSA while it selects.
- **`tk.frag.edges` for both IRs.** `cfg`'s terminators have no mutation that redirects a target; `edges` has
  `setEdge`, which the `cfg` pass (jump threading, block merging) and `rotate` need. In `rv32`, block parameters are
  the phis, and edge arguments make the moves on each edge explicit.
- **The machine IR is SSA.** gb-riscv32's MIR has no value arguments at all (registers are attributes, every op is
  `effect: 'other'`), because its registers are written more than once. Keeping `rv32` in SSA until allocation lets
  `tk.lower`, `tk.std.dce`, `tk.std.asm` and `module.run` all work on it; the price is an allocator over SSA and a
  plain-code emission step after it.
- **No custom terminator with targets.** The toolkit has no public way to make a terminator with targets except
  through a fragment's `_make`; `rv32`'s conditional branch is therefore `edges`'s `br(cond, then, else)` with `cond`
  a compare value that emission fuses into the branch.
- **`eqsat` is left out:** no requested pipeline (`r0`, `O2`, `speed`) contains it.
- **`guards.ts` is ported** although it is on the leave-out list: `thread`, `copies` and `guards` in `speed` run on it.

### What worked
- The survey: the plan's tables list each workbench part and where it goes.

### What didn't work
- No failures in this step.

### What I learned
- The Typed language has no recursion: `checkAcyclic` refuses a call cycle, so inlining and the evaluator need no
  recursion handling beyond depth.
- `return` always has a value: there is no `void` type; a record result is a `tuple` of leaves.
- The workbench lifts the corpus through the Wasm events by default and the tape otherwise; the port lifts the tape
  only, which has `caddr` (a checked text address) as one operation.
- The evaluator counts statements, not values, against its step limit (2e5; 2e4 in the meaning check).

### What was tricky to build
- N/A (no code yet).

### What warrants a second pair of eyes
- The decision to port `guards.ts` against the leave-out list (it carries optimization passes of `speed`).
- The SSA machine IR and its allocator are a redesign of the workbench's backend (which allocated non-SSA virtual
  registers): the images will not be byte-identical to the workbench's.

### What should be done in the future
- N/A

### Code review instructions
- Read `design/01-port-plan-typed-on-the-toolkit.md`.

### Technical details
- Workbench: `/tmp/claude-1000/s/143966256292/scratchpad/wb-main` (read-only, built, `dist/`).

## Step 2: Front end, lifter, `typed` IR and evaluator; the corpus means what the workbench says

The Typed front end (lexer, parser and type checker that write the tape) is now TypeScript in `apps/typed/src/frontend/`,
the tape is lifted onto a toolkit IR, `typed`, whose ops carry eval lambdas, and the evaluator is the toolkit's
`module.run` with a context of locals, memory and frames. All 50 corpus projects and the Candela gallery (332
functions) compile, and for each of their 467 functions the 40 cases (seed 7) give the same results and memory as
the workbench's evaluator, digest for digest.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Step 2 of the plan: front end, lifting and the evaluator, checked against the workbench.
**Inferred user intent:** A port whose input language and meaning are the workbench's, before any backend work.
**Commit (code):** (this step's commit) — "CTK-005: apps/typed front end, lifter, `typed` IR and evaluator; the corpus at r0"

### What I did
- `src/frontend/tape.ts`: the tape table and decoder, generated once from the vendored `tape.js` by an inline python
  snippet (the table rows copied, the helpers typed by hand).
- `src/frontend/parser.ts` (~1830 lines): `typed-wasm.js` from `// ---- frontend/declarations.js` up to
  `// ---- frontend/compile.js`, by `scripts/01-port-frontend.mjs` (classes get `[key: string]: any;`, parameters
  `any`), then `scripts/02-fix-implicit-any.mjs` on tsc's output, then hand fixes; a hand-written head (tokens,
  `TypedSyntaxError` with line/col, the `Lexer`) and foot (`inspectFunction`, `compileTape`).
- `src/f32.ts`: f32 on bits (the workbench's `binary32` with RV32F min/max), `formatF32`.
- `src/ir.ts`: the `typed` IR: `tk.ir('typed').use(tk.frag.edges, i32Operators, f32Operators)` plus const, fconst,
  get, loads, call, result, caddr, aaddr, tuple and the statements set, store, eval, zero (`result: false`). The
  terminators are extended (`Typed.extend('jump', { control })`) so each counts a step and `trap` throws a `Trap`.
  Each op has a `format` so the IR prints local names (`set n = %1`, `load16u %11+4`).
- `src/frontend/lift.ts`: the workbench's `lift`, `inferLocalTypes` and `prune` on the toolkit builder: the operand
  stack holds pending trees, built (operands first) just before the statement that uses them, with `b.loc(file:line:col,
  text)` from the op's source span.
- `src/project.ts`: projects (project.json, source order, file map), `CompileError` (`file:line:col: message`),
  `compile(project) -> Module`, Candela's derived inputs.
- `src/eval.ts`: `Memory`, `rng`, `casesFrom`, `benchCase`, `evaluate` (on `module.run`), `agrees`, `digest`.
- `scripts/03-copy-corpus.mjs`: the corpus into `apps/typed/corpus/` (50 projects, Candela's 5 files + project.json).
- `scripts/04-reference-results.mjs`: the workbench's evaluator (its `dist/`, vendored front end loaded by its own
  `tools/node-vendor.mjs`) over the copied corpus -> `test/fixtures/reference-r0.json` (per function: cases, traps,
  limits, digest).
- `test/frontend.test.ts`: 8 tests (positioned errors in one and in the second of two files, i32/f32 semantics,
  checked addresses, the step limit, cases, every non-Candela project against the fixture).

### Why
- A faithful port of the front end keeps the language exactly the workbench's; the tape path is the one the lifter
  needs (one `caddr` op, f32 min/max, frame arrays).
- Making the eval lambdas the meaning puts the evaluator inside the toolkit (fold and every pass use the same lambdas).

### What worked
- `node --conditions=ctk-source scratchpad/cmp.ts`: `good 135 bad 0` (the 50 projects), and for Candela
  `good 332 bad 0` (24.8 s).
- `npm test` in apps/typed: `tests 8, pass 8, fail 0` (1.6 s).

### What didn't work
- `npx tsc -p tsconfig.json` on the generated parser: 35 errors, implicit any (TS7034/7005/7022/7023/7006), TS2345
  `PropertyDescriptor | undefined` on the mixin copies, a `never[]` push. Script 02 fixed 29 but wrote
  `filter(check: any =>` (TS1005 at 1264, 1267, 1719); fixed by sed to `filter((check: any) =>`; the descriptors got
  `!`; two `const names = [], types = []` lines got `any[]` by hand (my first sed wrote `const names: any = []`, which
  I corrected).
- One `.op(…)` per operator (some 70 ops in one chain): `src/ir.ts(289,26): error TS2589: Type instantiation is
  excessively deep and possibly infinite.` A test IR showed the limit between 40 and 50 ops in one chain. Flattening
  `WithOp` with a mapped type in the toolkit's `types.ts` did not help (same error), so I reverted it and grouped the
  operator families into two fragments (`tk.fragment('i32-operators').define<{…}>(…)`), which add their ops in one
  type step. No toolkit change.
- `test/frontend.test.ts`: `main.typed:1:55: expected bool, got i32` — Typed compares with `===`, not `==`.

### What I learned
- The toolkit's `module.run` is about 3.7x slower than the workbench's tree evaluator on Candela (26 s against 7 s
  for 13280 cases): a Map per call and per value. Fast enough for tests; Candela stays out of `npm test`.
- `Module.run` takes fuel per call (default 1e7 values); the evaluator passes `fuel: Infinity` and limits
  statements itself, as the workbench does.
- An `edges` `trap` has no attributes; the reason of a trap does not matter for `agrees` (a trap agrees with any).

### What was tricky to build
- The IR's evaluation order: the workbench evaluates a statement's tree when the statement runs; here the tree's
  values precede the statement in the block. The lifter emits a tree operands-first, left to right, so the order of
  loads, calls and traps is the same; the step is counted when the statement runs, after its tree (only the reason of
  a trap can differ).
- `call` with a record result: `eval call(...)` stores the leaves in the context, `result k` reads them; the context's
  locals, frame and leaves are saved and restored around each nested `module.run`.

### What warrants a second pair of eyes
- `inferLocalTypes` and the flush rules are copies; a difference would show as a digest mismatch, and none does.

### What should be done in the future
- N/A

### Code review instructions
- Start at `apps/typed/src/ir.ts`, then `src/frontend/lift.ts`, `src/eval.ts`; run `npm test` in `apps/typed`.

### Technical details
- Reference fixture: `node ttmp/…/scripts/04-reference-results.mjs <wb-main> apps/typed/corpus apps/typed/test/fixtures/reference-r0.json`.
