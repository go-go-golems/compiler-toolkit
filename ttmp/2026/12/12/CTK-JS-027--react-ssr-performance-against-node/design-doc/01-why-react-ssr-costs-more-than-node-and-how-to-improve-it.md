---
Title: Why React SSR costs more than Node and how to improve it
Ticket: CTK-JS-027
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/runtime/keys.rtq
      Note: Enumeration and property ordering
    - Path: repo://apps/js/src/ics.ts
      Note: Element checks
    - Path: repo://apps/js/src/whole.ts
      Note: Profile selection and lowering
    - Path: repo://ttmp/2026/12/11/CTK-JS-023--v8-comparison-for-react-ssr-and-acorn/sources/timing/js023-map-checks.csv
      Note: Three-round timing baseline
    - Path: repo://ttmp/2026/12/12/CTK-JS-027--react-ssr-performance-against-node/sources/costs.tsv
      Note: Paired Callgrind counts
    - Path: repo://ttmp/2026/12/12/CTK-JS-027--react-ssr-performance-against-node/sources/graphs.txt
      Note: TurboFan and tjs site evidence
ExternalSources: []
Summary: Two joined TurboFan graphs and two experiments explain the cost of React property loops.
LastUpdated: 2026-12-12T11:35:00.222960233-05:00
WhatFor: ""
WhenToUse: ""
---

# Why React SSR costs more than Node and how to improve it

## The first change to make

The JavaScript compiler in this repository builds a native program ahead of time. On the same product page that program originally took **5.85 times as long as Node**. After the filter change it takes **4.77 times as long**. The strongest measured opportunity is in the runtime routine that lists property names for JavaScript's `for…in` loop.

JavaScript can look up a missing property on another object, its **prototype**. Following those links until null gives the prototype chain. An **enumerable** property is eligible to appear in the loop. A hidden property can still prevent a deeper property with the same name from appearing. This is called shadowing.

When React serializes a table row, it loops over the row's properties. Our runtime repeatedly sorts the names of methods on Object.prototype, builds temporary arrays, checks those names against properties it has already seen and then discards the methods because they are hidden from enumeration. This work happens again for the next element. React also loops over the configuration when it creates the element, before any HTML is written.

**Start by omitting non-enumerable keys on the last object in the prototype chain.** An isolated implementation reduced the native instruction count by **20.94%**. The existing collector of property names already supports this filter. A second experiment that avoided inappropriate array speculation at string-key reads saved just **0.34%**. Both produced the same output as Node.

There is a larger design question after that small change. At two hot sites V8 uses the loop's knowledge of *which field the current key names*. Our compiler passes a string from the loop to a separate lookup. It also performs general JavaScript equality checks and dispatches calls where V8 can compare interned names directly and append to arrays inline. We will follow one row, read both compilers' graphs, account for the measured work and design the first patch.

This investigation uses repository revision `375dd14`. Both experiments ran in private compiler copies under this ticket. The production runtime now includes experiment A in ForInEnumerate. The extended forin corpus case matched Node on the native backend. The figures above describe the original experiments.

### What the timing includes

Server-side rendering (SSR) runs React components on the server to produce HTML. This workload involves no browser layout, network fetch or hydration. A production React bundle builds a fixed collection of products and calls `renderToString` 200 times. Each call renders the same 200 products. The driver hashes only the last HTML string. A correct run prints `51078 891038458`, its length and an FNV-1a hash of the code units.

The baseline is timing request r4695 on uu, an AMD Ryzen 9 3950X, at compiler commit `113a75d`. The next commit added the timing documents. Both engines ran the same workload for three rounds. Every output check passed.

| Time for 200 renders | Node 22.23.5 | Native PGO |
|---|---:|---:|
| Process median | 343.79 ms | 2,012.15 ms |
| Startup-adjusted median | 310 ms | 2,009 ms |
| Process minimum | 343.29 ms | 2,008.42 ms |
| Process maximum | 356.72 ms | 2,012.24 ms |

PGO means profile-guided optimization. Our native compiler uses observations from a separate training run. Its build took 32.93 seconds outside the timed process. Node's V8 engine observes and optimizes while running. The ratio of process medians is **5.8528**. The benchmark's separate startup-adjusted calculation gives **6.48**. Startup is cheaper for our native program, so it cannot explain the gap.

Read `tools/bench-js/js.ts:106,197,347,416` for sizes, training, build and execution. In the sibling ticket `ttmp/2026/12/11/CTK-JS-023--v8-comparison-for-react-ssr-and-acorn`, hereafter **023**, see `sources/timing/js023-map-checks.csv:6–7` and the matching Markdown report. Other `sources/` paths in this guide are relative to CTK-JS-027.

Timing request r4699 measured the production change at `d7af2a9` on uu using the same three-round protocol. Native PGO fell to **1,639.68 ms** (1,637.50–1,641.91 ms), an **18.51%** reduction in elapsed time. Node measured **343.81 ms** (341.96–349.51 ms). All outputs matched. The change applies to JavaScript for-in enumeration in the shared runtime. Only the workload uses React. See the [timing report](../sources/timing/js027-forin.md) and [CSV](../sources/timing/js027-forin.csv).

### Three kinds of evidence

- **Elapsed time** measures the user-visible gap. It includes effects such as memory latency and stalls.
- **Callgrind Ir** counts executed native instructions. Our experiments use six renders at full page size plus startup and one hash. This makes an expensive instruction trace practical. The hash weighs more heavily than in 200 renders. Repeated string instructions can magnify the apparent cost of memory fills.
- **Compiler graphs** describe selected operations. They include cold paths and duplicated loop bodies. A node count cannot tell you how often a path executed. Check a bailout counter or a measured call edge.

These measurements answer different questions. Subtracting a percentage of V8 samples from a percentage of our instructions would be meaningless. The measured instruction reduction identifies a substantial avoidable cost. It does not assign all 1,668 ms of the process gap to individual causes.

## Follow a row from JavaScript to HTML

Start with `tools/bench-js/programs/react-ssr.driver.js:4–33`. The name `h` is an alias for `React.createElement`. It creates a description of an element, including its type and properties, called **props**. The renderer later interprets that description. For a component it runs the component function. For an HTML element it serializes a tag and processes its children.

~~~text
Page(items)
  |
  +-- Row(item)                     once per product
       |
       +-- createElement("tr", config, children...)
       |     copy config keys into fresh props
       |     put child elements in props.children
       |
       +-- renderer visits the resulting tree
             |
             +-- select tag handling
             +-- enumerate props
             |     children  -> tree traversal
             |     className -> class attribute
             |     data-id   -> data attribute
             +-- append HTML fragments to the output
~~~

For product 7 the row has `data-id` equal to the number 7 and `className` equal to the string `"odd"`. The driver also builds a link with `href` equal to `"/p/7"`, a Price component with an inline style and a Tags component. Text and attribute values include characters that need escaping.

This abridged JavaScript preserves the important reads in two loops. It omits validation, some reserved props, escaping and tag-specific rules. The bundled source is `023/scripts/pinned/react-ssr200.js:338–354,1342–1363,5591–5602`. The reproduction section explains how to regenerate it.

~~~js
// Element creation
for (const key in config) {
  if (hasOwnProperty.call(config, key) && key !== "key")
    props[key] = config[key]
}

// HTML serialization
for (const key in props) {
  if (!hasOwnProperty.call(props, key)) continue
  const value = props[key]
  if (value == null) continue
  if (key === "children") children = value
  else pushAttribute(target, key, value)
}
~~~

The loop can enumerate inherited names. The subsequent ownership test rejects them. The compiler cannot assume it can remove the prototype walk just because this body contains an ownership test. That test is a JavaScript call, and its identity and effects matter. The first proposed change instead exploits a fact about the last object in any chain.

## How the engines see the same code

A bytecode is a compact instruction such as “read a property using the key in this register”. The benchmark uses the pinned V8 bytecode format for training and compilation. We can therefore relate V8 instructions to operations generated by the toolkit. The repository also has its own source front end. Use `--v8` on the CLI when reproducing this investigation.

~~~text
                    bundled JavaScript
                           |
               Node 22.23.5 / V8 bytecode
                   /                    \
         live execution              captured listing
               |                           |
       feedback by slot             import + translate
               |                           |
        TurboFan graph           ign operations + profile
               |                           |
         machine code             speculative tjs + exits
                                           |
                                 mid + runtime builtins
                                           |
                                  x86-64 shared object
                                           |
                                   native WASI host
~~~

The host loads the native shared object and provides system services such as output through the WASI interface. The executable measured here runs x86-64 code. The two sides of the diagram share the input and bytecode format, while their feedback and optimizers are separate.

An **intermediate representation** (IR) records operations and how their results flow to other operations. Here `ign` represents the imported bytecodes. The training interpreter executes this representation and records receiver shapes, key kinds, results and call targets in feedback slots. Each slot belongs to one function. Slot 11 in two functions has no shared identity.

The `tjs` representation makes assumptions explicit. A **guard** checks an assumption before using it. A failed guard can trigger a **bailout** that reconstructs the values needed to continue in generic code at a recorded bytecode location. This preserves correctness when training was incomplete. It can also make an unsuitable specialization expensive on every invocation. The lower-level `mid` representation expresses machine operations, calls and control flow. Many operations call builtins written in the project's typed runtime language in `apps/js/runtime/*.rtq`. These builtins are compiled into the native program too.

### Where to inspect the implementation

Paths below are relative to `apps/js/` unless specified otherwise.

- `src/capture.ts:64` and `src/program.ts:212` expose `capture(file)` and `importProgram(listing, source)`. Inspect these if a bytecode digest differs.
- `src/translate.ts:276–287,377` maps imported instructions into ign. `src/ir.ts:315–334` defines the interpreter behavior for enumeration.
- `src/profile.ts:116–123,870` describes key evidence and `recordProfile(module, opts)`. Training uses two renders of 50 rows with seed 54321. The measured page uses seed 12345.
- `src/whole.ts:130,1273` exposes `speculateWhole(module, opts)` and `compileWhole(module, opts)`. Inspect the former for tjs and the latter for lowering, runtime integration and bailout counters.
- `src/engines.ts:69,91` implements `buildNative(program, so, opts)` and `runWhole(program, engine, opts)`. For an experiment keep source, profile and host fixed while changing one compiler choice.

### How an object stores a property

A **map** describes an object's shape, including its prototype and field layout. Objects with the same fast layout can hold different values. A **descriptor** records a property's name, attributes and location. An ordinary fast field can live in the object or in a separate properties store. A dictionary-mode object has a name-to-entry table. Integer-indexed elements have a separate backing store. Read `runtime/base.rtq:14–61` and `runtime/objects.rtq:322–355`.

~~~text
row props                       prototype
+-----------------------+       +-----------------------+
| map ------------------+------>| Object.prototype      |
| data-id   = 7         |       | constructor    hidden |
| className = "odd"     |       | toString       hidden |
| children  = array     |       | ...four more   hidden |
+-----------------------+       | prototype      null   |
                                +-----------------------+
~~~

The diagram shows logical properties. The map points to the prototype. The six built-in names are non-enumerable because `src/builtins.ts:42–45,207–218` sets the attribute `dontEnum`. They remain readable. A method like `obj.toString` can be accessible yet absent from a loop over `obj`.

An **inline cache** records cases seen by an access so a later access can check a shape and reuse a known operation. A monomorphic site has one observed case, a polymorphic site several, and a megamorphic site has exceeded the useful case list. The engines record their own observations. These labels alone cannot tell you what the compiler ultimately did.

## Read the trace from the loop header to the field

The ticket's `01-trace.sh` asks trace-repl to capture V8 as variant `v` and the toolkit compiler as `c`. It selects one function per TurboFan capture. TurboFan is V8's optimizing compiler. The two variants share a source program. We join operations by function name, bytecode digest and offset. In `pushStartGenericElement#32006b0b1007@66`, 66 is the bytecode offset. The number in brackets in `GetKeyedProperty a1, [11]` selects the feedback slot. It is neither a property offset nor the loop index.

The query in `023/scripts/08-sites.js` uses `a.variant("v").function(args.fn)`, then `sites().select("key","text","slot","feedback")`. For each of `tjs`, `mid` and `turbofan` it selects the last recorded stage and joins node `site.key` to the bytecode. A missing attribution does not prove elimination. Script 09 also follows value inputs in the raw V8 graph. The following observations concern the last recorded graph phase, `V8.TFEarlyOptimization`. They do not count instructions in the final assembly.

### Loop A, writing an opening tag

Use `sources/graphs.txt:1–14` alongside the first loop below. All offsets belong to `pushStartGenericElement`.

~~~text
28  enumerate props
30  prepare loop state and length
35  compare index with length  <---------------+
40  fetch next name                            |
51  load call property                         |
56  invoke ownership test                      |
66  read props[name]                           |
75  compare name with "children"                |
85  compare with "dangerouslySetInnerHTML"      |
    handle value                               |
123 increment index ---------------------------+
~~~

The diagram omits branches that skip a deleted key, a failed ownership test or a null value. Those branches matter for correct execution.

**Preparation.** At 28 V8 still has a Call. At 30 and 40 the feedback reads `ForIn:EnumCacheKeysAndIndices`. An enumeration cache associates ordered property names with information about where the values live. The graph checks a map and reads fields at preparation. The loop condition becomes an unsigned integer comparison and the step becomes an integer add. Our `for_in_keys`, `for_in_length` and `for_in_next` become runtime calls. Our condition and step are generic comparison and increment operations (`src/whole.ts:904–908`).

**Reading a value.** At 66 V8 reports `LoadKeyed MEGAMORPHIC`. This seems unpromising until you examine the graph. Node 226 receives the props parameter and an index supplied by node 548, which converts the signed value loaded by node 225. There is a second copy at node 466. Both are `LoadFieldByIndex`. The loop supplies information unavailable to a standalone keyed load.

~~~text
V8 graph, one copy                  toolkit
------------------                  -------
LoadElement 225                     ForInNext
       |                                 |
signed index conversion 548         string key
       |                                 |
       +-- node 3, Parameter[2]     integer key guard
       |                                 |
LoadFieldByIndex 226                bailout -> JSGetKeyed
~~~

Take the example key `"className"`. During training our slot 11 recorded 1,142 loads, all with string keys. The four receiver paths occurred 538, 300, 300 and 4 times. They include a children-only object, our row and the styled span (`sources/training.txt:10–14`). The compiler has evidence that this is a name. Nevertheless the following path selects a numeric element operation.

1. `accessPlan` accepts a trained, non-megamorphic keyed access at `src/whole.ts:327–343`. It does not use the key kinds here.
2. Lines 941–951 treat the absence of observed holes or out-of-bounds accesses as sufficient to attach a bailout state. A hole is an absent element in an otherwise allocated backing array. A string property lookup rarely supplies evidence about array bounds.
3. `lowerKeyedLoad` calls `elementsOf` at `src/ics.ts:339–355,372–382`. Unless the key is already an unboxed integer, the first check requires a Smi, a small integer encoded directly in a tagged value. A string fails before the element store is inspected.
4. `src/whole.ts:1967–1978` supplies the miss action. With a bailout state it leaves specialized execution. The generic path can use `JSGetKeyed` (`runtime/js.rtq:53–59`), which recognizes indices and otherwise converts the key to a name and performs property lookup.

There are 1,455 exits at this one instruction per render. Six renders make 8,730 calls to the enumerator and 13,542 calls to JSGetKeyed from this function (`sources/exits.txt:10` and `costs.tsv:57–58,63`). One failed check can put the rest of an invocation into generic code. There is no reason to expect an exit per property.

**Comparisons and appends.** At 75 and 85 V8 records internalized strings. Internalization gives equal strings one canonical identity, so comparing their machine words suffices. The graph uses `Word64Equal`. Our tjs has `generic_compare`. At 13, 138 and 179 the V8 graph includes `MaybeGrowFastElements` and `StoreElement`, the work of appending to the target array. Our sites retain `call_js`. There are 40,996 calls to CallFunction from this body in six renders, across all call sites. The count cannot isolate push alone.

### Loop B, constructing an element

The copy loop in `exports.createElement#2cf627f96817` gives an independent check on this explanation. Read `sources/graphs.txt:15–26` and `sources/exports.createElement.json`.

- At 38 and 48 V8 again has keys and indices. At 77, 88 and 99 its tests against reserved names become word comparisons.
- At 107 the read of `config[propName]` again shows megamorphic keyed feedback and a field load by index. Here *our own* training also classified the load as megamorphic after 1,006 observations (`sources/training.txt:4`). The compiler sends it directly to a runtime call. The specialized element bailout observed in loop A is absent from this read.
- At 111 the destination store remains a Call in V8. Knowing the source field does not determine the transition needed to create a property on a different object. This is a reason to design the read optimization separately from stores.
- The second loop over default props at 224 has no comparable feedback. A source-level count of loops would exaggerate what ran.

The important common feature is that both loops enumerate an object and then read from *that same object with that exact key*. It explains how V8 can bypass generic lookup even when the ordinary load feedback cannot select a small list of maps.

### Other exits with different causes

The one-render counter in `sources/exits.txt:1–14` totals 2,864. Of these 2,257 are keyed loads. The causes differ even within that group.

- `pushStyleAttribute@64` exits 200 times reading `style[styleName]`. Slot 9 trained on string keys (`training.txt:15`). This resembles loop A.
- `pushAttribute@1242` exits 400 times. The source at bundle line 1177 indexes the attribute name to detect an event-handler prefix. Slots 80 and 83 have small integer keys on **string receivers** (`training.txt:8–9`). Even when the key passes, `elementsOf` requires a JSObject. A primitive string needs character access. The attribute and style TurboFan archives failed JSON decoding. The CTK stage records and training data establish these two cases on our side only.
- `Row@88`, `exports.createElement@26` and `escapeTextForBrowser@23` each account for 200 string-add exits. In Row, `"/p/" + p.id` has a string result and a numeric input. `stringAddSite` accepts the result distribution (`src/whole.ts:379–383`), but `lowerStringAdd` expects two strings (`src/ics.ts:671–685`). The caller at `src/whole.ts:1923–1926` chooses bailout for the speculative miss. The older joined `023/sources/Row.json` shows NumberToString and StringConcat at 88. In our fresh createElement graph offset 26 still has a Call. A specialization observed for Row cannot be assumed everywhere.

V8 also exits optimized code. The separate Node trace in `023/sources/react-ssr200.trace.txt` records optimization, a “not a Smi” exit at offset 13 of pushStartGenericElement, and reoptimization at original lines 37, 70 and 99. That event is at the earlier append site. It provides no evidence of recurring failure at 66.

## Account for the native work

A **self** count belongs to instructions in a function. An **inclusive edge** includes work in descendants while executing a particular call. When the enumerator allocates an array and that allocation triggers collection, the same collection can appear in several inclusive totals. Never sum self and inclusive rows as if they were independent savings.

The baseline is the current six-render binary used in 023's map-check follow-up. The old 023 first report measured a different collector. Use `sources/costs.tsv:1–44` here. In 688.44 million instructions the following stand out.

| Self work | Millions of Ir |
|---|---:|
| GenericStrictEqual | 68.40 |
| ForInEnumerate | 43.09 |
| StringEqual | 36.63 |
| AddElement | 29.48 |
| FastElementStore | 24.13 |
| SortedDictionaryEntries | 20.97 |
| GrowFastElements | 20.74 |
| StringAdd and Flatten together | 2.32 |
| FillMapCell | 0.052 |

A map cell stores a previously validated receiver shape and associated assumptions. FillMapCell checks them on a miss. This was expensive for Acorn in 023. There were only 87 fills here. The visible cost of array growth could arise from output fragments, React's children arrays or the runtime's own temporary lists. Caller data and a controlled change distinguish these explanations.

The separate Node sample profile in `023/sources/react-ssr200.prof.txt:1,11–24,30,34,111` gives a useful check. Of 992 ticks, 51 landed in pushStartInstance, 40 each in retryNode and renderElement, seven in the ForInEnumerate builtin and nine in StrictEqual_Baseline. There were 212 unaccounted ticks. Inlined operations appear in their callers. Seven samples in a builtin are not a measurement of all V8 enumeration work. The joined graphs explain where some of that work went.

### Which calls produced those lists?

| Caller of ForInEnumerate | Calls | Inclusive M Ir |
|---|---:|---:|
| pushStartGenericElement | 8,730 | 105.91 |
| exports.createElement | 7,254 | 85.71 |
| pushStyleAttribute | 1,200 | 13.46 |
| pushStartInstance | 1,200 | 20.81 |
| pushStartSingletonElement | 12 | 0.12 |
| Total | 18,396 | 226.01 |

These five incoming edges cover 32.83% of the six-render process (`costs.tsv:63–77,83`). ForInEnumerate invokes OwnPropertyKeys 36,792 times, twice per enumeration on average. The latter invokes SortedDictionaryEntries 18,396 times. To understand why, follow the construction of one list in `runtime/keys.rtq:178–206`.

~~~text
result = empty list
visited = empty list
for holder from receiver through its prototypes:
    own = collect string keys, including hidden keys
    for name in own:
        if first holder or name absent from visited:
            append name to visited
            if name exists and is enumerable:
                append name to result
return result
~~~

A **holder** is the object currently being examined. For the row props the first holder contributes three names. The next holder is Object.prototype. Each of its six built-in names is copied into an own-key array, tested against visited, appended to visited if new, and finally rejected by the attribute check. The chain ends. Those hidden names have no further opportunity to hide a property.

The membership test is a linear search. `ListHasKey` at `runtime/keys.rtq:163–174` walks the visited array and, if identities differ, can ask StringEqual to compare two strings. A new hidden name can therefore cost more than a single comparison, particularly as visited grows.

The sorting work happens earlier. `SortedDictionaryEntries` scans live entries to determine the result size and processes them in rank order using insertion sort (`keys.rtq:23–63`). `OwnPropertyKeys` handles indexed keys first and named descriptors or dictionary entries second (lines 88–150). The sorter returns a FixedArray of entry numbers. The own-key, visited and result lists are growable JavaScript arrays. `ListPush` calls `AddElement` and can grow its backing store (`runtime/elements.rtq:127,151,373`). Array operations in a profiler are therefore not necessarily explicit JavaScript `push` calls.

Finally `ForInNext` rechecks that the property still exists (`keys.rtq:214–220`). If the body deleted it, iteration can skip it. The list is a snapshot of names, not a frozen copy of values.

## Two experiments on the same page

I kept the existing full-size input, the training profile, the native builder and Callgrind command fixed. Each variant starts from a clean copy of the original compiler sources and runtime. Script 04 changes only the key filter. Script 07 changes only access planning. Each result compares to the same baseline. The variants were never combined.

| Six renders, one hash | Instructions | Reduction |
|---|---:|---:|
| Native baseline | 688,444,906 | — |
| Filter final holder | 544,265,383 | 20.94% |
| Generic string-key reads | 686,138,549 | 0.34% |

### Experiment A. Filter before building the temporary arrays

The runtime already accepts `KeysEnumerableOnly()`. I combined it with `KeysStrings()` only when `PrototypeOf(h) == NullConstant()`. This lets the dictionary collector reject hidden names during its initial scan. It also applies the existing enumerable filter to indexed dictionary entries and fast descriptors. The change deliberately leaves the visited list, the final attribute check and the deletion check intact.

The six hidden names give a quantitative prediction. Removing them from each final own-key list should remove 6 × 18,396 = **110,376** appends. The corresponding six additions to visited should disappear as well. If both predictions hold, AddElement should receive 220,752 fewer calls.

| Call edge | Baseline | Experiment A |
|---|---:|---:|
| OwnPropertyKeys to AddElement | 143,199 | 32,823 |
| ForInEnumerate to AddElement | 176,004 | 65,628 |
| ForInEnumerate to StringEqual | 472,824 | 0 |
| All AddElement calls | 407,065 | 186,313 |
| All collections | 8 | 6 |

Both differences are exactly 110,376 (`sources/costs.tsv:45–54,81–90`). Even after the change we still entered the dictionary sorter 18,396 times. It had fewer keys to sort. The inclusive enumeration edges fell from 226.01 to 99.20 million instructions. The total saving of 144.18 million also includes effects outside these edges, including changes in when collection ran. The difference between the totals cannot be assigned entirely to garbage collection.

This is stronger evidence than a ranking of expensive helpers. A single change predicted two distinct call-count deltas, produced both, preserved the checksum and removed about a fifth of the instructions. It establishes a useful first patch without needing to reproduce V8's entire enumeration cache.

### Experiment B. Stop predicting an array for a string name

For reads whose recorded key kinds were exactly `["string"]`, I made `accessPlan` return null. The existing generic path then emits a call to JSGetKeyed. This is an intentionally narrow diagnostic. It does not cover a numeric key on a string, a mixed key site, or stores.

The hypothesis was that keeping execution in the current region would recover much of the lost work. The result was modest. JSGetKeyed remained at 36,384 calls, ForInEnumerate at 18,396 and CallFunction at 247,432. The whole-program saving was 2,306,357 instructions (`sources/keyed.tsv`). This experiment did not measure a new exit census. It tests the value of changing the compiler choice, not the number of downstream guards the change would reach.

Why not just change the miss callback to call JavaScript and return? The load elimination pass remembers earlier field values and shape checks. In `src/maps.ts:109–122` it treats a guarded keyed access as neutral because a miss leaves the region. A generic lookup might call a getter that mutates the object. Returning along the old success edge could reuse stale facts. The experiment uses the existing runtime-call path, which exposes effects to the optimizer. A permanent implementation must respect that distinction.

## Implementation guide for the first patch

### Contract and proof

The supported domain is the existing `ForInEnumerate` input domain in this runtime, including ordinary fast and dictionary objects, indexed properties, strings handled by the current wrapper path, and the existing null and undefined behavior. The change concerns how it builds the key snapshot. It does not change the order of visible names, the prototype traversal, the handling of symbols, or checks made while consuming the snapshot.

Consider a chain with three holders. Assume names are shown in the order in which each holder would contribute them.

~~~text
leaf     own = 5
  |
middle   x = 4             non-enumerable
  |
tail     3 = "index"       enumerable
         x = 1             enumerable
         secret = 2        non-enumerable
         visible = 3       enumerable
  |
 null

Visited before tail       own, x
Tail after filtering      3, x, visible
Loop output               own, 3, visible
~~~

The hidden x in the middle must be remembered. Dropping it would incorrectly expose the inherited x. The hidden secret in the tail cannot be emitted and cannot suppress a deeper property because no holder follows it. The same argument covers an object with a null prototype at the very first iteration.

For each removed name, its own contribution to the result was empty. Any suppression of a matching name on a *later* holder was also empty. The existing own-key helper yields each name once, so retaining the other names in their existing order gives the same result. This argument depends on the runtime's ordinary property tables and attribute reads. The optimization may not silently bypass observable enumeration hooks if exotic objects are added later.

### Runtime interfaces to preserve

- `ForInEnumerate(x: Object): JSArray` produces the ordered candidate names. It returns an empty array for null and undefined. Keep the ToObject conversion for other inputs.
- `OwnPropertyKeys(o: JSObject, filter: int32): JSArray` takes a bit mask. KeysStrings selects string names including index strings. KeysEnumerableOnly narrows that selection. Leave KeysSymbols off.
- `OwnPropertyAttributes(o: JSObject, key: Name): int32` reports the current own attributes or a negative value for absence (`runtime/objects.rtq:934`). The caller checks DontEnum before emitting a name.
- `ForInLength(keys: Object): Object` exposes the candidate count. `ForInNext(o, i, keys)` returns the candidate if HasProperty succeeds and undefined otherwise. HasProperty checks the chain (`runtime/objects.rtq:827`). This differs from the later ownership test in React.

### Edit one call site

Open `apps/js/runtime/keys.rtq`. Read the filter constants at 65–74 and the use of `enumerableOnly` in `OwnPropertyKeys` before editing the holder loop at 186–190. The proposed replacement is the code exercised by script 04.

~~~text
let filter: int32 = KeysStrings();
if (PrototypeOf(h) == NullConstant()) {
  filter = filter | KeysEnumerableOnly();
}
const own: JSArray = OwnPropertyKeys(h, filter);
~~~

`PrototypeOf` reads the prototype field of the current holder's map (`runtime/objects.rtq:276–279`). Compute the filter **inside** the loop. A check on the original receiver would miss Object.prototype on nearly every ordinary object. Keep using separate calls to `PrototypeOf` for the test and the existing traversal step. There is no need to carry an extra heap pointer across allocating work.

The implementation keeps the existing arrays and return type. No new runtime field, profile version, toolkit operation or external library is required. No code should recognize React names. A guard specific to Object.prototype would require proving its properties had not changed. Testing for the end of the chain also handles user-created final objects with enumerable names.

### Review the alternatives

- **Filter every holder.** This is one expression shorter but fails the middle-x example. Reject it.
- **Skip the last holder entirely.** It loses 3 and visible in the same example. Filtering is the smaller correct choice.
- **Rewrite dictionary sorting.** This leaves visited-list comparisons, attribute checks and temporary appends in place. Sorting alone has 20.97 million baseline self instructions. Experiment A reaches work in several other helpers.
- **Build a map-level cache first.** It could avoid more work on repeated fast layouts. It also requires ownership, invalidation, collector and mutation rules. Use the measured local change first. Recount before making a new cache part of the runtime representation.

### Test the observable behavior

The new fixture `scripts/10-shadow.js` implements the chain drawn above. `scripts/11-check.sh` compiled it and `apps/js/corpus/forin.js` using the experimental runtime. Both matched Node. The latter covers deletion, additions during iteration, inheritance, null, undefined and string indices. These checks plus the React checksum give evidence for the design. They are not a complete release verdict.

For a production patch, extend the existing for-in coverage registered at `apps/js/test/whole-helpers.ts:29`. The repository stores source, a captured listing and expected stdout together. Regenerate the fixture through the repository corpus workflow if its source changes. Keep the small shadowing example readable. Use the following cases to decide whether the change preserves behavior.

| Case | Observable outcome |
|---|---|
| Middle hidden x shadows tail x | Only own, 3 and visible are emitted in that order |
| Null-prototype receiver with one visible and one hidden name | The visible name remains |
| Final object has both indexed and named keys | Indices retain numeric order before strings |
| Same name on two enumerable holders | It appears once at the nearer position |
| Delete an unvisited property in the body | The existing existence check still skips it |
| Enumerable getter on the last holder | Listing keys alone does not invoke the getter |
| Symbol alongside a visible string | Only the string appears in for-in |

Compare values and order with Node. Do not assert a particular layout, instruction count or graph node ID in a correctness test. The runtime is shared by multiple backends. For the eventual production change use the repository's planned test and checkpoint events for that branch. For speed, rerun the same workload on uu and compare matched Node medians. Keep compilation separate from execution and report any spread. The current analysis did not request another timing run.

## What to implement after the first measurement

### Preserve the relation between a key and its field

V8's graphs suggest a second project if the remaining cost warrants it. The simplest first design is an opportunistic read from a verified descriptor when the key, receiver and loop position agree. Avoid introducing a persistent cache until this cheaper path has been evaluated.

In `src/translate.ts:276–287`, ForInPrepare places the key list in two registers along with its length. Our representation carries names but no field indices. `src/whole.ts:904–908` lowers ForInNext independently of the keyed read. Adding a descriptor hint directly to JSGetKeyed would lose the loop position. Start by recognizing the producer of the key in the existing IR before lowering loses that relationship.

A minimal future specialization could use the loop counter as a **candidate** descriptor number. This works only when the enumerated prefix corresponds to descriptor order. Rather than trusting that property globally, check the actual descriptor name every time. The following pseudocode is a proposal, not an implemented path.

~~~text
at a keyed read whose key came from ForInNext:
    require the same receiver value at the read
    require an ordinary fast JS object
    read its current map
    require loop index within its own descriptors
    descriptor = descriptor at that index
    require descriptor.key identical to current name
    require an own data field, not an accessor
    return the live field through LoadField

on any failed requirement:
    perform the existing generic keyed read once
~~~

A check at loop entry alone is insufficient. Between fetching the name and reading the value, `hasOwnProperty.call` or other JavaScript may mutate the receiver. Re-read its map at the actual access. Never treat a descriptor number as a byte offset. The descriptor details encode field position and representation, and the runtime already reads those. A hidden property, a symbol, an index or an inherited key can break positional correspondence. A name mismatch simply declines the shortcut. Preserve the original name for the fallback.

Implementation boundaries for this proposal are deliberately narrow.

1. Inspect the ign values at 66 and 107. Follow copies and block parameters only where the producer and receiver are unambiguous. Leave ambiguous sites on the existing path.
2. Preserve the index through lowering for eligible reads. If a new builtin is needed, put the guarded read beside JSGetKeyed in `runtime/js.rtq`. Reuse the field tests in `runtime/objects.rtq:332–353`. This serves both config and props reads. No new toolkit abstraction is justified.
3. Treat a helper that can invoke the generic lookup as effectful. Verify the optimizer discards facts invalidated by a getter. If the design instead bails out, preserve the original frame state and guarantee the lookup happens only once.
4. Test replacement, deletion, inherited shadowing, getters with side effects, and a different object read with the same key. Check whether the hot examples actually retain the required value relationship before expanding the design.

The relevant JSGetKeyed edges from the two functions cost 4.51 and 4.00 million instructions inclusive (`costs.tsv:58,61`). That is a modest direct budget. Wider benefits from better optimization across a read remain a hypothesis. A full enum cache would have to save repeated key construction as well to justify its extra complexity.

### Prioritize the remaining work by evidence

**Equality.** GenericStrictEqual still executes 1,053,072 times after experiment A. The two hottest callers in the selected table, pushStartInstance and pushAttribute, make 364,698 and 205,212 calls. Their inclusive costs are 33.48 and 19.02 million instructions. We saw V8 use word comparisons in the two captured property loops. We have not proved that every comparison in the two larger switches has the same operands. Inspect their actual operand kinds first.

A narrowly guarded identity comparison could handle two known internalized strings. Ordinary strings of equal content may have distinct addresses. Numbers include NaN, signed zero and boxed representations. General pointer equality would be wrong. `runtime/generic.rtq:512–542` handles these cases and `runtime/strings.rtq:301–321` already recognizes internalized strings. The opportunity is to avoid general dispatch at proven sites. Optimizing the end of StringEqual cannot remove the initial call.

**Array append.** At the three measured push sites V8 emits capacity checks and stores. Before introducing an inline push, separate the remaining temporary lists from real output buffers. A safe specialization needs the actual builtin identity, a writable length, a supported elements kind and correct behavior for growth and inherited setters. Reuse the existing element store machinery rather than duplicating representation changes and write barriers. A write barrier records a heap reference for the garbage collector.

**Mixed addition.** Row's URL offers a small, understandable follow-up. Convert only a proven primitive numeric operand, in source order, then use the existing string addition path. For objects, conversion can run user code. Retain the generic operation for those cases. The measured self costs of flattening and concatenation are small, so success should be judged by downstream work avoided after the guard.

## Reproduce the evidence

Use revision `d636987` for the original comparison. It includes the ticket scripts and precedes the runtime change. Running script 04 on the patched tree would compare the filter against itself. Use a checkout with the npm workspaces installed, the pinned Node 22.23.5 available to the importer, trace-repl, Callgrind, and the repository batch scheduler. Start from the repository root. The ticket scripts keep archives, compiler copies and native artifacts under the ignored `scripts/work/` directory. They expect the neighboring 023 workspace. Use fresh archive paths for a repeat capture.

~~~sh
old=$(realpath ttmp/2026/12/11/CTK-JS-023--*/scripts)
s=$(realpath ttmp/2026/12/12/CTK-JS-027--*/scripts)
mkdir -p "$s/work"
~~~

This investigation reused the current 023 pinned build and profile. On a fresh checkout use 023's input and count scripts to create them. Script 02 invokes 01 when the profile is absent. The loader needs the pinned ladder dependencies described in 023's first report. The existing count script and this ticket’s script 08 use the workstation Node binary under /home/manuel/.cache/ctk-js. On a different workstation point both at the local copy of that same release. Preserve any existing baseline before regenerating files.

~~~sh
batch bash "$old/02-count.sh" react-ssr 6
batch bash "$s/06-exits.sh"
batch bash "$s/04-terminal.sh"
batch bash "$s/11-check.sh"
batch bash "$s/07-keyed.sh"
python3 "$s/05-costs.py"
~~~

Script 08 is sourced by both experiments. It redirects the existing native builder's compiler imports to the private copy, runs the same six-render program and checks stdout. Script 05 uses the 023 symbol resolver independently for each binary. Never use one build's function numbers to interpret another.

For each capture run script 01 in the foreground. Once the server reports ready, run 02 from a second shell with the same `s` definition. Stop the server with Ctrl-C before the next capture. The query is read-only on the archive.

~~~sh
batch bash "$s/01-trace.sh" pushStartGenericElement
# Second shell
bash "$s/02-query.sh" pushStartGenericElement

# After stopping the first server
batch bash "$s/01-trace.sh" exports.createElement
# Second shell
bash "$s/02-query.sh" exports.createElement
bash "$s/02-query.sh" pushAttribute
bash "$s/02-query.sh" pushStyleAttribute
# Stop the server, then extract the graph edges
python3 "$s/09-graphs.py"
~~~

The compact evidence is committed in `sources/`. The JSON joins preserve feedback and operation counts. `graphs.txt` records the selected graph and direct value dependencies. `training.txt` contains slot kinds and map paths. `exits.txt` is the separate single-render run. `costs.tsv` and `keyed.tsv` contain the paired native counts. The two failed attribute captures produced no usable TurboFan graphs. Do not interpret their empty TurboFan sections as a compiler removing every operation.

## Later

- Time the terminal filter on uu after production review. Only the baseline has a measured Node ratio.
- Recover the two attribute graphs before estimating the benefit of specializing the large switches.
- Reconsider persistent enumeration caches only if the simpler filter leaves key construction dominant.
- Investigate remaining renderer traversal, regular expressions and output buffering separately. This study does not quantify each one's contribution to the elapsed gap.
