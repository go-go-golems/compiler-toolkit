---
Title: Common Lisp conditions restarts and debugger
Ticket: CTK-CL-013
Status: complete
Topics:
    - frontend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Preserve live VM state at signaling, support condition handlers and associated restarts, and expose source-aware recovery to interactive and batch clients.
LastUpdated: 2026-12-15T10:49:59.989281764-05:00
WhatFor: Preserve live VM state at signaling, support condition handlers and associated restarts, and expose source-aware recovery to interactive and batch clients.
WhenToUse: Read before planning or changing this subsystem.
---

# Common Lisp conditions restarts and debugger

[Design and implementation guide](design-doc/01-signaling-conditions-and-recovering-with-restarts-in-a-live-lisp-machine.md) · [Work list](tasks.md) · [Diary](log/01-implementation-diary.md) · [Changes](changelog.md)

Part of [CTK-CL-ROADMAP](../../14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/index.md). Preserve live VM state at signaling, support condition handlers and associated restarts, and expose source-aware recovery to interactive and batch clients.

## Implementation and verification

- `eaabb8c` implemented PROGV and corrected inactive-exit marking. `764d206` connected [handlers](../../../../../../apps/common-lisp/src/world/conditions.ts), [actions](../../../../../../apps/common-lisp/src/world/restarts.ts), faults and stops. `3166060` installed the interactive client and the checked warning fix.
- [Condition classes diary](log/02-condition-classes-diary.md) · [Differential testing diary](log/03-ansi-recovery-validation-diary.md) · [Control macros diary](log/04-recovery-macro-diary.md)
- [Reviewed originals and excluded families](reference/01-reviewed-ansi-condition-cases-and-differential-evidence.md) · [Terminal transcript and allocation measurements](sources/terminal-and-retention.txt)
- [Local x64 checkpoint](sources/cl013-full.txt) passed all 70 items including 311 Common Lisp tests and 56 Workbench tests per mode. The [final reference run](sources/cl013-qualification.txt) also passed. The two TSV ledgers contain 800 and 866 distinct matching identities with no overlap. Six helper controls are separate. The [cross-host retry](sources/cl013-remote.txt) is open on the roadmap.
- The measured reading copy is `CTK-CL-013 Recovering with restarts and the debugger - measured edition` in `/ai/2026/12/15/Compiler-Toolkit/Common-Lisp`. The go-go-parc report is `Projects/2026/12/15/PROJECT REPORT - CTK-CL-013 - Condition handling and restart selection in a live Common Lisp machine.md` at `4338367`.
