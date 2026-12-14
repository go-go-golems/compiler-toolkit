---
Title: Common Lisp cons cells diary
Ticket: CTK-CL-005
Status: active
Topics:
    - testing
    - backend
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Compile list data and measure the effect across the ANSI suite."
LastUpdated: 2026-12-13T21:15:33.415813354-05:00
WhatFor: "Measure immutable list support in the Common Lisp frontend."
WhenToUse: "Reviewing CTK-CL-005."
---

# Common Lisp cons cells diary

## Step 1. Select the list representation from the full inventory

The full inventory in CTK-CL-004 measured 146 verified originals and 7,432 blocked originals with list operations. I started the next ticket on the same branch so the new inventory can report transitions by name.

### Prompt Context

User, verbatim

> how is common lisp coming along?
>
> what do we use for coverage?
>
> ok, what do you suggest next?
>
> yes, go ahead. make tickets or design docs if you think you need them.

The agreed direction was to classify all 21,829 names and implement the highest-impact features. The coordinator requested quoted lists, cons operations, focused helpers, compiled tests and a new inventory.

### What I did

Read the Common Lisp source pipeline, Scheme memory and decoder conventions, and the original helper definitions in auxiliary/ansi-aux.lsp. Created CTK-CL-005 using docmgr.

### Why

The 372 originals with only list hints provide the largest focused language group. Some additional names also use equality helpers.

### What worked

The existing Mid data segments and linear memory APIs support a stable literal image and observation of computed objects.

### What didn't work

The lookup `rg "memory|interface Instance" packages/run/src/{index,instance,web}.ts` reported `No such file or directory`. The Scheme compiler demonstrates the active API `instance.mem0().dv`.

### What I learned

The original NOTNOT function compiles as-is. EQ(T), EQL(T) and EQUAL(T) wrappers use APPLY and MAPCAR to normalize predicate results. Keep auxiliary definitions and their provenance visible.

### What was tricky to build

The integer tag must retain both positive and negative extremes while making two distinct classes of odd values available.

### What warrants a second pair of eyes

Verify stable literal identity across calls and distinct freshly allocated lists. Check the exported memory after running WebAssembly.

### What should be done in the future

Implement and remeasure the subset.

### Code review instructions

Read the design alongside atoms.ts and Scheme lower.ts. Verify the baseline report against f180a1d.

### Technical details

CTK-CL-004 final report is in 71ec97f. A git diff whitespace check on that report first caught a trailing blank line, corrected before commit.
