---
Title: Compile Noise drawings by when their inputs change
Ticket: CTK-GRAPHICS
Status: active
Topics:
    - js
    - frontend
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/28/CTK-GRAPHICS--compile-noise-drawings-by-when-their-inputs-change/scripts/01-graph.mjs
      Note: CTK demand probe
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-28T10:22:23.386268473-05:00
WhatFor: ""
WhenToUse: ""
---

# Compile Noise drawings by when their inputs change

## What exists and what is planned

At 1b77b38, only the existing F12 generator, the toolkit graph methods
and the attached dependency probe run. The drawing graph below is the
proposed implementation contract. The probe exercises invalidation on
one coordinate. It establishes neither a browser speedup nor full
drawing correctness. This ticket ends at an executable catalog and
a differential test. Renderer speed, redraw and image equivalence
are separate experiments.

## Which part of a drawing needs the sound level?

A vertical line on the Clunk instrument starts at (247, 34) in the designer's coordinates. When the level of this band reaches 0.5 that point moves down by 6.5 units. Drag the figure one pixel to the right. The point on screen changes again. This is a level read by the drawing program, independent of how loudly the speakers play. Does the drawing program need to calculate 6.5 a second time?

A compiler can answer if it knows which inputs the calculation reads. We will follow this line through the existing compiler, try a calculation with the Compiler Toolkit (CTK) and design an extension for animated drawings. You need JavaScript functions and arrays, but no compiler or graphics experience.

Noise is a synthesizer running in the local browser on Glimmung, an experimental operating system for the Framework Laptop 12. In its Room editor each instrument has a head, body parts, legs and joints. The bands move in response to sound. The experimental GPU test mode sends triangles to a drawing service that controls the graphics processor. On generation 17 the saved three-instrument movement called Sleep reached 20.15 visible frames per second and missed 5,499 stereo sample frames in 6.204 seconds. Keeping sound continuous matters even when the pictures get faster.

## Read the original drawing

In F12-OS revision `a5518a7`, paths below start at `book/kern/devloop/`. Find `clunk(p, e, t)` in `host/noise-figures.js` near line 403. Here are three statements with intervening drawings omitted.

```js
const y = e * 13
const D = c => c.map(([a,b]) => [a,b+y])
p.l(D(ln(247,34,247,86)), 1.2)
```

`e` is the level supplied to the part. `ln` samples the segment. Its length is 52 units, so `floor(52 / 6)` gives eight intervals and nine points including the ends. `D` moves every point vertically. At level 0.5 the endpoints become (247, 40.5) and (247, 92.5). The pen method `p.l` requests a stroke of nominal width 1.2. The original points are fixed. The translation depends on the level.

Design points still need the pen near line 1740. It adds a time-dependent displacement, stretches the band and applies its local origin and scale. The scene's `pose` supplies the matrix for moving, turning and scaling the complete instrument. In `js/services/desk/ui/room-mesh.js` the renderer expands strokes and fills into triangles and applies the matrix while rounding positions to eighths of a backing pixel. A backing pixel is a sample in the actual drawing image.

Moving an entire completed stroke into the cache would give a wrong result if the level stayed fixed but the pen changed. The pen's wobble changes at `floor(now * 7)` boundaries. With nonzero energy it also uses `cos(now * 137)` between boundaries.

## Run a calculation on the build host

Use the sibling CTK repository at `48a8aa7` with its workspace dependencies installed and the project's TypeScript-capable Node. From the F12-OS root run the ticket probe.

```sh
ctk=../go-go-golems/compiler-toolkit
d=$(echo "$ctk"/ttmp/2026/12/28/CTK-GRAPHICS--*)
SHORT=1 tools/careful.sh node --conditions=ctk-source \
  "$d/scripts/01-graph.mjs" "$ctk"
```

The probe isolates the vertical coordinate. Assume one pixel per design unit and give the band's origin a screen height called `feet`. The real figure also has band placement, stretching and pen displacement.

A stage graph names calculations and their prerequisites. Requesting a result executes the stages it needs. Setting an input invalidates results that depend on it. These examples use the actual `tk` import in the probe.

```js
const g = tk.graph("clunk")
  .doc({summary:"Which inputs affect a design point?"})
  .node("height", () => 34)
  .node("level", () => 0.5)
  .node("offset", ["level"], e => 13 * e)
```

Extend the same graph with placement.

```js
g.node("local", ["height","offset"], (y,dy) => y+dy)
 .node("feet", () => 800)
 .node("screen", ["local","feet"], (y,feet) => feet+y)
```

Inspect it before requesting an output.

```js
g.stages().get("offset").doc(({unit}) => ({
  summary: "Vertical change in " + (unit ?? "design units")
}))
g.stages().describe()
g.stages().get("offset").help({unit:"catalog units"})
g.runs("offset")                 // 0
g.get("screen")                  // 840.5
g.set("feet",801).get("screen")  // 841.5
g.set("level",1).get("screen")   // 848
```

The recorded output in `sources/graph.txt` gives cumulative counts.

| Feet | Level | Screen y | Offset runs | Screen runs |
|---|---|---|---|---|
| 800 | 0.5 | 840.5 | 1 | 1 |
| 801 | 0.5 | 841.5 | 1 | 2 |
| 801 | 1 | 848 | 2 | 3 |

The change from 800 to 801 reevaluated placement while keeping the offset. The graph demonstrates invalidation. It establishes no device speedup. Creating a graph per point in the browser could cost more than multiplying by 13. The proposed compiler instead computes dependencies on the build host and emits ordinary update code.

## What already compiles

`host/noise-draw.mjs` parses trusted JavaScript with Acorn. Its `drawing` function recognizes strokes, closed paths, discs and scene calls. It expands selected fixed loops and pools immutable shapes. Reversing a pooled ellipse in place would make successive frames alternate vertex order, so the Tank rewrite copies the ellipse before reversing it.

`arithmetic` isolates scalar expressions, calls CTK's Circuit application with `strictZero: true`, requests the optimized kernel and computation plan and prints JavaScript. Native trigonometric functions, indexed reads and delayed envelope reads stay outside that arithmetic. The catalog's `h(i)` takes the fractional part after multiplying a sine by 43758.5453. A small change to the sine can become a large particle displacement. Keep this operation in its original numerical domain.

The output is `js/services/desk/ui/figures.js`. The runtime `program` helper binds each recorded drawing site to a pen operation. A site is a place in the source. One site may run 520 times for the dots in Dust, or zero times for a conditional stroke. The Program view reads `F.programs[key].sites` and `geometry` in `noise.js` near line 1130. Keep the generated drawing explainable there.

```text
Build host
  catalog -> parser -> drawing sites + arithmetic
                            |            |
                            |       CTK Circuit
                            +-- figures.js
                                    |
Browser                     selected parts
                                    |
                            pen -> triangles
                                    |
Drawing service               binary request
                                    |
GPU                       draw into free image
```

Generation 16 moved the last transform to the GPU after regenerating local geometry. Three instruments reached 19.97 FPS versus 20.41 in the binary control. A separate generation 17 sample reused zero complete vertex arrays across 22 moving requests. The question is how much work we could avoid before reaching the last transform.

## Design an ordered representation

An intermediate representation, or IR, stores a drawing in a form a compiler can inspect before choosing instructions. Separate pure calculations, whose results depend only on explicit inputs, from operations that deposit paint in order. Sharing equal points is valid. Removing the second of two identical translucent strokes would change the output. One half-opaque stroke over transparency leaves opacity 0.5. Two leave 0.75.

The proposed input domain is the project's trusted catalog as parsed by `noise-draw.mjs`. Preserve all its existing calls. Begin specialized generation with the fixed Clunk line, its translated points and conditional strokes. For operations without a proven equivalent transformation emit the existing pen call at the same place in the ordered program. Imported compositions select catalog entries and supply values. They never supply JavaScript or shader programs.

### Determine what can change each result

CTK's `apps/circuit/src/levels.ts` walks arithmetic in dependency order. Its block, sample and solver iterations are nested loops. In a drawing, dragging and changing color are independent events. Selecting one fastest rate would lose which event matters. Associate each computed value with a set of input identities.

- Immutable paths and catalog constants need no runtime inputs. Build them once in the original arithmetic order.
- Local geometry depends on the part, band dimensions, pen width and projection. Color depends on palette and opacity. Keep them separate until a consumer combines them.
- The pen uses the discrete wobble step, current time, stillness and an energy term. Glass reads time even at zero level. Dust positions have independent continuous motion.
- `noise.js` defines `level(c,b,dt)` near line 555. It reads the audio timeline at a delay. A delayed echo and a current level are distinct inputs even when they happen to return the same value.
- Branches and loop bounds can add or remove draws. Record their inputs as well as the inputs to the point calculations.

Clunk draws extra strokes when `e > 0.03`. At exactly 0.03 they disappear. Reusing the preceding operation count would leave stale strokes or shift later identities. Identify the source by catalog group, part and site ordinal, and each occurrence by its loop indices. Record the line for diagnostics. Rebuild identities after catalog changes. Include the figure and band for runtime state so two instances can have different levels.

```text
points from ln   level -> vertical offset
       |                      |
       +------- shifted points
                       |
    step, time, level, scale, band origin
                       |
                   pen points
                       |
       placement + stroke width + paint
                       |
                 ordered draw
```

Proposed build-time pseudocode follows. Resolve lexical bindings first. The same spelling in two scopes need not denote the same variable.

```text
for value in dependency order
    literal         -> empty set
    input           -> its own identity
    pure call       -> union of argument dependencies
    conditional     -> test and both alternatives
    opaque operation -> keep evaluation in place

for draw in source execution order
    collect geometry, paint and control dependencies
    if draw reads mutable state or opaque calls
        emit original ordered evaluation
    else
        assign immutable data and update expressions
```

A conservative union of dependencies does not grant permission to execute an inactive branch. Keep runtime loops, guards and short-circuit behavior around calls. Treat an opaque dependency as contagious through computations that use it. Never classify a helper as pure solely by its spelling.

In a future renderer, compare the sampled inputs with those used by the last accepted picture. Generated code tests the changed inputs against each operation's dependencies. Moving only the band origin can leave the nine samples and the local offset untouched while updating placement. If the level falls from 0.5 to zero, rebuild the enabled draw list. Omit the conditional strokes on the newly cleared target. If a cached layer contained those strokes, invalidate the layer too. An update that only edits coordinates would keep the old ink visible.

## Which code belongs in this ticket?

Work in CTK at baseline 1b77b38. The trusted input comes from F12-OS
revision babf51c, under `book/kern/devloop/host/noise-figures.js`.
Use `apps/js/src/drawing.ts`. A probe confirmed that
`analyze` in `apps/js/src/front/scopes.ts` resolves the catalog. It
distinguishes a local parameter from a captured binding with the same
name. Putting this in Circuit would require sharing or duplicating the
resolver across applications. Circuit remains the numerical compiler.

Represent a source site as a typed description of a call, its coordinates
in the source, argument dependencies and enclosing tests. Keep ordinary
JavaScript control flow as the executable part of the representation.
A table by itself would lose loop iterations and short-circuit behavior.
A second general-purpose control-flow compiler would duplicate work
already done by the JavaScript engine. Preserve the original code of
opaque operations. Do not reorder effects. Defer numerical kernel IR to
the Wasm and shader consumers where it is needed.

Use the toolkit's existing demand-driven graph. Here are proposed
build-time examples, starting with an inventory and then lowering
the trusted source. The result of the last expression describes
the stages without evaluating the drawing.

```js
const graph = drawing(source)
const sites = graph.get("sites")
const compiledSource = graph.get("javascript")
const stages = graph.stages().describe()
```

The graph owns the parsed tree. A serialized list can cross into
an inspector. Bind a call to its source site in generated JavaScript
and let the original branches select which calls happen. Compare the
ordered pen arguments, including omitted options, with the original
source using a recording pen. Executing this code is appropriate only
in a trusted build or test. No web content enters this compiler.

### Site and output contract

Assign one identifier per syntactic drawing call. Join the group,
function and zero-based lexical ordinal with slashes. For instance
`HEADS/clunk/0` identifies the first closed path. A loop can execute
one site many times. A runtime trace records each visit in order.
Only compare these keys inside the same source revision. Keep the
one-based source line and column beside the key for diagnostics.

The sites output contains JSON data. Use sorted, duplicate-free
arrays of dependency names for geometry, paint and control. An empty
array means no variable input was found. Mark opaque work explicitly
so uncertainty cannot authorize reuse. Preserve the original method
receiver and arguments when dispatching generated calls. Return a
JavaScript source string with the same global `Figures` entry points.
Leave scene state writes and opaque computations in source order.
A branch change always reevaluates the condition. This frontend does
not cache accepted screen images or issue graphics service requests.

### One handoff to the F12 driver

The two teams share the first and last points of the Clunk line
on line 442. At half level the original y coordinates 34 and 86 become
40.5 and 92.5. With a vertical origin of 800 and no rotation or stretch,
expect 840.5 and 892.5. With origin 801 expect 841.5 and 893.5.
All four results are exactly representable as binary32. This checks
translation before the pen deforms the points. The same fixture must
not be used to claim pixel equality for a complete stroke.

```text
constant line     (247,34) ... (247,86)
      |           add 13 * level to local y
      v
local points      (247,40.5) ... (247,92.5)
      |           apply identity rows with ty = 800
      v
screen points     (247,840.5) ... (247,892.5)
```

CTK-GRAPHICS owns the frontend and its executable JavaScript check.
CTK-GRAPHICS-WASM owns scalar and paired kernels. CTK-GRAPHICS-GPU
owns GPU lowering and partitioning. F12-GPU-VERTEX owns the independent
hardware contract. The following runtime sections describe integration
tasks for those consumers and F12-NOISE-RENDERER.

## Downstream renderer design, outside this ticket

Expose distinct graph outputs for a dependency listing and generated data. Asking for a listing must not start a GPU backend. The build owns mutable IR. The page receives fixed typed data and generated update code. The service owns the actual graphics programs. Here is a proposed logical record before choosing a wire layout.

```text
definition   Clunk / line
  coordinates   nine pairs in original precision
  operation     stroke, width 1.2, ink 0
  update        local y = original y + 13 * level

instance     figure 2 / band 0 / this site
  current level     0.5
  placement rows    [a c tx] [b d ty]
  draw position     original place in paint order
```

The rows transform a local point into `a*x+c*y+tx` and `b*x+d*y+ty`. The nonlinear pen displacement still precedes placement. In the first milestone reuse the static samples and run the existing pen. A translated line alone cannot represent a vibrating stroke. If this step produces a wrong picture, first compare the nine generated points to the trusted source. Then compare the points after applying the pen at the same time and level. That separates a compilation error from stale runtime inputs.

F12-GPU-VERTEX owns the concrete instance layout. F12-NOISE-RENDERER now owns stroke, fill and particle formats. Generate shader expressions for supported operations at trusted build time through the driver's shader builders. Bind service-owned programs to catalog operations. Send only checked, typed inputs over the runtime boundary. Keep the local-browser grant, surface identity, section limits, previous serial and count checks in `js/services/draw/service.js`. Validate catalog references, lengths, dimensions and finite coordinates before issuing GPU commands. If the installed catalog cannot resolve a definition, report the mismatch through the existing unavailable path. Never compile browser-supplied code in the service.

Keep accepted state per surface generation. The browser may prepare newer state while waiting but must not use retired or rejected requests as the base for subsequent changes. Coordinate the acknowledgment rule with F12-GRAPHICS-ASYNC. After engine release, rebuild GPU storage from accepted definitions before reusing it.

Retain JavaScript for scalar decisions, hashes sensitive to rounding and irregular paths. A repeated rigid transform is a candidate for the vertex stage. A group of similar particle updates may suit a compute program. Compute must pay for storing and rereading its results. Dust alone took only 0.6 ms at the median in generation 17, below the project decision scale. Measure the work removed across several sites before expanding this backend.

## Implement and check the result

1. Add a build-time listing to the Circuit drawing graph. Print source, geometry dependencies, control dependencies and proposed execution location for each site. Inspect Clunk, Glass and Dust first. Supply detached data for the future Program view integration.
2. Extract the expression analysis. Test static and contextual help, empty selections and passive stage inspection. Request two target plans in both orders. Changing one must not mutate the shared source or the other plan. Include a negative TypeScript case for a malformed operation.
3. Compare the actual ordered pen calls against the trusted source at zero, 0.03, the next representable level above 0.03, 0.5 and 1. These levels exercise the real Clunk branch, the example and the endpoints. Check counts, coordinates, paint order, signed zero where relevant, palette edits and repeated Tank reversals. Exercise silent Glass and delayed voices. Cover the whole catalog before removing superseded generator code.
## Downstream qualification

These steps belong to the backend and F12 integration tickets. Generation 24 now provides a baseline of 146 visible frames in 6.165294 seconds, with zero missed audio frames but one 388 ms late voice. Use a fresh matched control when measuring.

1. Regenerate `figures.js` with `host/noise-draw.mjs` using Node's `--conditions=ctk-source` and the CTK root argument. This writes the generated file. Review that diff with the generator. Use the project's controlled build host for substantive builds. In CTK follow `AGENTS.md` and the Gate guide chapters 1 and 8 for the narrow affected tests and branch-base checkpoint. Compare behavior, not identical compiler output.
2. Connect one typed hardware operation after its consuming driver is tested. Compare host values before and after narrowing to target precision. Rounding onto an eighth-pixel boundary can change edge coverage. Inspect matched captures and moving figures on the F12, including overlaps, joins, quiet intervals and palette changes.
3. Follow F12-GRAPHICS-ARCH to compare the saved single and triple Sleep scenes to generation 24 under the same browser placement policy and 875 × 983 backing size. Record update counts, bytes, CPU, presentation intervals, energy, missed samples and idle behavior with inspection disabled for timing. Keep the simplest target preserving the drawing and improving a measured bottleneck beyond the project's 1 ms or 0.1 W scale. Report negative results.

## Where to look next

- CTK `packages/toolkit/docs/guide.md` sections 9 and 15 explain revision-cached analyses and stage graphs. `docs/api-design.md` in that package explains inspection and ownership.
- CTK `apps/circuit/src/compile.ts` supplies a working graph with multiple outputs. `levels.ts` supplies the rate analysis discussed above.
- F12-NOISE-GPU `sources/checks.txt` records path changes at zero level. `sources/windows.txt` separates plain and instrumented playback. Use `profile False` for the plain runs.

Change just the palette as an exercise. The nine catalog points, shifted coordinates and stroke geometry should remain reusable. A cached colored image needs repainting. This distinction lets F12-GRAPHICS-CACHE use the same analysis without confusing geometry with pixels.

## Later

- General user-authored JavaScript needs a broader language and trust contract. Imported compositions remain data.
- Catalog-wide renderer selection and cleanup belong to F12-NOISE-RENDERER after backend measurements.
