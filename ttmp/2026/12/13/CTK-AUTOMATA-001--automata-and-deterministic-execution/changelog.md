# Changelog

## 2026-12-13

- Opened CTK-AUTOMATA-001 under CTK-REPRO-001.
- Added the [guide](design-doc/01-compiling-regular-languages-to-state-machines.md) and [recorded probe](sources/probe.txt) against main at 5490a1b. Implementation remains open.
- Implemented the private `apps/automata` workspace and verified it with the focused x64 Gate test. See [implementation diary](log/02-implementation-diary.md).

- Recorded [r5580](sources/gate-r5580.txt) across uu and bling and the integrated stage counts in the diary.
- Added the public lexer API, priority-preserving minimization, complete two-level grammar and byte-history checks in `0bd2c03`.
