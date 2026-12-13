---
Title: Async functions and await in the CTK JavaScript host runtime
Ticket: CTK-JS-ASYNC-001
Status: complete
Topics:
    - js
    - backend
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/front/generate.ts
      Note: Source generation
    - Path: repo://apps/js/src/runtime.ts
      Note: Host execution
    - Path: repo://apps/js/src/translate.ts
      Note: Continuation control flow
ExternalSources: []
Summary: Plan source-level async functions with visible continuations for the JavaScript host runtime.
LastUpdated: 2026-12-12T20:21:41.192804615-05:00
WhatFor: Track the design and implementation of native async syntax for CTK host execution.
WhenToUse: When working on CTK-JS-ASYNC-001 and its PatchOS consumer.
---

# Async functions and await in the CTK JavaScript host runtime

[JavaScript roadmap](../../../../../apps/js/ROADMAP.md) · **Critical priority**

## Overview

CTK-JS-ASYNC-001 proposes async functions and await for source programs executed through ign and HostRuntime. The implementation is pending. The branch `ctk-js-async-001/async-await` is based on `1769a75`, the merge of [PR #86](https://github.com/go-go-golems/compiler-toolkit/pull/86). This ticket contains a design and a standalone host experiment.

## Reading order

1. [JS UI readiness checklist](reference/01-js-ui-application-readiness-in-patchos.md) separates current capabilities from the remaining CTK and PatchOS work.
2. [Intern guide](design-doc/01-compiling-async-functions-and-await-for-the-ctk-javascript-host-runtime.md) follows Inventory from JSX through bytecode, SSA, suspension, exception handling and inspection.
3. [Host behavior experiment](scripts/01-host-order.mjs) compares an explicit synchronous step with native JavaScript. Run `node scripts/01-host-order.mjs` from the ticket directory.
4. [Investigation diary](log/01-investigation-diary.md) records the evidence, limitations and browser build differences.
5. [Implementation tasks](tasks.md) separate completed research from proposed compiler changes.

## Ownership

The proposed feature belongs in `apps/js`. The shared toolkit already supplies synchronous control flow. PatchOS owns React, application turns, grants, inspection and downstream integration. The two browser build changes landed in CTK #86. Adopting them in PatchOS is a consumer change.
