---
Title: Making Mid optimization editable without changing its assumptions
Ticket: CTK-MID-002
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/c/src/index.ts
      Note: Whole program facts
    - Path: repo://apps/elixir/src/mid/lower.ts
      Note: Precise root ordering
    - Path: repo://apps/js/src/tier.ts
      Note: JS opt in
    - Path: repo://apps/wasm/src/compile.ts
      Note: Wasm validation and target routes
    - Path: repo://packages/backend/src/compile.ts
      Note: Target preparation
    - Path: repo://packages/mid/src/opt/pipeline.ts
      Note: Existing orchestration
    - Path: repo://packages/mid/src/opt/util.ts
      Note: Optimizer assumptions
ExternalSources: []
Summary: Expose editable Mid strategies while preserving conditional execution, semantic permissions and mandatory backend preparation.
LastUpdated: 2026-12-14T11:11:55.488952652-05:00
WhatFor: Analysis, design and implementation guide for CTK-MID-002.
WhenToUse: Before changing the implementation and when reviewing the resulting migration.
---

# Making Mid optimization editable without changing its assumptions

**CTK-MID-002 · CTK-ARCH-003 · Design baseline 6e5cf36**

## 1. What an optimization strategy can change

A user would like to disable loop-invariant code motion, keep the rest of the optimizer, and see which functions changed. An engineer debugging C wants to isolate a bad simplification. A Wasm author wants baseline native code while preserving memory traps. These requests all affect optimization. They do not grant the same permissions to the compiler.

Mid is the shared intermediate representation for a set of language compilers. A Mid program couples the module description with typed function bodies, enabled features and sometimes profile information. The optimizer can move or remove instructions inside that representation. Target preparation converts the resulting program to the operations a particular backend accepts. Both can mutate their inputs.

**Domain.** Work with valid Mid programs produced by the existing C, JavaScript, Wasm and Elixir paths. Support the optimization choices and native x64 and AArch64 routes those clients currently use, including a baseline without optional optimizations. Retain the existing checked-memory contract and other supported target paths when changing shared code. Native machine selection remains a separate operation from optimizing Mid. The proposed names here describe a possible interface, not a released one.

## 2. Reconstruct the current schedule

Read `packages/mid/src/opt/pipeline.ts` before editing pass names. `optimizeMid(ir, options)` is an in-place function. `OPT_PASSES` supplies names for instrumentation. The list alone cannot reproduce the behavior. The existing code is closer to the following pseudocode.

```text
cleanup(function):
    simplify
    if tailRecursionElimination changed it:
        simplify again

run(module):
    inline calls, applying cleanup to callers as specified
    if inline did not run:
        apply cleanup to each function
    if the program is closed:
        compute which global addresses escape
    for each function:
        gvn
        if licm changed it: gvn
        if idiom changed it: simplify
        if promote changed it: simplify then gvn
        if unswitch changed it: simplify then gvn
        if sr changed it: gvn
        simplify
```

A few terms help when reading traces.

- **Inlining** substitutes a callee body at a call site. It may expose new facts about arguments or addresses.
- **GVN**, global value numbering, recognizes equivalent computations that can share a result. It must respect the effects of memory reads and writes.
- **LICM**, loop-invariant code motion, moves a computation out of a loop when it is safe. Moving a trapping computation before a loop that can execute zero times needs special care.
- **Promotion** can keep a memory value in a variable. **Unswitching** moves an invariant decision outside a loop. **Strength reduction** can replace repeated index arithmetic with an increment. They create different clean-up opportunities.

In `packages/toolkit/src/pass.ts`, `tk.seq` composes operations and `tk.ifChanged` runs a continuation only after a change. `tk.pass(...).module` and `.run` distinguish a module operation from a function visit. The outer loop above runs a sequence per function. Turning it into a sequence of whole-module passes changes visitation order. Disabling inline must still run cleanup. An omitted conditional pass and an explicitly disabled pass also carry different information for an observer.

### Example of a semantic boundary

An unused load may still trigger a visible trap. `OptOptions.memoryUB` in `packages/mid/src/opt/util.ts` permits specific optimizations under the C frontend's assumptions about invalid accesses. Wasm can depend on a trap. `lowestObject` is a fact about placement in memory. `wholeProgram` supplies data initializer references and information about functions reachable through the table. These are facts established by language and linker, never general user preferences.

An instruction is safe to remove only if all of its observable effects may also disappear. When reviewing an optimization, ask whether this particular memory operation can trap, which fact establishes safety and how long that fact remains valid. A well-typed load can still have the wrong effect.

## 3. Separate three kinds of decisions

```text
frontend and linker             editor
        |                         |
 program, facts, obligations    named strategy
        |                         |
        +-----------+-------------+
                    |
           resolve legal settings
                    |
            private working IR
                    |
        inline and cleanup region
                    |
           derive global facts
                    |
         per-function transforms
                    |
       caller-specific completion
                    |
           target preparation
                    |
          select, allocate, emit
```

Root placement can be required before the optimizer in a particular client. The diagram starts with a frontend program that has already met those prerequisites. “Completion” refers to any remaining language-specific work, such as C's removal of dead functions and optional root pass.

**Proposed structure.** Keep one definition for the baseline and the editor. Build it in `packages/mid/src/opt/pipeline.ts` using the existing pass and composition APIs. The compiler declaration names a strategy and resolves allowed occurrence edits. A client passes its trusted semantic facts separately. Add a small typed record for editable choices only where the existing pipeline description cannot express scope.

```text
choice = namedStrategy + editsByOccurrence
context = facts established by this frontend

plan = resolve(choice)
optimize(privateProgram, context, plan, observe)
prepare(privateProgramForTarget, targetOptions)
```

The first cut should keep the current `optimizeMid` call convention wherever it serves batch compilation. If its arguments must change, migrate all callers directly. Avoid maintaining a separate implementation for interactive compilation. Use the same nested conditional steps for both execution and a passive description of optional occurrences.

### Editing one occurrence

Consider `gvn` at function entry and `gvn` in the continuation of LICM. Give them stable structural identities such as `function/initial-gvn` and `function/after-licm/gvn`. UI labels may coincide. The definition owns their identity before filtering. A trace of an execution also needs the particular function and iteration or event order.

1. Resolve a named strategy into required regions and the editable slots they contain.
2. Apply insertions and replacements only at definition-owned positions with compatible scope and representation. Start with an existing function pass inserted into the function sequence. A module transformation does not belong there.
3. Disable one optional occurrence without renumbering siblings. An enabled conditional step can still be skipped when its predicate is false. Preserve that distinction in the trace.
4. Build executable passes from the resolved definition. Use `tk.instruments.skip` and `only` for diagnostic bisection where appropriate. Skipping by name is too coarse for editing only the second GVN.

A flat `tk.pipeline(...).remove('gvn')` is simpler and useful for removing every named occurrence. It cannot express the local edit above or the fallback cleanup. Conversely, a general plan interpreter would duplicate the toolkit's combinators. Start with structured composition and a projection of the choices it already makes.

### A trace an editor should be able to explain

Take two functions in one module. The first has a loop where LICM moves an invariant expression. The second has no loop. With LICM enabled, the first can run the following GVN and the second skips that conditional action. With LICM disabled, neither function visits LICM. In both experiments, the entry GVN remains enabled.

| Observation | First function | Second function |
|---|---|---|
| Entry GVN | Executes | Executes |
| LICM in the original strategy | Changes IR | No change |
| Conditional GVN | Executes | Predicate false |
| Conditional GVN when LICM is disabled | Parent disabled | Parent disabled |

These are expected observations for a fixture chosen to have those properties. An absent snapshot alone cannot identify any of those states. Record the selected occurrence, the actual function and the decision to enter or skip a conditional region. Let the Workbench show the reason even when the chosen function did not change.

## 4. Replay where ownership permits it

`tk.replay` recognizes a common prefix by pass object and occurrence identity. The input must be stable and a saved boundary needs a copy before subsequent mutation. An inline implementation that closes over a mutable `opts.globals` cannot simply be shared across projects. Global escape facts are derived after inlining and can refer to a particular copy of functions and objects.

Start with an atomic module region comprising inline and required cleanup, followed by a region that recomputes escape information from its incoming module and runs the per-function sequence. Use stable pass instances for unchanged regions within an owner. Store the captured immutable observations separately from live objects. Keep the module description paired with its IR whenever a step edits declarations or function indices. Move such steps outside an IR-only checkpoint unless both halves can be copied coherently.

```text
first run                  edit late function strategy
input                      same owned input
  |                          |
inline + cleanup -------- saved module boundary
  |                          |
derive facts               clone and derive facts again
function plan A            function plan B
```

An edit to inlining, source, heap representation or semantic assumptions may invalidate the owner or the boundary itself. Reconstruct it before replay. The simplest alternative is to rerun the optimizer on a clone for each edit. Keep that mode for one-shot compilation. For interactive use, measure copies, retained memory, passes avoided and latency together. A lower execution count alone is insufficient evidence of benefit.

The Typed experiment in CTK-ARCH-002 used 31 pass executions with no retained checkpoints and 23 with all boundaries saved across an initial build, two edits and project replacement. That demonstrates the measurement method. It cannot predict the cost of retaining a full Mid program. Instrument a late edit and an early edit on the same representative module to test the proposed boundary.

## 5. Preserve target preparation and client differences

`packages/backend/src/compile.ts` exposes `compileMid(module, ir, opts, times)`. It applies `legalizeMidWith` even with `opt: false`. Legalization translates operations to forms the selector understands. On x64 an overflow predicate can feed a branch. AArch64 currently expands it. The optional group includes constant hoisting, conditional vectorization, unrolling and target-specific return duplication.

When `checked` is enabled, inserting bounds checks protects the execution contract. Optimizing those checks is a separate choice. Branch splitting has an explicit option with a default derived from backend optimization. Then the routine plans native entries, selects machine instructions and emits them. Do not equate the backend's `opt` flag with whether `optimizeMid` has already run.

| Client and source entry | What the migration must keep |
|---|---|
| C, `apps/c/src/index.ts` | Specialization and preservation of named collectors before optimization, linker facts, dead function removal and optional root placement afterward |
| JavaScript, `apps/js/src/tier.ts` and `apps/js/src/engines.ts` | The existing decision to optimize a prepared program, distinct from speculative TJS optimization and profile capture |
| Wasm, `apps/wasm/src/compile.ts` | Decode and validate before translation, then direct backend preparation for `compileWasm`. Do not silently add the general Mid optimizer |
| Elixir, `apps/elixir/src/mid/lower.ts` | Build its runtime, verify, insert precise roots, respect tail transfers, optimize, then verify again |

CTK-CORE-001 owns the inliner legality decision. CTK-RUNTIME-001 owns emitted runtime utilities. This ticket makes those ordering requirements explicit. C's conservative root path and Elixir's precise path currently sit on opposite sides of optimization. A mandatory global “GC last” rule would change behavior.

## 6. Implementation and verification

- **Capture the baseline.** Use `tk.instrument` to record module boundaries, per-function order, changes and nested cleanup. Include inline enabled, inline disabled, a changed LICM and an unchanged function. Keep fixtures in `packages/mid/test/opt.test.ts` or a focused sibling. Use the existing differential helper and expected outcomes.
- **Refactor the schedule.** Compose the default once. Keep the order available for review and allow a legal insertion, replacement and disable. Verify required legalization and checked accesses on the baseline and edited routes. Check that inactive conditionals are not reported as work.
- **Add replay.** Compare a fresh result and an edited result against the same oracle. Test changing only a late occurrence, changing a source, changing a caller assumption, and requesting target outputs in alternate orders. Assert the original module remains available unmodified. Do not require identical emitted text.
- **Migrate and measure.** Move each client with its own expected effects. Run affected Gate tests and checkpoint against the actual base. Shared Mid and target changes need the coordinator's full PR plan including reached real-world suites. Use the isolated timing service on uu with the same corpus and settings, separating compilation, copy cost and target execution.

Publish a recipe for disabling one occurrence and reading its evidence, the legal edit points, the actual replay granularity and every retained client-specific decision. If escape reconstruction and copying dominate, retain the module-level interface and revise the retention policy. Describe that finding rather than hiding it with an aggregate count.

### Later

- Arbitrary user-supplied pass code in browser projects would require a separate execution and trust model.
- Finer per-function snapshots require a demonstrated need and a consistent strategy for cross-function facts.
- New optimizer algorithms would change the baseline used to judge the restructuring.
