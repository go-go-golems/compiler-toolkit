---
Title: Diary
Ticket: CTK-JS-036
Status: active
Topics:
    - tooling
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-12T13:51:54.785327684-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1 — Choose the boundary for props

I created the five tickets and wrote their designs first. The key question is whether a small project-local graph can make a useful semantic restriction explicit before lowering loses it.

### Prompt Context
**User prompts (verbatim)**

ok, create the tickets, their design docs, then work on them, write reports when done, and then when all done give me an overview here. commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill) as usual (agents too)

and design doc writing / although they probably don't need to be all that written out in full detail, but still pretty good so we can retrace your analysis later on

explain the IR design and all that and stuff, a bit, for the intern

**Assistant interpretation** Build, evaluate and publish each of the five approaches. Have agents document their own investigations.

**Inferred user intent** Identify which local abstractions help an engineer reason about correctness and performance.

### What I did
Read the previous comparison at c11e22a, the pinned program, cost tables and apps/js/src/virtual.ts virtualizeAll, src/maps.ts eliminateAllLoads, pinned react-ssr6.js lines 338–354. Created the study with docmgr.

### Why
The renderer builds a fresh props object and passes it to ReactElement. This is a real escape unless subsequent uses are understood. Compare the local proof with the existing virtualizer. A narrow success on a fixture and no eligible production site is useful evidence.

### What worked
The previous ticket left the profile, native host inputs and six-render Node oracle available. The compiler already supports a separate enumeration pass.

### What didn't work
No setup failure.

### What I learned
The precise extraction boundary is `empty_object → stores → loads or escape`.

### What was tricky to build
An escape means code outside the region can observe identity or modify the object. Stop the proof at unknown uses, aliasing, calls, control merges and relevant bailout states. A write may trigger an inherited setter. Preserve observable stores and only use properties proven to be own data, for example literal definitions. Test redefinition, a setter and an escaping object.

### What warrants a second pair of eyes
Review the preservation of effects, metadata and the generic path. Distinguish static recognition from a dynamic hit.

### What should be done in the future
Implement the region, run the focused comparison and review the generated cost.

### Code review instructions
Begin with design-doc/01 and inspect the cited code. Runtime and compiler integration are coordinated in the same worktree.

### Technical details
The baseline policy is `ssrEnumeration: 'separate'`. Heavy jobs are serialized through batch.
