---
Title: 'Diary: named passes'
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
LastUpdated: 2026-12-05T19:35:09.162740538-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: named passes

The fork of the main agent that ports the passes which run by name, outside the pipelines (`sccp`, `pe`,
`specialize`, `promote`, `webs`, `bcm`, `dfe`), into `apps/typed/src/passes/named.ts` and `named-*.ts`. Ownership:
those files, `apps/typed/test/named.test.ts` and this diary; nothing else. No commits (the parent integrates).

## Step 1: Survey of the workbench's named passes, and where bindings come from

I read the workbench sources (read-only, `/tmp/claude-1000/s/143966256292/scratchpad/wb-main/src/typed/`): `sccp.ts`
(246 lines), `pe.ts` (369), `specialize.ts` (278), `promote.ts` (100), `webs.ts` (80), and in `passes.ts` the `bcm`
pass (lines ~757-910) and `dfe` (~944-1020). Four of them port directly onto a function or the module; three need a
decision because the workbench gives them parameters that a pass run by name (`optimize(mod, ['pe'])`) does not have.

### Prompt Context
**User prompt (verbatim):** see log/01 Step 1.
**Assistant interpretation:** The parent's directive to this fork: port sccp, pe, specialize, promote, webs, bcm and dfe
onto the toolkit `typed` IR as `NAMED_PASSES`, each checked alone on r0 against the evaluator and the image.
**Inferred user intent:** Every pass name the workbench registers runs in the port too, with its meaning kept.
**Commit (code):** N/A (the parent commits).

### What I did
- Read the seven passes and what they import (`bufferLoad`, `bufferPromiseBroken`, `frameRooted`, `bindingTimes`,
  `kindOf`, `staticValue` from specialize.ts/pe.ts; the flat lattice and `solveFor` in sccp.ts).
- Read the workbench's `tests/typed/pe.test.mjs` to see how `pe` is driven: a `typed.bindings` artifact made from the
  bytecode VM's `project.json` (`code` cells, `entry` 0 or 34), `Program.specialize(bindings)` restricting the
  contract, then `pe`, then `RESIDUAL_PIPELINE`.
- Surveyed which corpus `project.json` inputs pin a parameter: cells (bytecode-vm `runVm.code`, chess-search boards,
  f32-dsp twiddles/coefficients, lz-roundtrip `decompress.packed`, sha-chacha `roundK`), strings (regex-nfa pattern,
  strings `vowels.s`), single numbers (chess-search `budget`, `chessPerft.depth`, lz-roundtrip `packedLen`), and
  `oneOf` sets (bytecode-vm `entry`, chess-search `depth`, f32-dsp `fft.n`, sha-chacha `rotr.n`/`rotl.n`).

### Why
`specialize` and `pe` take `params.bindings` (an artifact) and `dfe` takes `params.roots`; the port's pass interface is
`apply(mod)` only. The facts must therefore come from the module.

### What worked
N/A (survey).

### What didn't work
N/A.

### What I learned
- `casesFrom` draws every case of a function from `mod.meta.inputs[fn]`, so a pinned input holds on every checked case:
  the project's inputs already are the contract the workbench's `Program.assume` states.
- `programAgrees` skips functions the optimized module no longer has (dfe), and compares only guest memory (frame
  arrays live above it), so promote is checkable.

### What was tricky to build
Deciding the source of bindings. Decision: `mod.meta.bindings` when a host sets it (the workbench's artifact, as a
list of `{fn, param, value | cells}`), otherwise bindings derived from the project's inputs, and only for a function no
function of the program calls (the host is its only caller, and the host calls it with those inputs). A `oneOf` set is
polyvariant: one specialized copy per value, which the original calls when the parameter equals that value (a guarded
dispatch, so it holds for any argument). `dfe` reads `mod.meta.entries` (no entries: no change).

### What warrants a second pair of eyes
The input-derived contract: it is the same contract the checks use, but a host that calls an entry with other
arguments than the project's inputs would see a different result after `specialize`/`pe` (buffer and single-number
bindings are unguarded, exactly as in the workbench).

### What should be done in the future
N/A yet.

### Code review instructions
N/A yet.

### Technical details
Workbench `pe` budget: the residual statement count may not exceed the function's statement count (the bytecode VM
needs 42 and 40 of runVm's 123).

## Step 2: The seven passes on the toolkit IR

I wrote the passes in seven files: `named.ts` (the registry and `dfe`), `named-sccp.ts`, `named-frame.ts` (promote,
webs), `named-bcm.ts`, `named-spec.ts` (bindings, the buffer helpers, `specialize`, the oneOf variants), `named-pe.ts`
(binding times and the residual builder) and `named-util.ts` (helpers they share). Every pass is a `fnPass` or a
`modulePass` from pass.ts; the analyses are analyses.ts's (`ssa`, `reaching`, `liveness`) and `tk.std.loops`.

### Prompt Context
**User prompt (verbatim):** see log/01 Step 1.
**Assistant interpretation:** Implement the seven passes and export `NAMED_PASSES`; edit only my own files.
**Inferred user intent:** The by-name passes run in the port with their meaning kept.
**Commit (code):** N/A (the parent commits).

### What I did
- `sccp`: Wegman-Zadeck on the SSA view. The lattice is flat (absent: not yet seen; a number; `varies`), and the edge
  flags are a map from block to its executable successors. The fixpoint is a chaotic iteration in reverse postorder
  over the executable blocks until nothing changes (the workbench's `solveFor` gives the same least fixpoint).
  Operators are evaluated by their ops' eval lambdas (`evalOp`); an operator that traps there varies. Then every
  `get` in an executable block whose name is constant becomes `const`, or `fconst` for an f32 local.
- `promote` and `webs`: line-for-line ports, on toolkit values (`replaceWith`, `setAttr('local')`, `freshLocal`).
- `bcm`: a line-for-line port. Sites are keyed by values rather than store ids; the rewrites are `replaceWith`
  trees built before the old `caddr`.
- `dfe`: a module pass. It finds what the entries reach in the call graph and removes the rest with
  `mod.remove(name)`. Without `mod.meta.entries` it changes nothing.
- `specialize`: `bindingsFor` (see Step 1), then `specializeFn`, which is the workbench body with three forms: a
  parameter value, buffer cells, and a record field. For each oneOf input, `makeVariants` copies the function
  (`cloneFn`, which rebuilds it through `mod.fn` with a copy of the meta) for each combination. It records each copy's
  facts in `fn.meta.bindings` and its inputs in `mod.meta.inputs`. It then adds the dispatch blocks
  (`dispatch<k>`/`call<k>`) before the old entry.
- `pe`: the workbench body. It builds the residual as plain trees first (`Node`/`RBlock`), so a refusal (the budget,
  an irreducible cycle, a broken buffer promise) changes nothing. `replaceBody` then adds the blocks, makes the old
  entry jump to the start, and prunes the old blocks. A rebuilt function is marked `meta.residual` and is not rebuilt
  again.

### Why
I kept the workbench's algorithms where the IR allows, so its measured numbers can be compared (Step 4).

### What worked
`pe` on the bytecode VM gives the workbench's numbers on the first run (Step 4).

### What didn't work
- The first type check of my files:
  `npx tsc -p tsconfig.json 2>&1 | grep -E "named|^error"` reported
  `src/passes/named-pe.ts(235,20): error TS18047: 's.targets' is possibly 'null'.` (four in named-pe.ts, four in
  named-sccp.ts). A terminator's `targets` is typed nullable. Fixed with `s.targets!`.
- The first `pe` sweep made oneOf variants of `chessSearch` (depth 1, 2, 3) and `fft` (n 8, 16) that pe then refused
  (`chessMake stores outside its frame arrays; the buffer binding cannot hold`). The program still agreed with r0, but
  the copies were code for nothing. Now `pe` makes a variant only when a dry run of `peFn` on the original function,
  with the combination bound, succeeds (`opts.dryRun`). After that, chess-search and f32-dsp are unchanged by `pe`.

### What I learned
The workbench's `promote` turns *every* `store` of a qualifying function into a `set` of a frame cell, including a
store to a buffer, whose address has no `aaddr`. `ok()` lets that store through, and the cell index is then computed
from a non-`aaddr` value. In the workbench the meaning check would reject such a revision. The port only converts
stores whose address is an `aaddr` (recorded in named-frame.ts).

### What was tricky to build
The dispatch had to keep the tree invariants: each dispatch block builds its own `get`s, the `eq`/`and` condition and a
`call` with one use each. A void function's call is an `eval` followed by `ret const 0`, as the lifter returns from
void functions. A function that returns a value record gets no variants, because a dispatch would have to pass its
leaves on.

### What warrants a second pair of eyes
- Bindings derived from the inputs (Step 1).
- `bcm`'s `unchecked` sites drop a check that the group's first two sites cover. The workbench argues this: only where
  the program traps moves, never whether it traps. `agrees` treats any trap as the same.

### What should be done in the future
Move the helpers in named-util.ts that other passes may need into a shared module (see the report).

### Code review instructions
Start at `apps/typed/src/passes/named.ts`. Then read named-spec.ts (the bindings contract) and named-pe.ts.

### Technical details
Variant names are `<fn>__<param>_<value>` (`m` for a minus sign), e.g. `runVm__entry_34`. At most 8 combinations
(`MAX_VARIANTS`).

## Step 3: Each pass alone on every non-Candela project

Script `scripts/08-named-passes-sweep.ts` (first numbered 06, renumbered because the parent's `06-pass-effects.ts`
and `07-workbench-pass-effects.mjs` appeared meanwhile) runs each pass, or a chain `a:b:c`, on r0 of every project
except Candela. For each run it checks the trees, `programAgrees(r0, after)` and `imageAgrees(after, image)`.

### Evidence and commits
`cd apps/typed && node --conditions=ctk-source ../../ttmp/2026/12/05/CTK-005--*/scripts/08-named-passes-sweep.ts --passes sccp,pe,specialize,promote,webs,bcm,dfe,pe:promote,pe:promote:webs,specialize:pe,sccp:bcm`
gave `no failures` in 65 s. Projects changed by each pass:

| pass | projects changed |
|---|---|
| sccp | 15 (blend, chess-search, constants, dead-code, div-checks, first-steps, fixed-point, fragments, orders, params-demo, ramp, regex-nfa, sha-chacha, strength, ui-gallery) |
| pe | 1 (bytecode-vm) |
| specialize | 5 (bytecode-vm, chess-search, f32-dsp, regex-nfa, strings) |
| promote | 0 on r0; bytecode-vm after pe |
| webs | 41 |
| bcm | 10 (bounds-lab, bytecode-vm, chess-search, f32-dsp, heat-lab, histogram, lz-roundtrip, regex-nfa, sha-chacha, sort) |
| dfe | 0 (every function of regex-nfa, sha-chacha and chess-search is reachable from its entries) |

pe on bytecode-vm: `runVm__entry_0 20 variants, 42/123 statements`, `runVm__entry_34 18 variants, 40/123 statements`.
These are the workbench's measured values (`tests/typed/pe.test.mjs`: variants 20 and 18; "the bytecode VM's fixtures
need 42 and 40 of runVm's 123 statements"). `runVm` itself, with only the code bound, `needs more than 127 residual
statements` (123 plus the 4 dispatch statements) and stays as it was behind the dispatch.

### Noteworthy decisions or failures
promote and dfe change nothing on r0, as in the workbench: promote needs constant frame addresses, which pe leaves,
and dfe needs a function the entries do not reach. The tests exercise them through `pe → promote` and through
call-chain with its entries narrowed to `g`.

### Remaining requirements and next action
The tests (Step 4).

## Step 4: test/named.test.ts

Nine tests, 1.7 s: the registry's names; then each pass on the projects that exercise it, with the trees, the program
against r0 and the image against the evaluator. They also pin these facts:

- sccp: a source case where a branch on a constant makes the taken arm's phi constant;
- pe: the workbench's numbers (20/42, 18/40), a residual with no `load16u`/`caddr`, and a second pe that changes
  nothing; pe on f32-dsp refuses with no variant;
- specialize: the dispatch; a function that another function calls keeps its parameter reads;
- promote after pe: the residuals lose their frame area, and the general VM keeps its 32 bytes;
- webs: at least five `frame0` webs in the residual;
- bcm: fewer `caddr`s on histogram, sort and bounds-lab;
- dfe: no entries means no change; `call-chain` with entries `['g']` keeps g and h.

### Evidence and commits
- `node --conditions=ctk-source --test test/named.test.ts`: `tests 9 … pass 9 fail 0`, duration_ms 1664.
- `node --conditions=ctk-source --test test/*.test.ts` (with the parent's and the speed fork's tests as they are on
  disk): `tests 33 pass 33 fail 0`.
- `npx tsc -p tsconfig.json`: exit 0, the whole app.

### Noteworthy decisions or failures
None failed on the first run of the test file.

### Remaining requirements and next action
Report to the parent: no commits from this fork.
