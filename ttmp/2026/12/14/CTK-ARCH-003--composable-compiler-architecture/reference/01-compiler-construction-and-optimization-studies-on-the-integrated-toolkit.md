---
Title: Compiler construction and optimization studies on the integrated toolkit
Ticket: CTK-ARCH-003
Status: active
Topics:
    - tooling
    - testing
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Build a compiler as declared stages with explicit ownership and evaluate pass variants on multiple workloads."
LastUpdated: 2026-12-14T12:52:51.841786991-05:00
WhatFor: "Choose an IR path, a schedule and an independent check for each output."
WhenToUse: "When adding a language, reviewing a rewrite or investigating a costly pass."
---

# Compiler construction and optimization studies on the integrated toolkit

## 1. Which part of a compiler should change?

Start by deciding what the compiler must produce. A checked logic program can run a bounded search. A scheduled image filter can execute serially or produce a native program. A Typed expression tree can lower to registers without passing through Mid. All three benefit from knowing which calculations depend on a source edit. They need different rules for legal transformations.

This manual covers trusted compiler definitions built with the toolkit's synchronous JavaScript and TypeScript APIs. Each frontend retains its own accepted input language. The experiments below use the repository's integer example, regular Typed projects, C and Wasm kernels and the language examples listed in the linked tickets. The findings apply to those inputs and configurations. Neither pass change rates nor these benchmark results license new transformations on other IRs.

**The shared implementation has three jobs.** A graph decides what to compute. An IR and its passes express what to transform. Instruments record what happened. A compiler author chooses the boundaries between these jobs. The toolkit does not require a particular sequence of IRs.

```text
                                    demand
                             ┌─────────┴─────────┐
                     direct result            lowered result
                             ↑                     ↑
          source → checked representation → language-specific plan
                             ↑                     ↑
                      language facts         policy inputs

    Inside a transformation
      owned input → occurrence A → occurrence B → result
                          ↓              ↓
                      completed step events
                          └──────┬───────┘
                            observations
```

The arrows in a graph give data dependencies. The order of passes inside a stage describes mutations of one owned module. A lowerer that consumes one representation and constructs another can be a dependency of several outputs. Reading the declarations should be sufficient to explain those edges.

### Decision table for a new compiler

| Question | Simplest implementation | Evidence for moving beyond it |
| --- | --- | --- |
| Does one build always compute the same answer? | An ordinary function | If two outputs or edits can share a partial result, declare the producers with `tk.graph`. |
| Is an intermediate form consumed by a single translation? | A local, typed value | Choose `tk.ir` when def-use links, validation, analysis, rewriting or traceable values benefit multiple passes. |
| Does a transformation have fixed order? | `tk.pipeline` with `use` and `derive` | Use a custom schedule when conditions, per-function ordering or feedback determine the next application. Retain the ordinary toolkit pass calls. |
| Is an earlier result needed after a mutation? | Clone at the branch | Use `tk.replay` when repeated edits could reuse a valid prefix and holding it is affordable. |
| Can the intended target accept this representation? | Emit directly to that target | Choose Mid if the language can express its control flow, layout and call semantics there and benefits from shared implementations. |
| Does an experiment need only counts? | Inspect `stage.runs` or group an existing timer | Add explicit occurrence names to distinguish repeat visits. Only the schedule can explain a condition that prevented a visit. |
| Is this information for a person or a worker? | Resolve help on a live handle | Materialize plain data at the worker or storage boundary. A live callback cannot travel with a saved trace. |

The [permanent API rules](../../../../../../packages/toolkit/docs/api-design.md) and [toolkit manual](../../../../../../packages/toolkit/docs/guide.md) are the public reference. The [compiler tutorial](../../CTK-COMPILER-001--declarative-compiler-construction/reference/01-building-and-editing-compilers-with-live-stages.md) walks through a real graph and its clients.

## 2. Build a route and establish ownership

A stage is a named computation. A graph has one live handle for each declared stage. The handle exposes its name, dependencies, output label, documentation, assignment status and number of completed producer calls. It is useful before the first compilation. A call to `get` requests the value. A declaration order by itself never requests a value.

The following JavaScript assumes `build` returns an owned module with an entry named `twice` and `plan` is a pipeline on that IR. The [runnable guide](../../../../../../packages/toolkit/docs/api-design.md) includes the definitions.

```js
const g = tk.graph('arithmetic')
  .node('raw', build)
  .node('policy', () => plan)
  .node('optimized', ['raw', 'policy'], (m, p) => m.clone().apply(p))
  .node('answer', ['optimized'], m => m.run('twice', [21]))

g.stageNamed('answer').output('Result')
  .doc(({ revision }) => ({ summary: 'Evaluate twice(21)', detail: String(revision) }))

const visible = g.stages().filter(s => s.label !== undefined)
visible.map(s => s.help({ revision: 1 }))
g.get('answer')
g.set('policy', plan.derive('experiment')).get('answer')
```

The policy is a separate dependency because its revision can change while the source stays fixed. A second read with no edits uses the cached dependency versions. Assigning a policy changes the version that `optimized` sees. The graph rebuilds its dependents on the next demand. `invalidate` releases a producer's value and removes an explicit assignment. Counts measure completed producer calls, so an assigned value can be usable with a zero count. Keep documentation callbacks passive. Calling a compiler from one would defeat passive inspection.

The clone protects the cached source. A graph cannot infer a mutation to a captured object from its node versions. Freeze a captured configuration or replace it explicitly. For side data indexed by compiler values, use the remapped value in the new module and replace a shared payload before changing it. A clone cannot know the deep-copy policy of every application object. Replacing an entire module for each graph read is simpler to reason about but removes useful sharing even in read-only stages.

### A worked audit

An ordinary call has a continuation. A call returning 4 inside a caller that adds 100 must produce 104. Copying the callee's tail transfer into the caller can cause that transfer to return directly to the caller's caller. A regression produced 4. The shared inliner now examines the body it would copy and declines the transformation for those tail transfers, including a forced request. Rewriting such transfers into local continuations would need further rules for results and exceptions. The [core audit](../../CTK-CORE-001--compiler-soundness-and-responsibility-audit/design-doc/01-protecting-program-meaning-across-shared-compiler-operations.md) records the issue, the ownership table and the moving-root test. This obligation belongs to the shared inliner because removal of a frontend check must not affect correctness.

| Read this source | Follow this responsibility |
| --- | --- |
| `packages/toolkit/src/stages.ts` | Dependency versions, explicit assignments and passive handles |
| `packages/toolkit/src/pass.ts` and `packages/toolkit/src/replay.ts` | Application, slot identity and retained evidence |
| `packages/toolkit/src/instrument.ts` | Observing completed steps and excluding child time |
| `packages/mid/src/opt/inline.ts` | Shared call-site legality |
| `packages/backend/src/compile.ts` | Mandatory legalization, optional target optimizations and bounds policy |
| `packages/workbench/src/graph.ts` | Projecting live stages to a transportable result |

## 3. Compare the implementations

The controlled [producer-count experiment](../../CTK-COMPILER-001--declarative-compiler-construction/log/01-demand.txt) requests one result, repeats it, edits one input and replaces another. Each entry counts producers, independent of the number of instructions a compiled program executes.

| Client and endpoint | First | Repeat | Small edit | Replacement |
| --- | ---: | ---: | --- | --- |
| Typed optimized module | 5 | 0 | Only `optimized` | Rebuild `r0`, optimizer and result |
| Halide direct filter | 7 | 0 | Plan and direct filter | Algorithm, domain, plan and direct filter |
| Query physical plan | 8 | 0 | Choice and physical plan | Syntax, logical plan, rewrites, choice and physical plan |
| miniKanren bounded search | 2 | 0 | Specialized plan | Checked and specialized plans |

In miniKanren, requesting two answers after one answer required no new compilation. The limit belongs to execution. In Query, the policy changed cost selection but left the earlier syntax, logical plan and rewrite available. In Typed, changing the second fold reused the first four occurrences and ran the remaining three enabled ones. In Halide, `withAssembly` adds native consumers of private copies of the cached program. `apps/halide/test/pipeline.test.ts` checks reuse across target requests and a schedule edit. A [separate order probe](../scripts/06-output-order.mjs) requests both assembly targets in either order. Each graph computed Mid once. The source revision and function revisions stayed fixed. The serial and host-native results [both returned 45](../sources/target-order.txt), the sum of the nine input bytes. The direct filter can remain independent of those targets.

These migrations changed 22 files across Typed, Halide, Query and miniKanren relative to `207a9bd`, including tests and documentation. The total of 490 inserted and 116 deleted lines describes the scope of those edits. It is not a per-language effort estimate. The common addition was stage handles on the existing graph. No registry of supported languages is needed to declare a new compiler.

### Language and runtime choices

- **Scheme** exposes direct and checked routes on the same expanded program. Both routes use the ordered 1,240-observation corpus.
- **Elixir** separates Ex from replacement analysis and Mid. Heap policy or specialization can change without reparsing the normalized input. One observed Ex build served four Mid builds.
- **Common Lisp** separates resolution, layout and execution. Literal images remain private to an execution. The comparison retained the status and first blocker for each of 21,829 ANSI names. This measures coverage stability. The ledger includes 21,393 blocked names.

The [language guide](../../CTK-LANG-001--migrate-scheme-elixir-and-common-lisp/design-doc/01-moving-three-language-compilers-onto-shared-facilities.md) records independent checks and their limits. The [runtime guide](../../CTK-RUNTIME-001--language-runtime-construction-toolkit/design-doc/01-building-language-runtimes-with-precise-roots-and-explicit-layouts.md) shows how `emitTraceRange` shares the emission of one loop for two moving collectors. The language supplies the word type, traced range and forwarding action. The callback runs when emitting the loop. Its emitted instructions run during collection. An i32 root occupies an eight-byte slot even though only four bytes hold its payload. Contiguous i32 fields advance by four bytes. Reusing the same load width as the step for every range would scan padding.

On the recorded 4,096-iteration Scheme allocation workload, both routes collected 1,024 times normally and 4,097 times under forced movement. The specialized Elixir loop removed 12,288 allocations on that workload. The loop alone cannot establish preservation of shared live objects. Separate tests force live objects through collection and check sharing. The common loop avoids duplicating address arithmetic. The collectors and encodings stay language-specific.

## 4. Design an experiment for any pass

The experimental unit is the unit on which the optimizer can make a choice. A module may represent several linked files. Function passes may have one event per function. A nested rule invocation can share the enclosing pass's slot. Use the pass name too when reading raw instrument events.

```js
function collect(unit, compile) {
  const timer = tk.instruments.time()
    .doc({ summary: 'Completed steps by unit, occurrence and implementation' })
    .groupBy(e => JSON.stringify([unit, e.slot ?? null, e.name]))
  const product = tk.instrument(timer, compile)
  return { product, rows: [...timer.passes.values()] }
}
```

A minimal probe using the [executable study](../../../../../../packages/toolkit/docs/optimization-studies.md) showed why both a change indicator and a behavioral check matter. With two literals, folding and dead-code elimination reduced four values to two. With a dynamic argument, the optimized and edited modules each had three values. Both variants evaluated as expected even on signed wraparound. A subsequent warm replay reused two steps and emitted zero completions. [Captured output](../sources/api-examples.txt) records the exact observations.

| Observable | Interpretation | Common mistake |
| --- | --- | --- |
| `runs` | Number of completed applications | Equating an absent row with a completed no-op |
| `changed` | Count reporting a change, by pass result or revision | Inferring a target speedup |
| `ms` and `self` | Inclusive and exclusive elapsed time, in milliseconds | Summing parent and child inclusive times |
| `slot` | Schedule occurrence when supplied | Treating a positional number as stable across edits |
| `reused` | Prefix applications satisfied by prior work | Charging the original time again |
| Trace text | Visible difference between printed snapshots | Assuming it includes every metadata or side-table edit |

The one-key shorthand `tk.instruments.time().groupBy(e => e.slot ?? e.name)` is convenient for summing self time across a slot. For the number of times the scheduler applied that slot, use only the event for the scheduled pass. A rule pass implemented as a module pass with one nested invocation per function will otherwise contribute several runs to the same row.

A replay owner accepts caller-chosen slots. A custom scheduler can call `tk.changes(pass, target, slot)`. With neither, ordinary pipelines use positional slots. A stage or pass outside such a schedule can still be observed by name. A handwritten operation outside toolkit instrumentation needs a toolkit pass or stage boundary before it can emit an event. A trace never needs to understand a particular IR's optimizer to carry the slot.

### Procedure

```text
for each representative optimization unit
    hold target, semantics, build flags and source fixed
    instrument one fresh reference build
    select optional occurrences by cost, frequency and the compiler's contract
    for each candidate and selected combinations
        build independently from the same source
        check IR invariants and compare behavior to a reference
        record downstream visits and final code size
        measure whole builds without the instrument in balanced order
        measure program execution independently when it is a decision criterion
    retain disagreements and inconclusive cases
validate a proposed selection rule on new inputs before adoption
```

The simplest policy is to leave the existing plan alone. A reviewed function from unit to plan is enough to try a different strategy. A general automatic selector would need evidence for its training corpus, costs, target validity and refresh policy. A change percentage alone supplies none of those.

## 5. What changed in actual compilers?

### Mid on C and Wasm

The [Mid study](../../CTK-MID-002--composable-mid-optimization-and-backend-preparation/design-doc/01-making-mid-optimization-editable-without-changing-its-assumptions.md) used the same two kernels in C and validated Wasm. `midStrategy` owns function order, conditional cleanups, linker facts and inliner policy. `nativePreparation` constructs the backend's target-specific pipeline after Mid. Even with optional optimization disabled, a required legalization must still run. Configuring the inlining limit to zero also differs from disabling the inliner, since an explicit forced request can override the cost limit.

```js
const candidate = midStrategy('omit the first GVN')
  .disable('function/initial-gvn')

const timer = tk.instruments.time().groupBy(e => JSON.stringify([e.slot, e.name]))
tk.instrument(timer, () => candidate.run(program.ir.clone(), facts))
```

The example assumes a Mid program and its valid frontend facts. Global value numbering (GVN) attempts to reuse equivalent computed values. Loop-invariant code motion (LICM) moves eligible expressions out of a loop. Running GVN after LICM may find expressions that became equivalent or available because of earlier moves.

Across four inputs, 122 of 160 completed visits reported no change. Another 133 conditional visits were skipped. Promotion reported zero changes in 17 visits. Removing it preserved native text size on these four inputs. Entry GVN changed 12 of 17 functions. Its removal had different effects on the emitted code.

| Kernel | Frontend | Standard text bytes | Without first GVN | Difference |
| --- | --- | ---: | ---: | ---: |
| binary_trees | C | 911 | 927 | +16 |
| binary_trees | Wasm | 3,375 | 3,423 | +48 |
| sha256 | C | 3,167 | 2,943 | −224 |
| sha256 | Wasm | 4,319 | 4,335 | +16 |

In C SHA-256 the later GVN after LICM originally ran once without changing anything. Omitting entry GVN made that later pass change `sha256`. Mid grew from 389 to 469 values while native code shrank. The twelve native checksums matched the Clang reference. Every measured compiler-time comparison exceeded the repository's spread threshold in `tools/bench/stats.ts`. These observations support experiments with particular occurrences. They provide insufficient evidence for changing a default.

The measurements above come from the Mid ticket's schedule observer before the shared profiling change. The integrated version attaches `selfMs` to executed Mid observations and the same slot to the toolkit's own event. The order of callbacks matters when cleanup is nested inside inlining. A skipped child has no duration. A module stage finishing after a child has inclusive time that contains the child. The [integration check](../../CTK-LAB-002--universal-compiler-workbench/sources/slots-01.log) exercises this path and Typed's two separate folds.

### Typed without Mid

The [corpus comparison](../scripts/04-typed-corpus.mjs) uses `tk.instruments.time().groupBy` around `graph.get('optimized')`. We used all 50 projects in the regular Typed frontend test. As in `apps/typed/test/frontend.test.ts`, Candela has its own input generator and is outside this set. The frontend's O1 plan contains early folding, simplification, constant propagation, late folding and additional cleanup. Both folds call the same implementation. The plan gives them stable names before it removes disabled occurrences.

The experiment used the complete set of ways to enable or disable two occurrences. Each variant started with a fresh graph and no retained checkpoints. The module's tree invariants were checked, each required entry remained present, and `programAgrees` compared the result with the original Typed program using the repository's normal generated cases. The experiment then emitted RV32 code and measured its byte length. It did not execute the image or measure target runtime.

| O1 variant | Projects changed by early fold | Projects changed by late fold | Total emitted bytes | Projects with larger code | Fresh corpus build median | Spread |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Both folds | 16 | 1 | 28,516 | 0 | 871.2 ms | 28.7% |
| Omit early | — | 17 | 28,568 | 6 | 812.4 ms | 46.4% |
| Omit late | 16 | — | 28,540 | 1 | 862.6 ms | 13.2% |
| Omit both | — | — | 28,728 | 15 | 642.4 ms | 51.0% |

The count in each fold column is the number of projects whose module pass reported a change. Its nested rule applications have the same slot but a different name. I counted the parent once and summed the self times of both for cost attribution. Of 91.914 ms attributed to late folding in the instrumented baseline, 91.390 ms were spent on the 49 unchanged projects. One of these, `chess-search`, accounted for 37.199 ms. These are single instrumented observations. They identify where to repeat a measurement. They cannot predict elapsed time saved.

The only baseline late change was in `constants`. Removing late folding alone added 24 bytes there. For eight projects, removing either fold individually left the byte count unchanged while removing both increased it. In particular, `chess-search` gained 24 bytes in the joint removal. This is a concrete reason to record the rest of the plan with any proposed per-module policy.

Each variant had **3,316 matching evaluations, four inconclusive evaluations and zero observed disagreements**. The four inconclusive cases occurred in `my-analysis`, where the evaluator reached its work limit. The generated cases are shared between variants. Multiplying the count by four would exaggerate the number of distinct checks.

The census warmed the host runtime. The uninstrumented measurement then rotated each variant through every position once, giving four builds of the entire corpus per variant. Input files were read before the measurement. Building a fresh graph, frontend, optimizer and encoded image was included. Spread is the range divided by the median. The repository marks spread above 10% as noisy. All four variants exceeded that criterion. We make no speed claim and leave defaults unchanged. The [samples](../sources/ctk-arch-typed-fold-v1.jsonl), [host state](../sources/ctk-arch-typed-fold-v1.state.txt), [timing receipt](../sources/typed-timing.log) and [summary](../sources/typed-study.txt) separate compiler time from queue delay.

### Reproduce the comparison

Start with the repository's installed workspaces and no local Gate links. The `--here` checks exercise the documents and the comparison script. They do not supply the published timings. The timed job uses uu. Change the label and summary input filename together when recording a new trial to preserve existing samples.

```sh
ticket=ttmp/2026/12/14/CTK-ARCH-003--composable-compiler-architecture
npm run gate -- link "$ticket/gate"
npm run gate -- test --here --base 207a9bd --suites task/api-guides,task/output-order,task/typed-study
OUT="$ticket/sources" tools/bench/uu.sh ctk-arch-typed-fold-v1
npm run gate -- unlink
python3 "$ticket/scripts/07-review-typed.py"
```

The [methodology](../../../../../../packages/toolkit/docs/optimization-studies.md) has a minimal version for a different IR. A compiler that supports edited plans only needs a driver to map workload identity to a reviewed choice. The next example illustrates such a driver for Typed. The map starts empty because this study has no validated production policy.

```js
const choices = new Map()

function buildTyped(project) {
  const policy = choices.get(project.id)
  const graph = compiler(project, policy ? policy('O1') : 'O1', { keep: 0 })
  return graph.get('image')
}

// An experiment can supply a plan factory such as
const omitLateFold = name => ({ name, disabled: ['4:fold'] })
```

The last record is Typed's existing plan input. It is specific to Typed. Graph traversal, collection and the comparison procedure are shared. An editor could instead keep the graph alive and set its pipeline to the chosen value. A warm edit measures a different operation from a fresh build.

## 6. Inspect results and review changes

The [Workbench manual](../../../../../../apps/workbench/README.md) covers the three pages used here. A consumer serializes a graph through `graphSnapshot`. The worker keeps the compiler and emits resolved help, dependencies, labels, counts and printed evidence. Project switches and revisions decide whether a response is current. A pinned result can be compared with a new invocation by text. Live compiler values cannot be identified by comparing local numeric IDs across invocations.

In Chromium the ten declared language routes produced their expected results, including one inspection-only Halide plan. Typed and JS rendered their own graphs. The [interaction record](../../CTK-LAB-002--universal-compiler-workbench/sources/interaction.txt) shows why large IR traces merit separate attention. The graph for checked Scheme took 1,976 UTF-8 bytes as JSON. The associated full IR trace took 3,402,420. The first implementation exhausted a browser array buffer when comparing large snapshots. Reusing two edit frontiers fixed that failure on the measured projects. The [Workbench report](../../CTK-LAB-002--universal-compiler-workbench/design-doc/01-inspecting-and-comparing-compiler-strategies-in-the-workbench.md) covers what remains expensive, keyboard use, project replacement, diagnostic recovery, and narrow and wide captures.

### Review checklist

1. Identify the output that matters and the independent reference for it.
2. Check that every changeable semantic input is an explicit dependency of its first consumer.
3. Review each mutating branch for shared state, especially side tables and program descriptors.
4. Compare cold, repeated, edited and replaced-source demands. Inspect producer counts as well as answers.
5. Distinguish optional policy from required legalization, safety and runtime conventions.
6. Retain occurrence identity for repeated passes, and separate reuse, skip, execution and evidence.
7. Compare the complete candidate strategy against representative and held-out inputs before enabling it.

## 7. Integrated verification

[Gate checkpoint r6452](../sources/combined.log) passed on tree `7d7dea61057d24a4` with all 4,933 scheduled items accounted for. It ran 1,948 items, shared 1,635 and reused 1,350 previously proven results. The request took 37 minutes 27 seconds. The requested event was `npm run -s gate -- checkpoint --base 207a9bd`. The last code or fixture change was `3cc2f0b`. Later commits record documentation and experiment evidence.

The Workbench app passed 56 checks per mode. Gate's own tests passed 285 with five skips after the fixture update. The native and checked native spec suites ran on uu and bling. The reached real-world suites included Doom, Lua, SQLite and zstd. The configured C corpus allowances remain visible in the receipt, with one known failure in c-testsuite and 126 in torture. The checkpoint also contains suite-specific skips. This result describes the repository's milestone policy. A future pull request needs its own final verdict.

The ticket's [local API and order checks](../sources/order-01.log), [Typed qualification](../sources/typed-qualify-01.log) and [browser checks](../../CTK-LAB-002--universal-compiler-workbench/sources/final-lab-02.log) exercise additional cases outside this checkpoint. Each ticket retains its own scripts and diary.

### Later

- A production per-module selector needs held-out inputs, repeatable costs and a specific target objective.
- Automatic routing between interchangeable IRs requires comparable semantics and a cost model across those routes.
- Browser render latency and selective IR capture need a separate controlled study. The current record includes payload size and interaction behavior.
- Full ANSI Common Lisp support and general Elixir processes are separate language implementations.
