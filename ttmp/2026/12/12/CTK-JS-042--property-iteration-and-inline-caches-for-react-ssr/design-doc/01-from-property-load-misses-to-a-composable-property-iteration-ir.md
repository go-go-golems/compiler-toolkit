---
Title: From property load misses to a composable property iteration IR
Ticket: CTK-JS-042
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/runtime/ics.rtq
      Note: Dictionary receiver restrictions and holder handlers
    - Path: repo://apps/js/runtime/keys.rtq
      Note: Enumeration and live presence checks
    - Path: repo://apps/js/src/iteration.ts
      Note: Current iteration graph replacing the original read selector
    - Path: repo://apps/js/src/maps.ts
      Note: Heap effect and bailout contracts
    - Path: repo://apps/js/src/whole.ts
      Note: Whole-program selection and continuation lowering
    - Path: repo://ttmp/2026/12/12/CTK-JS-042--property-iteration-and-inline-caches-for-react-ssr/sources/comparison.txt
      Note: Matched native instruction counts
    - Path: repo://ttmp/2026/12/12/CTK-JS-042--property-iteration-and-inline-caches-for-react-ssr/sources/graphs.txt
      Note: V8 value edges
ExternalSources: []
Summary: A measured inherited-load experiment and a design for sharing property iteration facts in TJS.
LastUpdated: 2026-12-12T18:06:22.966462015-05:00
WhatFor: Implement the cache change and five independent loop optimizations.
WhenToUse: Before changing the JS property cache or iteration selector.
---

# From property load misses to a composable property iteration IR

> This is the original design at the pre-implementation revision. For the current branch API, guard contracts, reproduction instructions and measurements, read the [implementation report](02-implementation-and-measurements-of-the-property-iteration-passes.md).

## 1. What to fix first

React server-side rendering (SSR) takes a tree of components and produces markup. A component's properties arrive in a JavaScript object, usually called `props`. Creating an element and writing its attributes both require walking properties. The JavaScript compiler in this repository (CTK) repeatedly searches for the same method inside these loops. Node runs the same script with V8. Its optimized graphs show a shorter sequence of operations at two of the most expensive sites.

The compiler can reduce that work at two levels. A runtime cache can remember **where to find a method** while still reading its current value. A compiler pass can use the connection between the loop and the key to establish **which work the program can safely skip**. A pass is a transformation of a program representation. Here the proposed passes share a small graph of JavaScript operations. They run before CTK translates JavaScript into the lower-level instructions it shares with other languages.

**First make the inherited load of `call` cacheable. Then combine the information about the loop.** These are independent changes. In an isolated compiler copy, changing only the layout of one builtin function and the cache fill policy reduced the six-render count from 322,947,891 to 303,107,288 instructions. Output matched Node. The compiler still executed the ownership test. The same lookup also occurs outside the loop.

This chapter covers one ticket, CTK-JS-042. Numbers 042 through 049 label work packages in its task list. The investigation and the experimental change are reproducible. Sections 6 through 10 describe proposed production work. The compiler at `3e47050` is the reference throughout. The only changed compiler in this study was a disposable copy under the ticket.

### Read one loop first

Run `node "$T/scripts/04-observable.js"` with `T` set to this ticket directory. The part that matters is small.

```js
const owns = Object.prototype.hasOwnProperty;
function attributes(props) {
  let text = '';
  for (const key in props) {
    if (owns.call(props, key))
      text += key + '=' + props[key] + ' ';
  }
  return text.trim();
}
```

In a property access the **receiver** is the object on which the search starts. A property belongs to an object if the object itself contains the property. A lookup can also succeed by following the object's prototype, the next object searched when a name is absent. A `for…in` loop visits string names marked enumerable. A nearer property can hide a property of the same name farther up the chain. This is called shadowing. The ownership condition excludes inherited names. Reading a value happens only after this condition succeeds.

On `{id: 7, title: 'ok'}` the program prints `id=7 title=ok`. On an object with its own `id` and an inherited enumerable `title` it prints `id=7`. A getter is a function that runs when a property is read. Now the script defines an own getter for `call` on the function saved in `owns`. Each read increments a counter, changes the first object's title and returns a function that excludes `id`. The third line is `title=changed 2`. Deleting that getter restores the original method lookup. The last line is `id=7 title=changed`. The getter ran twice even though only one field was printed. These are Node observations in [observable.txt](../sources/observable.txt).

Follow the value of `key` through this expression. There are two different lookup receivers.

```text
owns  ── lookup "call" ──► method
                             │
                  invoke with this = owns
                      arguments = props, key
                             │
                     branch on result
                       yes   │   no ──► next
                             ▼
props ── lookup key ──────► value
```

When the ordinary builtins are present, `Function.prototype.call` invokes `owns` with `props` as its receiver and `key` as its argument. The first lookup asks a question about a function. The ownership test and final read ask different questions about `props`. Even an exact answer to the first question says nothing about which names `props` owns.

Read the actual loops in CTK-JS-023, `scripts/pinned/react-ssr6.js:338–342,1342–1348`. In `exports.createElement` the input is named `config` and the output is `props`. The function skips reserved names before reading `config[propName]`. In `pushStartGenericElement` the input is `props` and the read is `props[propKey]`. The extra tests in the first function are a reason to keep the value read at its original location.

### Supported domain

Node turns the program into bytecode, a sequence of instructions for its interpreter. CTK imports this listing and ultimately constructs a typed JavaScript intermediate representation (TJS), a graph of operations whose results other operations can consume. We use IR for intermediate representation. The input here is a whole program accepted by the Node 22 bytecode importer, including the ordinary control-flow and exception paths represented in TJS. This study uses the existing optional SSR optimization policy. Selection is structural. Neither the string “React” nor a benchmark function name is a matching criterion.

- The cache proposal concerns reading an ordinary named data property, such as `call`, through the prototype chain of a uniquely identifiable builtin function. CTK creates these functions in its image, the prebuilt set of objects available when execution starts. The initial measured receiver is the interned `Object.prototype.hasOwnProperty` function.
- A region groups related operations. Here it starts with an enumerator that captures the initial list of names (the snapshot), the position advanced by the loop, and a `ForInNext` producing the key. It can describe an ownership call, a keyed read, both or neither. A region may include intervening calls and different branch arms. Each transformation has additional conditions.
- A descriptor records a property name and how to access it. The proposed dense snapshot optimization concerns ordinary objects with ordered, enumerable string names, no indexed storage or virtual string indices, a descriptor-backed layout and a proven empty contribution from prototypes. Hidden names, symbols and accessors still affect eligibility or the descriptor sequence.
- All other supported JavaScript in the build keeps its existing operations, including the general key walk and keyed access. A failed run-time assumption continues at the corresponding original operation. Nothing here extends the frontend's language coverage.

## 2. Locate the work in the compiler

An IR is useful here because the parser sees syntax, the optimizer needs relationships between values, and the machine backend needs concrete loads, branches and calls. This diagram shows the existing whole-program route. The proposed local graph would exist only during selection.

```text
source and Node bytecode listing    training run
             │                           │
      importProgram                 readProfile
             │                           │
          translate                      │
             │                           │
       JavaScript operations ────────────┘
             │
       specialize, inline, analyze loads
             │
            TJS ◄────► local iteration graph
             │          extract, prove, project
             ▼
        lower to Mid ◄──── runtime builtins
             │               written in RTQ
        optimizeMid
             │
        native code ─────► PCs and call counts
```

In the rest of the chapter, JS paths starting with `src/`, `runtime/` or `test/` are relative to `apps/js/`. The import builds functions and gives each a stable key containing a bytecode hash. A site appends the bytecode offset, for example `pushStartGenericElement#32006b0b1007@51`. A feedback slot is the location of the observations used to specialize a bytecode operation. It belongs to a function. A slot number by itself cannot name a program site. See `apps/js/src/program.ts:51` and `translate.ts:277–292`.

In `translate.ts`, `ForInEnumerate` produces the keys. `ForInPrepare` places the same list in two registers and its length in a third. The loop tests the position, fetches the next name, increments the position and repeats. This bytecode uses ordinary `GetKeyedProperty` for the value. The compiler must recover the connection between the name and that read.

`compileWhole` combines JavaScript code with runtime operations. A training profile supplies observed layouts and targets. Specialization chooses a cheaper implementation guarded by tests on live values. Inlining substitutes a callee body at a call. Load elimination reuses information about a receiver when earlier operations and all intervening effects justify doing so. A profile can suggest where a guard will succeed. It cannot justify removing the guard.

Mid is the shared, lower-level representation used to express arithmetic, memory operations, branches and calls. RTQ is the language used here to implement JavaScript runtime builtins. Lowering translates both sources of operations into code the shared compiler can optimize and emit. A program counter (PC) identifies a machine instruction in one resulting binary. Several PCs can implement one bytecode site.

### What CTK already does

The current passes solve two local problems independently. Read them before adding a third.

1. `apps/js/src/ssr-ir.ts:10–42` builds a graph for `chain_keys(receiver)`. Its rule selects `guarded_own_keys` and projects that decision onto the TJS call by naming `SSREnumerate`. The runtime checks for a null prototype or a terminal parent with no enumerable contribution. `EmptyEnumerableParent` caches a successful proof when it can track changes. `OwnEnumerationKeys` still allocates a fresh packed list. It filters symbols and non-enumerable descriptors in order. See `apps/js/runtime/keys.rtq:180–237`.
2. `apps/js/src/ssr-indexed.ts:9–53` matches `read(o, next(o, i, list))`. It passes the position to `SSRGetEnumerated`. At the actual read the runtime checks the receiver, bounds, current descriptor name and field kind. On success it loads the field. Otherwise it runs `JSGetKeyed`. See `apps/js/runtime/ssr-indexed.rtq:1–18`.

The first graph ends at the list. The second starts at the key. Neither represents the function lookup, the ownership call, a stable association between a name and its descriptor, or how long the association remains valid. This explains the scope of the proposed replacement. The other experiments for string tests, dispatch, scanning and output remain independent.

## 3. What the measurements establish

### Start with the denominator

CTK-JS-041 measured the guarded build after the parent and key-list improvements. In scheduled request `r4717` on the x86-64 host `uu`, 200 renders took **979.089 ms in CTK and 311.094 ms in Node**, a ratio of 3.147. Those are medians adjusted for startup using `tools/bench-js/render.ts:32–45`. The compilation took 34.192 seconds separately. The workload used two training renders of 50 rows each at seed 54321 and a measured seed of 12345. See CTK-JS-041, `design-doc/01`, “Measured execution and compilation” and “Remaining costs”.

A separate 200-render Callgrind run recorded 10,027,323,016 instructions. Callgrind counts instructions executed by the program. The event `Ir` is an instruction reference. An inclusive count at a call includes instructions in its descendants. A self count excludes callees. `LoadICMiss` appeared 1,595,863 times with 912,449,035 inclusive instructions. Some of that work is also charged to `GetProperty`. Adding those two totals would count instructions twice.

That profile identified callers. To test which lookup was responsible, this ticket uses the much smaller, already pinned six-render workload from CTK-JS-023. It answers a question about executed instructions and exact sites. It provides no new elapsed time.

### Join the machine calls to JavaScript

Read [01-loads.ts](../scripts/01-loads.ts) with [loads.json](../sources/loads.json). A trace-repl stage is a view of one phase of compilation or execution. Its native call importer connects an executed call instruction to an origin in compiler IR. Origin information can survive inlining and lowering when several instructions implement one source value. The procedure below keeps every executed PC until the final sum.

```text
native call at PC, target, count, inclusive Ir
     │ nativeCalls and siteOfValue
     ▼
function key + bytecode offset
     │ match original get_named
     ▼
property string, feedback slot
     │ group over all emitted copies
     ▼
executions and instructions for one site
```

The driver captures the Node listing and output, translates it, records `get_named` keys and slots, applies the CTK-JS-041 policy, then calls `optimizeMid` and `nativeCalls`. It rejects skipped or rejected functions and checks the native output against Node. This uses the stage functions directly because `recordStages` at `apps/js/src/stages.ts:153` does not forward this combination of whole-program selectors. It reuses the existing native attribution code in `native-costs.ts:46` and origin traversal in `stages.ts:230`.

The 271 executed call rows to `LoadICMiss` account for 48,325 calls. All mapped to named loads. Seven bytecode sites load the property whose name is `call`. Together they account for 35,216 entries, **72.87%** of the calls to this helper. The first two rows below account for 26,802 entries. The pilot column counts calls after the isolated cache change in section 4. Slot 7 in the first function has PCs `0x161509` and `0x162fb4` with 8,730 and 4,812 calls. Slot 4 in the second has `0xe6e98` and `0xe72a1` with 10,860 and 2,400. A query retaining one PC per site would undercount both.

| Function and bytecode offset | Baseline | Pilot |
|---|---:|---:|
| `pushStartGenericElement` @51 | 13,542 | 2 |
| `exports.createElement` @59 | 13,260 | 2 |
| `pushStartInstance` @563 | 3,600 | 2 |
| `isAttributeNameSafe` @3 | 2,400 | 1 |
| `pushStyleAttribute` @49 | 2,400 | 2 |
| `pushStartSingletonElement` @51 | 12 | 1 |
| `isAttributeNameSafe` @24 | 2 | 1 |

The two `isAttributeNameSafe` probes at bundle lines 711–714 check attribute name caches outside a property loop. A transformation that requires a loop cannot address all of these calls. The next section follows the lookup through the runtime.

## 4. Why the method lookup misses

A **map** is a heap object describing the layout and kind of another object. For a fast layout, the map and its descriptors specify which named fields exist and how to read them. A descriptor contains a name and details such as attributes, field location and representation. For a dictionary layout, keys and values are in the object's own dictionary. Two objects can share a map and disagree about whether either has an own property named `call`.

An **inline cache** (IC) records how to perform a particular access. The emitted code tests the receiver's map and decodes a handler describing how to read the value. For an inherited load the **holder** is the object in the prototype chain containing the property. A **prototype epoch** is a counter updated when a tracked shape changes. A cached inherited lookup is valid only while its chain dependencies hold.

```text
one load IC entry in the feedback vector

 receiver map │ handler │ holder or value │ epoch
      │           │            │              │
 compare      decode      load from      compare with
 at use       location    that object    current epoch
```

### Follow offset 51

1. The bundle has saved `Object.prototype.hasOwnProperty`. At @51 the receiver is that function and the key is `"call"`. In the pinned `react-ssr.json` training profile, slot 7 records 1,142 loads with receiver map `m108` and holder `Function.prototype`. Slot 4 in `exports.createElement` records 1,116 with the same pair. This is CTK training feedback. The map label belongs to that profile and the counts are distinct from the executed miss calls in section 3.
2. `installBuiltins` interns builtin functions by builtin, name and length. `fn` creates the function with `BuiltinFunctionMap` and its own `length` and `name` properties. The map is a shared root, one of the fixed objects installed by the runtime. It describes a callable, extensible function with dictionary storage. Its prototype is `FunctionPrototype`. See `apps/js/src/builtins.ts:214,227,522–544`, `src/rtq/heap.ts:129` and `src/image.ts:354–365` for the image construction path.
3. `whole.ts:1972–1987` emits the named load. `lowerNamedLoad` in `src/ics.ts:76–158` tests inline cache entries. A returning miss enters `LoadICMiss` in `runtime/ics.rtq:382`. It rechecks entries with `LoadICHit` because some entries might not be inline. If none works, it tries `UpdateLoadIC` and returns the ordinary `GetProperty` result.
4. In `UpdateLoadIC`, the dictionary case starts at the receiver itself and sets `HandlerReceiverIsHolder`. The first loop iteration requires `MarkPrototype(h)`. The builtin's map is an unmarked root. `IsRootMap` tests its address against the allocation boundary. `MarkPrototype` returns false. **The updater exits before inspecting the inherited method.** No entry is installed on this path. See `runtime/ics.rtq:87–104,180–230` and `src/rtq/externs.ts:125`.
5. Even allowing that first mark would leave a second restriction. An unsuccessful search of a dictionary receiver with `HandlerReceiverIsHolder` exits before following its prototype at `ics.rtq:249–253`. A map shared with another function cannot prove the absence of a shadowing own property on that function. Dropping this restriction globally would make hits unsafe.
6. The generic lookup succeeds. At @56 `FunctionPrototypeCall` shifts the arguments and invokes the saved function. `ObjectPrototypeHasOwnProperty` performs the actual element or named ownership query. See `runtime/builtins.rtq:407–416,440–446`. Only the successful branch proceeds to the keyed read at @66.

Steps 4 and 5 are derived from the map construction and control flow. The experiment below tests both changes together. It does not count individual returns inside the updater. A call to the miss helper alone would be insufficient evidence of an unsuccessful fill.

### The controlled experiment

[03-private-map.sh](../scripts/03-private-map.sh) copies the compiler's JS sources and runtime under ignored ticket storage. It assigns only the interned ownership builtin its own marked dictionary map and preserves its prototype, callable and extensible bits. For that map, an absent own name allows the ordinary holder walk to start at the prototype. The existing handler, epoch comparison and actual holder read remain in use. The script never changes a property value or substitutes `true` for a call.

| Six renders | Reference | Private map |
|---|---:|---:|
| All instructions | 322,947,891 | 303,107,288 |
| Calls to `LoadICMiss` | 48,325 | 13,120 |
| Inclusive instructions there | 27,645,493 | 6,933,142 |
| Calls there for `call` | 35,216 | 11 |
| Inclusive instructions for `call` | 20,812,656 | 9,779 |
| Other miss calls | 13,109 | 13,109 |

Both binaries printed `51078 891038458`, equal to Node. Each of the eleven executed native `call` load PCs reached the miss helper once in the pilot. The net reduction is **19,840,603 instructions, or 6.144%**. The difference in inclusive work for `call` is larger, 20,802,877. Successful inline checks still execute instructions, and total counts include the rest of the process. Only the total difference measures the net change. See [comparison.txt](../sources/comparison.txt) and [private-map.json](../sources/private-map.json).

This is a single workload with an isolated modification. It does not establish the behavior of every mutation, the generality of the private layout, or the speedup in milliseconds. It justifies taking the cache change through focused semantic tests first.

## 5. What TurboFan knows at the same sites

Node executes JavaScript with V8. Its bytecode interpreter collects feedback. TurboFan can use feedback and facts about values and control flow when building an optimizing compiler graph. A monomorphic observation describes a single observed shape or target. A megamorphic observation indicates a site with many cases. The graph can still obtain more specific information from a producer of the value.

[02-graphs.py](../scripts/02-graphs.py) joins CTK-JS-027's saved trace-repl site queries to its two compressed TurboFan captures. These were made for the 200-render input on Node 22.23.5 with V8 12.4.254.21. Function keys and offsets match the measured sites. Only the V8 side is reused. [graphs.txt](../sources/graphs.txt) records the relevant value edges with addresses removed. Node numbers below apply to their own function and capture only.

| Operation | `pushStartGenericElement` | `exports.createElement` |
|---|---:|---:|
| Prepare enumeration | @30 | @38 |
| Next key | @40 | @48 |
| Load `call` | @51 | @59 |
| Invoke | @56 | @64 |
| Convert result to condition | @62 | @70 |
| Read field | @66 | @107 |

Both functions report `EnumCacheKeysAndIndices` for enumeration. Both method loads and calls are monomorphic. Both keyed reads are megamorphic. Follow the first graph through two snapshots.

```text
TFBytecodeGraphBuilder
  82 JSForInNext ──────────┐
  94 JSLoadNamed "call" ───┴─► 100 JSCall
                                   │
                              103 ToBoolean

TFInlining
  214 constant hasOwnProperty ─► 215 CheckMaps
  216 constant call
   80 constant true ───────────► 103 ToBoolean

  225 LoadElement ─────────────┐
    3 parameter props ─────────┴─► 226 LoadFieldByIndex
```

The key data edge changed. Node 103 formerly consumed the call result and now consumes constant true. The map check at node 215 consumes the **function** at 214. The indexed read at 226 consumes **props** and an index from 225. In the other capture the corresponding changes are `108 → 111` becoming `23 → 111`, `267 → 268` for the function map check, constant method 269, and inputs 3 and 277 to `LoadFieldByIndex` 278.

These are observations at `V8.TFInlining`. The excerpt does not contain every control or effect edge, later machine guards, a count of deoptimizations or a trace of a failed check. In particular, the function check cannot be the entire justification for constant ownership. The useful design result is the separation of three tasks. Resolve the method, establish ownership for the current key, then find the live field. Each task can succeed independently in CTK.

## 6. First production change, cache the inherited load

Implement this part independently of the optional loop selector. The JavaScript runtime owns the correctness of a cache hit. The exact policy tested by the pilot is a reasonable first candidate because it changes neither the entry size nor the inline hit code. Restrict the new proof to a map assigned to exactly one live image function. Keep this restriction explicit in the image builder. Name the map in the image and expose it through the existing RTQ image-object binding mechanism, as in the experimental script. Do not make “any marked dictionary map” a synonym for unique receiver.

```text
at image construction
    find the interned ownership builtin
    give it a private, tracked function map
    preserve the builtin's existing prototype and flags

during UpdateLoadIC for a named load
    if receiver carries this unique map
       and the receiver's dictionary lacks key
        start the existing walk at map.prototype
        use the ordinary holder handler
    otherwise
        retain the current receiver policy

during the existing walk
    require every relevant holder to be trackable
    accept an eligible data location
    record receiver map, handler, holder, epoch
```

What must hold for the test at fill to suffice? The unique map binds an entry to one receiver. The initial own miss explains why lookup can start at the prototype. That absence must remain true until invalidation. Every addition, deletion or reconfiguration affecting the tracked lookup must reach `ShapeChanged` on a marked object or otherwise invalidate the entry. Audit these paths before relying on them. A change to the receiver map itself fails the map comparison. An ordinary replacement of a data value at the same location is visible because the handler reads the current holder slot. A handler returning a captured method constant would need stronger protection.

Before landing, inspect these cases at `runtime/ics.rtq:72–104,180–286` and the mutation sites in `runtime/objects.rtq`. Test shadowing, changing an attribute to an accessor, changing the prototype, replacing the inherited value and restoring it. Check both additions and deletions after warmup. A different builtin at the same load site must never hit an entry justified by the first builtin's absence proof. Check that any copying, normalization or transition to a different map either preserves the proof or ceases to match. Scope the change to the supported named-load case, including the updater's existing handler-kind restrictions.

The simplest alternative is to cache nothing for this case. It is correct and accounts for repeated work in the baseline. Testing the function identity and probing the dictionary on every inline hit would require a different hot path. Assigning private maps to every builtin would increase the image without evidence of a benefit for the others. The pilot selects one measured receiver for the first production test. Generalize the image policy only when more receivers justify it.

## 7. Combine the two local graphs

### What a region contains

A region is a set of related operations in an existing function. The relationships come from values and control flow. The operations can be separated by a branch, an intervening call or a loop back edge. A contiguous span of instructions would accidentally include unrelated JavaScript. Preserve the original TJS function as the authority for execution order.

The proposed implementation lives in `apps/js/src/iteration.ts`. Define its operations with `tk.ir` and `tk.frag.cfg`, and its rewrites with `tk.pass` and `tk.rules`. Each extracted operation retains an anchor, the original TJS value together with its location and control context. Projection means applying the decision back at that anchor. Other values enter as graph parameters. The graph describes the dependencies to inspect. It is never executed as a newly linearized copy of the loop.

```text
   receiver r ───────────► snapshot(r)
       │                       │    └─► length
       │        position i     │
       ├───────────┴───────────┴─► next(r,i,s) = k
       │                                      │
       │       saved function f               │
       │           └─► lookup(f,"call") = g   │
       ├──────────────────► invoke(g,f,r,k) ◄─┤
       │                        │             │
       │                    true branch       │
       └──────────────────► read(r,k) ◄───────┘
```

| Local operation | Original anchor | What a pass may learn |
|---|---|---|
| `snapshot(r)` | `ForInEnumerate` | Which names contribute and in which order |
| `length(s)` | `ForInLength` | Number of names in this snapshot |
| `next(r,i,s)` | `ForInNext` | Origin of the exact key or the skip result |
| `lookup(f,"call")` | Named load | Actual method value and observable lookup |
| `invoke(g,f,r,k)` | Call with two arguments | Method, receiver and key identities |
| `read(r,k)` | Keyed load | A possible current descriptor position |

Keep calls effectful until a pass proves a narrower implementation. A local operation's inputs are individual **static single assignment** (SSA) values. Each definition has one identity. Two variables spelled `props` can denote different definitions. A basic block is a sequence of operations with a single entry and a final instruction selecting what happens next. A loop passes its next position to the header block through a block argument. Follow that argument's incoming values. Treat an unambiguous, unchanged forwarded value as its producer. A merge of different receivers or snapshots does not carry the relation. In particular, accept `ToObject(r)` as the same receiver only on a path proving `r` is already an object.

### Select, verify and project

Start at the same point in `whole.ts:1314–1324` as the two selectors. The earlier steps in `whole.ts:145–166` have already specialized, inlined, virtualized nonescaping objects, split named accesses, eliminated loads and recomputed types. Inspect what is actually present in each optimized and generic copy. In particular, record whether the method and call at the two hot sites survived as named loads and `call_js`, became other operations, or vanished. Native attribution alone cannot certify a TJS match.

Use the existing loop and dominance analyses. A definition dominates a use when every route to the use passes through the definition. Within a block check instruction order as well. `tk.std.verifySSA` checks graph well-formedness. The additional conditions below are semantic and belong to the JS frontend.

```text
selectIteration(tjs)
  for each function f
    find loops and dominators once for f
    index the users of each snapshot and next key
    for each snapshot and its associated uses
      bind local parameters to their original values
      record all observable anchors and their paths
      run the enabled transformations on the region
      verify SSA and each replacement's obligations
      project each accepted edit at its own anchor
    verify the resulting TJS
```

Perform discovery before editing a function. Keep a single owner of each edited anchor. If one snapshot supplies several reads, plan the snapshot representation once and decide the reads individually. A proof must identify its receiver, snapshot, index, key, origin and the control paths where it holds. Verify these against the original graph, including ordinary paths that did not take an earlier fast branch. Preserve the result representation, all uses, the source origin, exception successor and any bailout state. No new observable call may execute on a path where the source did not execute it.

Use `b.origin(site)` on extracted operations, `site.setAttr` when only a builtin changes and `site.replaceWith` for changed operands. Carry the original location to a replacement as `ssr-indexed.ts` does. An unsuccessful local match leaves that anchor untouched. A change of snapshot representation is indivisible across producer and consumers. Project it only after checking every use.

### The important control-flow distinction

A returning miss helper may execute arbitrary JavaScript and then return to optimized code. A **bailout** transfers live values to the generic continuation for that bytecode operation. The miss does not then return to the optimized successor. The earlier load eliminator may already have relied on that distinction.

```text
returning site                terminal site
  test                         test
   ├─ hit ───┐                 ├─ hit ─► optimized use
   └─ miss   │                 └─ miss
       │     │                     │ saved state
     getter  │                     ▼
       └─────┴─► use           generic resume
```

Imagine a field loaded before and after a keyed access. If a miss leaves optimized code permanently, the second field load may already have been replaced with the first value. A new helper calling a getter and returning could mutate the field and expose the stale value. `allowsReturningCall(v)` in `maps.ts:110–138` checks whether earlier analysis already discarded incoming heap facts. It is necessary for this late replacement. It is insufficient by itself to prove exception behavior, result type or ordering.

For the first implementation retain a terminal site if the replacement needs a returning call. For a direct guarded load with a terminal miss, preserve `keyedBailout(v)` and its original live operands. A `catch_branch` has its handler on edge 0 and its normal successor on edge 1. Use the existing lowering for a pending exception. A getter that has already executed is never retried. See `tjs.ts:280–295,426–439`, `whole.ts:1801–1810,2045–2055` and `test/map-effects.test.ts`.

### Why one frontend graph

Keeping just the two existing rules is simplest when the only requested decisions are a key-list shortcut and a position hint. They cannot establish a common origin for an ownership call and a subsequent read across effects. A single large pattern over all six operations would lose the optimization whenever a program omits one operation. Partial regions let enumeration and reads improve independently.

Adding these operations to shared Mid would require every affected Mid phase to preserve JavaScript-specific method identity, getter effects and snapshot lifetime. The existing toolkit already supplies graphs, passes, dominance, loops and verification. The frontend already owns the missing semantics. Retain the private Mid extension facility for its independent users. No new generic dialect framework is required here.

## 8. Implement the five optimizations independently

Each pass consumes evidence that the region exposes and records an edit at the operation it can improve. A later pass may use an earlier proof only on the paths where that proof holds. The sections below describe the proposed operations in pseudocode. They are not additional public compiler APIs.

### 044. Eliminate a proven ownership call

Start with the unmodified named lookup and the ordinary call shape `call_js(g, f, r, k)`. The actual callee `g` must be the image's original `Function.prototype.call` and `f` must be its original `Object.prototype.hasOwnProperty`. Compare identities of the objects already evaluated. Resolving either name again could run a getter twice. Use the existing interned objects and expose their image references to the lowering where needed.

At the call, require an ordinary object `r` and the same non-skipped string key produced by the region. A current own descriptor with that key proves ownership even if its value is supplied by an accessor. Ownership does not execute the property's getter. A valid, unchanged own-only snapshot can supply the same proof when the current receiver and key are established. A prototype name encountered by `ForInNext` is insufficient.

```text
at the original invocation, after argument evaluation
  if f is the original ownership builtin
     and g is the original call builtin
     and ownDescriptorStillMatches(r, k, position)
    result = true
  else
    result = callJS(g, f, [r, k])
  continue through the original result and exception path
```

Use the actual method value on failure. The only fold is the result of this invocation. A prior getter may have changed `r`, even if it returned the expected method. A call with the same spelling on a different function can do anything. Replacing all such expressions with true would be unsound. Merely recognizing the two builtin identities would still require an ownership query. Start by checking the candidate descriptor. The following passes can remove duplicated checks.

A practical projection is a guarded invocation in JS lowering whose slow arm calls the same `rt.callJS` as `whole.ts:1805`. Keep the original exception check and source location. The existing `call_js` treats all operands after the receiver as JavaScript arguments. Appending a position there would change the call. Define a frontend-only `guarded_own_call(g, f, r, k, i)` beside `call_js` with the same call effect and tagged result. Use `i` only in the guard. Pass exactly `[r, k]` on the original call arm. A tagged value uses the runtime's common encoding for references and small integers, as distinguished from raw machine integers or doubles. Do not introduce a second JavaScript calling convention.

### 045. Forward the descriptor position

A descriptor ordinal selects an entry in a map. An enumeration position selects a name in the snapshot. A field offset selects storage in the object or its backing store. These indices need not agree. Suppose a layout contains the following entries.

| Descriptor | Name | Enumerable | Position in list |
|---:|---|---|---:|
| 0 | `id` | yes | 0 |
| 1 | `debug` | no | absent |
| 2 | `title` | yes | 1 |

A value read at position 1 needs descriptor 2. The current position hint sees `debug` and falls back correctly. The new pass can carry an exact association when the producer proves a dense sequence of enumerable string descriptors, or the ownership test established a matching descriptor on this path. Keep the existing checked hint when neither proof is available. Do not allocate a second array of indices to accelerate this example without evidence that filtered layouts are frequent.

```text
at the original read
  establish the current receiver and candidate index
  require descriptor bounds and the key association
  fetch current details
  if this is an ordinary data field
    use LoadField(receiver, details)
  else
    perform the original keyed operation
```

For a successful ownership check, propagate facts along the proven fast edge only. If the slow arm of the call can also return true, the true branch after the join has no unconditional descriptor proof. Keep the guard at the read until a valid proof reaches it on every incoming edge. For example, a replacement method can delete `r.title` and return true. The source now reads an inherited title or `undefined`. Reusing an own-field offset simply because the condition was true could return an unrelated value. A checked hint is still useful there.

Use `runtime/maps.rtq:157–163,220–252` for key, details and field addressing. `LoadField` handles in-object storage, out-of-object storage and copying numeric boxes. An allocation can move heap objects during garbage collection (see `runtime/gc.rtq:1–5`). Carry live tagged values using the compiler's normal rooting discipline. Never keep a raw slot address across a call. A simpler implementation caching the value at enumeration would miss a later assignment and could run a getter before the ownership branch.

### 046. Remove the fresh array for dense snapshots

CTK-JS-041 still allocated a receiver list at each of 613,200 selected enumerations in its 200-render profile. The smallest useful alternative to a fresh array is to reuse the original map as an internal snapshot for dense descriptor layouts. A map already refers to its descriptors and records `ownDescriptors`. This avoids adding a cache field to every map or modifying the shared collector for a new object kind.

The proposed tagged snapshot is either the original map or the ordinary key array. `Is<Map>` is already used in `runtime/objects.rtq`. A JavaScript array must never be mistaken for a map. The producer may return a map only when all of the following hold.

- Every consumer is a known length or next operation, or an unchanged forwarding edge between such uses. Check both registers populated by `ForInPrepare`, all block arguments, any captured state and every resume path. A consumer that assumes `JSArray` forces the ordinary list for the entire producer.
- The existing parent and receiver tests succeed. Each descriptor in the original range contributes one enumerable string in order. No element, wrapper, symbol, hidden name or inherited name needs a separate position.
- The saved map's descriptor names, enumeration attributes and count remain stable for its lifetime. Audit transitions, deletion and reconfiguration in `runtime/maps.rtq` and `objects.rtq` before using this representation. If a class of mutations can rewrite those facts in place, exclude that class or keep the list. Representation bits may change independently.

```text
prepare(r)
  if snapshot can use the original dense map
    return that map
  return the existing enumeration result

length(s)
  if s is a map return SmiTag(s.ownDescriptors)
  return the ordinary array length

next(r, i, s)
  if s is an array use the current ForInNext
  k = DescriptorKey(s.descriptors, SmiUntag(i))
  if r still owns this exact descriptor return k
  use the original presence test on r for k
```

The internal descriptor count is an integer. `SmiTag` encodes it as the tagged small integer expected by `ForInLength`. `SmiUntag` decodes the bounded loop position for descriptor access. Preserve the original loop bound and the skipped-key result. Refactor the presence check in `keys.rtq:283–290` into a common operation for both representations. A deletion can expose an inherited property of the same name, so this test can succeed while the ownership check fails. If a new property is added after the snapshot, reading the current map as the list could include that name. Keep the **original** map live as a tagged value, even when `r.map` changes. Continue at the current position. Re-enumerating from the current receiver is incorrect.

The current `ForInLength` assumes `JSArray`. Change the internal length and next consumers together with the producer, or use the array for that region. A bailout whose generic code expects an array also requires the array path unless its consumer has been migrated. Retaining the list in that case is the simplest correct first implementation. The generic enumeration algorithm remains shared.

### 047. Share proven guards

A guard is a run-time comparison establishing a fact on its success edge. Two syntactically identical tests can have different answers when a call or a write occurs between them. Reuse a fact only when it dominates the use and survives all intervening paths. A local success result hidden inside a returning runtime helper is unavailable to a later pass. To share it, expose that success edge in JS lowering and keep its slow continuation explicit.

```text
entry facts at a join = intersection of predecessor facts
checked success       = add the exact fact
unchecked or slow arm = retain only facts it preserves
write or transition   = invalidate affected facts
unknown call          = discard heap-dependent facts
back edge             = intersect again until stable
```

Start with dominated straight-line uses and the existing conservative effect model. Use `maps.ts` as the single source of JavaScript heap effects. If the selector needs the classification now private to `effectOf`, export it inside the frontend and use it from both `eliminateLoads` and iteration analysis. Keep the identity of a snapshot distinct from the validity of the receiver layout, method binding, representation and current field value. A write that preserves a name can change the value. A prototype change can invalidate method lookup without changing the receiver's descriptor order.

A particularly important case is `StoreField` and `GeneralizeField` in `runtime/maps.rtq:286–340`. Storing a non-number into a Double field can clear the Double bit in related descriptor arrays. The same map can describe a Tagged field afterward. Map equality alone cannot authorize carrying the old numeric representation across such a store. Reload details or guard the representation at use. Keeping every test is safe and provides the reference for measuring this pass. Moving all checks outside the loop would require proofs for every call and back edge.

### 048. Specialize a stable layout

Apply this last. Use feedback to identify a dominant layout at an expensive region and current guards to establish it. In CTK a **map cell** is a runtime slot that associates a compiler prediction with a validated runtime map. A **claim** describes the layout facts the code needs. `FillMapCell` and `ValidateClaim` check them before compiled code uses the association. A profile map name such as `m108` is never a native pointer. In fact, `ValidateClaim` rejects dictionary maps immediately at `runtime/ics.rtq:728–733`. This pass concerns the fields of a fast-layout input object. The inherited method on the dictionary-backed function in section 4 needs the separate IC solution.

Reuse the existing access planning and map checks in `src/access.ts`, `src/ics.ts:715–750` and `runtime/ics.rtq`. Inspect whether the existing claims express every required field and representation. For an iteration with changing keys, either retain the dynamic descriptor read or specialize a proven position. A stable receiver alone does not imply a fixed key. Where a claim cannot certify the needed fact, retain a local guard. Align this decision with the earlier access planner if it needs a new claim, before the late selector projects code.

```text
at the original load
  if validated map and proven key and field details
    read the current field using the proven layout
  otherwise
    execute the original miss continuation here
```

The simple alternative is the dynamic descriptor path from 045. Prefer it until measured residual lookup cost justifies extra code and guards. Start with the observed dominant case and compare code size and actual hit distribution. No fixed number of polymorphic cases follows from these data. Never restart the loop, repeat an ownership getter or widen the path into a full second version of the function solely to specialize this read.

## 9. How to make the change reviewable

### Implementation sequence

One ticket owns all the work. The order matters because a cache hit is useful regardless of how the loop is compiled, and changing the loop first would obscure the cost of the remaining cache misses.

| Package | Commit-sized outcome | Evidence to collect |
|---|---|---|
| 042 | Attribute loads, then validate a production cache change separately | Warm inherited load, invalidations and miss counts |
| 043 | Replace the old selectors with one verified region | Original keys and reads selected, unchanged observable effects |
| 044 | Use builtin identity and an own descriptor at the invocation | Fewer calls, same getter and throw behavior |
| 045 | Forward a proven position | Correct filtered layouts and current values |
| 046 | Use a dense map snapshot where every use accepts it | Fewer allocations, unchanged visits after mutation |
| 047 | Reuse guards with valid control and effect proofs | Guards removed on safe paths only |
| 048 | Specialize expensive stable layouts if justified | Cost of the fast path, misses and code growth |
| 049 | Compare retained changes and document the decision | Output, elapsed time, instructions, compile cost and size |

For 043 initially project the existing `SSREnumerate` and `SSRGetEnumerated` decisions. That makes the migration independently reviewable. Replace `ssrEnumeration` and the separate `indexed` experiment with one `iteration` choice under `ssrExperiments`. Update `SsrExperiment`, `WholeOptions`, `ssrSelections`, in-tree callers, affected tests and the measurement driver together. Report selected regions separately from individual edits when inspecting the graph. The current reference selected 14 indexed sites. A count of selected sites is static and says nothing about how often they execute.

Remove the superseded JS enumeration selectors in `ssr-ir.ts`, `ssr-indexed.ts`, `ssr-tjs.ts`, `ssr-intrinsic.ts` and `ssr-mid.ts`, their disused imports, `ssr_enumerate` operation and enumeration-specific plumbing in `whole.ts`. Keep shared library facilities exercised by other clients. The base generic path remains available when iteration is unselected. The historical research scripts belong with their recorded revisions. Use the current ticket's driver for the new policy. No compatibility aliases are required.

Before 044, confirm the precise post-inlining TJS shapes for the two functions. If a call was already specialized, inspect its remaining code rather than introducing a second call path. Preserve independent selection for snapshots without reads and for checked reads where an exact descriptor proof is unavailable. For 047 and 048, compare the residual work after earlier changes. A missing measured opportunity is a reason to stop adding code.

### API and file reference

All JS paths below are relative to `apps/js/`. Line numbers refer to the reference revision. The symbols identify the relevant definitions if they move.

| Question | Entry point |
|---|---|
| How are bytecode operations represented? | `src/translate.ts:277–292`, `src/tjs.ts:280–295` |
| When can a pass still change a call? | `src/whole.ts:145–166,1314–1324`, `src/maps.ts:110–138` |
| How do we preserve a site for profiling? | `src/stages.ts:122–171,230`, `src/native-costs.ts:46` |
| Which object and map enter the image? | `src/builtins.ts:522–584`, `src/image.ts:276,327,354`, `src/rtq/heap.ts:129` |
| How do we link a named image object? | `src/rtq/externs.ts`, `IMAGE_OBJECTS` and `IsRootMap` |
| Where is the inline hit generated? | `src/ics.ts:76–158`, `lowerNamedLoad` |
| Where are handlers filled or invalidated? | `runtime/ics.rtq:72–104,180–286,382–389` |
| Where are the actual builtins called? | `runtime/builtins.rtq:407,440`, `src/whole.ts:1805` |
| Where are snapshots and skipped keys defined? | `runtime/keys.rtq:180–290` |
| How do we read a field safely? | `runtime/ssr-indexed.rtq`, `runtime/maps.rtq:241–252` |
| Which claims can a map cell validate? | `src/access.ts`, `runtime/ics.rtq:728,790`, `src/ics.ts:715–750` |
| Which layout changes need an audit? | `runtime/base.rtq:14–19`, `runtime/maps.rtq:286–340,435–450`, `runtime/objects.rtq` |

The shared toolkit manual is `packages/toolkit/docs/guide.md`. Use `f.get(tk.std.loops)` to inspect loop headers, bodies, latches and exits. Use `tk.std.dominators(f).dominates(a,b)` for block dominance, and `f.apply(tk.std.verifySSA)` for the projected function. See lines 949, 1162–1172 and 1192–1202. In particular, this verifier cannot detect the addition of a valid but observable extra JavaScript call. The frontend must check the anchor and effect constraints.

### Tests for the engineer making each change

Use the nearest existing test in `apps/js/test/` and a small program whose result would differ if the proof were wrong. Run the affected cases for the change under review. Compare behavior to Node. Use structural assertions to show a specific optimization was exercised, without requiring a particular assembly listing.

- **Cache.** Extend `ics.test.ts` or `ics-profiles.test.ts` with a repeated inherited load at the same site. Warm it, shadow it on the receiver, delete the shadow, replace the holder's method and use another builtin at the same site. Check both the observed value and the presence of a useful installed entry. Use `ics-setters.test.ts` for existing mutation patterns.
- **Selection and calls.** Use the small program from section 1. Verify both getter counts and printed values. Add a getter that throws on the second visit inside a `try`. The handler must run once and the remaining loop body must not run. A different receiver, a different method and a key from another loop each invalidate a different assumption.
- **Snapshots and fields.** Extend `ssr-enumeration.test.ts`. Cover a non-enumerable name before a visible one, a symbol, a numeric element, a wrapped string and an enumerable parent. Delete the next key, reveal an inherited key, insert a new key and replace a number with a string between key selection and read. Check order and current values.
- **Effects and continuations.** Extend `map-effects.test.ts` with a killed fact on one incoming path, a returning getter and a terminal keyed load. Verify that a slow arm returning true does not accidentally prove ownership at a join. Check the original receiver and position across an allocation or bailout.

These are proposed checks for the implementation. The recorded experiment ran the six-render output comparison and the standalone Node example. It did not run this matrix.

## 10. Reproduce the evidence and decide what to keep

The committed evidence can be inspected without a compiler build. From the root of this worktree, set `T` to the ticket directory. The comparison script uses both JSON files and checks that their output, render count and selected passes agree.

```bash
T=$(echo ttmp/2026/12/12/CTK-JS-042--*)
python3 "$T/scripts/05-compare.py"
node "$T/scripts/04-observable.js"
cat "$T/sources/graphs.txt"
```

To reconstruct the graph excerpt, the saved CTK-JS-027 trace-repl queries and its local `scripts/work/<function>/v/turbo/*.json.gz` files must still be present. The latter are untracked. `python3 "$T/scripts/02-graphs.py"` reads them and checks the incoming value of each condition at both phases. The committed excerpt is sufficient to review the selected edges if the archive is absent.

To repeat the native measurements use the recorded compiler revision, the CTK-JS-023 pinned `react-ssr6.js`, `react-ssr6.expected` and `react-ssr.json`, the workspace source conditions, the local Node 22.23.5 capture executable and the existing Callgrind setup. The shell scripts name the local Node installation. The driver enables separate enumeration, indexed reads, dispatch, output, scan and strings, matching the guarded configuration studied in CTK-JS-041. It uses the same existing profile in both runs. A different profile, executable or selection policy is a new comparison.

```bash
batch bash "$T/scripts/01-loads.sh"
batch bash "$T/scripts/03-private-map.sh"
python3 "$T/scripts/05-compare.py"
```

The heavy commands run serially and write into this ticket. The scripts regenerate evidence files. Raw PC addresses are comparable only within their binary. Compare the sites and recorded counts across builds.

### Evaluation plan for 049

Use the accepted cache change as the next reference. Measure 043 against it before enabling any new optimization. For each independent change compare the same source, profile, target and policy with that change absent and present. Use commit boundaries or the existing pass composition in the ticket driver. Where one pass requires another, name that prerequisite and compare on the same prerequisite build. Finish with the combined build against the reference. This distinguishes a marginal benefit from the same work removed by two different passes.

Start with the matched output and a profile of the specific work predicted to change. A lower count of ownership calls is meaningful only if the call was replaced by less work. For snapshots inspect allocation and collection as well as the enumerator. For guards inspect successful and failed paths and total instructions. For specialized layouts record code size, build time and peak memory alongside runtime. Record negative results. Remove a pass that adds complexity without a reproducible benefit on the tested input.

For elapsed time, use the same scheduled, unprofiled 200-render protocol and Node baseline as CTK-JS-041 when the coordinator requests the comparison. Record raw samples and adjusted medians separately from Callgrind. A ratio of 2.5 at the earlier Node time would require 777.735 ms, about 20.6% less CTK time than 979.089 ms. Use this figure only to estimate the scale of the remaining work. The measured instruction reduction cannot be subtracted from the elapsed-time ratio.

### Decision and open questions

Validate the private-map approach first. It directly addresses the dominant measured miss family and helps load sites outside property loops. Then replace the two selectors with one frontend graph using their existing runtime behavior. The strongest evidence for the next change will be the surviving invocation and keyed-read costs **after** caching. The V8 graphs show useful facts to recover, but do not measure how profitable each will be in this compiler.

Three questions remain open. Can all mutations that affect the inherited property be shown to invalidate the private-map handler? How many hot loops retain enough information after inlining and bailout construction for the proposed region? How often can the snapshot be represented by a stable dense map without requiring an array for a resume path? Answer them in that order. A negative answer constrains only the affected transformation.

### Later

- Study output buffering separately if allocation or copying remains expensive after these changes.
- Revisit string scanning and dispatch with the same site attribution if they dominate the residual cost.
- Study object construction and escape analysis separately because they need lifetime evidence beyond a property loop.
- Consider shared region projection support only when a second frontend needs the same control and effect contract.
