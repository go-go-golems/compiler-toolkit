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

## Step 2 — Run the frontend and translator in the same native program

The boundary probe landed in de8f0f5. I removed the two sources of startup dependencies it identified and verified the native output.

### Prompt Context

See Step 1.

### What I did

Extracted variable SSA from the typed Mid builder. Both typed locals and untyped Ign registers inject their initial value and parameter policy. Kept the plain toolkit builder for functions without handlers. Added a register join with a catching caller in front.test.ts.

### Why

The translator has no need for the typed constant evaluator. A direct import of the old SSA file would still load Mid through typedParams.

### What worked

`batch bash "$S/00-run.sh" 01-bootstrap.mjs` matched the 386-byte Node projection on the second build. Peak RSS was 2,499,652 KiB for the Node process and 10,496 KiB for the native compiler. `batch node --conditions=ctk-source --test packages/mid/test/ssa.test.ts apps/js/test/front.test.ts` passed all 11 tests.

### What didn't work

The first `batch bash "$S/00-run.sh" 01-bootstrap.mjs` exited the native child successfully but failed `AssertionError [ERR_ASSERTION]: Expected values to be strictly equal` with `null jump  {}` versus ` jump  {}`. My mock console used Array.join, which erases null. A Node util.format probe printed `null jump  {}`. I used format for both host runs and reran with peak memory accounting. A preview `sed -n '1,70p' tools/gate/docs/playbook-feature-tests.md | head -22` reported `sed: couldn't flush stdout: Broken pipe` when head closed the pipe. An initial diary edit had a quoting error `SyntaxError: Unexpected number` before execution.

### What I learned

The 443 selected bodies use none of the six previously missing globals. The generated JS is 526,542 bytes.

### What was tricky to build

The builder must restore the current block after inserting an initial value before an existing terminator. That logic now lives once in VariableSsa.

### What warrants a second pair of eyes

Check the plain builder path in translateFunction against the throwing path. The latter still needs a Proxy if the native translator sees a try range.

### What should be done in the future

Identify what the actual whole-program pass imports and uses on this input.

### Code review instructions

Compare the two subclasses with the base and inspect the add and call operands in scripts/work/actual.

### Technical details

`/usr/bin/time -f %M true` produced a KiB count. The experiment measures the child separately with that tool. No wall-clock benchmark was requested.
