---
Title: Continuum restarting a compiled process at a pending message
Ticket: CTK-OS-007
Status: complete
Topics:
    - frontend
    - backend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://os/continuum/src/cli.ts
      Note: The fault point and one-command process.
    - Path: repo://os/continuum/src/demo.ts
      Note: The fresh-host restart experiment, assertions and cleanup.
    - Path: repo://os/continuum/src/index.ts
      Note: The complete guest and transactional Mailbox implementation.
    - Path: repo://os/continuum/test/mail.test.ts
      Note: Rollback, duplicate IDs and zero as a result.
ExternalSources: []
Summary: Recover a suspended guest and a committed mailbox in a new host process without replaying a payment twice.
LastUpdated: 2026-12-19T22:48:41.728814-05:00
WhatFor: ""
WhenToUse: ""
---

# Continuum restarting a compiled process at a pending message

Recover a suspended guest and a committed mailbox in a new host process without replaying a payment twice.

- [Intern guide](design-doc/01-continuum-intern-guide.md)
- [Diary](log/01-implementation-diary.md)
- [Tasks](tasks.md) and [changes](changelog.md)
- [Project report](reference/01-continuum-project-report.md)
- Implemented in `b3d301db42` on `ctk-os/research`. The [guide delivery receipt](sources/remarkable.txt) records the reMarkable upload.
- Published in go-go-parc at `Projects/2026/12/19/PROJECT REPORT - CTK-OS-007 - Restarting a compiled computation halfway through an addition.md` in `b350d7b11f`.
