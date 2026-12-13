---
Title: Make evacuated space poisoning a JavaScript heap diagnostic
Ticket: CTK-JS-049
Status: active
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/12/CTK-JS-049--make-evacuated-space-poisoning-a-javascript-heap-diagnostic/design-doc/01-when-a-copying-collector-can-leave-old-bytes-alone.md
      Note: Design and implementation guide
    - Path: repo://ttmp/2026/12/12/CTK-JS-049--make-evacuated-space-poisoning-a-javascript-heap-diagnostic/log/01-diary.md
      Note: Evidence and commit history
ExternalSources: []
Summary: Reserve the full 0xF1 fill for stress or heap verification and measure the native effect.
LastUpdated: 2026-12-12T20:49:12.788666025-05:00
WhatFor: Separate diagnostic writes from the work needed to move live objects.
WhenToUse: When reviewing GC behavior, stale references or SSR instruction counts.
---

# Make evacuated space poisoning a JavaScript heap diagnostic

The JavaScript copying collector overwrites an entire retired region at the end of every collection. This ticket evaluates the need for that write, preserves it in the two diagnostic modes, and checks the result on React server-side rendering.

- [Intern guide and implementation design](design-doc/01-when-a-copying-collector-can-leave-old-bytes-alone.md)
- [Investigation diary](log/01-diary.md)
- [Tasks](tasks.md) and [change history](changelog.md)
