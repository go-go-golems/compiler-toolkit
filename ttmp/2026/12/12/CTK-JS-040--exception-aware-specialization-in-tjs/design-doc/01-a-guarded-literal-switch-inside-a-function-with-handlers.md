---
Title: A guarded literal switch inside a function with handlers
Ticket: CTK-JS-040
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/whole.ts
      Note: Current eligibility and exception continuations
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-12T15:32:10.767293405-05:00
WhatFor: ""
WhenToUse: ""
---

# A guarded literal switch inside a function with handlers

## Question and supported inputs

Can a function containing handlers specialize a separate non-throwing chain of strict comparisons? The first case is `renderElement#2ad511063387`, offsets 1231–1374. The supported input is one unchanged tagged subject and a chain of distinct canonical string constants with private intermediate tests, no side entries, no intervening effects, and original exits that can be reused. Start outside an active protected block. The selector must use graph structure, never the renderer name or offsets.

## Evidence and approach

CTK-JS-035 design-doc/03 identified 21 tests sharing feedback slot 175. The earlier native capture records 208,764 generic tests over six renders. `whole.ts` disallows the speculative string path when any `catch_branch` exists. The current `ssr-dispatch.ts` expects an already checked value. A balanced tree by itself does not change eligibility.

```text
finish all preceding effects and cleanup
at the first test, check whether the subject is canonical
on miss execute the original comparisons with the existing subject
on success compare identities in source order
reuse the old hit and default destinations
```

Use a local returning fallback first. It requires no reconstruction of earlier effects and isolates the cost of the identity comparisons. A plain string-type check cannot prove canonical identity. Keep the existing content comparison for a dynamically built equal string. General handler-aware speculation in CTK-048 is an alternative if a broader workload justifies it.

## Implementation review

Inspect `apps/js/src/whole.ts` around `stringSite`, `checkedString` and generic comparison lowering. Reuse validation of intermediate uses and exits where possible. Keep a source location for each arm. Ensure the old path cannot be selected recursively. Review tag checks and liveness across any runtime call. No global removal of the handler restriction.

## Acceptance

Compare literal hits, default, equal text with distinct storage, non-strings, a getter that throws, cleanup that increments a counter and a case expression with an effect. Check that the selector leaves unsupported shapes alone. Attribute dynamic calls by bytecode site and compare with the combined baseline in CTK-JS-035. Count code growth and use a separately authorized timing measurement for speed claims.

## Evidence from CTK-046

Section 8 of CTK-046 traces `%a3` through the captured comparisons. The precondition to check first is the protected range at the head and each intermediate block. A count of 55 exceptional terminators in the function does not establish the local answer. Preserve the immediate-value check and both canonical layouts in `apps/js/src/whole.ts:1751–1764`. The earlier eager V8 exit at 1386 concerned a named access. It provides no evidence of a string check failing. Use the original TJS comparison chain as the fallback and stop if the exits cannot be reused.
