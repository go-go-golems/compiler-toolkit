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
    - Path: repo://packages/backend/test/local-mid.test.ts
      Note: Target order and checked memory
    - Path: repo://packages/mid/README.md
      Note: Strategy examples and ownership contract
    - Path: repo://packages/mid/src/opt/pipeline.ts
      Note: Existing orchestration
    - Path: repo://packages/mid/src/opt/util.ts
      Note: Optimizer assumptions
    - Path: repo://packages/mid/test/opt.test.ts
      Note: Trace and differential oracle
    - Path: repo://ttmp/2026/12/14/CTK-MID-002--composable-mid-optimization-and-backend-preparation/scripts/02-cost.mjs
      Note: Compiler, copy and target timing
    - Path: repo://ttmp/2026/12/14/CTK-MID-002--composable-mid-optimization-and-backend-preparation/scripts/03-summarize.mjs
      Note: Rebuild Gate tables
    - Path: repo://ttmp/2026/12/14/CTK-MID-002--composable-mid-optimization-and-backend-preparation/scripts/04-census.mjs
      Note: Measure occurrence counts and individual edits
    - Path: repo://ttmp/2026/12/14/CTK-MID-002--composable-mid-optimization-and-backend-preparation/scripts/05-census-report.mjs
      Note: Reproduce the pass census tables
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

## 7. Implemented interface and extension rules

Sections 1–6 describe the initial design. The interface below is implemented in `packages/mid/src/opt/pipeline.ts` and exported by `@go-go-golems/ctk-mid`. Its input is a well-formed Mid module owned by the caller. A client supplying custom passes is trusted compiler code. It must keep the declarations, the target's Mid dialect, and already established memory and control-flow facts valid.

### 7.1 What is general, and what is specific to Mid?

A toolkit pass is a named computation on IR. A pipeline composes computations. Documents, controls and instruments live at this shared layer because a language compiler, its optimizer and its backends all need them. The Mid optimizer additionally knows that inline visits callees before callers, that a skipped inline still needs cleanup, and that escape information belongs to a particular copy of the module. These facts determine the *grammar* of a valid strategy.

| Responsibility | Public API | Implementation |
|---|---|---|
| Pass lambdas and change detection | `tk.pass`, `tk.changes` | `packages/toolkit/src/pass.ts` |
| Contextual help and integer controls | `Documented`, `tk.param` | `packages/toolkit/src/docs.ts` |
| Instrument suppression and attribution | `tk.instrument`, `tk.instruments.skip` | `packages/toolkit/src/instrument.ts` |
| Shared prefix recognition and copy ownership | `tk.replay` | `packages/toolkit/src/replay.ts` |
| Mid slots, built-in transforms and observation reasons | `midStrategy`, `optimizeMid`, `midOptimizer` | `packages/mid/src/opt/pipeline.ts` |
| Escape derivation after call graph changes | `GlobalEscapes` used internally | `packages/mid/src/opt/alias.ts` |
| Target preparation | `nativePreparation`, `compileMid` | `packages/backend/src/compile.ts` |

A plain `tk.pipeline` handles flat target preparation. The Mid strategy builder adds only the structured occurrence rules the optimizer needs. A separate pipeline interpreter for all languages would duplicate change tracking and checkpoint ownership, and a single flat list would lose the predicate that selects a continuation.

### 7.2 Write and inspect a strategy

Suppose an investigation needs to see the functions in which LICM made a change, with the subsequent GVN turned off. A pass inserted immediately before the conditional GVN runs in exactly those functions. A fragment can attach that pass while building several named strategies.

```ts
import { tk } from '@go-go-golems/compiler-toolkit';
import { midStrategy, midOptimizer } from '@go-go-golems/ctk-mid';
import type { MidStrategyBuilder } from '@go-go-golems/ctk-mid';

const hoisted: string[] = [];
const audit = tk.pass('after-motion')
  .run(fn => { hoisted.push(fn.name); })
  .doc(({ fn }) => ({ summary: `Record movement in ${fn ?? 'a function'}` }));

function inspectMotion(s: MidStrategyBuilder) {
  s.before('function/after-licm/gvn', audit);
}

const plan = midStrategy('inspect motion')
  .use(inspectMotion)
  .disable('function/after-licm/gvn')
  .doc(({ params }) => ({
    summary: `Watch LICM with inline limit ${params.maxCallee}`
  }))
  .observe(e => {
    if (e.fn === 'f') console.log(e.slot, e.status, e.changed);
  });

console.table(plan.steps().describe());
console.log(plan.steps().get('after-motion').help({ fn: 'f' }));
const owner = midOptimizer(input);
const first = owner.run(plan);
const second = owner.run(plan.replace('function/initial-gvn', 'simplify'));
console.log(second.reused, second.steps[1].evidence);
```

`input` is the IR part of a prepared frontend result. `use` applies a build-time function to the builder. The callback attached by `run` on the *pass* receives each selected function at execution time. The callback attached by `observe` receives scalar facts about execution, including skips. Calling `steps().describe()` has no compilation side effect. Calling `help(selection)` runs the selected documentation function. A static document can be attached with `.doc({ summary: 'Inspect loop motion' })`.

- `midStrategy(name)` starts with the standard schedule. `configure({ maxCallee })` changes the ordinary inline threshold. The default is the pre-existing `OPT_MAX_CALLEE`. Zero still permits special forced-inline decisions. To omit the whole inliner, disable `module/inline`.
- `before(slot, pass)` and `after(slot, pass)` derive an identity from the pass name. Use an explicit distinct identity for a repeated pass, as in `after('function/initial-gvn', 'second', 'gvn')`. Use a built-in name to keep the frontend's trusted facts available to the implementation.
- `replace(slot, pass)` preserves the slot and its position in the surrounding conditional. `disable(slot)` retains its description. Replacing a head changes which computation decides entry to its continuation. Inserting after a head follows the entire continuation. Inserting beside a child stays inside its predicate.
- Custom toolkit passes can have a `run`, `each` or `rules` body. A module transformation cannot occupy a function slot. `module/inline` only accepts disable. Choose a new strategy to undo a sequence of edits. Existing runs and previously acquired step views retain their own ordering.
- `optimizeMid(ir, facts, choice, observe)` mutates one owned IR. `plan.run(ir, facts)` is the builder entry point for the same operation. A string choice of `'baseline'` skips all optional Mid transforms. The default `'standard'` executes the original schedule.

A status of `executed` carries the pass's Boolean result. An unchanged function still has an executed parent with `changed: false`. Its conditional children have status `unchanged`. Explicitly disabling a parent produces `disabled` followed by `parent-disabled`. Suppressing a pass with a toolkit instrument yields `instrument-skipped`. A skipped slot has no change result. Inline completion follows the nested cleanup events when the inliner runs.

### 7.3 Choose a safe replay boundary

`midOptimizer(input, facts, copy?)` creates a single-input owner. A run yields a private module, immutable step evidence and region counts. The owner borrows the stable input and copies its whole-program address set and table references. By default, `Module.clone` copies ordinary Mid metadata. A client with additional mutable state can supply a copy function. A change to the source, metadata, heap representation, instrumentation policy or semantic facts should create a new owner. When a custom pass closes over mutable state, invalidate the old prefix with `clear()` if that state changes.

```text
initial run           clone input -> inline+cleanup -> save -> clone boundary -> globals + transforms
late occurrence edit                                     save -> clone boundary -> globals + transforms
early edit             clone input -> inline+cleanup -> save -> clone boundary -> globals + transforms
```

An early edit includes a changed inline parameter and changes to a cleanup slot. Pass identity matters for custom operations. Previously captured callbacks do not fire again when a prefix is reused. The previous evidence remains visible in `result.steps[0].evidence`. The owner does not checkpoint C's removal of dead functions, since this would require storing a synchronized module descriptor as well.

### 7.4 Route clients and targets

The C compiler's `optimize` switch controls the entire optimization phase, including the linker's removal of dead functions. `midStrategy` controls only the passes inside that phase. A C caller who wants no optional Mid transforms but still wants the linker to discard unused functions can choose `midStrategy: 'baseline'` while leaving the phase enabled.

JS `compileProgram` and `runWhole` now take `midStrategy` in place of the former `optimize` Boolean. Migrate `false` to `'baseline'` and `true` to `'standard'`. `prepareWhole(p, choice)` shares a standard prepared program across engines, returns the input for baseline and makes a fresh optimized clone for a custom builder. Caching a mutable builder by identity would reuse a stale configuration and suppress observation callbacks. Profile capture and speculative TJS decisions remain upstream.

Wasm `compileWasm` validates the binary before translating it. The default path enters native preparation directly. `midStrategy` opts in explicitly with trap-preserving facts. The Elixir compiler graph, implemented in `apps/elixir/src/mid/lower.ts` under the coordinated languages ticket, inserts precise roots before calling `optimizeMid`, including in baseline builds.

`nativePreparation(options)` is the exact toolkit pipeline `compileMid` executes before instruction selection. Read `.steps.map(p => p.name)` to inspect the resolved phases. Call `compileMid(program.module, program.ir.clone(), options)` once per target to avoid mutating the upstream IR. Do not apply preparation manually and then call `compileMid` on the result. The compiler would prepare the same module twice.

```text
legalize
  [hoist, vectorize if enabled, unroll, retdup on x64]
  [if checked: bounds, optimize-checks if optimized]
  [branches when explicitly enabled or by default for optimized builds]
select -> allocate -> emit
```

With `opt: false, checked: true` the pipeline still includes `legalize` and `bounds`. The two check phases contribute to the original `checks` timing field, and verification still runs after each phase. The stream compiler uses the same x64 baseline preparation.

## 8. Verification and measurement

### 8.1 Correctness checks

| Gate request | Tree | Evidence |
|---|---|---|
| `r6162` | `13257a73e7e79ba4` | Original optimizer passed 94 Mid tests per checks mode and the Mid type check |
| `r6184` | `fe21337c561051b6` | Edited optimizer passed 98 per mode and the Mid type check |
| `r6208` | `e2b8d74845eaaf85` | Backend passed 32 per mode, C, JS, Wasm and backend type checks passed, and the policy suite passed |
| `r6317` | `7e74e5ae0ea8deb0` | JS type check and policy suite passed after removing the JS optimizer Boolean |

These are focused x64 requests. The backend fixture generated x64 and AArch64 assembly and verified both preparation paths, including checked loads. Execution on the other host belongs to the integration request. The coordinator owns the combined checkpoint and downstream real-world programs.

The primary behavioral oracle in `packages/mid/test/opt.test.ts` runs calls through the existing differential helper. The test compares return values and observable traps. The independent instrument trace is a second oracle for the original order, nested cleanup and conditional behavior. An edited strategy and a clean run must yield the same outcomes for the fixture. Mutating the first returned module must leave the next replay and the input intact.

### 8.2 What the benchmark measures

The benchmark starts from the actual C kernels in `apps/wasm/bench/src`. ChaCha20 uses small helper calls, binary trees use recursion and SHA-256 contains a loop with many memory reads. The C frontend lowers each kernel once with its outer optimization phase off. The measurement then supplies the same C memory facts and linker information as `apps/c/src/index.ts`. Dead-function removal stays outside the experiment because it changes declaration indices and the isolation question concerns the IR boundary. The measurement covers these three kernels, not hosted C or an entire Workbench session.

Each trial begins with the standard strategy. A late edit disables `function/after-licm/gvn` and leaves the inline region unchanged. An early edit disables `module/inline`, forcing fresh cleanup. Each mode receives the same inputs and the same edits in that order.

- **Batch** clones the input and optimizes without observation.
- **Fresh** clones the input and collects scalar observations from scratch.
- **Replay** collects equivalent observations using one owner across the three choices. It copies twice on the initial and early runs, once on the late run. The replay copy column is included in total time. Retained values count the IR values at the saved boundary.
- **Build** compiles each returned IR to an x64 shared object and links it. This single sample is descriptive only. Assembly bytes measure the emitted source, including names. The program label varies by edit.
- **Native** runs `bench_run` under the repository's native driver at the kernel's configured input size. Every round checks the returned checksum against the Clang reference.

The first timed job, `r6215` at tree `306c22a9380e506a`, took 4 minutes 28 seconds. It used one warmup and nine measured native calls in each of three rounds, following `tools/bench/README.md`. It took one compiler sample per mode and edit in each round. The compiler samples had substantial spread. A repeat job therefore uses nine optimizer calls per round and rotates which mode runs first. Each table entry is the median of the per-round medians. A trailing `~` marks a spread greater than 10 percent of the median according to `tools/bench/stats.ts`. Do not draw a precise speed ratio from noisy samples.

### 8.3 Results

The optimizer-only repeat, `r6348` on tree `e8e5e633d066a930`, collected 729 private optimization samples. The table uses this repeat for the optimizer and the original request for target builds and native measurements.

| Kernel | Edit | Batch ms | Fresh ms | Replay ms | Replay copy ms | Passes fresh / replay | Retained values |
|---|---|---:|---:|---:|---:|---:|---:|
| chacha20 | initial | 15.70~ | 22.07~ | 19.10~ | 2.83~ | 74 / 74 | 432 |
| chacha20 | late | 15.41~ | 15.23~ | 6.53~ | 1.36~ | 73 / 56 | 432 |
| chacha20 | early | 9.30~ | 10.15~ | 10.06~ | 2.61~ | 73 / 73 | 412 |
| binary_trees | initial | 6.99~ | 5.37~ | 5.71~ | 1.18~ | 56 / 56 | 155 |
| binary_trees | late | 4.38 | 5.60~ | 2.81 | 0.66 | 56 / 42 | 155 |
| binary_trees | early | 3.36~ | 4.01~ | 4.18~ | 1.15~ | 55 / 55 | 129 |
| sha256 | initial | 12.22~ | 11.68~ | 14.51~ | 2.59~ | 56 / 56 | 471 |
| sha256 | late | 12.12~ | 11.74~ | 6.37~ | 1.28 | 55 / 42 | 471 |
| sha256 | early | 9.15~ | 9.02~ | 10.72~ | 2.89~ | 55 / 55 | 456 |

The late edit avoided 17, 14 and 13 pass visits respectively. It reused the immutable prefix records, retaining 432, 155 and 471 IR values. The corresponding median times were lower in each case, but all three fresh samples crossed the 10 percent noise threshold. The timing record shows 8.7–16.9 percent busy time on sibling CPUs during the 13-second follow-up. These data justify keeping replay as an explicit tool for late edits, with no general speed guarantee. An early edit had to rerun both regions and copy twice.

The heap released by clearing a standard owner measured 87,392, 669,648 and 119,176 bytes in the repeat. The first run had measured 111,896, 398,824 and 45,640 bytes. These deltas include garbage-collector variation and other VM state. The wide difference between trials makes them unsuitable as a capacity-planning estimate. Value counts and copy counts are the reproducible retention evidence.

| Kernel | Edit | Build ms | Assembly bytes | Native ms | Checksum |
|---|---|---:|---:|---:|---:|
| chacha20 | initial | 152.90 | 21961 | 731.59 | 215418840 |
| chacha20 | late | 109.25 | 21946 | 731.13 | 215418840 |
| chacha20 | early | 73.41 | 23053 | 2535.86 | 215418840 |
| binary_trees | initial | 44.37 | 6892 | 542.73~ | 1133944041 |
| binary_trees | late | 44.06 | 6877 | 597.51 | 1133944041 |
| binary_trees | early | 33.17 | 6693 | 719.99~ | 1133944041 |
| sha256 | initial | 116.52 | 21916 | 551.71 | 1366162767 |
| sha256 | late | 98.01 | 21901 | 551.60 | 1366162767 |
| sha256 | early | 129.88 | 23889 | 1405.13 | 1366162767 |

All 27 native rounds matched the Clang reference. Disabling inline increased ChaCha20's median execution time from 731.59 to 2535.86 ms, and SHA-256's from 551.71 to 1405.13 ms. Omitting the GVN immediately after LICM had a much smaller observed effect on these two workloads. The earlier binary-trees comparison had noisy native results. A faster optimizer run can still produce a slower program.

## 9. Profile real occurrences and test a smaller strategy

A pass returning `false` on a function is evidence about that visit. It does not establish that the pass is unnecessary. One expensive transform on a hot function can justify many inexpensive empty visits on other functions. Some passes report a count of successful transformations while doing preparatory work. Review the implementation of `promoteFunction` in `packages/mid/src/opt/promote.ts`. It calls `ensurePreheaders` when global facts are available, and returns a count of promoted locations. A zero count alone does not rule out preparatory changes to the control-flow graph.

### 9.1 Record the denominator

A source module can have many functions without loops. A GVN guarded by LICM has a different number of opportunities from the entry GVN. Record the precise occurrence alongside the function name and classify each observation by its status before examining `changed`. In particular, a skipped child was never given an opportunity to change the function.

```ts
import { describeMidStrategy, optimizeMid } from '@go-go-golems/ctk-mid';

const counts = new Map(describeMidStrategy('standard').map(s =>
  [s.slot, { visits: 0, noChange: 0, skipped: 0, selfMs: 0 }]));
optimizeMid(program.ir.clone(), facts, 'standard', e => {
  const n = counts.get(e.slot)!;
  if (e.status !== 'executed') {
    n.skipped++;
    return;
  }
  n.visits++;
  n.selfMs += e.selfMs ?? 0;
  if (!e.changed) n.noChange++;
});
```

The integrated observer records `selfMs` using toolkit self time. Nested cleanup contributes to its own slot. Reused evidence describes the original execution and must be excluded when adding up the cost of a new run. Use separate uninstrumented measurements to validate any apparent savings. The recorded experiment predates the self-time field.

The experiment in `scripts/04-census.mjs` additionally records skip reasons, changed functions and resulting IR sizes. For each source kernel, one path compiles C in this repository and a second path validates and translates the Wasm binary built by Clang. Each path gets its own frontend's facts. This is a comparison of two routes through a shared optimizer. Cross-route differences include the work Clang already did, so the meaningful comparisons hold the kernel and frontend fixed.

The first table uses **visits / no change / skipped**. Each entry is a count of actual optimizer events in one standard run. A module-level inline visit may contain several nested cleanup events.

| Slot | binary_trees (c) | binary_trees (wasm) | sha256 (c) | sha256 (wasm) |
|---|---:|---:|---:|---:|
| `module/inline` | 1 / 0 / 0 | 1 / 0 / 0 | 1 / 0 / 0 | 1 / 0 / 0 |
| `cleanup/simplify` | 6 / 2 / 0 | 3 / 0 / 0 | 6 / 3 / 0 | 2 / 0 / 0 |
| `cleanup/tre` | 6 / 5 / 0 | 3 / 3 / 0 | 6 / 6 / 0 | 2 / 2 / 0 |
| `cleanup/after-tre/simplify` | 1 / 0 / 5 | 0 / 0 / 3 | 0 / 0 / 6 | 0 / 0 / 2 |
| `function/initial-gvn` | 6 / 1 / 0 | 3 / 1 / 0 | 6 / 3 / 0 | 2 / 0 / 0 |
| `function/licm` | 6 / 6 / 0 | 3 / 3 / 0 | 6 / 5 / 0 | 2 / 1 / 0 |
| `function/after-licm/gvn` | 0 / 0 / 6 | 0 / 0 / 3 | 1 / 1 / 5 | 1 / 0 / 1 |
| `function/idiom` | 6 / 6 / 0 | 3 / 3 / 0 | 6 / 6 / 0 | 2 / 2 / 0 |
| `function/after-idiom/simplify` | 0 / 0 / 6 | 0 / 0 / 3 | 0 / 0 / 6 | 0 / 0 / 2 |
| `function/promote` | 6 / 6 / 0 | 3 / 3 / 0 | 6 / 6 / 0 | 2 / 2 / 0 |
| `function/after-promote/simplify` | 0 / 0 / 6 | 0 / 0 / 3 | 0 / 0 / 6 | 0 / 0 / 2 |
| `function/after-promote/gvn` | 0 / 0 / 6 | 0 / 0 / 3 | 0 / 0 / 6 | 0 / 0 / 2 |
| `function/unswitch` | 6 / 6 / 0 | 3 / 3 / 0 | 6 / 6 / 0 | 2 / 2 / 0 |
| `function/after-unswitch/simplify` | 0 / 0 / 6 | 0 / 0 / 3 | 0 / 0 / 6 | 0 / 0 / 2 |
| `function/after-unswitch/gvn` | 0 / 0 / 6 | 0 / 0 / 3 | 0 / 0 / 6 | 0 / 0 / 2 |
| `function/sr` | 6 / 6 / 0 | 3 / 3 / 0 | 6 / 6 / 0 | 2 / 2 / 0 |
| `function/after-sr/gvn` | 0 / 0 / 6 | 0 / 0 / 3 | 0 / 0 / 6 | 0 / 0 / 2 |
| `function/final-simplify` | 6 / 4 / 0 | 3 / 3 / 0 | 6 / 4 / 0 | 2 / 1 / 0 |

Gate `r6351` at tree `829512eebe1c2557` recorded **160 actual visits** on the four standard inputs. Of these, 122 reported no change (76.25 percent), and 38 reported a change. Another 133 conditional occurrences were skipped. The instrument counts all visits equally, including one enclosing inline event per module. The fraction of visits returning false does not estimate the fraction of compilation time available to save.

### 9.2 Omit one occurrence at a time

Ablation means removing one component while keeping the rest of the experiment fixed. The two edits exercise different hypotheses. Promotion relies on global escape information that the Wasm frontend does not provide. Entry GVN can share calculations already present after lowering. Neither hypothesis implies that a pass can be dropped in general.

For each input the script runs a standard strategy followed by two independent strategies created with `midStrategy('omit ' + slot).disable(slot)`. No choices are applied automatically. The optimizer measurement excludes input cloning, callbacks, backend generation, linking and program execution. One warmup is followed by three rounds of nine calls with rotating candidate order. The report uses the same noisy flag as section 8. A separate observed execution produces each trace and feeds the normal native backend. GNU `size -A` supplies executable `.text` bytes. The driver runs each program once at its configured size and checks the result against Clang. This final execution checks semantics only. It is not a timing sample.

| Kernel | Client | Omitted slot | Visits | No change | Optimizer ms | Text bytes | Checksum |
|---|---:|---:|---:|---:|---:|---:|---:|
| binary_trees | c | none | 56 | 42 | 6.411~ | 911 | 1133944041 |
| binary_trees | c | function/promote | 50 | 36 | 8.572~ | 911 | 1133944041 |
| binary_trees | c | function/initial-gvn | 50 | 41 | 5.681~ | 927 | 1133944041 |
| binary_trees | wasm | none | 28 | 22 | 3.703~ | 3375 | 1133944041 |
| binary_trees | wasm | function/promote | 25 | 19 | 5.017~ | 3375 | 1133944041 |
| binary_trees | wasm | function/initial-gvn | 25 | 21 | 2.844~ | 3423 | 1133944041 |
| sha256 | c | none | 56 | 46 | 12.529~ | 3167 | 1366162767 |
| sha256 | c | function/promote | 50 | 40 | 12.869~ | 3167 | 1366162767 |
| sha256 | c | function/initial-gvn | 50 | 42 | 11.101~ | 2943 | 1366162767 |
| sha256 | wasm | none | 20 | 12 | 5.852~ | 4319 | 1366162767 |
| sha256 | wasm | function/promote | 18 | 10 | 7.486~ | 4319 | 1366162767 |
| sha256 | wasm | function/initial-gvn | 18 | 12 | 5.218~ | 4335 | 1366162767 |

The promotion pass reported no change in all 17 visits. Removing it kept the same IR value count and native text size for every client and kernel. This is an opportunity to investigate a narrower policy for those workloads. There is no demonstrated latency win. Every compiler-time cell exceeded the benchmark's spread threshold. The host state log records 1.6–15.7 percent busy time on sibling CPUs during the 17-second command.

Entry GVN reported a change in 12 of 17 visits. Omitting it increased the native text size for three inputs. On the C version of SHA-256, however, the Mid IR grew from 389 to 469 values while the executable text shrank from 3,167 to 2,943 bytes. On the Wasm version of the same algorithm, omitting entry GVN grew the executable text from 4,319 to 4,335 bytes. A count of IR values is a poor substitute for measuring the output of instruction selection and allocation.

There is also an interaction between occurrences. In C SHA-256 the GVN after LICM ran once and reported no change under the standard strategy. Removing the entry GVN made the later GVN change function `sha256`. A rule that discarded every pass with zero changes from the original trace would have missed this opportunity. All 12 native outputs matched the reference checksum. They establish the results for these calls only.

### 9.3 How to specialize a compiler for a project

1. Group inputs by frontend, target and representative workload. Use the project's existing conformance and checksum oracles. Keep some modules outside the tuning data to detect overfitting.
2. Capture per-occurrence statistics on the standard strategy. Consider both the fraction of visits that did nothing and the amount of time the pass consumed. A cheap no-op deserves less attention than an expensive analysis.
3. Choose one named occurrence for an explicit experiment. Repeat measurements on a fresh clone and collect native size, target runtime and correctness evidence. Replaying a prefix answers a different question about editor latency.
4. Repeat the full conformance suite and the held-out corpus for a proposed bundle of changes. A pair of individually safe omissions can expose a different sequence of IR states downstream.
5. Keep a reviewed strategy with its project and workload evidence. Revisit the decision after changes to the frontend, optimization algorithms, benchmark inputs or targets. A developer can choose it explicitly without changing the toolkit default.

The commands below reproduce the recorded labels from the repository root. To read the retained results without scheduling any jobs, run just the two Node report commands after setting the ticket path. For new measurements, give each request a fresh label and point the report readers at the corresponding files.

```sh
ticket=ttmp/2026/12/14/CTK-MID-002--composable-mid-optimization-and-backend-preparation
npm run -s gate -- link "$ticket/gate"
OUT="$ticket/sources" tools/bench/uu.sh mid-boundary-v1
OUT="$ticket/sources" tools/bench/uu.sh mid-boundary-v2 --optimizer-only
node "$ticket/scripts/03-summarize.mjs"
OUT="$ticket/sources" tools/bench/uu.sh mid-census-v1 --census
node "$ticket/scripts/05-census-report.mjs"
npm run -s gate -- unlink
```

### Later

- Untrusted browser pass code requires a separate execution and permission model.
- Per-function snapshots need a consistent invalidation policy for cross-function facts and a measured need.
- Additional optimizer algorithms would change the baseline used to judge the refactoring.
- Automated policy selection needs a larger training corpus, held-out workloads and an explicit trade-off between compiler time, execution time and output size.
