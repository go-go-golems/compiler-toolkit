---
Title: Diary
Ticket: CTK-JS-APPS-006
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
LastUpdated: 2026-12-13T00:28:39.91049788-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1 — Reproduce the boundary after bytecode

I started at 5a4f951 on the package-probes branch. The previous native executable contained only the JavaScript frontend. The memory cost of native lowering inside a native compiler was still unknown.

### Prompt Context

> Ok, create a new ticket, and keep a detailed diary as you work. commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)

> what does bootstrap through ... mean, btw

> so what happens in between bootstrap through ign ir and bootstrap through mid? what code needs to be written?

### What I did

Opened CTK-JS-APPS-006 with docmgr, added the design, tasks and this log, and built a fixed-input probe. The Node reference records function names, block counts, operations, operands and attributes. The CTK host evaluator runs the same bundle and records entered functions.

### Why

The goal is to move the computation into the executable one stage at a time. Reusing the existing compiler avoids introducing a second lowering.

### What worked

The Node Function probe returned `1 2` for a Proxy and Reflect property access. `batch bash "$S/00-run.sh" 01-bootstrap.mjs probe` then produced matching Ign projections for main and twice on Node and the CTK host. 511 of 2,526 functions ran. No translated function was skipped.

### What didn't work

The same command reported `ctor` with `new.target (at 706475)` in an unused class evaluator and warned `Big integer literals are not available in the configured target environment ("es2019") and may crash at run-time [bigint]`. I silenced that repeated esbuild warning for subsequent runs. The probe still records calls to BigInt.

### What I learned

The host read Float32Array, Float64Array, BigUint64Array, BigInt, Proxy and Reflect outside the native image. `translateFunction` always uses a proxy to split throwing instructions. The SSA builder pulls in Mid numeric evaluation even when the translator supplies its own variable operations.

### What was tricky to build

The output needs to detect a wrong operand even when both functions exist. The add in twice has two references to the same parameter.

### What warrants a second pair of eyes

The entered body set is specific to this input. Executing an omitted body would invalidate this experiment.

### What should be done in the future

Separate the shared SSA operations and select the plain builder for functions without handlers, then build the native executable.

### Code review instructions

Read `scripts/01-bootstrap.mjs` with APPS-004 `scripts/03-boundary.mjs` and inspect `scripts/work/expected` after the probe.

### Technical details

Here and below `$S` denotes the scripts directory of this ticket. Generated compiler bundles and binaries stay in its ignored work directory.

## Step 2 — Run the frontend and translator in the same native program

The boundary probe landed in de8f0f5. I removed the two sources of startup dependencies it identified and verified the native output.

### Prompt Context

See Step 1.

### What I did

Extracted variable SSA from the typed Mid builder. Both typed locals and untyped Ign registers inject their initial value and parameter policy. Kept the plain toolkit builder for functions without handlers. Added a register join with a catching caller in front.test.ts.

### Why

The translator has no need for the typed constant evaluator. A direct import of the old SSA file would still load Mid through typedParams.

### What worked

`batch bash "$S/00-run.sh" 01-bootstrap.mjs` matched the 386-byte Node projection on the second build. Peak RSS was 2,499,652 KiB for the Node process and 10,496 KiB for the native compiler. `batch node --conditions=ctk-source --test packages/mid/test/ssa.test.ts apps/js/test/front.test.ts` passed all 11 tests.

### What didn't work

The first `batch bash "$S/00-run.sh" 01-bootstrap.mjs` exited the native child successfully but failed `AssertionError [ERR_ASSERTION]: Expected values to be strictly equal` with `null jump  {}` versus ` jump  {}`. My mock console used Array.join, which erases null. A Node util.format probe printed `null jump  {}`. I used format for both host runs and reran with peak memory accounting. A preview `sed -n '1,70p' tools/gate/docs/playbook-feature-tests.md | head -22` reported `sed: couldn't flush stdout: Broken pipe` when head closed the pipe. An initial diary edit had a quoting error `SyntaxError: Unexpected number` before execution.

### What I learned

The 443 selected bodies use none of the six previously missing globals. The generated JS is 526,542 bytes.

### What was tricky to build

The builder must restore the current block after inserting an initial value before an existing terminator. That logic now lives once in VariableSsa.

### What warrants a second pair of eyes

Check the plain builder path in translateFunction against the throwing path. The latter still needs a Proxy if the native translator sees a try range.

### What should be done in the future

Identify what the actual whole-program pass imports and uses on this input.

### Code review instructions

Compare the two subclasses with the base and inspect the add and call operands in scripts/work/actual.

### Technical details

`/usr/bin/time -f %M true` produced a KiB count. The experiment measures the child separately with that tool. No wall-clock benchmark was requested.

## Step 3 — Package whole-program lowering and the backend

Native Ign landed in b06b2e8. I examined whether the next boundary was only a matter of packaging.

### Prompt Context

See Step 1.

### What I did

Moved slot lookup and profile matching to feedback.ts, retaining the public exports and a single slot-kind table. Added a bundle experiment with the real ordered runtime texts and x86-64 backend.

### Why

The standalone module should have no dependency on reading files or detecting proxies while compiling.

### What worked

A minimal esbuild plugin returned `3`. `batch bash "$S/00-run.sh" 02-assembly.mjs` produced a standalone bundle on Node and a linked child that printed `42`. `batch npm run check -w apps/js` passed. `batch node --conditions=ctk-source --test --test-name-pattern 'profiles.js: (recording|arithmetic)' apps/js/test/profile.test.ts` passed both checks.

### What didn't work

The same bundle probe still reports `new.target (at 474733)`, two `a resumable function` rejections and `f1825@2 LdaConstant [0]: class_builder is not compiled yet`. These are static observations before body selection. A diary append had an invalid quote (`SyntaxError: Unexpected identifier 'profiles'`) and I reissued the edit.

### What I learned

The host control exercised wide integers, explicit views and a text encoder even with optimizations disabled. The generated assembly is valid under the normal linker.

### What was tricky to build

The normal CLI gets a stable runtime order from the file reader. Packaging its result preserves this order without adding another directory walk.

### What warrants a second pair of eyes

The call census does not prove that all of these operations occur in Mid lowering itself. The measurement covers startup, lowering and assembly.

### What should be done in the future

Run a narrower compiler through the existing integer function path and isolate its requirements.

### Code review instructions

Check the feedback imports and that 02-assembly.mjs includes the compiler and runtime source texts, never a precomputed image.

### Technical details

The executable that printed 42 at this step was generated by a compiler running on Node. The host compiler output is the control for subsequent native work.

## Step 4 — Support signed storage for compiler algorithms

The full bundle control landed in d6d5193. I instrumented a copy in scripts/work for the integer-function path and implemented the signed storage it used.

### Prompt Context

See Step 1.

### What I did

Ran lowerIntegers on the original input and invoked the exported twice function with the existing native test host. Added signed word reads and writes to the existing DataView methods, and Int32Array to the typed view constructors. Kept width, offsets, range checks and overlap handling shared.

### Why

The dominator calculation and register allocator allocate signed arrays. In particular the allocator uses fill(-1). An unsigned element read would be 4294967295.

### What worked

`batch bash "$S/00-run.sh" work/probe.mjs` produced `ok` and `ok 2a` with the compiler hosted by Node. `node --conditions=ctk-source apps/js/src/cli.ts rtq check` passed after the correction. `batch bash "$A/07-test.sh" --test-name-pattern 'typed storage'` matched Node with collection and verification forced at every allocation.

### What didn't work

The initial integer probe selected only twice and reported `Error: The body selection must include main`. I translated the full input and checked the exported integer function. The initial rtq check reported `buffers.rtq:213:10: NewTyped(ToIntegerClamped(source), w): NewTyped takes 3 arguments (int32, int32, Map), not 2`. I passed the selected map for length constructors too.

### What I learned

The integer path still enters BigInt during numeric module initialization and module finalization. It invokes Int32Array 28 times through assembly in the host control.

### What was tricky to build

Checking the exact initial map would fail after adding a named property. JSInt32Array has its own instance type and inherits JSTypedArray storage, so signedness survives map transitions.

### What warrants a second pair of eyes

The signed element remains signed on subarray, slice, aliased set and after a named property is added. The test includes these cases and both DataView byte orders.

### What should be done in the future

Separate initialization work from what constructing Mid actually requires.

### Code review instructions

Review TypedMap, TypedElement and NewView together. The supplier explicitly chooses the map when the width alone is ambiguous.

### Technical details

`$A` is the APPS-002 scripts directory. The native test host encodes the argument 21 as 15 in hexadecimal and returns 2a for 42.

## Step 5 — Split protected ranges before lowering exception edges

Signed storage landed in 67b32dd. The integer bootstrap then exposed a wrong exceptional edge in the outer compiler. I isolated it from the changes to numeric initialization.

### Prompt Context

See Step 1.

### What I did

Used the existing integer lowering and writeMid in the bootstrap entry. The host probe showed 648 entered functions and no missing globals. Reduced the failing step function to a call before try, a Boolean local and two protected calls. Added both range endpoints to the Ign block leaders.

### Why

lowerWholeBody sets a single handler from the current block terminator. A preceding unprotected call in that block can incorrectly jump to this handler, passing a local that has no definition yet.

### What worked

The minimal esbuild side effects probe printed `7` without running the unused module. A small source-to-TJS probe confirmed both calls shared a block. `batch bash "$A/07-test.sh" --test-name-pattern 'a call before try'` passed after splitting the blocks. The native result matches Node even when a collection runs at every allocation.

### What didn't work

`batch bash "$S/00-run.sh" 01-bootstrap.mjs mid` failed in `whole.ts:1668` with `Error: step: bit_constant has no mid value`. The automatic approval review timed out on `batch bash "$S/00-run.sh" work/step.mjs` with `The automatic permission approval review did not finish before its deadline.` I used the smaller source-to-TJS probe instead. Before the fix the targeted native command above failed with `Error: read: bit_constant has no mid value`.

### What I learned

The first call in the reduced TJS precedes the definition of the Boolean. A handler on that call would be wrong even if the local were available.

### What was tricky to build

The existing rule that emits handler arguments before a protected operation handles only that operation. The problem was the earlier call in the same block.

### What warrants a second pair of eyes

Check nested ranges and the half-open handler interval against the leader set. A range ending at the end of bytecode does not introduce an extra executable instruction.

### What should be done in the future

Retry the bootstrap with the corrected control flow.

### Code review instructions

Start with the test at the end of package-native.test.ts. Follow translateFunction through blockExits and lowerWholeBody through guard.

### Technical details

The outer compiler builds the compiler executable. The encountered failure occurred before that executable could be run.

## Step 6 — Execute a function from native-produced Mid

The range split landed in 9ab3c01. The same compiler now runs to completion and writes the standard Mid interchange format.

### Prompt Context

See Step 1.

### What I did

Shared packaging between the two scripts. Reused lowerIntegers and writeMid in the native bundle, then readMid, compileToSo and ctkw-host in the driver. Made Mid numeric initialization independent of eager 64-bit operations. Kept rtq literal ranges with the checker, allowed tree shaking of Mid modules and used i32 tagging in the integer-only module.

### Why

The control showed no 64-bit arithmetic was needed to compile the function itself. The one remaining BigInt call in moduleGlobals initialized an unused exception slot. The integer-only module already has a suitable tagging policy.

### What worked

`batch bash "$S/00-run.sh" 01-bootstrap.mjs mid` passed. `cmp "$W/expected" "$W/actual"` found no difference. `batch node --conditions=ctk-source --test --test-name-pattern 'NaN|signed zeros|i64|traps|mid lowered' packages/mid/test/numeric.test.ts apps/js/test/tjs.test.ts` passed all seven checks.

### What didn't work

The first attempt was blocked by the error recorded in Step 5. The full assembly probe still exercises SIMD and AArch64 initialization, a TextEncoder and descriptor word conversions.

### What I learned

The integer path emits i32.add with an overflow check and trap. The native compiler peaked at 13,952 KiB. The Node builder peaked at 4,578,580 KiB.

### What was tricky to build

A shared DataView must read and write with the same byte order. The existing NaN, rounding and negative-zero tests cover these paths.

### What warrants a second pair of eyes

The package sideEffects declaration covers all Mid exports. Keep registration side effects out of this library. The i32 selection applies only to lowerTjs, which lowers integer functions.

### What should be done in the future

Move x86-64 selection, allocation and emission into the executable for this same export.

### Code review instructions

Inspect sources/mid.json and compare the inputs to writeMid and readMid in 01-bootstrap.mjs. The actual acceptance check is the returned integer.

### Technical details

Host invocation uses the existing instantiate and invoke protocol. The wrapper still supplies the argument to the export. The whole program including console.log remains a separate case.

## Step 7 — Reuse the runtime UTF-8 encoder for module descriptors

The native Mid result landed in f1919e8. The next stage needs to encode the names of exports in the module descriptor.

### Prompt Context

See Step 1.

### What I did

Added TextEncoder construction, its encoding getter and encode method. Reused Utf8Encode and the typed-array storage path. Factored BufferFromBytes out of NewBuffer so the fresh bytes can be returned directly.

### Why

The descriptor already uses the standard TextEncoder API. A separate UTF-8 implementation in the backend would duplicate the runtime, including the handling of unpaired surrogates.

### What worked

`node --conditions=ctk-source apps/js/src/cli.ts rtq check` passed. `batch bash "$A/07-test.sh" --test-name-pattern 'typed storage'` passed with the new non-ASCII, surrogate and empty input cases.

### What didn't work

The initial `batch bash "$S/00-run.sh" 01-bootstrap.mjs asm` reached 930 functions but reported `f1255@2 LdaConstant [0]: class_builder is not compiled yet`. The failed source lookup `rg -n 'test\\(' packages/mid/test/vectorize.test.ts` reported `No such file or directory (os error 2)`. A subsequent search found no direct vectorizeLoops test in that file.

### What I learned

The remaining class contains a computed generator method in Fifo. All of the register allocator worklists use first, has, add, delete and stamps directly.

### What was tricky to build

The buffer must keep the allocated bytes live across construction of its view. The stress test forces a collection in that sequence.

### What warrants a second pair of eyes

Check the getter and method receiver checks and the length bound before creating the view.

### What should be done in the future

Remove the unused generator and verify that the standalone native assembly compiles.

### Code review instructions

Inspect buffers.rtq and its image registration, then the typed storage case in package-native.test.ts.

### Technical details

This is the encode surface required by descriptor. No encodeInto method was needed.

## Step 8 — Run instruction selection, register allocation and emission natively

TextEncoder landed in 4b63c13. With the unused allocator iterator removed, the same closed example now produces its own assembly.

### Prompt Context

See Step 1.

### What I did

Deferred target-specific lookup tables and kept 32-bit descriptor fields as numbers until printed. Used numeric reduction identities and widened only for i64. Removed the private Fifo generator after reading every worklist access. Passed the resulting assembly directly to cc.

### Why

Only the assembler, linker and invocation host should run after the native compiler. Reusing the existing ABI and the standard backend provides an execution check.

### What worked

`batch bash "$S/00-run.sh" 01-bootstrap.mjs asm` produced 2,859 bytes and returned 42. `batch npm run check -w packages/backend -w apps/js` succeeded. `batch node --conditions=ctk-source --test packages/backend/test/a64-imm.test.ts packages/backend/test/local-mid.test.ts` passed five checks.

### What didn't work

The previous attempt failed on f1255. The generator was unused but the containing class definition still required computed methods at initialization. No direct vectorizeLoops test was found in opt.test.ts.

### What I learned

The builder reached 6,880,040 KiB RSS. Executing the native compiler reached 22,784 KiB. These are different processes running different jobs.

### What was tricky to build

The allocator depends on stamp and first, including its treatment of reinsertions. Removing iteration preserved that behavior. The all-ones sentinel must occupy 64 bits even when spelled -1.

### What warrants a second pair of eyes

Review the descriptor with real i64 values as well as 32-bit inputs. Only the two focused backend files ran. No broad gates or timing jobs were submitted.

### What should be done in the future

Locate the whole-program boundary after integer lowering succeeds.

### Code review instructions

Follow actual in 01-bootstrap.mjs to integer.s, linkArgs and the hex invoke protocol. No backend function is invoked on the child result in asm mode.

### Technical details

The host trainer uses the same performance availability as the native image. The closed selection is 930 of 3,985 generated functions.

## Step 9 — Locate the whole-program boundary after TJS

Native x86-64 emission for the integer export landed in b749537. I returned to the complete script to determine how much of the general compiler runs natively and where it first needs wide integers.

### Prompt Context

See Step 1.

### What I did

Added a whole-program TJS entry to the driver. Kept math and numeric table constants and hole-NaN conversion at their actual uses. Matched the availability of the optional host process object during training. Added stage markers and a stack capture on the first BigInt call in 02-assembly.mjs.

### Why

The integer export cannot demonstrate allocation, global lookup or the call to console.log. The full script exercises them, and distinguishes integer specialization from a general JS program.

### What worked

`batch bash "$S/00-run.sh" 01-bootstrap.mjs tjs` matched both functions against Node. `batch bash "$S/00-run.sh" 02-assembly.mjs` linked and ran the full Node-generated program and returned 42. `docmgr doctor --ticket CTK-JS-APPS-006 --stale-after 30` reported `All checks passed`. I checked the final driver syntax with `node --check` and the patch with `git diff --check`.

### What didn't work

The first `batch bash "$S/00-run.sh" 01-bootstrap.mjs tjs` failed `AssertionError [ERR_ASSERTION]: Expected values to be strictly deep-equal` because the probe observed `['BigInt', 'process']` instead of `[]`. The math table eagerly evaluated eight chunks of pi over two. The optional maps debugging path detects process on Node. I deferred the table and gave the trainer the native global availability.

### What I learned

Whole-program TJS uses a direct call to twice and a double addition. It reached 17,536 KiB RSS. In the host control the first explicit BigInt call came from Checker during whole-program image construction. There were 46,534 calls in compileWhole and 26,696 in compileMid.

### What was tricky to build

The numeric requirements belong to the compiler even when the program itself contains only 21 and a single addition. The operation counts do not indicate where time is spent.

### What warrants a second pair of eyes

The native executables include only entered compiler bodies. The whole-program host control still has a constructor refusal and a resumable evaluator rejection in the static scan. Wider numeric support alone cannot yet be asserted sufficient.

### What should be done in the future

Keep the ticket active for exact integer operations, DataView coverage and executing the full top-level script through native Mid and assembly. Only then measure larger self-hosting workloads.

### Code review instructions

Read the summary table and the two policies in design-doc/01. Inspect sources/tjs.json for the operations, sources/asm.json for the export and sources/whole.json for the remaining requirements.

### Technical details

The final driver checks the intermediate projection for Ign and TJS. For Mid and assembly the executed answer is decisive. After the runs I removed an unnecessary equality check on the two host renderings of generated code. No code generation changed in that cleanup.
