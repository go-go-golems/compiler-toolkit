---
Title: ES modules and dynamic import
Ticket: CTK-JS-MODULES-001
Status: complete
Topics:
    - js
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/js/src/front/generate.ts
      Note: Script parsing and function identities
    - Path: repo://apps/js/src/front/scopes.ts
      Note: Local and captured bindings
    - Path: repo://apps/js/src/program.ts
      Note: Program and function records
    - Path: repo://apps/js/src/runtime.ts
      Note: Instance ownership and entry execution
ExternalSources: []
Summary: Compile a closed set of source files and link live JavaScript bindings in a single runtime.
LastUpdated: 2026-12-12T20:21:41.589456719-05:00
WhatFor: Plan ES modules and dynamic import for CTK browser applications.
WhenToUse: Before implementing or reviewing CTK-JS-MODULES-001.
---

# ES modules and dynamic import

**Critical priority.** Compile a closed set of source files and link live JavaScript bindings in a single runtime. The design is ready for review. Implementation is open.

- [Design and implementation notes](design-doc/01-link-and-evaluate-javascript-modules-in-a-browser-package.md)
- [Tasks](tasks.md)
- [Design diary](log/01-design-diary.md)
- [Standalone Node example](scripts/01-host.mjs)
- [JavaScript roadmap](../../../../../apps/js/ROADMAP.md)

## Evidence

A statically imported counter and a dynamically imported namespace observe the same write. Repeated imports return one namespace. This is a host observation. CTK does not implement this feature yet.
