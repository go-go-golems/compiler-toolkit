# Changelog

## 2026-12-13

- Opened CTK-EGRAPH-001 under CTK-REPRO-001.
- Added the [guide](design-doc/01-optimizing-expressions-with-equality-saturation.md) and [recorded probe](sources/probe.txt) against main at 5490a1b. Implementation remains open.

## 2026-12-13

Implemented the private e-graph workspace in 0def26b and f4ab500. Validated 17 independent cost fixtures and ten x64 checks per mode through local Gate. Joint greedy reached the same total cost.

### Related Files

- apps/egraph/README.md — Usage and measurement protocol

## 2026-12-13

Exposed configurable equations and positive extraction weights in c970789. Added the 126 sparse bilinear supports and exact weighted comparison in 41e4ecc. Focused Gate passed 16 checks per mode and typechecking on x64.
