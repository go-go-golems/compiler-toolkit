---
Title: Compile Noise drawings by when their inputs change
Ticket: CTK-GRAPHICS
Status: active
Topics:
    - js
    - frontend
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: 'Capture the trusted Noise catalog once. Preserve ordered drawing semantics, then classify computations by which inputs invalidate them. Keep the existing Canvas rendering as the reference for appearance. Separate a drawing representation from numerical kernels where that enables different transformations.'
LastUpdated: 2026-12-28T11:19:45.567043934-05:00
WhatFor: ""
WhenToUse: ""
---

# Compile Noise drawings by when their inputs change

Capture the trusted Noise catalog once. Preserve ordered drawing semantics, then classify computations by which inputs invalidate them. Keep the existing Canvas rendering as the reference for appearance. Separate a drawing representation from numerical kernels where that enables different transformations.

## Starting point

Begin with Clunk in F12-OS book/kern/devloop/host/noise-figures.js and the parser in host/noise-draw.mjs. At half level, moving the origin from 800 to 801 changes the screen coordinate from 840.5 to 841.5 without recomputing the 6.5 offset. The attached guide explains the original experiment. This ticket owns the shared frontend. The sibling tickets own executable backends.

## Acceptance

Use the same authored drawing across targets. Check geometry, paint order and visible output against the existing JS path. Document precision differences. Report setup and warm costs separately. Link the artifact, test commands and results in the diary. An experiment that loses should document the reason and leave the simpler path in place.

## Dependencies and evidence

- [CTK-GRAPHICS-WASM](../CTK-GRAPHICS-WASM--compile-drawing-geometry-to-scalar-and-simd-webassembly/index.md)
- [CTK-GRAPHICS-GPU](../CTK-GRAPHICS-GPU--lower-drawings-to-shaders-and-partition-cpu-and-gpu-work/index.md)
- [F12-GPU-VERTEX](https://github.com/wesen/2026-12-24--f12-os/tree/main/ttmp/2026/12/28/F12-GPU-VERTEX--run-vertex-programs-and-draw-repeated-geometry-on-the-f12)
- [F12-NOISE-RENDERER](https://github.com/wesen/2026-12-24--f12-os/tree/main/ttmp/2026/12/28/F12-NOISE-RENDERER--integrate-and-release-the-measured-room-renderer)
- [Original intern guide](design-doc/01-compile-noise-drawings-by-when-their-inputs-change.md) and [dependency probe](scripts/01-graph.mjs)

The shared baseline is CTK main at 74a0bd2. [PR 149](https://github.com/go-go-golems/compiler-toolkit/pull/149) provides sample scheduling. [PR 148](https://github.com/go-go-golems/compiler-toolkit/pull/148) provides compute compilation. Its shared gate and physical Xe-LP dispatch remain unverified. F12 generation 24 measured 146 pictures in 6.165294 seconds with no audio misses, but one voice started late. Check both measures when comparing the integrated renderer.

[Tasks](tasks.md) · [Diary](log/01-diary.md) · [Changelog](changelog.md)
