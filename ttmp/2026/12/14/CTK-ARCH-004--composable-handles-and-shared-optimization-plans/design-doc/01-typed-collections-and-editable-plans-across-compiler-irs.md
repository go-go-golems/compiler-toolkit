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
    - Path: repo://packages/mid/src/opt/pipeline.ts
      Note: Conditional execution
    - Path: repo://packages/toolkit/src/pass.ts
      Note: Ordered execution
    - Path: repo://packages/toolkit/src/replay.ts
      Note: Prefix validity
    - Path: repo://packages/toolkit/src/stages.ts
      Note: Stage ownership and typed lookup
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
