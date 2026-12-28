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
    - Path: repo://apps/circuit/test/sample.test.ts
      Note: Independent Wasm caller and scalar checks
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
