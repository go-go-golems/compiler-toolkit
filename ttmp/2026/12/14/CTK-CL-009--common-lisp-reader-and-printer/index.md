---
Title: Common Lisp reader and printer
Ticket: CTK-CL-009
Status: complete
Topics:
    - frontend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-14T23:56:41.030834844-05:00
WhatFor: ""
WhenToUse: ""
---

# Common Lisp reader and printer

## Overview

Read one Lisp object at a time with package-sensitive identity, preserve source locations separately and print shared or circular object graphs. CTK-CL-008 provides runtime objects. CTK-CL-010 consumes the result.

- [Design and implementation guide](design-doc/01-reading-and-printing-live-common-lisp-objects.md)
- [Implementation diary](log/01-reader-and-printer-implementation-diary.md)
- [Tasks](tasks.md)
- [Historical blocker summary](sources/baseline.txt)
- [Changelog](changelog.md)

## Evidence

The implementation commits are `2bc46c5` and `7a0ad4d`. [Application tests](sources/reader-final.txt) passed in both modes. The [registry experiment](sources/registry.json) read and reprinted 21,181 of 21,829 entries with matching graph structure. This result measures data only. See the design guide for origin-specific counts and the unrecovered cases.
