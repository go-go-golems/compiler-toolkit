---
Title: Reclaim unreachable Scheme objects in compiled programs
Ticket: CTK-SCHEME-007
Status: active
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-13T23:13:30.854741391-05:00
WhatFor: ""
WhenToUse: ""
---

# Reclaim unreachable Scheme objects in compiled programs

## Overview

Compile a moving collector into Scheme programs. Keep proper tail recursion, shared cells, cyclic values and host services correct under repeated collection.

- [Design](design-doc/01-tracing-scheme-roots-and-heap-graphs.md)
- [Diary](log/01-implementation-diary.md)
- [Tasks](tasks.md)
- [Change log](changelog.md)
