---
Title: Async functions and await in the CTK JavaScript host runtime
Ticket: CTK-JS-027
Status: active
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
LastUpdated: 2026-12-12T19:04:25.569622353-05:00
WhatFor: Track the design and implementation of native async syntax for CTK host execution.
WhenToUse: When working on CTK-JS-027 and its PatchOS consumer.
---

# Async functions and await in the CTK JavaScript host runtime

## Overview

CTK-JS-027 proposes async functions and await for source programs executed through ign and HostRuntime. The implementation is pending. The branch `ctk-js-027/async-await` starts at `3d99208`, the revision used by PatchOS. This ticket contains a design and a standalone host experiment.

## Reading order

1. [Intern guide](design-doc/01-compiling-async-functions-and-await-for-the-ctk-javascript-host-runtime.md) follows Inventory from JSX through bytecode, SSA, suspension, exception handling and inspection.
2. [Host behavior experiment](scripts/01-host-order.mjs) compares an explicit synchronous step with native JavaScript. Run `node scripts/01-host-order.mjs` from the ticket directory.
3. [Investigation diary](log/01-investigation-diary.md) records the evidence, limitations and browser build differences.
4. [Implementation tasks](tasks.md) separate completed research from proposed compiler changes.

## Ownership

The proposed feature belongs in `apps/js`. The shared toolkit already supplies synchronous control flow. PatchOS owns React, application turns, grants, inspection and downstream integration. Its two existing browser build customizations remain separate upstream candidates.
