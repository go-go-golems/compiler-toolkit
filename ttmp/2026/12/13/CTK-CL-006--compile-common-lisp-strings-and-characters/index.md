---
Title: Compile Common Lisp strings and characters
Ticket: CTK-CL-006
Status: active
Topics:
    - testing
    - backend
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Compile text values and quantify the change against reviewed ANSI sources."
LastUpdated: 2026-12-13T23:12:03.861411377-05:00
WhatFor: "Extend the source compiler with strings and characters."
WhenToUse: "Reviewing CTK-CL-006."
---

# Compile Common Lisp strings and characters

Read the [design](design-doc/01-text-representation-and-compiled-operations.md), [diary](log/01-strings-and-characters-diary.md), [tasks](tasks.md) and [changelog](changelog.md). The [previous inventory](../CTK-CL-005--compile-quoted-lists-and-cons-cells-in-common-lisp/sources/inventory.tsv) supplies per-name baselines.

## Results

The [technical report](reference/01-compiling-common-lisp-strings-and-characters-to-mid.md) explains the Mid implementation and the [name-matched transitions](sources/transitions.json). There are 408 verified originals, 27 helper-assisted matches, one accepted printed form and 21,393 blocked names. Inspect the [inventory](sources/inventory.tsv), [summary](sources/summary.json), [reference index](../CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/sources/cl-reference.md), [local checkpoint](sources/local-checkpoint.txt) and [dual-host submission](sources/dual-host.txt).

## Reproduction

Follow [the gate notes](../../../../../apps/common-lisp/test/ANSI.md) in a tmux session. Use the resulting cl/coverage job log to regenerate the saved files.

```sh
python3 ttmp/2026/12/13/CTK-CL-004--inventory-the-complete-common-lisp-ansi-registry/scripts/04-save.py PATH_TO_CL_COVERAGE_JOB_LOG ttmp/2026/12/13/CTK-CL-006--compile-common-lisp-strings-and-characters/sources
python3 ttmp/2026/12/13/CTK-CL-006--compile-common-lisp-strings-and-characters/scripts/01-text-delta.py
python3 ttmp/2026/12/13/CTK-COVERAGE-001--measure-language-coverage-against-pinned-upstream-suites/scripts/cl-reference.py PATH_TO_CL_COVERAGE_JOB_LOG PATH_TO_RESTORED_HYPERSPEC
```
