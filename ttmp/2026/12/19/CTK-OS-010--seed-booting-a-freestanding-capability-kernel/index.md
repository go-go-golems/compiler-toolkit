---
Title: Seed booting a freestanding capability kernel
Ticket: CTK-OS-010
Status: complete
Topics:
    - frontend
    - backend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://os/seed/Makefile
      Note: Compiler flags, loader validation and QEMU termination.
    - Path: repo://os/seed/boot.S
      Note: Entry registers, header and stack.
    - Path: repo://os/seed/kernel.c
      Note: The two programs, grant tables, dispatch loop and serial observations.
    - Path: repo://os/seed/linker.ld
      Note: ELF section order and segment boundaries.
ExternalSources: []
Summary: Boot a kernel under QEMU, execute a capability-checked exchange and observe both delivery and refusal over serial.
LastUpdated: 2026-12-19T22:48:41.728814-05:00
WhatFor: ""
WhenToUse: ""
---

# Seed booting a freestanding capability kernel

Boot a kernel under QEMU, execute a capability-checked exchange and observe both delivery and refusal over serial.

- [Intern guide](design-doc/01-seed-intern-guide.md)
- [Diary](log/01-implementation-diary.md)
- [Tasks](tasks.md) and [changes](changelog.md)
- [Project report](reference/01-seed-project-report.md)
- Implemented in `c6b451b742` on `ctk-os/research`. The [guide delivery receipt](sources/remarkable.txt) records the reMarkable upload.
- Published in go-go-parc at `Projects/2026/12/19/PROJECT REPORT - CTK-OS-010 - Booting a capability dispatcher before the first operating system service.md` in `b350d7b11f`.
