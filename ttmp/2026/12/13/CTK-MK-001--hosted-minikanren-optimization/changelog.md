# Changelog

## 2026-12-13

- Opened CTK-MK-001 under CTK-REPRO-001.
- Added the [guide](design-doc/01-compiling-relational-goals-with-safe-specialization.md) and [recorded probe](sources/probe.txt) against main at 5490a1b. Implementation remains open.

## 2026-12-13

Implemented the finite relational compiler in a408586 and e57118d. Compared 14 hosted miniKanren fixtures and measured cycle checks before and after specialization. The targeted x64 Gate run passed 23 tests per mode plus typechecking.

## 2026-12-13

Recorded r5588, which passed 23 checks per mode on both architectures and x64 typechecking. The ticket SQL separates queue time from execution.

## 2026-12-13

Added shared indexed relations in a10fcde and the complete multiweek scheduling workload in e9771a7. Local Gate passed 31 checks per mode plus typechecking. The integrated branch owns the new suite threshold.
