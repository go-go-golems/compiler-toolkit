---
Title: Scheduling a two stage image pipeline
Ticket: CTK-HALIDE-001
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/tensor/src/evaluate.ts
      Note: Loop evaluation
    - Path: repo://apps/tensor/src/ir.ts
      Note: Algorithm operations
    - Path: repo://apps/tensor/src/schedule.ts
      Note: Existing kernel schedule types
    - Path: repo://packages/toolkit/src/stages.ts
      Note: Schedule invalidation
    - Path: repo://ttmp/2026/12/13/CTK-HALIDE-001--halide-algorithm-and-schedule-separation/scripts/01-probe.mjs
      Note: Reproducible design experiment
ExternalSources:
    - https://halide-lang.org/docs/tutorial/lesson_08_scheduling_2.html
    - https://halide-lang.org/index.html
Summary: "What changes when only the lifetime and placement of a producer change?"
LastUpdated: 2026-12-13T20:43:36.847223511-05:00
WhatFor: "Design and evaluate the compiler reproduction."
WhenToUse: "Before implementing or reviewing this study."
---

# Scheduling a two stage image pipeline

**CTK-HALIDE-001 · child of CTK-REPRO-001 · design for a serial image compiler**

A pixel formula specifies the value required at a coordinate. A schedule decides when to compute that value, whether to keep it and which computations may reuse it. Halide exposes these decisions separately. This project asks whether the toolkit can change the schedule while reusing the same checked algorithm, producing identical mathematical image values and explaining the difference in work.

## 1. Start with a box sum

Use a rectangular input of unsigned eight-bit grayscale pixels. For positive output width W and height H, the input has width W+2 and height H+2. Coordinates start at zero, x runs across a row and y selects the row. Buffer dimensions, products and offsets must be representable as exact JavaScript integers and the chosen buffers must fit the execution host. The output contains every complete three-by-three neighborhood. This is the valid interior. It requires no rule for an out-of-bounds pixel.

```text
P(x,y) = I(x,y) + I(x+1,y) + I(x+2,y)
F(x,y) = P(x,y) + P(x,y+1) + P(x,y+2)
```

I denotes input, P the horizontal producer and F the final consumer. Output `F(0,0)` sums the top-left neighborhood. With row-major input values 1 through 25 arranged in five rows, the required output is

```text
 1  2  3  4  5      6   9  12
 6  7  8  9 10     21  24  27       63  72  81
11 12 13 14 15 ->  36  39  42  ->  108 117 126
16 17 18 19 20     51  54  57      153 162 171
21 22 23 24 25     66  69  72
       I                P                 F
```

For example, the first output is 6 + 21 + 36. The next output row reuses 21 and 36. The maximum horizontal sum is 3 × 255 = 765, and the maximum final value is 9 × 255 = 2,295. Store both in unsigned 16-bit elements and accumulate in exact integer arithmetic. No division or rounding is needed. A normalized blur would introduce rounding choices unrelated to placement.

The [Halide scheduling tutorial](https://halide-lang.org/docs/tutorial/lesson_08_scheduling_2.html) explains inline evaluation, `compute_root` and `compute_at`. The [Halide project and papers](https://halide-lang.org/index.html) describe the larger optimization problem. Our strip schedule specifies an exact storage policy. A production Halide compiler may additionally reuse rows or fold storage. Compare mathematical results with Halide, and measure this experiment's operational counts on its own executor.

## 2. Derive storage from the access pattern

Represent a rectangle by half-open intervals. The rectangle `[x0,x1) × [y0,y1)` includes the lower endpoints and excludes the upper ones. A read shifted by an offset has the same extent and shifted endpoints. The producer region needed by several reads is their union, represented here by its smallest enclosing rectangle.

```text
output strip          P rows needed        input rows needed
y in [0,2)            [0,4)                [0,4)
y in [2,3)            [2,5)                [2,5)
                      ^ overlap [2,4)
```

A vertical read with maximum offset two extends the exclusive upper bound by two. Horizontal reads extend the input width by two. For the full output the producer therefore spans W columns and H+2 rows. A strip of h output rows needs h+2 producer rows. The additional rows are often called a halo. They belong to the input required to compute a region, not to the output region itself.

This gives three different schedules.

- **Inline** evaluates each P read where it is used. There is no P buffer, and each of WH output pixels requests three evaluations.
- **Root** fills one entire P buffer before computing any F. Each P coordinate is evaluated once. The allocation lives across all output rows.
- **Strip** partitions F into consecutive groups of B output rows. B is a positive integer supplied by the experiment. Allocate P inside each group, compute the required rows, consume them and end the allocation's lifetime. Recompute overlapping rows for the next group.

Let K be the ceiling of H divided by B. Producer work counts evaluations of one P element. Scratch counts simultaneously live P elements and excludes input and output. The last strip may be shorter. Summing its actual height instead of B is essential.

| Placement | Producer work | Peak scratch elements |
|---|---|---|
| Inline | 3WH | 0 |
| Root | W(H+2) | W(H+2) |
| Strip | W(H+2K) | W(min(B,H)+2) |

For W=H=3 choose B=2 because it creates both a full strip and a short final strip in the smallest example that has at least two rows in a full strip. The probe counted 27, 15 and 21 producer evaluations respectively. The corresponding peak counts were 0, 15 and 12 elements, or 0, 30 and 24 bytes. The strip saves six scratch bytes here and repeats six producer evaluations relative to root. This is a model of work and live storage. It does not measure elapsed performance or allocator overhead.

## 3. Map the design onto CTK

Read `apps/tensor/src/ir.ts:91-147` and `apps/tensor/src/schedule.ts:31-54,90-149`. Tix already separates expressions from kernel operations. Its `LoopPlan` and `tilePass` at lines 449-478 describe contraction kernels and launch variants. A convolution over neighboring image coordinates could be expressed by more general tensor machinery, but a launch plan does not directly express the lifetime of these serial buffers. Keep this first study in `apps/halide` with an explicit placement type. Reuse CTK's existing operations and stage dependency mechanism. Avoid a second general-purpose tensor language.

The supported algorithm is the fixed sum above expressed by reads, additions and the two stage definitions. Scheduling accepts exactly the three placement choices, with any positive, exactly representable integer strip height. Use an immutable algorithm describing the two pure functions above. A toolkit expression IR can represent a read by producer ID and constant offsets, and addition by two operands. Keep the output shape separate from the definitions. A schedule is data. It must not contain an expression for a pixel.

```text
Algorithm = { definitions, outputId }
Read = { producerId, dx, dy }
Schedule = Inline | Root | Strip(rows)
Region = { x0, x1, y0, y1 }
Plan = For | Allocate | Store | Sequence
Expr = InputRead | ScratchRead | Add
```

`For` binds one coordinate over a half-open interval. `Allocate` owns scratch for its nested body. `Store` computes a single value and writes one element at a known coordinate. `Sequence` preserves order. The serial executor walks statement nodes and evaluates scalar expressions in the current coordinate environment. `apps/tensor/src/evaluate.ts:1-12` explains why an eager operation evaluator alone cannot implement loops whose bodies must be evaluated repeatedly at different coordinates.

```text
algorithm + shape -> checked domain ----+
            |                           |
            +--> producer access map ---+--> lower -> plan
                                        ^               |
schedule -------------------------------+               v
input buffer --------------------------------------> execute
```

See `packages/toolkit/src/stages.ts:33-83` for the cache contract. Use `tk.graph('image')` and `node(name,deps,compute)` for pure compile steps. Keep invocation buffers outside the cached graph. `set('schedule', choice)` changes the schedule. Request `get('plan')` to recompute dependent steps. The probe observed `runs('domain')` remain one while `runs('plan')` advanced from one to three. Caching a result buffer at the plan node would incorrectly reuse old pixels for new input.

## 4. Lower one schedule, then derive the others

The following pseudocode gives the strip loop nest after lowering. Indices in P use local coordinates. The producer still receives global image coordinates. Writing at `y*W+x` in the short final scratch allocation would address the wrong row.

```text
for y0 in range(0,H,B):
    h = min(B,H-y0)
    allocate tmp[W * (h+2)]
    for j in range(0,h+2):
        for x in range(0,W):
            tmp[j*W+x] = horizontal(I,x,y0+j)
    for j in range(0,h):
        for x in range(0,W):
            k = j*W+x
            out[(y0+j)*W+x] =
                tmp[k] + tmp[k+W] + tmp[k+2*W]
    end allocation
```

Root is the same materialized lowering with a single strip of height H. Inline replaces a consumer read by the producer expression with the offsets composed. Emit these plans into one executor. Three handwritten image kernels would obscure whether an optimization came from the compiler or differences between the kernels.

Before executing a plan, check that every read lies in the inferred region, that a scratch region has been produced before it is consumed and that each output coordinate is written exactly once. For the fixed formulas, the read-offset derivation proves containment. A debug execution can additionally track initialized elements and the output write count. At the input API, validate shape, backing length and arithmetic before allocating or indexing buffers. A schedule must never be able to enlarge the externally supplied input.

## 5. Implementation sequence and evidence

1. Start with `apps/halide/src/algorithm.ts`. Define `boxSum` and `inferRegion(stage, outputRegion)`. Keep the whole-image bounds as a fixture. Supply an independent test oracle that directly sums nine source pixels for each output.
2. Add `src/schedule.ts` and `src/plan.ts` with `lower(algorithm,shape,schedule) -> Plan`, `describe(plan) -> text` and source-stage IDs on generated loops. Check the plan by hand for the final row of the example.
3. Add `src/execute.ts` with `execute(plan,input) -> {output,producerEvaluations,peakScratchElements}`. Increment live storage on allocation and decrement it when leaving the body. These are logical lifetimes. A JavaScript runtime may keep an unreachable buffer until a later collection. Count inline producer evaluations at each substituted expression, even though no store is emitted.
4. In `test/` compare each result element with the direct oracle and a pinned Halide fixture. Use a wider accumulator in the Halide generator, cast each input before addition, request exactly W by H and export coordinates in row-major order. Include an impulse at a corner, a constant 255 image, the increasing example and the single-output case. Check B=1, B=H, B greater than H and a partial strip, each of which exercises a distinct lifetime or tail case.
5. Run the planning probe from the repository root with `node --conditions=ctk-source PATH` using this ticket's `scripts/01-probe.mjs`. The file `sources/probe.txt` records the counts. Register the proposed workspace through `.gate.d/10-suites-packages.ts` and use `npm run gate -- test --base "$BASE"` followed by a checkpoint. The parent describes the measured timing protocol on uu.

The experiment is complete when all schedules preserve every output coordinate, measured counts agree with the formulas, changing placement preserves the checked algorithm, and the report separates scratch capacity, producer work and elapsed time. If root uses less arithmetic but runs more slowly, investigate memory traffic before attributing a cause.

### Later

- Add a rolling row buffer to remove repeated halo work only after these lifetimes are measured.
- GPU lowering and parallel execution introduce synchronization and target-specific costs. The current question concerns serial placement.
- General affine region inference belongs with the tensor workspace once both applications require the same representation.
