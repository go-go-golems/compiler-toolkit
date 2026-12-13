---
Title: Port Common Lisp to compiler-toolkit
Ticket: CTK-CL-001
Status: active
Topics:
    - backend
    - tooling
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "How a Common Lisp implementation could use CTK, with an executable transfer experiment compared to SBCL."
LastUpdated: 2026-12-13T17:05:10.566128322-05:00
WhatFor: ""
WhenToUse: ""
---

# Port Common Lisp to compiler-toolkit

## Overview

Research a Common Lisp frontend and runtime on the current toolkit. The first experiment compares the result count, values and dynamic context of a protected transfer against SBCL. The scope is a design study and a runnable ticket prototype.

## Key Links

- [Technical study](design-doc/01-compiling-common-lisp-with-the-compiler-toolkit.md)
- [Research diary](log/01-common-lisp-research-diary.md)

## Status

Current status: **active**

## Topics

- backend
- tooling

## Tasks

See [tasks.md](./tasks.md) for the current task list.

## Changelog

See [changelog.md](./changelog.md) for recent changes and decisions.

## Structure

- design/ - Architecture and design documents
- reference/ - Prompt packs, API contracts, context summaries
- playbooks/ - Command sequences and test procedures
- scripts/ - Temporary code and tooling
- various/ - Working notes and research
- archive/ - Deprecated or reference-only artifacts
