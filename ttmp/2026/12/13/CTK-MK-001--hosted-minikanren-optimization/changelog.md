# Changelog

## 2026-12-13

- Opened CTK-MK-001 under CTK-REPRO-001.
- Added the [guide](design-doc/01-compiling-relational-goals-with-safe-specialization.md) and [recorded probe](sources/probe.txt) against main at 5490a1b. Implementation remains open.

## 2026-12-13

Implemented the finite relational compiler in a408586 and e57118d. Compared 14 hosted miniKanren fixtures and measured cycle checks before and after specialization. The targeted x64 Gate run passed 23 tests per mode plus typechecking.
