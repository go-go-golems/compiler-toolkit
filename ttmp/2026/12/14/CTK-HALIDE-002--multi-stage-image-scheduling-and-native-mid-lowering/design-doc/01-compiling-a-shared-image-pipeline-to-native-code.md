---
Title: Compiling a shared image pipeline to native code
Ticket: CTK-HALIDE-002
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/halide/src/algorithm.ts
      Note: Pixel expressions and absolute ranges
    - Path: repo://apps/halide/src/index.ts
      Note: Stage graph and execution
    - Path: repo://packages/mid/src/program.ts
      Note: Native program interface
    - Path: repo://ttmp/2026/12/14/CTK-HALIDE-002--multi-stage-image-scheduling-and-native-mid-lowering/scripts/01-baseline.mjs
      Note: Reproduce filter work and scratch counts
ExternalSources: []
Summary: "Shared image producers, memory bounds and native CPU lowering"
LastUpdated: 2026-12-14T00:39:01.040273102-05:00
WhatFor: "Understand and validate image scheduling"
WhenToUse: "When modifying an image stage or its execution order"
---

# Compiling a shared image pipeline to native code

## What the compiler computes

An image stage assigns a value to every requested coordinate. Its definition states how to sample an input image or another stage at fixed relative offsets. A schedule decides which of these values to compute in advance, how often to recompute them and where to keep them. This distinction lets a compiler change storage and work without changing the requested pixels.

Our task is to turn the two-stage filter in `apps/halide` at revision `2543d3b` into a compiler for directed acyclic graphs of image definitions. A directed edge from P to A means A reads P. Several consumers can share P. Acyclicity gives an order in which all producers precede their consumers. The program has a single final image. The compiler will also produce a Mid program, the repository's intermediate representation for CPU code generation.

This guide follows a directional filter. The notation `I(x,y)` denotes a byte in a grayscale input. Define a horizontal smoothing stage P, a vertical smoothing stage B, and a vertical difference D. The result F combines brightness with an amplified derivative.

```text
P(x,y) = I(x-1,y) + 2 I(x,y) + I(x+1,y)
B(x,y) = P(x,y-1) + 2 P(x,y) + P(x,y+1)
D(x,y) = P(x,y+1) - P(x,y-1)
F(x,y) = B(x,y) + 4 D(x,y)

            +--> B --+
I ----> P --+        +----> F
            +--> D --+
```

This is a signed, unnormalized response. A uniform byte image of 8 produces 128, because P produces 32, B produces 128 and D vanishes. A consumer displaying the result must choose how to scale or clip it. The filter compiler preserves its integer value. Giving P two distinct stage identities would prevent the compiler from recognizing shared work. A shared name makes that identity explicit.

## Reproduce the starting point

From a checkout with npm workspaces installed, use `node --conditions=ctk-source` and the path to `scripts/01-baseline.mjs` under this ticket. The script runs an existing separable filter with horizontal and vertical weights [1,2,1]. A five-row result needs seven input rows. This size includes a complete three-row window, a ring wrap and a short final strip when strip height is two. It also constructs and verifies a two-value Mid function using `mid.program()`. The [recorded observations](../sources/baseline.txt) give the following results.

| Schedule | P evaluations | Scratch elements | Sum of outputs |
|---|---:|---:|---:|
| Inline | 75 | 0 | 40528 |
| Root | 35 | 35 | 40528 |
| Two-row strips | 55 | 20 | 40528 |
| Rolling | 35 | 15 | 40528 |

For inline placement each of 25 outputs evaluates P three times. At root there are 5 × 7 distinct P cells. Each fresh strip computes two additional rows, so the three strips compute 5 × (5 + 6) cells. Rolling keeps the three most recent live rows. Scratch counts exclude caller input and final output. A common sum can conceal swapped pixels. Correctness tests therefore compare every pixel.

Read `apps/halide/src/algorithm.ts` first. The toolkit defines `Pixel` with `tk.ir`. A value of this intermediate representation describes a read, multiplication by a constant, or sum. An evaluator supplies the implementation of each operation. At the starting revision, the meaning of a read depends entirely on which of the two stages calls it. The old execution loop in `src/index.ts` can bind a read either to the byte input or to the sole horizontal intermediate. It cannot uniquely encode F reading B and D.

The same probe found one execution of domain analysis across four scheduled plans. The existing stage graph already separates compiler dependencies. Retain it. The stage graph controls recomputation inside the compiler. The image graph specifies the runtime computation. Mixing these two kinds of dependency would tie cache invalidation to pixel execution.

```text
Compiler inputs and derived artifacts

kernel ---> algorithm ---+
                  |      |
shape --------> domain   |
                  |      v
schedule ---------+---> plan -------> mid
                          |            |
input bytes ------------> execute      +--> native code
                             |                 |
                             v                 v
                          pixels            pixels
```

## Source API and input domain

`compile(shape, schedule?, kernel?)` accepts the existing separable coefficient pair or a `Pipeline` of named stages. Separable coefficients are a compact way to write a horizontal stage and a vertical stage. Elaborate them once into the general definitions. Both forms must use the same range analysis, schedule construction, executor and Mid lowering.

```ts
interface Tap {
  from: string
  dx: number
  dy: number
  factor: number
}
interface Pipeline {
  stages: readonly {
    name: string
    taps: readonly Tap[]
  }[]
  output: string
}
```

- Each name identifies one definition. Reserve `input` for the single byte image. The designated output and all dependencies must resolve. Declaration order does not determine evaluation order.
- Each definition is a nonempty finite sum of signed i32 coefficients times relative reads. Integer offsets may be negative. Weights of zero still request their declared coordinates.
- Use positive safe integer dimensions and discrete, exactly representable rectangle endpoints. Use finite graphs and images that fit the host's memory. The native address space must fit Mid's 32-bit addressing and the command host's transfer limits. The compiler checks storage limits before emitting code.
- Provide a packed `Uint8Array` for the inferred input rectangle, increasing x first. The top-left byte corresponds to the rectangle's lower coordinates, which may both be negative. There is no implicit edge extension.
- Use immutable definitions, graph results and plans. To change inputs, use `g.set('kernel', next)`, `g.set('shape', shape)` or `g.set('schedule', schedule)`. Each run has its own input and output storage.

The following source builds the running example. A tap from `P` at offset (0,−1) requests the P value one row above the caller.

```js
const t = (from, dx, dy, factor = 1) =>
  ({ from, dx, dy, factor })
const kernel = {
  stages: [
    { name: 'P', taps: [
      t('input',-1,0), t('input',0,0,2),
      t('input',1,0)] },
    { name: 'B', taps: [
      t('P',0,-1), t('P',0,0,2), t('P',0,1)] },
    { name: 'D', taps: [
      t('P',0,1), t('P',0,-1,-1)] },
    { name: 'F', taps: [
      t('B',0,0), t('D',0,0,4)] }
  ],
  output: 'F'
}
const g = compile({width:5,height:5},
  {kind:'rolling', inline:['B','D']}, kernel)
const plan = g.get('plan')
const pixels = new Uint8Array(49).fill(8)
const result = execute(plan, pixels)
```

### Two analysis orders

Resolve names and sort the graph with a traversal of producer edges. A visit to a definition on the active dependency path identifies a cycle. A visit to a completed definition reuses its result. The compiler can report the stage name for an unknown read or a cycle during graph construction. Deduplicate definitions, never read occurrences. For example, three distinct reads from P contribute separately to B.

Propagate magnitude bounds in producer order. For input, use 255. For a stage S compute the sum over its taps of `abs(factor) × bound(source)`. Every partial sum of the emitted expression lies within that conservative interval by the triangle inequality. Reject an expression during construction when this bound exceeds 2³¹−1. The expression may cancel exactly, but accepting that case would require a stronger proof. Build a balanced sum so a long horizontal convolution has logarithmic addition depth.

Unsigned 16-bit storage suffices if each term is proven nonnegative and the bound does not exceed 65,535. Other accepted stages use signed 32-bit storage. P is bounded by 1,020 and B by 4,080. D has signed bound 2,040 and F signed bound 12,240. A single i32 storage type everywhere is simpler but doubles memory for P and B.

Coordinate bounds flow in the opposite direction. A region is a half-open rectangle [x0,x1) × [y0,y1). A translated read shifts both endpoints. Accumulate the smallest enclosing rectangle across all demands before propagating farther upstream.

```text
region[output] = [0,W) x [0,H)
for each S in reverse producer order:
  for each tap T in S:
    translated = shift(region[S], T.dx, T.dy)
    region[T.from] =
      enclosure(region[T.from], translated)
```

For the running example B, D and F each occupy [0,5) × [0,5). P must cover [0,5) × [−1,6) and input must cover [−1,6) × [−1,6). Suppose a consumer also needs P two rows below its output. Its upper exclusive endpoint is 7, and all uses of P must share the resulting eight-row allocation at root. Taking only the first consumer's bounds would silently select an unrelated ring row.

A rectangle may include gaps when two reads are far apart. Computing those gaps gives contiguous loops and fixed strides. A set of sparse shapes can reduce extra work but requires additional indexing. `apps/tensor/src/affine.ts` handles substantially richer symbolic affine constraints. Fixed translations over known rectangles reduce to addition and extrema, so this compiler can avoid a symbolic constraint solver.

## Construct the schedule

The plan chooses which intermediates to materialize, meaning that their values are stored for later reads. `{kind:'inline'}` computes all intermediates at use sites. Other schedules can specify selected intermediate names in `inline`. A fully materialized schedule is simpler but wastes storage on immediately consumed stages like B and D. The output is always written. Choose one strip partition shared by all stored intermediates. Independent strip boundaries would require a separate lifetime analysis for every edge.

- `root` covers the entire output in one band.
- `strip` takes a positive integer `rows` and recomputes overlaps between adjacent bands.
- `rolling` consumes one output row at a time and fills only previously unseen producer rows.

Normalize each stage to its own origin. If S reads P at (dx,dy), then the local P column is `x + S.x0 + dx − P.x0`, and similarly for y. The translation after adjustment is nonnegative, by enclosure. This permits ordinary unsigned remainder in Mid and prevents negative JavaScript array indices.

For each stage S let `halo = height(region[S]) − H`. A band of K output rows starting at y needs local S rows [y,y+K+halo). All shifts are constant and all demands are translations of the same output domain, so this follows by subtracting S's lower endpoint from the translated union. Root needs H+halo rows. An ordinary strip needs min(rows,H)+halo. The rolling window needs 1+halo.

```text
Output y    Local P rows    New rows    Physical slots
0           [0,3)           0,1,2       0,1,2
1           [1,4)           3           0
2           [2,5)           4           1
3           [3,6)           5           2
4           [4,7)           6           0
```

The overwrite at y=1 destroys row 0 only after the previous band consumed it. All consumers at y=1 read rows 1 through 3, and all future lower bounds are at least 1. This proof also covers multiple levels of materialization. Compute fills in producer order within each band. Inlined definitions recursively translate their reads and have no physical slots.

A plan must stay compact when image height grows. Represent a repeated series of bands with a start, count and step, and a list of stage fills. A rolling plan can describe its initial fill and steady state separately. A strip plan can split complete bands from a possible short tail. Avoid emitting a copy of the loop body for every row.

```text
for group in plan:
  for base in group.bases:
    for fill in group.fills in producer order:
      for y in base + fill.localRows:
        for x in columns(fill.stage):
          evaluate expression with translated reads
          store at (y mod allocatedRows, x)
```

The executor in `src/index.ts` implements this contract using typed arrays and the existing `Pixel.eval` operation. `execute(plan, input)` returns the typed output, number of intermediate evaluations and peak scratch elements. Record per-stage work as well. Counting elements alone obscures differences between unsigned and signed storage. Compute bytes as the sum of allocated cells times the corresponding element sizes.

## Lowering the plan to Mid

Mid represents a program as module declarations plus executable functions. Each function uses single static assignment. A computed value has one definition. A loop carries a changing induction variable by passing a new value to the header block on each back edge. `packages/mid/src/program.ts` assigns handles to imports and local declarations. `packages/mid/README.md` demonstrates building a function and checking the result with `verifyMid`.

```text
entry --> header(i) -- i >= bound --> done
             |                         ^
             v                         |
            body                 enclosing loop
             |
             +------ header(i+1)
```

Build `filter()` from the same group and fill descriptors consumed by the serial executor. Translate a pixel read from an inlined stage by emitting its expression at the requested coordinates. Translate a stored read into an address and a width-specific load. An unsigned 16-bit load must zero extend. A signed i32 stage uses the full word. The same known width determines each store. Emit offset arithmetic in bytes.

```text
row  = localY mod liveRows
cell = row * stageWidth + localX
addr = stageBase + bytesPerCell * cell
```

Use `mid.program` with linear memory sized in Wasm pages. Reserve the first twelve bytes for the address, length and transferred count of one WASI buffer. Place the packed input after it. Align the output and scratch buffers to their element widths. Validate the layout before converting byte offsets to i32. Region bounds prove internal reads. Validate caller-supplied lengths at the host boundary as well.

```text
host bytes -> fd_read -> input -> filter -> output
                                              |
host typed array <- binary stdout <- fd_write-+
```

`src/io.ts` will declare WASI imports before local functions and emit the command entry point after declaring the filter. Transfer the image in bulk, handling partial reads and writes. A scalar host invocation per pixel would introduce process communication for every cell. `src/native.ts` will reuse the native WASI host in `packages/run/src/run/native.ts` to build one shared object and execute it in a fresh process for each image. This isolates consecutive inputs. The current host's 256 MiB output buffer and 60-second execution timeout also constrain native runs.

```js
const session = nativeSession(plan, g.get('mid'))
try {
  const image = session.run(pixels)
  // Compare image with result.output.
} finally {
  session.close()
}
```

Use the Mid program for that exact plan. A change in coefficients or image dimensions may change addresses and the element type of the result. A schedule edit changes materialization and loops. The `mid` node depends on `plan` so a new request after any of these edits lowers the correct program.

## Implementation sequence and review

1. In `apps/halide/src/algorithm.ts` add named taps, normalization of the separable source, producer ordering, expression construction, range checks and reverse rectangle inference. Confirm with the hand calculations above and an asymmetric second consumer.
2. Put the compact groups and storage allocation in `src/plan.ts`. Expose them through `src/index.ts`. Review the short strip, one-row image, rolling warmup and the transition after repeated wraps. Test graph cache invalidation and reuse of an earlier plan on fresh inputs.
3. Add the workspace dependencies `@go-go-golems/ctk-mid` and `@go-go-golems/ctk-run` in `apps/halide/package.json` and update the root lock. Emit `src/mid.ts` and the WASI boundary. Reuse the repository's verification and native code generation passes. Examine the number of Mid values for two heights with identical group structure to detect accidental unrolling.
4. Cross-check the same input and schedule family against a pinned CPU Halide fixture. Generate the reference independently in this ticket's `scripts/` directory. Exercise signed values, an impulse, extreme bytes, asymmetric halos, shared consumers, reordered declarations, mixed inline placement and repeated runs. Keep the existing separable test suite in `apps/halide/test/image.test.ts`.
5. Ask Gate for the application tests and typecheck with `--base 2543d3b`. Confirm native execution on x64 and Arm64 in the integrated checkpoint. Compare observable values, avoiding any dependency on an exact instruction listing. Report timing on uu separately from logical scratch and work counts.

## Later

- General boundary conditions need a policy for samples beyond the supplied input.
- Nonlinear operators and reductions need new range proofs and dependency rules.
- Independent nesting per edge needs a liveness model beyond a common strip partition.
- SIMD, parallel workers and automatic schedule search need a validated scalar cost baseline.
- Multiple simultaneous output images would require an explicit output layout and joint consumer schedule.
