---
title: "Compiler Toolkit - Why a valid SIMD module drew the first point twice"
aliases: ["CTK-GRAPHICS-WASM"]
tags: [project, graphics, glimmung, compiler]
type: project
status: complete
created: 2026-12-28
repo: /home/manuel/code/wesen/go-go-golems/compiler-toolkit
---

# Why a valid SIMD module drew the first point twice

In a synthetic test, separate from the instrument below, a compiler produced a valid WebAssembly module for the calculation
(x, y) → (x, y + dy). We set dy to zero, gave the module two points,
and inspected the result.

| Memory in reading order | First x | Second x | First y | Second y |
|---|---:|---:|---:|---:|
| Input | 1 | 2 | 3 | 4 |
| Output before the fix | 1 | 1 | 3 | 3 |
| Required output | 1 | 2 | 3 | 4 |

Neither reading extended beyond the allocated memory. Every
instruction received a value of the required type. Why did a point
disappear? Answering that question explains when two calculations
can share a machine instruction and what a compiler must know to
make that decision.

## Where the two points come from

Noise is a synthesizer in Glimmung, an operating system for the
Framework Laptop 12. Noise draws each instrument as a creature.
The Clunk head draws a vertical line from (247,34) to (247,86).
The function ln in F12-OS book/kern/devloop/host/noise-figures.js
divides the length by six and rounds down to obtain eight intervals.
That makes nine samples, including the endpoints.

At sound level 0.5 the program shifts every y coordinate down by
6.5. The pen can then displace individual samples according to time,
construct an outline and assign colour. Finally the Room renderer
moves the vertices of that outline to screen positions. These are
different computations. The experiment compiled the final placement
and used the nine centerline positions as a small numerical test.
The [[PROJECT REPORT - Compiler Toolkit - Which parts of a drawing change with the sound|earlier frontend study]]
explains which operations can change before placement.

A matrix gives the renderer six numbers to use for a group of points.
The arithmetic for each point is independent.

```text
horizontal = (a × x + c × y) + tx
vertical   = (b × x + d × y) + ty
```

The implementation in apps/js/src/drawing-targets.ts emits these
two sums as the body of a numerical JavaScript kernel. A kernel is
the function that the compiler will run repeatedly. The coefficient
declarations carry the circuit compiler's existing knob annotation.
A knob holds a value constant for one invocation. This lets the
compiler load a matrix once outside the point loop.

## Two meanings for a lane

A binary64 number takes 64 bits. A 128-bit SIMD instruction can add
two pairs of these numbers in parallel. Each position in that vector
is a lane. The existing circuit compiler already used two lanes to
run two versions of an effect on the same incoming sample. In that
case the input should be duplicated. Two parameter settings can
produce different answers from that one input.

For points the intended sharing is reversed.

| Value | Two versions of an effect | Two adjacent points |
|---|---|---|
| Input | One sample broadcast twice | Two distinct coordinates |
| Parameters | One setting per lane | Same matrix in both lanes |
| Next iteration | Advance one sample | Advance two points |

In apps/circuit/src/lower.ts the input operation previously called
loadAll. Its vector implementation reads one value and fills every
lane with it. The point loop advanced by two, so the second coordinate
was never read. The fix in 65760e9 selects a full vector load for
point inputs. It preserves broadcast loads for shared coefficients.
A kernel with evolving state cannot use this independent-point loop.
The second point might need a result the first has yet to compute.

The scheduler checks another dependence that arithmetic alone cannot
reveal. If two outputs occupy the same bytes, their write order can
determine the result. The test in F12-NOISE-RENDERER/scripts/02-build.mjs
uses CTK's sampleSchedule with adjacent eight-byte ranges. It then
passes the same range twice. The second decision reports
`overlapping access to x`. The runtime uses separate input and output
arrays and only submits independent points.

## What crosses the module boundary

The compiler produced a 200-byte scalar module and a 226-byte
two-lane module. Each reserves 33 WebAssembly memory pages. A page
contains 65,536 bytes. Four arrays of 65,536 doubles occupy exactly
32 pages. Six coefficients require another 48 bytes, which accounts
for the last page.

```text
byte offset       field
          0       six coefficients
         48       x inputs
    524,336       y inputs
  1,048,624       x outputs
  1,572,912       y outputs
```

A section has at most 65,535 indices. In the worst case every index
names a different vertex. One spare position allows the last real
point to run with a zero partner. For the nine Clunk points the loop
processes ten positions and publishes nine. The caller uses two different bounds.

```text
inputX[9] = inputY[9] = 0
run(10)
for i from 0 through 8
    copy the two output values at i to the original vertex
```

No extra index reaches
the drawing service.

The browser writes two input doubles per new vertex and reads two
output doubles. It places the rounded results alongside the packed
colour in the existing 12-byte vertex. Rounding remains in JavaScript
because Math.round(-0.5) produces negative zero. Adding 0.5 and
taking the floor can lose that sign. The caller flushes pending
points before changing the matrix or closing the section. Otherwise
points already queued could move with the next creature.

## What the timing includes

On kernel build 26 of Glimmung, called generation 26 in the run logs, we ran the same 27 part and joint programs at five
levels. Two levels straddle the strict 0.03 branch. The F12 browser
compared all 8,400,436 full packet bytes per target with direct
JavaScript. A separate host run retained unchanged ranges between
calls, so its equivalent check covered 6,349,284 bytes.

| Geometry for 135 poses, ms | First order | Reverse order |
|---|---:|---:|
| Direct | 181.1 | 186.6 |
| Scalar | 110.5 | 140.4 |
| Paired | 280.6 | 156.0 |

Each duration starts when mesh construction begins and ends at
serialization entry. It includes other geometry and scheduling
delay. Serialization took another 2.8 to 4.2 ms per batch. Both
orders favour scalar here. For example, adding 2.8 ms to the
first scalar geometry measurement gives 113.3 ms. Adding 3.7 ms
to the reverse measurement gives 144.1 ms. These totals include
packing and are the ones used in the other two reports. The paired result changed enough to make
an instruction-level explanation speculative. The live order was
different again, as the [[PROJECT REPORT - F12-OS - What 25 frames per second left unresolved|Room report]]
shows. A vector instruction count alone cannot choose a renderer.

## Reproduce the failure

Read apps/circuit/test/sample.test.ts at the test named
“point batches load distinct samples and broadcast only knobs”.
From compiler-toolkit with the workspace packages installed,
run this focused test. The condition asks Node to resolve the
toolkit packages to their TypeScript sources.

```sh
node --conditions=ctk-source --test apps/circuit/test/sample.test.ts
```
It now uses a
nonzero shift, two unequal lanes, negative zero and a padded lane.
Trace the two loads in lower.ts. Predict which assertion would fail
if the input were broadcast again. The first x assertion would
receive 1 at index one, where it expects 2. The test cannot establish that a
live frame will meet its audio deadline. The raw timing windows are
in F12-OS notes/hw-runs/2026-12-28-motionfixed.txt, before the separate
editor failure at the end of that run.
