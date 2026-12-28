---
Title: Compile one drawing into scalar and paired point loops
Ticket: CTK-GRAPHICS-WASM
Status: active
Topics:
    - js
    - backend
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/circuit/src/lower.ts
      Note: Point lowering implementation
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-28T11:57:05.012104689-05:00
WhatFor: ""
WhenToUse: ""
---

# Compile one drawing into scalar and paired point loops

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

## From scalar arithmetic to paired arithmetic

The question is how much time the browser can save by moving the
affine step into WebAssembly. Keep the receiver draw/service.js and packet format unchanged to
isolate this decision. Direct JavaScript is the simplest candidate.
It already has each point in hand. A compiled loop must pay for moving
points into memory it can address.

Read apps/circuit/src/compile.ts, lower.ts and schedule.ts. A circuit
kernel here is a numerical function with inputs and outputs. A knob
is an input shared by a whole invocation. Use the six coefficients
as knobs and the two coordinates as point inputs. The compiler moves
knob-only work out of the loop. The lowerer emits CTK Mid operations
and the existing Wasm backend serializes them. A preliminary compile
of x and y+dy validated both f64 and f64x2 modules.

```text
point number     0     1     2     3     4     5     6     7     8
input X         247   247   247   247   247   247   247   247   247
input Y          40.5  47    53.5  60    66.5  73    79.5  86    92.5
paired steps    └──────┘    └──────┘    └──────┘    └──────┘    tail
```

Two binary64 numbers occupy one 128-bit register. A vector addition
operates on both numbers independently. The ninth point has no partner.
Reserve an even number of slots, initialize the spare lane and consume
only real results. Running a second scalar module for the tail adds a
call and a second memory. Padding is sound only for independent points
with disjoint outputs and no effects. Never pad the pen calls themselves.

## Implementation guide

1. Use the shared expression to build a pure tick(x,y) through
   `compiler({js}).get('opt').kernel`. Record the knob layout from
   the returned kernel. Source order alone is insufficient evidence.
2. Ask `sampleSchedule(kernel, trial).get('decision')` about adjacent
   points. Give each output its byte interval and allocation identity.
   Test an overlapping write and an ordered effect. Both must block
   pairing. The scheduler proves independence for the declared accesses.
   The actual caller must keep inputs separate from output and paint.
3. Use `lower(kernel,{shape,pack:'points',block})` with f64 and f64x2.
   Share one artifact per shape across frames. Read layout offsets in
   bytes. Float64Array element indices count eight-byte values.
4. In room-mesh.js, queue newly discovered vertices under one matrix.
   Flush before a matrix mutation, restore, or section close. A reference
   to an existing vertex adds an index only. Keep the first id of the
   batch to place the transformed coordinates beside the packed colour.
   The existing section holds at most 65535 indices. Round its maximum
   vertex count up to 65536 only inside paired working storage.

```text
flush(matrix, first, count)
    pack current matrix into knob slots
    run scalar count or paired even length
    for every real point in order
        round output using the original JavaScript rule
        check coordinate range
        write x and y into the 12-byte vertex at first + point
    forget queued inputs before accepting a new matrix
```

Compare exact packed words including negative zero. JavaScript
Math.round(-0.5) produces negative zero. An apparently equivalent
floor expression loses that sign. Retain JavaScript rounding after
the compiled loop. An unused lane never increments the vertex or
index count. The first two-point probe repeated the first input.
In lower.ts use a full vector load for independent point inputs.
Keep broadcasts for shared knobs and copies of one time step. Use a fresh mesh for a new build or view so that
no pointers into old module memory survive.

## Evidence that decides adoption

Run the same authored programs at rest, on the branch boundary and
during motion. Compare point bytes first, complete packets second,
then the visible Room. Count initial memory, per-batch copies, setup
time, arithmetic, packing and request bytes separately. A benchmark
that starts after packing answers only the arithmetic question.
Use the laptop's saved trio and the same audio controls for the
direct and compiled windows. Record service and presentation timing
and missed frames. Preserve the direct path if a repeatable saving
of at least the project's 1 ms per frame is absent or a packet or
playback check fails. Give the actual costs to CTK-GRAPHICS-GPU.

## Later

- Compiling the contour builder requires explicit rules for the
  stroke joins and self-intersections. This experiment isolates placement.
