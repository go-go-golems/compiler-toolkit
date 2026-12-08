---
Title: 'Port plan: Typed on the toolkit'
Ticket: CTK-005
Status: active
Topics:
    - compiler
    - typescript
    - rv32
DocType: design
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-05T18:59:56.111099-05:00
WhatFor: ""
WhenToUse: ""
---

# Port plan: Typed on the toolkit

The compiler workbench's Typed compiler (`src/typed/`, about 28,000 lines, at workbench `origin/main` 49c5da5) is
rewritten as `apps/typed` (`@go-go-golems/ctk-typed`) on `@go-go-golems/compiler-toolkit`. This note records what the
survey found and the shape the port takes.

## What the workbench's compiler is

| Part | Workbench files | What it does |
|---|---|---|
| front end | `vendor/ds-js-os/compiler/typed/typed-wasm.js` (lexer, declarations, parser and checker), `tape.js` | Typed source to a *tape* per function: Wasm-style stack code with structured control, plus pseudo-ops for checked text addresses and frame arrays. One pass, no syntax tree. |
| lifting | `lift.ts`, `project.ts` | tape to `typed.blocks`: a CFG of statements (`set`, `store`, `eval`, `zero`, `br`, `br_if`, `return`, `trap`) over value trees, with locals (not SSA); projects concatenate their files and keep a file map |
| meaning | `evaluate.ts`, `f32.ts`, `stdlib/num/binary32.ts` | the interpreter (statements over trees, guest memory images, frame arrays), case generation (xorshift32), `agrees` |
| analyses | `analyses.ts`, `ssa.ts` | cfg, dominators, loops, liveness, reaching definitions, ranges (intervals with widening), an SSA view (Cytron) |
| passes | `passes.ts`, `rules/*`, `sccp.ts`, `inline.ts`, `rotate.ts`, `promote.ts`, `pe.ts`, `specialize.ts`, `webs.ts`, `guards.ts` | fold, simplify (rule table), constprop, dce, cfg, licm, lvn, strength, bce, subst, subst-mem, thread, copies, guards, identities (rule table), rotate, inline, dfe, bcm, webs, promote, sccp, pe, specialize; eqsat (`egraph.ts`, `eqsat.ts`) |
| pipelines | `PIPELINES` in `passes.ts` | O0 (r0), O1, O2, O2+, speed, loops, checks, and the `+egraph` variants |
| backend | `backend/*.ts` | selection by tiling value trees onto virtual registers, copy coalescing, linear scan, frames and spills, block layout by static frequencies, branch relaxation, RV32IMF encoding, the image |
| emulator | `vendor/ds-js-os/bench/host/rv32-interp.js`, `ilp32f.ts` | RV32IMF with calling-convention checks; host calls under ilp32f |

The pipelines asked for:

- `O2` = cfg fold simplify constprop fold simplify dce cfg licm lvn strength bce subst subst dce cfg
- `speed` = inline inline cfg thread fold simplify constprop copies fold simplify dce cfg licm lvn strength thread
  guards bce subst-mem subst-mem dce cfg subst-mem identities rotate cfg

`eqsat` appears only in `O2+egraph` and `speed+egraph`, not in `O2` or `speed`: equality saturation is left out.
`sccp`, `pe`, `specialize`, `promote`, `webs`, `bcm` and `dfe` are in no pipeline; the workbench runs them by name
(`Program.apply`, `Program.specialize`) and so does the port (the CLI's `--passes`).

`guards.ts` is on the list of checking machinery to leave out, but its three analyses are what the `speed` passes
`thread`, `copies` and `guards` run on; they are optimizations, so they are ported. Everything else on that list
(certificates and evidence, `rules/evidence*`, `rules/verify.ts`, `mutate.ts`, `cases-strong.ts`, `edit-classes.ts`,
`facts-check.ts`, `missed.ts`, `meaning-exec.ts`, `parallel/`, `backend/select-check.ts`, `backend/symbolic.ts`,
`backend/equations.ts`, `backend/steps.ts`, `backend/chain.ts`, `attribute.ts`, `parts.ts`, `tx.ts`, `builder.ts`) is
the framework or checks, and is not ported.

## The shape of the port

```
source files ──front end──▶ tape ──lift──▶ typed (toolkit IR, locals, value trees)
   ──passes / pipelines (tk.pass, tk.rules, tk.seq)──▶ typed
   ──select (tk.lower, SSA from the ssa analysis)──▶ rv32 (toolkit machine IR, SSA, block parameters)
   ──regalloc (linear scan, fills tk.regs)──▶ emit (frames, spills, edge moves, layout) ──encode──▶ image
   ──emulator──▶ results, compared with the evaluator
```

1. **Front end.** The ds-js-os front end is ported to TypeScript nearly line for line, still writing the tape: its
   checks and error positions are the language's definition, and keeping its output keeps the lifter's input. The
   lifter builds the `typed` IR with the toolkit's builder. The Wasm backend and the P4-only paths (the lexical index of
   the C scanner, the async rewrite that is never loaded in the workbench) are not ported.
2. **The `typed` IR** is `tk.ir('typed').use(tk.frag.edges)`: blocks with edges (no block parameters), so the `cfg`
   pass can redirect branches with `setEdge`; statements are ops without a result (`set`, `store`, `zero`, `eval`);
   value trees are values whose one use is their parent, placed in the block before their statement. Each op has an
   `eval` lambda, so `module.run` is the evaluator; calls, locals and memory live in the run's context.
3. **Analyses** use `tk.std.dominators`, `tk.std.loops` and `tk.std.dataflow` (liveness, reaching definitions, ranges);
   the SSA view is an analysis built on the toolkit's dominators.
4. **Passes** are `tk.pass` objects; `simplify` and `identities` are `tk.rules` rule sets driven by
   `tk.pass(...).rules(...)`; pipelines are `tk.seq` of passes.
5. **Backend.** `rv32` is `tk.ir('rv32').use(tk.frag.edges, tk.frag.machine)`: SSA values are virtual registers, block
   parameters are the phis, every op has an `asm` template and an `eval` lambda (so the selected code runs with
   `module.run`, as the workbench's `mach-interp` did). Selection is `tk.lower(typed, rv32)`; a comparison feeding a
   branch is fused into it; a constant used as an immediate leaves an unused `li` that `tk.std.dce` removes. The
   register allocator is a linear scan over the SSA intervals with phi coalescing; it fills `tk.regs`, so
   `tk.std.asm` prints the allocated code. Emission (frames, spill code, parallel moves on edges, layout by static
   frequency, branch relaxation) and the encoder are plain code over the allocated module.
6. **The compiler** is a `tk.graph` stage graph: `sources → tape → typed@r0 → typed@pipeline → rv32 → alloc → image`.
7. **Emulator**: `rv32-interp.js` ported to TypeScript, with its calling-convention checks.

## Order of work (each step a commit)

1. Survey and this plan.
2. Front end, lifting and the evaluator; the corpus compiles and the evaluator agrees with the workbench's evaluator.
3. Backend at `r0`: small corpus projects compiled to images, run on the emulator, equal to the evaluator.
4. The optimizer: analyses, passes, `O2` and `speed`.
5. The whole corpus (chess-search, Candela included), every pipeline, emulator equal to evaluator.

## Tests

- `npm test` in `apps/typed`: type check, then `node --test` on a fast subset (unit tests, a handful of projects
  through every pipeline).
- `npm run test:corpus`: every corpus project through `r0`, `O2` and `speed`, the image on the emulator against the
  evaluator on generated cases; the larger programs (chess-search, Candela) with their own cases.
