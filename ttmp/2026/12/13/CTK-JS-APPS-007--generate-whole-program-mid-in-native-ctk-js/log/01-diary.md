---
Title: Diary
Ticket: CTK-JS-APPS-007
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
LastUpdated: 2026-12-13T06:41:56.815646227-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1 — Set the boundary and probe training coverage

Started at 7dd543e on ctk-js-apps-001/package-probes. I used the APPS-006 control to distinguish missing runtime features from compiler stages already implemented.

### Prompt Context

> Ok, create a new ticket to implement the missing parts so we can do whole-program mid generation. Then create a design doc and impement, step by stpe, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

### What I did

Created the ticket, design, task list and diary. Read the previous stage receipts and traced the BigInt uses through the rtq checker, image, buffers and serializer.

### Why

The generated compiler must run compileWhole for both functions. The prior integer export did not require a JS heap or console.

### What worked

`node --conditions=ctk-source --input-type=module` with a local Inspector Session and vm.runInNewContext returned 3 for a K.f call. Precise coverage recorded offsets 16 and 33 for methods f and g, counts 1 and 0. CTK recorded src@17 and src@34.

### What didn't work

The probe showed that a direct offset join would miss the called method. `cat /sys/fs/cgroup/memory.max` reported `No such file or directory`. The scheduler remains the authority for shared memory.

### What I learned

The existing decimal table generators can run during packaging. The compiler still has to initialize tagged words and produce the program-specific image itself.

### What was tricky to build

The goal requires separating static data from any program-specific lowering. I excluded runtime Mid and image snapshots from the packaging plan.

### What warrants a second pair of eyes

Review the supported word domain and training selection. A larger program needs an independent coverage run.

### What should be done in the future

Implement and exercise the word primitives, then run the actual compiler.

### Code review instructions

Read design-doc/01 with APPS-006 sources/whole.json. Where used below, $S is this ticket’s scripts directory, $B is APPS-006/scripts, $A is APPS-002/scripts and $W is $S/work.

### Technical details

Generated files stay under scripts/work. Heavy builds and runs use batch, one at a time.

## Step 2 — Implement exact words and train the compiler

The design in 334abdc separates resources from run-time decisions. I added the compiler word operations, the first native regression and the build and verification scripts.

### Prompt Context

See Step 1.

### What I did

Added a sign and a uint64 magnitude to the rtq heap, a root map, BigInt constructors and narrowing, value comparisons, decimal rendering and explicit Number conversion. Unknown unary minus now goes through generic lowering. DataView shares the existing 32-bit byte transfers for 64-bit halves. Split the generated decimal resources from per-image scratch buffers.

### Why

Image bytes include signed tagged integers and floating point bits. The sign and magnitude can represent both extremes without rounding via a double. Scaling an int32 by a power of two preserves every significant bit before conversion to BigInt. Direct hex bounds in the checker avoid exponentiating to 2^64.

### What worked

`cd apps/js && node --conditions=ctk-source src/cli.ts rtq check` accepted 56 classes and 710 builtins. `batch bash $A/07-test.sh --test-name-pattern "compiler words"` passed the one selected test with collection and verification at every allocation. `batch bash $S/00-run.sh 01-train.mjs` first selected 1,349 bodies before runtime changes. `batch bash $S/05-bootstrap.sh` then selected and lowered 1,350.

### What didn't work

The source importer still refuses the host-only class implementation in `ctor`, `new.target (at 474487)`. The trained entry never calls this interpreter helper. No selected body was skipped.

### What I learned

V8 counts 1,301 entered ranges in the updated bundle. CTK also has synthetic methods. The Inspector session runs only for selection and drops the generated text. The later backend reads only the output of a fresh native process.

### What was tricky to build

Width 64 needs an explicit mask because machine shifts wrap the count. Width 0 has no sign bit. The test also checks opposite-endian reads of the same aliased backing buffer.

### What warrants a second pair of eyes

Check signed comparison and unknown unary minus in numbers.ts and whole.ts, plus the ordering of bytes in ViewLoad64 and ViewStore64. The arithmetic domain is intentionally limited.

### What should be done in the future

Run the generated compiler, then read and execute its whole output. Investigate each failure at the first stage where it appears.

### Code review instructions

Review runtime/bigint.rtq with test/package-native.test.ts. Read scripts/01-train.mjs through 04-check.mjs in order. scripts/05-bootstrap.sh is their serial runner.

### Technical details

The initial Node builder cap of 20 GiB allows for a larger selection than APPS-006, which used 6.56 GiB for 930 compiler bodies, and for transient backend allocations. This is an upper bound, not a measurement. All generated files are ignored in scripts/work.
