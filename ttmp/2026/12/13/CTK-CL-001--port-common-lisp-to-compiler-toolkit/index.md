---
Title: Port Common Lisp to compiler-toolkit
Ticket: CTK-CL-001
Status: complete
Topics:
    - backend
    - tooling
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: How a Common Lisp implementation could use CTK, with an executable transfer experiment compared to SBCL.
LastUpdated: 2026-12-13T17:23:11.207361938-05:00
WhatFor: ""
WhenToUse: ""
---

# Port Common Lisp to compiler-toolkit

## Overview

Research a Common Lisp frontend and runtime on the current toolkit. The first experiment compares the result count, values and dynamic context of a protected transfer against SBCL. The scope is a design study and a runnable ticket prototype.

## Key Links

- [Technical study](design-doc/01-compiling-common-lisp-with-the-compiler-toolkit.md)
- [Research diary](log/01-common-lisp-research-diary.md)
- [Comparison harness](scripts/03-compare.mjs) and [measured transfer results](sources/observer-output.txt)
- [SBCL-only exercises](scripts/04-oracle.lisp) and [observed behavior](sources/teaching-oracle-output.txt)
- [Ticket gate](gate/72-cl.ts) and [last verdict](sources/oracle.txt)

## Status

Current status: **active**

## Topics

- backend
- tooling

## Tasks

See [tasks.md](./tasks.md) for the current task list.

## Changelog

See [changelog.md](./changelog.md) for recent changes and decisions.

## Research outcome

The fixture matched SBCL on 30 inputs with Mid, Wasm and x86-64. An added observer caught a deliberately misdirected exit the first test missed. Section 10 of the study proposes testing the result protocol across separate Lisp functions before building out the frontend.
