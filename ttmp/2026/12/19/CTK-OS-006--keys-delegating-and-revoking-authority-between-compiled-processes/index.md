---
Title: Keys delegating and revoking authority between compiled processes
Ticket: CTK-OS-006
Status: complete
Topics:
    - frontend
    - backend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://os/courier/src/process.ts
      Note: The compiled request and reply boundary.
    - Path: repo://os/keys/src/index.ts
      Note: Handles, the private mailbox and the driver that freezes and restores the receiver.
    - Path: repo://os/keys/test/keys.test.ts
      Note: The two revocation orders, slot aliasing, attenuation and queued cancellation.
    - Path: repo://os/pulse/os/kernel.ts
      Note: How grant validity follows parent links and how revoke ends pending jobs.
ExternalSources: []
Summary: Deliver a delegated read handle to an isolated receiver, freeze it, and compare both orders of revocation and use.
LastUpdated: 2026-12-19T22:48:41.728814-05:00
WhatFor: ""
WhenToUse: ""
---

# Keys delegating and revoking authority between compiled processes

Deliver a delegated read handle to an isolated receiver, freeze it, and compare both orders of revocation and use.

- [Intern guide](design-doc/01-keys-intern-guide.md)
- [Diary](log/01-implementation-diary.md)
- [Tasks](tasks.md) and [changes](changelog.md)
- [Project report](reference/01-keys-project-report.md)
- Implemented in `1d229abe43` on `ctk-os/research`. The [guide delivery receipt](sources/remarkable.txt) records the reMarkable upload.
- Published in go-go-parc at `Projects/2026/12/19/PROJECT REPORT - CTK-OS-006 - What survives revocation when a compiled process moves.md` in `b350d7b11f`.
