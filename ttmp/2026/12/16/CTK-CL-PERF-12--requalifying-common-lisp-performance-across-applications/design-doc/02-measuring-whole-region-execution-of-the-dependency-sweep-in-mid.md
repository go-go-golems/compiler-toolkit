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
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/02-answer.py
      Note: Verify all module memberships and the pinned projection
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/02-drive.py
      Note: Reuse the exact first response, FULL, REPORT, SWEEP and PING client
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/02-impact.lisp
      Note: Preserve the two ordered worklists and scalar reduction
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

Here a **region** means the generated body that may run from a checked range of starting modules to completion without a call to the host. This is a hand-lowered implementation of an algorithm. It is independent of the Common Lisp compiler. It uses untagged dense arrays, private scratch storage and an immutable relation while processing a request. The elapsed time will include changes in data representation and dynamic checks relative to Lisp. It is neither an automatic Lisp optimization nor a guaranteed performance bound.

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
| [`66-region.ts`](../gate/66-region.ts) | Isolate these requests from the installed comparison. Keep a small shape probe, the two-architecture workload and the standard timing runner. |

The ordinary service implementation has a Lisp instruction count. For this control it is zero because no interpreter is present. The independent transfer audit starts from the actual call counter after the first response. Each `FULL` and `REPORT` reply advances it once. A cached `PING` advances it zero times. A complete measured sweep advances it exactly once or exactly 149 times according to the mode. The live byte count describes the image opened by the control and is cleared after `close` returns. The post-close invocation test supplies a distinct observation of release in correctness mode.

## Later

- Design a compiler proof for a region that can change Lisp representation only after establishing the relevant type, effect and alias facts.
- Investigate a different graph algorithm separately because changing the traversal would lose the current workload control.
- Measure another timing host only after comparable scheduling and CPU accounting are available.
