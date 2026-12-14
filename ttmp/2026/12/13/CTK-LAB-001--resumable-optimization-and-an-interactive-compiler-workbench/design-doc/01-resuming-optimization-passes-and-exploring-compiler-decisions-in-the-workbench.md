---
Title: Resuming optimization passes and exploring compiler decisions in the workbench
Ticket: CTK-LAB-001
Status: active
Topics:
    - tooling
    - js
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/whole/optimize.ts
      Note: Captured optimizer results
    - Path: repo://apps/typed/src/passes/pipelines.ts
      Note: Measured O1 occurrence edit
    - Path: repo://apps/workbench/src/js/pipeline.ts
      Note: Graph to native inspection
    - Path: repo://packages/toolkit/src/function.ts
      Note: Clone and snapshot ownership
    - Path: repo://packages/toolkit/src/pass.ts
      Note: Ordered pass definitions and execution
    - Path: repo://packages/workbench/src/trace.ts
      Note: Trace identity and snapshots
    - Path: repo://packages/workbench/src/worker.ts
      Note: Adapter protocol
ExternalSources: []
Summary: A measured design for reusing compiler passes and inspecting JS and Typed experiments.
LastUpdated: 2026-12-13T23:12:20.797965003-05:00
WhatFor: Plan pass replay, comparison, allocation profiles and source navigation.
WhenToUse: Before changing pipeline state ownership or the browser worker protocol.
---

# Resuming optimization passes and exploring compiler decisions in the workbench

*CTK-LAB-001 · Engineering guide for a first contribution · Source baseline 30aa102*

## 1. The experiment we want a student to conduct

Open the Typed project `constants` and compile `poly` with O1. Select the second occurrence of `fold`. Put the function immediately before that pass on the left and its result on the right. Disable just this occurrence. Ask which later instructions changed, whether the function still computes the same answer, and how many compiler passes actually ran. Keep the first result visible.

Repeat with JavaScript. Open `hot-call`, record a profile of trusted input, pin the output, then set the inline budget to zero. A reader should be able to identify the call affected by that policy, inspect the decision, and follow surviving operations into a target listing. Moving the selection between two already recorded views should perform no compilation.

This ticket joins two features. A **resumable optimizer** owns the states from which a compiler can continue. An **experiment in the workbench** owns a question about those states and the evidence presented to the reader. The compiler must remain usable without a browser. The page must remain usable with a saved trace even when no compiler state survives.

The probe in section 3 runs on the current tree. Sections 4 through 10 describe changes to build. API sketches in those sections are proposals unless explicitly identified as existing. No server process or new evaluator is needed for these experiments.

### Scope and vocabulary

An intermediate representation (IR) describes a program at a particular point in compilation. A module holds functions. A function contains basic blocks, each with ordered operations and control flow to successor blocks. An operation can define a value consumed by other operations. Editing that value can affect uses, control flow, analyses and code elsewhere in the module.

A **pass** transforms a program. A **pipeline** specifies the order of passes. An **occurrence** means one position in that order, so two applications of constant folding have different identities. A **boundary** numbered k is the state after the first k enabled occurrences. Boundary zero is the optimizer input.

The supported inputs for initial replay are the following.

- One in-memory compilation session with an unchanged compiler build, an explicit input revision and a finite ordered sequence of toolkit passes on a module. Every pass completes synchronously and deterministically for its declared inputs. Composite passes, including fixed points, are one occurrence. Their inner events can still be inspected.
- Typed projects accepted by `projectFrom` and `compile` with the existing semantics-preserving built-in pipelines or edits built from those pass definitions. The deliberately incorrect `broken` pipeline stays a negative test. The native inspection target is Typed's RV32 image.
- JavaScript single-file function bodies and scripts accepted by the existing browser compiler. The first replayable interval is the profiled TJS sequence on specialized plans. The existing unspecialized route has no such steps. JS output views include bytecode, RV32, x86-64 and AArch64 where the existing backend supplies them. Native inspection and executing Ign are separate actions.
- Owned state with a specified copy operation, including all data a later pass reads. The workbench sends edits from a compiler-provided set of choices. It does not send JavaScript functions. Training executes trusted programs only after explicit selection.

A project can have a valid inspection view without supporting replay. JS modules retain their existing bytecode and Ign views. Imported captures remain read-only. Other front ends keep their present adapters.

## 2. Follow the current code before changing it

Start with `packages/toolkit/docs/guide.md` and the decisions in `packages/toolkit/docs/design.md`. The measured session study in CTK-ARCH-001, design document 02, section “Retain stages for a specific session”, demonstrates that the existing graph handles coarse invalidation. CTK-API-001 supplies pass configuration and documentation. CTK-WB-002, 003 and 004 establish the native trace, value comparison and instruction navigation used below.

### A graph chooses what needs to run

`StageGraph` in `packages/toolkit/src/stages.ts` stores nodes, dependencies, revision numbers and previously computed values. `get(name)` first ensures the dependencies are current. A node with unchanged dependency versions can reuse its value. `set(name, value)` supplies an input and advances its version, even when given an equal value. `invalidate(name)` asks the graph to compute the node again on demand. `runs(name)` counts actual computations. Avoid repeatedly setting an unchanged input.

`apps/typed/src/compiler.ts` gives a particularly small example. Read arrows as “is an input to”.

```text
project -> r0 ------+
                   v
pipeline -----> optimized -> rv32 -> machine
                              |         |
                              +-> image <-+
                                   |
                                listing
```

Here `r0` is the initial Typed module. The optimization node calls `optimize` in `apps/typed/src/passes/pipelines.ts`. It clones the module and calls `Pipeline.applyTo`. A different pipeline can reuse `r0`. All the optimizer's internal steps still execute.

`apps/js/src/whole/session.ts` has additional inputs because runtime observations affect specialization. Ign is the IR translated from bytecode. TJS represents operations after the compiler has chosen representations and guards. Mid is the shared lower-level IR consumed by the native backends.

```text
source -> Ign ------------------+-------------> link
           |                    |                 ^
           v                    v                 |
training -> profile ------> specialize            |
                                |                 |
settings -----------------> optimize TJS ---------+
                                                  |
                                      Mid -> target
```

The JS workbench constructs this graph with the Ign module it has already translated. See `jsAdapter` in `apps/workbench/src/js/compiler.ts`. It retains a successful single-file entry keyed by path, text, mode and tracing selection. `prepare` in `apps/workbench/src/js/pipeline.ts` sets optimizer settings again to obtain a full trace. It takes ownership of linked Mid by invalidating `linked`, optimizes Mid in place and gives each backend a clone. This is why switching target already costs less than changing the program.

### A pipeline chooses how to run it

In `packages/toolkit/src/pass.ts`, `Pipeline.steps` is ordered. `use` and `derive` return new pipelines. `remove(name)` and `replace(name, pass)` affect every occurrence of a name. `applyTo(module, observe)` executes the ordered passes and calls the observer with the pass and a change flag. The flag is useful for presentation. It does not certify that all auxiliary results are unchanged.

Three existing representations of past state serve different purposes.

- `Module.snapshot()` and `module.diff(snapshot)` in `packages/toolkit/src/function.ts` support a log comparison against that same module. The snapshot records which module and log position it came from.
- `IRSnapshot` in `packages/workbench/src/adapter.ts` contains printed lines, blocks and optional identity and history information. It can cross the worker boundary. It lacks executable IR objects and pass-owned state.
- `Module.clone()` creates an editable module. It reconstructs use lists and control-flow edges. A complete **checkpoint** adds the remaining compiler state, the exact prefix that produced it and the evidence needed to display that prefix.

A text diff answers a presentation question. Resuming requires the third representation plus the compiler's explicit state.

## 3. A measured first exercise

Read `apps/typed/corpus/constants/main.typed`. Its `poly` declares a = 3, b = a × 4 + 2 and c = b − 14. Algebra gives b = 14 and c = 0. The expression `x * b + c * x + a * a` reduces to `14 * x + 9`. Constant propagation can expose expressions for a later fold. A second invocation can therefore matter even if an earlier fold ran successfully.

```text
boundary    0    1     2         3          4
            | cfg | fold | simplify | constprop |
                                                |
            +-----------------------------------+
            | fold | simplify | dce | cfg |
            4      5          6     7     8
```

The ticket's `scripts/01-replay.mjs` executes the real O1 plan. It saves a clone of the initial input and clones after every observer callback. It constructs an edited sequence by array position. It compares retained pass objects by identity because this particular edit reuses the original objects. Reconstructing equivalent JS pass objects would require the semantic keys in section 4.

| Edited O1 plan | Reused | Executed | Clean | Agreement |
|---|---:|---:|---:|---:|
| Delete second fold | 4 | 3 | 7 | 40/40 |
| Delete initial cfg | 0 | 7 | 7 | 40/40 |

The first edit executed `simplify`, `dce` and `cfg`. The second edit is the negative control. Sharing the same final passes offers no basis for skipping them after their inputs change. Both results passed `checkTrees`. `programAgrees` from `apps/typed/src/check.ts` compared each replay against a clean run of the edited sequence using its default seeded cases. Neither comparison had an inconclusive case. These are two comparisons on the same corpus function. They establish neither a speedup nor general semantic equivalence.

The probe also attached an object with `tk.attr` and cloned the module. Corresponding values were distinct objects. Both attribute lookups returned the same object. `Fn._cloneInto` copies the side-table entry by reference. It also copies operation attributes shallowly. Mutating a shared payload can contaminate a later experiment.

### Reproduce the measurement

From the repository root, set `T` to this ticket directory. Use the repository gate. The base below is the commit on which the experiment was prepared. Run the test command in a tmux session and unlink after the verdict.

```sh
T=$(echo ttmp/2026/12/13/CTK-LAB-001--*)
npm run -s gate -- link "$T/gate"
npm run -s gate -- test --here --base 30aa102 \
  --suites lab/replay
npm run -s gate -- unlink 78-replay.local.ts
```

The original verdict is in `sources/probe.txt` and the job output is in `sources/observations.txt`. The experiment created nine states to observe every boundary of an eight-pass pipeline. That is a useful control for this study, not a proposed cache size.


## 4. Make the checkpoint a pipeline operation

Keep `tk.graph` responsible for dependencies between IRs and `Pipeline` responsible for its sequence. Making every occurrence a permanent graph node would work for a fixed list. The list here changes during editing. A node per pass would also require storing a complete immutable result after every pass. A replay operation on the existing sequence lets the caller retain only a chosen boundary.

### A small public surface

Add the operation to `Pipeline` in `packages/toolkit/src/pass.ts` and export its types through `packages/toolkit/src/index.ts`. Use the existing `Applicable` implementation and IR check. Factor the existing ordered loop so `applyTo` and replay execute the same pass machinery. Keep Node, DOM and transport details out of the toolkit.

The proposed declarations below use `S` for compiler state and `M` for the module being edited. `Atom` denotes a string, boolean or finite number. `Evidence` is a type parameter for a compiler's immutable observation data. The sketch omits TypeScript boilerplate.

```text
ReplaySpec<S, M, Evidence>
  root           opaque input identity
  input          S, borrowed read-only
  copy(S)        -> independent S
  module(S)      -> M
  bind(S)        -> Pipeline
  keys           ordered list of StepKey
  stop           requested output boundary
  keep           selected boundary to retain
  previous?      private checkpoint
  observe?       completed step -> Evidence

StepKey
  definition     stable ID from the pass registry
  occurrence     stable slot within this plan family
  options        ordered list of (name, Atom)

Pipeline.replay(spec)
  -> output S, reusable checkpoint, step records,
     reused count, execution count
```

Use the receiver pipeline as the structural plan. `bind` creates the corresponding steps against the newly owned state. It returns the receiver itself for ordinary stateless passes. Verify that the bound plan has the declared IR and ordered slots. Both the keys and the bound steps must come from the same normalized definitions. Do not let a browser claim a key for arbitrary code. A simpler implementation passing only a module suffices for Typed. JS passes also mutate statistics through captured variables, so the state-aware binding is necessary.

For a first implementation retain **one selected boundary** per active experiment, in addition to the existing graph input. This follows directly from the operation “vary this occurrence while holding everything before it fixed.” The pin on the page holds immutable inspection data. It need not retain a second executable heap. Choosing another boundary may require a longer replay. Measure that cost before adding a multi-entry cache.

### How to decide if a prefix is reusable

Supply fresh root identity when a graph computes a new optimizer input. A convenient implementation is a graph node depending only on `r0` or `specialized`. Have that node return the input and an empty replay owner. Make `optimized` read the owner and the settings. Replacing the upstream node then automatically replaces the owner. A separate global cache keyed by a text digest would miss dependencies such as training and front-end modes.

A plan slot belongs to an occurrence. Give the two O1 folds different slots when the registry constructs the baseline. Preserve surviving slots across enable, disable and reorder edits. A new insertion gets a fresh slot. Normalize options through the definitions before comparing them. Include a definition revision for a replaced implementation. Do not use a display label, lambda source, a slider widget's raw string, or `changed` as an execution key.

```text
replay(request)
    p = request.previous
    k = 0
    if p exists and p.root is request.root
        n = commonPrefix(p.keys, request.keys)
        if p.boundary <= min(n, request.stop, request.keep)
            k = p.boundary

    work = copy(k == 0 ? request.input : p.state)
    records = immutable prefix records through k
    plan = request.bind(work)
    if keep == k
        saved = existing matching checkpoint or copy(work)

    for i from k up to, excluding stop
        capture before for the requested functions
        apply plan.steps[i] using the ordered pass runner
        append changes, decisions and frozen after views
        if i + 1 == keep
            saved = private copy of work and prefix records

    return work, saved, records, k, stop - k
```

Here `0 ≤ keep ≤ stop ≤ plan length`. Boundary zero is already owned by the graph. Do not duplicate it in the owner. When the only stored checkpoint lies beyond the first change, replay from zero. A long common prefix alone is insufficient. A request to view a recorded step uses the trace directly. A request for compiler state at that step uses `stop`. Re-executing a suffix for one view must not replace the main graph's full output with a partial result. Keep partial runs in the experiment owner and publish only complete plans through `optimized`.

**Why this works.** The input and the first k configured transformations were the same. Each transformation is deterministic for that state. Induction on the position gives the same state at k as a clean execution, provided the copier preserves everything the suffix reads. Running the edited suffix from that state therefore has the same meaning as a clean run. Clone isolation and complete dependencies are premises of this argument. They require tests.

### Ownership is part of correctness

A boundary saved while a mutable module continues to change deserves special care. A clone's origins point back to original values. If those values later change, querying their histories can reveal later events or retain entire old modules. Capture the display facts immediately. For the production path prefer **sealing the current state at the boundary and continuing on a copy**. Rebind the remaining steps to that copy. Never run a new suffix on the sealed checkpoint itself. The pseudocode's private copy at `keep` can be implemented by this ownership transfer.

- Rebuild function analyses on the working module. Preserve immutable source locations and immutable side data. Replace mutable attribute payloads with fresh records or provide a compiler-owned copier. Audit operation attributes and `tk.attr` values in both clients.
- `copyData` in `function.ts` handles plain arrays and records. A JS `Map` needs explicit copying. Rebuild keys that refer to cloned values against the new module. Share a profile only under a read-only discipline.
- Release the previous active result, trace and owner when their input goes away. Measure reachable modules through origin links as well as direct owner entries. When changing the selected boundary repeatedly, build a replacement anchor from the graph input if reusing the old one would chain generations. A single map entry cannot bound such a chain.
- Cache only the prefix trace belonging to the same tracing selection and capture options. If a needed history was never recorded, regenerate the trace from the original input. A change of display filter within a captured set is free.

A full serialized snapshot would simplify storage across processes. None of the first clients needs persistence, and a printed IR loses edges, objects and statistics. Keep replay worker-local. Pinning preserves evidence even after a worker is disposed.

## 5. Wire the two real clients

### Typed first

Open `apps/typed/src/passes/pass.ts`. A non-statement value belongs to one statement tree, has one use in the same block and precedes its user. `checkTrees` checks those invariants. This makes the app a good first client because a fresh copy and a bad rewrite can be tested separately.

1. Extract the existing named-or-list plan resolution from `optimize`. Use `PASSES` as the definition registry. Build an occurrence list once. Filter that list when a user disables the second fold. Do not call `remove('fold')` for this edit.
2. In `apps/typed/src/compiler.ts` add the owner downstream of `r0`. Supply `m => m.clone()` for the audited module and `m => m` for the module accessor. Retain the existing `optimize` entry for callers needing a whole run, implemented with the same ordered executor.
3. Replace the current optional text-only observation with an inspection consumer for interactive use. The evaluator and backend continue to consume the actual module. Keep the ordinary CLI independent of browser code.
4. Select boundary four when the second fold is selected. The first run saves that boundary. Disable it, run the suffix, check trees, compare behavior to a fresh edited pipeline and compare each route with the source program. A correct replay of an incorrect optimization is still incorrect.

The miniature experiment intentionally captures every step. With one retained anchor, selecting a new step after an ordinary compilation can require preparation. Show that as actual work. Count the subsequent edits separately.

### JavaScript second

The state to copy is `WholeSpeculation` in `apps/js/src/whole/plan.ts`. Read `optimizeTjs` in `whole/optimize.ts` next. Its pass lambdas assign to a local `result`. Saving those lambdas would let a later branch mutate the earlier result. Extract a single plan builder that binds each lambda to the work state's own result. Use that builder for both full optimization and replay.

| Order | Operation | State that must survive it |
|---|---|---|
| 1 | `tjs.inline` | TJS, call and byte counts, refusal map |
| 2 | `tjs.virtualize` | Candidate counts, virtual count, real reasons |
| 3 | `tjs.split-accesses` | Split load, store and dispatch counts |
| 4 | `tjs.eliminate-loads` | Load and check statistics when enabled |
| 5 | `tjs.retype` | Updated representations in TJS |

The copy includes rejection data, source locations, profile match, dynamic key information and OSR versions. Copy mutable maps and nested arrays explicitly. `InlineStats.refused` and `VirtualStats.real` are maps. Read `apps/js/src/inline.ts`, `virtual.ts`, `access.ts` and `maps.ts` for their exact definitions. Bind the entry-count callback against this plan's profile when that policy is in use. Keep all policies that affect specialization upstream of the owner.

```text
settings = optimizerOptions(userSelection)
if plan.specialized is false
    return plan with no TJS optimizer occurrences

steps = definitions bound to this work state
set inline parameters using maxCallee.read(...)
if settings.eliminateLoads is false
    omit the eliminate-loads slot
    leave maps empty at its input boundary
run selected steps
```

In the existing API `maxCallee` is a bytecode-size budget. Its definition supplies the integer domain and default. `eliminateLoads` is a boolean. After normalization, a changed inline budget invalidates the first step. Reuse the profile and specialization, then execute all selected TJS steps. With the boundary after split retained, toggling load elimination off executes only retyping. That branch must not report old `maps.loadsRemoved`. Re-enabling it runs elimination and retyping.

### Invalidation matrix

| Change | Earliest work required |
|---|---|
| Select a recorded line or pinned view | Render stored evidence |
| Select another native target | Select and emit from owned Mid or Typed output |
| Toggle JS Mid optimization | Rebuild from unmodified linked Mid or relink |
| Change a TJS pass parameter | Resume at a valid retained prefix or TJS input |
| Select a different training profile | Recompute specialization and its descendants |
| Change source, entry or compilation mode | Rebuild that compiler's input graph |

Avoid using `graph.set('settings', ...)` solely to trigger instrumentation. Compare normalized settings first, and serve already recorded evidence on a hit. When the request explicitly asks for a fresh training run, provide a new training input even if the UI still says “record”. Relinking is the simplest correct choice while `prepare` takes ownership of linked Mid. A reusable Mid boundary can follow measurements of that cost.


## 6. Build a workbench experiment

A long-lived compiler already exists in the browser. It is the adapter inside the worker. `packages/workbench/src/worker.ts` uses `serveAdapter` to process requests in order, `WorkerClient` to correlate replies and `adapterClient` to expose typed calls. Adding a network daemon would introduce connection ownership and project upload before the first interaction could work. Extend this interface first.

```text
Page                               Compiler worker
project + revisions   --compile--> graph and owner
experiment controls   --edit-----> normalized plan
                      <--result--- step index + counts
pass pane             --inspect--> frozen evidence
pin + comparison      <--views---- before / after
target pane           --output---> owned backend input
                      <--listing-- instructions + links
```

### Proposed protocol

Add an optional experiment capability to `CompilerAdapter` in `packages/workbench/src/adapter.ts`. Report it in the initialization handshake. Implement one `experiment(request, progress)` method and expose it through `adapterClient`. This avoids adding language-specific RPC methods. The existing `compile`, `output`, `lineage` and `file` calls continue to own their jobs.

```text
describe(run)
  -> ordered slots, titles, help, controls, targets

edit(run, slot, enabled, parameterValues, keep)
  -> new run, ordered rows, reuse and execution counts

inspect(run, slot, function)
  -> before, after, changed, decisions, allocations

output(target) on the selected compiled run
  -> existing OutputResult with recorded origins
```

The first three requests are variants of `experiment`. A run identity includes the worker generation and a worker-issued run number. Bind output requests to the expected run in the adapter and tag the reply. An earlier output request can be queued behind a new edit. Check the expected run when servicing it. Keep the page's pinned data independent of the active worker run.

Use `CompileSpec` in `packages/workbench/src/project.ts` for saved selections. Static settings belong to a project. Run handles, compiled modules and caches have worker lifetime. Persist only options the registry understands. Validate worker input against the selected compiler and its parameter definitions. Return plain records, arrays, strings and numbers. Never transfer a buffer owned by the compiler cache. The existing worker already copies returned buffers.

```text
when an edit is submitted
    revision = revisions.start() after recording the edit
    remember current project generation and request id
    reply = await experiment(edit)
    if project generation or revision or latest id changed
        discard this presentation result
    else
        revisions.done(revision)
        publish the complete run and its row index
```

`Revisions` in `packages/workbench/src/revisions.ts` detects edits during compilation. A separate project generation is needed because `reset()` restarts the counter. Coalesce pending slider edits on the page. Synchronous compiler code does not service a cancellation message mid-pass. Discard superseded replies and provide worker termination for an explicit stop. The next worker starts cold. Never let a stale reply enable Run.

### How the page should read

Use the existing page views in `packages/workbench/src/page`. Start in `trace-views.ts`, `ir-view.ts`, `output-view.ts` and `profile-views.ts`. Use `page/app.ts` for state transitions. Add an experiment view with a pass list, a paired listing and a details region. Preserve source selection, keyboard navigation and project controls.

```text
Typed  /  constants  /  poly  /  O1       [Pin A]
Pass             Before          After       Evidence
cfg              ...             ...         reused
fold             ...             ...         reused
simplify         ...             ...         reused
constprop        ...             ...         reused
fold (second)    selected        disabled    [Enable]
simplify                                     executed
dce                                          executed
cfg                                          executed
         A vs current | IR | Allocation | RV32
```

The row for a disabled step stays visible. It has no invocation. A pass that ran without changing the selected function has an invocation and may have changed other functions. A reused row shows the original evidence and a reuse label. Do not charge the earlier duration to the current edit. Record actual copy and suffix costs separately.

Generate controls from `Pass.controls(selection)`, `.doc({...})`, `.doc(context => ...)` and `.help(...)`. `apps/workbench/src/js/views.ts` already renders boolean, choice and integer fields. Move that renderer into the shared page when wiring Typed. Render static descriptions for the menu and resolve dynamic help in the worker using the chosen parameters and current function. Existing `Tjs.complete` and `op.help` examples live in `apps/js/test/session.test.ts`. Return completion suggestions and rendered text, never closures. Escape source and documentation content with the existing page helpers.

### Provide the missing Typed browser path

`apps/typed/src/project.ts` currently imports `node:fs` and `node:path`. Move `readProject` and disk-specific helpers to a Node-only file, updating CLI, tests, corpus scripts and the ticket probe. Keep `projectFrom`, `compile`, source positions and metadata in the host-independent module. Use an explicit browser export from `apps/typed/package.json`. Add the workspace dependency to `apps/workbench/package.json` and update the lockfile.

Create a Typed adapter using the graph and `fileLine`. Register a page and worker alongside the JS entries in `apps/workbench/build/bundle.ts` and `build/build.ts`. Package the existing `constants`, `strength` and `regalloc-lab` projects with their manifests. These exercise repeated passes, guarded transformations and register pressure respectively. Use `evaluate` for the Typed source result and clearly label the engine. Keep the JS browser's existing Ign Run behavior. Building from the same project files avoids maintaining a second parser or an in-browser file system emulation.

## 7. Reconstruct a trace that tells the truth

A reused prefix emits no new instrumentation events. Wrapping only `graph.get('optimized')` with a fresh `Tracer` would silently remove the beginning of the trace. The owner must retain the prefix's immutable step records and the function views captured at each boundary.

`packages/workbench/src/trace.ts` provides `Tracer`, `printFunction` and `identify`. The function printer records value IDs, references, origins, locations and optional histories. `FnStep` may omit its IR for an unchanged step. `Stage` aggregates runs by name. Neither a stage name nor the local sequence number alone identifies a repeated occurrence. Add an occurrence link to the step records and preserve the aggregate timing view separately.

```text
materialize(function, boundary)
    scan back from boundary to last stored function event
    if the function was removed, show removal
    if a snapshot is present, use that snapshot
    otherwise show that this function was not captured

join(prefix, suffix)
    keep complete prefix events up to the boundary
    discard only the suffix's duplicate initial snapshot
    append executed suffix events in order
    rebuild the per-function display sequence
```

Observe the working copy before its first suffix step so erasures and history deltas use that copy's values. A clone starts with fresh histories. Retain the immutable prefix events for earlier history. Resolve a step's “before” at its input boundary, including unchanged intervening rows. Respect removal and newly introduced functions. Do not silently substitute a later function with the same name.

`compare(before, after, sameCompile)` and `track` in `packages/workbench/src/compare.ts` already implement matching and value tracking. Use recorded identity within one trace. Use `compare(a, b, false)` for independent runs, including pins across recompilation. Label the text fallback. A printed `%12` can refer to a different value in a different run. Across branches show the shared prefix as such, and use conservative text comparison for the two suffixes until cross-run identity has an explicit contract.

### Explain a transformation

There are three different claims a view can make. “The pass ran” comes from the executor. “The load disappeared” comes from recorded history or a comparison. “A known field value was still valid” requires a decision recorded where the compiler proved it. Never infer the third claim solely from the other two.

Add an optional decision consumer to the actual transformations. A record carries the occurrence, function, participating values or source position, outcome, reason and relevant operands. Resolve IDs while the values are live. A missing consumer should avoid constructing expensive payloads. Keep aggregated counts for functions outside the tracing selection.

- In `apps/js/src/inline.ts`, `inlineHotCalls` already tests bytecode size against `maxCallee`. At the existing refusal branch emit the observed size, configured budget, caller and callee with “callee too large” when that is the actual reason. A refusal total alone cannot identify the call.
- In `apps/js/src/virtual.ts` record which allocations became virtual and why others stayed real. In `maps.ts` connect the removed load to the producer that supplied its replacement.
- For Typed, instrument the successful fold and the legality check for division strength reduction in the actual pass body. Show the operand facts used. `apps/typed/test/passes.test.ts` includes a negative-dividend example where an unguarded shift changes meaning. Use that test to explain why a rewrite was withheld.

Keep the decision next to the relevant line. When a pass supplied no reason, show the observed change alone.

## 8. Allocation profiles and source-to-native navigation

### Decide what was measured

The word “allocation” is ambiguous. The workbench should let readers inspect both program objects and physical register assignment. A compiler's own storage costs belong in a separate experiment summary.

**Object allocation during JS training.** `ProfileRecorder.allocated` in `apps/js/src/profile-recorder.ts` already recognizes an object once via a weak map. See literal feedback in `apps/js/src/ir.ts` and constructor feedback in `runtime.ts`. Extend this existing recording path to aggregate observed object counts by creation kind and source site where known. Supply the current function and bytecode site from the executing operation. Retain an unattributed bucket for events without a site. Keep the counters next to the training observation, with a training-run ID, rather than changing optimization decisions. On replay with the same profile these counts stay fixed. They cover observed feedback events only. They cannot measure allocations made by optimized native code, live bytes or total heap traffic.

**Static object elimination.** Show `VirtualStats.candidates`, `virtual` and the `real` reason map for the branch under inspection. An allocation in a loop can be one candidate and many runtime events. Never multiply static eliminations by observed calls and present the result as measured savings.

**Register allocation.** Each machine value needs a register or a stack location while it is live. Typed already returns `EmittedFn.alloc` and `frame`. Read `apps/typed/src/backend/index.ts::allocationText` for how it walks intervals, distinguishes locals from temporaries and shows call crossings. Expose structured interval rows from those same fields. Highlight overlapping intervals, chosen registers and slots. A spill slot can serve several values at different times.

The shared native backend records `Allocation` in `packages/backend/src/common/regalloc.ts`. It includes allocation rounds, spills, moves, coalescing and rematerializations. The target `module.ts` files under `rv32`, `x64` and `a64` report per-function statistics. Preserve those results through `apps/workbench/src/backends.ts`, which currently reduces x64 and AArch64 to assembly. Show final coalesced slots separately from allocator slots. Report frame bytes only for targets that supply them. Do not parse textual assembly to recover these statistics.

### Connect a source expression to machine instructions

```text
file + source interval
       | one expression can have several operations
       v
Ign / Typed value -> origin links -> later values
       |                             |
       | eliminated                  v
       +-> final event       selected target value
                                      |
                               instruction lines
                                      |
                             symbol + code offset
```

Use `IRLine.loc` for source lookup and `IRLine.id` and `from` for derivations. Index the mapping in both directions per run and target. A line can represent several values and a value can contribute to several instructions. Offer all valid destinations. When only a location is known, show a source match. When a function disappears through inlining, follow its recorded descendants or show the last recorded event.

JS RV32 is the reference implementation. `compileRv32Mid` is invoked with `keepOrigins`. `apps/workbench/src/rv32-listing.ts` translates the results into `OutputResult.code`, `symbols` and `notes`. `CodeLine.values` links to final value IDs. `CodeLine.part` identifies instructions such as the prologue that do not compute a source value. In `js/pipeline.ts` the selected function may map to a direct body or its call entry. Keep this mapping explicit. A helper routine in the full listing does not automatically belong to the selected source expression.

For Typed carry origin information from `backend/select.ts` through `emit.ts`. Preserve it through branch relaxation in `backend/image.ts`, where an instruction can expand. Resolve output line numbers only after final layout. For x64 and AArch64 add an opt-in emitter observation at the point the backend writes lines, with function, contributing target values and synthetic instruction role. Return these records through `NativeBackends`. Without recorded origins, permit symbol navigation and mark instruction correspondence unavailable. Inferring a value from a reused register would create false links.

Use `packages/workbench/src/page/instruction.ts` and `listing.ts` to highlight the selected instruction, its reads and writes and the corresponding IR lines. A reverse click should select the same set of recorded contributors. Keep a visible path back to the source after changing targets.


## 9. Implementation order and review checklist

Work in the following increments. Each one should leave an observable result for a reviewer.

1. **Pipeline and Typed.** Implement the state-aware ordered executor, checkpoint owner and occurrence keys. Add `Pipeline` API and type tests, public exports and guide entries. Demonstrate the two edits in section 3 using the production implementation. Move the probe's assertions into the Typed suite. Retain the script as a record of the initial experiment.
2. **JS state.** Separate plan binding from execution. Wire the owner into `jsCompilation`. Check fresh, edited and restored configurations against independent sessions. Verify profile reuse, refusal maps, omitted pass statistics and the unspecialized path. Use `apps/js/test/session.test.ts` and `apps/workbench/test/pipeline.test.ts` as starting points.
3. **Interactive experiment.** Add the worker capability, Typed browser entry, shared parameter controls, pinned comparisons and inspection views. Exercise consecutive edits, a project change during compilation, a stale output and repeating an output request. Confirm that a pin stays readable after a worker restart. Exercise the existing C and JS pages and imported captures.
4. **Explanations and native output.** Add decision events at the actual transformations, allocation views and instruction links. Test a refused inline, an eliminated object, one-to-many instruction expansion, a synthetic prologue, a removed function and an instruction with no source. Verify navigation in both directions for recorded associations.
5. **Qualification.** Demonstrate a cold compile, a warm suffix, a changed first pass, a target switch and a new source revision. Report graph runs, executed occurrences, retained states, traced lines and measured storage. Repeat edits while observing retained origin chains. Compare a fresh pipeline with replay under the same workload. Use the repository timing scheduler for performance claims. Do not set a speed target from the pass counts in section 3.

### Tests that catch plausible mistakes

- **Changing the wrong occurrence.** Assert that the first fold still runs in a clean variant with the second disabled. Verify that a change before the anchor prevents reuse, including reordering and replacement under the same display name.
- **Incorrect copies.** Change an attribute, a refusal count and a nested OSR array in one branch. Observe the original checkpoint and a second branch. Their stored values and future execution must agree with a fresh session. Verify that fewer retained owner entries also reduce retained reachable modules.
- **Hidden dependencies.** Vary the training input independently of the source and vary the inline budget independently of training. Check actual `graph.runs` counts. A target change must not execute training.
- **Misleading evidence.** Compare an unchanged function, a changed function and a removed function in the same pass. Verify that the active trace contains every prefix occurrence exactly once. A pinned prior run with colliding printed value names should use text comparison.
- **Behavioral regression.** Use `checkTrees` and `programAgrees` for Typed and the existing JS execution comparisons for JS. Exercise the negative control from `apps/typed/src/passes/basic.ts`. Compare the optimized output with the original as well as with a fresh edited run. Report inconclusive cases separately. Assembly and byte counts are diagnostic.

The shared toolkit is published, so include `packages/toolkit/test/types.test.ts`, the distribution and QuickJS checks and the public guide. Keep the core host-independent and use erasable TypeScript. Consult `tools/gate/docs/user-guide.md` chapters 1 and 8 and the feature test playbook. Run tests through the repository's gate with the branch base. Coordinate a shared-code PR verdict for the toolkit and backend changes. The experiment's narrowed verdict covers only the probe.

### File map for a first review

Paths below are relative to the repository root. Read one row at a time with the associated example open.

| Question | Start here |
|---|---|
| Why did a stage run? | `packages/toolkit/src/stages.ts` |
| How do steps apply? | `packages/toolkit/src/pass.ts` |
| What does cloning share? | `packages/toolkit/src/function.ts` and `data.ts` |
| Which Typed step is repeated? | `apps/typed/src/passes/pipelines.ts` |
| What proves the rewrite valid? | `apps/typed/src/passes/basic.ts` and `analyses.ts` |
| What does JS reuse? | `apps/js/src/whole/session.ts` and `plan.ts` |
| Which JS state is written? | `apps/js/src/whole/optimize.ts` |
| Who owns the current output? | `apps/workbench/src/js/compiler.ts` and `pipeline.ts` |
| How is identity recorded? | `packages/workbench/src/trace.ts` and `compare.ts` |
| Which data crosses the worker? | `packages/workbench/src/adapter.ts` and `worker.ts` |
| What does an instruction represent? | `apps/workbench/src/rv32-listing.ts` |
| What was measured here? | Ticket `scripts/01-replay.mjs` and `sources/observations.txt` |

## 10. Later

- **Remote sessions.** Add a service when a client needs another host. It would require authorization, resource accounting and explicit session lifetimes.
- **Persistent compiler checkpoints.** A saved trace covers offline inspection. Durable resumption would require versioned encodings of IR and compiler state.
- **Nested and incremental replay.** A fixed-point iteration, an individual function or a control-flow region needs additional dependency information before it can be resumed independently.
- **Multiple retained executable branches.** Measure anchor misses and retained origins before choosing an eviction policy.
- **Additional front ends and Mid replay.** First establish a working contract with Typed and TJS, then apply it to another pipeline with a known state copier.
- **Native heap telemetry.** Instrument actual runtime allocation sites before reporting native bytes saved or collection effects.
