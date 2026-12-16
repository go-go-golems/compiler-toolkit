---
Title: Common Lisp macro expansion and compilation phases
Ticket: CTK-CL-012
Status: complete
Topics:
    - frontend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Compile Lisp expanders in the live machine, resolve lexical macros and generalized places, and load in-memory units into a fresh world.
LastUpdated: 2026-12-15T10:08:12.091852956-05:00
WhatFor: Compile Lisp expanders in the live machine, resolve lexical macros and generalized places, and load in-memory units into a fresh world.
WhenToUse: Read before planning or changing this subsystem.
---

# Common Lisp macro expansion and compilation phases

[Design and implementation guide](design-doc/01-compiling-common-lisp-macros-and-top-level-forms-in-a-live-environment.md) · [Work list](tasks.md) · [Diary](log/01-implementation-diary.md) · [Changes](changelog.md)

Part of [CTK-CL-ROADMAP](../../14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/index.md). Compile Lisp expanders in the live machine, resolve lexical macros and generalized places, and load in-memory units into a fresh world.

## Results

The [strengthened fixed-set replay](sources/vm-fixed-set.tsv) matched all **800** reviewed expressions. See the [phase comparison](sources/phase-output.txt), [commands and scope](sources/verification.txt), and [x64 checkpoint](sources/cl012-checkpoint.txt). The remote scheduler name failed to resolve, so the roadmap carries the outstanding cross-host request. The [project report](https://github.com/go-go-golems/go-go-parc/commit/f92e867) was published separately.

Additional implementation logs cover [relocation](log/02-compiled-file-diary.md), [macro lambda lists](log/03-macro-binding-diary.md) and [generalized assignment](log/04-place-expansion-diary.md). The compiler uses a common typed subset of graph stages for compilation and loading. User functions and macro functions execute in the same virtual machine.
