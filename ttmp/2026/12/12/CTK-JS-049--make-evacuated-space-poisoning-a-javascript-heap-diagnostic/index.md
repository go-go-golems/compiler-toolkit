---
Title: Make evacuated space poisoning a JavaScript heap diagnostic
Ticket: CTK-JS-049
Status: complete
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/12/CTK-JS-049--make-evacuated-space-poisoning-a-javascript-heap-diagnostic/design-doc/01-when-a-copying-collector-can-leave-old-bytes-alone.md
      Note: Design and implementation guide
    - Path: repo://ttmp/2026/12/12/CTK-JS-049--make-evacuated-space-poisoning-a-javascript-heap-diagnostic/design-doc/02-why-a-javascript-allocation-got-cheaper-when-the-collector-skipped-a-diagnostic-fill.md
      Note: Full technical article published in go-go-parc at 7f9d59f
    - Path: repo://ttmp/2026/12/12/CTK-JS-049--make-evacuated-space-poisoning-a-javascript-heap-diagnostic/log/01-diary.md
      Note: Evidence and commit history
    - Path: repo://ttmp/2026/12/12/CTK-JS-049--make-evacuated-space-poisoning-a-javascript-heap-diagnostic/sources/before.json
      Note: Matched baseline at 3fc372c
    - Path: repo://ttmp/2026/12/12/CTK-JS-049--make-evacuated-space-poisoning-a-javascript-heap-diagnostic/sources/count.json
      Note: Native result at c5aeeef
ExternalSources: []
Summary: Reserve the full 0xF1 fill for stress or heap verification and measure the native effect.
LastUpdated: 2026-12-12T21:00:43.671760972-05:00
WhatFor: Separate diagnostic writes from the work needed to move live objects.
WhenToUse: When reviewing GC behavior, stale references or SSR instruction counts.
---

# Make evacuated space poisoning a JavaScript heap diagnostic

At `c5aeeef` the [JavaScript copying collector](../../../../../apps/js/runtime/gc.rtq#L166-L174) fills the retired space with `0xF1` only during heap verification or stress collection. Updating references and swapping the active region make old storage available again. The diagnostic write helps expose missed references but contributes no live data.

The change applies to compiled JavaScript with a moving heap. The allocator, object initialization, heap capacity, host and shared Mid are unchanged. A stale reference in an incorrect program can be harder to diagnose in ordinary mode. Use `--verify-heap` or a positive `--gc-interval` for that investigation.

- [Intern guide and implementation design](design-doc/01-when-a-copying-collector-can-leave-old-bytes-alone.md)
- [Investigation diary](log/01-diary.md)
- [Tasks](tasks.md) and [change history](changelog.md)

## React SSR results

The [starting build](sources/before.json) and [changed build](sources/count.json) used the same checked bundle, training profile and selected compiler passes. Both native runs matched Node 22.23.5 output exactly (`51078 891038458`). Each run rendered 200 pages of 200 product rows with seed 12345. The training run used two pages of 50 rows with seed 54321.

| Measurement | Before, `3fc372c` | After, `c5aeeef` |
|---|---:|---:|
| Callgrind instructions, including the host | 7,930,141,969 | 7,464,570,229 |
| Native shared object, bytes | 3,645,360 | 3,645,360 |
| `retryNode` offset 112, array literal allocation calls | 451,600 | 451,600 |
| Those calls including their descendants, instructions | 212,148,156 | 124,067,016 |

**Decision.** Keep the guard. It removed 465,571,740 executed instructions in this run, a 5.87% reduction. The difference is just 555 instructions greater than the historical cost of the collector's fill in [the 044 call edges](../CTK-JS-044--profile-the-remaining-react-ssr-gap-against-node/sources/edges.tsv#L32). The counts come from different compiler revisions. Their agreement supports the explanation without establishing a new count of collections or the exact cost of the branch.

An allocation that triggers collection is charged its descendants' work. The array site illustrates how that cost can fall by 88,081,140 instructions with exactly the same call count. That saving is already included in the whole-program total. The experiment establishes neither a wall-clock speedup nor a change in memory consumption.

The new ordinary-mode regression reproduced the old write before the fix. Four focused tests and the JS type check passed after the fix. Timing and broader gates remain with the coordinator. The reMarkable cloud accepted the design guide under `/ai/2026/12/12/CTK-JS-049`.

## Published report

[Why a JavaScript allocation got cheaper when the collector skipped a diagnostic fill](design-doc/02-why-a-javascript-allocation-got-cheaper-when-the-collector-skipped-a-diagnostic-fill.md) is the full retrospective in [go-go-parc](https://github.com/go-go-golems/go-go-parc/commit/7f9d59fe9cb7b7f1a759aafcff34f63c264193c4). It includes a worked example of inclusive call attribution, a test of two successive moves and a script that checks the benchmark arithmetic.
