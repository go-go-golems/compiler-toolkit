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
RelatedFiles:
    - Path: repo://apps/halide/src/algorithm.ts
      Note: Definition ordering and bounds
    - Path: repo://apps/halide/src/mid.ts
      Note: Native loop lowering
    - Path: repo://apps/halide/src/plan.ts
      Note: Compact bands and row retention
    - Path: repo://apps/halide/test/pipeline.test.ts
      Note: Placement combinations and structural checks
    - Path: repo://ttmp/2026/12/14/CTK-HALIDE-002--multi-stage-image-scheduling-and-native-mid-lowering/sources/work.json
      Note: Comparison across placements
ExternalSources: []
Summary: Shared image producers, memory bounds and native CPU lowering
LastUpdated: 2026-12-14T00:39:01.518701389-05:00
WhatFor: Understand and validate image scheduling
WhenToUse: When modifying an image stage or its execution order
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

## Step 3: Generate counted native loops and compare complete images

In `c05bfef` I introduced the plan consumed by both paths. `e30404b` lowers that plan into Mid and adds the comparisons. The native host work in `379ca5b` and `28edd2b` runs those programs. The first Gate request showed the native checks succeeded on both architectures. The last test declaration failed to parse, requiring a test correction.

### Prompt Context

See Step 1 for the request. The design calls for a real CPU compiler operating on the same scheduled program as the serial path.

### What I did

I emitted nested counted loops using `MidControl` and fixed-width operations in `apps/halide/src/mid.ts`. The first rolling group fills the window, and the steady state stores one new row per band. `test/fixtures.ts` centralizes the shared test data after the first Gate snapshot. `test/pipeline.test.ts` enumerates inline subsets and strip heights.

### Why

A general lowering from a CFG with a block per source loop is unnecessary because the source has no CFG. `tk.lower` transfers existing blocks. This frontend creates new control flow from the compact plan, so it uses `MidControl` directly. Reusing `verifyMid` and `tk.std.verifySSA` checks the emitted program.

### What worked

`node --conditions=ctk-source ttmp/2026/12/14/CTK-HALIDE-002--multi-stage-image-scheduling-and-native-mid-lowering/scripts/03-work.mjs` produced [work.json](../sources/work.json). Sharing P and inlining B and D used 30 scratch bytes for the 5 × 7 case. Computing at root required 300. Both evaluated P 45 times versus 175 for inlining all stages. The mixed rolling body had 275 Mid values both before and after doubling image height.

### What didn't work

`npm run -s gate -- test --base 2543d3b --suites test/apps/halide,typecheck/apps/halide` submitted `r5993`. `npm run -s gate -- log r5993` showed `test/pipeline.test.ts(96,1): error TS1005: ')' expected.` The last test ended with a brace alone. I closed its call and repeated the same Gate command.

### What I learned

The host can run the original separable filters and new graph through the same command interface. The inline plan used fewer Mid values than either stored schedule on this input despite performing more arithmetic. Static node count does not predict dynamic work.

### What was tricky to build

The same instruction accesses a ring slot on a different row of each stage. Convert each read to that stage's local coordinates before taking its remainder. Align intermediate buffers to their element width independently of the preceding allocation.

### What warrants a second pair of eyes

Review the no-wrap case, where a full-height slot needs no modulo, and the `input` byte load, whose displacement accounts for the WASI header.

### What should be done in the future

Keep logical work, code size and time measurements separate when comparing placements.

### Code review instructions

Trace `lower` to `repeat`, `address` and `pixel`, then compare the same bands in `execute`. Check named sources in the asymmetric fixture, where the root reads P directly and indirectly.

### Technical details

The image layout rejects allocations beyond memory32 before generating code. Native filter invocation works on bulk bytes. The host checks its own output limit separately.

### Second focused verdict and correction

`npm run -s gate -- test --base 2543d3b --suites test/apps/halide,typecheck/apps/halide` gave `r6001`. All 16 tests per mode on each native architecture passed. `npm run -s gate -- log r6001` showed `src/mid.ts(66,59): error TS2739: Type '{ [name: string]: any; }' is missing the following properties from type 'Sample': from, dx, dy`. Testing a string tag did not narrow the toolkit's value. I changed Mid expression handling to the toolkit's `Value.is` type guard from the TypeScript chapter of its guide and submitted the same request.

## Step 4: Verify the corrected image compiler

The focused run now passes on both native targets. I linked the evidence and separated the tested source revision from later ticket-only changes.

### Prompt Context

See Step 1. `9abdcf6` corrected the missing delimiter and `9aec376` narrowed the Pixel read attributes with the toolkit guard. This step records the result. The coordinator owns the combined checkpoint and paired timings.

### What I did

Ran `npm run -s gate -- test --base 2543d3b --suites test/apps/halide,typecheck/apps/halide` in tmux session `ctk-hl2-typed`. Copied the [bounded Gate receipt](../sources/gate-r6007.txt) from the final verdict. Reviewed README and ticket links and the source diff against the base.

### Why

A successful typecheck on its own would leave the runtime change in the read predicate unverified. The focused test request covers the whole workspace on both configured architectures without rerunning unrelated tools.

### What worked

`r6007` on `25c3384b04482135` passed all 13 items. Gate reported eight seconds after submission. Each target ran 16 tests per mode. The x64 typecheck passed. The successful request includes first-band warmup, steady-state replacement, short final strips, output width, unaligned input views and repeated host use.

### What didn't work

An initial local relative-path inspection printed `../13/CTK-HALIDE-001--halide-algorithm-and-schedule-separation/index.md BROKEN`. I corrected the index link to traverse the ticket folder as well as its day, then repeated the inspection successfully on eight files.

### What I learned

The 227 full-image checks derive from one inline case plus eight materialization subsets times the sum of two whole/rolling schedules and H+1 strip choices per fixture. H takes values 7, 1 and 11. This includes strips crossing the halo length and strips larger than the output.

### What was tricky to build

Both a negative logical image origin and an unaligned host byte view can change the apparent base address. The local address translation accounts for the former. Transfer of the supplied byte span handles the latter. The native two-page output case checks the combination of packed buffers and system calls.

### What warrants a second pair of eyes

The implementation assumes finite graphs within compiler resources. Inlining can duplicate work along every path and produce large generated bodies. Review cardinality and storage separately before changing default placement.

### What should be done in the future

Read the coordinator's integrated results before estimating speed. Consider a cost model only once the measurements distinguish compiler work from native command startup.

### Code review instructions

Compare [the work measurement](../sources/work.json) and [Gate receipt](../sources/gate-r6007.txt). Then trace the asymmetric case through its two independent definitions in `scripts/02-pipelines.py` and `apps/halide/test/pipelines.json`.

### Technical details

The guide's upload precedes implementation. Its source describes prospective interfaces. Current runnable examples are in `apps/halide/README.md`.
