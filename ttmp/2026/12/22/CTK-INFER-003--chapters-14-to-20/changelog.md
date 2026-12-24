---
Title: Changelog
Ticket: CTK-INFER-003
Status: active
Topics:
    - js
    - testing
DocType: changelog
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-22T08:00:00-05:00
WhatFor: ""
WhenToUse: ""
---

# Changelog

## 2026-12-22

- Chapter 14, Planning memory: `lib/program.js`, `lib/memory.js`, `lib/order.js`, the packing playground; the gauge scales times to one clock
- Chapter 15, The engine file and the runtime: `lib/runtime.js`, `lib/file.js`, `lib/compile.js`, `minirt build` and `run` for generated kernels
- Chapter 16, Streams, captured graphs and batching: `lib/streams.js`, `lib/serve.js`, the serving playground
- Chapter 17, Dynamic shapes: the text network, `lib/dims.js`, `lib/dynamic.js`, `lib/openengine.js`, engine files of format 2

- Chapter 18 drafted: library fallback, partitioning by levels, decomposition, plugins, graph capture; playgrounds *Divide a network* and *Capture a function*.

- Chapter 19 drafted: attention as one kernel, key–value cache with two programs, continuous batching, pages, weight-only quantization; playground *Continue a text*.

- Chapter 20 drafted: debugging from the outside, fair comparison, the report, what is missing; `minirt debug`; playground *Find the mistake*.

- Student review of Chapters 14 to 20 and one revision: sections reordered, attention by hand, batches of pictures, a server (`lib/server.js`), a map with the run phase, folded reasons in exercises. PDF with 359 pages.

- Merged `main`, registered `apps/infer` in the gate and in the guide of the apps, corrected the preface, for the pull request.

- Review of the pull request: the reader of ONNX files refuses numbers and fields that are cut off, WGSL keeps the grouping of quotients, `qmatmul` adds in 32-bit integers. A check for each.
