---
Title: Circuit implementation diary
Ticket: CTK-OPT-001
Status: active
Topics:
    - frontend
    - backend
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/circuit/src/lower.ts
      Note: Embedded sample binding and emission
    - Path: repo://apps/circuit/src/schedule.ts
      Note: Legality and cost decision
    - Path: repo://apps/circuit/test/sample.test.ts
      Note: Independent Wasm caller and scalar checks
    - Path: repo://ttmp/2026/12/27/CTK-OPT-001--shared-optimization-for-stateful-computations/scripts/03-radio.mjs
      Note: External Radio verification
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-27T22:39:04.001145863-05:00
WhatFor: ""
WhenToUse: ""
---

# Circuit implementation diary

## Step 1: Check the signature at an actual Wasm call

The design at c5e336e proposed binding an ordinary argument to two
independent values. A scalar broadcast loses one of those values.
An external Wasm function now calls the exact artifact used by the
linker. It exercises the functional path and the module type check.

### Prompt Context

**User prompt (verbatim)** “Ok, implement them, would you use subagents?”

**Follow-up (verbatim)** “alright, have them go at it, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

Then when each is finished,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
 Commit and push the bsidian vault when done (go-go-parc vault).”

**Assistant interpretation** Implement the circuit portion of CTK-OPT-001.
The parent session handles the reports and vault.

**Inferred user intent** Change a real call boundary and let Noise compare
independent voices, sharing between channels and its current stereo loop.

### What I did

- Read the existing guide, compiler graph, lowerSample and sample tests.
- Added an independent Wasm module with an imported function. It uses
  Mid's importFunction and a v128.load from caller-owned memory.
- Added ordered input binding and reused scalar and SIMD emitters.
  Kept old-history reads ahead of stores and recorded the output layout.
- Added the Mid switch where the sample invokes the optional pipeline.

### Why

The proposed internal function builder would leave the production
export type untested. Importing the real function also catches an ABI
change that leaves its body correct. The scalar option lets the same
oscillator code serve a single voice and an unmatched tail.

### What worked

From apps/circuit with the F12 careful.sh short wrapper, ran
`node --conditions=ctk-source --test --test-name-pattern='sample|per-instance|origins' test/sample.test.ts`
and `npm run check`. All five passed on Node 24.18 and tsc passed.
Observed [2, 13] followed by [7, 12] with Mid on and off.

### What didn't work

- A minimal `node --conditions=ctk-source --input-type=module` probe
  with b['f64.const'](0) stopped at encode.ts:172 with
  “TypeError: Cannot convert 0 to a BigInt”. The bits take 0n.
  The corrected probe returned the kernel.sample import.
- Before implementing, `node --conditions=ctk-source --test --test-name-pattern='per-instance' test/sample.test.ts`
  failed with “Error [LinkError]: WebAssembly.Instance(): Import #0
  "kernel" "sample": imported function does not match the expected type”.
  The unmodified compiler gave the scalar type. This was the negative
  control for the independent declaration.

### What I learned

The parameter count stays constant during this change. A matching
count cannot prove that a caller passes a pair.

### What was tricky to build

The first input is unused after folding. Its slot must remain at
position zero. Indexing a list of surviving reads loses that slot.
The binding copies kernel.shape.inputs, retained by the CK optimizer.

### What warrants a second pair of eyes

Check the surrounding linker for the semantic distinction between
two voices and two channels. Both use v128.

### What should be done in the future

Exercise pairing with unequal durations and ordered effects. Run the
repository gate after integration. No manual full suite was run.

### Code review instructions

Read sampleBinding and lowerSample in apps/circuit/src/lower.ts,
then pairedCaller in apps/circuit/test/sample.test.ts. Change the
second vector to verify that the previously committed state is used.

### Technical details

The test wrapper has its own staging memory. It supplies two i32
pointers into the callee memory, an unused f64 and a v128. The
production output remains a single function without imports.

## Step 2: Group only independent copies, then check the suffix

A second caller needs the same distinction as the sound generator.
Two vertices of a fixed transform can share a vector. A smoothing
operation reads the previous point and has to stay in order.

### Prompt Context

**User prompt (verbatim)** See Step 1.

**Assistant interpretation** Implement the common schedule and make
the first failing condition visible to the caller.

**Inferred user intent** Inspect legality before committing to a code
generation strategy or claiming a gain.

**Commit (code)** bd8ab60 introduced the per-instance ABI.

### What I did

- Used the existing tk.graph stages to separate binding, variation,
  legality, cost and demand for each code shape.
- Checked the application-level byte ranges directly. The existing
  Mid alias analysis takes SSA pointer roots and operates later.
- Extended the external caller to stage several vectors. Used it
  for a two-coordinate transform and the F12 Radio pair kernel.
- Ran scripts/03-radio.mjs with the F12 root as its argument and
  recorded the complete observation in sources/radio.txt.

### Why

One incoming copy can end before its partner. Keeping a finished lane
active can update its state or read beyond the end of an input.
The common prefix ends at the shorter length and only the surviving
state advances after that point.

### What worked

The targeted command in apps/circuit was
`node --conditions=ctk-source --test --test-name-pattern='schedule|per-instance|scalar sample' test/sample.test.ts`.
All four selected tests and npm run check passed. The point transform
returned x [12, 18] and y [3, 5]. Its ordered alternative returned
[0.5, 2.25]. An edit that swapped the longer voice reused the compiled
pair but selected the other owner for the tail.

The Radio script compared six history fields and two outputs for each
of 34,752 and 38,592 local steps. All 586,752 comparisons matched.
The paired step has 337 decoded instructions in a 2017 byte module.
The scalar step has 346 in 1059 bytes. Neither number measures time.

### What didn't work

- npm run check reported “src/schedule.ts(124,52): error TS2339:
  Property 'axis' does not exist on type 'Selection & { params:
  Readonly<{}>; }'.” Used the existing fn help context instead.
- At the CTK root, `node --conditions=ctk-source "$p/scripts/03-radio.mjs" ../../2026-12-24--f12-os`
  reported “Error [ERR_MODULE_NOT_FOUND]: Cannot find package
  '@go-go-golems/ctk-circuit'”. The private workspace was not linked.
  Like probe 02 the script now imports the source entry by absolute path.
- `npm run -s gate -- plan test --base c5e336e` reported “error: unable
  to create temporary file: Read-only file system”. Outside the sandbox
  the gate could write its temporary index. Its plan reached circuit
  tests on x64 and arm64 and the x64 type check.

### What I learned

A conflict check on memory alone cannot detect the effects of a shared
generator. The client names that generator before packing. Its name
is returned with the refusal.

### What was tricky to build

Trial changes affect both code and spans. Comparing relevant options
and the need for each step with the stage graph's same callback keeps
an unchanged artifact while invalidating the old suffix owner.

### What warrants a second pair of eyes

The CK graph has no representation for the surrounding client's memory
or effects. Omitting them from a trusted input makes the plan unsound.
The numerical experiment used the production kernel and measured
lengths with synthetic controls, not a complete song or a speed test.

### What should be done in the future

Measure end-to-end latency and setup on the consuming platform.
Keep trial selection explicit until those measurements exist.

### Code review instructions

Read src/schedule.ts and the schedule cases in test/sample.test.ts
under apps/circuit. Compare the transfer of the six state fields in
scripts/03-radio.mjs with the recorded binding.

### Technical details

The cost test assigns unit prices for one scalar and one paired
iteration. A tail premium of one unit on two iterations and a setup
cost of one exactly cancel three units of prefix savings. This
constructs the tie case without a timing threshold. No manual full
suite was run.
