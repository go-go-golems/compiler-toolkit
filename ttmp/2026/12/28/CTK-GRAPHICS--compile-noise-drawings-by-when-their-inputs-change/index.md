---
Title: Compile Noise drawings by when their inputs change
Ticket: CTK-GRAPHICS
Status: complete
Topics:
    - js
    - frontend
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/drawing.ts
      Note: Catalog analysis and generated JavaScript
    - Path: repo://apps/js/test/drawing.test.ts
      Note: Focused scope and reuse proofs
    - Path: repo://ttmp/2026/12/28/CTK-GRAPHICS--compile-noise-drawings-by-when-their-inputs-change/scripts/02-catalog.mjs
      Note: Real F12 differential harness
ExternalSources: []
Summary: Capture the trusted Noise catalog once. Preserve ordered drawing semantics, then classify computations by which inputs invalidate them. Keep the existing Canvas rendering as the reference for appearance. Separate a drawing representation from numerical kernels where that enables different transformations.
LastUpdated: 2026-12-28T11:41:30.16466216-05:00
WhatFor: ""
WhenToUse: ""
---

# Compile Noise drawings by when their inputs change

Capture the trusted Noise catalog once. Preserve ordered drawing semantics, then classify computations by which inputs invalidate them. Keep the existing Canvas rendering as the reference for appearance. Separate a drawing representation from numerical kernels where that enables different transformations.

## Implementation and evidence

The private frontend lives in `apps/js/src/drawing.ts`. It accepts the
trusted Noise catalog from F12-OS, revision babf51c. Use the existing
workspace install. From CTK root, run

```sh
ticket=$(echo ttmp/2026/12/28/CTK-GRAPHICS--*)
node --conditions=ctk-source "$ticket/scripts/02-catalog.mjs" \
  ../../2026-12-24--f12-os
```

The script evaluates trusted project JavaScript with Function. Only use
it on a reviewed F12 checkout. It writes [a site listing](sources/sites.jsonl)
and [the driver fixture](sources/clunk.json). The first output has
one record per source site. The second includes all nine points, both
placement rows and the expected coordinates. These points come before
pen distortion.

```js
import { drawing, changes } from './apps/js/src/drawing.ts'
import { readFileSync } from 'node:fs'
const graph = drawing(readFileSync(filename, 'utf8'))
const stages = graph.stages().describe()
const sites = graph.get('sites')
const line = sites.find(site => site.id === 'HEADS/clunk/5')
const rates = changes(line)
const js = graph.get('javascript')
```

The declaration order of stages is independent of which output is
requested first. The graph owns the build plan. Sites are detached
from that plan for inspection. Use graph.set('source', newText) to
rebuild after a source edit. The generated script keeps the existing
global Figures interface. The Noise pen must only read its coordinate
arrays. Its method, style and control effects still execute every time.

[Catalog comparison](sources/catalog.txt) matched 12,347 ordered
effects across 28 pen programs, 305,457 Canvas actions and 3,106 more
operations across six scene programs. Reuse applies to 11 static lines
and two translated lines. The other 235 sites keep their source.
See [local cases](sources/focused.txt) and the
[narrow checkpoint](sources/narrow-checkpoint.txt). No full JS suite,
pixel comparison or device performance inference is claimed.

## Later

- CTK-GRAPHICS-WASM owns scalar and SIMD execution measurements.
- CTK-GRAPHICS-GPU owns generated shaders, conversions and partitioning.
- F12-NOISE-RENDERER owns live selection and qualification. The compiler
  experiment leaves the shipping F12 generator unchanged.

## Dependencies and evidence

- [CTK-GRAPHICS-WASM](../CTK-GRAPHICS-WASM--compile-drawing-geometry-to-scalar-and-simd-webassembly/index.md)
- [CTK-GRAPHICS-GPU](../CTK-GRAPHICS-GPU--lower-drawings-to-shaders-and-partition-cpu-and-gpu-work/index.md)
- [F12-GPU-VERTEX](https://github.com/wesen/2026-12-24--f12-os/tree/main/ttmp/2026/12/28/F12-GPU-VERTEX--run-vertex-programs-and-draw-repeated-geometry-on-the-f12)
- [F12-NOISE-RENDERER](https://github.com/wesen/2026-12-24--f12-os/tree/main/ttmp/2026/12/28/F12-NOISE-RENDERER--integrate-and-release-the-measured-room-renderer)
- [Original intern guide](design-doc/01-compile-noise-drawings-by-when-their-inputs-change.md) and [dependency probe](scripts/01-graph.mjs)

The shared baseline is CTK main at 74a0bd2. [PR 149](https://github.com/go-go-golems/compiler-toolkit/pull/149) provides sample scheduling. [PR 148](https://github.com/go-go-golems/compiler-toolkit/pull/148) provides compute compilation. Its shared gate and physical Xe-LP dispatch remain unverified. F12 generation 24 measured 146 pictures in 6.165294 seconds with no audio misses, but one voice started late. Check both measures when comparing the integrated renderer.

[Tasks](tasks.md) · [Diary](log/01-diary.md) · [Changelog](changelog.md)
