---
Title: Typed collections and editable plans across compiler IRs
Ticket: CTK-ARCH-004
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/typed/src/passes/pipelines.ts
      Note: Repeated folds
    - Path: repo://apps/typed/test/replay.test.ts
      Note: O1 prefix and cross-check against the serialized choice
    - Path: repo://packages/mid/src/opt/pipeline.ts
      Note: Conditional execution
    - Path: repo://packages/mid/test/opt.test.ts
      Note: Conditional placement and cross-IR use
    - Path: repo://packages/toolkit/src/collection.ts
      Note: Keyed ordered membership and iteration
    - Path: repo://packages/toolkit/src/pass.ts
      Note: Ordered execution
    - Path: repo://packages/toolkit/src/plan.ts
      Note: Shared edit operations and per-run guard binding
    - Path: repo://packages/toolkit/src/replay.ts
      Note: Prefix validity
    - Path: repo://packages/toolkit/src/stages.ts
      Note: Stage ownership and typed lookup
    - Path: repo://packages/toolkit/test/replay.test.ts
      Note: Nested pipeline regression and runtime guards
ExternalSources: []
Summary: Design, API changes, migration procedure and tests for shared handles and optimization plans.
LastUpdated: 2026-12-14T13:44:09.515223478-05:00
WhatFor: Review and reproduce the compiler API migration.
WhenToUse: When editing a compiler graph, pipeline or backend preparation schedule.
---

# Typed collections and editable plans across compiler IRs

## 1. Start with the two folds

The Typed O1 pipeline folds constants before and after propagation. In the [earlier corpus study](../../CTK-ARCH-003--composable-compiler-architecture/sources/typed-study.txt) the second occurrence changed one project out of 50. Disabling the first occurrence caused the second to change 17. In eight projects removing either occurrence independently preserved image size, while removing both increased it. That measurement motivates a specific API requirement. A tool must be able to name the late application independently of the early one and follow that identity through edits, execution, observation and replay.

At `e592c86`, `Pipeline.steps` contains passes and `replace(name, pass)` finds every matching name. Typed manufactures IDs in `apps/typed/src/passes/pipelines.ts`. Its replay call supplies a second array of enabled IDs. Mid owns an independent order editor, a view class and a registry of built-ins. The graph gives the caller an array through `stages()` and a separate lookup through `stageNamed`. Operations live in a mutable Map with two additional accessors. The existing [API design principles](../../../../../../packages/toolkit/docs/api-design.md) call for live components whose behavior and documentation are inspectable together.

### Supported inputs

This design covers synchronous compiler definitions in erasable TypeScript or JavaScript. Stage names refer to declared nodes, dependency lists preserve order and may repeat a producer, operation keys come from the IR, and each plan has unique occurrence IDs. A plan runs with one stable configuration and an owned module or function. A replay session owns one stable module plus its semantic assumptions. Custom passes must preserve the target's representation invariants. Compiler callbacks are trusted code. Existing source parsers, browser worker boundaries and compiler verification remain responsible for inputs originating outside the compiler.

## 2. Use the same vocabulary for three different collections

```text
graph.stages() ── get(key) ── stage ── get() / set(value) / invalidate()
ir.ops()       ── get(key) ── op    ── doc(spec) / help(selection)
plan.steps()   ── get(key) ── step  ── disable() / replace(pass) / after(...)
       │                         │
       └── filter / map           └── describe()     passive data
           iteration / describe
```

An array is the simplest traversal interface. It cannot express a keyed lookup preserving the relationship between a stage name and its result type. A mutable Map would expose insertion without compiler validation. Use a small ordered read view for all three. Keep the existing operation registry as the backing store so building each instruction needs no new list allocation. Filtering returns a restricted view, mapping returns an array, and description returns detached records. Description reads no contextual documentation or executable callback. Call `help` separately with the actual selection.

```ts
const g = tk.graph('size')
  .node('source', () => 'abc')
  .node('length', ['source'], s => s.length)

const out = g.stages().get('length')
  .output('Length')
  .doc(({ revision }) => ({ summary: 'Size at revision ' + revision }))

const edges = out.dependencies().describe()
g.stages().get('source').set('hello')
const n: number = out.get()
out.invalidate()
```

The typed selection for K resolves to a handle whose `get` produces `N[K]` and whose `set` accepts `N[K]`. A lookup or dependency traversal has no right to run the producer. The graph retains the generation and cached value. The handle uses that owner. Keep graph-level demand useful for expressions like `g.set('policy', next).get('image')`. A second cache in the handle would make invalidation ambiguous.

## 3. Make occurrence identity part of the plan

A pass is an implementation. A step selects an implementation at a particular point. A plan orders these steps. For example, the two folds can reference the same pass object. Their enable flags, documentation and IDs belong to different steps.

```ts
const normal = tk.pipeline('normal', ir)
  .step('early', fold)
  .step('middle', simplify)
  .step('late', fold)

const trial = normal.derive('trial')
trial.steps().get('late').disable()
trial.steps().get('middle').after('audit', audit)
trial.steps().describe()
```

The shared authoring layer owns ordering, identity, guards, fragments and local edits. The execution layer uses the existing toolkit pass machinery. `use` runs an authoring fragment immediately. A runtime `when` predicate sees the invocation context. The ordered selection is fixed for that invocation. A callback changing the builder affects a subsequent invocation. `derive` creates an isolated order and isolated handles including their documentation, retaining references to pass implementations so existing replay identity remains useful. The standard presets are protected from edits. This is simpler than persistent copies after every call, which would make a retained live handle unclear about its owner.

```text
definition ── derive ── edited definition
                            │
                       resolve guards
                            │
                ordered IDs and implementations
                    │                  │
            fresh execution       replay owner
                    │                  │
                    └── tk.changes / instrumentation
```

A hand-written scheduler could still assign event IDs just before execution. That would leave inspection and replay to invent their own identities. Instead, each active entry contains both its ID and pass. A fresh run and replay consume the same selection. The step's name follows its replacement while its ID stays fixed. Insertion never renumbers later steps. A filtered-out or disabled occurrence produces no completion event.

```text
select the enabled entries for the current context
compare active IDs and pass identities with the saved prefix
restore the longest retained matching boundary
for each remaining entry
    execute its pass under its own ID
    capture its change decision and evidence
    retain only requested boundaries
```

An edit within a nested plan must not reuse a stale parent checkpoint. Use a conservative boundary when a mutable nested definition could change independently. Immutable inputs and callbacks used by custom passes remain the caller's responsibility. A source revision or different semantic facts require an appropriate new owner.

## 4. What belongs to each compiler?

| Component | Shared part | Local part |
| --- | --- | --- |
| Ordinary toolkit pipeline | Order, fragment, per-step guards and instrumentation | Ordered execution on a function or module |
| Typed | Same plan, step identities and replay | Pass catalogue, O1/O2 choices, tree invariants and evidence |
| JavaScript | Stable IDs on the plan | Mandatory retyping and optional profile-driven passes |
| Mid | Same order and step editing | Inlining, per-function execution, escape facts, conditional continuations and legal transforms |
| Backend | Nested ordinary pipelines | Required target legalization and bounds policy |
| Workbench | Iterate and describe handles | Select printable data and resolve contextual help before crossing a worker boundary |

```ts
const checked = mid.standard.derive('inspect')
checked.steps().get('function/licm').before(audit)
checked.steps().get('function/after-licm/gvn').disable()
checked.run(ownedModule, facts)
```

The module inliner can be disabled, but replacing it with a function pass would destroy its cleanup protocol. Mid enforces this rule. When inserting after a predicate, place the insertion after the entire continuation. When inserting beside a conditional child, inherit its dependency. Multiple children depend on the same head decision. Ordinary pipelines need no knowledge of LICM or the inliner. A generic framework for heterogeneous control flow would add requirements no second client currently has.

## 5. Migration and validation

1. Introduce the shared view, typed stages and operation handles. Migrate all compiler and browser consumers and update the guide. Preserve the fast lookup in instruction construction and implicit parameter handling.
2. Replace bulk mutation by name with editable step handles. Move ID assignment into the definition. Make runtime selection common to direct execution and replay. Migrate Typed, JavaScript and backend inspection.
3. Supply Mid presets and a shared editor with local scheduling constraints. Remove the previous free-standing constructor, description helper and parallel editor. Validate ownership when two variants run against the same source.
4. Exercise the smallest examples with type checks, both checks modes, distribution and QuickJS. Compare repeated occurrences on a fresh and a replayed module. Run the integrated Gate checkpoint from `e592c86`, keeping all reached native clients. Report experiments separately from correctness.

A type regression test should fail to compile when a string is used for a numeric stage, even through a filtered view. Runtime tests should verify that declarations are passive, order is stable across insertion, documentation is isolated and a late edit reuses the correct prefix. A control experiment should distinguish the first and second fold while keeping behavior correct. Compare against independent language results, without a byte-identity requirement. The original manual, tutorial and examples need to agree on the breaking changes. Historical ticket artifacts retain the APIs of the revisions they document.

### Later

- Selecting globally optimal pipelines automatically requires a workload and target objective.
- Asynchronous graph execution needs a separate cancellation and instrumentation model.
- A schema for exchanging executable callbacks between hosts would introduce a new trust boundary.

## 6. Implementation and migration reference

### What a caller owns

A compiler definition, an occurrence and an execution record have different lifetimes. `O1` and `mid.standard` are shared definitions. Derive a private variant before applying fragments or mutating any step. `steps()` takes a snapshot of membership. The handles selected from it continue to affect the same plan. Getting a new view after an insertion includes the new step. Each execution binds the enabled state of every step once. A change made inside an observer is visible to the next binding. Help functions run when a caller requests context-dependent documentation.

An execution result is evidence about a particular invocation. `result.steps` is an array whose entries have `slot`, `name`, `changed` and `evidence`. It records the enabled sequence as it ran. A later change to the plan cannot make a skipped occurrence appear in an old result. A caller that needs the original declaration set as data should retain `plan.steps().describe()` at the point of execution.

| Previous call | Current call | Reason |
| --- | --- | --- |
| `graph.stageNamed(k)` | `graph.stages().get(k)` | Preserve the key's result type through lookup |
| `ir.opNamed(k)` | `ir.ops().get(k)` | One indexed view for inspection and lookup |
| `set.ruleNamed(k)` | `set.rules().get(k)` | Resolve the first remaining rule in traversal order |
| `pipeline.steps` | `pipeline.steps()` | Inspect the occurrence as well as its implementation |
| `pipeline.replace(name, pass)` | `plan.steps().get(id).replace(pass)` | Replacement affects one visit |
| `pipeline.remove(name)` | `plan.steps().get(id).disable()` | Keep the occurrence available for inspection and reactivation |
| `owner.run(plan, { slots })` | `owner.run(plan)` after declaring IDs | One source of identity |
| `midStrategy(name)` | `mid.standard.derive(name)` | Isolate edits from the preset |
| `optimizeMid(ir, facts, choice)` | `plan.run(ir, facts)` | Execute the selected plan |
| `midOptimizer(input, facts)` | `mid.replay(input, facts)` | Own a stable input at a reusable boundary |
| `midStrategy` option or Elixir stage | `midPlan` | Pass a preset or a derived plan |
| `compiler(project, 'O1')` | `compiler(project, O1)` | A Typed graph input is always a Pipeline |

The final compiler interfaces accept plan values only. The Typed CLI decodes preset names and comma-separated pass lists. The corpus driver uses its own colon-separated format. The Workbench validates its selection, derives a named preset and disables the requested handles. The graph and replay engine never receive a settings record or interpret a string. Equivalently, use `mid.baseline` or `mid.standard` directly. These presets supply the same interface as any derived Mid plan.

For a bulk change, explicitly select the set you intend to edit. This keeps the unit of mutation the same for one occurrence and many.

```ts
import { O1 } from './apps/typed/src/browser.ts'
import { mid } from '@go-go-golems/ctk-mid'

const omit = (id: string) =>
  (plan: { steps(): { get(key: string): { disable(): unknown } } }) =>
    plan.steps().get(id).disable()

const late = O1.derive('late').use(omit('4:fold'))
const loops = mid.standard.derive('loops').use(omit('function/licm'))
const neither = O1.derive('neither')
for (const step of neither.steps().filter(s => s.name === 'fold')) step.disable()
```

The structural type states the only capability this fragment uses. The test in `packages/mid/test/opt.test.ts` applies one instance of that fragment pattern to an ordinary pipeline and to Mid. No scheduler needs to implement a generic operation named after another IR.

### How to add a scheduler

1. Use `tk.pipeline` when a pass can apply itself directly to the current function or module. Add a context as the third argument when callbacks need runtime facts. `run(target, context)` and `owner.run(plan, { context })` share the same selection. Guard decisions alone may vary across replays. If context changes the meaning of a retained pass, replace the owner.
2. Extend `Plan<P, C, R, Settings>` only when scheduling has different semantics. `P` names or implements a pass, `C` supplies invocation facts, `R` names the regions and `Settings` describes definition parameters. Populate the order through `add`, validate proposed edits in `check` and return default documentation from `passHelp`.
3. Implement `derive` by creating a new definition, calling `copyTo` and copying local settings. Mutable private state needs separate ownership. Mid appends observers by replacing an immutable list. Callbacks and ordinary pass implementations are shared. A nested sequential pipeline is itself an editable definition and therefore needs an independent copy.
4. Use `bind(context)` once per execution. Each bound entry carries the ID, implementation, region and resolved switch. A sequential scheduler filters disabled entries. Mid retains those entries so its observers can distinguish suppression from a false change predicate.
5. Place stable replay boundaries at points where a private copy has sufficient state to continue execution. Mid materializes two ordinary pipeline entries. Only the first boundary is cached. This avoids retaining an escape analysis that refers to a different module.

```text
                editable Mid plan
                        │
             bind facts and controls
                        │
   inline and cleanup in callee-first order
   or declaration-order cleanup without inline
                        │
            retained module checkpoint
                        │
          rebuild whole-program escape facts
                        │
        for each function, visit its whole region
         head changed? ── yes ── run its children
               │                       │
               no                      │
               └──── next head ◀───────┘
```

The distinction between a child and the next head matters. An audit inserted next to `function/after-licm/gvn` runs only after a successful LICM change. The same audit inserted after `function/licm` follows the whole conditional, so it runs even when LICM changed nothing. A disabled head and an executed but unchanged head both skip their children. Mid records different reasons.

## 7. Measured validation

The [comparison script](../scripts/06-compare-plans.mjs) runs four definitions on the 50 projects that use Typed's standard case generator. Candela has its own driver and is outside this experiment. Each pair starts with O1 and a fresh graph. After demanding the baseline image, the script assigns the derived plan to the pipeline stage, requests the optimized IR and image again, validates the trees and compares each entry with the original r0 evaluator. The control runs an unmodified derivative. This isolates the effect of changing occurrence membership from the act of deriving a new plan.

| Disabled visits | Reused steps | Executed steps | Projects with larger images | Aggregate image change |
| --- | ---: | ---: | ---: | ---: |
| None | 400 | 0 | 0 | 0 bytes |
| `1:fold` | 50 | 300 | 6 | +52 bytes |
| `4:fold` | 200 | 150 | 1 | +24 bytes |
| Both | 50 | 250 | 15 | +212 bytes |

Each O1 definition has eight occurrences. Removing index 4 leaves indices 0 through 3 reusable and three later occurrences to execute. Across 50 projects these are the 200 reused and 150 executed entries above. The result measures reuse and image size. Wall time, runtime speed and the cost of each pass require a separate timing run.

Only `constants` grew when the second fold alone was removed. In eight projects neither individual edit increased size yet removing both did. For example, `chess-search` grew by 24 bytes only in the joint experiment. Across all projects the joint increase exceeds the sum of the individual increases by 136 bytes. Evaluate combined policies directly.

For each variant 3,316 cases agreed, zero produced a disagreement and four exceeded the statement budget. The [detailed results](../sources/comparison.txt) identify the same four calls of `my-analysis/f` on the input and the resulting IR. The flag was false and `x` was one of −6, −10, −194 and −40. [The program](../../../../../../apps/typed/corpus/my-analysis/main.typed) sets `a = 0` and `b = x + 1`, then advances `a` by `x + 2` while `a < 100`. All four increments are negative. Even with signed 32-bit wraparound, reaching the lower boundary requires more than 11 million iterations for the largest magnitude increment, 192. Both sides exhausted the standard 20,000-statement check and the follow-up using the evaluator's 200,000-statement default. Those cases remain inconclusive.

### Reproduce from the repository root

The ticket includes a Gate suite and scripts. Run the local comparison with the standard project dependencies in place and no other local Gate links. The unlink command removes this worktree's local links.

```sh
npm run gate -- link ttmp/2026/12/14/CTK-ARCH-004--composable-handles-and-shared-optimization-plans/gate
npm run gate -- test --here --base e592c86 --suites task/editable-plans
npm run gate -- unlink
```

The same suite executes the ten JavaScript blocks from the API design and optimization study guides in document order. The [focused verdict](../sources/qualify.txt) also includes the Workbench smoke tests, [Chromium observations](../sources/browser.txt) and Mid checks. See the [diary](../log/01-implementation-diary.md) for the full commands and qualification history.

### Qualification after removing selector unions

The compiler consumes a plan object throughout. The [client check](../scripts/08-typed-clients.mjs) requests the `constants` project through the Typed CLI by preset and by explicit pass sequence. It also drives the corpus command, which has different delimiters for multiple schedules. Both the O1 preset and `cfg:fold:dce` passed all 40 cases on that project. Inspect the [client output](../sources/typed-clients.txt), [final focused checks](../sources/values.txt) and [ticket suite](../sources/clients.txt). The corpus comparison yielded identical counts and size deltas after the compiler stopped accepting the external selection formats.
