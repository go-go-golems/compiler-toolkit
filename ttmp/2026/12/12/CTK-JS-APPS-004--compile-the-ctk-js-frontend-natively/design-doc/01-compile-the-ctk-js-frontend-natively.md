---
Title: Compile the CTK JS frontend natively
Ticket: CTK-JS-APPS-004
Status: active
Topics:
    - testing
    - tooling
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Native CTK JS frontend.
LastUpdated: 2026-12-12T23:26:04.847650476-05:00
WhatFor: Application coverage on the native JS runtime.
WhenToUse: Replaying the native workloads.
---

# Native CTK JS frontend

## Workload and acceptance

Compile the actual bundled source frontend to native code. Have it compile the Mustache bundle and verify bytecode with the host compiler. Try the frontend bundle itself as an input once the smaller application works.

## Initial approach

Use the emitted frontend from APPS-002. Six native class factories currently fail. Extend class handling for getters, inheritance and super as required by the compiler. Test fresh identities, constructor returns and receiver binding. Account for typed views, weak keys and builtins as observed. Replacing the class definitions by hand would no longer test the original code.

The previous observations are in CTK-JS-APPS-002, `sources/blockers.json`. Reuse the pinned inputs and compilation APIs. Record native results separately from any host diagnostics.

## Implementation and verification

Use the APPS-002 emitted bundle and the APPS-001 Mustache source. From the repository root, set `P`, `A` and `S` to the scripts directories for 001, 002 and 004.

```sh
batch bash "$P/00-run.sh" "../../$(basename "$(dirname "$S")")/scripts/01-native.mjs" "$P" "$A"
```

`scripts/01-native.mjs` verifies both source digests and links the unmodified frontend with a caller of publish. The executable receives both source texts. It prints the refusal count and every ordered function key. The Node-hosted reference independently runs compileSource on those texts. A key contains a function name, the first 12 hexadecimal digits of the SHA-256 of its instruction bytes, and a rank when needed. The test compares the complete key stream. Constant pools and other metadata are outside this comparison.

| Input | Functions | Refusals | Ordered keys |
| --- | ---: | ---: | --- |
| Mustache | 47 | 0 | match |
| APPS-002 CTK frontend | 671 | 0 | match |

The executable includes 672 compiled functions with its publish driver. This establishes native execution through parsing, analysis, assembly, verification and bytecode identity. The outer compiler that builds the native executable still runs in Node. The inputs come from the earlier study so that frontend edits do not move the reference workload.

### Runtime changes

- `src/front/classes.ts` records eligibility for the public method protocol. The six failing factories use public accessors or inheritance. `runtime/classes.rtq` implements the constructor protocol, including binding the original receiver for named super calls and preserving the original new target.
- `runtime/collections.rtq` reuses the identity hash, bucket chains and tombstone accounting of Map. Both weak collections use triples. The set leaves the value undefined. The supported keys are objects and functions. The cache in source.ts holds AST objects, and the TypeScript workload also constructs weak sets.
- `runtime/gc.rtq` defers reachable ephemeron tables while evacuating the ordinary graph. For each independently live key it forwards the key and evacuates the associated value. A value can make another key reachable, so scanning resumes until no objects were added. At that point the collector clears dead entries and unlinks the tables. The unused forwarding slot holds the list, which avoids allocating during collection. A strong Map would retain the entire AST as long as the cache lives.
- The forced-collection test exercises cross-table reachability, rehash and deletion. It checks retained values and heap consistency. Reclamation still merits a dedicated test of the table after collection.

## Later

- Extend class support to computed and private members, field initializers and arbitrary super references.
- Add symbol keys when the runtime can distinguish registered and unregistered symbols.
- Broaden the Test262 fetch beyond test/language for the weak collection and typed storage cases. Keep the current language baseline separate.

## Node heap follow-up

`batch bash "$S/02-heap.sh"` uses two fresh Node processes. The first loads the pinned 363,004-byte frontend bundle and compiles that same text with its exported compileSource. The second runs the APPS-004 native build on the frontend with its validation driver, including the two embedded input texts. That build has 672 functions. Both execute the CTK compiler in V8. The native build runs the generated program separately after the final measurement.

Read `sources/heap.tsv` as follows.

- `heap_used_bytes` is process.memoryUsage().heapUsed at the end of a stage. The frontend-only process explicitly collects before starting compilation and again with the result still reachable. The full build samples without forcing a collection.
- `largest_heap_observed_bytes` is the largest of those readings and V8's `total_size_before` from `--trace-gc-nvp` through that stage. A larger transient use between observations is possible.
- `peak_rss_kib` is process.resourceUsage().maxRSS through the same stage. It includes memory outside the V8 heap. The compiler process excludes memory in the child linker and the separately launched executable.

The first process verifies all 671 bytecode-derived function keys against the stored APPS-004 reference. Its starting heap was 6.1 MiB. Observed use reached 69.6 MiB and fell to 37.1 MiB with the result still live after collection. The 31.0 MiB increase over the initial reading can include retained compiler state as well as the result.

| Node v22.23.5 process and completed stage | Largest V8 heap observed | Peak process RSS |
| --- | ---: | ---: |
| Frontend compiling itself to bytecode | 69.6 MiB | 147.9 MiB |
| Native build through bytecode, with validation driver | 84.5 MiB | 196.0 MiB |
| Native build through translation | 167.1 MiB | 281.3 MiB |
| Native build through whole-program lowering | 1.89 GiB | 2.05 GiB |
| Native build through machine code and linking | 7.12 GiB | 7.45 GiB |

The APPS-005 figure of 10.11 GiB describes the Node-hosted compiler process building the TypeScript workload. It measures RSS on a different input. No native CTK compiler has yet generated another native TypeScript executable in this experiment.

## What the compiler needs to compile itself to native code

The initial supported input would be a closed synchronous JS program. Use a tiny function and its caller for the first test. The compiler should generate x86-64 assembly for that program, pass it to the existing external assembler and linker, and run the resulting executable against the original output oracle. Keep the host for file access and linking. These services are already independent from instruction selection.

`batch bash "$P/00-run.sh" "../../$(basename "$(dirname "$S")")/scripts/03-boundary.mjs"` tests two bundle boundaries. `sources/boundary.json` records the results. The translator example goes through the host interpreter. The assembly case stops during bundling. The observations imply this implementation order.

1. Extend the pinned frontend through `translate` in `apps/js/src/translate.ts`, producing the Ignition-based IR (Ign) with explicit values and control flow. The 759,467-byte bundle generated 2,525 functions, with one frontend refusal for new.target in the interpreter's class constructor. The untyped native pass also refused the async unwrap helper. Both belong to evaluation paths in `apps/js/src/classes.ts:30` and `apps/js/src/ir.ts:319,391`. The small host run entered 508 functions and constructed two IR functions without entering these helpers. Separate evaluation hooks from IR construction before expanding async support.
2. Check what is required at startup and during translation. This exact run read Float32Array, Float64Array, BigUint64Array, BigInt, Proxy and Reflect outside the native image. `packages/mid/src/numeric.ts:26–30` initializes numeric views when its module loads. Narrowing the SSA builder dependency or delaying that initialization could reduce the immediate requirements. Identify the actual operations behind Proxy and Reflect before choosing between plain builder operations and new runtime semantics. The global reads alone do not establish the full API subset.
3. Make `compileWhole` importable without Node. Keep profile matching independent of recording, which uses node:util at `apps/js/src/profile.ts:33`. Supply an ordered list of bundled runtime texts to the existing parser and checker in `apps/js/src/rtq/classes.ts:16`. The current source reader in `apps/js/src/rtq/sources.ts:4–5` requires node:fs and node:url. Those three imports prevented the assembly bundle from building. Reuse the actual runtime and compiler passes.
4. Exercise the lowering from Ign to typed JS IR (TJS) and Mid, including runtime image generation. The image writes signed 64-bit words and floats through DataView (`apps/js/src/image.ts:116–118,152–159`). The current native APPS-003 views support unsigned 32-bit DataView operations. The x86-64 backend also uses BigInt in `packages/backend/src/x64/select.ts:66–67` and signed typed storage in `packages/backend/src/common/regalloc.ts:1071`. Check those paths with small programs before moving to larger inputs.
5. Pass the Mid module to `compileMid` in `packages/backend/src/compile.ts`. The portable backend returns assembly. The Node process can still write and link it with `apps/wasm/src/native/build.ts`. This checks code generation without porting Node subprocess and filesystem APIs.

The runtime's current 16,384-page limit in `apps/js/src/whole.ts:83` gives 1 GiB of linear memory. A V8 heap measurement cannot predict the representation cost under CTK. Measure native peak use on each stage before increasing that limit. Start with one in-place backend build and release earlier IR when possible. Multiple whole-module copies are expensive in the current multi-engine build (`apps/js/src/engines.ts:45–74` and `apps/wasm/src/run/native.ts:40–44`).

### Later

- Compile the full TypeScript source to bytecode with the native frontend and verify the keys as a separate frontend memory experiment.
- Compile the compiler bundle and then TypeScript to native code after the small source-to-assembly case succeeds.
