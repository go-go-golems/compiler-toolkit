---
Title: Whole-program Mid without Node lowering
Ticket: CTK-JS-APPS-007
Status: active
Topics:
    - testing
    - tooling
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/runtime/buffers.rtq
      Note: View operations
    - Path: repo://apps/js/src/numtables.ts
      Note: Invariant tables
    - Path: repo://apps/js/src/whole.ts
      Note: Whole-program compiler
    - Path: repo://packages/mid/src/serial.ts
      Note: Mid interchange
ExternalSources: []
Summary: "A native CTK JS compiler emits standard Mid for the complete twice script and its runtime. The host backend links the result and checks stdout against Node."
LastUpdated: 2026-12-13T06:41:57.392411926-05:00
WhatFor: ""
WhenToUse: ""
---

# Whole-program Mid without Node lowering

## Scope and acceptance

The input is the closed, synchronous APPS-006 program `function twice(x) { return x+x; } console.log(twice(21))`. The compiler itself is a fixed ES2019 bundle, trained on this input. The goal is to emit a complete standard Mid module from a native process. The host may package sources and constant resources, select compiler bodies, build that executable and run the backend on its output. No host call can generate the program's Mid functions, image, frame metadata or GC roots on behalf of the executable.

```text
Node builds the compiler from current sources
    |
    v
native compiler
    compileSource -> translate -> compileWhole -> writeMid
                                    |                |
                      runtime parser + checker       |
                      image + JS + runtime code      |
                      GC root placement              v
                                                ctk-mid/1
                                                     |
host readMid -> compileToSo -> WASI host -> stdout compared to Node
```

Check both the entry script and twice for successful compilation. Use the existing readMid and backend to test the emitted module by execution. The smaller integer-only path from APPS-006 loses the top-level caller and its dynamic console lookup. A host-built runtime module would omit a central part of the work.

## Decisions

1. **Use exact integers for compiler words.** The first missing operation in APPS-006 is constructing the literal ranges in `apps/js/src/rtq/check.ts`. The image stores tagged words and IEEE-754 bits. A double cannot represent every 64-bit pattern, including the hole NaN. Support BigInt construction for the compiler's integral numbers and decimal and hexadecimal strings, signed and unsigned narrowing, negation, comparison, conversion to Number and decimal serialization. A sign with an unsigned 64-bit magnitude covers the signed and unsigned words used here. Test the limits and keep the arithmetic surface to what the compiler actually exercises.
2. **Package input-independent data.** Ryu and Eisel-Lemire powers required by `numtables.ts` use calculations wider than a word. Run the same generators when packaging and embed their output bytes. This avoids a general multiword arithmetic implementation. The native program must still place these bytes in its own image and resolve every reference. Scratch buffers remain fresh. Keep the ordered rtq texts from APPS-006.
3. **Extend the existing buffer operations.** Reuse the checks, byte storage and conversion macros in `runtime/buffers.rtq`. Add the observed byte, halfword, double and BigInt accesses. Use unaligned, endian-aware transfers. Independent temporary buffers would break aliasing. Test through the existing Node comparison harness under GC stress.
4. **Train the fixed bundle.** Reuse the body selector from `translate`. Probe the Inspector coverage API already used by `apps/js/src/driver.cjs` to avoid interpreting a full compile just to collect function IDs. A minimal experiment found V8 offsets point to a method name while CTK uses its parameter list. Match source ranges and include synthetic class bodies. Record what was omitted. Reject any selected lowering refusal. A call to an omitted body cannot fall back to Node.
5. **Measure the right process.** Separate builder peak RSS from native generation. Capture the compiler's stdout to a file in the ticket workspace, check exit status, load the module and compare its execution with the same program on Node. Keep only small receipts in Git. Stop at the verified whole-program boundary.

## How the implementation works

### What is whole about this module

The source frontend parses JavaScript and generates bytecode functions. `translate` constructs Ign, an intermediate representation whose operations still describe JavaScript behavior. An intermediate representation is a form of the program used by a compiler between parsing and code generation. `speculateWhole` produces typed JavaScript IR (TJS), choosing representations and lowering operations such as addition to either a primitive numeric operation or a generic JavaScript call.

Consider the two expressions in this program.

```js
function twice(x) { return x + x; }
console.log(twice(21))
```

An integer-only compiler can implement the first line as an exported function of one integer. Calling that export from the host supplies the value of `x` and observes its return. The second line adds a global lookup, a method lookup, argument evaluation, a call with a receiver and an observable write. A correct execution has to start in the script and let the program produce that write.

`apps/js/src/whole.ts:1361–1484` implements this additional work. The native compiler runs the same function that the normal CTK command uses.

- `compileWhole` creates a runtime module and constructs an image. The image is initialized memory containing maps, strings, builtin objects, functions and other data that exist at startup.
- The image needs the layout of each heap class. `apps/js/src/rtq/classes.ts` parses and checks the bundled rtq files, the source of the JavaScript runtime. The checker assigns field offsets and validates literals before runtime functions can be lowered to Mid.
- Each compiled function has a JavaScript calling convention. A function eligible for a direct call also has a typed entry. The script entry point `_start` enters the top-level function.
- `m.finish()` builds a module description and Mid functions. Mid represents explicit blocks, typed values, memory operations and calls. The module description supplies memory, data segments, tables, imports and exports.
- `pruneBuiltins` and `removeDeadFunctions` remove unreachable work. `keepRoots` arranges for live tagged values to be visible to the moving garbage collector during allocating calls. Generated code must be able to read the updated references after collection.
- `packages/mid/src/serial.ts:94` checks for standard Mid, numbers definitions and emits the module and its functions together. The reader at line 134 restores non-JSON values, including exact integers, byte arrays and maps.

The native entry in `scripts/01-train.mjs` checks both function names and the three sources of incomplete compilation, namely frontend refusals, translation skips and whole-program rejections. The output is the ordinary serialized module. The backend uses the normal `readMid` and `compileToSo` entry points.

### Keeping constants exact

The original checker calculated its uint64 bound as `2n ** 64n - 1n`. The intermediate power exceeds a word even though the final value fits. `apps/js/src/rtq/check.ts:158–165` now declares exact hexadecimal limits. The literal checker at line 660 constructs a magnitude once and applies unary minus for a negative literal. The ES2019 packager spells BigInt literals as constructor calls.

`apps/js/runtime/base.rtq` declares two untagged fields for a BigInt, a uint64 magnitude and a sign. Its heap map is in `apps/js/src/rtq/heap.ts`. The top unsigned value is 18,446,744,073,709,551,615. Converting that decimal string through a JavaScript Number first would round it to 2^64. `ParseBigInt` checks each digit before multiplication. `NarrowBigInt` applies the requested width in two's complement.

```text
parse a digit d at radix r
    require current <= (UINT64_MAX - d) / r
    current = current * r + d

narrow a word to n bits, 1 <= n <= 64
    bits = two's complement representation of input
    mask = UINT64_MAX if n == 64, otherwise (1 << n) - 1
    bits = bits & mask
    if signed and top retained bit is set
        extend sign and convert to negative magnitude
    otherwise return nonnegative magnitude
```

The zero-width result is zero. The 64-bit case avoids a machine shift by the word width. Unknown unary minus now preserves the possibility of BigInt through `apps/js/src/numbers.ts` and `apps/js/src/whole.ts`. Proven Number operands still take the numeric path. The Mid JSON replacer uses `typeof` and decimal `toString` to encode a constant as `{"$big":"…"}`.

`apps/js/runtime/buffers.rtq:119–220` checks a view-relative byte range before accessing its backing storage. The 64-bit routines use two unaligned 32-bit transfers. Endianness affects both the placement of the halves and the byte order within each half. For example, writing −1.5 little-endian and reading the same bytes as an unsigned word must recover the double's exact bit pattern. The focused regression also exercises the negative signed limit, positive unsigned limit, aliasing at a nonzero offset and a write beyond the end of the view.

### What the host supplies

`apps/js/src/decimal-tables.ts` exports four factories for constant bytes. Normal builds call them on demand when constructing the image. Packaging calls the same factories and encodes each byte as one string code unit. The bundled factories materialize fresh Uint8Arrays from those units. `apps/js/src/numtables.ts` still registers each resource with the image builder. The native compiler allocates scratch space, places objects and writes references itself. Embedding prebuilt runtime Mid would bypass the work this test is intended to exercise.

Training uses Inspector function coverage in an isolated JavaScript context. The host executes the entry once and retains the observed function ranges. It discards the returned text after counting its bytes. The training receipt contains identifiers, input and bundle metadata. The native executable receives the input as source in its own bundle. It runs without a Node process supplying compiled target functions.

V8 can report a method starting at its name while CTK locates the function at the opening parenthesis. The selector uses the earliest CTK source function within each entered range and includes synthetic bodies separately. This rule was checked for this bundle by actually running the compiler. It does not prove coverage for other inputs. One unselected host interpreter helper named `ctor` uses `new.target` and is refused during source import. This is separate from compiling `main` and `twice` in the generated program.

### The failed memory experiment

The ordinary copying collector allocates objects in one region, then copies survivors to another. `apps/js/runtime/gc.rtq:276` grows by reserving a new region at the end of linear memory. Old regions remain in the address space. The default build failed during collection 64. [The GDB extract](../sources/heap.txt) gives these byte addresses.

| Quantity | Value |
|---|---:|
| Active space | 539,951,104 to 808,386,560 |
| Destination | 271,515,648 to 405,733,376 |
| Copy cursor at abort | 405,733,272 |
| End after another 256 MiB allocation | 1,076,822,016 |
| Normal maximum of 16,384 Wasm pages | 1,073,741,824 |

The destination held 128 MiB and had 104 bytes left. The cursor shows how far evacuation got, not how many bytes would have survived a completed collection. The stack scan includes candidate addresses in rtq statement lowering and toolkit value construction. It is not a full unwind.

`scripts/02-build.mjs` uses the existing `gc.semispace` option to give the compiler two equally sized 512 MiB regions from the outset. Each gets half the ordinary 1 GiB budget. The module layout in `apps/js/src/rtq/gc.ts:130–156` includes image and stack storage in addition to those regions and raises the page limit to accommodate the initial size. No global collector policy changed. This experiment establishes sufficiency for this workload. It does not establish a minimum heap.

## Results and reproduction

All commands start at the repository root. The package regression uses the existing APPS-002 test runner to keep temporary files inside the worktree. Run the commands one at a time.

```sh
S=ttmp/2026/12/13/CTK-JS-APPS-007--generate-whole-program-mid-in-native-ctk-js/scripts
batch npm run check -w apps/js
batch bash ttmp/2026/12/*/CTK-JS-APPS-002--*/scripts/07-test.sh --test-name-pattern 'compiler words'
batch bash "$S/05-bootstrap.sh"
```

The regression passed with collection at every allocation and the heap verifier enabled. The workspace type check passed. [The final receipt](../sources/result.json) records the source hash and the output of the complete run.

| Stage | Observation |
|---|---:|
| Compiler bundle | 1,888,285 bytes |
| Functions imported from the bundle | 3,605 |
| Compiler bodies selected and compiled | 1,350 |
| Host builder process peak RSS | 7,165,412 KiB |
| Native compiler process peak RSS | 1,060,480 KiB |
| Mid including the final newline | 4,081,892 bytes |
| Mid functions | 314 |
| Data segments | 4 |
| Linked program stdout | `42\n` |
| Node reference stdout | `42\n` |

These processes do different work. The builder compiles the compiler bundle to native code and records its own `process.resourceUsage().maxRSS`. The second peak comes from `/usr/bin/time -f %M` around the WASI host running that compiler on a short script. These figures include resident code and data. They cannot establish relative heap efficiency against V8. The compiler's reserved memory is also distinct from the size of the surviving object graph.

The ignored `scripts/work` directory retains `compiler.js`, `compiler.so`, `program.mid` and `program.so`. To isolate the producer after the build, run `batch bash "$S/03-generate.sh"`. Follow it with `batch bash "$S/00-run.sh" 04-check.mjs` to consume the output and repeat the comparison. `06-trap.sh` is a diagnostic for the failed x86-64 build with default heap settings. Its breakpoint expects a trap.

## Later

- Exercise other closed programs and establish how to compile bodies absent from training before accepting arbitrary inputs.
- Support general BigInt arithmetic and literal syntax when a workload needs more than compiler words.
- Revisit collector growth for large survivor sets before choosing default memory settings for a compiler workload.
- Run machine code generation in the native compiler to remove the host backend dependency.
- Measure a self-build and the TypeScript workload after each has its own body selection and memory study.
