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
