---
title: "Compiler Toolkit - From a JavaScript line to an Intel vertex program"
aliases: ["CTK-GRAPHICS-GPU"]
tags: [project, graphics, glimmung, compiler]
type: project
status: complete
created: 2026-12-28
repo: /home/manuel/code/wesen/go-go-golems/compiler-toolkit
---

# From a JavaScript line to an Intel vertex program

Noise draws an instrument with a JavaScript call. The laptop's
graphics processor receives triangles and a small machine program.
What information must survive the translation between them?

Consider the sixth site, numbered five, in HEADS.clunk in the catalog.
The pen receives a vertical stroke of width 1.2.

```js
p.l(D(ln(247, 34, 247, 86)), 1.2)
```

Here ln samples a line and D adds a displacement equal to thirteen
times the current sound level. The site is one call in the source
file. A call inside a loop can run many times, and a call inside a
branch can disappear. The compiler must preserve those distinctions
even if two calls happen to draw the same pixels in one frame.

## Retaining a fact across compiler passes

A compiler pass takes a representation of the program and produces
another representation or a fact about it. In compiler-toolkit
apps/js/src/drawing.ts the frontend resolves references to their
lexical definitions. A different function also named ln could
produce different points. A spelling match alone cannot justify
moving any work.

The site record for HEADS/clunk/5 now includes these facts.

| Field | Observation |
|---|---|
| ends | 247, 34, 247, 86 |
| dy | 13 per unit of level |
| control | No enclosing condition at this site |
| paint | Depends on palette |
| reuse | Local points can depend on level |

Of 248 catalog sites, 13 carried a recognized line description.
Even those lines can acquire time-dependent displacements during
stroking. The consumer must identify the actual local mesh and paint.
Reusing a site identifier for that job would let yesterday's
coordinates survive a change in loudness.

The original JavaScript still executes control flow. At level 0.03
Clunk issues ten calls. At the next larger binary64 value there are
six more. The compiler can transform the coordinates of a selected
draw without predicting whether the next call will execute.

## Expressing placement once

The graph in apps/js/src/drawing-targets.ts represents two ordered
sums. Its kernel target feeds the [[PROJECT REPORT - Compiler Toolkit - Why a valid SIMD module drew the first point twice|WebAssembly compiler]].
Its vertex target supplies a shader, the program that computes
a screen position for an input corner. The two targets differ in
numeric precision and in the arrangement of their inputs.

```text
Canvas coefficients       a   b   c   d   tx  ty
GPU horizontal row        a   c   tx  0
GPU vertical row          b   d   ty  0

horizontal = a × x + c × y + tx
vertical   = b × x + d × y + ty
```

Treat the point as a column (x,y,1). Each row multiplies that
column. The fourth stored float is unused. Apply [1,0,2,1,0,0] to (3,4). The answer is (11,4).
Interchanging the off-diagonal entries gives (3,10). This is why
the test includes a shear. With a translation both entries are
zero, and an incorrect layout could pass every translation test.

The GPU consumes two rows of four binary32 values. Each row takes
16 bytes. Vertex inputs zero and one provide position and premultiplied
colour. Inputs two and three supply the rows and advance only when
another copy of the mesh begins. The program rounds positions to
the eighth grid and writes depth zero and homogeneous coordinate one.

## Which compiler produces the instructions?

CTK's integer compute example produced 224 bytes. A compute operation
on unsigned words does not supply floating-point vertex inputs or
the layout consumed by later drawing stages. We used CTK to generate
the vertex source and Mesa 26.3.3 on the build host to compile that
source for the F12.

The generated source matched the reference shader. The build produced
the same 400 machine-code bytes as the installed program. The layout
lists three output slots with position at one and colour at two. The
driver can keep its existing input checks and its installed program.
There is no need for the browser to supply machine instructions.

```text
Build host       trusted catalog → CTK → vertex source → Mesa → driver
Laptop CPU       branch → mesh identity → rows → ordered commands
Laptop GPU       indexed positions + rows → covered pixels → surface
```

## Keeping CPU and GPU work in order

The compiler emits a JavaScript fragment for the trusted driver
caller. It waits for any required geometry upload, constructs a
Float32Array in row order, writes the underlying bytes to graphics
memory and awaits the indexed draw. Awaiting completion keeps the
caller from replacing the rows while the device still reads them.

A resident line has its vertices and indices in GPU memory.
The edit revision identifies the program version. The mesh identity
identifies the exact local geometry after the pen has run. The
allocation generation changes when storage is reclaimed. The
surface identifies the image receiving the draw.

A previous copy can be reused only when its site, edit revision,
local geometry identity, paint, surface and allocation generation
agree. Losing storage changes the allocation generation even if
every pixel should stay the same. The tests change those identities
one by one and verify that the next GPU plan asks for an upload.
The archived packet test also exercises stale frame bases and a
lost graphics pool.

One policy always uses the vertex stage for an eligible resident
line. The measured policy compares durations for the same work
and keeps the original route on a tie. It accepts separate observed
costs for a resident draw and one needing an upload. Each duration
must include the relevant waiting and conversion. Adding GPU time
to a service interval that already contains it would count it twice.

For the complete 135-pose batch, CPU observations included construction
and serialization. Scalar took 113.3 and 144.1 ms in the two orders.
It won both decisions among measured candidates. There was no
comparable resident GPU measurement for that complete batch. The
planner therefore excluded it. This is a selection under incomplete
evidence. It establishes no global CPU advantage. Live playback
also includes audio, service work and presentation. The highest
live rate came from the paired kernel.

## Checking one generated draw

The first pair in ends is (247,34). Positive y goes down the screen.
At half level the local y becomes 34 + 13 × 0.5 = 40.5. Origin 800
therefore places the first point at 840.5. The hardware
fixture surrounds the centerline with a two-unit strip to make
coverage countable. It uses origins 800 and 801 and three moving
circle fans. This fixture deliberately omits the original pen's
width and time distortion. The device compared two ways of placing
the same triangles.

At each origin the direct and generated draws agreed at every pixel.
The strip covered 104 pixels. The three discs covered 206.
The graphics driver rejected a sixteen-byte allocation for the
32-byte placement when it encoded the command. The Room service
also rejected a caller outside the local browser. These checks
apply at different boundaries.

Inspect CTK commits 64592d8 and cc1080b and the F12-OS log
notes/hw-runs/2026-12-28-motiondispatch.txt. Run the renderer ticket's
02-build.mjs before 09-mixed.py on a development laptop. Change the
translation from 800 to 806.5 while keeping the displaced local
points. Predict the first y coordinate before running it. The incorrect placement
is 34 + 6.5 + 800 + 6.5 = 847. The second 6.5 already appears in the
local point. The correct placement uses it only once. Even a correct result leaves
the [[PROJECT REPORT - F12-OS - What 25 frames per second left unresolved|full Room quality and timing checks]]
to perform.

For a repeatable build, start in the F12-OS checkout with Node 24,
the compiler workspace dependencies installed and the CTK checkout
in the sibling go-go-golems directory. The following command runs
the compiler and compares the generated source without a device.

```sh
set -- ttmp/2026/12/28/F12-NOISE-RENDERER--*/scripts
mkdir -p out
SHORT=1 tools/careful.sh node --conditions=ctk-source \
  "$1/02-build.mjs" ../go-go-golems/compiler-toolkit
cmp out/room.vert ttmp/2026/12/28/F12-GPU-VERTEX--*/scripts/10-room.vert
```

The device check additionally requires Glimmung with the matching
driver, Paper Noise open with GPU test off and the development
interface reachable. Run `python3 "$1/09-mixed.py" HOST` in that
shell, replacing HOST with the F12 address. Expect delta zero
at both positions.
