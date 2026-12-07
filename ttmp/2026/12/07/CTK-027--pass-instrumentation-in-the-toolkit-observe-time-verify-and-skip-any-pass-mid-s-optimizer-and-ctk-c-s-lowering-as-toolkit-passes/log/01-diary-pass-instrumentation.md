---
Title: 'Diary: pass instrumentation'
Ticket: CTK-027
Status: active
Topics:
    - toolkit
    - passes
    - instrumentation
    - provenance
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-07T13:38:55.401483407-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary: pass instrumentation

## Step 1: The brief, the baseline, and tk.instrument in the toolkit

CTK-027 gives the toolkit one hook around every pass: `tk.instrument({ before, after }, f)`, scoped like the actor
(`withBy`), which observes and may skip a pass and never rewrites the IR. The worktree is
`compiler-toolkit-wt/instrument`, branch `ctk-027/instrument` from main 0f36cec (the workbench, PR #21, merged). I read
AGENTS.md (the toolkit's rules, Gates, Refactors), the design doc and tasks.md, the observe hooks of commit 579bcaa
(mid's `OptOptions.observe`, apps/c's `CompileOptions.observe`, the backends' `observe`, the Wasm emitter's), and the
workbench adapter (`apps/workbench/src/ctk.ts`) that uses them. Then I measured provenance as it is, and built the
toolkit half: `src/instrument.ts`, Pass and Lowering through it, `tk.ifChanged`, `tk.stage`, the six built-ins, tests,
types tests, the guide's new section 14.

### Prompt Context
**User prompt (verbatim):** "ok, add a new ticket for instrumentation" — and, for the work being scheduled: "ok,
schedule all these, i'm ging to run errands, you can work as you want, and merge PRs once you address their code
review comments." The question that led here: "how does the observe work? could we do like a middleware pattern? or
would that just be muddying the waters". (Relayed by the coordinating agent.)
**Assistant interpretation:** Build CTK-027 as the design says: tk.instrument plus built-ins (trace, time, verify,
skip, only, fuel) in packages/toolkit; mid's optimizer and ctk-c's lowering as toolkit passes/stages so provenance names
them; replace `optimizeSkip`/`optimizeFunctions`/`observe` with instruments (no shims); the workbench's trace on
instrumentation; measure that it costs nothing unused. Commit, don't push.
**Inferred user intent:** Make observing, timing, verifying and bisecting passes a toolkit feature every compiler gets,
instead of callbacks threaded by hand, and make lineage name the pass that made each value.
**Commit (code):** see Step 2 (the toolkit commit).

### What I did
- `npm install` in the worktree (no node_modules; exit 0).
- The baseline: `scripts/01-provenance-histogram.ts` compiles a small loop ctk-c inlines into `main` and prints who
  the mid values' histories credit. At 0f36cec: `20 created by build`, `15 created by user`, `6 user: …`; every value
  of `main` is "created by build" (the lowering) or "created by user" (the optimizer), e.g.
  `%25 = i32.mul %24, %24, nsw=true  created by user` (/tmp/ctk027-prov-before.txt).
- `packages/toolkit/src/instrument.ts`: `step(name, kind, target, run, changed)` is the one place every step runs
  through. Without instruments it is `withBy(name, run)` after one `active.length` check. With them: build the event,
  call each `before` (outermost first, stopping at the first `false`), run under the actor, time it (inclusive `ms`,
  and `self` = minus nested steps), call each `after`. Hooks run with no instrument installed, so a verifier pass in
  `after` is no event.
- `Pass.applyTo` → `Pass._apply(target): boolean`, one step per function (kind `pass` or `rules`), one per module for
  `.module`; changed = the body's boolean or number (`changedBy`), else the revision. `Lowering.run` is a step of kind
  `lowering` (its new module in `e.result`). `tk.stage(name, f, target)` is a step of kind `stage` and pushes the
  actor; a stage graph's node is a stage step that does not push one.
- `tk.ifChanged(pass, then)` (the design's suggested combinator for "rerun gvn if licm changed").
- Built-ins: `trace({ fns, print, same })`, `time()`, `verify(check)`, `skip(names)`, `only([lo, hi] | pred)`,
  `fuel(n)`.
- `Module.fn` credits the running actor instead of always `build` (a function built inside a pass, lowering or stage
  is that actor's; outside any it is still `build`).
- Tests: `test/instrument.test.ts` (12), a types case in `test/types.test.ts`; guide section 14 "Instrumentation"
  (sections 14–18 renumbered to 15–19, and the README's and design.md's "section 17" links), the reference tables, a
  README section, a design decision in docs/design.md §5 (added, nothing rewritten).

### Why
- One call site: the toolkit already pushes the actor exactly where a pass starts and ends, so the hook goes there.
- Skipping a lowering or a stage would leave later steps without input, so an instrument that tries throws.
- `self` time is computed by the core (each step adds its `ms` to its parent's `inner`), so `time()` keeps no stack and
  a skip by a later instrument cannot unbalance one.

### What worked
- `npm test` in packages/toolkit: `ℹ tests 48 … pass 48 … fail 0` in both modes after the first round, 49 after the
  types case; `npm run test:dist`: `tests 49, pass 49, fail 0` twice; QuickJS
  (`QJS=/home/manuel/code/wesen/2026-12-04--gb-riscv32/.claude/worktrees/agent-a1293fe412b26d593/build/qjs/qjs-run npm run test:quickjs`):
  every file `passed N, failed 0` with checks off and on (instrument.test.ts: 12 and 12).

### What didn't work
- My first stage graph change pushed each node's name as the actor. examples.test.ts's example 14 then failed:
  `+   'mini    %i1 = add %6, %i       mini\n' + -   'mini    %i1 = add %6, %i\n'` — the design doc's documented trace
  changed. A node is now a step instruments see (`time` per stage) but not an actor (`stageStep(…, actor = false)`).
- Two of my own test expectations were wrong, not the code: `skip(['select'])` does not throw (skip only answers for
  passes; a lowering of that name runs), and peephole on `f` gives as many values, so a size print says "same".
- The diary path in a zsh variable assignment with a glob did not expand (`cat: 'ttmp/2026/12/07/CTK-027*/log/…': No
  such file or directory`); a `find /` I started to locate it ran into the 120 s timeout and I stopped it.

### What I learned
- `Fn.revision` and `Module.revision` already make "changed" cheap; the passes' own counts are still needed to keep
  mid's pipeline exactly as it is (licm may touch the IR and report 0).

### What was tricky to build
- The trace has to attribute changes the way a reader expects. An inliner (a module pass) changes a caller and then
  runs simplify on it inside itself; the trace's `before` of a nested step snapshots its target quietly and credits a
  change to the enclosing step. Outside any step, a first sight is `input` and a change is `user`'s, as in provenance.

### What warrants a second pair of eyes
- `Module.fn`'s actor change (`build` only outside any actor): every app's provenance output changes where functions are
  built inside passes or stages.
- The open questions of the design, decided: a fixpoint reports each round's passes as their own steps (trace sees
  each, time sums); analyses are not events (not needed yet).

### What should be done in the future
- N/A for this step.

### Code review instructions
- Start at `packages/toolkit/src/instrument.ts` (`step`), then `Pass._apply` in `src/pass.ts`; run
  `cd packages/toolkit && npm test`.

### Technical details
- Event: `{ name, kind: 'pass'|'rules'|'module'|'lowering'|'stage', target, depth, parent }`, completed for `after`
  with `{ changed, ms, self, result }`.
