---
Title: Implementation diary
Ticket: CTK-HALIDE-001
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T21:02:39.271161843-05:00
WhatFor: ""
WhenToUse: ""
---

# Implementation diary

## Step 1 — Prepare the pixel oracle

I installed an isolated reference compiler.

### Prompt Context

> then implement all 6 (in parallel i guess? in worktrees or so?), telling them to ccommit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill) and when finished,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation** Implement Halide algorithm and schedule separation and record reproducible evidence.

**Inferred user intent** Evaluate the toolkit on actual compiler architectures.

### What I did

Used `python3 -m venv /tmp/ctk-hl-ref` and `/tmp/ctk-hl-ref/bin/pip install --disable-pip-version-check halide==21.0.0` in tmux, then Var, Buffer, cast and Func.realize.

### Why

Expected outputs must be independent of the proposed placement code.

### What worked

Halide 21.0.0 doubled the buffer [2,3] to [4,6].

### What didn’t work

`/tmp/ctk-hl-ref/bin/python -` initially raised `ModuleNotFoundError: No module named 'halide'` while pip was still installing. `tmux has-session -t repro-oracles` reported `error connecting to /tmp/tmux-1000/default (Operation not permitted)` in the sandbox. The install log then confirmed success and the import worked.

### What I learned

Halide indexes x first for the row-major NumPy image.

### What was tricky to build

Widen pixels before summing.

### What warrants a second pair of eyes

Check nonsquare tails.

### What should be done in the future

Generate fixtures and implement the compiler.

### Code review instructions

Read apps/tensor/src/schedule.ts before comparing lifetimes.

### Technical details

Base commit `532e962`. CTK-HALIDE-001 on `ctk-repro/halide`.

## Step 2 — Compile placements from one image definition

I implemented relative reads and sums with the typed CTK operation builder, derived half-open input bounds, and lowered schedule choices to serial strip plans.

### Prompt Context

See Step 1 for the user request.

**Assistant interpretation** Implement Halide algorithm and schedule separation and record reproducible evidence.

**Inferred user intent** Evaluate the toolkit on actual compiler architectures.

### What I did

Generated test/reference.json with the isolated Halide wheel using scripts/02-reference.py. A builder probe returned 2 for the sum of two unit-offset reads.

### Why

Two ordered rectangles per strip express the fixed problem without introducing a general loop language.

### What worked

`node --conditions=ctk-source apps/halide/src/example.ts` produced 63 through 171 in all plans. Work and peak scratch were (27,0), (15,15) and (21,12). The graph computed domain once and plan three times.

### What didn’t work

No failures in the application demonstration.

### What I learned

Using Pixel.eval with a contextual read operation lets both functions share the same interpreter.

### What was tricky to build

Inline evaluation must count a new producer evaluation per read. Local strip coordinates must use produce.y0.

### What warrants a second pair of eyes

Inspect the distinction between logical peak elements and actual runtime allocation.

### What should be done in the future

Check the pinned oracle, all strip boundary cases and both architectures.

### Code review instructions

Begin with algorithm.ts, then read the strips generator and executor in index.ts.

### Technical details

Base commit `532e962`. CTK-HALIDE-001 on `ctk-repro/halide`.

## Step 3 — Compare all placements and fix the typed builder

The pixel checks passed before typechecking revealed a mismatch between the runtime builder and the typed signature.

### Prompt Context

See Step 1 for the user request.

**Assistant interpretation** Implement Halide algorithm and schedule separation and record reproducible evidence.

**Inferred user intent** Evaluate the toolkit on actual compiler architectures.

### What I did

Invoked the focused Gate test on both hosts (pre-fix r5592) and resubmitted the correction. The local `--here` runs did not replace shared-host evidence.

### Why

The builder must be usable in typed code under the repository TypeScript configuration.

### What worked

The corrected local Gate r1 on e478ec41d5b7a544 passed four tests in each mode and typechecking.

### What didn’t work

`npm run -s gate -- test --base 532e962 --here --suites test/apps/halide,typecheck/apps/halide` on 83edb01e053f5fc9 gave `src/algorithm.ts(16,33): error TS2554: Expected 1 arguments, but got 2.` The same diagnostic pointed to columns 47 and 65.

### What I learned

Use a single named attribute object for operations with two attributes.

### What was tricky to build

The runtime positional call worked, so an example alone could not catch the error.

### What warrants a second pair of eyes

Check the shape bounds, independent direct sums and every placement in the image suite.

### What should be done in the future

Add the shared-host checkpoint result to the parent.

### Code review instructions

Read the named read arguments after 8fab980 and the fixture generator.

### Technical details

Base commit `532e962`. CTK-HALIDE-001 on `ctk-repro/halide`.

## Step 4 — Verify both architectures and compare stage counts

Recorded the shared Gate result for 8fab980 and 5feb9e3 in the integration worktree.

### Prompt Context

See Step 1 for the user request.

**Assistant interpretation** Implement Halide algorithm and schedule separation and record reproducible evidence.

**Inferred user intent** Evaluate the toolkit on actual compiler architectures.

### What I did

Inspected `npm run -s gate -- test --base 532e962 --suites test/apps/halide,typecheck/apps/halide` and the parent replay.

### Why

Run the same fixture comparisons with checks off and on on each host.

### What worked

r5601 passed all five items. Both uu and bling reported 4 tests in each mode. The x64 typecheck passed.

### What didn’t work

The earlier builder mismatch was corrected before r5601. No new failure on this tree.

### What I learned

Changing root to two-row strips reruns planning alone. On the 3 by 3 fixture this raises producer evaluations from 15 to 21 and reduces peak scratch from 15 to 12 elements.

### What was tricky to build

The time spent waiting for a host belongs to the scheduler, so I separated it from execution in the parent query.

### What warrants a second pair of eyes

Review partial strips and local scratch addressing at nonzero y origins.

### What should be done in the future

Retain this example as a control when extending the input language.

### Code review instructions

Read apps/halide/README.md, scripts/02-reference.py and sources/gate-r5601.txt. Compare the parent replay at 47d9de7.

### Technical details

Base commit `532e962`. CTK-HALIDE-001 integrated from `ctk-repro/halide`.

## Step 5 — Lower signed filters

> don't skimp on proper implementations either, btw, we don't want to just do toy studies.

> could eac example benefit from more testing, how many shortcuts did you take / what do you know needs to still be addressed?

I extended the image compiler to separable signed integer filters.

### Prompt Context

See Step 1 for the user request.

**Assistant interpretation** Implement Halide algorithm and schedule separation and record reproducible evidence.

**Inferred user intent** Evaluate the toolkit on actual compiler architectures.

### What I did

Ran `npm run -s gate -- test --base 532e962 --suites test/apps/halide,typecheck/apps/halide --here`.

### Why

A fixed sum hides sign and window width bugs.

### What worked

Scale probe -10, Halide signed probe -2 and rolling output [5,-4]. Gate r1 on 5ada56c45436fddc passed seven tests in both modes plus typechecking.

### What didn’t work

`npm run -s gate -- test --base 532e962 --suites test/apps/halide,typecheck/apps/halide --here` on 2d0c624920b5d58a gave `src/algorithm.ts(37,9): error TS2322` and `Property 'factor' is missing in type '{}' but required in type '{ factor: number; }'.` I typed the array as Expr[].

### What I learned

Balance the expression trees and infer bounds before narrowing storage.

### What was tricky to build

Overwrite a row only after its last read.

### What warrants a second pair of eyes

Check vertical and horizontal signs separately.

### What should be done in the future

Evaluate native code if speed becomes the question.

### Code review instructions

Read scripts/03-kernels.py and the Sobel wrap test.

### Technical details

Base commit `532e962`. CTK-HALIDE-001 on `ctk-repro/halide`.
