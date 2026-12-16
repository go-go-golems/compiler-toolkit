---
Title: Choosing when and how much Common Lisp code to compile
Ticket: CTK-CL-PERF-03
Status: active
Topics:
    - frontend
    - backend
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/backend.ts
      Note: Entry policy
    - Path: repo://apps/common-lisp/src/world/machine.ts
      Note: Installation ownership
    - Path: repo://apps/common-lisp/src/world/native.ts
      Note: Compile verified inputs into one selected library
    - Path: repo://apps/common-lisp/test/entry.test.ts
      Note: Policy invariants
    - Path: repo://apps/common-lisp/test/install.test.ts
      Note: Cross-world installation and lifetime tests
    - Path: repo://packages/mid/src/opt/pipeline.ts
      Note: Optional transformations
    - Path: repo://packages/run/src/native/window-image.ts
      Note: Preparation and loading
    - Path: repo://packages/run/src/window.ts
      Note: Disjoint entry ranges and shared close
    - Path: repo://packages/toolkit/docs/optimization-studies.md
      Note: Measurement and replay
ExternalSources: []
Summary: Cut unnecessary preparation by measuring entry demand, transformation costs and shared object construction.
LastUpdated: 2026-12-16T10:25:05.548509366-05:00
WhatFor: Choosing when and how much Common Lisp code to compile
WhenToUse: Use for improving compile-to-first-answer cost and sustained editing workflows.
---

# Choosing when and how much Common Lisp code to compile

**CTK-CL-PERF-03** · Milestone B • compilation · [Performance roadmap](../../CTK-CL-PERF-ROADMAP--common-lisp-performance-roadmap/design-doc/01-making-common-lisp-programs-fast-to-build-start-and-run.md)

## Which compilation does a user pay for?

A portable Common Lisp build emits definitions that another world can install. Installing them can also run initializers and build machine code. Delaying installation changes where a user sees the cost. The purpose of this ticket is to reduce the total work for an actual use sequence, identify a good compilation unit, and quantify the trade between first response and subsequent throughput.

The domain is the existing verified Core and bytecode pools in a Session, installed from source, compiled files or saved applications. Study one owner at a time with synchronous compilation. Use [PERF-01](../../CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/design-doc/01-measuring-compiler-cost-execution-and-memory-on-matched-common-lisp-workloads.md) for verified scalar programs, the pinned ASDF system and the independent application. Use a stable implementation of [PERF-02](../../CTK-CL-PERF-02--native-calls-and-guarded-specialization-across-lisp-functions/design-doc/01-keeping-arithmetic-calls-in-native-code-across-live-definitions.md) only in a separate combined comparison. A revised compiler can change emitted instructions. Its Lisp results, phase effects and active code lifetimes must remain correct.

### Two observations that should change the experiment

In [r10529](../../../../../../ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources/r10529.tsv) a portable build took 31.70 ms. Combined native load took 1,241.87 ms for nine links. Entry selection reduced load to 16.10 ms, but through the first small inline call that worker had already spent 361.15 ms. The VM spent 17.00 ms through that answer. Measure both boundaries.

The earlier [RET6 system study](../../../../../../ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/design-doc/01-choosing-a-native-compilation-unit-and-measuring-repeated-compiler-work.md) distinguishes loading a saved application from bootstrapping the same stack from source.

| Policy | Saved through first answer, s | Final links | Repeat ASDF, s | Peak MiB |
|---|---:|---:|---:|---:|
| VM | 2.158 | 0 | 0.538 | 301 |
| Eager | 72.055 | 1,053 | 0.885 | 1,408 |
| On entry | 2.387 | 176 | 13.615 | 434 |
| Application entries | 2.364 | 2 | 0.816 | 310 |

On a cold source load the eager and unfiltered entry policies both installed 2,291 links. Every initializer is an entry. The same study measured 24.40 seconds of bootstrap inside 25.93 seconds of VM time to first answer. Even removing all native work leaves this source cost. Repeat these historical observations on the current tree before optimizing the wrong phase.

## Follow one pool through the machine

```text
source -> Session.compile -> portable file
                                  |
          Session.load -> installPool(core, bytecode, policy)
                                  |
                +-----------------+-----------------+
                |                 |                 |
              VM only        compile now      pending decision
                |                 |                 |
                |                 |          enter lambda id
                |                 |            /         \
                |                 |        decline      accept
                |                 |           |           |
                +<----------------)-----------+       compile
                                  |                       |
                                  +----- executable ------+
                                            |
                                retire pool or close session
```

[backend.ts](../../../../../../apps/common-lisp/src/world/backend.ts) defines `Backend.compile(graph, world, original)` and `EntryPlan`. A declined selector leaves the offer pending. Its `calls` counts entries across a pool, not calls to a specific lambda. Entry zero is the initializer. The plan binds its predicate for future installations. Changing a builder later must not mutate installed pools.

[Machine.activate](../../../../../../apps/common-lisp/src/world/machine.ts) removes a pending decision while deciding, so a callback that reenters the same pool can execute verified bytecode. Existing active frames keep their executable. The stage graph is reconstructible from the stored Core and bytecode. Retaining the entire graph after linking would also retain intermediate representations and instrumentation.

### Use the current policy grammar

```ts
import { Session, native, onEntry } from '@go-go-golems/ctk-common-lisp'
import { nativeWindow } from '@go-go-golems/ctk-run/window'
import { mid } from '@go-go-golems/ctk-mid'

const eager = native(nativeWindow)
const plan = mid.standard.derive('application trial')
plan.steps().get('function/licm').disable()
const selected = onEntry(native(nativeWindow).plan(plan))
  .when(entry => entry.id !== 0)

const view = plan.steps().describe()
const help = selected.help()
const session = new Session().use(selected)
```

Use each deployment in a fresh Session and close it after the last observation. The example edits an optional loop motion step to show how to isolate a change. It makes no recommendation to disable that step. Calling `when` again replaces the predicate. Compose multiple conditions inside one callback. Keep source classification in the driver until it has an independently justified language meaning.

## Experiment 1. Identify work that never earns back its cost

Instrument the source and restore paths at existing boundaries in [session.ts](../../../../../../apps/common-lisp/src/world/session.ts), [unit.ts](../../../../../../apps/common-lisp/src/world/unit.ts), [image.ts](../../../../../../apps/common-lisp/src/world/image.ts) and [machine.ts](../../../../../../apps/common-lisp/src/world/machine.ts). Associate an installation id with the source digest, top-level form, lambda count, initializer work, selected plan, activation order and last release. Preserve source order, compile-time effects and exactly one initialization per required load.

- For a fresh build, record reader, expansion, resolution, Core construction, bytecode verification, serialization, relocation and bootstrap. Use a dependency edit and an unchanged rebuild to determine how much work [the system driver](../../../../../../apps/common-lisp/src/systems.ts) already avoids.
- For a restored program, count installed pools, pools invoked, distinct lambdas, links and actual generated invocations. Count methods used only by subsequent system operations. Include an edit while the old function remains callable.
- Compare VM, eager, first entry, noninitializer entry and a manifest-selected application policy. The simplest policy is entry selection with a known application boundary. Only try a frequency policy when observed repetitions justify its bookkeeping.

```text
for a training trace with build and request events:
    for each pool:
        estimate prepare cost and observed per-use saving
        identify uses before edit, eviction or close
        accumulate savings only after the proposed decision point
    replay each candidate against the complete event sequence
    report first response, subsequent stalls and total cost
freeze the selector
repeat on a distinct application trace and compare prediction to observation
```

The estimated benefit is the sum of the observed saved execution times minus preparation and any added dispatch overhead. A candidate that saves only after the pool is replaced has no value for that trace. Avoid a single call-count threshold. If the evidence is per lambda, first extend the diagnostic record. Do not silently interpret `entry.calls` as lambda-local.

## Experiment 2. Isolate compiler passes

The separate r10529 combined profile reported about 286 ms exclusive in allocation and emission, 134 ms assembling, 132 ms in cleanup simplification and 90 ms in the loader. It also observed 68 Mid and 102 SSA verifier visits, and 34 unroll visits with no reported changes costing 18.8 ms. These instrumented observations identify experiments. They cannot be subtracted from uninstrumented load time.

Use [the toolkit study interface](../../../../../../packages/toolkit/docs/optimization-studies.md) to separate occurrences of the same operation.

```ts
import { tk } from '@go-go-golems/compiler-toolkit'

function profile(label, build) {
  const times = tk.instruments.time()
    .doc({ summary: 'Completed passes for one program and plan.' })
    .groupBy(e => JSON.stringify([label, e.slot ?? null, e.name]))
  const result = tk.instrument(times, build)
  return { result, rows: [...times.passes.values()] }
}
```

Read [Mid's schedule](../../../../../../packages/mid/src/opt/pipeline.ts) before changing a slot. Conditional cleanup belongs to its triggering step. A nested late unroll event may come from another lowering layer. Trace its owner before trying to edit the Mid plan. Zero reported changes can mean a verifier checked a required invariant. Keep trust-boundary checks and all checks required by changed IR.

For controlled exploration, `const owner = mid.replay(program.ir)` followed by `owner.run(plan)` uses private copies and can reuse an unchanged prefix. See [Mid's replay contract](../../../../../../packages/mid/README.md). Use fresh owners after changing assumptions. Compare the original and derived schedules on identical pre-pass IR, then rebuild cold without profiling. Include resulting runtime, code size, register spills if available, build peak and diagnostics. Choose the simplest schedule supported by the entire trace. A pass that changes many nodes can still be unprofitable.

## Experiment 3. Group preparation without grouping lifetimes

[Run](../../../../../../packages/run/src/native/window-image.ts) verifies an exchange layout, clones the program for lowering, emits code, assembles a library and opens a native window. Per-pool libraries isolate lifetime but pay repeated assembler and loader overhead. Start with the existing implementation as control. Group compatible, already eligible units at a known installation boundary, such as a restored set. Avoid delaying a source initializer that may observe earlier definitions.

```text
group by target, ABI, plan and installation boundary
construct one verified module with remapped functions and exports
compile and open the group once
for each participating pool:
    map its local entry id to a verified export
    issue a lease with private transfer storage
release an executable when its pool retires
close the shared library after the last lease and active call
```

Introduce grouping in Run only where preparation and resource ownership require it. Keep pool policy and world identities in Lisp. Check index rebasing, export collisions, frame prefix lengths and module metadata after combining. For a simpler pilot, batch assembly of isolated verified units with disjoint symbols. Prefer it if module merging cannot preserve independent layouts or creates larger optimization costs. Compare the number of preparation steps, file bytes, executable mappings and live bytes pinned by one surviving closure. Count a shared library once. Audit [window.c](../../../../../../packages/run/src/native/window.c) and the existing `loaded` wrapper for accidental retention of IR.

## Delivery criteria

- Extend [entry tests](../../../../../../apps/common-lisp/test/entry.test.ts) for predicate replacement, passive inspection, reentrant decisions, cross-pool calls, saved policies and active frames. Test release in each owner order and an observer that raises during linking.
- Submit Gate correctness for both hosts and controlled measurements through PERF-01. Deliver cold and warm comparisons for source, restore, first request, subsequent system work and edit. Document any regression from deferred work.
- Check the combined helper pilot with [PERF-02](../../CTK-CL-PERF-02--native-calls-and-guarded-specialization-across-lisp-functions/design-doc/01-keeping-arithmetic-calls-in-native-code-across-live-definitions.md). Hand the selected preparation unit, explicit ownership, target settings and measured install costs to [PERF-06](../../CTK-CL-PERF-06--persistent-native-code-and-fast-lisp-application-startup/design-doc/01-restoring-a-compiled-lisp-application-without-rebuilding-its-native-code.md). Keep existing simple policy when no measured trace warrants extra machinery.

## Later

- Asynchronous compilation requires a separate publication and synchronization model.
- Machine-learned schedules need representative training data beyond these controlled fixtures.

## Implementation decisions after inspecting the linker

The source path calls `Machine.run` after each form. A later form can invoke or replace an earlier one before the loader reaches the end of the file. Keep the one-program unit here. The restored application path, by contrast, has a complete checked set of programs and pool identities before linking. PERF-02's `Machine.installPools` registers the complete set, including forward references, before entering any compiler callback. Group only during that second phase. This means a group never crosses a world or a restoration.

The proposed explicit policy has three useful calls.

```ts
const ordinary = native(nativeWindow)
const app = onInstall(ordinary)
  .when(unit => unit.file.startsWith('/application/'))
  .groupBy(unit => unit.file)
const choices = app.describe()
const docs = app.help()
```

- The current `onEntry` predicate still binds on installation and decides at activation. The new `onInstall` predicate decides when a checked program is installed. It receives the initializer source span. Declining a program leaves it on the VM. A policy with no grouping preserves separate eager compilation. Selection and grouping callbacks are synchronous. Settings are captured before visiting the restored set. Passive inspection invokes no selectors.
- A grouped backend receives a nonempty ordered set of graphs in one world under a common linkage context. Its per-program graph computes flow, kernel, sites, transfers and a verified lowering input. Build one Mid module from those inputs with a dense export number across the group. Preserve the bytecode's original function indices in each per-program frame layout. Optimize and verify the combined module once. Ordinary and grouped lowering share one emitter.
- The alternative of concatenating generated assembly needs distinct module descriptor symbols and a loader protocol on both platforms. Constructing a single checked module avoids those changes. Independently trusted deployment code can still provide a WebAssembly link for differential checks.
- A Run utility splits an owned window into disjoint entry ranges. A range checks its local index before translating it to the parent index. A closed range cannot call code kept alive by another. Each pool owns its transfer storage. Count linked resources and bytes once per underlying image, and release them when the last pool retires. Avoid capturing graphs or lists of compiler inputs in published executable methods. When a later group fails to link, earlier groups remain reachable by the Session's existing constructor cleanup.
- A retained closure may keep unrelated code in its library mapped. Instrument this explicitly by replacing one definition at a time and collecting between replacements. Grouping is an opt-in policy because that tradeoff cannot be inferred from a source file name.

### Matched trial

The coordinator is repeating the historical ASDF source and restore experiment on the clean base. Keep that as an application control. Here, generate one image from the checked scalar fixture and an unrelated program in a distinct source file. Compare VM, separate selected eager, grouped selected eager, selected on entry and a grouped alternative plan. Measure source build, image creation, restore, one call per function, steady answers, edits, collection and close. Rotate each variant through each order position. Record time and peak memory in fresh workers, verify the image digest and expected arithmetic independently, and report retained code as definitions are replaced. Use separate profiling workers and `mid.replay` over the actual pre-plan program for an optional pass trial. Recompute the chosen variant cold in a normal worker, so a reused prefix cannot create a spurious startup win.

Evaluate grouping even if a VM application wins overall. Its direct control is selected eager compilation of the identical set. A speed improvement with worse partial-release memory should be reported as a deployment choice. A second control removes a measured optional transform while all verifier obligations stay fixed. Keep sources, declared inputs, receipts and the analyzer under this ticket.

## Decision after implementation

[The measured study](../reference/01-choosing-and-measuring-the-native-preparation-unit.md) compares the complete trace on the same verified image in ten paired trials. Grouping eight selected definitions reduced median paired restore time by 104 ms. It retained 56,104 bytes on x86-64 when one old helper survived, compared to 13,776 for individual release. Leave grouping explicit. Keep mandatory verification and the standard optimizer. The optional loop pass trial found no reliable advantage in omitting those passes. For [the deployment study](../../CTK-CL-PERF-06--persistent-native-code-and-fast-lisp-application-startup/index.md), preserve this selector and vary the native link. Rebuild per-world proofs and execution state on each installation.
