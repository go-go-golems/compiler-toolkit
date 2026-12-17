---
Title: Measuring whole-region execution of the dependency sweep in Mid
Ticket: CTK-CL-PERF-12
Status: active
Topics:
    - testing
    - tooling
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://packages/mid/src/control.ts
      Note: Express loops with typed labels
    - Path: repo://packages/run/src/native/window-image.ts
      Note: Enforce the memory range proof and native subset
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/gate/66-region.ts
      Note: Link the two-host checks and reserved-core measurement
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/02-answer.py
      Note: Verify all module memberships and the pinned projection
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/02-drive.py
      Note: Reuse the exact first response, FULL, REPORT, SWEEP and PING client
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/02-impact.lisp
      Note: Preserve the two ordered worklists and scalar reduction
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/60-audit.py
      Note: Audit work, measurements and gate receipts
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/60-drive.py
      Note: Compare every membership and mutation against the closure oracle
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/60-region.mjs
      Note: Emit typed queue and reduction loops over a disjoint checked layout
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/60-service.mjs
      Note: Own one mapping and the endpoint schedules
ExternalSources: []
Summary: Hand-lower the dependency traversal into Mid and compare verified execution at two call granularities.
LastUpdated: 2026-12-16T22:54:52.200098573-05:00
WhatFor: Estimate the opportunity for native execution of a complete working set before designing another compiler pass.
WhenToUse: When comparing graph semantics, native transfer count, preparation and steady latency.
---

# Measuring whole-region execution of the dependency sweep in Mid

## 1. What the first execution counts leave unresolved

The [first installed comparison](../sources/clperf12-package-graph.tsv) ran one complete sweep over a real module dependency graph. The integrated bytecode worker executed 10,518,100 VM instructions. The integrated first-entry worker entered 597 Lisp functions, made 2,140,194 physical invocations of generated code and performed 2,616,808 machine operations. It reported zero Lisp allocations during the measured sweep. The six orders on uu put the repeated sweep between 7.185 and 7.971 seconds under first-entry compilation, between 2.364 and 2.873 seconds under bytecode and between 0.718 and 0.745 milliseconds under SBCL. The Lisp allocation count omits JavaScript work and native preparation.

One Lisp function can cross the native boundary many times. A request may expose a packet, call a checked operation, consult a binding and prepare a new entry. Lowering one more primitive changes the number of such requests but need not make an entire inner loop run continuously. It is premature to estimate the payoff of changing the compiler by multiplying the invocation count by a guessed latency.

This control asks two smaller questions.

1. Can the toolkit's existing Mid and native window execute the full worklist algorithm with no intermediate host operation?
2. Given exactly the same generated body and representation, what additional cost is visible when a sweep makes 149 window calls instead of one?

Here a **region** means the generated body that may run from a checked range of starting modules to completion without a call to the host. This is a hand-lowered implementation of an algorithm. It is independent of the Common Lisp compiler. It uses untagged dense arrays, private scratch storage and an immutable relation while processing a request. The elapsed time includes changes in data representation and dynamic checks relative to Lisp. It is neither an automatic Lisp optimization nor a guaranteed performance bound.

### Supported domain

The primary input is [the frozen projection](../sources/00-modules.json) of 149 named files and 985 ordered, distinct import edges. The producer [`00-input.py`](../scripts/00-input.py) selected a fixed commit and assigned each file its position in a sorted list. The [independent oracle](../scripts/02-answer.py) verifies the bytes against SHA-256 `3d9bc51395d507aeb0cc66df11da02a5bf0d97c41b5e5a9ba96d29e72aaa847f`. All names matter to the projection even when an isolated module has no edge. Native execution uses the integer projection.

Correctness controls also include the existing five-module case, its reversed edge order and a four-edge variation breaking the cycle. Each input is a finite directed graph with dense consecutive zero-based vertex identifiers and valid endpoints. The service performs one synchronous command at a time using the repository's trusted Linux native linker on x86-64 or AArch64. The only timed host is uu. No arbitrary modules, live Lisp heap words, dynamic callbacks or mutable graph aliases enter the native code.

## 2. Follow an edit from the source program to the output

Read [the qualification guide](01-checking-the-compiler-against-sbcl-on-a-second-application-and-reviewing-the-toolkit.md) and [the Lisp computation](../scripts/02-impact.lisp) first. An edge `u → v` means that `u` imports `v`. A change to `v` can affect all vertices from which `v` is reachable. Starting at `v`, the reverse graph therefore gives the affected set. Intersect that set with destinations reachable in the ordinary direction to obtain the strongly connected component. Marking the start before visiting any edges includes the edited module itself.

```text
source edge list
   ├── count by importer   → rows of imported modules     → forward mask
   └── count by dependency → rows of consuming modules    → backward mask
                                                              │
      component[i] = forward[i] AND backward[i]  ←─────────────┤
         impact[i] = backward[i]                 ←─────────────┘
            │
            ├── FULL   → ordered identities observed by the client
            ├── REPORT → two weighted sums for one edited module
            └── SWEEP  → sum of REPORT for all edited modules
```

The Lisp index constructor prepends each destination with `CONS`. Walking a row therefore visits its input edges in reverse occurrence order. Sorting targets after building the reverse graph would yield the same reachability sets but could change queue order and memory locality. The control preserves both row order and queue order.

Consider the small graph with edges `(0,1) (1,2) (2,1) (3,1)`. The consuming row at 1 is `[3,2,0]`. A first-in, first-out search beginning at 1 visits `[1,3,2,0]`. The affected set in module order is `[0,1,2,3]` and the component is `[1,2]`. Module 4 remains isolated. Its own edit has both sets equal to `[4]`.

### 2.1 Construct the two ordered adjacency arrays

A compressed sparse row representation consists of the successive row boundaries and the concatenation of the row elements. A row of degree zero has equal start and end offsets. Its lookup needs no null marker. Each direction requires `V + 1` boundaries and `E` target words. A dense adjacency matrix is simpler to address, but checking all possible edges would replace the existing sparse traversal with a different workload. A list of heap pairs retains the original representation yet introduces Lisp identity and allocation rules absent from the window API. An ordered sparse row is sufficient for a private immutable input.

```text
encode(direction, edges)
    count occurrences by source vertex under direction
    offsets[0] = 0
    for each vertex i in order
        offsets[i+1] = offsets[i] + count[i]
    for each directed edge (u,v) in input order
        count[u] = count[u] - 1
        targets[offsets[u] + count[u]] = v
```

An alternate construction appends entries while walking the edges backwards. Either construction produces the same reversed row. Build and measure both directions once per process. The program must load all neighbors at execution time. It receives no transitive closure, component identities, affected counts or answer arrays.

### 2.2 Execute the queue

```text
reach(rows, targets, start, mask)
    for i in [0, n)
        mask[i] = 0
    pending[0] = start
    mask[start] = 1
    head = 0
    end = 1
    while head < end
        u = pending[head]
        for cursor in [rows[u], rows[u+1])
            v = targets[cursor]
            if mask[v] == 0
                mask[v] = 1
                pending[end] = v
                end = end + 1
        head = head + 1
```

Each vertex enters the queue at most once because the test and mark precede the next examination of an edge. This gives `0 ≤ head ≤ end ≤ n`. Every visited vertex is reachable by induction on its enqueue operation. Every reachable vertex is eventually visited, since the search processes the predecessor on a shortest path and inspects every outgoing edge. The masks and FIFO have capacity for all vertices. The same FIFO is reused for the second direction.

### 2.3 Preserve both identities and the scalar answer

```text
for source in [begin, end)
    reach(imports, source, forward)
    reach(consumers, source, backward)
    affected = 0
    component = 0
    for i in [0, n)
        forward[i] = forward[i] AND backward[i]
        affected += (i + 1) * backward[i]
        component += (i + 1) * forward[i]
    total += (n * n + 1) * affected + component
begin = end
```

In the five-module example, the edit at module 1 reaches `[0,1,2,3]` in the consumer relation with component `[1,2]`. Its impact weight is `1+2+3+4 = 10` and its component weight is `2+3 = 5`. The score is `26 × 10 + 5 = 265` for this edit. The five edits together produce 800.

The original application reduces all selected positions in order. Using zero or one as the indicator lets the native body multiply by that indicator instead of branching. The reverse mask remains intact. After intersection the forward array holds exactly the component mask. Clearing both arrays on the next query permits reuse without a second copy. The extra write makes the masks available for inspection on the same code path used for the scalar sweep. The ordinary Lisp source builds two ordered lists for `FULL`. This native control materializes their presentation on the host, outside the timed sweep.

For 149 modules a single weighted sum is at most `149 × 150 / 2 = 11,175`. The sweep is bounded by `149 × 11,175 × (149² + 2) = 36,969,660,225`, which exceeds the maximum unsigned 32-bit integer. The [checked total](../sources/02-answers.json) is 22,037,295,098. Use an `i64` accumulator, including its seed across host transfers. A checksum alone cannot prove exact memberships. Two different subsets can have the same weighted sum.

## 3. Native window contract

The [Mid program builder](../../../../../../packages/mid/README.md) separates a module's declarations from its SSA body. In static single assignment form each computed value has one definition. A loop parameter expresses the value supplied by either its entry edge or one iteration. [`MidControl`](../../../../../../packages/mid/src/control.ts) exposes labels with typed parameters through `label`, `goto` and `bind`. Use explicit parameters for the outer source and running total, the queue head and tail, the neighbor cursor and the two reductions. A language-level mutable variable framework would duplicate control representation for a fixed body of this size.

The [Run window](../../../../../../packages/run/README.md) admits a checked integer subset, one memory and exported functions of type `() → ()`. A function may borrow only the declared prefix of its caller-owned `BigInt64Array`. It cannot call a separate exported function from within the window. A JavaScript emitter fragment for `reach` therefore runs twice during construction and emits one loop per direction. Neither call to the emitter runs while traversing the graph. This keeps the two directions on one lowering path and avoids modifying the shared verifier.

```js
const p = mid.program({ mems: [{ limits: { min: 1, max: 1 } }] })
const entry = p.declare('range', [], [])
p.exportFunction('range', entry)
p.define(entry, b => emitRange(b, layout))
const unit = p.finish()
unit.ir.apply(tk.std.verifySSA).apply(verifyMid)
mid.standard.run(unit.ir)
unit.ir.apply(tk.std.verifySSA).apply(verifyMid)
const code = nativeWindow(unit, [layout.words])
try {
  code.invoke(0, frame)
} finally {
  code.close()
}
```

`emitRange` denotes the local emitter. The compiler uses [the same verification sequence](../../../../../../apps/common-lisp/src/world/native-mid.ts) before and after its Mid plan. The [native window verifier](../../../../../../packages/run/src/native/window-image.ts) adds a separate memory proof and checks the selected target code before assembly. The [Node loader](../../../../../../packages/run/src/native/window.c) checks the actual frame and invocation lifetime. One page is sufficient because the layout below occupies fewer than 65,536 bytes.

### 3.1 Make the address proof explicit

The shape follows the largest pinned graph. Four scalar fields precede the arrays. Every addressable range rounds up to the next power of two so that a constant mask bounds the variable part of each aligned memory access. The same compiled shape can also run the independent small controls.

| Field | Logical extent | Reserved words | Meaning |
|---|---:|---:|---|
| `n, begin, end, total` | 4 | 4 | Current vertex count, half-open range and seeded 64-bit sum |
| Forward and reverse row starts | 2 × 150 | 512 | Exclusive last boundary included |
| Forward and reverse targets | 2 × 985 | 2,048 | Concatenated reversed adjacency |
| Pending vertices | 149 | 256 | Shared FIFO for each traversal |
| Forward and backward masks | 2 × 149 | 512 | One zero or one per logical vertex |

The resulting frame occupies 3,332 words or 26,656 bytes. Each index lies in a prefix that fits the specific region. For a region beginning at word `base` with power-of-two capacity `c`, emit a base address `(index << 3) & ((c − 1) << 3)` and a fixed memory offset `8 × base`, with alignment exponent 3. The highest possible address plus eight bytes is `8 × (base + c)`. Every valid index survives the mask unchanged. The verifier's range proof alone would not detect an invalid logical index wrapped by the mask. The input checks, row construction, queue invariant and full result comparisons address that separate condition.

### 3.2 Change only transfer frequency

```text
whole sweep         frame.begin = 0    frame.end = 149    frame.total = 0
                    invoke range once
                    observe frame.begin = 149 and the final total

per query           frame.begin = 0    frame.total = 0
                    for upper in 1..149
                        frame.end = upper
                        invoke range
                    observe the same cursor and total
```

Both schedules enter the same exported function. The code leaves `begin` at the completed range end and writes the accumulated total. Each worker owns its own compiled image. There is no extra summation in JavaScript between calls. Each schedule sends one request through the client pipe and receives one reply. The difference therefore includes extra JavaScript loop work, endpoint stores, wrapper checks, invocations and any secondary cache effects. Dividing the paired difference by 148 would be an effective additional cost for this schedule, not a transport constant to multiply by the Common Lisp invocation count.

## 4. Verify and time the experiment

1. **Probe the boundary.** Build a minimal masked integer loop with typed labels, run the normal Mid plan and invoke it on Gate under both architectures before adopting it in the full emitter.
2. **Check identities.** Use [`02-drive.py`](../scripts/02-drive.py) and its existing `serve` path. Every process must produce the same initial sweep total and every `FULL` and `REPORT` line. The mathematical oracle uses a relation closure, independent of FIFO traversal. Verify the saved answer artifact against the recomputed relation before each campaign.
3. **Change the data under a single compiled handle.** Repack the five-node control into the existing arrays and exercise every vertex. Reverse its edges to change visitation order without changing set membership. Replace one cycle edge to change the relation. Repack the original graph and recover its original total. Check queue order where it distinguishes the reversed rows. A worker that reads an answer table cannot infer these alternate answers from the original projection.
4. **Verify resource scope.** Require one live link, exactly the requested number of invocations during a timed sweep and none during a cached reply. Check the active protected input words before and after the workload. Close the handle and account for release. Verify on uu and bling, in both toolkit check modes.
5. **Measure fresh workers.** Use the same first and repeated request boundaries as the [installed study](../scripts/06-impact.py). Charge file loading, parsing, input conversion, Mid construction, optimization, verification and assembly/loading before readiness. Keep the first answer inclusive of launch. Record process CPU and peak RSS. Charge the separate SBCL producer and its FASL size separately. Neither measurement can stand in for compiling Lisp into this private representation.
6. **Compare within one order.** Run the two native schedules with the existing SBCL implementation as a third arm. All six permutations of the three arms balance launch position and immediate predecessor. Use one full repeated sweep and its `PING` control per worker for the direct comparison. A ping returns the previously computed reply without invoking the window. Report the raw control cost without subtracting it. If the result is hard to distinguish from individual pipe variation, measure a longer matched block separately. Do not estimate a tail distribution from six replies.

No new public API or dependency is proposed. Mid owns control flow and the optimization plan. Run owns the checked synchronous invocation and code lifetime. This experiment owns the graph layout, packing and command protocol. The release decision remains with the language implementation and the complete cross-application study.

## 5. Implementation map

The [masked loop probe](../scripts/60-probe.mjs) compiled an integer reduction through `mid.standard` and the verified native window. [Gate r11431](../sources/60-probe.txt) passed on uu and bling. Four loaded lanes produced 15. Replacing the second lane with `2^35` and shortening the dynamic range to two lanes produced `2^35 + 1` with the same handle. The probe also verified that calling a released window fails. Those results established the required operations before writing the larger emitter.

| Source | Main routines and ownership |
|---|---|
| [`60-region.mjs`](../scripts/60-region.mjs) | `layout` assigns disjoint extents. `pack` writes both sparse row indexes. `emitRange` emits two queue traversals and the weighted reduction. `compile` verifies and links the finished program. |
| [`60-service.mjs`](../scripts/60-service.mjs) | One process owns the frame, mapped code and running invocation count. `invoke` writes the current endpoint and calls the same export for both schedules. `run` clears the total once per request. The command loop formats the response. |
| [`60-drive.py`](../scripts/60-drive.py) | `changed` repacks inputs without relinking. `execute` reuses the original client's `serve` call. `verify` checks exact membership and scalar digests, measured phase boundaries, physical transfers and release evidence. |
| [`60-audit.py`](../scripts/60-audit.py) | `workload` counts logical operations from the oracle. `workers` verifies the execution order and all worker evidence before deriving rates. `medians`, `contrasts` and `receipts` retain the units, signed differences and Gate identities. |
| [`66-region.ts`](../gate/66-region.ts) | Isolate these requests from the installed comparison. Keep a small shape probe, the two-architecture workload and the standard timing runner. |

The ordinary service implementation has a Lisp instruction count. For this control it is zero because no interpreter is present. The independent transfer audit starts from the actual call counter after the first response. Each `FULL` and `REPORT` reply advances it once. A cached `PING` advances it zero times. A complete measured sweep advances it exactly once or exactly 149 times according to the mode. The live byte count describes the image opened by the control and is cleared after `close` returns. The post-close invocation test supplies a distinct observation of release in correctness mode.

### 5.1 Count logical work without assuming a machine cost

We can count queue operations directly from the relation closure used for correctness. This avoids instrumenting the generated program and gives a check on the scale of the computation. Define `A(v)` as the number of vertices that can reach `v`, including itself. The length of the affected list at `v` is `A(v)`. Define `R(v)` as the number of vertices that `v` can reach. Count how many affected lists contain `v` to get `R(v)`.

A forward traversal processes the row at `v` in exactly `A(v)` of the 149 searches. A reverse traversal processes the same vertex's reverse row in `R(v)` searches. Sum once for each input edge to count neighbor examinations.

```text
import edge visits    = sum A(u) for each edge (u, v)
consumer edge visits  = sum R(v) for each edge (u, v)
all enqueues          = sum A(v) + sum R(v)
```

[The offline reader](../scripts/60-audit.py) produces the following [work account](../sources/60-work.tsv). The maximum is the maximum number of entries ever appended to the FIFO in one traversal, including entries already read. An edge that encounters an already marked target causes no enqueue. Each direction seeds 149 searches, so the number of already marked targets equals the edge visits minus the total enqueues plus 149.

| Direction | Searches | Enqueues | Maximum appended | Edge visits | Already marked |
|---|---:|---:|---:|---:|---:|
| Imports | 149 | 12,280 | 138 | 80,314 | 68,183 |
| Consumers | 149 | 12,280 | 135 | 73,441 | 61,310 |

A reached vertex requires a queue load and two row boundary loads in the emitter. Each edge reads one target and its mark. The search also clears `n` marks and writes a new mark and a pending vertex for each enqueue. The reduction reads two masks and writes one intersection word per position. With four header reads and two header writes per native invocation, the whole-sweep implementation expresses 425,596 64-bit loads and 115,725 stores. The schedule issuing 149 native calls adds 592 header loads and 296 header stores. These are **logical operations in the source emitter** before optimization. They say nothing about physical bus traffic, compiler reuse of a value, cache misses or the cost of a real Lisp request.

### 5.2 Interpret the client and worker clocks

The Python client in [`02-drive.py`](../scripts/02-drive.py) starts its clock before spawning the process. Its readiness observation includes loading Node, importing the toolkit, reading the graph and all preparation performed by the service. The separate `first_ns` measurement stops after checking the first complete sweep reply. The difference `first_ns − ready_ns` gives the first exchange including channel and checking costs. Neither value is the elapsed time of the native body alone.

The native worker records elapsed nanoseconds around seven preparation phases. It includes JSON reading, hashing and parsing, physical row conversion and allocation, lowering to Mid, optimizing with verification and linking. Linking includes both verification of the native subset and building the loader in a fresh Node process. The sum of these phases leaves module imports and other process startup costs in the readiness remainder. The SBCL worker uses the original FASL producer once and loads the product in each fresh process. Its build cost is reported separately. The FASL and a mapped native shared object serve different purposes, so their file sizes cannot be compared as equivalent deliverables.

Within a measured worker the active command and PING exchange identical decimal payloads over the same pipe. The client checks the digest and every answer in both blocks. The ordinary per-command clock includes system calls and formatting. CPU deltas come from process snapshots and include service accounting around the requests. They are especially sensitive to overhead for a block containing one reply. The peak resident set size comes from `wait4` over the process lifetime. It includes preparation and the 298 full-identity and scalar primer requests. The absence of Lisp allocation work in a native control gives no evidence of zero JavaScript allocation.

The arms occupy each launch position twice. The shared client chooses `PING` first at positions zero and two, `SWEEP` first at position one. That gives every arm four workers with a cached reply first and two with active computation first. There are six fresh processes per arm in one timed job on one CPU. A block of many commands inside one worker can reveal changes within the process. It does not supply that many independent process observations.

## 6. Results

### 6.1 Correctness and the live graph

The [initial Gate test](../sources/60-graph.txt) passed both check modes on [x86-64](../sources/60-graph-x64.txt) and [AArch64](../sources/60-graph-arm64.txt). Each schedule emitted the same 149 full membership pairs with digest `f11334fdeabf3396b0da024ad5e14bee8966511615ebb2d6a97c32d1e5fea383` and all 149 individual scores with digest `ed2792e4002c2d1091e9d5e2ae1168905d8e94bb54c4a554361890f9024c9329`. The client compared each full line before hashing it.

The [final checkpoint r11534](../sources/60-checkpoint.txt) also checked every packed row directly against the Lisp prepend order. It ran each schedule twice on [uu with Node v24.18.0](../sources/60-checkpoint-x64.txt) and [bling with Node v26.8.1](../sources/60-checkpoint-arm64.txt), once with toolkit checks disabled and once with them enabled. For each ordinary worker the counters ended at 300 invocations for whole and 596 for query, with one link and one release. The native arrays held 3,332 words on both machines. The linked objects measured 13,688 and 67,392 bytes respectively. These file sizes include target-specific packaging. The Arm64 run establishes correctness alone.

| Graph in the same window | Order of reverse search from 1 | Sweep total |
|---|---|---:|
| Original control | 1, 3, 2, 0 | 800 |
| Same control with input rows reversed | 1, 0, 2, 3 | 800 |
| Replace edge (2, 1) by (2, 4) | 1, 3, 0 | 977 |
| Reload the 149-module graph | Observed through the original scalar request | 22,037,295,098 |

The first change isolates the physical insertion order while retaining the same abstract relation. The second changes reachability while leaving the array capacity and machine code unchanged. These two observations, together with direct ordered-row inspection and exact identities, exercise different properties. One matching sweep alone establishes none of them.

### 6.2 Repeated response time depends on how many requests the service handles

Three [timing receipts](../sources/60-jobs.tsv) cover 54 fresh workers on CPU 15 of uu. Each job ran all six permutations using Node v24.18.0 and SBCL 2.1.11.debian. Each service first answered the initial complete sweep and two sets of 149 single-module requests. The following table concerns only the subsequent measured commands.

For each worker divide the elapsed time of its whole block by its command count. Then take the median of those six per-worker values in the same job and arm. Values in the table are **microseconds per checked reply**, including the client channel and its result checks. Each `PING` returns the same digits as `SWEEP`. It has its own measurement.

| Job and block count | Whole sweep | Per query | SBCL | Whole PING | Query PING | SBCL PING |
|---|---:|---:|---:|---:|---:|---:|
| [r11532, one](../sources/clperf12-region-once-medians.tsv) | 479.173 | 768.163 | 719.903 | 50.79 | 50.70 | 13.09 |
| [r11537, 149](../sources/clperf12-region-batch-medians.tsv) | 455.648 | 521.014 | 713.632 | 41.53 | 40.27 | 10.85 |
| [r11539, one again](../sources/clperf12-region-recheck-medians.tsv) | 472.009 | 775.893 | 720.858 | 53.58 | 51.96 | 13.12 |

In the first job, the median paired difference between per-query execution and SBCL was +48.185 microseconds. One cached response in Node took about 51 microseconds. That proximity motivated a longer observation. The second job used the same command count as a full 149-reply primer, with a complete sweep on every active command and one cached reply on every control command. The job still used exactly six fresh workers per arm. The [first load record](../sources/clperf12-region-once.state.txt) also reported CPU 29 active for 11.7% of that run in the reserved CPU's L3 group. We repeated the original one-command job once, retaining both outcomes. The maximum activity elsewhere in the group was 0.6% during [r11537](../sources/clperf12-region-batch.state.txt) and 0.4% during [r11539](../sources/clperf12-region-recheck.state.txt).

The next table pairs workers from the same launch order. For each pair, subtract the whole-sweep observation from the per-query observation. The median of these differences generally differs from subtracting the two medians in the preceding table.

| Job | Smallest difference (µs) | Median difference (µs) | Largest difference (µs) | Difference ÷ 148 (ns per entry) |
|---|---:|---:|---:|---:|
| [r11532](../sources/clperf12-region-once-pairs.tsv) | +126.450 | +286.099 | +298.629 | 1,933 |
| [r11537](../sources/clperf12-region-batch-pairs.tsv) | +46.426 | +64.155 | +87.928 | 433 |
| [r11539](../sources/clperf12-region-recheck-pairs.tsv) | +278.899 | +302.500 | +461.108 | 2,044 |

The sign agrees in all 18 paired observations. The size varies considerably. Per-query execution took longer than SBCL in every order of each one-command job and less time in every order of the longer job. The whole-sweep control took less time than SBCL on this repeated request in every observed order. There is no basis here for a claim about Lisp compiler speed or a constant price of a call.

We can check how much of the change is visible **within each process** in the [149-command records](../sources/clperf12-region-batch.tsv). Compare the first active exchange in each measured block with that worker's median of its remaining 148 active exchanges. Aggregate both fields by taking the median across the six workers. The individual exchange timers exclude the digest work between requests, so these numbers differ slightly in scope from the block times.

| Arm | First active exchange (µs) | Median of later exchanges (µs) | First cached exchange (µs) | Median of later cached exchanges (µs) |
|---|---:|---:|---:|---:|
| Whole | 468.22 | 419.25 | 46.61 | 30.81 |
| Per query | 768.64 | 478.12 | 47.60 | 30.96 |
| SBCL | 722.45 | 710.53 | 11.35 | 10.10 |

Every per-query worker shows a lower median after the first measured exchange. The two schedules share the same verified body and the same layout. The Node wrapper converts a new endpoint to `BigInt` for each invocation. The [native entry](../../../../../../packages/run/src/native/window.c) validates the array, installs the view's data address and length for the duration of the call, dispatches the entry and clears those fields. It borrows the frame in place. The observed change could involve wrapper execution, processor state or scheduling. None of these jobs recorded JavaScript optimization transitions or hardware counters. They cannot identify a specific cause.

### 6.3 Cost of setting up a fresh worker

The small difference between repeated responses occurs after a substantial process and compilation cost. This table uses [the first calibration](../sources/clperf12-region-once.tsv) because it matches the original one-response question.

| Per-worker median | Whole | Per query | SBCL |
|---|---:|---:|---:|
| Launch through ready, ms | 699.76 | 702.91 | 9.66 |
| Launch through first validated sweep, ms | 701.17 | 704.74 | 13.40 |
| First exchange after ready, ms | 1.642 | 2.049 | 3.732 |
| Full process lifetime, ms | 753.81 | 757.37 | 25.04 |
| Full process CPU, ms | 743.13 | 750.72 | 20.93 |
| Peak RSS, MiB | 114.56 | 114.93 | 29.25 |
| Repeated active CPU, µs | 559.0 | 824.5 | 738.0 |
| Cached control CPU, µs | 159.5 | 156.5 | 13.0 |

CPU snapshots span more service bookkeeping than the client block timer. Comparing CPU against wall time for a single command is unreliable. The longer block averages out some fixed accounting work. Its per-reply CPU medians were 447.45, 512.80 and 706.14 microseconds for active computation and 34.28, 33.19 and 5.05 microseconds for the cached control.

The SBCL source includes the generated graph. For r11532 one producer took 27.184 ms including 16.0 ms in `compile-file` and wrote a 15,274-byte FASL. All six SBCL processes loaded that artifact. Each direct Mid service read the frozen graph, converted it and compiled a new 13,688-byte shared object on x86-64. This is a fresh service comparison with different production strategies. Preparing the immutable JSON projection and generating the SBCL source are outside their respective worker clocks.

| Native readiness phase in r11532 | Whole (ms) | Per query (ms) |
|---|---:|---:|
| Read input bytes | 0.088 | 0.081 |
| Hash input | 0.522 | 0.519 |
| Parse JSON | 0.165 | 0.161 |
| Allocate and convert graph | 1.202 | 1.184 |
| Construct Mid program | 8.462 | 8.188 |
| Verify and optimize | 26.209 | 25.565 |
| Prepare target, assemble, link and open | 150.254 | 149.440 |
| All seven phases per worker | 186.731 | 184.975 |
| Remaining time to readiness | 512.187 | 518.319 |

Each line is an independently computed median. Summing the displayed lines need not reproduce another line. The readiness remainder includes process startup, imports, command preparation and client observation. It is not a direct measurement of one library. The 26,656-byte caller array accounts for only one part of resident memory. The experiment records no evidence that individual native calls allocate this frame or that all remaining resident memory is live program data.

### 6.4 Implications for a real compiler

This experiment establishes that the existing toolkit can express and run the complete ordered sparse traversal, maintain scratch state and reduce all results between two observations by its host. It also demonstrates that where the host observes the loop can measurably change cost. It does not bound a future Lisp compiler. The hand-written program changes data representation, has caller-owned workspace and assumes immutable integer relations throughout each command. The real Lisp implementation must preserve heap identity, binding semantics, error behavior and any applicable collection or suspension obligations.

A useful compiler experiment would first ask which operations in the actual graph loop can be proved private and non-observing. Record the first unsupported effect at each candidate boundary, including the dependency that would invalidate any hoisted test. Compare region coverage, physical entries and preparation cost with the installed compiler on the original source. Include the same membership and score checks. The evidence here supports investigating larger regions with explicit state ownership. It gives no basis for multiplying the effective per-entry numbers above by 2,140,194 or predicting a speedup from eliminating any particular number of Lisp transfers.

## 7. Reproducing the experiment

Use a worktree with the experiment files, the pinned projection, its reference answers and the repository dependencies. Read [Gate's user guide](../../../../../../tools/gate/docs/user-guide.md) before submitting. Link only the experiment configuration, since the ticket's other configurations replace the same timing definition. The commands below assume a terminal in tmux, the normal Gate route and repository root as the working directory. The [diary](../log/02-whole-region-mid-experiment-diary.md) records the route used for the original experiment.

```sh
ticket=ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications
npm run -s gate -- link "$ticket/gate/66-region.ts"
npm run -s gate -- test --base c98f1c9 --suites cl/region --no-supersede

label=clperf12-region-example
prefix="$ticket/sources/$label"
OUT="$PWD/$ticket/sources" tools/bench/uu.sh "$label" 1 > "$prefix.log" 2>&1
```

Choose a fresh label whenever you repeat the command. To match the longer job, pass `149` in place of `1` to the timing script. Inspect the verdict and request identifier in the log. After the timing command finishes, save the corresponding Gate status under the same prefix, replacing `REQUEST` with that identifier. The offline reader does not run either compiler.

```sh
npm run -s gate -- status REQUEST > "$prefix.receipt.txt"
audit="$ticket/scripts/60-audit.py"
python3 -B "$audit" --workload
python3 -B "$audit" "$prefix.jsonl" > "$prefix.tsv"
python3 -B "$audit" --medians "$prefix.jsonl"
python3 -B "$audit" --pairs "$prefix.jsonl"
python3 -B "$audit" --receipts "$prefix.jsonl"
npm run -s gate -- unlink
```

The [shared receipt reader](../../../../../../ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/13-audit.py) verifies the snapshot, code revision, launch, request identity, host load record, raw worker checksum and independently regenerated worker table. Keep the original JSONL in its source directory with its unchanged label and companion files. A later source edit can invalidate the recorded digest. Use the recorded revision for reproducing the experiment before comparing a revised emitter.

### Diagnosing differences

- A different input digest means the process did not receive the immutable projection. Check the source path and the saved bytes before investigating the backend.
- Correct totals with a `FULL` mismatch direct attention to the mask direction, intersection and exact membership order. Correct memberships with a `QUEUE` mismatch direct attention to row packing or marking on dequeue.
- A transfer count mismatch indicates the service measured another schedule. Compare the first call, the two sets of 149 primer requests, then the invocation deltas within each block.
- A nonzero invocation delta during `PING` invalidates that control. A nonzero live count after close invalidates resource accounting.
- A timing reader that rejects the number or order of rows is detecting an incomplete campaign. Keep the failed receipt and use a fresh label for a complete rerun.

## Later

- Design a compiler proof for a region that can change Lisp representation only after establishing the relevant type, effect and alias facts.
- Investigate a different graph algorithm separately because changing the traversal would lose the current workload control.
- Measure another timing host only after comparable scheduling and CPU accounting are available.
