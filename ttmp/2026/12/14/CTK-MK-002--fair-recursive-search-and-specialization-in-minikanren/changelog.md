# Changelog

## 2026-12-14

- Initial workspace created

## 2026-12-14

Measured the recursive expansion failure and designed suspended calls with indexed search.

### Related Files

- ttmp/2026/12/14/CTK-MK-002--fair-recursive-search-and-specialization-in-minikanren/scripts/01-baseline.mjs — Reproduce finite and recursive walks

## 2026-12-14

Added recursive subprograms, fair suspended calls, bounded execution and incremental table cursors.

## 2026-12-14

Propagated per-argument facts around call cycles and measured indexed network traversal.

## 2026-12-14

Compared recursive queries with hosted miniKanren, measured stack behavior and verified 50 tests per mode on both architectures.

Measured the integrated workloads in `r6005` and `r6011`, updated Gate minimums in `a6cc069` and submitted checkpoint `r6013`. See the [ticket index](index.md) for the paired observations.

Recorded the [joint checkpoint](https://github.com/go-go-golems/compiler-toolkit/blob/4dfdb5b9ed3f17748a4551a2fcce512fa063317a/ttmp/2026/12/14/CTK-HALIDE-002--multi-stage-image-scheduling-and-native-mid-lowering/sources/gate-r6013.txt) after the paired measurements in `1d95562`. Both workspaces passed on x64 and Arm64.
