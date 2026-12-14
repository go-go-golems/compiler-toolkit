---
Title: Replaying optimization passes in a live compiler
Ticket: CTK-LAB-001
Status: active
Topics:
    - tooling
    - js
    - testing
DocType: analysis
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://packages/toolkit/src/replay.ts
      Note: Checkpoint ownership and prefix matching
    - Path: repo://packages/workbench/src/page/lab.ts
      Note: Experiment controls and pass selection
    - Path: repo://apps/js/src/whole/optimize.ts
      Note: Configurable passes and observations
    - Path: repo://apps/typed/src/passes/pipelines.ts
      Note: Repeated pass occurrences
ExternalSources: []
Summary: "Implementation, experiments and limits of a replay owner shared by JS and Typed."
LastUpdated: 2026-12-13T23:50:03.679992636-05:00
WhatFor: ""
WhenToUse: ""
---

# Replaying optimization passes in a live compiler

The Typed example `constants` contains a function called `poly`. Its last expression is `x * b + c * x + a * a`. The definitions above it imply that `a` is 3, `b` is 14 and `c` is zero. A reader can simplify the expression to `14 * x + 9`. When does the compiler learn enough to perform the multiplication `3 * 3`?

Open `workbench-typed.html#constants`, select O1, compile, open Output and select **Layout → Lab**. In `poly` select the second occurrence of `fold`. Inspect its input, output and Decisions. Pin that result and disable the selected occurrence. The display records four reused passes, one disabled pass and three executed passes. The second fold can see facts exposed by constant propagation. Its input was unavailable to the first fold.

This experiment tests three independent properties. The compiler must address exactly one occurrence, recover a valid input for its replacement and explain the changed result with evidence from that execution. The implementation of CTK-LAB-001 puts the first two properties in the toolkit. The evidence comes from the language implementation, survives in the worker and reaches a common workbench page.

## What a pass boundary means

The optimizer consumes an intermediate representation (IR), here a module of functions and their operations. A pass can mutate existing operations, remove them or create new ones. Let M₀ be the initial module and Mᵢ be the state after the first i enabled passes. Mᵢ includes any side data that the next pass reads. Two pointers to the same mutable module cannot preserve Mᵢ and Mᵢ₊₁.

For this example the O1 schedule is defined in [pipelines.ts](https://github.com/go-go-golems/compiler-toolkit/blob/main/apps/typed/src/passes/pipelines.ts). Its slots are assigned before filtering.

| Slot | Original output | With the second fold disabled |
| --- | --- | --- |
| 0:cfg | M₁ | reused |
| 1:fold | M₂ | reused |
| 2:simplify | M₃ | reused |
| 3:constprop | M₄ | reused |
| 4:fold | M₅ | disabled, boundary stays at M₄ |
| 5:simplify | M₆ | executed from a copy of M₄ |
| 6:dce | M₇ | executed |
| 7:cfg | M₈ | executed |

An index into the filtered array changes when a pass is omitted. A name alone matches both folds. Pairing the original index with the name gives the browser a stable address for this plan. The JS plan currently has distinct names and can use each name directly.

The simplest correct implementation of an edit starts over at M₀. In the ticket's [initial probe](https://github.com/go-go-golems/compiler-toolkit/blob/main/ttmp/2026/12/13/CTK-LAB-001--resumable-optimization-and-an-interactive-compiler-workbench/scripts/01-replay.mjs), restarting from the fourth boundary executed three passes instead of seven. The edited run and a fresh run of the same edited plan agreed on all 40 generated inputs. Removing the *first* pass gave zero reusable passes. All seven had to execute and all 40 comparisons again agreed. That control distinguishes reuse from a general reduction in work caused by deleting a pass. It also limits the conclusion. The measurements count pass invocations. They establish neither a wall-clock speedup nor a proof of equivalence for all inputs.

## Separating invalidation from replay

The existing compilation graph memoizes named stages. A dependency change invalidates downstream results. Giving every pass a graph node would make the graph topology depend on every repeated invocation and edit. Keeping a single optimized node would discard the entire pass sequence after a parameter change. An intermediate choice retains the optimizer *owner* in a graph node whose dependencies exclude editable settings.

```text
source ──► frontend ──► specialized input ───► optimizer owner
                │             ▲                       │
                └─► profile ──┘                       ▼
                                            experiment ◄── settings
                                                 │
                                       optimized module
                                                 │
                                        lowering and output
```

In [the JS graph](https://github.com/go-go-golems/compiler-toolkit/blob/main/apps/js/src/whole/session.ts), the owner depends on `specialized`. An edit to `settings` requests a new experiment from that same owner. Changing training replaces the profile and specialization and therefore creates another owner. The JS adapter retains the graph when the single-file entry, text, source mode and trace selection match. Module projects keep their existing bytecode path. The Typed adapter keys its session on the project and trace selection and starts at its unoptimized form, `r0`.

The replay contract applies to deterministic, synchronous toolkit pipelines whose input and pass definitions are fixed for a session. A pass that consults an ambient mutable table needs to expose the table as an upstream dependency, copy it into the state, or explicitly clear the session before changing it. No cache can infer that dependency from the pass name. The browser exposes configured controls through existing parameter definitions. It does not evaluate user-written optimizer code.

## The replay algorithm

[Replay.run](https://github.com/go-go-golems/compiler-toolkit/blob/main/packages/toolkit/src/replay.ts) compares the new plan against the previous plan from left to right. At each position both the slot and configured pass object must match. Matching stops at the first difference. Later passes with identical names can receive changed inputs, so they cannot independently recover their old outputs.

```text
prefix = longest common prefix of (slot, configured pass)
start  = latest usable saved boundary within prefix and requested stop
work   = copy(saved[start] or original input)
records = previous observations through start
for each enabled occurrence from start to stop:
    observe the input, execute the pass once, observe the output
    append its change flag and evidence
    if this boundary should be retained:
        save work and continue on a private copy
replace the old plan, observations and retained boundaries
return work, records and counts
```

A caller can use [the public API](https://github.com/go-go-golems/compiler-toolkit/blob/main/packages/toolkit/docs/guide.md) directly. Here `input` is a toolkit module, and `fold` and `simplify` are existing pass definitions for its IR.

```js
const owner = tk.replay(input, {
  capture(m, pass, index, run) {
    const before = String(m)
    run()
    return { before, after: String(m) }
  }
})
const plan = tk.pipeline('demo', input.ir).use(fold, simplify, fold)
owner.run(plan, { slots: ['a', 'b', 'c'], keep: 'all' })
const inputToLastFold = owner.run(plan, {
  slots: ['a', 'b', 'c'], stop: 2, keep: 2
})
```

Here `stop` counts enabled passes. The second result is an editable copy of the state after `simplify`. Its prefix came from the first run. Asking for a shorter plan replaces the retained suffix. A pin in the browser is a separate display snapshot. It does not preserve a second executable branch.

The caller can retain a single boundary, the default final boundary, no post-pass state with `keep: 0`, or every executed boundary with `keep: 'all'`. The interactive clients choose all. Typed's one-shot compiler uses zero. For a pipeline with k retained states the memory cost includes the sum of the sizes of those states, plus the editable module and evidence. Cloning, observing and printing cost time even when the pass itself is cheap. Retaining only the current plan prevents edits from appending an unlimited sequence of historical plans. Callers still need to release old results and account for references retained through provenance.

A clone isolates the graph of operations. The probe confirmed that an attribute payload can still be shared by different value objects. A pass must treat such payloads as immutable or supply a `copy` implementation that isolates them. A shallow copy of a map that contains mutable records requires the same review. JS records statistics per occurrence, reconstructs the result from the selected occurrences and copies its refusal and allocation maps. Disabling a pass must remove its counters even if the preceding pass came from a checkpoint.

## From a pass invocation to a readable comparison

The capture callback wraps the actual execution. [capturePass and replayTrace](https://github.com/go-go-golems/compiler-toolkit/blob/main/packages/workbench/src/trace.ts) reuse the workbench tracer to capture an input and an output. A decision can refer to a value that a successful optimization deletes. Looking only at the final module would lose the instruction the reader wants to inspect. The page can search the input when it cannot find the original operation in the output.

A warm run assembles a trace from retained prefix observations and the current suffix. The trace includes reused steps but charges elapsed pass time only to newly executed steps. The suffix time excludes costs such as rebuilding the native output. Use the per-pass time to identify an expensive transformation. Use elapsed end-to-end time to understand the delay seen by the user. Those two measurements answer different questions.

The [worker response](https://github.com/go-go-golems/compiler-toolkit/blob/main/packages/workbench/src/experiment.ts) includes a pass identifier, status, help, parameter controls and the recorded data. There are three statuses. An executed pass can change nothing. A reused pass can still have changed the IR on its original invocation. A disabled pass has no output of its own. When possible the page displays the preceding boundary for a disabled occurrence. A separate baseline stores the pinned function, snapshot and settings. The pin does not change when the worker resumes.

The worker owns the editable module and all executable checkpoints. The page submits edits through the existing compile and output requests. Responses for superseded revisions are discarded. Canceling can destroy the worker, so a subsequent request must also work from cold state. No separate server is required. A persisted trace can show evidence, but its printed instructions cannot serve as an executable checkpoint.

## A JavaScript experiment with a negative decision

Build and open `workbench-js.html#hot-call`. Select RV32 and **Layout → Lab**. **Record profile** executes the example in the compiler worker. Only do this for trusted source. The function `sum` calls `twice` ten times, meeting the existing hot-call threshold.

1. Select `sum` and `tjs.inline`. Pin the selected step.
2. Change the inline budget from 460 bytecode bytes to zero. Apply the changes.
3. Inspect Decisions. The inliner reports `callee too large`. Check the hot direct call in the IR. The generic continuation can contain a call in either version.
4. Disable `tjs.eliminate-loads`. Earlier passes can now be reused. The disabled occurrence must disappear from the executed sequence.

Changing the budget binds a new pass definition for the first step. This invalidates the whole TJS pass sequence while preserving specialization and the recorded profile. The inliner also cleans up resume information. Its change flag alone cannot establish whether a particular call was inlined. [The JS observer](https://github.com/go-go-golems/compiler-toolkit/blob/main/apps/workbench/src/js/experiment.ts) records the actual decision, the callee, byte count, budget and source position when available. JS also reports virtualization decisions and reused field values. Retyping and inline cleanup remain required.

Typed supplies a different form of evidence. In `strength`, a nonnegative dividend makes a shift a valid replacement for division by a power of two. The signed example admits −5. Division by four with truncation toward zero yields −1. An arithmetic shift by two yields −2. The range fact explains why one transformation is permitted and the other is withheld. A missing observation is left unspecified.

## Interpreting allocations

The Allocations view combines observations with different units. Always identify the producer and unit before comparing two rows.

| Producer | Quantity | Valid inference |
| --- | --- | --- |
| JS training recorder | object creations observed during the trusted run | how often a recorded site executed |
| JS virtualization pass | candidates, virtualized objects and reasons for keeping objects | which static candidates the optimizer could replace |
| Register allocator | intervals, spill slots, frame size and saved registers where supplied | where the target keeps live values |

In `shapes` the two object literals each have two fields. Grouping by field count would give one entry of two. The recorder instead uses the literal's attribute identity to recover its function and source location, giving two sites of one execution each. The regression test combines those literals with a hot call, disables virtualization and checks that the profile stays unchanged and the old virtualization statistics disappear. The original cold example alone had no specialized pass list. Recording an object creation does not require a hot numeric call.

In Typed's `regalloc-lab`, the measured `mixer` listing had 35 intervals, one saved register and a 16-byte frame. `accum` had 29 intervals, nine saved registers and a 48-byte frame. Both had zero spill slots. The second function keeps values across a call. The example explains why a larger frame can occur even with fewer total intervals. These are target observations for this compilation. None of these three profiles measures total heap bytes retained by the program.

## Following a source location to a machine instruction

A single source expression can produce multiple instructions, get folded away, or contribute to several generated paths. The workbench follows recorded relationships among source positions, value identities, machine operations and final listing lines. It cannot infer a relationship from a matching mnemonic. When no origin is available the line remains unlinked.

Typed records the relationship between RV32 instructions and the final program counter and resolves that counter through the listing. JS preserves bytecode positions within their original functions. Its native output joins the traced lowered functions to the emitted code. The shared backend's optional `onInstruction(line, value)` callback reports zero-based final listing lines for full x64 and AArch64 output. On AArch64 the origin map must follow branch relaxation. Expanding one conditional branch moves the lines that follow it. The backend test exercises this case directly.

In Chromium the JS test followed line 7 through RV32, x64 and AArch64 and found 216, 99 and 99 matches respectively. The Typed test found 13 matches for line 3 and reached an RV32 instruction. These are observations of the recorded relationships in the trace. They are neither dynamic execution counts nor required instruction counts. [The browser exercise](https://github.com/go-go-golems/compiler-toolkit/blob/main/ttmp/2026/12/13/CTK-LAB-001--resumable-optimization-and-an-interactive-compiler-workbench/scripts/03-lab-browser.ts) also switches plans, cancels a worker and tests the lifetime of the comparison pin.

## Validation and resource costs

The first replay experiment established that a prefix could be reused. The shipped tests also cover clearing, changing configured objects, isolating returned modules and retaining only requested boundaries. The toolkit passed 76 tests in both checking modes, the distribution check and the QuickJS check. The Typed suite passed 40 tests. The Typed worker and JS pipeline checks each passed four tests in both modes. After integrating the native backend, all 54 selected gate items passed and the complete workbench app suite passed 49 tests in each mode. The browser exercise ran the new pages and repeated the existing C and JS smoke tests.

One failure in checked mode exposed analysis reads after Typed had already mutated the function. Planning substitutions against the original analysis and applying them after planning resolves this dependency. Another test failed because it searched for decimal 42 in an AArch64 listing that printed `0x2a`. The corrected test checks that the mapped instruction contains the expected constant in either representation. These failures concern different properties. The first is an optimizer correctness problem. The second is a constraint the test imposed on assembly formatting.

The multi-target JS browser exercise observed a renderer peak of 1,619,160 KiB, approximately 1.54 GiB. This is process memory, including the browser, compiler, outputs and page. The measurement cannot isolate replay's share. The first extension worth measuring is retaining selected boundaries for larger inputs and comparing peak memory and the number of passes recomputed on the same edit sequence.

## Reproducing the examples

```sh
npm run build -w apps/workbench -- --typed
npm run build -w apps/workbench -- --js
```

Open the pages under `apps/workbench/dist`. The [workbench README](https://github.com/go-go-golems/compiler-toolkit/blob/main/apps/workbench/README.md) describes the controls. Run evaluates Typed source on deterministic inputs. Output displays RV32. JS supports RV32, x86-64 and AArch64 listings. The browser can inspect and regenerate code without executing those native binaries. The [ticket](https://github.com/go-go-golems/compiler-toolkit/tree/main/ttmp/2026/12/13/CTK-LAB-001--resumable-optimization-and-an-interactive-compiler-workbench) contains the original guide, the probe, screenshots and separate implementation diaries.

## Later

- Measure selective checkpoint retention on large projects before setting a memory budget.
- Add further languages when they can supply reliable pass identities, state isolation and location evidence.
- Evaluate persistent sessions separately if an application needs to resume after worker termination. A cross-process cache requires versioned state beyond the existing observational trace.
