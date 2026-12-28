---
Title: Compile drawing geometry to scalar and SIMD WebAssembly
Ticket: CTK-GRAPHICS-WASM
Status: active
Topics:
    - js
    - backend
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: 'Measure how much geometry work can move from JavaScript to scalar and SIMD WebAssembly. Keep the drawing service and wire format fixed for the experiment.'
LastUpdated: 2026-12-28T11:19:57.722024554-05:00
WhatFor: ""
WhenToUse: ""
---

# Compile drawing geometry to scalar and SIMD WebAssembly

Measure how much geometry work can move from JavaScript to scalar and SIMD WebAssembly. Keep the drawing service and wire format fixed for the experiment.

## Starting point

Use the Clunk fixture from CTK-GRAPHICS. Inspect apps/circuit/src/kernel.ts, schedule.ts and apps/circuit/test/sample.test.ts from #149. Start with scalar output because it isolates the cost of leaving JavaScript. Pair independent points only where the access and effect rules permit it.

## Acceptance

Use the same authored drawing across targets. Check geometry, paint order and visible output against the existing JS path. Document precision differences. Report setup and warm costs separately. Link the artifact, test commands and results in the diary. An experiment that loses should document the reason and leave the simpler path in place.

## Dependencies and evidence

- [CTK-GRAPHICS](../CTK-GRAPHICS--compile-noise-drawings-by-when-their-inputs-change/index.md)
- [CTK-GRAPHICS-GPU](../CTK-GRAPHICS-GPU--lower-drawings-to-shaders-and-partition-cpu-and-gpu-work/index.md)
- [F12-GPU-VERTEX](https://github.com/wesen/2026-12-24--f12-os/tree/main/ttmp/2026/12/28/F12-GPU-VERTEX--run-vertex-programs-and-draw-repeated-geometry-on-the-f12)
- [F12-NOISE-RENDERER](https://github.com/wesen/2026-12-24--f12-os/tree/main/ttmp/2026/12/28/F12-NOISE-RENDERER--integrate-and-release-the-measured-room-renderer)

The shared baseline is CTK main at 74a0bd2. [PR 149](https://github.com/go-go-golems/compiler-toolkit/pull/149) provides sample scheduling. [PR 148](https://github.com/go-go-golems/compiler-toolkit/pull/148) provides compute compilation. Its shared gate and physical Xe-LP dispatch remain unverified. F12 generation 24 measured 146 pictures in 6.165294 seconds with no audio misses, but one voice started late. Check both measures when comparing the integrated renderer.

[Tasks](tasks.md) · [Diary](log/01-diary.md) · [Changelog](changelog.md)
