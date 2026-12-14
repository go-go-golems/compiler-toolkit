# Changelog

## 2026-12-13

- Opened CTK-HALIDE-001 under CTK-REPRO-001.
- Added the [guide](design-doc/01-scheduling-a-two-stage-image-pipeline.md) and [recorded probe](sources/probe.txt) against main at 5490a1b. Implementation remains open.
- Implemented the private `apps/halide` workspace and verified it with the focused x64 Gate test. See [implementation diary](log/02-implementation-diary.md).

- Recorded [r5601](sources/gate-r5601.txt) across uu and bling and the integrated stage counts in the diary.
- Added signed coefficient kernels, four placements, external fixtures and the 65,280-output Sobel case in `78446f8`.
