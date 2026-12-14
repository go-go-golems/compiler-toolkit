---
Title: Inspecting and comparing compiler strategies in the Workbench
Ticket: CTK-LAB-002
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/workbench/src/js/experiment.ts
      Note: Training and reuse
    - Path: repo://apps/workbench/src/typed/compiler.ts
      Note: Repeated passes
    - Path: repo://packages/workbench/src/adapter.ts
      Note: Compiler trace and worker boundary
    - Path: repo://packages/workbench/src/page/lab.ts
      Note: Experiment display
    - Path: repo://packages/workbench/src/revisions.ts
      Note: Edit freshness
    - Path: repo://packages/workbench/src/worker.ts
      Note: Run identities and ordered calls
ExternalSources: []
Summary: "Expose dependencies, pass occurrences, evidence and target comparisons through the existing Workbench protocol."
LastUpdated: 2026-12-14T11:11:59.511303571-05:00
WhatFor: "Analysis, design and implementation guide for CTK-LAB-002."
WhenToUse: "Before changing the implementation and when reviewing the resulting migration."
---

# Inspecting and comparing compiler strategies in the Workbench

**CTK-LAB-002 · CTK-ARCH-003 · Design baseline 6e5cf36**

## 1. The user interaction that defines the design

Open the Typed constants project, select its O1 pipeline and inspect the second occurrence of constant folding. Disable just that occurrence. The editor should show which earlier transformations were reused, which later ones executed, what happened to the selected function and whether the edited program still returns the expected value. Now edit the source while compilation is under way. The old response must not silently become the current executable.

This ticket brings that interaction to multiple language systems. The Workbench is the browser application and library for editing projects, inspecting compilations, comparing results and invoking available runners. A **compiler adapter** is the code that translates a particular compiler's outputs to the Workbench protocol. A **runner** executes a supported artifact or source representation. Those roles can differ even within one target view.

**Scope.** Begin with the current Typed and JS browser integrations. Preserve the C application while extending the library. Add inspection and supported execution for Scheme, Elixir and Common Lisp, then Halide and miniKanren. Each declaration describes available inputs, targets and observations truthfully. Browser access to native tools, a local filesystem or an Elixir executable is not assumed. Use current compiler subsets and trusted training examples. Preserve saved projects and settings through any schema changes.

## 2. Understand the running system

```text
page                                  compiler worker
project files + options -- compile --> adapter
                                        |
                                  graph + optimizer
                                        |
diagnostics and trace <--------------- summary
target request ----------- output ---> retained program
listing and evidence <---------------- projection

page -- explicit Run --> runner worker --> result

edits advance page revision
compile call identifies active worker run
```

The repository has two Workbench layers. `packages/workbench` owns shared protocol, storage, comparison and page code. `apps/workbench` connects particular compilers to the shared code and builds the application. Avoid adding a switch on language names to the shared page when an app-specific projection can supply a common observation.

| Existing public concept | Source and role |
|---|---|
| `CompileSpec`, `RunSpec`, `ProjectStore` | `packages/workbench/src/project.ts` holds compile settings, execution inputs and persisted projects |
| `CompilerAdapter`, `TargetInfo` | `adapter.ts` defines compile, output, file and lineage operations |
| `CompileSummary`, `OutputResult` | `adapter.ts` separates the first compile response from requested target text, code and evidence |
| `CompileTrace`, `FnStep`, `IRSnapshot` | `adapter.ts` records actual work, changed representations and selected function history |
| `Experiment`, `PassOccurrence`, `Decision` | `experiment.ts` describes optimization choices, observations and reasons |
| `serveAdapter`, `WorkerClient`, `adapterClient` | `worker.ts` queues calls, correlates replies and checks the selected compile |
| `Revisions` | `revisions.ts` records whether a result still describes the edited inputs |
| `compare` and `passBoundary` | `compare.ts` and `page/lab.ts` locate and compare snapshots |

The short paths in this table are relative to `packages/workbench/src/`. Read `apps/workbench/src/typed/compiler.ts` from `typedAdapter` to `inspect`. The worker retains a graph keyed by project content and trace selection. Its compile call computes the optimizer result. Output generation can be delayed until the page asks. The current Typed target describes RV32 assembly but its Run action evaluates Typed source. Preserve that visible distinction.

## 3. Display declared dependencies and observed work separately

A **stage** is a named calculation. A **pass occurrence** is one use of a transformation inside such a calculation. A **snapshot** is captured evidence for a particular function at a point in a compile. A stage may include many occurrences and a function may have no snapshot because it was outside the requested trace. Missing snapshots cannot establish that a pass was disabled.

The CTK-ARCH-003 inspection probe found nine declared Typed stages but only five computed when requesting `optimized`. Halide had seven stages and six computed for `plan`. Inspection itself ran no callbacks. Two graphs with identical names, summaries and counts depended on different inputs. To show why an input matters the Workbench needs declared edges from CTK-COMPILER-001. To show what actually ran it needs the trace.

**Authoring contract.** A compiler exposes a graph. `g.stages()` yields the stage handles in declaration order. Each handle owns its name, dependencies, observed run count, assignment state, optional output label, and `help(selection)`. Mark an endpoint with `g.stageNamed('plan').output('Plan').doc(...)`. A stage can return any domain result. A Mid module is one possible output. The worker resolves documentation while it has access to the graph and projects a snapshot for transport. Never make the browser maintain an independent stage declaration.

**Proposed protocol change.** Use a passive description generated from the actual graph. Reuse `TargetInfo` for outputs, `Help` for summary text and `ParamControl` for configuration. A proposed data projection looks like this.

```ts
type StageDescription = {
  name: string
  dependencies: readonly string[]
  assigned: boolean
  help: Help
}

type CompilerDescription = {
  stages: readonly StageDescription[]
  outputs: readonly { target: string, stage: string }[]
}
```

Attach a project-specific description to `CompileSummary` once the graph exists. Keep static target discovery in the existing initialization response. If a control can be offered before compilation, derive it from the same declaration. Do not compile a sample or request an output simply to populate the menu. If the actual graph API supplies equivalent records, reuse their types directly instead of keeping parallel definitions.

Stage callbacks, IR objects, native sessions, term decoders and replay checkpoints remain in the worker. Only send ordinary data and supported binary representations. The worker copies cached output buffers so fetching a binary twice does not detach the cached buffer. Treat source text, diagnostic text and filenames as data in the page. Reuse the current escaped rendering and project path validation. Pass only declared settings through compiler-owned readers, especially for saved projects.

### Proposed layout

```text
Project / strategy / target / actual runner
+----------------+----------------+----------------+
| Stage graph    | Before         | After          |
| declared edges | IR or plan     | IR or plan     |
| observed work  | source links   | changed values |
+----------------+----------------+----------------+
| Pass controls  | Decision, reason and facts      |
| occurrence ID  | costs, allocations, verification|
+----------------+---------------------------------+
| Active revision / compile status / Run result    |
+--------------------------------------------------+
```

Use the existing dock and views in `packages/workbench/src/page/lab.ts`, `controls.ts` and `evidence.ts`. An adjacency list with selectable stages is enough to start. Add a diagram using the same data if it makes branches easier to follow. Make selection and controls keyboard accessible. Use textual state labels alongside color. Selecting a stage or occurrence navigates existing evidence. Editing a setting changes the project and can request new work.

## 4. Get identity and freshness right

A project revision changes when the page input changes. A worker run identifies the compilation that owns its retained result. An occurrence ID describes a pass position in a strategy. A value ID joins snapshots within one compilation. These identifiers answer different questions.

```text
user edits files or compilation settings:
    revisions.edit()
    mark current result stale

compile requested:
    remember project and worker instance
    rev = revisions.start()
    capture the current files and settings
    summary = await client.compile(files, settings, progress)
    if selection or worker changed: discard late reply
    if a newer request superseded this one: ignore reply
    if successful: revisions.done(rev)
    show whether this result is stale
    allow Run only for a successful current result
```

In the parent probe, a compile started at revision zero, an edit advanced the page to one and completion recorded zero as built. `stale` remained true. A single Boolean cleared at completion would have lost the edit. A project switch can reset the counter to zero, so also check project and worker identity. Keep the existing call queue. `adapterClient` attaches the compile call ID to later output, file and lineage requests. A worker can reject a request for an inactive run. The page must still handle an already issued response that arrives after selection changed.

If a newer compile fails, show its diagnostics and keep the current Run action unavailable. A previously successful result may remain visible as a labeled comparison, but should not be substituted for the failed build. This also covers two consecutive requests for the same source revision.

For a pinned comparison, retain an immutable display snapshot of the earlier compile. Do not ask a newly active compiler worker for lineage belonging to an old compile. `compare(before, after, false)` selects the cross-compile mode. Value numbers alone cannot establish identity across two compiles. For two snapshots in one trace, use recorded origins where present. Tell the reader when only text could be aligned.

## 5. Reproduce the two existing integrations

### Typed

The O1 strategy in `apps/typed/src/passes/pipelines.ts` has two folds. Disabling `4:fold` keeps `1:fold` active. The existing replay fixture expects four earlier steps reused and three executed on the edit. `PassOccurrence.status` records executed, reused or disabled. A reused decision can describe a transformation that ran earlier. Avoid displaying its original duration as new work.

Use `passBoundary` to find the selected function's comparison. A disabled occurrence preserves an earlier boundary. With no recorded function, show that the observation is unavailable. A removed function should have a terminal state. Reuse `packages/workbench/test/lab.test.ts` and `apps/workbench/test/typed.test.ts`. Test that selecting the empty boundary changes no compile settings and does not reassemble the target.

### JavaScript

Read `apps/workbench/src/js/experiment.ts` and `apps/js/src/whole/session.ts`. A source supplies Ign, the frontend representation. Training can record a profile, which informs specialization. Optimizer settings are inputs to an experiment on the specialized program. Inspecting descriptions should not record a profile. Recording executes trusted code and needs an explicit action. A change to the training data must not leave earlier observations labeled as if produced by the new profile.

Show an inlining or allocation decision together with its reason, relevant facts and recorded occurrence. Distinguish a recorded allocation site during training from a cost estimate or a post-optimization measurement. For conditional Mid passes coordinate with CTK-MID-002. A false predicate is different from a disabled edit. Extend the observation format only if the existing trace cannot convey that distinction.

## 6. Add concrete language and research clients

| Integration | First useful view | Necessary execution boundary |
|---|---|---|
| Scheme | Expanded Core, checked language stages, known calls and Mid | Decode a returned word while the instance memory is current |
| Elixir | Ordered decisions, Ex blocks, eliminated constructors and roots | The Node parser spawns Elixir. A browser can start with pre-parsed source and a supported engine |
| Common Lisp | Resolved forms, layout and multi-value results | Preserve value count, special cells and shared objects before memory reset |
| Halide | Producer regions, stored rows, scratch and output pixels | Execute a plan with the correct typed buffer. Keep native binaries host-specific |
| miniKanren | Procedure graph, proof for a lookup, answers and search work | Use a bounded supported request and display its stop reason and derivation order |

For Elixir, add an explicit import action or build-time conversion for existing quoted fixtures using `apps/elixir/src/node.ts`. Keep the quoted representation and source identity together. An edit to source invalidates that representation. A genuine source-editing route requires a parser transport or a browser-capable frontend. State that dependency on the source view. The first implementation can inspect pre-parsed fixtures without promising that changed text has been compiled.

Treat an imported Elixir module as a snapshot. After the user edits source, the UI can still show pinned results with their earlier input. Require a matching newly parsed representation before labeling any new result as belonging to the edit. The integration test should change a clause, attempt an inspection and then import the new parsed module.

In `apps/halide/src/index.ts` the entry point also exports `nativeSession` from a host-specific module. An unrequested graph stage may still be statically imported. Supply an explicit browser entry for plan construction and execution if the bundle cannot exclude native dependencies. Verify the actual artifact through `apps/workbench/build/build.ts` and `apps/workbench/build/bundle.ts`. Extend `apps/workbench/build/smoke.ts` with the new selections and a stale-result interaction.

For each new integration, supply a real project and an adapter projection in `apps/workbench`. Use the existing worker and page build entry points. Add workspace dependencies to `apps/workbench/package.json` and refresh the root lockfile and Gate inputs where needed. Split browser-safe exports from Node-only imports in the owning language package when a shared entry point pulls in host code. A new renderer belongs in the app when it is specific to image regions or logic tuples. The shared page continues to own stage navigation, comparisons and controls.

## 7. Delivery and review

1. Introduce the passive projection with an explicit mapping from target IDs to graph endpoints. Extend `packages/workbench/test/worker.test.ts` for ordered calls, repeated binary requests, superseded runs and cancellation. Exercise the existing C path as a regression client.
2. Add the stage view and pass navigation using Typed and JS. Save a project, reload it, change one setting, then compare with a retained result. Preserve old saved data through a direct storage migration if the format changes. Avoid retaining duplicate compiler code paths.
3. Integrate LANG outputs and the two research applications. Add checks that a plan or source view requests no unrelated output. Confirm the displayed runner and result format against the actual call.
4. Exercise the running browser through the repository's test workflow. Check narrow and wide layouts, keyboard selection, stale state, a failed compile, a repeated request, a project switch during compilation and a recovered subsequent build. Capture the actual traces and screenshots for the implemented change.
5. Run the Gate plan and checkpoint from the real base, including compiler packages reached through the new workspace imports. Coordinate the PR verdict with the parent. Measure compilation, copied payload size and rendering separately. Keep timing measurements on the designated hosts.

Acceptance means that an intern can explain why an edit invalidated a result, see which steps ran, identify the evidence for a decision and compare the actual program observations. Record any endpoint that provides inspection only. If copying full snapshots dominates the cost, measure selective function capture before proposing a new transport.

### Later

- Remote native execution from a browser needs an explicit trusted service and lifetime policy.
- Persistent cross-revision value identity requires a separate equivalence argument. Text comparison is available today.
- A standalone visual programming environment would introduce its own authoring language beyond compiler inspection.

## 8. Implemented browser contract

Start at [the page manual](../../../../../../apps/workbench/README.md) for the build command, examples and required input formats. The existing C page remains available. The graph panel is a view of the current compiler invocation. A stage graph stays in the compiler worker. Only a snapshot of its declarations and evidence crosses the boundary. Unlike a compiler graph with repeated reads, the language page constructs a new graph when a user compiles a different option or source. Its counts refer to the current graph.

```text
trusted project files + options
    │
    ├── Compile worker ── graph.get(chosen) ── live compiler values
    │                           │                       │
    │                           │               printed IR and history
    │                           │                       │
    │                      graphSnapshot                │
    │                           └──────────┬────────────┘
    │                                compile summary ── Graph, IR, Experiment
    │
    └── Run worker ── build selected route again ── execute or inspect ── result
```

A single selected-output target is sufficient for the language page. Each graph already supplies its terminal labels. A second registry of output names in the UI would have to track changes to every compiler. In `apps/workbench/src/languages/compiler.ts`, `select` enumerates the graph's labeled stages, constructs a documented choice parameter and collects printed snapshots. A small language-specific branch knows how to run and display each result. It decodes values while the owning engine's memory still exists.

| Project | Results reached from the page | Observed behavior |
| --- | --- | --- |
| Scheme | Direct and checked lowering | Both closure examples return 42. Only the checked path asks for L3. |
| Common Lisp | Layout and a single Mid program | The result has three values, `42`, `:OK` and `21`. |
| Elixir | Ex and Mid | An encoded integer 41 increments to 42 in both engines. Selecting Ex does not demand Mid. |
| Halide | Plan, direct and Mid | Inspecting bounds leaves both program stages unrun. Serial and Wasm results agree on all nine pixels. |
| miniKanren | Checked and specialized search | Both stop at the requested two answers in order. |
| Typed | Optimized and RV32 outputs | The image can be inspected while the listing remains unrun. |
| JavaScript | A trained native path and bytecode inspection | The native example constructs the linked stage. The browser checks its graph. Training remains explicit. |

The browser driver uses real typed messages and Run buttons. It opens a project during an outstanding compilation, releases the prior worker response and verifies that the current project remains empty. It exercises invalid JSON and recovery, repeated output lookup, Enter on a focused disclosure and the dock's two layouts. The [driver](../scripts/01-graph-browser.ts), [receipt](../sources/layout-02.log) and [recorded counters](../sources/interaction.txt) are reproducible from this ticket's configuration.

```sh
npm run gate -- link ttmp/2026/12/14/CTK-LAB-002--universal-compiler-workbench/gate
npm run gate -- test --here --base 207a9bd --suites browser/lab-graphs,task/languages,typecheck/apps/workbench
npm run gate -- unlink
```

Use a worktree with no other local links. The local browser suite uses the same Chromium installation as the repository's other page checks. The [wide](../sources/graph-wide.png) and [narrow](../sources/graph-narrow.png) captures show the plan and Ex views.

### Cost and limits

I counted the UTF-8 bytes in JSON for the graph and IR trace separately. The 12-stage checked Scheme graph used 1,976 bytes and its trace used 3,402,420 bytes. The eight-stage Halide plan used 1,566 and 604 bytes respectively. Cheap inspection depends on the requested evidence. JSON size is a reproducible proxy. The browser uses structured cloning, and neither these sizes nor the count of rendered rows measures elapsed interaction latency.

The initial Scheme comparison exhausted an array buffer. `packages/workbench/src/diff.ts` now bisects a shortest edit path using two reusable frontiers. Memory for those frontiers grows linearly with combined input length. Very different inputs may still take quadratic time. The Scheme printer writes compact Core expressions with binding identities, procedure entries and captures. This reduces the number of lines fed to the comparison. The shared diff tests check both reconstruction and shortest edit count against independent subsequence lengths.

A read-only browser trace does not contain a live compiler, and a fresh execution worker cannot reuse its private memory. No capture schema change was needed. A future rendering study should record elapsed time separately from compiler execution and copying.
