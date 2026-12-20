---
Title: Garden installing compiled policies in a running service
Ticket: CTK-OS-008
Status: complete
Topics:
    - frontend
    - backend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://os/garden/src/index.ts
      Note: Verifier, lowering, replacement, grant provisioning and bounded decision history.
    - Path: repo://os/garden/test/policy.test.ts
      Note: Exact fit, failed installs, client authority and unsigned comparisons.
    - Path: repo://os/pulse/os/kernel.ts
      Note: Owner queues, method checks and existing resource limits.
    - Path: repo://os/pulse/workstation/policy.worker.ts
      Note: A selector evaluated on a simulated queue, with a different execution model.
ExternalSources: []
Summary: Replace an admission policy on a live endpoint and show which version made each decision.
LastUpdated: 2026-12-19T22:48:41.728814-05:00
WhatFor: ""
WhenToUse: ""
---

# Garden installing compiled policies in a running service

Replace an admission policy on a live endpoint and show which version made each decision.

- [Intern guide](design-doc/01-garden-intern-guide.md)
- [Diary](log/01-implementation-diary.md)
- [Tasks](tasks.md) and [changes](changelog.md)
- [Project report](reference/01-garden-project-report.md)
- Implemented in `a3542c7ba6` on `ctk-os/research`. The [guide delivery receipt](sources/remarkable.txt) records the reMarkable upload.
- Published in go-go-parc at `Projects/2026/12/19/PROJECT REPORT - CTK-OS-008 - Installing a policy while its service keeps running.md` in `b350d7b11f`.
