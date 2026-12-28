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

## Step 2: Follow generated values and distinguish the two meanings of sine

The first guide explained why a shared argument was broadcast. An
implementer still had to infer how to inspect the operation, change its
calling convention and prove that the change preserved a complete
calculation. I expanded the worked example through CK, Mid, the decoded
WebAssembly operand stack and the values observed in memory.

### Prompt Context

**User prompt (verbatim)** “this is way shorter than previous design/implementation docs, why?”

**User follow-up (verbatim)** “do it.”

**Assistant interpretation** Expand the existing architecture study
to the requested textbook and implementation depth. The prior design
checkpoint is `cdda136`. The compiler implementation is at `17d32f3`.

**Inferred user intent** Make the design usable to a new implementer
who needs to reason about correctness and performance independently.

### What I did

I read the existing guide and recorded a second teaching plan in
`sources/teaching-plan.txt`. I checked the source path through
`apps/circuit/src/compile.ts`, `passes.ts`, `levels.ts`, `kernel.ts`,
`lower.ts` and `algebra.ts`. I checked Mid alias, loop movement and
vectorization rules and compared the generated sample signature with
the separate F12 `host/noise/link.mjs` and `dsp.h` callers.

The new ticket probe is `scripts/02-trace.mjs`. From the CTK root I
ran the following command using Node 24.18. The filter removes only
trailing display spaces from printed instructions.

```sh
p=$(echo ttmp/2026/12/27/CTK-OPT-001--*)
node --conditions=ctk-source "$p/scripts/02-trace.mjs" |
  sed 's/ *$//' > "$p/sources/trace.txt"
```

### Why

Changing the lane binding without tracing the call would miss a scalar
caller and could corrupt state. Counting a change in a pass report
does not identify which expensive operations the emitted program saves.

### What worked

The advance fragment emitted one vector add and produced [4, 14] on
the second call. The duplicated product dropped from seven CK result
values to three while retaining both source locations. The result was
[18, 18]. The new guide connects each observation to a proposed test
and includes a worked partial pair, a counterexample with neighboring
vertices, explicit numerical boundaries and a measurement protocol.

### What didn't work

The probe ran successfully. An assumption about exact substitution
failed. The embedded CK sine sample made no imported calls and returned
positive zero for negative zero. The host returned negative zero.
At half pi the corresponding results were 0.9999999999999999 and 1.
`strictZero` restricts CK rewrites. It does not change the implementation
of sine into the host function.

### What I learned

The immediate question for Radio is whether sharing the oscillator
between channels already captures most of the benefit before packing
separate voices. The study now calls for that comparison. The sine
trace prevents conflating numerical replacement with scheduling.

### What was tricky to build

A state field's two lane values have to survive from step to step. An
ordinary input is a separate argument. The guide shows where function
declaration and operand lowering must use the same ordered binding and
where each state read precedes any next-state write.

### What warrants a second pair of eyes

The proposed `bindInputs` and test-wrapper fragments are design
sketches. The cross-repository call ABI and whether the proposed voice
layout wins on device remain untested. The observed sine cases do not
supply a general error bound.

### What should be done in the future

The parent owns independent review, edits after review and delivery.
A future implementation should start with the changed-input case in
`apps/circuit/test/sample.test.ts`. No compiler code, full test suites,
gate job or timing service was run for an implementation change.

### Code review instructions

Read `sources/trace.txt` beside sections 1 and 6. Check the typed
function arguments, the two branches of the unequal-tail calculation
and the numerical comparison. `docmgr doctor --ticket CTK-OPT-001` and
`git diff --check` were clean at the design checkpoint.

### Technical details

The serialized trace comes from real generated Wasm executed on the
host. The synthetic paired times in section 7 illustrate the statistic.
They are not performance data.

## Step 3: Review and publish the expanded implementation guide

The first edition named the decisions a developer would face. The
second derives them from a running program and asks the reader to
detect a specific incorrect result before planning performance work.

### Prompt Context

**User prompt (verbatim)** “do it.”

**User follow-up (verbatim)** “Yes, send both drafts, source excerpts and results to DeepSeek via Pi”

**Assistant interpretation** Expand the existing guide and replace
its published text after independent simulated reviews.

**Inferred user intent** Teach a newcomer to make and test a change
without requiring the original author to explain the missing steps.

### What I did

Traced the generated program at 17d32f3. Revised the binding record,
caller checks, memory accounting and numerical contract.
Ran new developer, engineer and maintainer reviews of the draft and
again in fresh sessions after revision. Saved both rounds in sources.

### Why

Both a stereo frame and two notes can have type v128. A function
type check alone cannot establish which history each lane updates.

### What worked

The two-step tests distinguish a shared increment from two private
increments. The trace exposes the broadcast in Mid and Wasm.
Verified both published Markdown bodies against the GitHub response.

### What didn't work

Automatic approval review initially blocked sending private material.
The user explicitly authorized the drafts, excerpts and results.
Two first-round sessions exited successfully with empty output.
Repeated them with Pi JSON output and saved the final answer text.

### What I learned

The sine probe changed the sign of zero despite strictZero. The
rewrite option and the definition of sine answer different questions.

### What was tricky to build

Kept source slot indices stable through dead argument uses. Explained
where the proposed caller would check the record before inlining.

### What warrants a second pair of eyes

Generated scalar and vector call sites still need an integration test.
The measured examples supply no general sine error bound.
Simulated reviews cannot establish human comprehension.

### What should be done in the future

Start with the changing increment test in sample.test.ts.

### Code review instructions

Read scripts/02-trace.mjs beside sources/trace.txt. Follow the
state pointer and the step operand from CK to the decoded stores.
Compare sources/01-ctk-r1-* with sources/01-ctk-r2-* for each role.

### Technical details

Pi used lunaroute/deepseek-4.1-flash with medium thinking and no tools.
Gist ef40996992425d10d600348a744cd662a20deb1e remained unlisted.
The upload command confirmed CTK Optimization - Implementation Guide - Edition 2.pdf
in /ai/2026/12/27/CTK-OPT-001. No production optimization was enabled.
