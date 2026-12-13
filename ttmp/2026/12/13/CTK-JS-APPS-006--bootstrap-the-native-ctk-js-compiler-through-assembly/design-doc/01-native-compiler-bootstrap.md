---
Title: Native compiler bootstrap
Ticket: CTK-JS-APPS-006
Status: active
Topics:
    - testing
    - tooling
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T00:28:40.778711915-05:00
WhatFor: ""
WhenToUse: ""
---

# Native compiler bootstrap

## Input and question

Can a CTK-built native program run CTK's own lowering and generate code for another program? Start with the closed, synchronous input `function twice(x) { return x+x; } console.log(twice(21))`. The observable result is `42` followed by a newline. The host can package a fixed input and the ordered runtime sources, supply WASI, assemble and link. All compiler stages claimed for the native program must execute there.

## Plan and evidence

1. Use the Node-hosted compiler to build a native program containing the frontend and `translate`. The frontend emits bytecode. Translation splits control flow into blocks and gives each register definition its own value in Ign. Compare the native result with Node. Counting functions alone would miss incorrect operations.
2. Include `compileWhole` from `apps/js/src/whole.ts`. It lowers Ign through typed JavaScript operations into Mid, constructs the runtime image and identifies live references for collection. Keep the existing passes. Supply runtime texts when packaging the compiler and separate host-only services where needed. Running this piece on Node would tell us nothing about memory in the native compiler.
3. Exercise the existing backend on that Mid and pass generated assembly to the normal external tools. The acceptance check is executing the result and comparing stdout. Different valid code generation is acceptable.
4. Separate the peak RSS of the Node builder, the native compiler and the compiled application. Assess larger inputs only after the small case works. The previous APPS-005 10.11 GiB was the first quantity for the TypeScript workload.

APPS-004 `scripts/03-boundary.mjs` identified missing globals, two interpreter-only bodies, and three host imports. Establish the actual use of each before adding runtime features. Reuse the entered-function selection from APPS-005 when limiting an experiment to one fixed input. Every omitted body must be accounted for.

## Native Ign

From the repository root let `S` be this ticket's scripts directory. Run `batch bash "$S/00-run.sh" 01-bootstrap.mjs`. The Node bundle provides the expected output and a CTK host run identifies the bodies to compile. The new executable runs Acorn, CTK bytecode generation and Ign construction on the embedded program. It prints 386 bytes including function names, block counts, op names, operand IDs and attributes. All match the reference. In particular `twice` uses a single parameter twice as inputs to `add`. This check does not compare the entire control-flow graph or run the result yet.

The original bundle generated 2,526 functions and entered 511. Ign's register SSA inherited from Mid's typed builder and supplied artificial i32 types it never used. Moving common variable definitions, predecessor tracking and sealing to `packages/mid/src/variable-ssa.ts` lets both clients share the same algorithm. The typed builder still creates constants and typed parameters. Ign creates undefined and plain parameters. Keeping the old inheritance and lazily initializing float views would have retained the other eager Mid imports. The translator also skips its exception-interception proxy for functions with an empty handler table. Functions with handlers retain the existing implementation.

After these changes the bundle generates 1,505 functions and enters 443. The existing body selector compiles those 443 without rejection. One unused evaluator constructor still contains unsupported `new.target`. The compiler is specific to this input. See `sources/ign.json` for the hash and counts. The builder process including the host evaluation peaked at 2,499,652 KiB. The separate native process including the WASI host peaked at 10,496 KiB. Neither measurement estimates the cost of compiling TypeScript.

## Packaging the whole compiler

Run `batch bash "$S/00-run.sh" 02-assembly.mjs`. Node reads the real 34 runtime source files in the order defined by `apps/js/src/rtq/sources.ts`. An esbuild loader packages their text as a module. This keeps filesystem access outside the compiler. The runtime parser, checker and lowering still run inside the bundle. `apps/js/src/feedback.ts` shares slot definitions with the recorder and provides profile lookup without importing Node proxy detection. Making Node imports external would still require a module loader at runtime.

This is a host control. Node runs the 2,260,522-byte compiler bundle, which produces x86-64 assembly. The usual `linkArgs` and WASI host run the linked output. It prints `42`, as does Node on the original source. The compiler bundle itself has 5,090 bytecode functions. The source frontend refuses one unused constructor, translation skips none, and three functions in the unfiltered set fail untyped lowering. See `sources/assembly.json`.

The constructor and DataView counts in that file come from instrumenting the bundled JavaScript on Node. They cover the whole run, including backend work. They count explicit calls, excluding operators on BigInts. In particular there are 73,175 BigInt calls, 15,878 signed 64-bit writes and 7,708 Int32Array constructions. A plain Number substitution would silently corrupt values. `apps/js/src/numtables.ts` computes powers and reciprocals wider than 64 bits, `image.ts` stores tagged words, and `packages/mid/src/numeric.ts` preserves double bit patterns. These are separate uses. The next experiment will distinguish importing a module from executing its numeric operations by exercising the existing integer function compiler.

## Native Mid for an integer function

Run `batch bash "$S/00-run.sh" 01-bootstrap.mjs mid`. Both functions still pass through Ign. `lowerIntegers` in `apps/js/src/lower.ts` applies integer speculation and check elimination, then lowers the supported functions. Here the export is `twice`. Its input and result must fit a signed 32-bit integer. The top-level script calls `console.log` and falls outside this policy. The experiment invokes the export with 21 through `ctkw-host`.

```text
Node builds compiler.so from the selected compiler functions
    compiler.so runs natively
        JS source -> bytecode -> Ign -> integer TJS -> Mid -> writeMid
    Node reads the resulting ctk-mid/1 module with readMid
        compileToSo -> cc -> integer.so
    ctkw-host invokes twice(21) -> 42
```

The emitted operations are `jump, i32.add, i32.add_overflow, br, unreachable, ret`. The overflow predicate selects the trap for a result outside the supported representation. The host can read the module without rebuilding the input. The native program and the Node control emitted the same module in this run. The acceptance test executes the result.

The compiler registered 2,733 functions and entered 648. No selected function was rejected. Peak RSS was 4,578,580 KiB for Node building the compiler and 13,952 KiB for the executing compiler. See `sources/mid.json`. The native compiler did not execute the backend at this step.

- The Mid package exports pure modules, so declaring this to the bundler lets it drop unrelated passes. A separate hand-maintained list of Mid exports would duplicate that dependency graph.
- The numeric evaluator now uses one DataView. A conversion uses matching byte orders and retains NaN handling. Constant expressions needed only by 64-bit operations stay inside their uses. The rtq literal ranges belong to the checker instance, which the integer compiler never constructs.
- Integer-only lowering uses the existing i32 tagging for its unused exception global. The whole-program runtime still uses i64. This avoids converting even the placeholder to BigInt.
- The outer compiler failed in `step` because an unprotected call shared a block with the first protected operation. `lowerWholeBody` uses one handler per block. The first call incorrectly required a Boolean defined later. Splitting at handler range endpoints keeps protection uniform. See the reduced regression in `apps/js/test/package-native.test.ts`.

## Native assembly for twice

Run `batch bash "$S/00-run.sh" 01-bootstrap.mjs asm`. This moves the call to `compileMid` into the native compiler. Its 2,859 bytes of assembly are written to `scripts/work/integer.s`, passed to `cc` with the normal `linkArgs` and loaded by `ctkw-host`. The host invokes the exported function with 21 and returns `ok 2a`. The driver compares the integer with Node's answer for the original program. The values in `sources/asm.json` include both the input bundle digest and the body counts. The native execution has no callback to the Node compiler.

The instruction sequence in this run begins with `lea eax, [rdi + rdi]`, which computes the result in the return register. A separate `add r11d, edi` after copying the input sets the overflow flag. `jo` selects the trap. The backend still emits a redundant addition with optimization disabled. The experiment checks the returned value.

The backend changes are small but affect shared code.

- Deferring the x86 SIMD constant pool and the AArch64 float-immediate lookup avoids initializing unrelated target data. The alternative of copying an integer-only selector would fork the real backend.
- Reduction identities are 0, 1 and −1. Store them as numbers and construct a BigInt only for the i64 reduction.
- The descriptor already writes numbers and BigInts to assembler words. Keep numeric limits and indices in their original representation and emit the all-ones sentinel as −1. Actual 64-bit values still use the BigInt path.
- The allocator's Fifo is private. Every consumer asks for the first live item or looks up an insertion stamp. Removing its unused generator avoids a computed class member without adding generator execution to the runtime.
- The module descriptor uses TextEncoder for names. The JS implementation wraps the existing Utf8Encode result in an unsigned byte view. No separate Unicode encoder is needed.
