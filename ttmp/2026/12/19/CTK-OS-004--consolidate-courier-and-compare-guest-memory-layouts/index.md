---
Title: Consolidate Courier and compare guest memory layouts
Ticket: CTK-OS-004
Status: active
Topics:
    - frontend
    - backend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "One optional compiler, one SQLite home and a measured frame layout for Courier."
LastUpdated: 2026-12-19T20:52:40.295788033-05:00
WhatFor: ""
WhenToUse: ""
---

# Consolidate Courier and compare guest memory layouts

[Consolidated PR #129](https://github.com/go-go-golems/compiler-toolkit/pull/129) contains the merge at `9ef4834`. It combines `32798e4` and `b2cb4d8`. Focused verification r11934 passed all 69 items. Shared checkpoint r11942 uses `b09a630` as its base. The PR tracks the verdict separately from this ticket.

## Decision

CTK-OS-002 at `b2cb4d8` fixed the earlier memory and recovery issues independently of CTK-OS-003 at `32798e4`. This branch merges their histories. The optional compiler in `packages/continuations` owns the transformation. The SQLite home in `os/courier` binds an offer to a worker and stores each answer together with its effect. Keep the revisioned offers, replay boundary, filename and content checks, and offline inspector. Use CTK-OS-002's memory relocation and its expanded fault schedules.

Relative to `c22d462` the optional fixed-bound pass is gone. Relative to `main` at `b09a630` this change still includes the shared Mid operations for appending functions, copying a continuation and repairing SSA. A full shared-code checkpoint remains appropriate.

## How the memory changes

The logical guest interval is [0, L). The physical interval is [B, B + L) with B equal to 16 WebAssembly pages for frame storage. Add B to static access offsets and active segment locations. A guest instruction cannot address the lower interval because an unsigned address plus the static offset does not wrap. For bulk operations, prove that each starting address is at most L before adding B in i32. A volatile one-byte load with offset B − 1 establishes this even for a zero-length range at the end. The engine checks the full resulting ranges. The host translates logical reads and writes exactly once.

Moving the scratch region keeps this rule in the one extension that needs it. Explicit checks in Mid are simpler to understand for a guest without a reserved prefix, but impose a new shared API and branch per original access. A second physical memory would require support across both engines and the native runner.

## Same-workload measurements

Gate jobs on uu used the same `05-courier-costs.mjs` from CTK-OS-002 at `b2cb4d8`, using its 10 million iteration memory loop, nine measured rounds and alternating order. Both use an address determined by the previous value, with a never-taken suspension path. Numbers are ns per logical iteration. The ranges are observed minima and maxima.

| Engine | Explicit guards, r11930 | Relocation, r11932 | Change in median |
| --- | ---: | ---: | ---: |
| Native x86-64 | 3.179 (3.175–3.183) | 2.868 (2.834–2.931) | −9.8% |
| WebAssembly | 3.119 (3.112–3.122) | 3.282 (3.260–3.376) | +5.2% |

These results describe the measured loop. The WebAssembly cost is a real tradeoff in these runs. The native result, removal of per-access control flow and a single extension-local implementation motivated the choice. Interpret neither result as an estimate for all programs. See [guarded](sources/os004-guarded.tsv) and [relocated](sources/os004-relocated.tsv) data, plus the adjacent host records. Link this ticket's gate/75-costs.ts for the measurement. The guarded tree used the same measurement script with `32798e4`, the relocated tree used the integrated compiler.

## What to review

- [Compiler lowering](../../../../../packages/continuations/src/lower.ts) and [runtime](../../../../../os/courier/src/process.ts) must agree on physical zero and guest zero.
- [Mixed scheduling tests](../../../../../os/courier/test/schedules.test.ts) branch over saves, crashes, redirection, mistaken recovery and packet loss or duplication. They reconstruct the real home from committed events. Each reachable state must have a path to completion. This is not a fairness proof for infinite schedules.
- [Node tests](../../../../../os/courier/test/node.test.ts) reopen after every decision and test a recorded call that diverges during replay. The real worker can report an inconsistent replay without looping on an admission it already started.
- [Implementation diary](log/01-implementation-diary.md), [tasks](tasks.md) and [change log](changelog.md).
