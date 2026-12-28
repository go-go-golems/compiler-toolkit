---
Title: Lower drawings to shaders and partition CPU and GPU work
Ticket: CTK-GRAPHICS-GPU
Status: active
Topics:
    - frontend
    - backend
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: 'Generate shader code and the CPU/GPU execution plan together. This includes the proposed CTK-GRAPHICS-PARTITION work. Keep authoring in JavaScript. Start with the trusted Clunk transform and one mixed drawing.'
LastUpdated: 2026-12-28T11:19:57.790169476-05:00
WhatFor: ""
WhenToUse: ""
---

# Lower drawings to shaders and partition CPU and GPU work

Generate shader code and the CPU/GPU execution plan together. This includes the proposed CTK-GRAPHICS-PARTITION work. Keep authoring in JavaScript. Start with the trusted Clunk transform and one mixed drawing.

## Starting point

Read CTK-GPU-001 and apps/shader/src/index.ts, ir.ts, portable.ts and xelp.ts from #148. Its unsigned integer compute map does not establish floating point vertex support. Inspect apps/circuit before adding another numerical representation. Use a fixed split as a baseline because conversion and synchronization may outweigh a faster kernel.

## Acceptance

Use the same authored drawing across targets. Check geometry, paint order and visible output against the existing JS path. Document precision differences. Report setup and warm costs separately. Link the artifact, test commands and results in the diary. An experiment that loses should document the reason and leave the simpler path in place.

## Dependencies and evidence

- [CTK-GRAPHICS](../CTK-GRAPHICS--compile-noise-drawings-by-when-their-inputs-change/index.md)
- [CTK-GRAPHICS-WASM](../CTK-GRAPHICS-WASM--compile-drawing-geometry-to-scalar-and-simd-webassembly/index.md)
- [F12-GPU-VERTEX](https://github.com/wesen/2026-12-24--f12-os/tree/main/ttmp/2026/12/28/F12-GPU-VERTEX--run-vertex-programs-and-draw-repeated-geometry-on-the-f12)
- [F12-NOISE-RENDERER](https://github.com/wesen/2026-12-24--f12-os/tree/main/ttmp/2026/12/28/F12-NOISE-RENDERER--integrate-and-release-the-measured-room-renderer)

The shared baseline is CTK main at 74a0bd2. [PR 149](https://github.com/go-go-golems/compiler-toolkit/pull/149) provides sample scheduling. [PR 148](https://github.com/go-go-golems/compiler-toolkit/pull/148) provides compute compilation. Its shared gate and physical Xe-LP dispatch remain unverified. F12 generation 24 measured 146 pictures in 6.165294 seconds with no audio misses, but one voice started late. Check both measures when comparing the integrated renderer.

[Tasks](tasks.md) · [Diary](log/01-diary.md) · [Changelog](changelog.md)
