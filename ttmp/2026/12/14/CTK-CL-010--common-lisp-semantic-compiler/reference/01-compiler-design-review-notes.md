---
Title: Compiler design review notes
Ticket: CTK-CL-010
Status: active
Topics:
    - frontend
    - testing
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-14T23:21:02.583448609-05:00
WhatFor: ""
WhenToUse: ""
---

# Compiler design review notes

## First read before revision

Reviewed the entire draft against the original resolver and the agreed VM contract. These are author notes, not independent review.

### Comprehension gaps

- The introduction uses “word” before defining it and assumes the reader knows how source and occurrences differ. Move an explanation to the input contract and include a live reader example.
- The counter diagram shows an implicit block. Explain the dynamic lifetime of its target when describing its binding and explain why it is absent from the closure.
- The ordinary lambda list walkthrough gives defaults but no actual call. Add arguments and expected values to make keyword and rest interaction observable.

### Technical corrections

- The pipeline figure suggests a third verification pass for every graph query. The planned analysis already checks lexical constraints. Reconcile the diagram with the stage list and show how to verify a changed output.
- A live reader handle alone does not guarantee retention after another read. State where ownership ends.
- Clarify how `one` applies to `prog1` in comparison to `multiple-value-prog1`. Specify the rewrite that avoids evaluating an effectful `or` or `cond` test twice.

## Article revision

The report's draft introduced capture fields after the first use of the term. Define a field where the example first requires outer storage. The phrase “returns only numbers” is inaccurate for an excerpt that assigns a local and then closes its reader. Describe precisely what the excerpt retains. The verifier example says “beyond the last statement”, although one-past-last is legal for a trailing tag. Name the allowed interval explicitly. Add the reference sections alongside the binding rules.
