---
Title: Choose where a drawing runs and emit the vertex stage
Ticket: CTK-GRAPHICS-GPU
Status: active
Topics:
    - frontend
    - backend
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/drawing-targets.ts
      Note: Point lowering implementation
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-28T11:57:06.014072924-05:00
WhatFor: ""
WhenToUse: ""
---

# Choose where a drawing runs and emit the vertex stage

## Follow one command from the synthesizer

Glimmung runs on a Framework Laptop 12. Its browser hosts Noise, a
synthesizer. In Room each instrument draws a creature. Clunk is one
head. A change in loudness can move a line or cause a new line to
appear. A program that only moves yesterday's triangles will omit
new strokes.

Open book/kern/devloop/host/noise-figures.js in F12-OS. In HEADS.clunk,
find `p.l(D(ln(247, 34, 247, 86)), 1.2)`. Here e is the level, ln samples a line and D maps its points.
The line sampler divides
the length 52 by six and takes the integer part. Eight intervals
give nine points including both ends. D shifts every y by 13 times
the level. At level 0.5 the first local point is (247, 40.5).
Translate it down by 800 to obtain (247, 840.5). This is a centerline
sample. Noise must still construct the edges of a stroke before an
ordinary triangle renderer can fill it.

The same function tests `e > 0.03` inside a loop with six iterations.
Count all calls at the pen interface, including repeated loop bodies.
At exactly 0.03 the pen receives ten calls. At the next larger
JavaScript number it receives sixteen. Preserve the test and the
order of calls on the CPU. Moving arithmetic alone is legal when
its inputs are known and its results are consumed at the same place.

## The shared intermediate representation

An intermediate representation records facts one compiler pass
establishes for another. In compiler-toolkit, apps/js/src/drawing.ts
resolves the actual pen binding and records a source site. Its id
HEADS/clunk/5 names a call in source, not a particular execution.
An execution may occur zero or several times. Each execution supplies
the current placement, its own points and the original paint order.

```text
trusted catalog → drawing(source).get('sites')
                           ↓ select one ordered call
                local positions + affine expression
                    ↙                     ↘
       two CPU coordinate arrays      resident mesh + rows
                    ↓                     ↓
           indexed triangles       vertex stage on F12
```

For the drawing stage use finite local points, a finite affine
matrix [a,b,c,d,tx,ty] in Canvas order and Room's coordinate range.
The grid has eight units per pixel. Room accepts rounded integers
from −32767 to 32767. The formula before grid rounding is

```text
X = (a*x + c*y) + tx
Y = (b*x + d*y) + ty
```

Keep both expression order and the indices of the operands in one
description. The GPU reads [a,c,tx,0,b,d,ty,0] as two four-float
rows. Sending Canvas order directly would put b in the position
of c. A translation-only test would miss this error. Test a shear. Canvas [1,0,2,1,0,0] sends (3,4) to (11,4).
The row bytes represent [1,2,0,0,0,1,0,0]. Interchanging b and c
would instead produce (3,10).
Keep contour sampling, winding, clipping, opacity, paint and
index order with their present owners unless a separate experiment
proves equivalence. A new general JavaScript interpreter would duplicate
the browser. Use the compiler's existing graph and a small description
of these two expressions.

## First inspection

Start in compiler-toolkit at 4dda621. The catalog is trusted build
input. The browser receives compiled artifacts only. In a TypeScript
caller with the existing drawing function imported, try

```js
const g = drawing(source)
const sites = g.get('sites')
const line = sites.find(s => s.id === 'HEADS/clunk/5')
g.node('lines', ['sites'], xs => xs.filter(s => s.method === 'l'))
g.stages().get('lines').doc({summary: 'Ordered line sites'})
console.log(g.stages().describe())
```

The final expression inspects the stage graph without executing
the new stage. Check the source arguments and level dependency before
using the line. For unknown expressions retain the original call.

## What the graphics processor can do

An indexed mesh stores a table of corners and a list of triples
selecting the corners of triangles. The GPU fetches a corner and
runs a vertex shader to calculate its position. An instance is one
use of the mesh with its own placement. On the F12 a corner uses
eight bytes for two coordinates and four for premultiplied colour.
A placement occupies 32 bytes. Every corner in the same instance
sees the same two rows.

Generation 25 tested that operation. Moving 12,707 resident vertices
replaced 152,484 bytes with 32. A placement message after pool
release still caused 256,064 bytes of writes. Reuse requires both a
valid service copy and live GPU storage. The animated trio cost
3.667 and 3.326 ms more per service request on the experimental path.
Read the archived F12-GPU-VERTEX sources/windows.txt and pixels.txt.
Comparing the GPU image before and after pool loss gave zero
differences. This did not imply agreement
with the CPU. The direct comparison differed at three screen pixels.

## Select a stage and a target

Start with apps/shader/src/index.ts. Reproduce compiler(kernel(demo))
and inspect its compute output. That compiler maps unsigned words.
A draw also needs floating-point positions, interpolated colour,
vertex fetch and a layout shared with a later pipeline stage. Extending
the integer map by casting its output would leave those jobs undone.

Use the shared expression to emit GLSL in the build process. For each
axis substitute the point and the matching row. Preserve the operation
order with precise intermediate values. Round to the eighth grid,
write depth zero and homogeneous coordinate one, and pass through
the colour. Compare against F12-GPU-VERTEX/scripts/10-room.vert.
Compile with the recorded Mesa host build and compare the installed
roomvertex.js artifact. Reuse the fixed installed program when identical.
A new on-device compiler would enlarge the trusted runtime without
changing this calculation.

| Location | Value | Changes when |
|---|---|---|
| 0 | local x and y | vertex index changes |
| 1 | premultiplied colour | vertex index changes |
| 2 | horizontal row | instance changes |
| 3 | vertical row | instance changes |

The F12 driver in book/kern/devloop/js/drivers/render.js consumes
`batch.instances(vertices,ids,count,rows,times)`. Count refers to
indices. Times refers to complete row pairs. In the compiler output
check the header at slot zero, position at one and colour at two.
The next ordinary mesh must restore its own input stepping.

## Splitting a drawing

The cheapest implementation to test is a fixed split. Let the CPU
choose a branch, construct paint and produce the two rows. Let the
GPU transform a known mesh. Compare that with a plan using measured
time in one unit per identical work item. Never add a per-point cost
directly to a per-frame cost. Count setup on first use and all transfer,
wait and redraw costs on the edge that actually incurs them.

```text
for each executed site in paint order
    if placement is unproved or a dependency is opaque
        keep the original CPU call
    otherwise compare complete costs for this execution
    on GPU choice
        ensure local geometry and paint match the current version
        upload missing data before binding rows
        submit indexed draw and preserve resource lifetime through completion
    on CPU choice
        append transformed vertices in their original order
```

For a frame of N points use microseconds throughout. Compare
CPU = setup + N × arithmetic + packing + submission with
GPU = setup + conversion + upload + execution + wait + redraw.
Include the same downstream presentation boundary for both.
Missing cost evidence keeps the original implementation. Require
at least 1000 microseconds saved per frame for rollout under F12
measurement policy. A cheap isolated operation can still lose this test.

A CPU branch followed by the shifted line is a mixed program. The
CPU decides whether the additional six strokes exist. Do not sort
calls by target. A transparent red stroke over blue can have a
different colour when the order is reversed. Consecutive equal
placements do not authorize sharing the colours.

## Integration and checks

1. Inspect the source site's offset and its relation to level. Treat
   the displaced line and a raw line with folded translation as two
   representations of the same example. Adding 6.5 to both would
   put the first point at 847.0.
2. Compare the two origins 800 and 801, a shear, reflection and
   clipping. Check CPU doubles before rounding, packed float rows
   and the rendered strip separately. Single precision can change a
   rounding decision. Never infer general equivalence from a grid case.
3. Change the edit revision, resize, retire storage, then repeat the
   same placement. Validate stale handles, ranges and permissions at
   the service boundary before a draw. No request may carry executable
   instructions. Prefer the named driver test to exposing a new public
   endpoint for an experiment.
4. In F12-OS use js/tests/render.js and the packet tests preserved
   by F12-GPU-VERTEX. Compare a fixed GPU choice against direct and
   scalar or paired CPU choices on identical inputs. A tie keeps the
   existing path. Reject candidates with changed images or missed
   playback even where isolated arithmetic wins.

## Later

- A native floating-point instruction selector requires independent
  compiler and device validation. Mesa already supplies this stage.
