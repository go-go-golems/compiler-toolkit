---
Title: Can a native JavaScript compiler catch V8 on React SSR
Ticket: CTK-JS-035
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/whole.ts
      Note: Speculation eligibility and lowering
    - Path: repo://ttmp/2026/12/12/CTK-JS-035--enumeration-and-indexed-access/sources/residual.txt
      Note: Native call edges and CTK source sites
    - Path: repo://ttmp/2026/12/12/CTK-JS-035--enumeration-and-indexed-access/sources/timing/js035-039-ssr.json
      Note: Three timing rounds on uu
    - Path: repo://ttmp/2026/12/12/CTK-JS-035--enumeration-and-indexed-access/sources/v8-switch.txt
      Note: Two TurboFan phase sequences and x86-64 instructions
ExternalSources: []
Summary: Trace two TurboFan versions, explain the effect of exception handling on CTK specialization and rank the next experiments against the measured React SSR gap.
LastUpdated: 2026-12-12T15:04:06.242146573-05:00
WhatFor: Decide which changes to the JavaScript compiler and runtime warrant experiments before reconsidering the backend.
WhenToUse: When reviewing SSR performance, TJS specialization, speculative exits and call boundaries.
---

# Can a native JavaScript compiler catch V8 on React SSR?

A React server renderer has just finished writing the children of an HTML element. It has to decide whether to write a closing tag. For a table cell the answer is yes. For an image the answer is no. In the production bundle this decision begins with a switch over 21 string literals. In six renders the native compiler from Compiler Toolkit (CTK) calls a general JavaScript equality routine 208,764 times for this one switch. Node's optimizing compiler emits a sequence of machine-word comparisons that share one checked input.

Both compilers know that strings occur here. Both can generate a word comparison. Both have an optimization for reusing a checked value. To understand the difference we have to follow the program from the exception handling in the surrounding function to the generated instructions, then ask how much of a **3.67-fold difference in execution time** this case could reasonably explain.

> [!summary]
> The current evidence supports keeping CTK's native backend and changing how its JavaScript compiler decides where it can specialize. The first opportunity is to let a locally safe optimization proceed in a function that also contains exception handlers. A second is to preserve the connection between an enumeration, a property name and a field location. Both changes require the compiler to say precisely what happens when a check fails. The available measurements do not establish that these changes, even together, would reach parity with Node.

This article uses a production React server bundle, the experiments in the CTK-JS-023 to CTK-JS-039 series, and a new capture of two compilations of `renderElement`. The accompanying textbook, *Inside V8: The Engineering and Theory of a JavaScript Virtual Machine*, uses the same Node 22.23.5 and V8 12.4.254.21 as the benchmark. Chapters 18, 24 and 29–31 explain the mechanisms we can check directly in this program. Where the text discusses a newer V8 pipeline, the graphs from this executable determine what we attribute to this run.

## 1. Define the performance question

A server can spend time loading the runtime, compiling JavaScript, constructing application data, rendering a page and delivering the result. Our benchmark measures a specific subset of those operations. The distinction matters because the two systems compile at different times.

The program in `tools/bench-js/programs/react-ssr.driver.js` constructs 200 products from a fixed seed. Each has a name, a price, a sale flag, stock and a list of tags. The names contain quotation marks, non-ASCII characters and ampersands. The component tree includes a table, links, inline styles, text that needs escaping and conditional content. In simplified form the driver does the following.

```text
items = makeProducts(200, seed = 12345)
repeat 200 times
    page = createElement(Page, { title, items })
    html = renderToString(page)
print length(html), fnv1aOverCodeUnits(html)
```

The products are reused. The page and its output are generated repeatedly. There is no listening server, network latency or streaming client. The checksum concerns the last string. Equal length and hash are useful differential evidence, although they cannot certify every intermediate result or unexercised exception path.

The benchmark compares Node with native code compiled from the same program. CTK takes a separate training profile with two renders of 50 rows and a different seed. The compiler runs before the timed process. Node parses and compiles the program during execution and can change the machine code as feedback arrives. The timing therefore describes a deployment where the native artifact already exists.

### Two definitions of elapsed time

Request `r4705` ran on CPU 15 of an AMD Ryzen 9 3950X on the host `uu`. Three rounds started a fresh process for every configuration. The recorded clock was 3795–3796 MHz. The scheduler recorded no other cores of scheduled work at the start or end of the timing job. The harness calibrated each configuration with an empty program. All React cells printed `51078 891038458`.

The baseline in every row is CTK with the separate enumeration IR from CTK-JS-033 enabled. The remaining policies are opt-in. Comparing the combined result directly to a default build from another date would introduce changes outside this experiment.

| Configuration | Median process ms | Range of three process times, ms | Change from CTK baseline | Compile s |
|---|---:|---:|---:|---:|
| Node 22.23.5 | 352.66 | 347.42–354.61 | — | Included in process |
| CTK with 033 | 1,300.99 | 1,297.05–1,303.17 | — | 32.42 |
| 035 indexed read | 1,296.75 | 1,293.65–1,302.39 | −0.33% | 33.09 |
| 036 props construction | 1,396.28 | 1,395.11–1,397.77 | +7.32% | 33.06 |
| 037 balanced dispatch | 1,299.86 | 1,298.61–1,302.01 | −0.09% | 33.23 |
| 038 array append | 1,238.36 | 1,235.92–1,240.57 | −4.81% | 31.77 |
| 039 character search | 1,236.02 | 1,232.80–1,243.81 | −4.99% | 31.99 |
| 035 + 037 + 038 + 039 | **1,164.37** | **1,160.06–1,165.43** | **−10.50%** | 34.32 |

A process measurement answers how long the caller waits for a fresh invocation. The raw ratio is 1,164.37 / 352.66, or **3.30×**. CTK starts its empty program in about 2.47 ms. Node's empty process takes 29.56 ms. Startup therefore benefits CTK in this comparison.

The harness also estimates program execution time. Read `jsRunTime` in `tools/bench-js/render.ts` carefully. When a runner supplies an internal timer, the harness uses it for both the program and its calibration. Node reports its compilation and execution inside the process. The native runner supplies process wall time. For each build the harness subtracts the median calibration from the median program measurement.

```text
Node        320.044131 − 3.694217 =   316.349914 ms
CTK base  1,300.993765 − 2.934014 = 1,298.059751 ms
CTK four  1,164.367214 − 2.470955 = 1,161.896259 ms
```

On that definition the ratio falls from **4.10× to 3.67×**. The combined build averages 5.81 ms per render against 1.58 ms for Node. The average includes setup and warm-up amortized over the 200 iterations. We did not time individual renders or measure steady-state request latency. Subtracting Node's empty process from Node's full process produces a different number because it uses a different clock boundary.

### How far is parity?

At fixed Node time, the combined program would have to save 845.55 ms out of 1,161.90 ms, or **72.77%** of its current adjusted time. Getting to twice Node's time still requires removing 45.55%. These are useful intermediate targets because they state how much of the program a proposed change must affect.

Suppose an operation accounts for fraction `f` of elapsed time and its implementation becomes `s` times as fast. If everything else stays constant, the new fraction of the original time is

```text
Tnew / Told = (1 − f) + f / s
```

Even eliminating a component responsible for a quarter of the current time would leave a ratio of about 2.75×. A single compiler change could affect more than one component. For example, making an allocation disappear can remove initialization, write barriers, object loads and collection work. The equation is useful precisely because it makes us specify the rest of the program that we assume will stay unchanged.

For scale, repeating a hypothetical 10% reduction of the *remaining* time twelve times would leave CTK at about 1.04× Node. There is no evidence for twelve independent improvements of that size. The calculation explains why we should look for changes that apply across functions and operations.

## 2. What each kind of evidence establishes

An optimizing compiler can produce multiple versions of a function, duplicate parts of a loop and retain a slow path that never runs. A graph can establish which operations survived a transformation. The execution count of those operations requires a separate observation.

This study uses four kinds of evidence. The measurement unit and program size travel with each result throughout the article.

| Evidence | Input | Question it answers |
|---|---|---|
| Scheduled wall times, r4705 | 200 renders | How long did an actual process take on the timing host? |
| Callgrind self counts and call edges | Six renders, combined native build | Which instructions and calls executed on CTK? |
| CTK-JS-029 native site attribution | Six renders, earlier string-specialized build | Which bytecode comparisons generated those helper calls in that image? |
| Node optimization logs and two filtered TurboFan graphs | 200 renders, diagnostic runs | Which operations, values, control transfers and machine instructions did V8 generate? |

A **self count** charges an instruction to the function whose body contains it. An **inclusive count** on a call edge includes the instructions executed in the callee and its descendants. When array growth invokes the collector, the same collector instructions are part of the growth cost and the collection cost. Summing the two counts double counts work. Recursive rendering makes the problem particularly severe as the same dynamic computation can appear below many active calls.

The combined Callgrind run counted **377,307,951** instructions. Its baseline counted 432,447,193. The reduction of 12.75% and the process time reduction of 10.50% describe two experiments. They agree on direction. Their difference cannot identify a cache effect, an instruction scheduling problem or an exact cost per call. The lengths of the runs differ, and instructions have different costs on the hardware.

The following table uses only self counts from the combined build. Each row describes a distinct body. Some source operations have already been inlined into those bodies.

| Body | Self instructions | Share |
|---|---:|---:|
| GenericStrictEqual | 20,326,278 | 5.39% |
| flushSubtree, direct entry | 18,616,549 | 4.93% |
| retryNode, direct entry | 13,930,843 | 3.69% |
| renderElement, direct entry | 13,806,668 | 3.66% |
| SortedDictionaryEntries | 13,116,348 | 3.48% |
| GetProperty | 12,920,614 | 3.42% |
| renderNode, direct entry | 10,707,495 | 2.84% |
| GrowFastElements | 8,125,486 | 2.15% |
| CallFunction | 7,670,392 | 2.03% |

A flat profile shows a distributed cost. A second grouping produces a different finding. Two callers, `renderElement` and `retryNode`, account for 259,074 of the remaining 335,586 calls to `GenericStrictEqual`, or **77.20%**. Three functions, `renderElement`, `retryNode` and `renderNode`, collectively execute 38,445,006 self instructions, or 10.19%. All three contain exception-handling constructs, and the original Node trace records TurboFan optimizing all three.

This is a reason to examine optimization eligibility. The percentage of instructions eliminated by changing eligibility is unknown. The functions still have to render the page, handle recursion and preserve observable JavaScript behavior. Their self costs include useful work.

## 3. Two compilers with many of the same passes

An intermediate representation, or IR, gives a compiler a vocabulary for describing the program at a particular stage. A JavaScript property load may invoke user code through a getter. A load from a known byte offset performs a memory access. One purpose of the stages between these two operations is to establish when the latter implements the former.

CTK's JavaScript compiler can import the bytecode listing produced by V8. This gives the experiment unusually precise comparison points. The function key combines a function name with a digest of its bytecode. An offset within that function identifies an operation. The compiler may produce several machine instructions or several copies of the operation, so a site key denotes an origin and can have multiple descendants.

```mermaid
flowchart TD
    S["React production bundle"] --> B["Node 22 bytecode"]
    B --> V["V8 execution and feedback"]
    B --> I["CTK imported bytecode IR"]
    T["Separate training execution"] --> I
    V --> F["TurboFan graph with frame states"]
    I --> J["Typed JavaScript IR with bailout states"]
    F --> H["Specialization, inlining and typed lowering"]
    J --> K["Inlining, virtual objects and field access plans"]
    H --> L["Load elimination and representation selection"]
    K --> M["Load elimination and retyping"]
    M --> P["Local transformations and runtime lowering"]
    P --> N["Mid and native backend"]
    L --> O["Lowering and native backend"]
    O --> R["V8 optimized code"]
    N --> A["Ahead-of-time native artifact"]
    R -->|deoptimization| V
```

The diagram shows the parts relevant to this comparison. It omits intermediate V8 tiers and several optimization phases. The graph archives here specifically identify TurboFan. It would be misleading to describe the entire execution as time spent in that tier.

### What CTK already does

Start at `speculateWhole` in `apps/js/src/whole.ts:139–167`. The compiler computes static number types, adds narrower types and call targets from a training profile, and translates the program into typed JavaScript IR, called TJS. A speculative operation relies on a property of the running program that was not guaranteed by the source. A guard tests that property. On failure, the compiler can resume a more general implementation at a recorded program point.

The sequence of operations matters. Inlining a small constructor exposes stores made by the constructor. A later pass can then determine whether the object is ever observed as an object. If only its fields are used, it may represent them as ordinary values and reconstruct the object when a bailout needs it.

| Mechanism | CTK implementation | Relevant restriction |
|---|---|---|
| Profile narrowing | `narrow.ts`, `numbers.ts` | Functions with an exception-handler branch are skipped by the narrowing pass. |
| Hot-call inlining | `inline.ts` | Requires eligible calls and callees. Recursive components, handlers and protected call sites impose limits. |
| Scalar replacement | `virtual.ts` | Tracks eligible fresh objects. A call argument, return or unsupported use can make the object escape. |
| Field specialization | `access.ts`, `layout.ts`, `ics.ts` | Requires a validated prediction about a JavaScript object's layout. |
| Load elimination | `maps.ts` | Reuses known maps and fields until an operation can invalidate them. |
| Representation changes | `retype.ts` | Runs after inlining and field-load elimination. |
| Loop recovery | `whole.ts`, CTK-JS-022 | Selected long loops can enter a second speculative version with wider numeric assumptions. |
| Machine-independent optimization | `packages/mid/src/opt/` | Works with the operations and effects still visible after JavaScript lowering. |

The question “does CTK implement escape analysis?” therefore has a less useful answer than “does the object allocated at this bytecode position reach the pass in a form the pass can eliminate?” The same distinction applies to inlining, check elimination and specialization.

### What information can survive a call?

CTK's `maps.ts` maintains facts about values and heap locations. In static single assignment form, each use names a particular definition. If a test establishes that an immutable value is an internalized string, the compiler may reuse the result wherever the check must already have succeeded. A block that every execution must pass through to reach another block is said to *dominate* it.

Mutable fields require a second proof. Two references can denote the same object. A store through either reference can invalidate a previous load. An unknown call may invoke a getter, change a prototype or mutate an object through an alias. CTK conservatively forgets its object facts across many such operations. A speculative operation whose slow path leaves the optimized region has different consequences from an operation whose slow path runs arbitrary JavaScript and returns.

That last distinction will explain both the small result for indexed access and the risk of broadening it incorrectly. First we can observe the simpler case of an immutable string.

## 4. A closing tag, from JavaScript to x86-64

Consider a product table cell. The renderer receives a type such as `"td"` and a bag of properties. It emits the opening tag, renders the children recursively and restores the parent's formatting state. It now decides how to close the element. The same code also handles tags that require special treatment, including document structure and void elements.

In the pinned bundle the string branch starts at line 3875. A `try/finally` at 3905–3914 temporarily changes `task.blockedSegment`. The switch begins at 3921, after that protected block. Here is a shortened rendering of its control flow, with the parent formatting context named parent. The complete list of labels matters for the count below.

```text
switch type
    title, style, script, area, base, br, col, embed, hr,
    img, input, keygen, link, meta, param, source, track, wbr
        leave this closing-tag block
    body
        if parent.insertionMode <= 1
            record hasBody and leave
    html
        if parent.insertionMode == 0
            record hasHtml and leave
    head
        if parent.insertionMode <= 1
            leave
otherwise, or after a case that still requires a closing tag
    chunks.push(endChunkForTag(type))
```

A `"td"` matches none of the cases. All 21 tests execute. The end-tag helper looks up the tag in a JavaScript Map. On a cache miss it builds `"</" + tag + ">"` and remembers it. The switch and the helper both use the same string. That detail becomes important when we examine the inlined graph.

### How a script becomes a measured site

The CTK stage capture identifies the function as `renderElement#2ad511063387`. The comparison sequence uses feedback slot 175. A slot holds observations accumulated during execution. A site identifies one instruction in the function. Multiple instructions can share a slot, as these three do.

```text
1229    LdaConstant [43]
1231    TestEqualStrict a3, [175]
1234    Mov a3, r15
1237    JumpIfTrue [144]
1239    LdaConstant [44]
1241    TestEqualStrict r15, [175]
1244    JumpIfTrue [137]
1246    LdaConstant [45]
1248    TestEqualStrict r15, [175]
```

The training profile reports 17,718 comparisons at slot 175 with operand category `string`. That figure covers all the uses of this slot during the small training workload. It says nothing about how frequently a particular case matched. For that, use the bytecode offsets and native counts of the same build.

CTK removes the move in its value representation. In TJS all 21 comparisons read the same definition, `%a3`. The first three look like this in the CTK-JS-029 archive, with the intervening block labels abbreviated.

```text
%958 = string_constant "title"
%959 = generic_compare strict_eq %a3, %958
br %959, b1381(), b1239()

b1239
%960 = string_constant "style"
%961 = generic_compare strict_eq %a3, %960
br %961, b1381(), b1246()

b1246
%962 = string_constant "script"
%963 = generic_compare strict_eq %a3, %962
```

The runtime function `GenericStrictEqual` handles immediate integers, boxed numbers, strings and other heap values. Only after resolving those cases can it ask `StringEqual` to compare the strings. The latter already knows how to recognize identical values, unequal lengths and a pair of distinct canonical strings. Performing those checks inside the helper means the caller enters the helper at every case.

The stage archive associates each machine call with an original bytecode site and the measured cost below that call. Grouping by offset first, then selecting the comparisons sharing slot 175, gives the following distribution.

| Case group | Bytecode offsets | Calls per site | Total calls |
|---|---|---:|---:|
| First 18 literals through `wbr` | 1231–1353 | 9,942 | 178,956 |
| `body` | 1360 | 9,942 | 9,942 |
| `html` | 1367 | 9,936 | 9,936 |
| `head` | 1374 | 9,930 | 9,930 |
| All 21 | | | **208,764** |

The mean is 20.998 comparisons per switch entry. This number follows directly from 208,764 / 9,942. Almost every entry reaches the end. The first 18 labels share an exit, but every literal still has to be distinguished from the common non-matching values under the original lowering.

The 21 calls together accounted for 19,327,656 inclusive instructions. All strict equality calls from `renderElement` accounted for 19,636,536 instructions and 225,924 calls. That places **92.4% of these calls and 98.4% of this caller's equality instructions** in one source construct. The distinction between count and cost matters because the other tests often compare cheaper kinds of values.

The later combined binary has the same aggregate edge, 225,924 calls and 19,636,536 instructions. It accounts for 5.20% of that process's instructions. This corroborates the continuing importance of the caller. The individual site counts above belong to the earlier archive. I did not carry machine addresses from one executable into another.

### Why the existing CTK optimization does not fire

An internalized string is the canonical representation for its text. If both operands are known to be canonical, two different string identities imply different text. JavaScript also permits equal strings with different storage. A string assembled from input can have exactly the text `"title"` without sharing its literal's identity.

CTK-JS-029 handles the distinction. It inserts `check_internalized_string` before a qualifying comparison and reuses the checked value in dominated comparisons. A miss transfers to generic execution before the comparison, where equality by content is available. In `getChildFormatContext` the archived result shows one guard and fourteen identity comparisons. The same table gives zero guards and zero identity comparisons for `renderElement`.

Follow the predicates in `apps/js/src/whole.ts`. The important conditions, with incidental details removed, are

```text
wholeFunction, around line 534
    speculated = a speculative typing exists
                 and the function has no catch_branch

speculative, slowBails and stringSite, around lines 802–825
    speculative = outside generic copy and speculated and liveness available
    slowBails   = speculative and not widened and site has not failed
    stringSite  = slowBails and feedback is a string-only strict comparison

strict_eq selection, around line 902
    if one operand is a string literal and stringSite
        emit identity comparison of checked subject and literal
    else
        keep generic comparison
```

There are 55 `catch_branch` operations in this function's captured TJS. These are control-flow instructions associated with exceptional successors. They do not count source-level catch clauses or thrown exceptions. The existence of even one such instruction makes the function fail the first eligibility test. The training profile has already furnished the string evidence that the later predicate would examine.

The restriction has a concrete reason. CTK associates the handler with the block's terminating branch. A newly inserted guard can split a block. An operation before the split can lose its original exceptional successor if control flow is reconstructed incorrectly. The comment at `narrow.ts:19–21` identifies this danger. At `whole.ts:1625–1644` the lowerer distinguishes an exception going to the current handler from one propagated out of the function. A misplaced edge can silently choose the wrong behavior.

Consider an ordinary JavaScript program that makes the error visible.

```js
function classify(object) {
  let tag
  try {
    tag = object.tag
  } finally {
    object.finish()
  }
  return tag === "title" || tag === "style"
}
```

Reading `object.tag` may invoke a getter that throws. The cleanup must run even then. If reading succeeds, cleanup may itself throw. If both succeed, a failed fast string check must not repeat the getter or the cleanup. The comparison region begins only after those operations have completed. A local fast path can use the already computed `tag` at that point and rejoin the original comparison on a miss.

In the renderer this distinction spans many other calls. A conservative choice made for exception safety in one part of the function determines whether a disjoint, non-throwing comparison sequence can be optimized. Section 10 describes how to specialize that sequence while preserving the original handler edges.

## 5. The same switch in two TurboFan compilations

A V8 log entry saying that a function was optimized tells us which compiler ran. It does not establish which instructions ran or how the compiler implemented a particular expression. The older site record for `renderElement` reported zero decoded TurboFan graphs. To answer the comparison question I captured the function again with the pinned Node executable, using `--trace-turbo --trace-turbo-filter=renderElement --trace-opt --trace-deopt`.

The diagnostic execution produced two complete graph archives and the expected checksum. The trace made compilation synchronous. The durations printed by this run have no place in the timing table. The numbered compilations, 7 and 18, and their node IDs identify this capture only.

### From the first test to the last checked value

Begin with bytecode offset 1231. The first graph contains node 292, `JSStrictEqual[FeedbackSource(#175)]`. Its inputs include node 5, `Parameter[4]`, and node 288, the heap constant for `"title"`. V8 counts the receiver among its parameters. CTK's `%a3` names the same fourth explicit argument.

After typed lowering the first comparison becomes `ReferenceEqual` with a checked string as its first input. At this point the compiler has introduced 21 checked values for the 21 comparisons. Each is locally justified. The previous case failed to match, yet its successful check is still valid along the path to the next comparison.

The following table is from the second compilation. Counts of checks, field loads and allocations refer to live nodes in the whole function graph. The distinct subject column follows exactly the 21 comparison nodes selected by their original bytecode offsets.

| Recorded phase | First arm | Distinct first inputs of the 21 arms | Internalized string checks | Map checks | Field loads | Allocate nodes |
|---|---|---:|---:|---:|---:|---:|
| Typed lowering | ReferenceEqual | 21 | 21 | 47 | 42 | 2 |
| Loop peeling | ReferenceEqual | 21 | 21 | 47 | 42 | 2 |
| Load elimination | ReferenceEqual | **1** | **1** | **25** | **35** | 2 |
| Escape analysis | ReferenceEqual | 1 | 1 | 25 | 35 | 2 |
| Simplified lowering | Word64Equal | 1 | 1 | 25 | 35 | 2 |
| Early optimization | Word64Equal | 1 | 1 | 25 | 35 | 2 |

The decisive transition occurs between `V8.TFLoopPeeling` and `V8.TFLoadElimination`. We can make a stronger statement than “twenty checks went away.” In the last recorded graph of this form all 21 word comparisons take **node 1003** as their first value input. The other input is the constant for that case. Node 1003 is a `CheckInternalizedString` whose origin identifies `JSTypedLowering` and node 292. The first compilation has the same structure, using checked node 962.

```mermaid
flowchart TD
    X["Parameter 4, tag"] --> P["CheckedTaggedToTaggedPointer 1091"]
    P --> C["CheckInternalizedString 1003"]
    C --> T["Word64Equal 292"]
    L1["title 288"] --> T
    C --> S["Word64Equal 298"]
    L2["style 297"] --> S
    C --> H["Word64Equal 396"]
    L3["head 395"] --> H
    C --> A["StringLength 1039"]
    C --> B["StringConcat 1043"]
    subgraph Inlined_helper
        A
        B
    end
```

Only three arms are drawn. The arrows are value dependencies. Node numbers refer to compilation 18. They do not mean the processor executes every arm unconditionally. There are 28 `Word64Equal` nodes in the final graph as a whole. Counting all 28 as tag comparisons would have overstated this optimization. The data inputs and bytecode origins resolve the ambiguity.

Two additional observations help interpret the pass names. First, the load elimination phase also reduces the number of map checks by 22 and the number of field loads by seven in this graph. These are net changes across the function. Some nodes can be on rare paths. Second, the two explicit `Allocate` nodes remain two across the escape-analysis phase. This capture gives no count-based evidence that escape analysis removed those allocations. It cannot establish that escape analysis is unimportant elsewhere.

### What inlining contributed

Both compilations record six inlining decisions. An inlining record names the source function and the parent context into which the compiler put its body. Following those records produces this tree.

```text
renderElement
    endChunkForTag
    finishFunctionComponent
        renderNodeDestructive
            pushComponentStack
    renderWithHooks
        resetHooksState
```

The `endChunkForTag` helper is particularly instructive. Its miss path constructs the closing tag from a prefix, the tag and a suffix. Node 1039, `StringLength`, and node 1043, `StringConcat`, both use checked node 1003. Their source positions identify inlining ID 0, which resolves to `endChunkForTag`. The same checked string is available in the caller's case tests and the callee's string construction.

In the combined CTK profile, `renderElement#direct` calls `endChunkForTag#direct` 9,930 times. CTK's inliner operates on eligible hot direct calls, applies bytecode budgets and rejects certain exception and recursion cases. The dynamic call edge establishes that a call survived in CTK. The inlining record establishes that V8 expanded this helper at a call site in the renderer. To establish the precise rejection reason for this call we would have to inspect the decision at that call site. It is unnecessary to assume that the handler restriction alone explains every difference.

Inlining does more here than save call and return instructions. It exposes an input in one scope to a proof established in another. There is an important qualification. Once the end-tag cache is populated the concatenation may run infrequently. The shared input establishes what is available to the optimizer. We have no dynamic V8 count for this miss path.

### What the processor receives

The V8 archive includes x86-64 disassembly. Here is a shortened transcription of the second compilation, preserving relative offsets, with addresses replaced by names. Earlier instructions have established the conditions under which the heap value can be read.

```text
9d6   movq      rbx, [rbp+0x30]
9da   movq      rax, [rbx-1]
9de   movzxwl   rax, [rax+0xb]
9e2   testl     rax, 0xffffffa0
9e7   jnz       slow_path
9ed   movq      rax, title_literal
9f7   cmpq      rax, rbx
9fa   jz        exit_group
a00   movq      rax, [r13+0xae8]     style root
a07   cmpq      rax, rbx
a0a   jz        exit_group
a10   movq      rax, [r13+0x12f8]    script root
a17   cmpq      rax, rbx
a1a   jz        exit_group
```

The subject remains in `rbx`. Each of these case tests obtains a literal, compares it to the subject and branches. The selected code is still a linear sequence. One might have predicted that a faster compiler would replace the switch with a balanced tree or a hash table. Here a major difference lies in what each comparison costs.

A repeated arm from the combined CTK assembly has a different shape. In this particular image `__ctkw_f672` is the direct renderer entry and `__ctkw_f175` is `GenericStrictEqual`. The names come from this binary's own `.so.names.json` file.

```text
.L__ctkw_f672_1528
    mov  esi, 246113
    call __ctkw_f175
    mov  rdi, QWORD PTR [r15 + rbx + 24]
    mov  rbp, QWORD PTR [r15 + rbx + 40]
    test eax, eax
    jne  .L__ctkw_f672_1615
```

The instructions after the call include reloads. A profile confined to the equality helper misses these caller-side instructions. Conversely, the existence of a reload does not prove a poor register allocation decision. Some values must remain available across a runtime call and potentially across movement of heap objects. Removing the call can change both the need for a reload and the set of live values.

This is why the 0.09% process difference for the balanced-dispatch experiment is consistent with a substantial remaining comparison cost. That experiment takes chains that already contain `string_identity` on a checked subject. The 21-arm switch never acquires that form. Its position in the compiler determines what the experiment can reach.

## 6. What changed after V8 deoptimized?

A failed assumption can transfer an optimized activation back to a representation that knows how to execute the general case. V8 calls this deoptimization. Its compiler records a frame state describing the logical JavaScript values needed at a particular bytecode position. If several functions have been inlined, more than one logical frame may have to be reconstructed. Chapters 24.4–24.8 of *Inside V8* explain the distinction between leaving optimized code immediately, handling a return to invalidated code and reconstructing values.

The first compilation of `renderElement` contains an explicit exit at bytecode offset 1386. This offset is after the last tag comparison, at 1374. The relevant bytecode is `GetNamedProperty r3, [39], [176]`. At this position the renderer is deciding how to process the document body. It needs the parent's `insertionMode`.

| Evidence | First compilation, 7 | Second compilation, 18 |
|---|---|---|
| Bytecode position | 1386 | 1386 |
| Initial operation | `Deoptimize` for insufficient named-access feedback | `JSLoadNamed` for `insertionMode` |
| Final recorded graph | Exit with frame state for 1386 | `CheckMaps` 544 and `LoadField[+24]` 545 |
| Shared string value | 962 | 1003 |
| Word comparisons consuming it | 21 | 21 |

The first graph's node 408 has a value input from frame state 407. The execution log reports an eager deoptimization at 1386 for insufficient feedback on a named access. Two lazy deoptimization entries for that optimized code appear at 1200 and 79. The log gives their reason as unknown. It would be incorrect to count three failed tag checks. The original unfiltered optimization log independently shows the first optimization at line 58, the eager exit at 88 and completion of another optimization at 117.

In the second graph, the origin of the named load leads to nodes 544 and 545. Both name the reducer `JSNativeContextSpecialization` during `V8.TFInlining`. This attribution is more precise than saying that “the inliner fixed the property access.” An optimization phase can run several reducers. The reducer and the node origin tell us which rewrite produced this pair.

The surviving map check verifies the receiver's layout. The field load then uses a byte offset valid for that layout in this V8 build. The offset `+24` is not a constant CTK should copy. CTK has its own object layout, and the two systems must derive their addresses from their own representation rules.

There are two independent lessons. The first optimized version already had efficient string comparisons before this exit. Later feedback changed a previously unsupported property read while preserving the string optimization. A compiler can gain a great deal by specializing regions already justified by training, even when it has no way to recompile. Adaptive recompilation is valuable for sites where the additional evidence actually changes the decision.

## 7. A second mechanism in the property loops

The renderer spends much of its time moving values between ordinary JavaScript objects. A call to `createElement` selects properties from the caller's configuration object. Later the server renderer enumerates the resulting props to decide which attributes to write. A property name can move between different objects even though each individual loop has a particularly useful local relationship.

```js
for (const key in props) {
  if (!Object.prototype.hasOwnProperty.call(props, key)) continue
  const value = props[key]
  writeAttribute(key, value)
}
```

In this simplified example the name used by the load came from the same object's enumeration. If the object still has the expected layout and the property is a data field, the enumeration can tell the compiler where to find the field. A compiler examining the load in isolation has to solve a more general problem.

### A map, a descriptor and an enumeration cache

A map in the engine's object model records a layout shared by objects. It is distinct from JavaScript's `new Map()` collection. For an ordinary object with fast properties, descriptors associate names with attributes and storage information. An enumerable data property occupies a specific place. The object supplies its value. An accessor requires a getter. Dictionary-backed properties have a different representation in which the shared map alone cannot identify one object's complete set of keys.

The V8 team's [Fast for-in in V8](https://v8.dev/blog/fast-for-in) explains why a map can lead to a shared enumeration cache. For eligible shapes the engine can keep the ordered names that pass the enumerability filter. The underlying descriptor can still tell the engine where each value lives. Indexed elements, prototype names, deletions, accessors and dictionary objects complicate this procedure. The [V8 property representation article](https://v8.dev/blog/fast-properties) describes the distinction between fast named properties and dictionaries.

The trace-repl joins in CTK-JS-027 provide concrete evidence for this particular application.

| Function | Preparation and next | Keyed read | V8 operation |
|---|---|---|---|
| `pushStartGenericElement` | 30, 40 | 66 | `LoadFieldByIndex` nodes 226 and 466 |
| `exports.createElement` | 38, 48 | 107 | `LoadFieldByIndex` nodes 278 and 446 |

At both reads ordinary keyed feedback reports `MEGAMORPHIC`. This means that the ordinary feedback category at that site provides no useful small set of cases for specialization. Yet the for-in feedback reports `EnumCacheKeysAndIndices`. The value input of node 226 comes through a conversion from an element loaded by node 225. Its object input is the props parameter. Following both inputs explains how V8 can perform a field read at a site with unpromising load feedback.

This is another reason to keep JavaScript relationships visible in an IR. A list of the ten hottest individual bytecodes would tell us which operations were expensive. It would give little guidance on what facts another bytecode could supply.

### What the separate IR achieved

CTK-JS-033 constructs a small local graph for one enumeration and replaces a general chain walk by a guarded own-key operation. The important rule is easy to write. It is harder to justify. An inherited property can be enumerable. An own property can shadow an inherited name even if the own property is non-enumerable. A receiver whose immediate prototype contributed no enumerable keys on the last call can acquire them before the next call.

The implementation in `apps/js/runtime/keys.rtq:179–199` accepts a null prototype directly. On a short prototype chain it computes the parent's enumerable string keys and, if there are none, returns the receiver's own keys. Otherwise it delegates to the original operation.

The combined run exposes the remaining work.

| Dynamic operation in six renders | Count | Inclusive instructions |
|---|---:|---:|
| Entries to `SSREnumerate` | 18,396 | 37,972,242 |
| `SSREnumerate` calling `OwnPropertyKeys` | 36,792 | 36,500,562 |
| All `OwnPropertyKeys` calls to `SortedDictionaryEntries` | 18,396 | 13,668,228 |
| All `OwnPropertyKeys` calls to `AllocateJSArray` | 73,596 | 4,562,952 |

These rows are nested. The first row is about **10.06%** of this build's instructions. The second row alone accounts for most of the first. There were six additional calls to `OwnPropertyKeys` outside the specialized enumerator. Across all 36,798 calls the implementation allocated two arrays per call. The source constructs `keys` and `symbols` before choosing which names the caller requested. The enumerator requests only strings.

In the same profile, the entire program entered `AllocateJSArray` 89,993 times. The 73,596 entries from `OwnPropertyKeys` are **81.78% of calls to that particular helper**. This percentage describes one allocation entry point. It cannot establish a share of allocated bytes, all heap objects or elapsed time. It does show why an optimization of enumeration can also change allocation behavior.

There are exactly as many dictionary sort calls as specialized enumerations. It is tempting to conclude that the parent is a dictionary and is sorted once on every iteration. The call edge lacks receiver identity. The equality of the counts does not establish which object triggered the sort. Splitting on parent versus receiver, and checking whether the result is empty, would distinguish two different implementation projects.

1. If most sorts come from proving the same prototype contributes no enumerable names, the direct improvement is a reusable proof about that prototype. CTK already has a prototype epoch, a counter that changes on relevant mutations of marked objects. The implementation must first audit whether every mutation that affects this particular proof changes the counter, including indexed changes. A receiver's map by itself cannot certify the absence of inherited enumerable keys.
2. If most sorts come from mutable receiver dictionaries, a descriptor cache for fast objects would miss the important case. The next investigation should identify where those objects enter dictionary mode and why. A reusable cache for mutable dictionary entries needs an invalidation mechanism specific to their contents.

The smallest independent change would avoid allocating the symbol list for a strings-only query. This can reduce work even in the absence of cacheable objects. It still requires measuring whether the array construction survives later optimization, and whether the change matters to process time.

### Why indexed access helped so little

CTK-JS-035 matches a relationship between values in the TJS graph. In the code below `o` is the same SSA value at both occurrences. The local operation carries the enumeration position to the property read.

```text
read(o, key = next(o, position, keys))
    becomes
checked_read(o, key, position)
```

The position is a candidate descriptor number. The runtime reads the current map at the original access, checks bounds, matches the descriptor name and requires an ordinary field. It then uses `LoadField`, which knows the representation of a field. If any check fails it uses `JSGetKeyed`. This is essential when the object has changed since enumeration.

In the measured build, `exports.createElement` entered `SSRGetEnumerated` 10,824 times and all 10,824 reached `LoadField`. Meanwhile `pushStartGenericElement` still called `JSGetKeyed` 13,542 times. The protection in `apps/js/src/ssr-indexed.ts` deliberately excludes a `keyed_load` whose slow path bails out.

Why should the behavior of the slow path determine whether we can speed up a successful read? Consider this sequence.

```js
const before = other.x
const value = props[key]
const after = other.x
consume(before, value, after)
```

Suppose the current compiled operation guarantees that a successful fast path is a plain field read, and that any other case leaves the speculative region. The compiler could have already replaced `after` with `before` on the continuing path. Suppose we later substitute a helper whose fallback runs a getter and returns to that same path. A getter could change `other.x`. The earlier optimization has become invalid, even though the helper in isolation returns exactly the JavaScript value of `props[key]`.

There are two valid designs. Keep the operation's existing exit and branch to it before any effect on a miss. Or move the transformation before the analysis that reuses heap facts and describe the full effect of the returning call. The first retains more facts and is the smaller change for sites that already have an exit. The second can work when a returning fallback is desirable, at the cost of a weaker analysis after that fallback.

This example identifies a requirement for local IR design. A transformed read must describe its successful value, the effects visible to its successors and the control destination of a failed assumption. A correct implementation of the value alone is insufficient.

## 8. Why fewer stores made rendering slower

The props experiment is an instructive counterexample to counting eliminated IR operations. It produced the smallest native artifact of the five policies and the slowest execution. It reduced work in a focused construction example while increasing total instructions by 4.17% and process time by 7.32% on the renderer.

A fresh object is initially private to the code constructing it. CTK-JS-036 describes the construction prefix in a local IR with `fresh`, `define` and `read` operations. A use exposing the object outside that prefix ends the proof. When a literal first defines a property with `undefined`, then overwrites it with an already available value, the pass may substitute the later value into the earlier definition. It preserves the key's first position in the object. It also forwards an eligible read of a field whose latest value is known.

```text
state0 = fresh()
state1 = define(state0, "insertionMode", undefined)
state2 = define(state1, "insertionMode", mode)
result = read(state2, "insertionMode")

candidate when mode is already available
state1 = define(state0, "insertionMode", mode)
result = mode
```

For a private own data property with no intervening observation these sequences can give JavaScript the same result. A second consideration arises once another compilation phase has predicted how the first sequence will lay out the object in memory.

### The representation contract

CTK uses a **claim** to describe what a predicted layout must support. A field claim can specify a location and how to interpret the contents at that location. A **map cell** records an actual runtime map that has passed validation. Its fast path can accept later objects with that map, subject to the claim's dependencies. A failed check can require another fill or a bailout to generic code.

The format context in the pinned bundle at lines 894–900 contains `insertionMode`, `selectedValue`, `tagScope` and `viewTransition`. In the training data the corresponding literal path `m182` marks those properties as placeholders. The layout model at `layout.ts:119–126` uses the initial `undefined` definition as evidence for a tagged field. A tagged value encodes enough information for the runtime to distinguish such cases as a small integer and an object reference.

The runtime function `RepresentationOf` at `runtime/maps.rtq:139–145` can select its double representation when the first value is numeric. The field handler encodes that choice. `ValidateClaim` at `runtime/ics.rtq:751` compares the computed handler to the predicted handler. The first write is therefore relevant to a later optimization even when no JavaScript expression can read the intermediate value.

The measured consequences are unusually clear at a downstream caller.

| Calls from `getChildFormatContext` in six renders | Baseline | Props enabled |
|---|---:|---:|
| `FillMapCell` | 1 | 9,942 |
| `GenericStrictEqual` | 0 | 139,350 |
| `createFormatContext` | 24 | 7,266 |

An earlier property access can fail and lead execution into a generic version of the remainder of the function. The previously optimized tag switch is then bypassed. It is possible for a transformation of object construction to increase the cost of string comparisons without changing a single comparison expression.

The counts establish the change in behavior. The specific field-representation mismatch is a hypothesis supported by the implementation. We have no paired log of the exact expected and actual handlers for this failing claim. Multiple calls to `FillMapCell` alone cannot tell us how many validations returned false or which condition failed.

The next experiment should isolate the two transformations. Keep the original first definition and enable only read forwarding. Separately substitute the numeric first definition. For the first affected fill, record the key, expected and actual handler, field representation and reason for rejection. If the handlers agree, the explanation must change. If they disagree on representation, preserve the placeholder when needed or recompute layout from the transformed construction. Changing the validator to accept incompatible representations would sacrifice correctness.

This is also a reason to consider phase order. `compileWhole` invokes `speculateWhole` before it calls `selectProps`. Existing access plans may already depend on the construction sequence that a proposed optimization rewrites. Either the pass must preserve that dependence, or it must arrange for affected plans to be recomputed.

## 9. What the two successful runtime changes teach us

React SSR does enough repeated work in arrays and strings for relatively small guarded implementations to affect the whole benchmark. Both successful changes use the existing runtime, and both leave general JavaScript behavior available. Their scope is deliberately narrow enough to understand when a direct implementation is legal.

### Appending output chunks

An ordinary JavaScript array can have holes, a non-writable length or an inherited setter. The expression `chunks.push(a, b)` must evaluate its arguments in order, produce the correct return value and preserve observable behavior if the operation fails. A helper that grows storage before testing whether an inherited setter must run can already have changed observable state.

CTK-JS-038 selects a specialized implementation for one invocation of the builtin. It guards the standard packed tagged array map, the expected prototype chain and the absence of indexed storage on those prototypes. It verifies the length bound. Then it grows the backing storage if needed, obtains the current elements array, copies the evaluated arguments and publishes the new length. From the start of copying to publication it performs no JavaScript calls or allocations.

```text
if receiver or prototype assumptions fail
    return originalPush(receiver, arguments)
if length plus count exceeds supported capacity
    return originalPush(receiver, arguments)
reserve storage if needed
slots = current storage after reservation
copy already evaluated arguments into slots
publish length
return length
```

The measured isolated variant had 46,874 requests and 19 transfers to the original implementation. In the combined profile `CallFunction` still enters `SSROutputPush` 46,874 times. The helper called `GrowFastElements` 94 times. The isolated variant removed 4.81% of wall time while leaving the call boundary in place.

The earlier V8 graphs for `pushStartGenericElement` include `MaybeGrowFastElements` and `StoreElement` at append sites. A second CTK experiment could expose the checked append directly in the caller so that the optimizer sees the receiver, the count and the stores. It would have to verify that the property lookup still identifies the expected builtin and that argument evaluation did not invalidate assumptions. Combining consecutive JavaScript calls introduces a harder problem because another operation may observe the intermediate length.

Notice how collection complicates interpretation. The isolated push helper accounted for 18,371,964 inclusive instructions. The same helper in the faster combined process accounted for 23,887,542. In the latter process, growth can trigger the allocator's slow path. The choice of which allocation crosses the heap limit affects where collection appears. The correct comparison for the whole intervention uses process totals. A caller's inclusive cost is useful for locating the event.

### Searching for the first escapable character

The renderer has a common case where a string contains no characters requiring escaping. Finding the first relevant character establishes whether the general escaping loop has any work to do. That question is simpler than implementing all JavaScript regular expressions.

CTK-JS-039 recognizes the exact flag-free class containing double quote, single quote, ampersand, less-than and greater-than in the supported order. It selects a scalar loop at the call from `RegExpBuiltinExec` to the raw matching implementation. Because the builtin is shared, the actual invocation must still check the expression's source, flags, capture format and starting position. The public protocol, including user-defined `exec` and observable `lastIndex` handling, remains outside this region.

The loop works in UTF-16 code units. In `"😀a&<"` the emoji occupies two code units. The ampersand starts at offset three. The successful result contains bounds [3, 4). Returning a Unicode code point index here would give the consumer an incorrect position.

The isolated run sent 13,279 calls through the new helper. Of these, 1,222 used the general matcher. The remaining 12,057 avoided the generic search. The count of `RegExpMatchAt` calls fell from 84,651 to 1,241, and the wall-time reduction was 4.99%. The change does not implement vectorized character search or replace the full HTML escaper. The measurements justify a specialized search on this input. They do not establish what algorithm V8 used for this exact regular expression.

### How much IR is justified?

The local append graph verifies an order of effects. The local scan graph describes one set of code units and one first-match operation. For a single hard-coded implementation a direct selector could recognize the same condition. A new graph is most useful when it can express several relationships that are hard to check reliably after lowering, or when several legal implementations depend on the same verified input.

The enumeration read provides such a relationship between two source operations. The guarded switch provides another between a common subject, multiple tests and original exits. A scanner that accepts only one exact spelling and always selects the same helper has less need for a specialized language. The runtime implementation did most of the work in the measured experiment. This distinction allows the project to retain the useful optimizations without committing the shared compiler to every experimental operation.

## 10. What would justify a change in architecture?

A rewrite has to explain which existing constraint prevents an important optimization. There are several plausible constraints in CTK. They differ in how directly the evidence points to them and in the cost of removing them.

### Choosing where to speculate

CTK's most concrete restriction in this investigation is the interaction between speculation and exception handling. The V8 team describes the historical design issue in [Launching Ignition and TurboFan](https://v8.dev/blog/launching-ignition-and-turbofan). Its earlier compiler Crankshaft “was not designed to optimize JavaScript code using structured exception handling.” The relevant engineering choice for CTK is how to represent the normal and exceptional continuations of an operation when a transformation changes block boundaries.

For the specific tag tests the simplest experiment is a local guard with a returning fallback. Ordinary strict equality on already evaluated values does not invoke JavaScript conversion hooks. Restrict the region to a chain of comparisons against canonical string constants, with one unchanged subject, unambiguous entry, original case exits and a default exit. Keep the original comparisons available for every other input. The following is a design sketch. This article adds no production pass.

```text
extract the original chain from its first comparison
require each intermediate block to have one predecessor
require each intermediate value to be private to the chain
require constant canonical string labels and the same subject
preserve the first matching exit and the original default

at the old first comparison
    if subject is not a canonical string
        enter the original chain using the existing subject
    for each arm in original order
        if subject has the same identity as arm.literal
            transfer to the original hit exit
    transfer to the original miss exit
```

This plan can initially keep linear order, the same order we observed in V8. A good first implementation reuses the literal checks and exit-validation logic already in `ssr-dispatch.ts`. That code currently expects an existing checked value. The new input form would recognize a generic comparison sequence, verify the region separately and introduce a local guard. A plain `typeof x === "string"` would be insufficient. The common subject may have arrived from a concatenation or a slice.

The safe first domain excludes incoming control transfers into the middle of the chain, arbitrary case expressions, duplicated values with ambiguous exit semantics, effects embedded between tests and jumps requiring unmodeled block arguments. The compiler can leave these chains unmodified. A failed guard must transfer to the old chain after all earlier effects. No cleanup code may run twice.

The focused differential should include a dynamically constructed string equal to a literal, a non-string reaching the generic path, an unknown tag, cleanup that increments a counter and a getter that throws. A valuable negative test has a side effect in a case expression. That case must stay observable even if later cases are strings.

At this point a benchmark can answer a concrete question. Does enabling this one region remove ordinary equality calls from offsets 1231–1374 without increasing unrelated runtime work or code size enough to offset the benefit? The answer might be small. A small result would still separate the cost of eligibility from the cost of choosing a dispatch algorithm.

### Generalizing when operations can throw

Specializing arbitrary property loads and inlining arbitrary calls inside a protected region require a stronger model. A compiler needs to distinguish successful completion, an actual JavaScript exception and a failed speculative assumption. The last event need not throw anything.

```mermaid
flowchart TD
    A["Inputs evaluated exactly once"] --> G{"Fast-path assumptions hold?"}
    G -->|yes| F["Specialized operation"]
    G -->|no| R["Resume generic operation at recorded state"]
    F -->|normal| C["Normal continuation"]
    R -->|normal| J["Generic continuation with valid facts"]
    F -->|if it can throw| H["Original handler with pending exception"]
    R -->|throws| H
    H --> K["Catch or finally semantics"]
```

The two normal continuations may rejoin only where their facts agree. If the generic operation can execute arbitrary JavaScript and return, the join must forget every heap fact that the call may invalidate. If the miss exits the optimized region permanently, the optimized successor can retain stronger information.

The smallest general repair is to preserve exceptional edges when splitting blocks in the JavaScript compiler. The implementation should identify the active handler for every potentially throwing operation, transfer the original live values to its exceptional successor and retain frame state for a separate bailout. A guard inserted between operations must not change which handler receives an earlier exception. Inlining adds the requirement to distinguish callee-local handlers from propagation to the caller.

The clearest test of a proposed representation is a transformation that splits a protected block around two calls with different observable effects. Force a guard miss between them. Then exercise a throw from each call independently and a throw during cleanup. Compare results, effect order, receiver values and cleanup counts with Node. Only after this works should one remove the whole-function restriction across a broader class of operations.

*Inside V8* §30.3 describes how the optimizing compiler connects exceptional projections of inlined operations to the caller's handler. In our capture the interesting switch follows the protected region. Seeing the function optimized demonstrates that V8 can optimize this function despite its handlers. It does not prove a particular throwing call was inlined inside the protected portion. That finer claim would require its own origin and control-edge evidence.

### Feedback, guards and invalidation

A profile is a record of observations. It does not guarantee that the next object has the same map or that a property on a prototype still has the same value. An implementation can test an assumption every time it depends on it. Another design records the dependence and makes mutation invalidate the optimized code or the cached fact. The textbook develops these two strategies in §24.3, and V8's [description of known node information](https://v8.dev/blog/maglev) gives another example of the distinction.

CTK already has a partial mechanism in `runtime/ics.rtq`. Dependent holders are marked, and relevant shape changes advance a prototype epoch. A cache entry that relies on an earlier epoch has to be checked again. A coarse epoch can discard unrelated facts. A more selective dependency scheme would also cost memory, mutation-time work and additional GC integration. The current evidence gives no reason to build an entire dependency registry before measuring how often coarse invalidation actually occurs.

Two counters from the combined run illustrate what to ask next. There were **48,325** calls to `LoadICMiss`, but only **87** calls to `FillMapCell`. These are different mechanisms. An inline-cache miss handles a lookup outside a site's installed entries. A map-cell fill tries to validate a predicted layout. `pushStartGenericElement` and `exports.createElement` together account for 26,823 of the load-cache misses. To choose a fix, identify the keys, receiver maps and reasons for those misses. Repeated absence, a changing getter, dictionary access and insufficient entry coverage have different remedies.

Ahead-of-time compilation leaves several options short of introducing an online compiler. A site can use a guarded fast path with a local fallback. A second training run can record failed claims so that the next build avoids them. An alternate entry can cover a frequently observed second set of inputs. A JIT becomes a stronger candidate if repeated application runs show important shapes emerging only after training, and a well-trained native build closes a substantial measured part of the gap. The two compilations of `renderElement` demonstrate the value of later feedback for one read. They also demonstrate that the original compilation already knew how to specialize the expensive string chain.

## 11. Allocation, the backend and the cost of compiling

A native program contains the runtime operations that implement JavaScript semantics. CTK compiles runtime code alongside the application. Removing one generic operation can therefore change the number of calls, temporary allocations, live references and memory reads. A profiler must connect those costs to the JavaScript operation that required them before assigning responsibility to the backend.

CTK's collector in `apps/js/runtime/gc.rtq` uses two semispaces for moving objects, a nonmoving program image and a card table for references from the image. It evacuates live references from roots, processes the pending value, scans dirty image cards and traverses the copied objects. The combined six-render execution entered `CollectGarbage` four times, accounting for 24,237,940 inclusive instructions on the allocator edge, about 6.42% of all instructions.

V8's young-generation allocation and collection mechanisms are described in chapter 34 of the textbook. Comparing collection counts between engines is insufficient. A collector running frequently on a small allocation area may copy very few bytes. A compiler that avoids building temporary objects reduces work even when those objects would never have survived a collection. The measurements needed for a collector decision include bytes allocated per render, the kinds of objects created, bytes copied, root-scanning work and elapsed collection time. The current data favor examining sources of allocation such as enumeration first.

### Where the 34 seconds went

The combined configuration compiled in 34.316 s, with the timed executable produced before the execution rounds. Stage measurements come from one build per policy. Training and capture are separate. The build job also compiled the empty calibration programs. Its total elapsed duration therefore answers a different question from an individual program's compilation time.

| Compiler work | Baseline s | Combined s |
|---|---:|---:|
| Whole-program compilation | 5.80 | 6.43 |
| Mid optimization | 5.82 | 5.32 |
| Instruction selection | 3.91 | 4.95 |
| Register allocation | 13.00 | 13.56 |
| Emission | 1.02 | 1.06 |
| Native tool invocation | 1.20 | 1.19 |
| Other recorded stages, including branches | 1.68 | 1.81 |
| **Total** | **32.42** | **34.32** |

Register allocation assigns machine registers or memory locations to live values. Its compile duration is about 39.5% of the combined build. Reducing that duration is a sensible compiler engineering project. The compiler could also spend more time allocating registers and produce code that executes faster. Distinguishing these outcomes requires measuring two different things.

For compilation speed, inspect the number and size of functions, live intervals, work spent resolving conflicts, and time spent processing cold copies and runtime functions. For execution speed, identify loads and stores introduced during register allocation in hot blocks, separate GC root maintenance and calling convention requirements from discretionary spills, and compare the generated code on a matched workload. The reloads after equality calls show why we should also run a version without the helper before changing allocator heuristics.

The scheduler measured a peak summed resident set of **6.06 GiB** over 281 samples of the build process tree. For the timing job it measured **301 MiB** over 32 samples. The samples include the harness and its children. Shared pages can be counted once per process and peaks between samples can be missed. These are job measurements. In particular, they cannot tell us whether CTK used more memory than Node during one render.

### When to reconsider the native representation

CTK's runtime uses tagged values and addresses into linear memory. An object field access can include tag checks, base-address arithmetic, root management and representation changes. V8 also pays for a tagged object model and for keeping references correct across collection. A direct comparison requires looking at matched operations after both sides have removed avoidable generic work.

A useful experiment would select a hot loop with similar algorithms, equal guard assumptions, similar allocation rates and no intervening general helper calls. Inspect both final instruction streams and count the dynamic memory operations per useful iteration. If CTK still spends most of its additional cycles on addressing, mandatory root traffic or conversions that the current ABI cannot avoid, a change to value representation or runtime calling conventions would have a measurable objective. The closing-tag example currently shows a much earlier divergence. Its extra calls are already present before instruction selection.

## 12. A sequence of decisions for the compiler project

For this benchmark I would keep the existing compiler and change the scope at which it can justify specialization. A project-local graph is a practical way to test the idea. Generalizing that graph belongs later, after two different transformations have required the same control-flow or effect invariant.

The current evidence suggests the following order. Each experiment should end with a comparison that could change the next decision.

| Order | Question | Smallest informative experiment | Decision from the result |
|---|---|---|---|
| 1 | Can a useful operation be specialized inside a function containing handlers? | Add a guarded, non-throwing literal chain with the old chain as fallback. Inspect `renderElement` offsets 1231–1374. | If helper traffic disappears, measure the runtime benefit and code growth before broadening eligibility. |
| 2 | Which object makes enumeration expensive? | Separate the prototype and receiver contributions to the existing key-list and sort counts. | Optimize the proved-empty prototype case or the dominant dictionary case according to the observed receiver. |
| 3 | Can the hot read keep its original bailout contract? | Carry field position to `pushStartGenericElement@66` and reuse its precise miss exit. | Verify the getter counterexample and check whether generic accesses and repeated exits decrease. |
| 4 | Why does a harmless-looking construction rewrite cause a slowdown? | Isolate read forwarding from first-write substitution and inspect the first mismatching handler. | Revise representation prediction or preserve the relevant write only after the failed test is identified. |
| 5 | Does earlier builtin lowering improve on the guarded runtime helper? | Select one proven append call in its caller and inspect surviving checks, calls and root traffic. | Compare the incremental saving against 038 with identical prototype and mutation tests. |
| 6 | Is the remaining cost mostly dynamic adaptation or generated code? | Compare broader training with a matched native loop after the earlier differences have been removed. | Use the outcome to choose between feedback work, backend work and an adaptive tier. |

### What belongs in CTK's shared layers?

The application owns JavaScript semantics. A local pass can describe `next`, `read`, `checked_read`, a tag switch or the order in which an array append becomes visible. A shared Mid operation becomes attractive when several front ends need the same semantics and ordinary calls and branches cannot express them efficiently. No case in these experiments yet requires Mid to know what an HTML tag means.

Two more general improvements have concrete prospective consumers. A control-flow utility that preserves exceptional successors across a split would help both speculative guard insertion and inlining of protected calls. A transformation check that distinguishes a returning, effectful fallback from a terminating bailout would help both the indexed property pass and guarded builtin selection. The appropriate first implementation is in the JavaScript compiler, using the existing toolkit's graph and verification facilities. Move the parts with genuinely shared semantics after their contracts are understood.

The local experiments use `tk.ir`, `tk.frag.cfg`, `tk.pass`, `tk.rules` and `tk.std.verifySSA`. SSA verification checks the structural validity of value uses. It cannot decide whether a rewritten getter runs twice or whether a changed first write invalidates a layout prediction. The verifier for a domain-local transformation should state exactly which identity, ordering, layout and exit properties justify projecting the result back into TJS or Mid.

### What would change the recommendation?

If a locally guarded implementation removes the expected calls but barely moves elapsed time, the case for a large exception-handling redesign based on this switch is weaker. If a stage-level census then shows that handling exceptions blocks specialization across many hot accesses and calls, the case grows stronger independently of this one switch. Likewise, a substantial gap in a matched helper-free loop would justify investigating register pressure, root traffic and representation before adding another source pattern.

Full parity on this particular renderer is a reasonable research target. No measured result establishes that CTK can reach it. The strongest positive evidence is that well-localized changes have repeatedly produced real end-to-end reductions. The strongest caution is the remaining 72.77% reduction required, even with four favorable changes enabled. A compiler architecture that can express a guarded operation once and reuse its consequences across many functions has a more plausible path to that target than a series of isolated source-name special cases.

## 13. Reproducing and reviewing the evidence

The primary records let a reader check the counts, graph edges and timings independently. The compiler checkout is `/home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/js-023-v8-compare` on branch `ctk-js-023/map-checks`. Paths below are relative to that root. The timing tree was `5a99374046be49c7`, based on `7c3c283` with temporary benchmark entries. Commit `e9a0219` stores the timing results and patch. Commit `1b972ed` adds the graph and cost extracts.

The following shell variables identify the ticket directories for the file references.

```sh
D=ttmp/2026/12
P=$(echo "$D"/11/CTK-JS-023--*)
J=$(echo "$D"/12/CTK-JS-027--*)
K=$(echo "$D"/12/CTK-JS-029--*)
A=$(echo "$D"/12/CTK-JS-035--*)
```

| Record | What to inspect |
|---|---|
| `$A/sources/timing/js035-039-ssr.json` and `.csv` | Every round, wall time, internal Node time, workload sizes, compile stages and checksums. |
| `$A/sources/timing/js035-039-ssr.md`, `.state.txt` and `usage.json` | Rendered comparison, timing host conditions and scheduler RSS. |
| `$A/scripts/15-timing.patch` and `$A/log/01-diary.md` Step 3 | Temporary isolated build names, exact timing invocation and resource query. |
| `$A/sources/account.tsv` and the `.counts` files | Combined and individual six-render counts, static policy selections and caller changes. |
| `$A/sources/residual.txt` | Combined self and edge counts, CTK-JS-029 comparison sites, and the original Node trace excerpt. |
| `$A/sources/v8-switch.txt` | Both new compilation graphs summarized by stage, inlining ancestry, 21 literal inputs, origin of the property read and x86-64 excerpts. |
| `$K/sources/comparison.json` and `$K/scripts/03-compare.js` | trace-repl joins for the earlier switch and the count of exceptional branches. |
| `$J/sources/graphs.txt` and `$J/scripts/09-graphs.py` | The field-index argument from the two for-in graphs. |
| `$P/sources/renderElement.json` | Older site record with zero decoded graphs for this function. It motivates the filtered capture. |
| `$P/scripts/pinned/react-ssr6.js` and `react-ssr200.js` | Product bundle, `endChunkForTag` around 2140, `renderElement` around 3810 and tag switch around 3921. Local generated inputs are required for recapture. |

The original normalized stage data and the combined Callgrind profile are in ignored work directories. Script 16 reads them and the corresponding binary name table. It can reproduce the text extract on the worktree that holds the captures. A fresh checkout can review the committed extracts directly. For a new acquisition, follow the input preparation in CTK-JS-023, the after-capture setup in 029 and the six-render protocol in 035. Do not reuse a stale binary name table or a table of addresses from another executable.

```sh
python3 "$A/scripts/16-residual.py"
# Once in a fresh capture directory, with the pinned inputs installed
batch bash "$A/scripts/17-v8-switch.sh"
python3 "$A/scripts/18-phases.py"
```

Script 17 creates `scripts/work/v8-switch` and expects it to be new. Existing captures can be read with script 18 directly. The parser identifies comparison sites by their bytecode origins, follows value edges, and requires one shared guard for all 21 word tests. The slot, bytecode positions and literal count are properties of this exact program. They are intentionally explicit so a changed bundle cannot silently answer a different question.

### Reading the textbook with the implementation

The supplied archive is `/home/manuel/Downloads/Inside V8.zip`. Its `index.html` and `book.json` contain *Inside V8: The Engineering and Theory of a JavaScript Virtual Machine*, built 2026-12-05. The book's running examples describe other programs. The observations about this React workload come from the archived measurements and the new graph extraction.

| Textbook section | Question to bring to the source |
|---|---|
| Chapters 11, 12, 15 and 22 | Which property or string fact would make the generic operation unnecessary? Compare `runtime/keys.rtq`, `runtime/strings.rtq` and `runtime/ics.rtq`. |
| §§18.1–18.3 and 30.3 | Where does a throw go after a block split or inline expansion? Read `narrow.ts:19–21,121`, `whole.ts:534,1625–1644` and `inline.ts:204,244`. |
| §§24.2–24.8 | Which assumptions are checked at execution, and which recorded facts are invalidated by mutation? Inspect `ics.ts:706–739` and `runtime/ics.rtq:19–25,66–92`. |
| §§29.4–29.6 | When does strict equality become reference equality, and when does that become a machine operation? Compare `whole.ts:802–825,902–906,1751–1763` with the two graph tables. |
| §§30.3–30.6 and 31.1–31.5 | What becomes visible after inlining? Follow the first input of `Word64Equal` and the user in `endChunkForTag`. Compare `virtual.ts` and `maps.ts`. |
| Chapters 32 and 34 | Separate register assignment and root traffic from the cost of allocation, copying and collection. Inspect `runtime/gc.rtq` and the compile stage records. |

The V8 team's articles on [the transition to TurboFan](https://v8.dev/blog/launching-ignition-and-turbofan), [enumeration caches](https://v8.dev/blog/fast-for-in), [fast properties](https://v8.dev/blog/fast-properties) and [known facts during compilation](https://v8.dev/blog/maglev) provide additional design context. The last article concerns a different tier. The TurboFan graphs in this study are the evidence for the specific lowering described here.

### Related vault studies

The preceding articles cover the instrumentation and the individual transformations in greater depth. Start with the first two to understand how to attribute an instruction to a source operation. The remaining studies give the local IR definitions, guards and negative examples.

- [[PROJECT REPORT - CTK-JS-028 - From CPU samples to JavaScript bytecode with trace-repl|Tracing native cost to bytecode]]
- [[PROJECT REPORT - CTK-JS-029 - Specializing JavaScript string equality in the compiler toolkit|Canonical strings and strict equality]]
- [[PROJECT REPORT - CTK-JS-030 - Choosing an IR for React SSR enumeration|Comparing four IR designs]]
- [[PROJECT REPORT - CTK-JS-033 - Verifying a separate React SSR region|Verifying the local region]]
- [[PROJECT REPORT - CTK-JS-035 - Using enumeration position for a guarded field read|Indexed reads]]
- [[PROJECT REPORT - CTK-JS-036 - When removing a props store invalidates a layout prediction|The props regression]]
- [[PROJECT REPORT - CTK-JS-037 - Lowering a guarded string switch to a balanced decision tree|Dispatch]]
- [[PROJECT REPORT - CTK-JS-038 - Reserving output storage for one JavaScript push|Output storage]]
- [[PROJECT REPORT - CTK-JS-039 - Finding the first character that needs HTML escaping|Character search]]
