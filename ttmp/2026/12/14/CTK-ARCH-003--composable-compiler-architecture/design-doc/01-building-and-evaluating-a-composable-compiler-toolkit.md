---
Title: Building and evaluating a composable compiler toolkit
Ticket: CTK-ARCH-003
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/elixir/src/mid/lower.ts
      Note: Language integration obligations
    - Path: repo://apps/typed/src/compiler.ts
      Note: Independent machine backend route
    - Path: repo://packages/mid/src/program.ts
      Note: Shared program boundary
    - Path: repo://packages/toolkit/src/index.ts
      Note: Core public operations
    - Path: repo://packages/workbench/src/adapter.ts
      Note: Browser protocol
    - Path: repo://ttmp/2026/12/14/CTK-ARCH-003--composable-compiler-architecture/scripts/01-inspection.mjs
      Note: Cold stage inspection and revisions
ExternalSources: []
Summary: Coordinate the six migrations and evaluate whether a compiler can share infrastructure without surrendering its own execution model.
LastUpdated: 2026-12-14T11:11:48.549938361-05:00
WhatFor: Analysis, design and implementation guide for CTK-ARCH-003.
WhenToUse: Before changing the implementation and when reviewing the resulting migration.
---

# Building and evaluating a composable compiler toolkit

**CTK-ARCH-003 · Architecture program · Design baseline 6e5cf36**

**Implementation update.** The [integrated manual and experiments](../reference/01-compiler-construction-and-optimization-studies-on-the-integrated-toolkit.md) describe the delivered API, cross-language results, limitations and reproduction commands. This design records the original decisions. For a concrete pass study start with [the toolkit workflow](../../../../../../packages/toolkit/docs/optimization-studies.md). For a new frontend start with the [stage tutorial](../../CTK-COMPILER-001--declarative-compiler-construction/reference/01-building-and-editing-compilers-with-live-stages.md).

## 1. What a compiler author should be able to do

Imagine adding image processing to the toolkit. You want to run a filter directly on a small array while debugging it, inspect a loop representation, then emit assembly for two processors. The three requests describe one computation. Duplicating the parser or scheduler for each target creates three places to fix a scheduling bug. Forcing the array evaluator to construct machine code makes the cheapest request unnecessarily expensive.

This program of work aims to let the author declare the computation once and request each output independently. The design also has to support a logic language that produces a search plan, a Lisp that returns several values, and an optimizer whose passes can be individually edited. The measure of success is how much language-specific code an author has to write, how easily they can change it, and whether the resulting programs keep their meaning.

**Domain.** Work on the languages, inputs and execution paths supported at the integration base. The initial evidence here comes from `6e5cf36`. The scope includes synchronous compiler graphs, editable optimization plans, the existing managed runtimes, supported native targets and browser inspection. Existing language subsets and host restrictions remain in force. Public APIs may change directly. Preserve user programs, project data and observable behavior.

**How to use the series.** This is the coordinating ticket. Each child owns its implementation tasks and decisions. The code examples below describe proposed composition. When a child proves that another interface is simpler, change the corresponding decision and update its consumers together. No API in a sketch is a commitment to a new class or package.

## 2. Read the system in dependency order

An intermediate representation (IR) is a data structure describing a program. A frontend assigns meaning to input, a lowering translates a representation, and a backend produces an artifact for a particular execution environment. A pass performs an operation on an IR. An analysis computes facts about it. A compiler may have several representations and no native backend at all.

```text
source or typed data
        |
 frontend + language checks
        |
 domain representation -----> direct executor
        |                 \--> custom backend
    lower to Mid
        |
 module description + IR + feature set
        |
 optimization policy
        |
   +----+------------------+
   |                       |
 native preparation       Wasm emission
   |                       |
 x64 or A64               module bytes
   |                       |
 host runner              instance

 Worker observes requested computations.
 Page receives descriptions and results.
```

Read `packages/toolkit/README.md`, then `packages/toolkit/docs/guide.md` and `packages/toolkit/docs/design.md`. The guide is the reference. The design document explains the original choices. An application imports `@go-go-golems/compiler-toolkit` through its workspace. Source examples use Node's `--conditions=ctk-source`. Only the toolkit is published. An app needing host services should keep them outside the host-independent toolkit.

| Source entry | Role in the architecture |
|---|---|
| `packages/toolkit/src/index.ts` | Public IR, stage, pass, observation and standard algorithm APIs |
| `packages/toolkit/src/stages.ts` | The declared inputs of an individual calculation and its current cached value |
| `packages/toolkit/src/replay.ts` | Reusable pass boundaries owned by one input |
| `packages/mid/src/program.ts` | The relationship between code, function signatures, memory layout and module description |
| `packages/backend/src/compile.ts` | Legalization and target choices that can mutate the input IR |
| `packages/run/src/run/native.ts` | Compilation on a private copy and execution through a host |
| `packages/workbench/src/adapter.ts` | Serializable observations and requests at the browser boundary |

The earlier CTK-ARCH-002 inventory counted 18 apps and seven packages. Seven apps declared only the toolkit among the internal workspaces. Shared construction must be useful even when no Mid program exists. A compiler abstraction whose outputs must all be `MidProgram` would exclude existing clients.

## 3. The central design choices

### API review and the role of Mid

Follow the [repository API design guide](../../../../../../packages/toolkit/docs/api-design.md). Start with three callers. The first requests a single result, the second composes a new component, and the third inspects the declaration while every run count is zero. The compiler declares its dependency graph once. The stage obtained with `g.stageNamed(name)` owns its output label and static or contextual documentation. Iterate `g.stages()` to inspect these same components. Project them to records only for a consumer that needs data, such as a worker message.

Mid is a toolkit IR with a substantial library of transformations, program metadata, runtime conventions and backends. A graph has no implicit Mid stage. Reuse Mid when its operations and addressing conventions match the language. Share a direct route and a Mid route by giving both a dependency on their common input.

A Mid strategy composes named pass occurrences and custom pass callbacks. A stage callback computes its result on demand. A documentation callback runs on inspection. Each kind of callback has an explicit owner and execution time.

### Give each question one owner

Use `tk.graph` for dependencies between computations, `tk.pipeline` for ordered passes, and `tk.replay` for retaining the results of a common prefix. An optimization plan and a stage graph have different jobs. A pass can run several times in one stage, including conditionally after another pass changes a function. The stage may never be requested. A flat list cannot describe both facts.

The simplest design for a single compiler is an ordinary function. Keep that form where it is enough. Add explicit stage boundaries where there is a checkable representation, an independently editable input, an output a human wants to inspect or an expensive result used by two consumers. For a new feature, name the second consumer before introducing a shared mechanism. Examples include the Typed and JS optimizer editors for occurrence evidence, and the Scheme and Elixir collectors for precise roots.

### Keep semantic obligations separate from choices

A pass may eliminate a load only when the program cannot observe its absence. C and Wasm have different assumptions about a load outside a valid object. A button called “fast” cannot settle that question. Let the frontend and linker establish facts, the optimizer decide what follows from those facts, and the target choose how to implement legal operations. Keep required transformations outside the set of editable preferences.

A generated program may own a heap. `packages/run` can start it, but only the language knows whether a particular bit pattern is a pointer. A shared collector helper should consume that knowledge through a narrow operation. Giving every language a single tagged representation would tie unrelated semantics together.

### A worked integration case

Use `apps/halide/src/index.ts` and the CTK-ARCH-002 script `05-routes.mjs` as a small complete example. A shape and a kernel determine a domain of required pixels. A schedule determines storage. The plan can be executed directly or translated to loops. The following is pseudocode for demand and ownership.

```text
build(shape, kernel, schedule, policy):
    algorithm = define(kernel)
    bounds = domain(shape, algorithm)
    plan = schedulePlan(algorithm, bounds, schedule)
    direct = stage(plan, p => pixels => execute(p, pixels))
    raw = stage(plan, lower)
    prepared = stage(raw, policy, preparePrivateCopy)
    x64 = stage(prepared, p => emit(copyIR(p), "x64"))
    a64 = stage(prepared, p => emit(copyIR(p), "a64"))
    expose(direct, raw, x64, a64)
```

The earlier experiment requested direct execution, both assembly outputs, changed the optional optimization policy and requested them again. The plan and raw Mid were each built once. Preparation ran twice. The optimized preparation had 225 values compared with 266 before optimization. The experiment emitted assembly without running it. A real migration must also compare executed pixels on the target hosts. Neither value count nor text length determines execution time.

## 4. New evidence about inspection

Use the following path from the repository root. The script reads the current tree. Reproduce the baseline before comparing a migration.

```sh
T=ttmp/2026/12/14/CTK-ARCH-003--composable-compiler-architecture
```
 Run `node --conditions=ctk-source "$T/scripts/01-inspection.mjs"`. The recorded result is `sources/inspection.json`. The script reads stage names, documentation summaries and run counts without demanding a result. It then asks each graph for one endpoint.

| Fixture and demand | Declared | Runs during inspection | Stages computed on demand |
|---|---:|---:|---:|
| Typed constants, O1, optimized | 9 | 0 | 5 |
| Image, 3 by 3, plan | 7 | 0 | 6 |

Both samples had zero nonempty stage summaries. The current mechanism already supports author-written help. The first action is to document important stages. Adding another documentation system would leave the same missing content.

A second part of the script constructs graphs with nodes `a`, `b` and `out`. Each source initially produces one. One output reads `a` while the other reads `b`. Their cold name, help and count records are identical. After assigning two to `a` the outputs are two and one. This counterexample establishes a specific missing capability. A Workbench that draws declared dependencies needs the actual edges. It cannot infer them from timing or observation order. CTK-COMPILER-001 should expose copied edges and CTK-LAB-002 should consume them.

The script also completes a compile after an edit. The Workbench records revision zero as built while the editor is at one. Its `stale` flag is true. Preserve this distinction as comparisons are added.

## 5. Implementation order and handoffs

```text
CORE
  +--> COMPILER ----+-----------------> LAB (Typed, JS)
  |                 |                       |
  +--> MID ---------+--> LANG --------------+
  |                 |                       |
  +--> RUNTIME -----+                 LAB (integration)
                                            |
                                      ARCH evaluation
```

The diagram represents dependencies in the final integration. Research and isolated fixtures can start earlier. Assign one owner to shared code during parallel implementation.

- **CTK-CORE-001** records edit, clone, verifier and transformation obligations. Start with a side-table alias and a caller performing work after a callee's tail transfer. Resolve confirmed correctness defects before building new editing features on top.
- **CTK-COMPILER-001** owns typed graph descriptions and the declaration convention. Migrate Typed, Halide, Query and miniKanren. It owns the public shape consumed by the Workbench.
- **CTK-MID-002** owns Mid plan definitions, legal edits, replay boundaries and target preparation. Keep CORE responsible for establishing inliner legality. Hand the optimizer a tested predicate or invariant.
- **CTK-RUNTIME-001** owns the joint runtime experiment, generated helpers and their initial Scheme and Elixir uses. Coordinate with MID on the position of root insertion. A new package is conditional on the experiment.
- **CTK-LANG-001** owns language entry points and behavioral comparisons. It integrates the chosen runtime and optimization contracts. Elixir's lowering file is touched by three children. Land the local safety fix first, then runtime helpers and policy selection in separate changes, then migrate the public entry.
- **CTK-LAB-002** starts with Typed and JS once passive descriptions stabilize. Integrate language outputs as they become available. Keep compiler-specific conversions in the applications, and display shared evidence through the Workbench library.

Prefer a small working example at each handoff over a long list of frozen method signatures. For instance, a test that changes Typed's second fold and preserves the first one is a stronger agreement between COMPILER and LAB than a proposed field name.

## 6. Implementation and evaluation procedure

1. Record the actual base, open dependencies, host requirements and named conformance fixtures in the coordinating diary. Recheck the latest child decisions. Use a separate worktree for independent implementation. Rebase dependent work before evaluating the combined result.
2. Collect a baseline for each row below. Record what the author must declare and what is already inferred. Save scripts under the responsible ticket and measurements under its `sources/`. Separate changes to tests, documentation, shared machinery and application code when counting migration work.
3. Integrate one route at a time. Replace the displaced path in the same migration. If a convention adds duplicate representations, compare it with a plain typed function or existing graph and document which one the team keeps.
4. Qualify the combined tree through the repository gate. Finish with a new-language tutorial and a decision record explaining which APIs actually proved useful, which were discarded and why.

| Question | Observation | Acceptance evidence |
|---|---|---|
| What does another frontend cost? | New application code, edits outside it and duplicated declarations | A minimal documented route and the real migrations |
| Can a language avoid Mid? | Demand a logic result and a Typed image | Their own reference results without a Mid dependency |
| Can policy change independently? | Change Query cost and a Typed occurrence | Fresh and edited answers agree, counters explain which work ran |
| Can a target be added independently? | Request image outputs in both orders | Equal reference pixels with the shared source unmodified |
| Can runtime support be shared? | Trace live references over forced collections | Sharing and cyclic data survive wherever supported |
| Can results be inspected safely? | Edit during compile and compare retained traces | Evidence stays attached to the originating invocation |

For each claim separate the semantic oracle, structural checks and cost measurements. A fresh compile can reveal stale reuse. It can also repeat the same compiler bug. Pair it with independent expected answers. Use the pinned Chibi events, named ANSI comparisons, Elixir reference programs, Typed program checks and image fixtures. Report uncovered cases separately.

Read `tools/gate/docs/user-guide.md` chapters 1 and 8 and `.gate.d/90-events.ts`. During implementation request `npm run gate -- test --base BASE` and at milestones `npm run gate -- checkpoint --base BASE` with the actual branch start commit in place of BASE. The coordinator plans integration and the applicable PR verdict under AGENTS.md. Shared Mid and backend changes retain the reached real-world coverage. Use native defaults and both host architectures where reached. Record performance through `tools/bench/uu.sh` under the app's timing protocol. Timing is reported separately from the correctness verdict. Do not require identical machine code.

For the exact earlier fixtures, start at `ttmp/2026/12/14/CTK-ARCH-002--global-compiler-toolkit-architecture-review/index.md`. It links the workspace inventory, Query comparison, Typed replay and three-endpoint image experiment. These are baseline diagnostics and do not replace the integration verdict.

## 7. When to revise the plan

If a declaration repeats a graph, remove the duplicate description. If a runtime helper needs a branch on language identity, inspect the lower-level operation both clients actually perform. If a replay experiment saves passes but increases latency, keep the result and revise retention. Each child records the alternative considered, evidence, decision, affected users and a migration example. Update the parent matrix only when the cross-ticket agreement changes.

### Later

- Automatic route discovery requires comparable costs and legality rules. Explicit outputs already cover this program.
- A common language object format needs a separate interoperability requirement. The current clients require distinct layouts.
- New language features and additional processors would change the baseline. Track them separately from migration correctness.
