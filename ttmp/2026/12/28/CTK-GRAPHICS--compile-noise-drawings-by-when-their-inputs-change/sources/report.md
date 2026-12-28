---
title: "Compiler Toolkit - Which parts of a drawing change with the sound"
aliases: ["CTK-GRAPHICS"]
tags: [project, compiler, graphics, glimmung]
type: project
status: complete
created: 2026-12-28
repo: /home/manuel/code/wesen/go-go-golems/compiler-toolkit
---

# Which parts of a drawing change with the sound?

Move one instrument down a pixel. Its screen coordinates change.
Does a program have to sample its curves again? To answer, follow
one of the instrument's lines through the drawing code. The line
moves with an audio parameter, receives a time-dependent distortion
and finally appears at a position chosen by the person using the
application. Each calculation depends on a different set of inputs.

Noise is a sound synthesizer and editor running on Glimmung, an
operating system for the Framework Laptop 12. A user assembles an
instrument from illustrated parts. The application uses JavaScript
functions to describe those parts. We wanted to keep one such
description while making it possible to select different execution
targets for the work inside it.

> [!summary]
> The Compiler Toolkit now reads Noise's trusted drawing catalog
> and emits executable JavaScript with selective geometry reuse.
> Of 248 drawing call sites, eleven can reuse a fixed line and two
> can reuse points while the vertical offset stays unchanged.
> We checked ordered calls on the CPU. The speed of a complete
> hardware renderer is still an open question.

## Follow nine points

The F12-OS source is `book/kern/devloop/host/noise-figures.js`.
At revision `babf51c`, the function named `clunk` starts on line 403.
These three statements occur in that order, with other calls between them.

```js
const y = e * 13
const D = c => c.map(([a,b]) => [a,b+y])
p.l(D(ln(247,34,247,86)),1.2)
```

The letter `e` denotes the current level assigned to this part.
The level ranges from zero to one. The function `ln` samples a
straight segment. The pen method `p.l` receives a list of positions
and the thickness of the stroke in design units.

The segment measures 52 units. The sampler divides its length by six,
rounds down and uses at least one interval. Here it chooses eight.
Including both endpoints gives nine positions with a spacing of 6.5.
For level 0.5 the vertical offset also happens to be 6.5. These two
equal numbers have separate causes. Change the level to one and
the spacing stays at 6.5 while the offset doubles.

| Sample | Original y | Local y at level 0.5 | At origin 800 | At origin 801 |
| ---: | ---: | ---: | ---: | ---: |
| 0 | 34 | 40.5 | 840.5 | 841.5 |
| 1 | 40.5 | 47 | 847 | 848 |
| 8 | 86 | 92.5 | 892.5 | 893.5 |

For this experiment the horizontal coordinate stays at 247, scale
is one and the pen introduces no distortion. We saved all nine
positions and both transformation matrices in the CTK-GRAPHICS
ticket's `sources/clunk.json`. Every number in the table is exactly
representable in both single and double precision. That makes this
a useful first test of the translation in a vertex program.

In a real frame the pen can move each sample differently. It uses
the sample index, level, time, scale and other inputs. A match in
the table checks one part of the calculation. It cannot establish
that a curved edge covers the same pixels on two devices.

## A source location and a sequence of events

One call in JavaScript can produce zero, one or many drawing events.
Consider the Clunk loop on lines 444–457. Its body contains a pen
call guarded by `e > 0.03`. The loop visits six angles. The following
results come from recording every call made by the entire function.

| Level supplied as a JavaScript number | Pen calls |
| ---: | ---: |
| 0.03 | 10 |
| 0.030000000000000002 | 16 |

The second number is the next representable double above the first.
Rounding the input before evaluating the comparison can remove six
strokes. Moving all calculations into a lower precision shader at
once would require an argument that such changes cannot occur.

An intermediate representation is data a compiler can inspect
between reading source and producing code. For this frontend the
representation combines an ordered list of source sites with the
original executable control flow. The list gives the compiler
places where a local expression can be replaced. JavaScript retains
responsibility for the order and number of visits.

The generated record for the conditional stroke has the identifier
`HEADS/clunk/7`. The final number is its ordinal starting at zero
within this version of the function. The record includes its source
interval, the argument expressions and the guards `i < 6` and
`e > 0.03`. At half level the six visits have one source identity.
The reference comparison keeps all six events in execution order.

This also explains why a repeated call cannot simply be deleted.
Two half-opaque strokes over a transparent background give opacity
0.75. Reusing their point array leaves both paint operations intact.

## How the compiler finds the inputs

The implementation lives in `apps/js/src/drawing.ts`, revision
`637b964` of compiler-toolkit. Acorn supplies the syntax tree.
The JavaScript frontend's existing `front/scopes.ts` associates each
reference with the variable declaration it reads. This matters for
a helper named `ln`. A local function with the same spelling might
read the current level. Only references to the catalog's own sampler
qualify for the fixed-line optimization.

```text
trusted source
      |
      v
Acorn syntax tree + lexical bindings
      |
      v
plan of sites and localized source edits
      |                           |
      v                           v
detached site records        executable JavaScript
      |                           |
      v                           v
dependency inspector         existing pen and Canvas calls
```

The `collect` pass indexes local definitions, the arguments of local
helper calls and additions to point arrays. The `inputs` traversal
then follows references to those definitions. A set of visited
bindings prevents cycles. Unioning inputs across several calls
may report more dependencies than a particular invocation reads.
That is useful for inspection. Permission to reuse an array still
requires a separate proof.

An early test failed on Echo. Two pen calls in a nested function
read the position calculated from an argument called `s`. The
expression for that argument appears elsewhere in the program.

```text
p.lv(i * 0.17)     sample an earlier level
       |
       q
       |
       s = q * 0.9 * sin(p.now * 9 - i)
       |
       leg(..., s, ...) or leg(..., -s, ...)
       |
       P(points) inside leg
       |
       p.s(...)
```

The original traversal stopped at a helper parameter. It could
say that work was opaque, meaning the compiler lacked a proof
that the work could be shared, but it lost the earlier level read.
The revised traversal follows the corresponding actual arguments
at each call. The inventory now records `delayedLevel` and `now`
alongside `opaque`. Echo still executes its original code.

The function `changes` groups input names by the way they vary.
For the translated line the following groups remain distinct.

- **Edit.** A palette edit changes the paint. Tolerance and stroke
  settings can change how a path is drawn.
- **Frame.** The level controls the translation. Time also affects
  pen movement, even when the geometric offset stays constant.
- **Instance.** Two instruments may use the same head at different
  positions and scales.
- **Vertex.** Pen displacement varies with the position of a sample
  within its path.

An iteration over 520 dust particles is a further case. Each iteration
can issue a disc operation. A particle index and a sample index
inside a path have different meanings.

## Exactly what gets reused

The compiler recognizes literal calls to the trusted line sampler.
It also recognizes an immediate translation of those samples by
a constant local binding equal to the part level times a literal.
It checks the lexical identity of the mapper, the input pair, the
captured offset and the level parameter. If any of these checks
cannot establish the required form, the original expression stays
in place.

A schematic version of the generated operation follows.

```text
when this site executes
    read the current offset
    if this site's last offset matches under Object.is
        use its saved points
    otherwise
        evaluate the original expression here
        remember its result and offset
    call the pen with the points and current style
```

A fixed line has an unchanging key. Each specialized site retains
one result within the loaded catalog. A different instance with
a different offset replaces that result. The test uses `Object.is`
so positive and negative zero stay distinguishable. The pen must
treat its argument as read-only. Reversal of an array in place,
for example, could otherwise change the next frame. The compiler
leaves the mutable Tank constructions alone.

The first compiler version replaced every method access with a
lookup in a table of method names. The generated source grew to
55,841 bytes. Directly replacing only the reusable arguments reduced
it to 52,709 bytes. The authored file is 52,198 bytes. The saved
3,132 bytes are a source size result. Neither number measures how
long the browser takes to draw.

## What the tests establish

The catalog harness loads the trusted original and compiled scripts
into separate objects. It records the effects before the drawing pen
and then invokes the real pen with a recording Canvas context. The
two observations distinguish an argument error from a later error in
how the pen applies movement and style.

| Observation | Exact matches |
| --- | ---: |
| Ordered pen calls and delayed-level reads | 12,347 |
| Canvas actions after the pen | 305,457 |
| Separate scene actions | 3,106 |

The test covers 28 pen programs, ten poses and two band configurations,
plus all six scene functions. It includes silent movement, the Clunk
threshold, different palettes and repeated drawings. The targeted
remote checkpoint `r12571` used the three drawing tests on x64 and
ARM64 and the JavaScript workspace type check on x64. The full
workspace and language conformance suites were outside that checkpoint.

The [[PROJECT REPORT - F12-OS - How early should Noise prepare the next picture|Room scheduling experiment]]
measured complete frames. The present comparison ends at Canvas
operations. The installed Noise renderer still uses its existing
generator. A later comparison has to include pen expansion, uploads,
synchronization and presentation before selecting a backend.

## Reproduce the boundary case

From the compiler-toolkit root with its dependencies installed, run
the following on a trusted F12-OS checkout. Adjust the last argument
if the two repositories are in different locations. The harness
executes the supplied JavaScript.

```sh
ticket=$(echo ttmp/2026/12/28/CTK-GRAPHICS--*)
node --conditions=ctk-source "$ticket/scripts/02-catalog.mjs" \
  ../../2026-12-24--f12-os
```

Open `sources/sites.jsonl` in the ticket and compare
`HEADS/clunk/5` with `HEADS/clunk/7`. Both depend on level, but
only the latter has a level-dependent guard. The first can reuse
its points across a change of origin. The second can disappear
entirely. Checking whether either choice makes a complete animation
faster requires a separate measurement.
