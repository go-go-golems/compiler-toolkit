---
Title: Share JavaScript property facts across access, iteration and construction
Ticket: CTK-JS-050
Status: active
Topics:
    - tooling
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/12/CTK-JS-048--initialize-javascript-child-arrays-with-guarded-indexed-stores/design-doc/02-react-ssr-timing-and-native-costs-after-child-array-initialization.md
      Note: Prior baseline and reproduction procedure
    - Path: repo://ttmp/2026/12/12/CTK-JS-050--share-javascript-property-facts-across-access-iteration-and-construction/design-doc/01-from-megamorphic-loads-to-reusable-property-facts.md
      Note: Measured cases and experiment design
    - Path: repo://ttmp/2026/12/12/CTK-JS-050--share-javascript-property-facts-across-access-iteration-and-construction/log/01-diary.md
      Note: Investigation diary
ExternalSources: []
Summary: Handoff from 048. Test whether existing guards can recover useful property knowledge despite diverse receiver shapes.
LastUpdated: 2026-12-12T21:42:37.141033362-05:00
WhatFor: Choose a minimal experiment and identify facts worth sharing between JS passes.
WhenToUse: Start here before changing named loads, iteration or construction.
---

# Share JavaScript property facts across access, iteration and construction

## Start here next session

The compiler is at `023ff0e` on `ctk-js-045/ssr-construction`. CTK-JS-048 is complete. **050 is open for investigation.** This checkpoint contains the handoff and a small extract of existing traces. No compiler change or new benchmark run belongs to this checkpoint.

Read [From megamorphic loads to reusable property facts](design-doc/01-from-megamorphic-loads-to-reusable-property-facts.md). It records the three measured cases, the code paths that distinguish them, and the decision to test the existing named-load cache before designing a shared representation.

**First question.** Can ordinary map and prototype checks serve the two sites reading `props.ref` when training lost the receiver list but retained only absence as the lookup result? Start by tracing `accessPlan` in `apps/js/src/whole.ts` and `UpdateLoadIC` in `apps/js/runtime/ics.rtq`. Use `config.key` as a mixed-result control. Investigate the repeated `type.prototype` misses separately.

- [Prior timing, profiles and reproduction commands](../CTK-JS-048--initialize-javascript-child-arrays-with-guarded-indexed-stores/design-doc/02-react-ssr-timing-and-native-costs-after-child-array-initialization.md)
- [Recorded feedback and bytecode offsets](sources/slot-evidence.json)
- [Open tasks](tasks.md), [diary](log/01-diary.md) and [changelog](changelog.md)
