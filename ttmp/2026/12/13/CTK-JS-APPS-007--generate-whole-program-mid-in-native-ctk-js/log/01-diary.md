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

## Step 3 — Diagnose the heap limit and execute the native result

The compiler at c64506c reached runtime lowering. The first full run failed in collection. The same selection and source worked when the builder reserved both copying spaces up front.

### Prompt Context

See Step 1.

### What I did

Used GDB as in APPS-005. The `gdb -nx -batch` Python print probe returned `gdb Python ready`. Inspected the globals at collection and the trap. Recorded the relevant lines in sources/heap.txt. Added a name map from the builder and changed only its `gc.semispace`. Captured output from the separate compiler process and linked the result.

### Why

The default growing heap abandons earlier allocations. Two equal spaces put the normal one GiB heap budget into useful space. The compiler retains a large collection of IR nodes through lowering. The target still gets normal settings.

### What worked

`batch bash $S/05-bootstrap.sh` with the updated 02-build emitted 4,081,892 bytes and 314 functions. readMid accepted ctk-mid/1 and the WASI command returned the same `42` and newline as Node. The host builder peaked at 8,039,172 KiB. The native compiler peaked at 1,060,736 KiB. sources/result.json includes the bundle hash and selected count.

### What didn't work

`batch bash $S/05-bootstrap.sh` at c64506c exited 134 with `ctk-js: abort: the heap is exhausted` and `wasm trap: unreachable`. `batch bash $S/06-trap.sh` reproduced the abort at collection 64, during evacuation. The first run had no generated Mid bytes. An initial diary append was rejected before execution with `SyntaxError: Unexpected identifier 'python'` due to shell quoting. Reissued it in simpler form.

### What I learned

From 539951104 to 808386560 is 256 MiB. The other region ended at 405733376 and only held 128 MiB. HeapTop reached 405733272 while copying. The next 256 MiB would have required 1076822016 bytes, beyond 16384 pages. The memory plan raises the initial module size to include metadata in addition to both preallocated regions.

### What was tricky to build

Native code has no general frame unwind information here. Stack words that resemble return addresses suggest rtq lowering and toolkit value creation. They cannot establish the entire call chain. The collection failure itself is visible directly in heap counters.

### What warrants a second pair of eyes

The runtime sources, invariant tables and compiler body IDs are the resources used at packaging time. The host training run sees the same input and discards its generated text. Check scripts/03-generate.sh and 04-check.mjs for the actual producer and consumer.

### What should be done in the future

Review the final changes for unnecessary host-only edits and document the supported subset. Leave general GC growth policy for a separate investigation.

### Code review instructions

Compare sources/heap.txt with runtime/gc.rtq PrepareNextSpace and src/rtq/gc.ts layOut. Inspect the compiler and output receipts separately. The peak figures describe different jobs.

### Technical details

The compiler bundle SHA-256 remained 26bb92ce2a29427143b8d1ddd1c63fe68a483c84833d2a256abc877a89bf1fa0 across the heap experiment. Inspecting the output JSON confirmed _start, main#call, twice#call, twice#direct, ConsoleLog, CollectGarbage and WriteBarrier.

## Step 4 — Restore lazy imports and verify the final compiler

After the working build in e19a5b2 I checked for unintended effects on the earlier bootstrap stages. They load whole.ts without constructing an image. The final build preserves that property.

### Prompt Context

See Step 1.

### What I did

Changed the four decimal resources to lazy factories in the ordinary build and the packaged build. Removed the edits to HeapView.number, isSmi and read from c64506c. HeapView is absent from this bundle and image.ts already handles scaled int32 values. Added the bounded BigInt domain to the JS README, verified both function names in the entry and recorded the data segments and relevant entries.

### Why

Eager module initialization would evaluate wide powers in programs that only need TJS. Making the factories lazy preserves normal registration and gives the packager one source for the bytes.

### What worked

The APPS-006 bundle probe printed `function` with BigInt calls disabled. `batch npm run check -w apps/js` passed. `batch bash $S/05-bootstrap.sh` lowered 1,350 selected compiler bodies. Native generation emitted 314 functions and four data segments. The linked command and Node each wrote `42` and a newline. `docmgr doctor --ticket CTK-JS-APPS-007` passed.

### What didn't work

The first probe, `node --conditions=ctk-source --input-type=module -e "const original = BigInt; globalThis.BigInt = new Proxy(original, {apply(){throw Error('eager BigInt')}}); await import('./apps/js/src/whole.ts'); console.log('whole import completed without BigInt calls')"`, threw `Error: eager BigInt` at `node_modules/@noble/hashes/_u64.js:1:43`. The unbundled Node dependency graph includes hashing code outside this compiler. Repeated on the actual bundle. `git diff --check` briefly reported `design-doc/01-whole-program-mid-without-node-lowering.md:131: new blank line at EOF` while the results section was pending. It passed once the section was complete.

### What I learned

The final source changed the selection hash but kept both the compiler selection count and the observable behavior. The reported measurements use the last run. Different Node builder peaks on these separate runs are not evidence of an optimization.

### What was tricky to build

For the startup probe I used `node --conditions=ctk-source --input-type=module - "$B/bundle.mjs"`, bundled `import {speculateWhole} from "./whole.ts"; console.log(typeof speculateWhole)` and used runInNewContext with a throwing BigInt function. This isolates the packaged dependency graph.

### What warrants a second pair of eyes

The selector is input-specific. An unobserved method can still be missing from the compiler on another workload. There is no host callback to fill such a gap.

### What should be done in the future

Study memory growth for large IRs and extend the native boundary into the backend in separate work. The design document lists the other exclusions.

### Code review instructions

Review the final design and sources/result.json, then inspect the ordinary factories in apps/js/src/decimal-tables.ts and their packaged form in scripts/01-train.mjs. The one-command reproduction is `batch bash "$S/05-bootstrap.sh"`.

### Technical details

Final SHA-256 bc67938ac046722c52d2607f478284d38bc2454460fc5220b8067976e70cbfbb. Builder peak 7,165,412 KiB. Native producer peak 1,060,480 KiB. This step is committed with the subject `CTK-JS-APPS-007: Preserve lazy decimal resources and document the verified bootstrap`.
