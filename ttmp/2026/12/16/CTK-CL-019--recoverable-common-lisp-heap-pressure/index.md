---
Title: Recoverable Common Lisp heap pressure
Ticket: CTK-CL-019
Status: active
Topics:
    - frontend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Deliver a bounded Lisp storage condition from a refused arena reservation in the active machine."
LastUpdated: 2026-12-16T03:03:21.306039832-05:00
WhatFor: "Support recovery with a finite hard word cap and an independently measured emergency allowance."
WhenToUse: "When changing Lisp allocation, roots, invocation, transfer, condition dispatch or image initialization."
---

# Recoverable Common Lisp heap pressure

A size check can already signal a Lisp `STORAGE-CONDITION`. At the CTK-CL-018 release snapshot, an allocation that exceeded `HeapOptions.maxWords` instead raised a host diagnostic before any Lisp condition handler ran. A protected cleanup succeeded in that experiment because the failed array was much larger than the available space. A nearly full live heap raises a second question. How can the runtime deliver a condition and unwind when the recovery path itself allocates?

This ticket covers a finite, explicitly configured heap attached to a live Common Lisp session. Keep the existing condition and control machinery, protect the stated hard limit and measure how much space representative recovery paths consume. A failed operating system allocation and a compiler bootstrap with no running Lisp machine need different treatment.

- [Analysis, design and implementation guide](design-doc/01-bounded-allocation-condition-delivery-and-recovery-in-the-common-lisp-runtime.md)
- [Implementation diary](log/01-heap-pressure-and-recovery-implementation-diary.md)
- [Task list](tasks.md) and [change history](changelog.md)
- [Earlier pressure and recovery evidence](../../15/CTK-CL-018--common-lisp-release-qualification/reference/90-sustained-execution-ownership-and-fault-recovery.md)

All experiments belong under `scripts/`, Gate definitions under `gate/` and observations under `sources/`. The working branch is `ctk-cl/019-storage` at base `8df03f6`.
