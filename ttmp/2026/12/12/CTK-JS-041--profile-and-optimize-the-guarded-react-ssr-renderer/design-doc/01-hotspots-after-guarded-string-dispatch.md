---
Title: Hotspots after guarded string dispatch
Ticket: CTK-JS-041
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/runtime/ics.rtq
      Note: Prototype marking and invalidation
    - Path: repo://apps/js/runtime/keys.rtq
      Note: Parent proof and descriptor snapshot
    - Path: repo://apps/js/runtime/maps.rtq
      Note: PrototypeInfo ownership
    - Path: repo://apps/js/test/ssr-enumeration.test.ts
      Note: Native comparison with Node under mutation
    - Path: repo://ttmp/2026/12/12/CTK-JS-041--profile-and-optimize-the-guarded-react-ssr-renderer/scripts/01-profile.sh
      Note: Matched profiling procedure
ExternalSources: []
Summary: "The guarded React SSR build took 11.47% less time for 200 renders. Reusing the terminal prototype check and collecting receiver keys directly reduced dictionary sorting from 613,200 calls to one."
LastUpdated: 2026-12-12T16:40:55.138247759-05:00
WhatFor: ""
WhenToUse: ""
---

# Hotspots after guarded string dispatch

The guarded React SSR build took 11.47% less time for 200 renders. Reusing the terminal prototype check and collecting receiver keys directly reduced dictionary sorting from 613,200 calls to one. The new build took 3.15 times the runtime of Node, down from 3.59 times.

The baseline uses the separate enumeration region together with indexed reads, dispatch, output append, character scanning and guarded strings. A profile of this combination answers which operations still execute after the earlier improvements.

## Which cost remains?

On the 200-render bundle at `d8466cc`, perf sampled 3,186 user-space instruction pointers. The five largest functions by sampled period were close together. Callgrind on the same shared object counted 11,331,583,623 instructions across the process.

| Function | Self cycles, sampled | Self instructions |
|---|---:|---:|
| renderElement direct body | 4.89% | 431,736,337 |
| SortedDictionaryEntries | 4.30% | 437,211,600 |
| retryNode direct body | 4.25% | 464,361,401 |
| GetProperty | 4.24% | 426,285,338 |
| flushSubtree direct body | 4.22% | 620,551,179 |

The order is only indicative. I chose enumeration because the individual costs correspond to one operation with an avoidable repeated computation. The caller edges in `sources/before.edges.tsv` show 613,200 entries to `SSREnumerate`. Its 1,226,400 calls to `OwnPropertyKeys` cost 1,216,685,400 inclusive instructions, 10.74% of the whole program. Below that call, the program sorted dictionaries 613,200 times, appended 1,093,809 individual elements and called the array allocator 2,452,812 times. These costs overlap. Six own-key queries originated elsewhere. The renderer is recursive, so summing all inclusive edges would also count some instructions at multiple recursion depths.

## Decision

A JavaScript `for…in` loop sees enumerable string keys from an object and its prototypes. A hidden own name shadows an inherited name. The existing operation handles a terminal parent by creating its full list of enumerable strings, testing for zero length and discarding the list. If the parent contributes nothing, it creates the receiver's list with the same general algorithm. The earlier profile in CTK-JS-035 left the parent versus receiver attribution open.

Use the existing per-prototype record to remember a successful empty check. Invalidate the fact at the shape change hook and check indexed storage independently. An incoming object with only descriptor-backed names and no indexed storage can take a snapshot by walking descriptors in order. Avoid allocating a symbol list or growing an initially empty array one key at a time. Verify the hypothesis by retaining separate calls for the parent check and receiver fallback, then observing which calls and sorts remain.

The simplest alternative would skip the symbol array on a strings-only query. That would retain both dictionary scans, insertion sorting and the cost of generic element appends. Caching the receiver's full key list would require additional storage and a publication contract for those lists. An epoch shared with inline caches could discard the empty-parent fact on every unrelated prototype mutation. The existing prototype record and shape change hook give this proof the same lifetime as the property information it depends on.

## Runtime changes at `25c3b40`

### Where this code runs

The JavaScript frontend represents a property enumeration in typed JavaScript IR (TJS). CTK-JS-033 extracts a small operation for the receiver, verifies the rewrite and changes the builtin target to `SSREnumerate` in `apps/js/src/ssr-ir.ts:19–41`. Mid and the machine backend then see a runtime call. The runtime itself is written in RTQ, the project's typed language for builtins. Its bodies lower to native code along with the user's functions. The application-specific policy still selects the operation at compile time. No code checks for a React function name, HTML element or benchmark input.

In the bundled `pushStartGenericElement`, the loop starts at `react-ssr200.js:1345`. If the properties object has enumerable names `id` and `children` and a terminal parent with no enumerable strings, the loop should see those two names in insertion order. It should read each value only when it reaches the corresponding statement in the body.

```text
    SSREnumerate(receiver)
        |
        +-- null parent ------------------------+
        |                                       |
        +-- terminal object parent              |
        |       |                               |
        |       +-- EmptyEnumerableParent? yes -+
        |       |                               |
        |       no                              v
        |       |                       OwnEnumerationKeys
        |       |                       /                \
        |       |               fast descriptors        other objects
        |       |                    |                       |
        |       |             one packed list           OwnPropertyKeys
        v       v
    ForInEnumerate                 all routes return a snapshot
                                                |
                                      ForInNext for each name
                                                |
                              original loop body and property access
```

Other inputs use the existing full walk. In particular, a parent with enumerable names may have some of those names hidden by non-enumerable receiver properties. Reusing the receiver's own list in that case would miss inherited keys and lose the shadowing behavior.

### Remembering the parent's empty result

An object's map describes its storage and prototype. A private prototype map belongs to one object and can point to a `PrototypeInfo` record. The record already held a map used by `Object.create` and an unused tagged field. The new code names that field `noEnumerableNames` and stores either `undefined` or `true`. It stores no property values and retains no lists. `EnsurePrototypeInfo` in `apps/js/runtime/maps.rtq:609–627` handles the record allocation for both users. The heap layout is unchanged.

`EmptyEnumerableParent` in `apps/js/runtime/keys.rtq:180–195` accepts a terminal object parent. Its decision is equivalent to the following pseudocode.

```text
plain = parent has zero element capacity and no virtual string indices
if plain and the parent's private record proves no enumerable names
    return true

if the parent's own enumerable string list has a key
    return false
if plain and marking this parent yields a private prototype map
    remember no enumerable names in its record
return true
```

Every reuse checks that the chain ends at the same depth. A different immediate parent supplies its own record. A root map cannot receive a private record. Marking the global object can succeed without creating a private map, so the fill checks both conditions. If the list was empty but the proof cannot be stored, that observation still suffices for this invocation.

The invalidation contract is local to the prototype. Every named shape change on a marked object already passes through `ShapeChanged` in `apps/js/runtime/ics.rtq:72–81`. It now clears the stored fact while retaining the existing inline-cache epoch update. This hook is shared even in builds that do not select the SSR helper. The table summarizes why a previous empty result cannot hide an inherited key.

| Change | Handling in the runtime |
|---|---|
| Add a named property | `AddDataProperty` in `maps.rtq:476` and `DictionaryAdd` in `objects.rtq:210` notify the shape hook. Prototype maps cannot use an ordinary cached store transition, see `ics.rtq:450` onwards. |
| Make a hidden name enumerable | `SetDictionaryDetails` in `objects.rtq:371` notifies the hook even when the dictionary address is unchanged. Fast properties normalize through `maps.rtq:553` before dictionary reconfiguration. |
| Delete a name | The named delete path in `objects.rtq:792` notifies the hook before modifying the map or dictionary. |
| Replace a prototype | `objectlib.rtq:119` notifies the hook. The terminal-parent test also runs on every enumeration. |
| Add an integer index | `elements.rtq:40` reads the backing store length. Either a fast indexed store or a number dictionary makes this nonzero. Even after deletion the guard can conservatively decline reuse. |
| Wrap a string | `WrappedString` in `elements.rtq:203` recognizes the character indices even with an empty element store. |
| Replace a value without changing attributes | This leaves the set of names unchanged. The later property read still loads the current value. |

### Collecting the receiver's names

The supported fast case at `keys.rtq:199–218` is a receiver with descriptor-backed properties, zero element capacity and no wrapped string. A descriptor records a name, attributes and storage information. The descriptor array already has the needed order. The helper allocates a packed tagged array with capacity equal to the descriptor count. It writes each enumerable non-symbol key once, then sets the logical length to the number written. Filtering can only reduce the required capacity. Unused slots contain the normal hole value from `AllocateJSArray` in `elements.rtq:662`. No JavaScript or further allocation intervenes between writing the first slot and publishing the length.

Receivers with indexed storage, virtual string indices or dictionary properties still use `OwnPropertyKeys`. The narrow loop repeats the string and enumerability tests of that general function because it can write directly into a known-capacity result. The general function also handles sorting, multiple filter combinations, separate symbol order and arbitrary list growth. The fast path shares the existing descriptor accessors, array allocator and key iteration protocol.

The existing `ForInNext` can skip names deleted after the snapshot. The optimization never evaluates a getter to discover a key. A property access in the body still observes changes made by previous iterations. The test in `apps/js/test/ssr-enumeration.test.ts` compares the native result to Node, including visibility changes made with `Object.defineProperty`, a newly inherited numeric key and a chain that grows after an empty check.

## Reproduction

Use the worktree root on Linux x86-64. The scripts follow JS-023 and JS-040, including the machine-local path of Node 22.23.5. Perf 6.8.12 needs access to user-space cycles. Valgrind is 3.22.0. Generated inputs, native binaries, assembly and raw profiles stay in ignored directories. The small TSV files in `sources` keep self counts, sampled periods, calls and inclusive instruction counts. No native addresses are reused across builds.

The baseline and changed revisions are `17a29ec` and `25c3b40`. The first has the same compiler as `d8466cc`. The baseline timing request was made while preparing `17a29ec`, so the generated report identifies `799cca3+`. For the two captures use the same input and training files. The JS-023 files used here have the following SHA-256 digests.

| File in JS-023 scripts/pinned | Digest |
|---|---|
| react-ssr200.js | `2b6d04a91f0c3422f1533efad21cd010a36b888c1ec39f38cfe97cd6ef17e116` |
| react-ssr.json | `598264e851729f7b14f8c3ff595fb940cffea9eff1814a7d8ac374b5d3488eb3` |

In a fresh checkout, prepare the ignored JS-023 inputs once with the original generator. It uses the benchmark's workload definition and the pinned ladder packages. The profile recorder runs the training configuration. The server rebuilds the training profile independently for each timing request.

```sh
Q=ttmp/2026/12/12/CTK-JS-041--profile-and-optimize-the-guarded-react-ssr-renderer
J=ttmp/2026/12/12/CTK-JS-040--exception-aware-specialization-in-tjs
old=$(realpath ttmp/2026/12/11/CTK-JS-023--*/scripts)
if ! test -f "$old/pinned/react-ssr.json" || ! test -f "$old/pinned/react-ssr200.js"; then
  mkdir -p "$old/pinned"
  batch env CTK_THIRD_PARTY="$old/pinned" TMPDIR="$old/pinned" \
    CTK_JS_NODE=/home/manuel/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node \
    node --conditions=ctk-source --stack-size=4000 --max-old-space-size=8192 \
    "$old/01-input.ts" "$old/pinned" react-ssr
fi

# On the baseline revision
batch bash "$Q/scripts/01-profile.sh" before
batch bash "$Q/scripts/03-timing.sh" js041-before

# On the implementation revision
node --conditions=ctk-source apps/js/src/cli.ts rtq check
batch bash "$J/scripts/02-test.sh" --test-name-pattern='SSR enumeration rechecks' apps/js/test/ssr-enumeration.test.ts
batch bash "$Q/scripts/01-profile.sh" after
batch bash "$Q/scripts/03-timing.sh" js041-after
```

Use fresh labels for new timing requests. The labels `before` and `after` only select output paths. Use the indicated compiler revision to select behavior. `03-timing.sh` temporarily applies the JS-040 benchmark patch to register the guarded configuration. It reverses the patch on exit. Neither the profile driver nor the timing driver contains a copy of the old enumeration algorithm.

## Dynamic evidence

The two binaries both selected one guarded string chain, three balanced dispatch regions, fourteen indexed reads, one character scan and one output plan. The output under both profilers was `51078 891038458` in both builds, equal to Node. The post-change capture contained 2,822 samples. Neither `SortedDictionaryEntries` nor `OwnPropertyKeys` appeared in those samples. The instruction profile shows that both still executed.

| Event across 200 renders | Before | After |
|---|---:|---:|
| Calls to the selected enumerator | 613,200 | 613,200 |
| General own-key queries from the enumerator and its helpers | 1,226,400 | 1 |
| All dictionary sorts | 613,200 | 1 |
| All calls to the JS array allocator | 2,989,905 | 1,150,307 |
| Backing storage growth calls | 698,817 | 85,617 |
| Checks of current key presence in ForInNext | 1,093,800 | 1,093,800 |
| Garbage collections | 159 | 120 |
| Inclusive instructions entering SSREnumerate | 1,265,741,400 | 259,557,496 |
| Inclusive instructions entering CollectGarbage | 1,059,229,263 | 761,241,394 |
| Whole-process instructions | 11,331,583,623 | 10,027,323,016 |

Look at `sources/after.edges.tsv`. All 613,200 entries reach the terminal-parent check. It builds a general list and calls `EnsurePrototypeInfo` once. The other 613,199 visits reuse the successful proof. All 613,200 receiver snapshots call `AllocateJSArray` directly. There is no edge from `OwnEnumerationKeys` to `OwnPropertyKeys` in the executed graph. The receiver cannot therefore have needed dictionary sorting. The six unrelated general own-key queries retain their previous counts and inclusive instruction totals. This separates the parent from the receiver without relying on the equality of two baseline counts.

The selected enumerator used 79.49% fewer inclusive instructions. The whole process used 11.51% fewer. Reduced allocation also changed when the collector ran. The collector's inclusive cost fell by 297,987,869 instructions. Its work is charged to the operation that requests an allocation at that instant, so the collector and enumerator totals should not be added as independent savings. The two shortcuts were measured together. This experiment does not isolate their individual elapsed-time contributions.

## Measured execution and compilation

Both scheduler requests ran the same 200-render workload on CPU 15 of `uu`, an x86-64 Ryzen 9 3950X. Each compiled its own profiled build using two training renders of 50 rows each with seed 54321. The measured seed was 12345. Both use Node 22.23.5 with V8 12.4.254.21. The clock range across the three rounds per request was 3794–3797 MHz. The other reserved CPUs were idle. No profiler ran on the timed process.

| Request | CTK process median | CTK adjusted | Node process median | Node adjusted | CTK / Node adjusted |
|---|---:|---:|---:|---:|---:|
| r4714, original guarded build | 1,108.801 ms | 1,105.880 ms | 342.328 ms | 307.778 ms | 3.593× |
| r4717, new enumeration | 982.330 ms | 979.089 ms | 347.140 ms | 311.094 ms | 3.147× |

The project's adjusted measurement in `tools/bench-js/render.ts:32–45` takes the median of Node's internal run time and the median wall time of the native process. It subtracts each build's corresponding measurement for the empty startup program. CTK used **126.790 ms less per 200 renders**, a reduction of **11.47%**. The per-render average within those runs fell from 5.529 to 4.895 ms. The native process samples including startup ranged from 1,108.649 to 1,109.249 ms before and from 981.220 to 983.076 ms after. Both comparisons passed the output checks. The result is specific to this program, selected options and host. Three rounds in separate requests do not establish performance on other programs or hardware.

The recorded CTK compilation took 34.356 seconds before and 34.192 seconds after. There was one build per request, too little evidence for a compile-time improvement. The shared object grew by 248 bytes, from 2,901,296 to 2,901,544. The raw samples, stage times and clock observations are in [the timing directory](../sources/timing/).

## Remaining costs

After the change, the largest self-cycle shares are `retryNode` (5.72%), `renderElement` (5.06%), `flushSubtree` (5.02%) and `GetProperty` (4.75%). Compare the self-instruction counts before interpreting the percentages. For example, `GetProperty` still executes 426,285,338 instructions in both profiles. Its share rises as the denominator shrinks.

**Investigate repeated property-load misses next.** An inline cache records how to perform a previously observed access. A miss enters a runtime helper to look up the value and try to install an entry. In both runs there were 1,595,863 calls to `LoadICMiss`, exactly as many outgoing calls to `GetProperty` and as many to `UpdateLoadIC`. Incoming miss edges account for 912,449,035 inclusive instructions, about 9.1% of the new process count before any correction for nested calls. This is a cost to investigate, not an estimate of recoverable time.

Two callers account for 893,809 misses. Both have a loop using `hasOwnProperty.call` in the pinned bundle at lines 342 and 1346. The training profile records a load of `call` in slot 4 of `exports.createElement` and slot 7 of `pushStartGenericElement`. The receiver map is `m108`, with the property held by `Function.prototype`. A possible explanation is the restriction in `apps/js/runtime/ics.rtq:197–205,249–253`. A dictionary receiver's map alone cannot identify its own keys, so the updater declines to cache inherited loads along that path. Function-level edges do not distinguish the individual loads. Before changing the inline cache, join each machine call to its original bytecode offset and confirm the actual receiver and reason an entry is declined. A change here would need to handle replacement of the inherited method or a new shadowing property.

## Later

- Attribute the remaining load misses by bytecode site with the existing native call mapping before choosing another optimization.
- Measure a different application before considering default selection of the optional enumeration policy.
- Leave broader integration and multi-architecture qualification to the coordinator. The local validation here covers the RTQ check, one checked native differential and React SSR on x86-64.
