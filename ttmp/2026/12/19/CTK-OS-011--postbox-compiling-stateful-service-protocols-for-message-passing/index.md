---
Title: Postbox compiling stateful service protocols for message passing
Ticket: CTK-OS-011
Status: complete
Topics:
    - frontend
    - backend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://os/postbox/src/declaration.ts
      Note: Scanner, ordered fields and terminal transitions.
    - Path: repo://os/postbox/src/demo.ts
      Note: The generated participants connected by a Keys handle.
    - Path: repo://os/postbox/src/index.ts
      Note: Static checks, client and server generation, session state and inspection.
    - Path: repo://os/postbox/src/wire.ts
      Note: Encoding, bounds checks, view offsets and field copies.
ExternalSources: []
Summary: Compile the File service into typed request and reply codecs, client and server state machines, and an inspectable trace.
LastUpdated: 2026-12-19T22:48:41.728814-05:00
WhatFor: ""
WhenToUse: ""
---

# Postbox compiling stateful service protocols for message passing

Compile the File service into typed request and reply codecs, client and server state machines, and an inspectable trace.

- [Intern guide](design-doc/01-postbox-intern-guide.md)
- [Diary](log/01-implementation-diary.md)
- [Tasks](tasks.md) and [changes](changelog.md)
- [Project report](reference/01-postbox-project-report.md)
- Implemented in `e0463dfea0` on `ctk-os/research`. The [guide delivery receipt](sources/remarkable.txt) records the reMarkable upload.
- Published in go-go-parc at `Projects/2026/12/19/PROJECT REPORT - CTK-OS-011 - Compiling a file service into two communicating state machines.md` in `b350d7b11f`.
