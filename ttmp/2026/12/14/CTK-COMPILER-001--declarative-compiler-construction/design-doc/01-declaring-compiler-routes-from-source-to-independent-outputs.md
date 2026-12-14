---
Title: Declaring compiler routes from source to independent outputs
Ticket: CTK-COMPILER-001
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/halide/src/browser.ts
      Note: Placement and lowering
    - Path: repo://apps/minikanren/src/compile.ts
      Note: Checked and specialized routes
    - Path: repo://apps/query/src/compile.ts
      Note: Cost and scope policy
    - Path: repo://apps/typed/src/passes/pipelines.ts
      Note: Occurrence selection
    - Path: repo://packages/toolkit/src/replay.ts
      Note: Checkpoint ownership
    - Path: repo://packages/toolkit/src/stages.ts
      Note: Typed lazy execution
ExternalSources: []
Summary: Declare typed outputs, edit inputs and named routes for four different compilers on one stage graph.
LastUpdated: 2026-12-14T11:11:54.189996146-05:00
WhatFor: Analysis, design and implementation guide for CTK-COMPILER-001.
WhenToUse: Before changing the implementation and when reviewing the resulting migration.
---

# Declaring compiler routes from source to independent outputs

**CTK-COMPILER-001 · CTK-ARCH-003 · Design baseline 6e5cf36**

## 1. The declaration a new author needs

A user changes the cost model of a SQL query. They expect the compiler to reconsider physical operators. They have not changed a table name or the syntax of the query. If an editor starts a complete compilation, it discards useful work. If it silently changes an option captured by a closure, a cached physical plan can describe the old model. The compiler needs a declaration that says which calculation reads which input.

An **endpoint** is a named result a client may request. Examples include a query plan, a function that runs an image filter, and a machine image. A **strategy** selects legal transformations or their settings. A **representation** defines the data and invariants a transformation expects. These concepts need to be visible to an editor as well as to ordinary TypeScript callers.

**Supported domain.** Start with the current synchronous, acyclic stage graphs in Typed, Halide, Query and miniKanren. Each graph instance has unique stage names, one owner for the current inputs, and ordinary application values at its boundaries. Execution input such as pixels and search limits can arrive after compilation. An endpoint may produce a function that accepts those inputs. The [implementation tutorial](../reference/01-building-and-editing-compilers-with-live-stages.md) includes a measured edit sequence for each graph.

## 2. Existing facilities and the missing piece

Read `packages/toolkit/src/stages.ts`. A node records a computation and an ordered tuple of dependency names. Calling `node` adds to the graph and returns its expanded static type. Keep that returned type through the chain. The type of `get('plan')` then follows from the plan callback, and the callback parameters follow from the names it depends on.

```text
declare graph         request selected output
     |                          |
 store names           ensure dependencies
 and callbacks                  |
                        compare versions
                             /      \
                       unchanged   changed
                          |           |
                       return      run callback
                       cached      publish value
```

`set` fixes a value and advances its version. It does this even for a new value with the same meaning. `invalidate` releases the assignment and causes the original computation to run on demand. `runs` counts computations, not visits or cost. Treat stage values as borrowed. If a pass edits the result of another stage, work on an independent copy. See CTK-CORE-001 for the limit of cloning mutable side-table payloads.

`tk.pipeline(name, ir)` describes an ordered set of transformations. `derive` and `use` return new definitions. `tk.replay` saves boundaries for one stable input. `tk.param` and `.doc(...).help()` supply author-written controls and help. These mechanisms already implement much of a compiler declaration. Another scheduler or duplicated stage list would introduce a second place to express invalidation.

**Baseline measurement.** CTK-ARCH-003's `scripts/01-inspection.mjs` obtained nine Typed and seven image stage names with zero callback runs. No stage in those two instances supplied a nonempty summary. Two small graphs with identical public name, summary and run records returned different values after the same edit because their edges differed. The migrated graphs supply these summaries and expose their exact input edges through stage handles.

## 3. Constructing the compiler with stage handles

Use typed functions to implement transformations. Declare the graph once in the application entry point. Mark its outputs directly on those stages. Each `Stage<K>` is a `Documented` definition with stable identity. Retrieve the same handle from `g.stageNamed(name)` or from `g.stages()`. The name type `K` is the union of the graph's keys, so a spelling error is visible at the call site. Both `g.get('optimized')` and `g.get(g.stageNamed('optimized').name)` retain the concrete value type. Enumeration returns a heterogeneous list, so reading `g.get(s.name)` there gives a union of all possible results. A viewer must choose its projection accordingly.

| Public operation | Result | Purpose |
| --- | --- | --- |
| `g.doc(spec)` | graph | Define contextual or fixed compiler help |
| `g.stages()` | readonly list of `Stage<K>` | Enumerate in declaration order |
| `g.stageNamed(name)` | `Stage<K>` | Select an existing stage |
| `s.output(label)` | same stage | Add or replace its user-facing label |
| `s.doc(spec)` | same stage | Supply static help or a callback |
| `s.help(selection)` | `Help` | Invoke that callback on demand |
| `s.name`, `s.dependencies` | key and copied ordered input keys | Inspect the actual declaration |
| `s.assigned`, `s.runs` | boolean and completion count | Read live assignment and evaluation state |
| `s.label` | string or undefined | Distinguish selectable outputs from internal stages |

The first prototype exported separate records for outputs and topology. Every application then had to correlate two lists with a third object for documentation. A single handle keeps those operations together and permits direct composition with `map`, `filter` and `find`. The collection and each dependency array are copies. The handles themselves stay live. Reading any of these fields does not execute a producer or a help callback. Convert observations into plain data explicitly before crossing a worker boundary or comparing two revisions. Keep `TargetInfo` in Workbench for runnable outputs.

A graph may expose several routes for the same input. A node depending on every candidate evaluates them all before its own callback runs. Request an endpoint directly when a user chooses one route. When a strategy compares several candidates by cost, evaluating the alternatives is intentional.

### A declaration read by two clients

The following excerpt illustrates the actual graph methods, with shortened help text.

```ts
const graph = compiler(project, 'O1')
graph.stageNamed('optimized')
  .output('Typed IR')
  .doc({ summary: 'Inspect the selected pipeline result.' })
graph.stageNamed('image')
  .output('RV32 image')
  .doc(({ revision }) => ({ summary: 'Machine image', detail: String(revision) }))

const menu = graph.stages().filter(s => s.label !== undefined)
const help = graph.stageNamed('image').help({ revision: 2 })
const candidate = graph.get('optimized')
```

An editor can read the labels and help without constructing an image. The command line reads `candidate.module` with its concrete type. Keep named strategy validation in `resolvePlan`. Labels cannot specify pass order or legality.

### Worked example with Query

`apps/query/src/compile.ts` now separates the initial `CompileOptions` into editable graph inputs. The logical stage binds names and uses the file for positions. `rewritten` applies rules to a clone. `chosen` clones again and invokes `strategy`. `lower` in `apps/query/src/lower.ts` reads the selected physical operators and supplies required sorts. The following pseudocode shows the implemented input dependencies.

```text
source ---> syntax --+
   |                 |
   +--------------> logical -----> rewritten
                     ^   |             |
file ----------------+   +-------+-----+
                                 v
policy ----------------------> chosen -> physical

chosen(rewritten, original, policy):
    decision = strategy(original, policy)
    return rewritten.clone().apply(decision)
```

Keep one logical calculation. Its inputs are syntax, source and file. The policy input contains `cost` and `choice`. The current options include estimated or sampled work cost, and per-query or module-wide selection. Query owns the meaning of equivalent policies. Suppress redundant edits there if the editor has already established equality.

In CTK-ARCH-002, `scripts/02-policy.mjs` attached a second output for comparison only. Four fresh compilations ran the four prefix callbacks 16 times. The edited graph ran those four callbacks once each. Ranking and physical lowering still ran four times, including after assigning an equivalent policy. Ordered result rows agreed. The small aggregate did not force a different join order. The migrated graph now exercises the scaled university corpus in `apps/query/test/checks.test.ts`. Its sampled strategy chooses `optimizer` for `names_by_course` when queries are independent. Module scope chooses `syntactic` for every query. The two plans do different amounts of work and agree with the same ordered result rows.

## 4. Four implementations that constrain the design

### Typed establishes identity and custom code generation

`apps/typed/src/compiler.ts` uses a project to produce the initial Typed representation `r0`. That stage owns an optimizer session. Pipeline edits are inputs to the invocation of that optimizer. Its output can feed its own RV32 selector, allocation and encoding. This is a complete compiler without the shared Mid backend.

```text
project -> r0 -> optimizer
                     |
pipeline --------> optimized -> rv32 -> machine
                                |          |
                                +--> image <--+
                                       |
                                     listing
```

Read `apps/typed/src/passes/pipelines.ts`. `PASSES` is the catalog. `PIPELINES` stores named orders. `resolvePlan` numbers occurrences before filtering disabled ones. Disabling `4:fold` must leave `1:fold` active. Generic `Pipeline.remove('fold')` removes all matching names. It is the wrong operation for this edit. The browser entry exports `resolvePlan` to let CTK-LAB-002 preserve these identities.

The existing replay fixture in `apps/typed/test/replay.test.ts` expects four reused passes and three newly executed passes after disabling the second fold. Changing the input project creates another optimizer owner. Expose both reusable `optimized` and machine results. Inspecting the former must leave selection and emission cold.

### Halide separates the algorithm from storage

Read `apps/halide/src/browser.ts`, `plan.ts`, `mid.ts` and `assembly.ts`. Kernel definitions and shape determine the domain. Schedule determines the placement of intermediates. A direct executor consumes a plan and pixels, while the native compiler consumes the same plan through Mid. A new frame of pixels of the same shape should require no compilation. A cold Mid stage means no lowering ran. It does not mean the browser bundler excluded the Mid package or any native imports. The browser subpath imports the Mid package. It excludes both the native session and the assembler extension. A placement edit should change plan and demanded downstream results without reconstructing the algorithm.

The `direct` stage returns a callable. `withAssembly` extends an existing graph with `x64` and `a64` outputs that both depend on `mid`. The CTK-ARCH-002 `05-routes.mjs` probe demonstrated shared lowering for two assembly targets. In TypeScript, keep literal target names through chained declarations. Avoid a loop that discards the widened return type. Pass a clone to each mutating backend.

### miniKanren separates compilation from search

`apps/minikanren/src/compile.ts` takes a structured query with relation definitions. It builds a checked procedure plan and a specialized plan. `ground.ts` proves where indexed lookup is legal. `execute.ts` runs either plan. Runtime selection can use these results directly.

```text
graph = compile(query)

getPlan(mode):
    if mode is checked: return graph.get("checked")
    return graph.get("specialized")

request(mode, limit):
    plan = getPlan(mode)
    return run(plan, {limit})
```

Do not introduce a parser solely to satisfy a template. Changes to the answer limit request another execution. Compare ordered tuples, duplicates and stop conditions under the same observation policy. A step limit counts machine work and can stop a faster plan at a different point. Use an answer limit for prefix agreement and record work separately.

### Query establishes strategy scope

A single alternative selected for a whole module can differ from the alternatives selected independently for its functions. Retain both scopes. Verify the plan against known query results as well as against a newly constructed graph. Preserve the seeded sample policy and deterministic tie behavior in `strategy`. A change in cost counts alone cannot show that the correct rows were returned.

## 5. Review sequence and evidence

1. **Read the shared definition.** `packages/toolkit/src/stages.ts` adds a `Documented` handle to the existing node. `packages/toolkit/test/definitions.test.ts` exercises passive enumeration, mutable JavaScript callers, assignment and invalidation. `types.test.ts` covers precise result keys and a misspelled endpoint. Section 15 in `packages/toolkit/docs/guide.md` contains the public contract.
2. **Check unrelated compiler shapes.** Review Typed's replay and Halide's independent image outputs. Both need labels and author help. Only Typed needs pass occurrence identity. Only the image compiler needs a schedule and the optional native assembly extension. Keeping those choices in the applications avoids introducing a general `tk.compiler` layer.
3. **Inspect policy edits and runtime limits.** Review Query's shared `tk.param` controls and the new checks-mode fixture. In miniKanren inspect the recursive test's repeated answers, exact stopping reasons and query replacement.
4. **Reproduce the measurements.** Follow the tutorial's Gate commands. `scripts/01-demand.mjs` records which producers ran in each application. `log/01-demand.txt` contains the measured results. The implementation diary records type, distribution, QuickJS and native checks, including architecture coverage.

The supported operation is synchronous demand on existing application values. A stage can return a callable that accepts execution data later. Labels select output capabilities. The graph never needs to serialize application-specific result objects. The next boundary for Workbench is the viewer's projection of a result into data its target protocol accepts.

### Later

- Automatic graph search requires comparable costs and legality proofs across representations.
- Asynchronous job scheduling belongs to execution services. A synchronous stage can already produce a callable or artifact.
- A general language for declaring grammars needs additional clients beyond the Scheme grammar transitions.
