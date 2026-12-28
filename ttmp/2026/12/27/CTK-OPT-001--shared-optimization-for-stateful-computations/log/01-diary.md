---
Title: Diary
Ticket: CTK-OPT-001
Status: active
Topics:
    - frontend
    - backend
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Record the design probe, reader review and delivery.
LastUpdated: 2026-12-27T21:58:58.37423913-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1: Measure two independent histories and review the intern guide

I separated the two repositories and traced the circuit frontend through the embedded sample emitter. Before outlining, I wrote the intended progression in `sources/teaching-plan.txt`. I saved the completed draft for a fresh model reader and recorded the first interpretation and comprehension gaps before revising.

### Prompt Context

**User prompt (verbatim)**

```text
ok, you create two tickets, one in f12-os, and one in compiler-toolkit (not sure if we have a submodule or what):

the f12-os one to do:

## 4. What I would actually implement first

I'd prioritize the following passes, in this order.

| Priority | Pass | Expected opportunity | Difficulty |
|---:|---|---|---|
| 1 | Per-operation profiling | Identify actual expensive operations | Low |
| 2 | Expanded DSP IR | Enable subsequent optimizations | High |
| 3 | Rate inference and invariant motion | Eliminate repeated mathematics | Medium |
| 4 | Constant propagation and specialization | Simplify generated programs | Low |
| 5 | Loop fusion | Reduce intermediate memory traffic | Medium |
| 6 | Vector math intrinsics | Reduce scalar math calls | High |
| 7 | Voice vectorization | Exploit independent voices | Medium–high |
| 8 | Buffer allocation | Reduce memory and allocation costs | Medium |
| 9 | Incremental evaluation | Accelerate interactive edits | Medium |
| 10 | Multicore scheduling | Exploit additional cores | High |

I would use four benchmark compositions throughout development.

- Radio Tap — single-voice FM synthesis and scalar mathematics.
- Radio Sleep — six-voice vectorization and scheduling.
- Glass Sleep — substantial oscillator and transcendental computation.
- A complete multi-character room — realistic mixing, caching and interactive performance.

Every pass should be independently switchable so we can measure its contribution.

---

the ctk one is a design doc / analysis for the bigger picture.

---

Reload the relevant skills (because we added a pan pedagogy upfront, review after section) and Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
 for both.
```

**Assistant interpretation** Deliver two researched designs and bounded experiments. The product changes are future work.

**Inferred user intent** Let a new developer tell which optimizations exist and where to begin the next measured change.

### What I did

Read the toolkit design and API guidance, CK placement and sample emitter, Mid optimization schedule and loop vectorizer. Ran `node --conditions=ctk-source` on `scripts/01-lanes.mjs` from the CTK root. Both probes used Node 24.18 and the desk's bounded test slot. Created the ticket, guide and diary with docmgr and related four source files.

### Why

A two-step execution distinguishes a broadcast from a private increment without requiring a complete synthesizer.

### What worked

The ordinary input produced [4, 14]. The carried increments produced [4, 16]. The probe asserted all four result pairs. The model reviewer saw the guide alone. `sources/review.txt` records the first reading. The reader now explains why renaming the argument still broadcasts, assigns binding to CTK and grouping to F12, and preserves both histories for A when B ends.

### What didn't work

Initial source lookup gave `head: cannot open 'packages/mid/src/opt/index.ts' for reading: No such file or directory`. Used `packages/mid/src/index.ts` and `opt/pipeline.ts`. The toolkit manual and design are under `packages/toolkit/docs`. No runtime probe failed.

### What I learned

The current input splat and vector-valued knobs answer different questions. A new loop vectorizer would duplicate existing machinery and miss application state ownership.

### What was tricky to build

Keep the two initial step values separate from the two changing phases. Teach old-state ordering within a lane separately from independence between lanes.

### What warrants a second pair of eyes

Check the enclosing caller alongside each future binding change. The current test exercises the memory representation only.

### What should be done in the future

Use the study when implementing a circuit input binding. No compiler changes, gate runs, full test suites or throughput claims belong to this design-only checkpoint.

### Code review instructions

Read section 1, run the probe using the command in the guide, and compare `sources/lanes.txt`. Follow the source relations to inspect the relevant loop. Use `docmgr doctor --ticket CTK-OPT-001` to check the record.

### Technical details

F12 baseline `2a7f558` and compiler-toolkit `17d32f3` are separate checkouts. The toolkit's two local sample commits precede this ticket. The upload command used `remarquee upload bundle`, a two-level table of contents and non-interactive mode.

```text
OK: uploaded CTK Optimization - Independent Voices and Vertices.pdf -> /ai/2026/12/27/CTK-OPT-001
```
