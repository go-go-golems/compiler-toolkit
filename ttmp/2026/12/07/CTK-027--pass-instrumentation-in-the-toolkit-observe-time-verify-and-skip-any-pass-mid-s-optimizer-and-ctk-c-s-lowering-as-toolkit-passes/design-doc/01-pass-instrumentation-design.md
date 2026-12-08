---
Title: 'Pass instrumentation: design'
Ticket: CTK-027
Status: active
Topics:
    - toolkit
    - passes
    - instrumentation
    - provenance
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - packages/toolkit/src/context.ts
    - packages/toolkit/src/pass.ts
    - packages/mid/src/opt/pipeline.ts
    - packages/mid/src/opt/util.ts
    - apps/c/src/index.ts
    - apps/c/src/lower/lower.ts
    - packages/backend/src/compile.ts
ExternalSources: []
Summary: "A toolkit-level hook around every pass (observe, time, verify, skip), and mid's optimizer and ctk-c's lowering run as toolkit passes so provenance and instrumentation see them; replaces optimizeMid's skip/functions/observe options"
LastUpdated: 2026-12-07T12:29:44.523474042-05:00
WhatFor: ""
WhenToUse: ""
---

# Pass instrumentation: design

## Executive Summary

The toolkit gets **one hook around every pass**: `tk.instrument(...)`, scoped like the actor context. It lets a tool
observe, time, verify or skip any pass, rule set or lowering without the pass knowing. Every compiler built on the toolkit
then gets pass tracing, `-time-passes`, verify-after-each-pass and bisection for free: ctk-c, the Wasm front end,
Typed, Q1, Tix, the Game Boy compiler. That serves the project's goal of making it easy to iterate on optimizations,
IRs and compiler architectures.

For the hook to see anything in ctk-c, **mid's optimizer and ctk-c's lowering must run as toolkit passes**. Today they
are plain functions. The same change fixes provenance, which currently credits every optimizer change to "user".

## Problem Statement

The user's request (2026-12-07), after asking how the workbench's tracing works: "could we do like a middleware
pattern? or would that just be muddying the waters", then "ok, add a new ticket for instrumentation".

**1. Hooks are threaded by hand.** To trace passes, CTK-026 (the workbench) added an `observe` callback to each place
that runs passes:
- `OptOptions.observe(pass, fn)` in `packages/mid/src/opt/pipeline.ts`, wrapped around each pass call;
- `CompileOptions.observe(stage, …)` in `apps/c/src/index.ts`;
- `observe(stage, module)` in packages/backend's `compileMid` and `compileRv32Mid`;
- `EmitOptions.observe` in the Wasm emitter.

`optimizeMid` also has two older ad-hoc hooks of the same kind: `skip` (don't run these passes) and
`functions: [lo, hi]` (run function passes only on these functions, to bisect a miscompile). That makes three options
for one idea, "around running pass P on target T", and a new compiler on the toolkit would have to thread them again.

**2. Provenance doesn't see mid's passes.** The toolkit records the running actor for every IR change: passes,
rules and lowerings run inside `withBy(name, …)` (`packages/toolkit/src/context.ts`). mid's optimizer passes
(`gvnFunction`, `licmFunction`, `inlineCalls`, `promoteFunction`, …) and ctk-c's lowering never enter `withBy`.
**Measured** on 2026-12-07 at CTK-026's tree, with a small loop that ctk-c inlines into `main` and optimizes at `-O2`:
the histories of `main`'s mid values name `created by user` 16 times, `user` 5 times and `created by build` twice. No
entry names `inline`, `gvn`, `licm`, or the lowering. So `v.history()` and `v.trace()`, and the workbench's lineage
view, can't say which pass made a value.

## Proposed Solution

### 1. `tk.instrument`

```ts
interface Instrument {
  /** before a pass, rule set or lowering runs on a target; return false to skip it (bisection, `skip`) */
  before?(e: PassEvent): boolean | void;
  /** after it ran: whether it changed anything, its time */
  after?(e: PassEvent & { changed: boolean; ms: number }): void;
}
interface PassEvent { name: string; kind: 'pass' | 'rules' | 'lowering' | 'module'; target: Fn | Module; depth: number }

tk.instrument(inst: Instrument, f: () => T): T   // scoped, nests, like withBy
```

- **The contract is observation-only.** An instrument may read the IR, time, count, verify, or skip a pass. It must
  never change the IR. This is what keeps it from muddying the pipeline: what runs is still the pipeline you read,
  minus the passes an instrument skipped. A test runs pipelines with every built-in instrument on and requires
  identical output.
- **The precedent** is LLVM's PassInstrumentation: before and after callbacks, with skipping. `-print-after-all`,
  `-time-passes`, `-verify-each` and `opt-bisect-limit` are all built on it.
- **Where it hooks:** where the toolkit already pushes the actor, in `Pass.applyTo`, rule application, lowerings and
  `tk.seq`/`tk.fixpoint`. There is one call site to instrument, not one per compiler.
- **"Changed":** a pass's result where it returns one. Otherwise the toolkit can tell cheaply from its own mutation
  journal: a counter of history entries recorded under that actor.

### 2. Built-in instruments (`tk.instruments`)

- `trace({ fns, print })`: snapshot the IR of selected functions after each pass. This replaces the workbench's
  `observe`.
- `time()`: per-pass time and call counts, like `-time-passes`.
- `verify(check)`: run a verifier (e.g. `verifySSA`, `verifyMid`) after every pass and name the pass that broke it.
- `skip(names)`: replaces `OptOptions.skip`.
- `only(fnRange)`: function passes only on functions [lo, hi). Replaces `OptOptions.functions`.
- `fuel(n)`: allow only the first n pass applications that change something, then skip the rest. This bisects a
  miscompile to one transformation, like `opt-bisect-limit`.

### 3. mid's optimizer and ctk-c's lowering as toolkit passes

- **`optimizeMid` as a toolkit pipeline:** each pass (`simplify`, `inline`, `tre`, `gvn`, `licm`, `idiom`, `promote`,
  `unswitch`, `sr`, dead functions) wrapped as `tk.pass(name).run(...)` or `.module(...)`, so each runs under its
  name.
  - The pipeline's shape stays the same: the order, the conditional reruns (`licm` then `gvn` if it changed), the
    per-function loop.
  - If `tk.seq` can't express "rerun X if Y changed", add a small combinator (`tk.ifChanged(y, x)`) rather than
    leaving the pipeline outside the toolkit.
- **ctk-c's lowering** runs as a toolkit lowering, or at least under `withBy('lower', …)`, so values are created by
  `lower`.
- **The backends' stages** (legalization, selection, register allocation, emission) the same way, where they aren't
  already.
- **Then delete** `OptOptions.skip`, `OptOptions.functions` and the `observe` options. Their callers (the CLI's
  `CTK_OPT_SKIP` and `CTK_OPT_FUNCS`, the real-world harness, the corpus runner, the workbench) use instruments. No
  shims, per AGENTS.md's refactor rule.

## Design Decisions

- **In the toolkit, not in each compiler:** the toolkit already knows where every pass starts and ends (the actor
  stack), so the hook costs one call site and serves every compiler. Per-compiler `observe` options are what this
  replaces.
- **Observation-only, with skipping as the one control:** skipping is the only change to the pipeline an instrument
  can make, and it is the one bisection needs. Rewriting the IR between passes would make the pipeline unreadable, so
  it is excluded by contract and by test.
- **Scoped, not global:** `tk.instrument(inst, f)` installs for the duration of `f`, nested like `withBy`, so a
  workbench Worker or a test can instrument one compile without affecting others.
- **Cost when unused:** one array-length check per pass application. Benchmarks must show no change (`tools/bench`
  kernels; reported, not gated).

## Alternatives Considered

- **Keep per-package `observe` options (today's state):** they work, but each new compiler threads its own, and
  provenance stays blind to mid's passes.
- **General middleware that may transform the IR:** rejected. It is more powerful, but a pipeline is no longer what it
  says it is, and tests can't tell instrumented output from the real one.
- **A global event bus:** rejected. It is harder to scope to one compile in a Worker or a test, and ordering between
  listeners is unclear.

## Implementation Plan

1. **The toolkit:**
   - `tk.instrument` and `PassEvent`, hooked into pass, rules, lowering and module application;
   - the built-in instruments;
   - tests in both checks modes, `types.test.ts` cases for the new types, and `docs/guide.md` "Instrumentation";
   - a QuickJS check (the toolkit runs on the P4's QuickJS).
2. **mid:** `optimizeMid` as toolkit passes, with the same order and output.
   - A test that provenance names `gvn`, `licm`, `inline` and the others for the measured example above (the test
     that fails today).
   - Byte-identical output on the spec suites and C corpora, in this case, because the pipeline itself must not
     change.
3. **ctk-c:** the lowering under its name; `-O` bisection (`CTK_OPT_SKIP`, `CTK_OPT_FUNCS`) through instruments; a CLI
   `--time-passes` and `--verify-each`.
4. **The backends:** their stages under their names.
5. **The workbench (CTK-026):** its tracing moves from the `observe` options to `tk.instruments.trace`. Delete the
   `observe` options.
6. **Gate:** native only. Run `affected` while working, and one full gate. It will select nearly everything (mid and
   toolkit change), so that run is the PR's gate.

## Open Questions

- **Do Typed, Q1 and Tix already run their passes as toolkit passes?** If so, they get instrumentation with no work;
  if not, list what's needed.
- **Fixpoint loops** (`tk.fixpoint`) report each iteration as a separate event, or one event with a count? The trace
  view wants each iteration; the time view wants totals.
- **Analyses** (`.needs(...)`): should computing an analysis be an event too, as LLVM reports them?

## References

- `packages/toolkit/src/context.ts` (`withBy`, `currentBy`); `packages/toolkit/src/pass.ts` (`Pass.applyTo`);
  `packages/toolkit/docs/guide.md` §13 "Provenance and traces".
- `packages/mid/src/opt/pipeline.ts` (`optimizeMid`), `packages/mid/src/opt/util.ts` (`OptOptions`).
- CTK-026 (the workbench): commit 579bcaa, "observe hooks for pass tracing".
- LLVM: the PassInstrumentation framework (before/after-pass callbacks), `-print-after-all`, `-time-passes`,
  `-verify-each`, `-opt-bisect-limit`.
