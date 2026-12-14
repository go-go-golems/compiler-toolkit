---
Title: Image compiler implementation diary
Ticket: CTK-HALIDE-002
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Shared image producers, memory bounds and native CPU lowering"
LastUpdated: 2026-12-14T00:39:01.518701389-05:00
WhatFor: "Understand and validate image scheduling"
WhenToUse: "When modifying an image stage or its execution order"
---

# Image compiler implementation diary

## Step 1: Establish the compiler boundary and guide

The previous compiler encoded an unnamed producer and a final stage. I traced a four-stage directional filter through the desired representation and measured the existing schedules to separate the graph problem from the choice of storage. The design gives each producer an identity before assigning a schedule.

### Prompt Context

**User prompt (verbatim)**

> ok, create 2 docmgr tickets, and for each: Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
>
> Then implement in parallel, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

**Assistant interpretation** Extend the Halide study with named image DAGs and a shared executable plan for native code. The coordinator handles upload, native host I/O and final integrated qualification.

**Inferred user intent** Find and resolve real constraints encountered when an image compiler grows beyond a separable pair.

### What I did

Read `apps/halide/src/algorithm.ts`, `src/index.ts` and the existing fixtures. Checked the toolkit's stage graph and Mid's program builder, and compared the native instance and bulk WASI entry points. Captured `scripts/01-baseline.mjs`, its output and a worked design.

### Why

Root materialization computes each cell once but retains the full image. Rolling keeps the producer's combined live window. Shared identities plus a common band partition allow us to prove storage reuse locally.

### What worked

`node --conditions=ctk-source ttmp/2026/12/14/CTK-HALIDE-002--multi-stage-image-scheduling-and-native-mid-lowering/scripts/01-baseline.mjs` verified a two-value Mid function. The output sum was 40528 under all four schedules. Rolling used 15 scratch cells and 35 producer evaluations. The domain ran once and the plan ran four times. `/tmp/ctk-hl-ref/bin/python -c 'import halide as h; print(h.Int(32),h.Func("test"))'` confirmed the local Halide binding.

### What didn't work

`head -65 apps/tensor/src/lower.ts` gave `head: cannot open 'apps/tensor/src/lower.ts' for reading: No such file or directory`. Tensor's actual affine proofs and CUDA lowering have different input and target domains. `head -120 packages/run/src/instance.ts` failed with `head: cannot open 'packages/run/src/instance.ts' for reading: No such file or directory`. The package export resolves to `src/native/instance.ts`. Probing `ls -d /tmp/ctk-repro-halide/.venv*` produced `zsh:1: no matches found: /tmp/ctk-repro-halide/.venv*`. The earlier ticket records `/tmp/ctk-hl-ref`.

### What I learned

The instance interface transfers scalars through a command protocol. For complete images, stdin and stdout on the WASI host permit bulk transfers while reusing the existing native code generator.

### What was tricky to build

A single consumer may be a poor basis for predicting a ring height. Computing the enclosure for every stage before deciding which calls to inline gives every generated loop a common origin.

### What warrants a second pair of eyes

Check that shifted local read coordinates are nonnegative at the point of remainder and that every current-band read occurs before the next overwrite.

### What should be done in the future

Validate the shared plan with an independent Halide function and compare emitted Mid sizes across heights.

### Code review instructions

Start with the guide's P/B/D/F example, then compare `sources/baseline.txt` to the earlier separable algorithm. Inspect the assumptions about valid input regions.

### Technical details

Base `2543d3b`. The guide and probe precede implementation. The source array is packed by increasing x. The Mid layout reserves 12 bytes for a WASI iovec and count.

The coordinator reported `OK: uploaded CTK-HALIDE-002 Compiling Shared Image Pipelines to Native Code.pdf -> /ai/2026/12/14/CTK-HALIDE-002`. The frontmatter check and `docmgr doctor --ticket CTK-HALIDE-002` passed.

## Step 2: Resolve named producers and plan their live windows

The source representation now allows shared reads across definitions. I used the same Pixel expression to infer bounds and compute pixels. The serial executor iterates a compact sequence of fills. Mid lowering follows in the next change, so this is an intermediate commit.

### Prompt Context

See Step 1. The design landed in `b716f91`. The coordinator added native hosting in `379ca5b`.

### What I did

- Implemented `algorithm`, `domain` and `local` in `apps/halide/src/algorithm.ts`. Updated the compiler entry point and created `plan.ts` for placement.
- Added the existing Mid and runtime workspaces to the manifest and lock with `npm install --offline --no-audit --no-fund`.
- Generated the external CPU fixture with `/tmp/ctk-hl-ref/bin/python ttmp/2026/12/14/CTK-HALIDE-002--multi-stage-image-scheduling-and-native-mid-lowering/scripts/02-pipelines.py > apps/halide/test/pipelines.json`. The Halide programs use direct equations. Their coordinate rebasing is independent of our planner.

### Why

Both the symbolic source and compact separable input need one set of proofs. Names encode producer identity. Reconstructing all dependencies from expression equality would merge intentionally distinct buffers. A common band height makes a rolling window safe across branches.

### What worked

The three Halide cases produced 3,392 bytes of JSON. At full width the directional case requests a one-cell halo. The asymmetric case requests one additional column and a two-row halo above and below. The fixture exercises a direct read from P as well as reads through its consumers.

### What didn't work

`rg -n 'topo|dag' packages/toolkit/src/index.ts packages/toolkit/src/stdlib/graph*` reported `zsh:1: no matches found: packages/toolkit/src/stdlib/graph*`. A second search under `packages/toolkit/src/{index.ts,stdlib*}` also missed the directory. The current code lives under `src/std`. Its CFG operations do not order named image equations. The implementation walks the producer references locally.

### What I learned

The toolkit's `Pixel.eval` visits all operands, so domain analysis can use a read visitor. Initial definitions can retain their logical coordinates while both execution paths ask `local` for translated nonnegative offsets.

### What was tricky to build

Strip overlap can vary across producers because a stage's consumers may require distinct neighborhoods. A single row counter shared by all producers would skip live samples. Each slot gets an individual halo and a corresponding fill offset in steady state.

### What warrants a second pair of eyes

Check cycle detection, validation of unused definitions, the output exclusion from inlining, and the requirement that all consumers contribute to a stage before propagation.

### What should be done in the future

Complete Mid lowering and compare all selectable materialization subsets on the fixtures.

### Code review instructions

Read `algorithm.ts` from source normalization through `domain` and then exercise the two group constructors in `plan.ts`. The migrated tail test now checks the relative row counts in the final fill group.

### Technical details

Mixed schedules store any subset of reachable intermediates. The output occupies a complete buffer and never counts toward scratch. Integration tests wait for `mid.ts`.

The initial `git diff --cached --check` reported `ttmp/2026/12/14/CTK-HALIDE-002--multi-stage-image-scheduling-and-native-mid-lowering/scripts/02-pipelines.py:64: new blank line at EOF.` I removed the trailing blank and repeated the check.
