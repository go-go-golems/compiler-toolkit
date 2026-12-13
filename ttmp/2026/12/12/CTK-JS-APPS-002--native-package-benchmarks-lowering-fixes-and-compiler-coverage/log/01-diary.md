---
Title: Diary
Ticket: CTK-JS-APPS-002
Status: active
Topics:
    - testing
    - tooling
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Follow up the four package probes at 027b2b3.
LastUpdated: 2026-12-12T23:01:17.158547217-05:00
WhatFor: Measure independent renderers and investigate language coverage.
WhenToUse: Replaying the application experiments.
---

# Diary

## Step 1 — Set the scope and prepare the workloads

I started on the existing package branch at `027b2b3`. A new ticket separates the original compatibility results from implementation and measurement.

### Prompt Context

**User requests, verbatim**

> Ok, do all 4

> Can we compile ourselves, btw?

The four items refer to the preceding recommendations for Mustache, Preact, Markdown-it and TypeScript. I interpret the additional question as asking which parts of the compiler we can already execute on CTK itself.

### What I did

Read the original receipts, the benchmark driver, the frontend, native lowering, runtime entry point and class helper. Created the design and four tasks using docmgr.

### Why

A successful host execution does not guarantee a native program can run. The workload source and backend used for each result matter.

### What worked

The previous ticket's isolated install and all five bundles were still present. `tools/bench-js` already has a native source build, a startup control and a checksummed timing protocol.

### What didn't work

No new run failed during planning. The original imported Preact listing omits the mapped arguments operation. Use the source path for the benchmark.

### What I learned

The source and V8 entry points can reach different programs even on exactly the same JavaScript.

### What was tricky to build

The benchmark's default PGO path trains on V8 listings. Use the same frontend for training and code generation.

### What warrants a second pair of eyes

Review checksum equality and benchmark input sizes before comparing ratios.

### What should be done in the future

Keep the ordinary application probe as an independent check of the measured workload.

### Code review instructions

Start with design document 01. Review the results together with the CTK-JS-APPS-001 inputs.

### Technical details

Commands run from the repository root. `T` names this ticket, `S=$T/scripts`, `P` is the preceding ticket's scripts directory. `W=$S/work` is ignored.

## Step 2 — Benchmark the Mustache workload

Measured Mustache against Node with a separate training input. The same driver structure will exercise Preact.

### Prompt Context

See Step 1.

### What I did

Bundled the application with the first ticket's pinned packages. The temporary patch adds two workload rows and chooses source compilation for PGO training and compilation. Ran `batch bash "$S/06-timing.sh" mustache apps002-mustache-1`.

### Why

The kernel input convention accepts a standalone bundle. This keeps the benchmark off the shared ladder and gives both native builds the same frontend.

### What worked

The esbuild stdin probe rendered 1. Job r4858 passed every checksum in three rounds on uu CPU 15. Startup-adjusted medians were 93.0 ms Node, 358 ms native and 326 ms PGO.

### What didn't work

The initial timing command failed with `gate: ssh to manuel@uu.local failed (exit 255): Bad local forwarding specification`. The generated socket name included the full ticket path. Retried with a 104-character socket path rooted at the worktree.

### What I learned

The PGO build took 3.50 times the Node execution time. Wall medians including startup were 123, 361 and 328 ms.

### What was tricky to build

The imported and source functions have different keys. Training must also use the source frontend.

### What warrants a second pair of eyes

Node and PGO startup controls were flagged noisy. The three workload cells had at most 1.36% spread.

### What should be done in the future

Exercise the independent Preact renderer with the same workload.

### Code review instructions

Inspect scripts 01–06 and `sources/apps002-mustache-1.md`. The JSON contains the per-round values.

### Technical details

N=200 and 200 rows match the existing React study. N=2 trains on the first parse and a cached render. Three rounds follow CTK-JS-048.
