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
RelatedFiles:
    - Path: repo://apps/js/src/lower.ts
      Note: Integer TJS to Mid
    - Path: repo://apps/js/src/translate.ts
      Note: Ign register SSA and handler boundaries
    - Path: repo://apps/js/src/whole.ts
      Note: Whole-program typed operations and runtime image
    - Path: repo://packages/backend/src/x64/module.ts
      Note: Module descriptors and emission
    - Path: repo://ttmp/2026/12/13/CTK-JS-APPS-006--bootstrap-the-native-ctk-js-compiler-through-assembly/scripts/01-bootstrap.mjs
      Note: Native stage driver
ExternalSources: []
Summary: "Native Ign and whole-program TJS, integer Mid and x86-64 assembly, and the boundary at runtime image generation."
LastUpdated: 2026-12-13T00:28:40.778711915-05:00
WhatFor: ""
WhenToUse: ""
---

# Native compiler bootstrap

## Result

A native CTK compiler emitted working x86-64 assembly for the integer function `twice`. Calling the export with 21 returned 42. The full JavaScript program including `console.log` reached typed JavaScript IR in a native compiler. Its runtime image and the rest of that compilation still require Node. This is a closed-input bootstrap. The executable contains the source and the compiler functions observed during a training run.

| Native compiler output | Input coverage | Bodies compiled | Node builder peak RSS | Native compiler peak RSS | Evidence |
|---|---|---:|---:|---:|---|
| Ign | main and twice | 443 | 2,499,652 KiB | 10,496 KiB | `sources/ign.json` at `b06b2e8` |
| Whole-program TJS | main and twice | 651 | 4,817,464 KiB | 17,536 KiB | `sources/tjs.json` |
| Integer Mid | twice | 648 | 4,578,580 KiB | 13,952 KiB | `sources/mid.json` at `f1919e8` |
| x86-64 assembly | twice | 930 | 6,880,040 KiB | 22,784 KiB | `sources/asm.json` at `b749537` |

Each row is a separate executable built at a development checkpoint. These measurements include the process and runtime. They are neither incremental stage costs nor a comparison of the same workload under two engines. The Node process uses `process.resourceUsage().maxRSS` and measures bundling, training and compiling the compiler. The child uses `/usr/bin/time -f %M` around the WASI host running that compiler on a tiny source string. Linking and invoking the generated function occur afterwards. There is no measurement here of native CTK building TypeScript or compiling itself end to end.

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

This is a host control. In the initial run at `d6d5193`, Node ran the 2,260,522-byte compiler bundle, which produces x86-64 assembly. The usual `linkArgs` and WASI host run the linked output. It prints `42`, as does Node on the original source. The compiler bundle itself has 5,090 bytecode functions. The source frontend refuses one unused constructor, translation skips none, and three functions in the unfiltered set fail untyped lowering. See `sources/assembly.json` for that snapshot. The current command reports each phase separately in `sources/whole.json`.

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

## What happens between Ign and Mid

Ign represents JavaScript operations explicitly. In the test, `twice` contains an `add` whose two operands are the very same parameter. A general JavaScript addition can add numbers or concatenate strings. Choosing a CPU add immediately would be incorrect. The compiler needs an account of the possible operand values and what to do if its assumptions fail.

Typed JavaScript IR (TJS) makes that choice visible. It records how each value is stored, the operations that consume it, and any needed conversions or checks. Two existing policies reach different answers here.

- `speculateWhole` in `apps/js/src/whole.ts:136` analyzes the whole script. `batch bash "$S/00-run.sh" 01-bootstrap.mjs tjs` ran this path natively. The call has a known target and the argument 21 is a signed 32-bit integer. In `twice`, `int32_to_float64` and `float64_add` permit a sum outside that range. Back in main, `call_direct` returns a double, `float64_to_tagged` produces a JavaScript value and `call_js` passes it to the console method. The collected operation records in `sources/tjs.json` match Node's. The comparison covers operations, attributes and value references. It does not execute the TJS.
- `lowerIntegers` in `apps/js/src/lower.ts:132` uses a narrower contract. Its integer result must fit, and an overflow goes to a trap. This policy supports compiling and calling twice separately. Applying this contract to arbitrary JS functions would lose observable behavior.

Mid is the shared lower-level representation. It contains operations on explicitly sized integers, floating-point values, memory and control flow. The integer policy can produce a small module with one export. The whole-program policy must additionally implement objects, calls, exceptions, global lookup and collection. It generates a runtime image and code for the runtime itself, even for this small example. A tagged value can hold an immediate or identify an object in that image. The collector must know which live values can contain references whenever allocation can move the objects.

## The remaining whole-program work

`batch bash "$S/00-run.sh" 02-assembly.mjs` measures the current compiler under Node, emits assembly for the full script, links it and checks stdout against Node. The result was `42` followed by a newline. The first explicit BigInt call occurs in the rtq checker during `compileWhole`. The recorded stack is in `sources/whole.json`. The program and its 34 embedded runtime files produced a 2,190,888-byte bundle with 4,870 generated functions. The static scan still finds one refused constructor and one resumable evaluator. Neither count is an executed rejection.

```text
compileWhole                         apps/js/src/whole.ts
  new Image                          apps/js/src/image.ts:112
    fixedObjects                     apps/js/src/rtq/heap.ts:200
      classLayout / runtimeClass     apps/js/src/rtq/classes.ts
        checkedRuntime -> check
          new Checker                apps/js/src/rtq/check.ts:155–164
            integer ranges           first BigInt conversion
```

The marker boundaries in the script separate frontend and translation, whole-program compilation, and code generation. Only calls to the watched constructors, explicit conversions and DataView methods are counted. Operators, static methods and the cost of each operation are outside the census.

| Operation | Startup and frontend | Whole-program compile | Backend |
|---|---:|---:|---:|
| BigInt | 0 | 46,534 | 26,696 |
| Int32Array | 0 | 8 | 7,772 |
| DataView.setBigInt64 | 0 | 16,571 | 0 |
| DataView.setBigUint64 | 0 | 2,736 | 0 |
| DataView.setFloat64 | 0 | 1,030 | 52 |
| DataView.getBigUint64 | 0 | 1,008 | 52 |

Moving initializers into their actual users let both functions reach TJS. It cannot eliminate the need for exact integers once those users execute. The simplest next step is to address actual wide values at this boundary.

1. Implement exact BigInt conversions and the operations used in the checker and runtime lowering, including signed and unsigned narrowing. The packaged ES2019 source expresses literals through `BigInt(...)`. `apps/js/src/rtq/check.ts:660–673` checks literal ranges before narrowing. Replacing these values with doubles would round large integers. The public source frontend still refuses raw BigInt literals. That separate grammar case is unnecessary for this packaged input.
2. Extend `apps/js/runtime/buffers.rtq` at the current bounds checks. The image requires 8- and 16-bit stores, signed and unsigned 64-bit storage and double/bit conversion. Exercise negative values, exact high bits, endianness, bounds and collection on aliased views. Use the complete set of calls in `sources/whole.json`.
3. Decide whether to include precomputed invariant numeric tables at packaging time. The existing `numtables.ts` computes powers wider than 64 bits. Generating those exact bytes once on the host would keep the native compiler focused on program-specific work. Running the existing generator inside the executable requires arbitrary precision. Either choice still needs exact 64-bit constants and an explicit account of what the host supplies.
4. Run the complete program through native `compileWhole` and serialize its result with `writeMid`. Execute it via the same backend and WASI host before extending native assembly to that policy. Revisit body selection, memory and any further missing operations with that run. The census proves requirements, not sufficiency.

## Later

- Measure a native compiler building itself after the whole-program path can generate its own image.
- Compile the TypeScript workload and compare peak RSS only when the native and Node builders perform the same job.
- Expand the fixed-input driver into a general compiler only with a policy for bodies outside training.
