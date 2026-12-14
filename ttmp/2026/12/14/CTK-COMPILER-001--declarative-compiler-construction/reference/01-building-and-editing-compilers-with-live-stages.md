---
Title: Building and editing compilers with live stages
Ticket: CTK-COMPILER-001
Status: active
Topics:
    - tooling
    - testing
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/halide/src/assembly.ts
      Note: Independent assembly targets
    - Path: repo://apps/halide/src/browser.ts
      Note: Plan and direct execution
    - Path: repo://apps/minikanren/src/compile.ts
      Note: Independent search plans
    - Path: repo://apps/query/src/compile.ts
      Note: Policy controls
    - Path: repo://apps/typed/src/compiler.ts
      Note: Replay and machine outputs
    - Path: repo://packages/toolkit/src/stages.ts
      Note: Live stage and graph interfaces
ExternalSources: []
Summary: Hands-on guide to declaring compiler stages, choosing independent results and checking invalidation in four real front ends.
LastUpdated: 2026-12-14T12:21:04.91359721-05:00
WhatFor: Build a new compiler on the shared stage graph and check how it responds to edits.
WhenToUse: When adding a frontend, introducing a new intermediate representation or connecting an editor.
---

# Building and editing compilers with live stages

A compiler input often changes while the user is working. Replacing the source of a program invalidates its syntax tree. Changing the policy used to choose a join order leaves that syntax tree valid. A filter receiving a second image of the same shape may need no recompilation at all. A good declaration makes these three cases distinguishable in the program itself.

This chapter uses the synchronous stage graphs in the compiler toolkit. The supported inputs are acyclic declarations with distinct stage names, well-formed application values as defined by each frontend, and producer functions that finish synchronously. The caller owns a graph for one editable compilation. Treat values obtained from it as borrowed. Changes to the interior of a JavaScript object do not advance dependency versions.

## 1. Separate the declaration from the demand

A **stage** is a named calculation with a declared list of inputs. The order of names in that list is the order of arguments supplied to the calculation. A **handle** is a stable object giving the author and the consumer access to the stage's description. An **output** is an existing stage that the author has labeled for selection.

Consider the image compiler. It has one calculation for the required pixel regions, one for allocating intermediate storage, and two different operations that consume the resulting plan.

```text
kernel ──► algorithm ──┬──────────────► plan ──────► direct ──► function(pixels)
                       │                  ▲  │
shape ────────────────►domain ────────────┤  └──────► mid ──┬─► x64
schedule ─────────────────────────────────┘                 └─► a64
```

Read the declaration from left to right. The arrows show input dependencies. A request for one output traverses those arrows in reverse. Reading `direct` requires `plan`. It never visits either assembly target. The browser entry supplies the graph through `mid` and `direct`. The optional `withAssembly` extension adds the final two targets.

```ts
import { compile } from '@go-go-golems/ctk-halide/browser';

const graph = compile({ width: 1, height: 1 });
const outputs = graph.stages().filter(stage => stage.label !== undefined);

for (const stage of outputs) {
  console.log(stage.name, stage.label, stage.dependencies, stage.runs);
}

const filter = graph.stageNamed('direct');
console.log(filter.help().summary);
const executeFilter = graph.get(filter.name);
const pixels = Uint8Array.from([1, 2, 3, 4, 5, 6, 7, 8, 9]);
console.log(executeFilter(pixels).output[0]); // 45
```

Here the default kernel computes three horizontal sums and adds those sums vertically. One output pixel therefore requires nine input bytes. The declaration, enumeration and help lookup run no stage producers. The first `get` builds a reusable function. The function's invocation computes pixels. Its next invocation allocates fresh output and scratch storage.

The expression `graph.get(filter.name)` preserves the literal key `'direct'` in TypeScript. An arbitrary element of `graph.stages()` may have any declared stage name. If a viewer uses those names to retrieve heterogeneous values, it must choose a result-specific projection. Sending the handles themselves across a worker boundary would lose their behavior. Copy the few fields the viewer needs at the time it needs them.

## 2. Author a direct route and an intermediate representation

Start with the representation both routes actually share. For the image compiler this is a `Plan`, which contains the checked regions, slot assignments and the ordered groups of loop fills. It is enough to perform the serial computation and to generate explicit Mid loops. The compiler need not generate Mid to find the pixels needed by a serial execution.

The following fragment reconstructs the two declarations in `apps/halide/src/browser.ts`. In that module `algorithm` resolves the kernel, `domain` computes its regions, `schedulePlan` creates the plan and `lower` emits the Mid program. These functions are already ordinary application code.

```ts
const graph = tk.graph('image pipeline')
  .doc({ summary: 'Compile an integer image filter.' })
  .node('kernel', () => kernel)
  .node('algorithm', ['kernel'], algorithm)
  .node('shape', () => shape)
  .node('domain', ['algorithm', 'shape'], domain)
  .node('schedule', () => schedule)
  .node('plan', ['algorithm', 'domain', 'schedule'], schedulePlan)
  .node('direct', ['plan'], plan => (pixels: Uint8Array) => execute(plan, pixels))
  .node('mid', ['plan'], lower);

graph.stageNamed('plan').output('Loop plan').doc({ summary: 'Inspect storage and fills.' });
graph.stageNamed('direct').output('Serial filter').doc({
  summary: 'Apply the current schedule to a packed image.',
  examples: ["graph.get('direct')(pixels).output"],
});
graph.stageNamed('mid').output('Mid program').doc(({ revision }) => ({
  summary: 'Inspect verified Mid loops.',
  detail: revision === undefined ? 'Current plan' : 'Revision ' + revision,
}));
```

The dependency list is the only place that declares what invalidates a stage. If a callback captures an editable schedule through a closure, the graph has no way to notice an edit. Declare that schedule as an input. Configuration that stays fixed for the entire life of the compiler can remain in a closure. An example is the optional pass evidence callback used by Typed.

The label is optional. An internal stage can have help without appearing in an editor's output menu. A user may ask for dynamic help with `graph.stageNamed('mid').help({ revision: 2 })`. Calling `help` invokes the documentation provider. Keep that provider free of compilations or data requests if the intended use is cold inspection.

### Extending the same graph with independent targets

```ts
import { compile, withAssembly } from '@go-go-golems/ctk-halide';

const image = withAssembly(compile({ width: 3, height: 3 }, { kind: 'rolling' }));
const x64 = image.get('x64');
const arm = image.get('a64');
console.log(image.stageNamed('mid').runs); // 1
console.log(image.stageNamed('direct').runs); // 0
```

Read `apps/halide/src/assembly.ts`. The extension keeps the widened TypeScript type by returning the graph from chained `node` declarations. The Mid module describes exports, memory, imports and features. The IR holds mutable functions. Each backend call receives the original metadata and a private `program.ir.clone()`. Both targets legalize and optimize that copy. Reusing the cached IR directly would let whichever backend ran first change the next backend's input.

Assembly is a string result. For an actual native invocation use `nativeSession(image.get('plan'), image.get('mid'))` from the main package. Call `session.run(pixels)` with the matching byte buffer, then call `session.close()` in a `finally` block. This host path requires the native build tools. The browser entry excludes it. The first example's one-pixel input applies only to the one-pixel shape.

## 3. Decide whether an edit belongs in the graph

Use `set` for an input whose replacement changes a compiled result. A replacement advances its version immediately. Dependent producers run only when their values are next demanded. Use `invalidate` to drop an assignment and request the original producer's value on the next read. Both can affect intermediate stages as well as inputs.

```text
on demand(name):
    visit the declared inputs in order
    if this stage has a fixed assignment, use it
    if every observed input version still matches, reuse the cached result
    otherwise invoke the producer with the current input values
    remember the versions, advance the stage version and count one completion
```

An explicit assignment is distinct from computation. In the tutorial's recorded edits, `set('source', text)` causes parsing and its downstream consumers to run. The source producer itself stays fixed. A second assignment of an equivalent value also changes the version. An editor that wants to avoid equivalent edits can compare its own inputs.

### Typed uses an optimizer session per initial module

```ts
import { compiler, projectFrom, resolvePlan } from '@go-go-golems/ctk-typed/browser';

const project = projectFrom('arith', {
  'main.typed': 'function add(x: i32): i32 { return x + 3 * 4; }',
});
const graph = compiler(project, 'O1');
const initial = graph.get('optimized');
const edit = { name: 'O1', disabled: ['4:fold'] };
const slots = resolvePlan(edit).slots;
const next = graph.set('pipeline', edit).get('optimized');
```

Typed defines its own IR and RV32 path. Its graph places the optimizer owner downstream of `r0`. The pipeline is an input to the invocation of that owner. Changing the pipeline recomputes `optimized` while retaining the owner. Changing the project constructs a new initial module and therefore a new owner.

The resolver assigns occurrence IDs before filtering the pipeline. Disabling `4:fold` leaves `1:fold` enabled. On the constants corpus case the replay fixture observes four reused passes and three newly executed passes after this edit. There is one completed graph producer in that edit. The pass count comes from the optimizer's own evidence. These two units of work answer different questions.

### Query compares strategies under an editable policy

The graph distinguishes `source`, `file` and `policy`. File names enter at binding because operator source positions use them. The policy first enters at `chosen`, after logical rewrites. The CLI, strategy and editors use the same `policyParams.cost` and `policyParams.choice` declarations in `apps/query/src/compile.ts`. A control's `read` validates a supplied choice and returns its default when no choice is supplied. Its `control` method provides the options and their help.

```ts
const g = compiler(source, { file: 'uni.sql' });
const individual = g.set('policy', { cost: 'work', choice: 'query' }).get('physical');
const collective = g.set('policy', { cost: 'work', choice: 'module' }).get('physical');
```

For this example import `compiler` from `apps/query/src/index.ts`. The sample policy executes candidate plans at the catalog's declared sizes. The fixture in `apps/query/test/checks.test.ts` uses the scaled statistics shared by the workbench comparisons. The sampled strategy prefers `optimizer` for `names_by_course` and `syntactic` for `department_load`. Module-wide choice selects `syntactic`. The first query does more work on the same sample after the scope change. The actual database still yields Bert and Ann in Logic, then Cleo in Music. Department loads remain Math 2 and Arts 1.

The cost function may lower and run candidate plans to make its decision. A cold `physical` endpoint only means the final graph producer has not run. It cannot tell an observer how much work the candidate comparison has done.

### miniKanren separates plan construction from execution

The frontend accepts a structured query. Its checked plan resolves variables and compiles recursive calls into procedure instructions. The optional specialization proves where a term is ground, which permits index selection and omission of redundant occurs checks.

```ts
import { compile, either, eq, run, v } from '@go-go-golems/ctk-minikanren';

const q = v('q');
const graph = compile({ names: ['q'], body: either(eq(q, 'x'), eq(q, 'x')) });
const plan = graph.get('checked');
const one = run(plan, { limit: 1 });
const two = run(plan, { limit: 2 });
const specialized = run(graph.get('specialized'), { limit: 2 });
```

The first two calls run the same compiled plan against separate search states. The second call retains both duplicate answers. A bounded comparison uses the same answer limit and compares ordered tuples and stop reasons. Machine step limits measure the work available to each implementation. Different plans may spend that work differently. `apps/minikanren/test/recursive.test.ts` repeats this experiment on a recursive query and then replaces it with an exhaustive split relation.

## 4. Reproduce the edit measurements

The ticket's [script](../scripts/01-demand.mjs) requests each endpoint, repeats it, edits a policy or changes a runtime choice, and replaces the source. It records the stages whose completed call counters changed and checks the expected answers. It uses the existing gate scheduler with a ticket-only suite.

```sh
npm run gate -- link ttmp/2026/12/14/CTK-COMPILER-001--declarative-compiler-construction/gate
npm run gate -- test --here --base 207a9bd --suites compiler/demand
npm run gate -- unlink
```

Run these commands from a checkout of the implementation branch with no other local Gate links. The base is the start of this worktree. The [captured output](../log/01-demand.txt) and [verdict](../log/gate-routes.log) contain the measurements. These are completed producer calls, independent of wall-clock time.

| Compiler | First value and producer count | Repeat | Edit and producers | Replacement and producers |
| --- | --- | --- | --- | --- |
| Typed | 13, five | 13, none | 13, `optimized` | 16, `r0`, `optimizer`, `optimized` |
| Halide | 45, seven | 45, none | 45, `plan`, `direct` | 8, `algorithm`, `domain`, `plan`, `direct` |
| Query | [2, 3], eight | [2, 3], none | [2, 3], `chosen`, `physical` | [3], `syntax`, `logical`, `rewritten`, `chosen`, `physical` |
| miniKanren | one x, two | two x, none | two x, `specialized` | one y, `checked`, `specialized` |

The repeated miniKanren request changes only the answer limit. Thus all four repeated demands avoid further compilation, even though one execution returns more answers. Qualification against independent oracles and fresh compiler instances lives in each application's public test suite. This small script provides a concise way to inspect the dependency boundaries.

## 5. Review checklist

- Can a caller list all outputs and their help before compilation starts?
- Does the earliest stage that reads each editable option name it as a dependency?
- Can a single output be requested without constructing unrelated targets?
- Does each mutating backend own an independent IR copy?
- Does the test compare real output against a known result and a fresh graph after an edit?
- Are producer counts reported separately from pass replay, query work, search steps and execution time?

See `packages/toolkit/src/stages.ts` for the implementation and section 15 of `packages/toolkit/docs/guide.md` for the public API. The [design and review guide](../design-doc/01-declaring-compiler-routes-from-source-to-independent-outputs.md) explains the alternatives considered. The [implementation diary](../log/02-compiler-declaration-implementation-diary.md) records individual commits and test requests.
