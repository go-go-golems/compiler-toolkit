---
Title: Interactive workbench implementation diary
Ticket: CTK-LAB-001
Status: active
Topics: [tooling, js, testing]
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://packages/workbench/src/experiment.ts
      Note: Experiment data shared by both adapters.
    - Path: repo://packages/workbench/src/page/app.ts
      Note: Compiler and inspection lifetimes.
ExternalSources: []
Summary: Connect the interactive experiment to the existing IR comparison, instruction listing and project model.
LastUpdated: 2026-12-13T23:50:00-05:00
WhatFor: Track the shared JS and Typed page implementation.
WhenToUse: Review interactive pass editing, comparisons, evidence and browser verification.
---

# Interactive workbench implementation diary

## Step 1 — Choose the experiment contract

The existing worker already compiles projects and delivers the trace with the requested target. I put the additional evidence on that result and made the editable pass occurrence independent of pass names. A disabled occurrence remains in the pass list even though the trace contains no invocation.

### Prompt context

See the [coordinator's diary](02-implementing-resumable-optimization.md) for the original request. My part is to let a reader edit a compiler, compare its output, and investigate why an operation changed.

### What I did

I read the LAB design, JS settings, worker, dock, trace and existing IR comparison. I sent the shared data contract in `packages/workbench/src/experiment.ts` to both compiler implementers.

### Why

A second edit or inspection RPC would repeat the existing compilation and project revision protocol. Passing plain evidence with the output also supports reading it without a live compiler. The existing pass descriptor already models the three control types.

### What worked

The existing IR view accepts a pinned snapshot from an earlier compilation. Its comparison calls the conservative text matcher across runs.

### What didn't work

A direct message to the Typed implementer returned `live agent path /root/common_lisp_core not found`. The coordinator relayed the data contract.

### What I learned

An omitted IR means the function may be unchanged. A removal record ends that function's history. No invocation exists for a disabled occurrence.

### What was tricky to build

Repeated names need a compiler-supplied occurrence key. Re-numbering only the passes that ran would move the second fold into the first slot when one is disabled.

### What warrants a second pair of eyes

The browser must not execute trusted training automatically after changing source or restarting the worker.

### What should be done in the future

Exercise warm edits, missing evidence and imported traces in Chromium.

### Code review instructions

Start at `OutputResult.experiment`, `FnStep.occurrence` and the existing `compile` and `output` calls. The supported languages and pass restrictions are in the [LAB design](../design-doc/01-resuming-optimization-passes-and-exploring-compiler-decisions-in-the-workbench.md).

### Technical details

`CompileSpec.options.disabled` holds occurrence IDs. Parameter values are addressed by descriptor name. The shared worker receives no functions from the page.

## Step 2 — Follow a decision across a real edit

I added an Experiment view that controls the existing IR and Output views. Selecting a pass costs no compiler work. Applying a budget or toggling an occurrence requests a new compile and a target. Decisions, register assignments and source matches all read the same result. The page can show the pinned snapshot while the worker is stopped.

### Prompt context

See [the coordinator's diary](02-implementing-resumable-optimization.md) for the user request. The goal is a repeatable way to ask which transformation happened, why it happened and what the target emitted. I exercised the controls through the generated page so each assertion covers a user's route through the compiler.

- `ccbda4b` — CTK-LAB-001 Inspect and edit pass occurrences in the shared workbench
- `fe69d90` — CTK-LAB-001 Keep pass comparisons, source links and register ranges aligned across edits
- `948562d` — CTK-LAB-001 Exercise the laboratory in Chromium on JS and Typed examples

### What I did

- Shared the JS settings fields with Typed. A submit applies a batch of parameter edits. The plan selector remains available for a plan with zero passes. Switching plans drops the old occurrence keys.
- Wired the pass list to IR's existing comparison and pin controls. Recorded decisions identify values in the function's input or output. The inspector displays a decision only for the matching occurrence and value.
- Added a per-output source index. It prioritizes direct machine matches, records columns and links back to the selected value. The Output inspector exposes contributors for a line with multiple origins.
- Added separate displays for static object sites, observed training events and register allocation. A selected live range highlights overlaps. Incoming arguments can have a negative start position.
- Reused the project's Chromium wrapper for the JS and Typed checks. Existing JS and C smoke tests also exercise the shared shell in both served and standalone pages.

### Why

Using one IR comparison preserves the keyboard shortcuts and identity rules. A second lab-specific viewer would have to duplicate both. The existing worker serializes compiler requests and the existing project store saves options. Including the evidence on target output keeps one route for live and captured results. The tradeoff is that native generation is part of an interactive edit even when the user only wants the pass trace.

### What worked

The [JS budget edit](../sources/ui-js-edited.png) kept the same training ID. At budget zero the compiler retained an 11-byte callee and reported `callee too large`. Selecting the decision made that reason visible under the IR. Following line 7 reached instructions on RV32, x86-64 and AArch64. The local Chromium renderer reached 1,619,160 KiB peak RSS during this JS session across three targets.

The [Typed fold edit](../sources/ui-typed-edited.png) reused four occurrences, disabled only `4:fold` and ran three. Re-enabling it restored the selected boundary. The empty `r0` pipeline allowed switching back to O1. Source line 3 had 13 matches and led to RV32. The register lab displayed 35 intervals for `mixer` and 29 for `accum`, including call crossings. Both pages discarded a compile superseded by an edit, kept a pin through cancellation and reported no browser exceptions.

### What didn't work

Two early integration checks encountered type errors during parallel changes. The [evidence](../sources/ui-verification.txt) preserves the commands and diagnostics.

- `npm run gate -- test --base d13863c --here --suites typecheck/packages/workbench,test/packages/workbench,typecheck/apps/workbench` reported `build/capture.ts(53,7): error TS2322`, ending with `Type 'undefined' is not assignable to type 'number'.`
- `npm run gate -- test --base d13863c --here --suites typecheck/packages/workbench,test/packages/workbench,typecheck/apps/workbench,browser/lab-js,browser/lab-c` reported `src/js/experiment.ts(18,9): error TS2367` and `src/js/experiment.ts(18,40): error TS2367`. The invalid comparisons referenced `object_literal` and `new_object`. Both browsers passed. The JS implementer corrected the types and subsequent checks passed.
- Reviewing the first Typed allocation screenshot revealed the leading portion of a parameter range clipped to the left of the chart. The chart now normalizes against the earliest start and follows the allocator's inclusive endpoint rule.

### What I learned

A JS expression can map to many intermediate observations. Line 7 in this example had 216 source matches on RV32. A direct native mark helps distinguish an emitted value from earlier observations. Match counts and listing offsets are observations and never acceptance thresholds.

### What was tricky to build

The pinned artifact needs a different lifetime from the live worker. The pin contains one snapshot, its run number and labels. A new compile can reuse the same numeric IDs for unrelated values, so only the same run compares by recorded identity. The worker checks the expected compile when servicing output. The page separately checks the connection, project, revision and active summary before publishing. An explicit Record profile action is required after source changes.

A disabled occurrence leaves no step in the trace. Its input and output are the same observed boundary. The row retains its own ID to distinguish it from the previous pass whose IR is displayed. A removal ends backward snapshot lookup for that function.

### What warrants a second pair of eyes

The JS renderer retains artifacts for each visited target. The measured memory above is a local observation during the browser check. No memory cap or speed claim follows from it. The page reports observed training events, which cannot measure optimized native heap traffic.

### What should be done in the future

Consider requesting only IR and decisions when output is hidden if measured latency warrants splitting the worker operation. Keep the existing single operation until that benefit is demonstrated.

### Code review instructions

Start in `packages/workbench/src/page/lab.ts` at `passBoundary` and `labViews`. Follow `Workbench.compile`, `Workbench.output` and `adapterClient` through a recompile or cancellation. Check `source-links.ts` against `Workbench.code` and the reverse links in `output-view.ts`. The [browser script](../scripts/03-lab-browser.ts) exercises each sequence. The package README describes the same steps interactively.

### Technical details

With the ticket's `gate/81-lab-browser.ts` linked, run the following in tmux from the repository root. The two lab checks use the local Chromium installation. The C check also needs the pinned C build inputs.

```sh
npm run gate -- test --base d13863c --here --suites typecheck/packages/workbench,test/packages/workbench,typecheck/apps/workbench
npm run gate -- test --base d13863c --here --suites browser/lab-js,browser/lab-typed,browser/lab-c
```

The [recorded verdicts and selected job output](../sources/ui-verification.txt) are targeted checks. The coordinator owns the integration verdict.
