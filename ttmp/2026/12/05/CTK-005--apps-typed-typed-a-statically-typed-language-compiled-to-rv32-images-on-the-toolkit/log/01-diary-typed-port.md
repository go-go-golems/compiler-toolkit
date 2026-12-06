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

## Step 3: The backend at r0: selection with tk.lower, linear scan, emission, the image and its interpreter

The `typed` program now becomes an RV32 image: `tk.lower` selects `rv32` instructions (a toolkit IR with
`tk.frag.edges` and `tk.frag.machine`, every op with `eval` and `asm`), a linear-scan allocator gives locals and
temporaries registers or stack slots, the emitter writes frames, spill code, the ilp32f parallel moves and the
pseudo-instructions, and the assembler relaxes branches and encodes. The reference RV32IMF interpreter is ported. At
r0, all 51 projects (Candela too) agree with the evaluator: 18575 cases, 105 inconclusive (a limit), none wrong.

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Step 3 of the plan: the backend at r0 end to end, emulator results equal to the evaluator's.
**Inferred user intent:** A real compiler on the toolkit, whose images are checked against the meaning.
**Commit (code):** (this step's commit) — "CTK-005: apps/typed backend at r0: tk.lower selection, linear scan, emission, image, interpreter"

### What I did
- `src/backend/rv32.ts`: the `rv32` IR: RV32IMF instructions plus pseudo-instructions (`cmp`, checked `div`/`rem`,
  `caddr`, `aaddr`, `zero`, `fround`, `call`/`callr`/`leaf`, `lget`/`lset`, `tuple`), eval lambdas (the selected
  program runs on `module.run`) and asm templates (`tk.std.asm` prints it); the edges terminators extended with
  templates (`Rv32.extend('jump', { asm })`).
- `src/backend/select.ts`: `tk.lower(Typed, Rv32, 'select')`, a case per typed op; tiles chosen from the lowered
  arguments (an `li` that fits is an immediate, an unused `addi` under a load or store is its offset, `mul` by 2^k a
  shift, `eqz` of a comparison its inverse); `tk.std.dce` after; `zeroLocals` (locals live on entry get `lset L, li 0`).
- `src/backend/liveness.ts`: local liveness as a `tk.analysis` over `tk.std.dataflow` (backward, `tk.lattice.sets`).
- `src/backend/regalloc.ts`: linear scan over hull intervals; calls force callee-saved registers; hints for
  parameters, call results, leaves, call arguments and returned values.
- `src/backend/emit.ts`: frame, prologue/epilogue, spills through t5/t6 and ft10/ft11, parallel moves with cycle
  breaking, pseudo-instruction expansion, branch layout, target-directed assignment (a value whose only use is the
  next `lset` is computed into the local).
- `src/backend/encode.ts` (port of the workbench's), `ilp32f.ts` (port), `image.ts` (relaxation, assembly,
  listing, `runImage`), `rv32-interp.ts` (the reference interpreter, by `scripts/05-port-interp.mjs` + script 02).
- `src/check.ts` (`imageAgrees`, `programAgrees`), `src/compiler.ts` (a `tk.graph` stage graph: project, pipeline,
  r0, optimized, rv32, machine, image, listing), `src/cli.ts`, `scripts/corpus.ts` (`npm run test:corpus`).
- `test/backend.test.ts`: 5 tests (stack arguments and f32 past fa7, spills and callee-saved registers, value-record
  results, traps, every non-Candela project at r0).

### Why
- Locals keep one location (not SSA), as in the workbench: no phi resolution, and the evaluator's notion of a local
  maps one to one. Temporaries are toolkit values with arguments, so `tk.lower`, `tk.std.dce` and the interpreter
  work on them unchanged.
- The toolkit has no way to define a terminator with targets outside a fragment, so a compare-and-branch is the
  edges `br` on a `cmp` value whose only use is that branch (the emitter fuses them).
- A `tk.lower` case cannot see the lowered value of a grandchild; it can see its lowered arguments, so tiles look
  at those (and the absorbed values die in `dce`).

### What worked
- First run of the scratch check (`scratchpad/img.ts`): `good 5396 bad 0 inconclusive 4` over the 50 projects;
  Candela `good 13179 bad 0 inconclusive 101` (lowering 0.54 s, 203592 bytes of code).
- `npm test`: 13 tests, 13 pass (4.9 s). `npm run test:corpus -- --pipelines r0`: 51 projects ok, 37.7 s.
- The CLI: `npm run typed -- corpus/gcd -p r0 --check --run gcd 48 18` prints `40 agree` and `6` from both engines;
  a program with an unknown name prints `bad.typed:2:15: unknown local y` and exits 1.

### What didn't work
- `tk.std.asm(rv)`: `TkError: rv32 op 'jump' has no asm template: give it { asm: '…' }` — `tk.frag.machine` gives
  templates only for the cfg terminators; I extended `jump`, `br`, `ret`, `trap` in `rv32.ts`.
- `test/backend.test.ts`: `main.typed:9:59: expected f32, got i32` (Typed has no int-to-f32 literal promotion:
  `2.0`), and `main.typed:2:18: expected ;` (record fields end with `;`, value records are built as `V(a, b, c)`).
- tsc on the generated interpreter: 75 errors; script 02 fixed 65; the rest by hand (`(...ops: any[])`, a tuple
  return type on `shiftRound`, `any` on `isqrt`, `Map<number, number>`, two `!`).

### What I learned
- With strict expiry (an interval ending at p does not share with one starting at p), an instruction's result never
  shares a register with its operands, so every multi-instruction expansion is safe without special cases.
- Target-directed assignment is safe in the emitter: between a value and the `lset` right after it, only the value's
  own operands end.

### What was tricky to build
- The parallel moves of the convention (entry, call arguments, record leaves, returns): sources and destinations
  are registers of both classes and stack words at two different bases (sp for outgoing words, sp + frame for the
  caller's); only register cycles need the scratch register.

### What warrants a second pair of eyes
- `regalloc.ts` uses one hull interval per local; it is conservative (no holes), so a local used at the start and
  end of a long function holds its register throughout.

### What should be done in the future
- Move coalescing (a copy `lset L2, lget L1` where L1 ends) and division by constants (`divmagic`) are not done.

### Code review instructions
- `src/backend/select.ts`, then `regalloc.ts`, `emit.ts`; `npm test`; `npm run typed -- corpus/gcd --listing`.

### Technical details
- Scratch registers never allocated: t3-t6, ft8-ft11. Pools: t0-t2, a0-a7 / s0-s11; ft0-ft7, fa0-fa7 / fs0-fs11.

## Step 4: The passes, the analyses and the pipelines (O1, O2, O2+, speed, loops, checks, broken) and the by-name passes

The `typed` IR now has the workbench's optimizer: four analyses as `tk.analysis` values, the ten passes of O1 and O2
(two of them `tk.rules` sets), the seven passes only `speed` uses, the seven passes that run by name, and the pipelines.
I wrote the analyses, the pass wrapper and the O1/O2 passes; two forks of me ported the speed passes (diary
`log/02-diary-speed-passes.md`) and the by-name passes (`log/03-diary-named-passes.md`) in parallel, each in its own
files. Every pipeline keeps the meaning on every corpus project, Candela and chess-search included, and every image
agrees with the evaluator (numbers below).

### Prompt Context
**User prompt (verbatim):** see Step 1
**Assistant interpretation:** Step 4 of the plan: the O2 and speed pipelines (and the passes they use), with tests
that each keeps the meaning and that the images agree.
**Inferred user intent:** The optimizer is the bulk of a real compiler; it must be on the toolkit, not beside it.
**Commit (code):** (this step's commit) — "CTK-005: apps/typed passes and pipelines: analyses, O1/O2, speed, by-name passes"

### What I did
- `src/passes/analyses.ts`: `liveness` and `reaching` (each a `tk.analysis` over `tk.std.dataflow` with
  `tk.lattice.sets`), `ranges` (intervals of i32 locals; `tk.std.dataflow` over a `tk.view.graph` whose nodes are the
  blocks plus one node per arm of a two-way branch, whose transfer narrows the condition's locals; widening at loop
  heads), `ssa` (a single-assignment view: phis at the iterated dominance frontier, renaming over the dominator tree
  of `tk.std.dominators`, a virtual entry definition per local), and `evalRange`/`refine`.
- `src/passes/pass.ts`: `fnPass` (`tk.pass(…).run`), `modulePass` (`.module`), `rulesPass` (`.rules(…)` then a sweep of
  the replaced trees), and `checkTrees`, the tree invariants as a list of problems.
- `src/passes/basic.ts`: cfg, fold and simplify (`tk.rules`: a rule per operator, generated in loops), constprop, dce,
  licm, lvn, strength, bce, subst (`substBody(f, loads)`), div-to-shift; helpers `stmtOf`, `hasEffect`, `newLocal`,
  `jumpInstead`.
- `src/passes/pipelines.ts`: `PASSES` (from `O2_PASSES`, `SPEED_PASSES`, `NAMED_PASSES`), `PIPELINES` (r0, O0, O1, O2,
  O2+, speed, loops, checks, broken), `optimize(mod, pipelineOrPasses, { trace })` on a clone.
- Forks: `speed.ts`, `speed-inline.ts`, `speed-guards.ts` (inline, thread, copies, guards, subst-mem, identities,
  rotate); `named.ts`, `named-*.ts` (sccp, pe, specialize, promote, webs, bcm, dfe).
- CLI: `-p` takes a pipeline or a comma list of passes (an unknown name exits 2 with the lists), `--passes`,
  `--stages` traces through `compiler(project, pipeline, { trace })`; `--ssa` prints the SSA view, `--regs` the
  allocation (`allocationText` in `backend/index.ts`), `--fn NAME` limits any printout to one function. `scripts/corpus.ts`: `--skip`, pass lists joined
  by `:`, `checkTrees` after each pipeline, image bytes and instructions run per pipeline (`imageAgrees` now counts
  `instructions`).
- Tests: `test/passes.test.ts` (6), the forks' `test/speed.test.ts` (5) and `test/named.test.ts` (9).
- Ticket scripts: `06-pass-effects.ts` (which projects each pass changes; sizes per pipeline),
  `07-workbench-pass-effects.mjs` (the same on the workbench, read-only), the forks' `08-named-passes-sweep.ts`,
  `09-speed-passes-sweep.ts`, `10-speed-pipeline-steps.ts`.

### Why
- One wrapper per body kind keeps each pass a real `tk.pass` (named, described, recorded in the change log by name)
  while still answering "did it change anything", which `--stages` and the pipelines report.
- fold and simplify are rule sets because they are exactly what `tk.rules` is: local patterns over op trees. The
  replacement is built before the matched value, so the trees stay contiguous; what a rewrite leaves unused is swept.
- `ranges` needs a value per *edge* (a branch narrows `i` on one arm only); `tk.std.dataflow` has no edge transfer,
  so the graph it solves has a node per branch arm. That is a view, not a toolkit change.

### What worked
- Each O1/O2 pass alone on 49 projects (all but Candela and chess-search): 3396 cases agree, 4 inconclusive, none
  wrong; O1 and O2 the same (`node --conditions=ctk-source scripts/corpus.ts --pipelines cfg,…,subst,O1,O2 --skip
  candela,chess-search`).
- Which projects each pass changes, against the workbench (`06-pass-effects.ts`, `07-workbench-pass-effects.mjs`):
  fold 15/15, simplify 37/37, constprop 8/8, dce 3/3, licm 11/11, strength 2/2, div-to-shift 12/12 (the workbench
  rejects 6 of its 12 with its meaning contract), lvn 9/7, bce 11/10, cfg 14/29, subst 35/16. The cfg and subst
  differences come from the front ends: the workbench lifts the corpus through its Wasm front end, which expands a
  checked address into a capacity load, a branch over `unreachable`, a shift and an add (more blocks for cfg to
  merge, temporaries read twice that subst leaves); this port lifts the tape, which keeps `caddr`.
- Sizes over the 49 projects: r0 5671 IR values and 16176 image bytes; O1 5239 / 15688; O2 5077 / 15076; O2+
  5051 / 15044; speed 5186 / 14180.
- pe's follow-up chain on bytecode-vm (pe cfg promote webs, speed, webs, subst ×4, dce cfg): `runVm__entry_0` and
  `runVm__entry_34` end with 3 blocks each, as the workbench's notes expect; trees, meaning and image all hold.
- `npm test`: 33 tests pass in 7.1 s; the root `npm test` runs the toolkit's and this app's.
- `npm run test:corpus` (r0, O2, speed on all 51 projects): every project ok in 2 min 20 s; Candela 124.5 s,
  chess-search 7.1 s. r0: 18575 cases agree, 105 inconclusive, of 18680; O2: 18576 / 104; speed: 18576 / 104;
  none wrong. Each pipeline's program also agrees with r0 by the evaluator (programAgrees) and keeps the trees.

### What didn't work
- `scripts/corpus.ts --pipelines cfg,…`: `cfg: Cannot read properties of null (reading 'forEach')` on most projects —
  `ret` and `trap` have `targets === null`, not `[]`. Fixed with `t.targets ?? []` (cfg and licm).
- The same run: `strength: dataflow: no fixpoint after 100000 visits (is transfer monotone? does the lattice need
  widen?)` on lz-roundtrip, regex-nfa, sha-chacha, sort. My widen widened the *new* join from the predecessors
  against the old value, so a head's interval could shrink and grow again. Fixed: widen `join(old, new)`.
- `npm run test:corpus`: `FAIL candela … speed: dataflow: no fixpoint after 100000 visits`. After two levels of
  inlining, `tracePath` has 797 nodes and 1324 locals; threshold widening (31 steps per bound) multiplies across
  nested loops. Fixed: after twelve visits of a head, a growing bound goes straight to the limit; `tracePath` then
  settles in 17779 visits.
- On the same function constprop took 14.7 s: `reaching` kept a copy of the whole reaching set (one entry per local
  and more) per statement. Queries now walk back in the block to the last `set` of the local, else read the block's
  entry definitions grouped by local; `ranges` computes the per-statement environments of a block only when a query
  needs them, and its transfer copies the map once per visit. constprop 5.96 s, strength 4.55 s, bce 3.99 s on the
  inlined Candela.
- `test/passes.test.ts`: `Error: no pipeline "broken"; pipelines: r0, O0, O1, O2, O2+, speed, loops, checks` (added
  `broken`), and `actual: [ 0, 0 ], expected: [ 0, 9 ]` (the test picked the entry block, which also sets `i`; it now
  takes the loop test's arm).

### What I learned
- `replaceWith` erases the value but not its operands; a rewrite that drops an operand tree leaves it dangling until a
  sweep. A tree that may trap or call must never be dropped that way (the `pure` conditions of `mul-0`, `and-0`).
- `moveTo(block)` puts a value before the block's terminator, or last when there is none: merging a block is erasing
  the jump and moving every value of the successor in order.

### What was tricky to build
- lvn: after `first` and `v` are replaced by reads of the new local, the statement holding `first` no longer contains
  its tree, so the tree moves in front of that statement's (new) first value and the `set` goes between.
- licm in nested loops: loops run outermost first, so a preheader made for an inner loop never lies inside a loop
  still to be processed (whose stale body list would miss its new `set`), and `assigned` is recomputed per loop.

### What warrants a second pair of eyes
- bce has two additions of this port: a checked address `caddr buf, i` under a proving branch becomes
  `buf + (i << 1)`, and a check against a constant (a frame array's) goes when ranges alone prove `0 <= i < N`.
- The by-name `specialize` and `pe` take their bindings from the project's inputs for functions no other function
  calls (see log/03): sound only for a host that calls those entries with the project's inputs.

### What should be done in the future
- `reaching` still solves over sets holding a definition per local; a bit-vector lattice would make constprop on very
  large functions cheap.

### Code review instructions
- `src/passes/analyses.ts`, `pass.ts`, `basic.ts`, `pipelines.ts`; `npm test`; `npm run typed -- corpus/strength -p O2
  --stages`; `npm run test:corpus`.

### Technical details
- Widening: thresholds 0, ±2^k (k < 31), the limits; from the 4th visit of a head (workbench: widenAfter 3) through
  the thresholds, from the 13th straight to the limits.

## Step 5: The whole corpus under every pipeline; the CLI's checks cover the meaning; passes declare their analyses

The brief's fifth step: the whole corpus, chess-search and Candela included, under every pipeline, with the image's
results equal to the evaluator's for each project × pipeline. Step 4's `npm run test:corpus` already covered r0, O2
and speed; this step adds O1, O2+, loops and checks over all 51 projects, makes `--check` test the meaning as well as
the image, and gives the passes that read analyses a real `.needs`.

### Evidence and commits
- `node --conditions=ctk-source scripts/corpus.ts --pipelines O1,O2+,loops,checks` (all 51 projects): every project
  ok; candela 108.9 s, chess-search 7.0 s. O1: 18576 cases agree, 104 inconclusive, of 18680, 201360 image bytes,
  10665572 instructions run; O2+: 18576 / 104, 198980 bytes, 10487002 instructions; loops: 18575 / 105, 214088 bytes;
  checks: 18575 / 105, 231160 bytes. With Step 4's r0, O2 and speed, all nine pipelines' images agree on all
  projects (r0 has no meaning check: it is the reference).
- `--check` now prints `meaning (P)` (programAgrees against r0) and `image (P)`; the failure count is
  `cases - agree - inconclusive` (the list keeps five). `typed corpus/wrong-shift -p broken --check`: `meaning
  (broken): 53 agree, 0 inconclusive, 27 failures of 80`, and the image of the broken program agrees with it (80 of
  80), which is the point: the image check alone cannot see a wrong pass.
- CLI: `--tape` (the front end's stack code), `--run` takes buffers as `[1,2,3]` (placed with `Memory.buffer`), `-o`
  creates the directory, the usage line lists every option.
- `fnPass(name, about, body, needs)`: `dce`, `constprop`, `strength`, `bce` and `subst` declare their analyses with
  `tk.pass(…).needs({ … })` and receive them as the body's last argument, instead of calling `f.get(…)`.
- `npm test`: 33 pass in 3.8 s.
- Commit (code): b8e3ff1 — "CTK-005: apps/typed CLI checks the meaning, --tape, buffer arguments; passes declare analyses with .needs"

### Noteworthy decisions or failures
- `typed corpus/wrong-shift -p broken --check` first printed `check (broken): 80 agree, 0 inconclusive, 0 failures of
  80`: `--check` compared the image with the evaluator of the *optimized* program only. It now also runs the meaning
  check; the first version of that printed `5 failures of 80` beside `53 agree` (the failure list is capped at five).

### Remaining requirements and next action
- The showcase README (Step 6), then the final report.

## Step 6: The showcase README, its outputs regenerated by a script

The coordinator added a requirement mid-task: a showcase README for `apps/typed`, written once the compiler works end
to end, as its own commit. I wrote `apps/typed/README.md` in the textbook style the coordinator asked for (no
analogies, prose that says why, real code and real output, a mermaid diagram of the pipeline), and a numbered script,
`scripts/11-readme-blocks.mjs`, that fills every output and code block of the README from a real run or a real file,
and with `--check` fails when a block is stale. The README follows one function, `smooth` from
`corpus/start-here`, through the tape, the r0 IR, the SSA view, O2's passes, speed, selection, allocation, the
listing, the image and the checks.

### Prompt Context
**User prompt (verbatim):** "4for each, also make a really nice ReADME to showcase the framework and the language and the way its compiller works" (relayed by the coordinator; "for each" means each of the three compilers)
**Assistant interpretation:** One README per app; for Typed: what the language is, how each stage of the compiler
works on a real example, and which toolkit features each stage uses, with every shown output real.
**Inferred user intent:** The apps are the toolkit's showcase; a reader should learn the toolkit by seeing a real
compiler built on it, and trust what they read because it is regenerated output.
**Commit (code):** (this step's commit) — "CTK-005: apps/typed showcase README, its blocks regenerated by script 11; examples/type-error"

### What I did
- `apps/typed/README.md`: an opening with `gcd` (the source, the O2 listing, `--run gcd 48 18`), the language (type
  table, records, enums, `match`, buffers, frame arrays, value records, `u32`, distinct types, conversions, projects,
  a positioned error, a grammar summary), "How the compiler works" (mermaid, the stage graph, then `smooth` at every
  stage with excerpts of `ir.ts`, `basic.ts` rules and `dce` with `.needs`, `analyses.ts` liveness, `select.ts`,
  `image.ts` relax), a toolkit-feature table and where the toolkit did not fit, checking, running, the source layout
  and the relation to the workbench.
- `apps/typed/examples/type-error/`: two files, the second passes an `i32` where `scale` wants an `f32`;
  `typed examples/type-error` prints `mix.typed:3:22: expected f32, got i32`.
- `scripts/11-readme-blocks.mjs <apps/typed> [--check] [--quick]`: markers `<!-- run: ARGS | FILTER… -->` (the CLI),
  `<!-- sh: CMD | FILTER… -->` (a shell command; `slow sh` is skipped by `--quick`), `<!-- code: FILE /REGEX/ N -->`;
  filters `lines A-B`, `from REGEX N`, `grep REGEX`, `drop REGEX`.

### Why
- Output pasted by hand goes stale with the next pass change; a block the script owns is either current or fails
  `--check`.

### What worked
- The full regeneration and `--check --quick` (see Technical details).

### What didn't work
- My first filter was `grep -A 20 'b3:'`: the generator has no `-A`; I added the `from REGEX N` filter instead.
- `-o` prints its "wrote …" line on stderr, and the first generator captured stdout only, so the block was empty; it
  now runs through `spawnSync` and shows stdout and stderr.
- The `-o` block first wrote under `/tmp`; it now writes `dist/start-here.bin` (`dist/` is ignored), and the CLI
  creates the directory.
- Line ranges I guessed for `peak` after O2 and for `smooth` after speed showed the wrong blocks; they became `from`
  filters (`from after O2 99 | from ^  b3: 9`).
- I first wrote that a pass removes `gcd`'s zero check before `rem`. The listing shows it does not (the check is part
  of `rem` in the IR and only emission expands it); the paragraph now says so.
- My first text said the lifter introduces `t5`, `t6` and `t7`. The tape (`--tape`) shows `local.set 5` before
  `text.checked_address 0 5`: `t5` is the front end's; the lifter's are `t6` (a load saved before the call),
  `t7` and `t8` (call results; `lift.ts` keeps a single-result call in a temporary). The bullet now says so.
- The slow corpus block first showed one line: its marker was `grep -E 'candela|chess|^(r0|O2|speed):'`, and the
  generator takes everything after `grep ` as the regex, quotes included, so only `chess` matched. The marker is now
  `grep candela|chess|^(r0|O2|speed):`.
- The generator reads the README at the start and writes it whole at the end, so edits made to the README during the
  2.5-minute full run are lost; I kept my second-pass edits in a scratch script and applied them after the run.

### What I learned
- Filters are split on ` | `, so a `sh:` command cannot contain a shell pipe with spaces around it; regexes in
  filters are unquoted.

### What was tricky to build
- Choosing a function that shows every stage doing something: `smooth` calls functions of the other file (inline),
  has a loop-invariant call (licm after inlining), a checked load and a loop test (rotate); `peak` in the same project
  shows bce, because it loops to `samples.length`.

### What warrants a second pair of eyes
- The language table first left out `u32`, distinct types, `f32(n)`/`i32(x)`, `Math.copysign`, `bitsOf` and
  `fromBits`; I added them after reading `parser.ts` (FLOAT_MATH, the `type … = distinct i32` declaration).
- The claims in prose next to the blocks (what simplify, subst, licm and rotate did) are checked by reading the
  regenerated blocks, not by the script.

### What should be done in the future
- N/A

### Code review instructions
- Read `apps/typed/README.md`; run `node ttmp/2026/12/05/CTK-005--*/scripts/11-readme-blocks.mjs apps/typed --check
  --quick` (seconds) or without `--quick` (2.5 minutes, the corpus run included).

### Technical details
- `node scripts/11-readme-blocks.mjs apps/typed` (full, the corpus run included): `1 blocks rewritten`, exit 0; the
  corpus block reads `ok   candela          332 fns  121.3 s`, `ok   chess-search     50 fns  7.5 s`, and
  `r0: 51 projects, 18575 cases agree, 105 inconclusive, of 18680; 232968 image bytes, 11055555 instructions run`,
  `O2: … 18576 cases agree, 104 inconclusive, of 18680; 199340 image bytes, 10497692 instructions run`,
  `speed: … 18576 cases agree, 104 inconclusive, of 18680; 350704 image bytes, 7988972 instructions run`.
- `node scripts/11-readme-blocks.mjs apps/typed --check --quick`: `every block is current`.
- `npm test --workspace apps/typed`: 33 pass, 0 fail, 5.96 s.
