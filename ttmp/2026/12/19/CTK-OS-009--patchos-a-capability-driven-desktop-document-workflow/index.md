---
Title: PatchOS a capability driven desktop document workflow
Ticket: CTK-OS-009
Status: complete
Topics:
    - frontend
    - backend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://os/pulse/workstation/apps/desktop-apps.ts
      Note: The manifest and editable JSX source entries for Draft and Proof.
    - Path: repo://os/pulse/workstation/capture.ts
      Note: Trace redaction at the root request.
    - Path: repo://os/pulse/workstation/review.ts
      Note: Owner-indexed documents, active assignments and the private endpoint.
    - Path: repo://os/pulse/workstation/runtime.ts
      Note: The connection, per-owner disposal set and public method checks.
ExternalSources: []
Summary: Run two desktop applications through scoped document access and demonstrate revocation while the applications stay open.
LastUpdated: 2026-12-19T22:48:41.728814-05:00
WhatFor: ""
WhenToUse: ""
---

# PatchOS a capability driven desktop document workflow

Run two desktop applications through scoped document access and demonstrate revocation while the applications stay open.

- [Intern guide](design-doc/01-patchos-intern-guide.md)
- [Diary](log/01-implementation-diary.md)
- [Tasks](tasks.md) and [changes](changelog.md)
- [Project report](reference/01-patchos-project-report.md)
- Implemented in `20e340d11b` on `ctk-os/research`. The [guide delivery receipt](sources/remarkable.txt) records the reMarkable upload.
- Published in go-go-parc at `Projects/2026/12/19/PROJECT REPORT - CTK-OS-009 - Who can read the next revision in PatchOS.md` in `b350d7b11f`.
