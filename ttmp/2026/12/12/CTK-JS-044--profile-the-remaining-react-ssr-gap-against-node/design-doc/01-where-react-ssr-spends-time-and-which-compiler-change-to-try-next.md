---
Title: Where React SSR spends time and which compiler change to try next
Ticket: CTK-JS-044
Status: complete
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/runtime/elements.rtq
      Note: Packed filler and general own element definition
    - Path: repo://apps/js/runtime/js.rtq
      Note: Existing specialized literal-store helper
    - Path: repo://apps/js/src/translate.ts
      Note: StaInArrayLiteral translation to Ign
    - Path: repo://apps/js/src/whole.ts
      Note: SSR pass selection and array literal lowering
    - Path: repo://ttmp/2026/12/12/CTK-JS-044--profile-the-remaining-react-ssr-gap-against-node/sources/literal-replay.json
      Note: Measured helper costs and matched IR
    - Path: repo://ttmp/2026/12/12/CTK-JS-044--profile-the-remaining-react-ssr-gap-against-node/sources/self.tsv
      Note: Independent instruction and cycle rankings
ExternalSources: []
Summary: Matched native code and three V8 traces show a distributed gap. Reusing the literal-store helper is the recommended next change.
LastUpdated: 2026-12-12T19:55:42.4909892-05:00
WhatFor: Explain what the selected SSR passes leave to optimize and how to test the next change.
WhenToUse: Before implementing CTK-JS-045 or interpreting the JS-043 measurements.
---

# Where React SSR spends time and which compiler change to try next

## 1. Decision

Start CTK-JS-045 with **initialization of computed elements in fresh packed array literals**. React's `retryNode` constructs a three-element path for each rendered element. CTK already knows the array length, storage kind and destination indices. It initializes the three slots twice with `undefined`, then makes a general property-definition call for each value. The literal-store helper that CTK already uses for the second initialization can do the final stores.

In this run, that pattern accounts for **1,354,800 general definitions**. Their inclusive cost was **219,477,600 Callgrind instructions**, or **2.60%** of CTK's total. The proposed substitution removes one redundant initialization and replaces one general definition per element. An offline comparison puts the net reduction in helper work at 2.60% if the already measured specialist cost carries over. We have no measured speedup yet.

The overall gap is distributed. Five generated JS bodies account for 26.79% of CTK's instructions and 26.47% of sampled cycle weight. Their work includes indexing, string assembly, property handling and calls. Each has a different comparison with V8. The highest individual self cost is `flushSubtree`. Its inner loop already inlines the hot callback. Improving the index representation there is a larger project. The array case gives us a precise compiler change, a way to test it and an existing implementation of the operation we need.

This ticket covers the investigation and design. Compiler code, runtime code and published benchmark numbers are unchanged.

## 2. The workload and the meaning of the numbers

React server-side rendering (SSR) constructs HTML on the server. The [driver](../../../../../../tools/bench-js/programs/react-ssr.driver.js#L24-L33) creates 200 rows from seed 12345, renders the page 200 times and prints the final HTML length and hash. It does no HTTP serving. The profile used for compiler decisions was trained on two renders of 50 rows with seed 54321. Node, the CTK native runs and all three V8 trace variants printed `51078 891038458`. This checks the driver's observable output. It does not compare 200 individual HTML strings.

[CTK-JS-043](../../CTK-JS-043--react-ssr-baseline-after-property-iteration/design-doc/01-react-ssr-runtime-compiler-cost-and-memory-after-ctk-js-042.md) established the reference. Scheduled run [r4779](../../CTK-JS-043--react-ssr-baseline-after-property-iteration/sources/js043-remeasure-1.md) used three rounds on CPU 15 of uu, a Ryzen 9 3950X. Node was 22.23.5 with V8 12.4.254.21. Peak RSS comes from separate observations of the same binaries. RSS measures resident process memory, including code and other mappings. It cannot support a statement about live JavaScript heap size.

| Configuration | Process median | Startup-adjusted median | Adjusted per render | Renderer peak RSS |
|---|---:|---:|---:|---:|
| Node | 432.331 ms | 385.209 ms | 1.926 ms | 88.20 MiB |
| CTK with ordinary profile-guided optimization (PGO) | 1,386.844 ms | 1,383.273 ms | 6.916 ms | 12.25 MiB |
| CTK with PGO and the five selected passes | 811.609 ms | 808.598 ms | 4.043 ms | 12.25 MiB |

The adjusted gap is **423.389 ms** across 200 renders. CTK takes **2.099×** Node's adjusted time. Node's in-process measurement excludes process startup. The native build uses wall time minus its own empty-program median. Whole-process time gives a different ratio, **1.877×**. The optional passes reduce adjusted time by 41.5% relative to ordinary CTK. This comparison measures the bundle of passes as a whole.

### What we measured here

The following one-run userspace hardware counts are local. They include startup, the host runtime and Node's compilation and worker activity. All six events reported 100% scheduled coverage. These are the [CTK counters](../sources/ctk.counters.tsv) and [Node counters](../sources/node.counters.tsv) from `perf stat`.

| Hardware event | Selected CTK | Node | CTK / Node |
|---|---:|---:|---:|
| Retired instructions | 7,897,676,024 | 2,576,732,617 | 3.065× |
| Cycles | 2,914,356,067 | 1,190,007,988 | 2.449× |
| Branches | 1,377,836,598 | 549,202,402 | 2.509× |
| Branch misses | 2,696,367 | 4,579,387 | 0.589× |
| Cache references | 19,200,630 | 11,662,116 | 1.646× |
| Cache misses | 7,192,708 | 3,720,448 | 1.933× |

The strongest direct observation is the volume of work. CTK retired 5.32 billion more instructions while incurring fewer branch misses. The local cycle ratio does not replace the scheduled time ratio. There is no basis for converting a local function's share of cycles into milliseconds of the scheduled gap. The cache counters do not identify the instructions responsible for misses.

## 3. Where the React-specific code lives

The benchmark selects patterns useful to SSR in the JavaScript frontend. An intermediate representation (IR) describes the operations and relationships a pass needs. A small local IR can represent the ordering constraints for one part of a program, while the main JS graph retains control flow, exceptions and points where execution can resume. There is no single React compiler in shared Mid.

```text
JavaScript source and bytecode
    → Ign, the bytecode operations expressed as values in basic blocks
    → wholeFunction, which chooses JS representations and runtime calls
    → TJS, the typed JS graph, with speculative and generic paths
        ↔ property iteration and string decisions on selected regions
    → Mid, shared machine-oriented operations and runtime routines
        ↔ dispatch emission, scan and output installation
    → native instruction selection, register allocation and x86-64 code
```

The links below use the [merged compiler revision](https://github.com/go-go-golems/compiler-toolkit/tree/91b6357c4f5b6216c66d0046ebe2f3a854ab7822/apps/js). The [selection point](https://github.com/go-go-golems/compiler-toolkit/blob/91b6357c4f5b6216c66d0046ebe2f3a854ab7822/apps/js/src/whole.ts#L1308-L1315) reads `WholeOptions.ssrExperiments`. [Late installation](https://github.com/go-go-golems/compiler-toolkit/blob/91b6357c4f5b6216c66d0046ebe2f3a854ab7822/apps/js/src/whole.ts#L1417-L1425) runs after lowering. The [JS-043 benchmark patch](../../CTK-JS-043--react-ssr-baseline-after-property-iteration/scripts/01-baseline.patch#L84) supplies the opt-in list.

| Selection | Observed | Definition and effect |
|---|---:|---|
| `iteration` | 34 | [iteration.ts:9,212](https://github.com/go-go-golems/compiler-toolkit/blob/91b6357c4f5b6216c66d0046ebe2f3a854ab7822/apps/js/src/iteration.ts#L9) models a snapshot, key position, ownership and field loads. See `runtime/keys.rtq:219,291` and [ssr-indexed.rtq:5](https://github.com/go-go-golems/compiler-toolkit/blob/91b6357c4f5b6216c66d0046ebe2f3a854ab7822/apps/js/runtime/ssr-indexed.rtq#L5). |
| `strings` | 1 | [ssr-dispatch.ts:72](https://github.com/go-go-golems/compiler-toolkit/blob/91b6357c4f5b6216c66d0046ebe2f3a854ab7822/apps/js/src/ssr-dispatch.ts#L72) guards a chain of literal comparisons in TJS. |
| `dispatch` | 3 | [ssr-dispatch.ts:9,109](https://github.com/go-go-golems/compiler-toolkit/blob/91b6357c4f5b6216c66d0046ebe2f3a854ab7822/apps/js/src/ssr-dispatch.ts#L109) models arms and exits and emits a choice during lowering at `whole.ts:2145`. |
| `output` | 1 | [ssr-output.ts:7,36](https://github.com/go-go-golems/compiler-toolkit/blob/91b6357c4f5b6216c66d0046ebe2f3a854ab7822/apps/js/src/ssr-output.ts#L7) verifies the reservation, copy and length update and redirects the array push entry to [ssr-output.rtq](https://github.com/go-go-golems/compiler-toolkit/blob/91b6357c4f5b6216c66d0046ebe2f3a854ab7822/apps/js/runtime/ssr-output.rtq). |
| `scan` | 1 | [ssr-scan.ts:8,31](https://github.com/go-go-golems/compiler-toolkit/blob/91b6357c4f5b6216c66d0046ebe2f3a854ab7822/apps/js/src/ssr-scan.ts#L8) recognizes an HTML character scan and installs the guarded [runtime scan](https://github.com/go-go-golems/compiler-toolkit/blob/91b6357c4f5b6216c66d0046ebe2f3a854ab7822/apps/js/runtime/ssr-scan.rtq). |
| `props` | Off | [ssr-props.ts:7,72](https://github.com/go-go-golems/compiler-toolkit/blob/91b6357c4f5b6216c66d0046ebe2f3a854ab7822/apps/js/src/ssr-props.ts#L7) studies an unobserved construction prefix on a fresh object. The measured variant leaves it disabled. |

These are compile-time selection counts. A single output installation reached 1,556,000 invocations of `SSROutputPush`. A name such as `push` in JavaScript is insufficient evidence that the installed builtin ran.

## 4. From an instruction address to a compiler decision

The profiled binary was rebuilt using the exact bundle and training profile from the timing job. [01-input.sh](../scripts/01-input.sh) checks their SHA-256 digests. The [capture wrapper](../scripts/03-capture.sh) copies the frontend into the ticket's ignored work directory, selects the five passes and retains files that the standard capture deletes. The working compiler sources remain untouched.

The two shared objects have different file hashes. Their generated code from `__ctkw_text_start` at `0x8140` up to `__ctkw_text_end` at `0x26126f` matches byte for byte, **2,461,999 bytes**. Nine bytes differed in the preceding linker code. See [proof.json](../sources/proof.json). This is an identity check for attribution between these two recordings. Future compiler changes can and should emit different machine code.

There are three distinct observations.

1. `perf record -e cycles:u -F 997` yielded 712 CTK samples. The weight of a sample is its event period. `nm` gives the containing function even when the nearest symbol is a call-site label. One page-aligned relocation reconciled the generated-code instruction pointers and their function names. The sample is sufficient to identify broad regions. Differences of a few samples do not establish a ranking.
2. Callgrind recorded **8,443,798,867** executed instruction references, called **Ir** in its output. A self count charges an instruction to the function that contains it. The [self table](../sources/self.tsv) includes the host and reconciles exactly to the total. Hardware retirement and simulated Ir have different counting rules. The [host table](../sources/host.tsv) alone charges 555,988,448 Ir to Valgrind's selected libc memset implementation. Use the denominator from the same tool and run for each percentage.
3. A call edge records invocation count and **inclusive** Ir inside the callee and descendants. [native-costs.ts:56–80](../../../../../../apps/js/src/native-costs.ts#L56-L80) associates the address of a direct call with its originating bytecode site. The [site table](../sources/sites.tsv) combines copies with the same origin, caller and target. The [edge table](../sources/edges.tsv) covers calls from the generated object, including indirect dispatch. A hot inlined expression may have no call to its original callee. Recursive `retryNode → renderElement` alone recorded 57,103,554,675 inclusive Ir because the same instructions appear in nested invocations. Adding inclusive rows across levels would grossly overstate the total.

[08-query.js](../scripts/08-query.js) joins each V8 bytecode site to TJS, final Mid, executed CTK direct calls and two TurboFan stages. A site key combines the function identity with its bytecode offset. One site can be present in multiple compiler versions or inlined copies. The joined rows describe operations associated with that source location. They do not imply that every operation executed. The native call counts identify executed calls. For V8 the final graph shown is `V8.TFEarlyOptimization`, the last **TurboFan** graph before later stages including Turboshaft. Graph nodes are evidence of decisions at that stage. They are not instruction counts for Node.

### Ranking by self work

| Function | Self Ir, millions | Share of Ir | Samples | Share of cycle weight |
|---|---:|---:|---:|---:|
| flushSubtree | 620.551 | 7.35% | 42 | 5.97% |
| retryNode | 464.361 | 5.50% | 49 | 6.87% |
| renderElement | 431.736 | 5.11% | 38 | 5.39% |
| exports.createElement | 388.777 | 4.60% | 31 | 4.26% |
| renderNode | 356.918 | 4.23% | 28 | 3.98% |
| GetProperty | 252.584 | 2.99% | 18 | 2.35% |
| SSROutputPush | 210.626 | 2.49% | 8 | 1.13% |
| FindTransition | 189.624 | 2.25% | 16 | 2.26% |
| CallFunction | 145.705 | 1.73% | 25 | 3.51% |

The first five rows are disjoint native bodies. Helper costs such as `GetProperty` are separate. The host aggregate was 614.797 million Ir and 4.28% of cycle weight. The next sections compare the three selected JS functions with their V8 counterparts.

## 5. Three site histories

### 5.1 The output loop already inlines the callback

Bundle lines 5126–5128 copy every remaining chunk except the last, then use the last callback's return value. The destination in this workload is an object with its own closure, defined at lines 5545–5548. Its `push(chunk)` appends a non-null chunk to the captured string `result` and returns true. It does not invoke `Array.prototype.push`. Treating the loop as a bulk array append would change the program.

```js
for (; chunkIdx < chunks.length - 1; chunkIdx++)
  destination.push(chunks[chunkIdx])
chunkIdx < chunks.length && (r = destination.push(chunks[chunkIdx]))
```

[The joined trace](../sources/flushSubtree.json) contains V8 optimization 14, entered by on-stack replacement in the running loop, and optimization 15, entered normally. Both list two inlined copies of `push`. No deoptimizations were recorded for these captures. In the final TurboFan graph, a map check guards an object's layout. A closure check distinguishes the expected implementation of a JS function. V8 retains both kinds of check despite specialization.

| Offset | Operation | CTK evidence | V8 evidence, compile 15 |
|---|---|---|---|
| 250 | Load length | Named load and conversion to float64 | Monomorphic feedback, `CheckMaps` and `LoadField` |
| 254, 257 | Subtract one and compare | `float64_sub`, `float64_lt` | Signed-small feedback, `Int32Add` and `Int32LessThan` |
| 262 | Load push | `check_maps`, `load_field`, one cell fill | Monomorphic, `CheckMaps` and `LoadField` |
| 269 | Read indexed chunk | `float64_to_tagged` and `keyed_load` | Monomorphic, `CheckedUint32Bounds` and `LoadElement` |
| 273 | Invoke callback | Closure test, 2,596,200 calls to `FunctionContext`, no executed direct `push` or `CallFunction` here | Polymorphic call feedback, `CheckClosure` and inlining |
| 280 | Increment | `float64_add` and a checked integer conversion | Signed-small feedback and `Int32Add` |
| 307 | Invoke last callback | 200 direct calls to `push` | `CheckClosure`, second inlined copy |

The [disassembly](../sources/flush.tsv) gives an independent check. CTK reaches the loop body 2,596,200 times. At `0x2395bd` it converts a double to an integer and checks the conversion. It reconstructs a tagged key and extracts an index. At `0x2397ed` it loads the callback's context. The inlined body updates the captured string through `StoreContextSlot` at `0x2399fa`. At `0x239c75` it increments a double, checks the integer conversion again and jumps to the header. The 200 final pushes are outside this path.

[The hot path](../sources/loop.tsv) contains 239 instructions across the common basic blocks. The loop condition executes 200 additional times, and 22 allocations take the slow route. The rows count caller instructions including call instructions and exclude the called bodies.

| Common path region | Instructions on the common path | Dynamic self Ir, millions |
|---|---:|---:|
| Length and comparison | 30 | 77.892 |
| Method load | 13 | 33.751 |
| Convert index, check and load element | 64 | 166.157 |
| Save values and check closure | 25 | 64.905 |
| Append and restore | 87 | 225.869 |
| Increment and back edge | 20 | 51.924 |

A change to index representation can address part of the 64 and 20 instruction regions. Bounds, array kind, element presence and overflow still matter. The inclusive 854.280 million Ir charged to `flushSegment → flushSubtree` includes 197.363 million in slow allocations. Neither the full function nor the entire two regions are removable by choosing an integer index.

### 5.2 Reading props and writing props are different problems

In bundle line 342, `exports.createElement` checks that a key is owned and allowed, then executes `props[propName] = config[propName]`. The existing iteration pass specializes the source side. An object map describes the layout of named fields. A stable snapshot can associate a key position with a field of the source map. Writing that key to a fresh destination may require a new destination map. A source field position alone does not specify a destination slot.

[The createElement trace](../sources/exports.createElement.json) is V8 optimization 5. It inlined `ReactElement`. At offset 48 the feedback says `EnumCacheKeysAndIndices`. At 107 V8 retains `LoadFieldByIndex` despite megamorphic keyed-load feedback, which means the general feedback covers many shapes. CTK's `iteration_load` reached 360,800 `LoadField` calls and 40,000 `JSGetKeyed` calls. These two groups account for all 400,800 copies at the following store.

| Destination site | Executed CTK helper calls | Inclusive Ir | V8 evidence |
|---|---:|---:|---|
| 111, computed prop | 400,800 `JSSetKeyed` | 293,781,334 | Megamorphic strict store, `Call` remains |
| 144, one child | 251,000 `JSSetNamed` | 169,563,646 | Megamorphic strict store, `Call` remains |
| 186, child array element | 280,800 `JSSetKeyed` | 141,030,000 | Polymorphic, `CheckMaps`, `TransitionElementsKind`, `StoreElement` |
| 201, child array as a prop | 80,400 `JSSetNamed` | 34,789,841 | Megamorphic strict store, `Call` remains |

At 186 the JS code constructs `Array(childrenLength)` and assigns into previously empty positions. [lowerKeyedStore](../../../../../../apps/js/src/ics.ts#L410-L454) can update present elements. A hole goes to the runtime, where ordinary assignment can observe inherited setters. The executed `JSSetKeyed → SetElement` edge has exactly 280,800 calls. This is a promising second array optimization. It needs a different proof from literal definitions. At 111 both compilers retain calls. The graph does not establish the relative cost of their callees.

### 5.3 A fresh array is initialized three times

At bundle line 4273 in `retryNode`, React constructs a path that can be installed on the render task and passed to recursive rendering.

```js
key = [task.keyPath, name, keyOrIndex]
```

[The retryNode trace](../sources/retryNode.json) shows TurboFan optimization 4. `CreateArrayLiteral` at 112 retains allocation and initialization nodes. Offset 121 reads `task.keyPath` under `CheckMaps`. At 125, 135 and 145, `StaInArrayLiteral` has monomorphic store feedback and the last TurboFan graph contains `CheckedUint32Bounds` and `StoreElement` at each position. The allocator remains visible at this stage. We have no evidence of V8 eliminating the array.

The [recorded CTK operations](../sources/literal-replay.json) explain the difference. Ign represents this literal as three computed entries. The register containing the array is the same value, `%38`, at all three definitions. The integer keys are constants 0, 1 and 2. The intervening property read takes `%a1`, the task. This gives the compiler more information than a general keyed property definition requires.

```text
Ign, block b111                               TJS lowering today
112  %38 = array_literal [_, _, _]         →  JSAllocateArrayLiteral(3, packed)
                                               JSStoreLiteralElement(array, 0, undefined)
                                               JSStoreLiteralElement(array, 1, undefined)
                                               JSStoreLiteralElement(array, 2, undefined)
121  %43 = get_named %a1, "keyPath"        →  named_load(task, "keyPath")
125  define_own_keyed %38, 0, %43         →  JSDefineOwnKeyed(array, tag(0), keyPath)
135  define_own_keyed %38, 1, %29         →  JSDefineOwnKeyed(array, tag(1), name)
145  define_own_keyed %38, 2, %36         →  JSDefineOwnKeyed(array, tag(2), keyOrIndex)
```

The code paths that produce these writes are directly inspectable.

1. [source.ts:326–350](../../../../../../apps/js/src/source.ts#L326-L350) classifies computed entries. [translate.ts:257–266](../../../../../../apps/js/src/translate.ts#L257-L266) translates `StaInArrayLiteral` to `define_own_keyed`, also used for computed object properties and class fields. The array's original value and constant keys survive in Ign.
2. [whole.ts:624–649](../../../../../../apps/js/src/whole.ts#L624-L649) chooses packed tagged elements for this literal. [JSAllocateArrayLiteral](../../../../../../apps/js/runtime/js.rtq#L186-L199) requests length and capacity three. [AllocateJSArray](../../../../../../apps/js/runtime/elements.rtq#L662-L695) fills packed tagged entries below the length with `undefined`, so a collection sees a valid array.
3. The literal loop skips holes. Each computed entry becomes `undef()` at `whole.ts:625` and the loop calls `JSStoreLiteralElement` once for each. These three calls repeat the allocator's writes.
4. [whole.ts:987](../../../../../../apps/js/src/whole.ts#L987) translates every remaining keyed definition to a runtime call. [JSDefineOwnKeyed](../../../../../../apps/js/runtime/js.rtq#L82-L92) decodes the index. [DefineDataElement](../../../../../../apps/js/runtime/elements.rtq#L525-L543) handles wrappers, dictionaries, holes, extensibility and growth. All 1,354,800 of these invocations have a known in-bounds index in an existing packed array. They reach `FastElementStore`.

Thus the optimization opportunity arises when lowering Ign to TJS. By final Mid the allocation and definitions have already become independent calls. Recovering construction semantics there would require reasoning about helper side effects again.

## 6. Testing the five explanations

**Allocation and collection.** The measured run made 111 calls to `CollectGarbage`. They cost 742.449 million inclusive Ir, 8.79% of the total. At [gc.rtq:169](../../../../../../apps/js/runtime/gc.rtq#L138-L171), collection fills the old space with byte 241. Its 111 calls to `ctkw_memory_fill` alone account for 465.571 million Ir, 5.51% of total Ir. The native samples in `ctkw_memory_fill` and libc memset together are 26 samples, 3.70% of period weight, **across all callers**. The fill is worth tracking separately. Changing it would affect stale-pointer detection and requires its own runtime analysis. A slow allocation is charged the collection it triggers. For example, `retryNode`'s 211.989 million Ir allocating arrays includes work induced by earlier allocations across the renderer. Keeping the array real avoids claiming those costs as savings.

**Generic calls.** `CallFunction` received 4,700,158 calls and used 145.705 million self Ir, 1.73% of Ir and 3.51% of cycle weight. Its descendants include specialized work, including 1,556,000 `SSROutputPush` calls and 823,200 `MapPrototypeGet` calls. Inlining a target might enable subsequent simplification. Charging the entire target body to the dispatch would exaggerate that opportunity. The hot flush callback has already passed this stage.

**Property initialization.** `FindTransition`, `AddDataProperty` and `SetProperty` total 402.044 million self Ir and 5.94% of cycle weight. These costs span callers. Dynamic prop stores remain expensive. Establishing a repeatable destination layout would require preserving property order and prototype behavior. For the three array positions the layout is already determined at creation. This is the strongest low-risk candidate.

**Temporary objects and escape.** `CreateUnmappedArguments` at `createElement@0` runs 451,600 times for 99.572 million inclusive Ir. The JS body actually reads `arguments.length` and indexed children. The key path in `retryNode` reaches `renderElement` at 1426 and can become `task.keyPath` at bundle line 3859. [virtual.ts:1–16](../../../../../../apps/js/src/virtual.ts#L1-L16) deals with fresh objects or receivers whose uses satisfy a whole-function proof. Passing the path to recursive rendering falls outside it. Eliminating the path allocation or lazily materializing arguments would each require a different analysis. Nothing in the joined graph proves these objects can be discarded generally.

**Machine code and spills.** The disassembly has 398.554 million dynamically executed explicit stack memory operands based on `rsp`, excluding address calculation. That is 4.72% of total Ir. Five leading JS bodies account for 323.216 million of them. This includes stack arguments, temporaries and saved values. The count omits implicit stack work and cannot distinguish register spills from required storage. The 1,275.543 million `r15`-based operations access linear memory, including JS data and GC roots ([backend ABI](../../../../../../packages/backend/src/abi.ts#L15)). Treating them as native stack spills would be incorrect. There is more direct evidence for redundant index conversion in `flushSubtree` than for a general register allocator change.

These observations overlap. For example, an allocation may trigger collection, and its caller may also use stack memory. There is no valid sum of the five budgets. The evidence supports several separate sources of extra work. We cannot assign a fraction of the 423.389 ms gap to any one of them without a changed build and a new timing.

## 7. CTK-JS-045 implementation guide

### Offline experiment and its scope

[10-replay.py](../scripts/10-replay.py) examines the actual Ign graphs for the nine selected functions. It tests each literal before looking up dynamic counts. There were five static array literals in these histories. Four had a mix of computed and other entries. One had only computed elements.

- Requiring an uninterrupted sequence of constants and definitions matched **zero** sites. The read of `task.keyPath` at offset 121 interrupts the sequence.
- Allowing a named read whose operands exclude the fresh array matched **one literal and three definitions**. The pass can leave the read in its original position. The three sites account for every executed `JSDefineOwnKeyed` call in this program's direct-call records.

The experiment compares two helper paths that actually ran on the same arrays and indices. The specialist handled placeholders, while the general helper handled the final values. The specialist's packed tagged path writes a tagged value without converting it. The following model leaves allocation, argument evaluation, callers, register allocation, collection and code layout unchanged.

| Work for three slots over 451,600 arrays | Calls to placeholder helper | Calls for real values | Modeled helper Ir | Change vs recorded |
|---|---:|---:|---:|---:|
| Observed, repeated fill and generic definitions | 1,354,800 | 1,354,800 × 162 Ir | 253,347,600 | — |
| Replace definitions only | 1,354,800 | 1,354,800 × 25 Ir | 67,740,000 | −185,607,600 (2.20%) |
| Also omit repeated placeholders | 0 | 1,354,800 × 25 Ir | 33,870,000 | −219,477,600 (2.60%) |

The 25 and 162 Ir per invocation are the measured inclusive totals divided by their call counts. The second and third rows are estimates. The 25-Ir call might have different caller costs when it consumes a live value. The model does not assume that compilation, allocation rates or execution time improve by the same proportion.

### Supported transformation

Start in [wholeFunction](../../../../../../apps/js/src/whole.ts#L506-L520), before its Ign values turn into runtime calls. Use a small, local recognizer of a single block's construction prefix. The input domain for this first change is a nonempty, packed tagged array literal with only computed entries, allocated in that block. The same fresh value must receive exactly one definition for each index from zero through length minus one in order. Each key is an Ign `smi` constant. Allow other `smi` constants and named reads on unrelated values between these definitions. Preserve all source positions and evaluation order. The length comes from the literal, with no fixed threshold or React name check.

The construction proof ends at the last matched definition. Reject intervening uses of the array, including as a stored value, any other effects, branches, missing or dynamic indices, a `set_name` operation, holes and mixed boilerplates. Leave all unmatched lowering alone. A spread can emit `StaInArrayLiteral` for a changing index beyond the original capacity ([front/generate.ts:1424–1468](../../../../../../apps/js/src/front/generate.ts#L1424-L1468)). The opcode by itself is insufficient evidence. The simple supported prefix should also exclude later appending operations from its substitutions.

```text
for each original Ign block:
    find a fresh all-computed array_literal
    collect definitions against that exact SSA value
    accept only a complete prefix with the restrictions above
    record the allocation and each definition's constant index

when translating the marked allocation:
    request the same packed tagged array, capacity and length as before
    omit the loop that stores redundant undefined values

when translating a marked definition at its existing source position:
    call JSStoreLiteralElement(tagged(array), i32(index), tagged(value))
```

An SSA value identifies a particular definition in the graph. Key the plan by those definitions, never by the feedback slot shared by all three stores. Use the original Ign value as the key when lowering each version. [whole.ts:595–614](../../../../../../apps/js/src/whole.ts#L595-L614) already provides tagged value conversion, integer constants and runtime calls. [whole.ts:929,987](../../../../../../apps/js/src/whole.ts#L929-L987) contains the two lowering decisions. Keep the literal plan specific to its top-level original allocation. The recursive `literal` function also builds nested boilerplates.

Three details matter for correctness.

- **Evaluation and exceptions.** A named load can invoke a getter or throw. The array remains unobservable while being constructed. Keep the load, exception edge, value conversions and definitions at their original points. An interrupted construction must not repeat a getter or run a later expression.
- **Representation and GC.** A computed entry selects tagged storage. The allocator initializes all slots to valid values. The runtime helper takes the array object and reads its backing store at the store. Keep the tagged object live through the existing root machinery. Never cache an address across a call or a conversion that can allocate. Hole fillers and double representations have different rules.
- **Versions and resumption.** The same Ign code can produce speculative, generic and loop-entry regions. Ensure a resumed definition sees the original rooted array, a proven in-bounds index and the same packed representation. Keep the ordinary definition if a translation cannot establish those facts. Preserve the existing handler and bailout paths for the expressions between stores.

### Why this design

| Alternative | Decision |
|---|---|
| Just omit the three placeholder calls | Smallest isolated edit. Its helper budget is 33.870 million Ir, 0.40%. It leaves all general definitions. |
| Reuse the helper and skip the redundant fill on a proven prefix | Recommended. The proof covers the hot literal and the runtime already has the operation. No new runtime ABI, shared Mid opcode or React-only IR is required. |
| Preserve `StaInArrayLiteral` as a new IR operation everywhere | Retains intent but still needs bounds, representation and freshness proofs. Existing Ign operands are sufficient for this case. |
| Emit a raw backing-store write or move all definitions to allocation | A raw write duplicates layout handling. Moving stores can reorder evaluation. The helper at the original site is simpler and keeps object addresses valid through collection. |
| Eliminate the entire path array | The value can escape. A broader interprocedural proof would be needed, and V8 retains an allocation in this graph. |
| Start with the flush loop or computed props | Greater total work, less of it demonstrably removable. The loop needs a representation and overflow proof. Computed writes require destination transitions, prototype checks and order preservation. |

### Validation and decision to keep the change

1. Add a focused frontend case reproducing `[task.keyPath, name, keyOrIndex]` without React. Assert through the compiler's stage data that the original build takes general definitions and the changed build emits one allocation and exactly one specialized store per slot. Test behavior, including object identity, against the same program in Node. [stages.test.ts](../../../../../../apps/js/test/stages.test.ts#L25-L38) and [whole-helpers.ts](../../../../../../apps/js/test/whole-helpers.ts#L94-L106) show the existing entry points.
2. Include a getter that records its execution and can throw. Also exercise a hole or spread so an unproven store stays general. Use the existing collection-stress configuration for the live array if available. Preserve the returned key path and exception order. Use the repository's scoped test process for that implementation.
3. Rebuild the selected variant with the same bundle and training dimensions. Confirm the checksum. At 112, the three redundant stores should disappear. At 125, 135 and 145 expect the specialist. The plan predicts 451,600 real allocations and 1,354,800 final specialist calls in this case. Reconcile the changed direct edges to whole-program Ir. Investigate any shift to generic code or growth in collections before assigning savings.
4. Compare the selected build and baseline on the same scheduler host and settings, with Node as reference. Use the JS-043 startup and memory protocol. Report observed rounds and spread. A small instruction reduction can be lost in wall-time variation. If the lowering yields no useful gain or requires a new cross-block mechanism, reconsider keeping it.

### Later

- Preserve a checked integer induction variable across `flushSubtree`'s element access and back edge, with correct overflow and resume behavior.
- Investigate child-array hole initialization at `createElement@186` under valid prototype assumptions.
- Study destination map transitions at `createElement@111` before specializing computed prop stores.
- Separate the collector's space-clearing cost from evacuation under native execution before changing GC policy.
- Attribute stack instructions to the register allocator only when spill and reload origins become available.
- Correct V8 trace string escaping in the trace import path if the malformed constants recur across workloads.

## 8. Reproduction and review

The compact evidence is committed in [sources](../sources/). Reading it and [the diary](../log/01-diary.md) requires no build. For an independent recording, use the compiler at `ca3acc4`, whose production sources match `91b6357`, and trace-repl at `b408b66`. The recording host had Linux x86-64, Valgrind 3.22, GNU binutils, user-space perf permission, Node 22.23.5 and a working Go toolchain. The local Node paths in scripts 04 and 06-node identify the exact executable. Adjust the location for another host.

Start in a fresh worktree with the ticket scripts and the normal workspace dependencies. Use a fresh ignored `scripts/work` directory. The actual recording used the retained JS-043 input, training profile and timed shared object from r4774, reused by r4779. For a byte-for-byte comparison, copy the three files named in diary step 1 into that directory as `react-ssr200.js`, `profile.json` and `baseline.so`. The fallback generation in 01-input was not used in this investigation. It checks both input digests and will stop on a different bundle or profile. Without the original shared object only the new code digest can be reported.

```bash
S=ttmp/2026/12/12/CTK-JS-044--profile-the-remaining-react-ssr-gap-against-node/scripts
R=../../trace-repl-wt/js-028
batch bash "$S/03-capture.sh" "$R"
batch bash "$S/04-perf.sh"
python3 "$S/05-costs.py"
batch bash "$S/06-v8.sh" "$R" flushSubtree exports.createElement retryNode
batch bash "$S/07-serve.sh" "$R"
```

With the read-only server in the foreground, run `bash "$S/09-query.sh"` from the same repository in a second terminal with the same `S`. Stop the foreground server with Ctrl-C. Then run `python3 "$S/10-replay.py"`. The loop boundaries are valid only for the captured machine code. The replay verifies its digest. Regenerating the evidence overwrites the small result files, so use a separate checkout for comparisons.

The CTK recorder retains nine function histories, all direct-call origins and the full Callgrind instruction listing. The V8 recorder runs each filter once for the successful archive. Earlier attempts failed because V8 serialized two bare quotes in HTML strings in the final section of both flush files. [06-node.sh](../scripts/06-node.sh) saves the originals and JSON-escapes exactly those two quotes, checking one occurrence per literal per file. Both files then decode to 52 phases. This changes the serialization of those two strings only. The program and the optimizing compiler's graph are untouched.

There are no new timings, code changes to test, or gate verdicts for this analysis. A fresh measurement belongs with the proposed implementation.
