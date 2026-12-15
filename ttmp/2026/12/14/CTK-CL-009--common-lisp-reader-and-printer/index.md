---
Title: Common Lisp reader and printer
Ticket: CTK-CL-009
Status: active
Topics:
    - frontend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-14T23:19:03.223101202-05:00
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
