---
Title: Diary
Ticket: CTK-JS-APPS-006
Status: active
Topics:
    - testing
    - tooling
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T00:28:39.91049788-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1 — Reproduce the boundary after bytecode

I started at 5a4f951 on the package-probes branch. The previous native executable contained only the JavaScript frontend. The memory cost of native lowering inside a native compiler was still unknown.

### Prompt Context

> Ok, create a new ticket, and keep a detailed diary as you work. commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

> what does bootstrap through ... mean, btw

> so what happens in between bootstrap through ign ir and bootstrap through mid? what code needs to be written?

### What I did

Opened CTK-JS-APPS-006 with docmgr, added the design, tasks and this log, and built a fixed-input probe. The Node reference records function names, block counts, operations, operands and attributes. The CTK host evaluator runs the same bundle and records entered functions.

### Why

The goal is to move the computation into the executable one stage at a time. Reusing the existing compiler avoids introducing a second lowering.

### What worked

The Node Function probe returned `1 2` for a Proxy and Reflect property access. `batch bash "$S/00-run.sh" 01-bootstrap.mjs probe` then produced matching Ign projections for main and twice on Node and the CTK host. 511 of 2,526 functions ran. No translated function was skipped.

### What didn't work

The same command reported `ctor` with `new.target (at 706475)` in an unused class evaluator and warned `Big integer literals are not available in the configured target environment ("es2019") and may crash at run-time [bigint]`. I silenced that repeated esbuild warning for subsequent runs. The probe still records calls to BigInt.

### What I learned

The host read Float32Array, Float64Array, BigUint64Array, BigInt, Proxy and Reflect outside the native image. `translateFunction` always uses a proxy to split throwing instructions. The SSA builder pulls in Mid numeric evaluation even when the translator supplies its own variable operations.

### What was tricky to build

The output needs to detect a wrong operand even when both functions exist. The add in twice has two references to the same parameter.

### What warrants a second pair of eyes

The entered body set is specific to this input. Executing an omitted body would invalidate this experiment.

### What should be done in the future

Separate the shared SSA operations and select the plain builder for functions without handlers, then build the native executable.

### Code review instructions

Read `scripts/01-bootstrap.mjs` with APPS-004 `scripts/03-boundary.mjs` and inspect `scripts/work/expected` after the probe.

### Technical details

Here and below `$S` denotes the scripts directory of this ticket. Generated compiler bundles and binaries stay in its ignored work directory.
