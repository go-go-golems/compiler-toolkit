# Designing and refactoring JavaScript APIs

Read this before introducing or changing a compiler API. Start by writing the smallest useful
caller, a caller that extends it, and a caller that inspects it without running it. The examples
below build on each other. They use trusted synchronous JavaScript compiler definitions and
programs within the chosen IR's domain. A saved project is data. Never evaluate JavaScript
read from an imported project.

The [guide](guide.md) describes the public methods. This document explains how to decide which
methods belong in a design.

## 1. Give the program a grammar

```js
import { tk } from '@go-go-golems/compiler-toolkit'

const ints = tk.ir('ints')
  .use(tk.frag.cfg)
  .op('add', { args: 2, eval: ([a, b]) => (a + b) | 0 })
  .doc({ summary: 'Wrapping additions of signed 32-bit integers.' })

function build() {
  const m = ints.module()
  m.fn('twice', ['x'], (b, x) => b.ret(b.add(x, x)))
  return m
}

build().run('twice', [21]) // 42
```

The operation defines the arity and meaning once. The builder creates the SSA value, links its two
uses, and records its origin. The function body runs while constructing IR. The evaluator runs
when interpreting the operation. A record of the two arguments would be sufficient to transport
them, but would leave each author responsible for maintaining the use lists.

**Choose the representation from the semantics.** A dependency graph models cached compilation
stages. An ordered pipeline models repeated transformations. A control-flow graph models branches
and loops inside a function. For an immediate effect such as writing a memory word, a checked
method on the owning runtime is sufficient. Do not introduce deferred execution just to get a chain
of calls. A terminal operation should say when work happens.

## 2. Extend a component where its behavior lives

```js
const arithmetic = tk.fragment('arithmetic')
  .builder({
    twice(x) { return this.add(x, x) },
  })
  .doc({ summary: 'Derived operations for IRs that provide add.' })

ints.use(arithmetic)
const m = ints.module()
m.fn('fourTimes', ['x'], (b, x) => b.ret(b.twice(b.twice(x))))
m.run('fourTimes', [3]) // 12
```

A local helper is the simplest way to reuse one expression. Choose a fragment when several
definitions want the same vocabulary on their builders or values. It composes existing
operations and leaves their analysis and lowering intact. Use `ir.extend(names, fragment)` for
value behavior specific to certain operations. Avoid adding a method to every IR for a
single language's convention.

## 3. Compose behavior, then bind parameters

```js
const samples = []
const enabled = tk.param('enabled').boolean().default(true)
  .doc({ summary: 'Record one sample per function.' })

const census = tk.pass('census')
  .params({ enabled })
  .needs({ count: tk.analysis('count', f => f.values().length) })
  .run((fn, analyses, options) => {
    if (options.enabled) samples.push([fn.name, analyses.count])
  })
  .doc(({ params }) => ({
    summary: params.enabled ? 'Count values per function.' : 'Sampling is disabled.',
    examples: ['census.with({ enabled: false })'],
  }))

const measured = tk.pipeline('measured', ints).use(census, tk.std.dce)
const quiet = measured.derive('quiet')
quiet.steps().get('0:census').replace(census.with({ enabled: false }))
build().apply(quiet)
build().apply(measured)
```

`with` binds a separate configuration. The function callback runs per invocation. The analysis
is computed when requested and cached per function revision. For an ordered list of passes use
the existing pipeline. Use a named occurrence when the author must edit only one of two calls
to the same pass. A pass name alone cannot distinguish them. Give the local edit to the
selected handle. Keep whole-plan operations such as `derive`, `seal` and `use` on the owner.
Apply the same fragment to multiple IRs when it needs only the shared step interface.
A scheduler owns its legality checks and the execution of its regions.

Record effects deliberately. A pass that appends to `samples` has an external effect which a
reused replay prefix will not repeat. For reproducible comparisons, capture evidence with the
checkpoint and distinguish reused evidence from fresh executions. Keep a shared input immutable,
clone before mutating a branch, and replace side-table payloads rather than mutating shared data.

## 4. Declare demand and keep inspection passive

```js
const g = tk.graph('arithmetic')
  .doc({ summary: 'Compare the original program with one optimization policy.' })
  .node('raw', build)
  .node('policy', () => quiet)
  .node('optimized', ['raw', 'policy'], (raw, policy) => raw.clone().apply(policy))
  .node('answer', ['optimized'], m => m.run('twice', [21]))

g.stages().get('raw').output('Before passes')
g.stages().get('answer').output('Result').doc(({ revision }) => ({
  summary: 'Run twice(21).',
  detail: revision === undefined ? undefined : `Source revision ${revision}`,
}))

const outputs = g.stages().filter(stage => stage.label !== undefined)
outputs.map(stage => stage.help({ revision: 1 })) // no compilation
g.get('answer')                                  // 42
g.set('policy', measured).get('answer')          // 42, same raw module
g.runs('raw')                                    // 1
```

Expose the stage itself. It has identity, dependencies, documentation and observed run counts.
Use the same `get`, `filter`, `map` and `describe` operations on stages, operations, rules and steps. A collection earns its place when keyed lookup and passive descriptions share an identity. Keep plain arrays for ordinary lists. A read of declarations or help must not invoke a
stage, start training, load a backend or consume a search stream. A request for a specific output
drives evaluation. Represent each input that affects the result as a dependency.

## 5. Resolve help next to the live component

```js
ints.ops().get('add').doc(({ value }) => ({
  summary: 'Add and wrap to 32 bits.',
  examples: ['b.add(x, x)'],
  highlights: value ? value.args.map(arg => arg.id) : [],
}))
const suggestions = ints.complete('ad')
const add = g.get('raw').fn('twice').values('add')[0]
const help = ints.ops().get('add').help({ value: add })
const controls = census.controls()
```

Use `doc({ summary, ... })` for static help and `doc(selection => help)` for context. Author
callbacks can use the selected stage, revision, function, value or bound parameters. They must
tolerate an empty selection. Offer parameter ranges and choices through parameter definitions.
Completion should obtain signatures without resolving help. A value highlight belongs to the
selected compilation and snapshot. Send resolved text, IDs, choices and numbers through the
worker boundary. Keep closures, compiler instances and mutable IR on the compiler side.

## 6. Put the rule at the layer that knows why it holds

Mid is an IR built with the toolkit. It is the shared input of several optimizers and backends
in this repository. It has no privileged position in the graph or pass grammar.

- Use Mid when its operation semantics, memory model and calling conventions fit. C can share
  optimizations and native selectors with other frontends.
- Keep a domain representation while its own transformations are meaningful. A Halide schedule
  can drive direct execution or lowering to Mid. A logic query can finish as a search plan.
  Typed can emit its own RV32 image.
- Let a custom pass use the same inspection and parameter facilities as a built-in pass.
  Keep legality in the component that changes the program. For example, copying a Mid tail call
  into an ordinary caller can bypass its continuation. A frontend option cannot make that safe.
- Separate optional optimizations from required target preparation. Inputs describing the target
  or proven facts about the program belong to the invocation. An editor must not silently change
  those facts when disabling a pass.

## Measure a transformation before specializing a compiler

Follow [Studying a pass across modules](optimization-studies.md). Use the existing instrumentation to group
completed applications by module, occurrence and pass, and replay to isolate edits. Keep semantic
requirements with the compiler. The experiment supplies the reference results and cost model.

## Review a change

1. Write the three callers. Identify the smallest primitive they share. Name the second real
   client before moving a new abstraction into the toolkit.
2. Say when every callback runs, who owns mutable state, and which edits invalidate cached work.
   Test two variants in both orders. Include a repeated pass and a branch that stays unevaluated
   when applicable.
3. Exercise the same component from code and from an inspector. Check static and dynamic help,
   empty selections and completions. Verify that a worker receives only serializable evidence.
4. Check a negative type example and behavior on a real client. Run the repository Gate for the
   affected code. Compare program results. Record relevant speed and size measurements separately.
5. Update the public guide with the change. Remove superseded paths. If an example requires a
   new convenience method, first show why composition of existing components is insufficient.
