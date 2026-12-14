---
Title: Classifying registered bodies and original ANSI expressions
Ticket: CTK-CL-004
Status: active
Topics:
    - testing
    - backend
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/13/CTK-CL-004--inventory-the-complete-common-lisp-ansi-registry/scripts/01-inventory.mjs
      Note: Classification and verification driver
    - Path: repo://ttmp/2026/12/13/CTK-CL-004--inventory-the-complete-common-lisp-ansi-registry/scripts/02-register.lisp
      Note: Source provenance and SBCL oracle
ExternalSources: []
Summary: Account for every registered ANSI body, preserve source provenance, and measure missing capabilities.
LastUpdated: 2026-12-13T21:00:49.210121839-05:00
WhatFor: Choose the next Common Lisp compiler work from reproducible observations.
WhenToUse: Running or extending the full pinned inventory.
---

# Classifying registered bodies and original ANSI expressions

## Domain and evidence

The input is the trusted SBCL ANSI archive at `b9536e286dcff1c221c8aa8aa235e45d1cfc4b4b`, verified against the SHA-256 used in CTK-COVERAGE-001. Use its SBCL registration script unchanged. Its 21,829 names include disabled and omitted cases. A grep of literal declarations alone cannot account for generated entries. Require one result per unique registry name, and check state totals against that ticket’s recorded population.

For every name, submit an expression to `compileSource` from apps/common-lisp. Prefer the original text where a literal DEFTEST body can be independently matched to the registered form. Otherwise probe the registered form as printed by SBCL. Keep generation and uncertain source provenance explicit. A compiled printed body cannot establish source coverage. A manual translation does not contribute to any result.

## Design choices

1. Source offsets come from the Lisp reader with read-time evaluation disabled. Verify the declaration name and body against the actual registry. This handles strings, comments, keyword metadata and nested syntax that a parenthesis counter could misread. Use SBCL’s printed form only where literal recovery fails. Tag such rows for review.
2. Use the compiler to determine its first observable blocker. A table of known symbols alone would misclassify valid user calls and unsupported places in special forms. Keep a second diagnostic view of the operations in each registered body so that an early lexical failure cannot hide the frequency of a later list operation.
3. Verify accepted originals with the trusted SBCL oracle. Select only reviewed, known-safe forms, check their own expected values and compare complete decoded sequences with Mid. Classify unsupported oracle inputs separately. Never execute all registered forms merely because a source scanner recognized their names. Keep the actual registry state in every row.
4. Check in names, provenance, observations and quantitative summaries. Keep source bodies and the upstream runner only in the gate’s temporary data area. This permits an audit of each classification without redistributing the source archive.

## Validation

Use the coverage ticket’s archive fetch in a ticket-local gate. Confirm the earlier verified source cases are retained by name. Check every gate execution against registry counts and complete result equality. Test that a changed expected value is visible to the gate. Summarize first failures separately from overlapping capability counts, and rank a concrete batch of work according to observed impact.

## Later

- Library and object representation changes need production tests and a separate implementation ticket.
- A complete ANSI runner needs test harness facilities, conditions, package state and isolation for file and process tests.
