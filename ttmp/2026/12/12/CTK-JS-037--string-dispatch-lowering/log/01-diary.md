---
Title: Diary
Ticket: CTK-JS-037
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
LastUpdated: 2026-12-12T13:51:55.605565013-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1 — Choose the boundary for dispatch

I created the five tickets and wrote their designs first. The key question is whether a small project-local graph can make a useful semantic restriction explicit before lowering loses it.

### Prompt Context
**User prompts (verbatim)**

ok, create the tickets, their design docs, then work on them, write reports when done, and then when all done give me an overview here. commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill) as usual (agents too)

and design doc writing / although they probably don't need to be all that written out in full detail, but still pretty good so we can retrace your analysis later on

explain the IR design and all that and stuff, a bit, for the intern

**Assistant interpretation** Build, evaluate and publish each of the five approaches. Have agents document their own investigations.

**Inferred user intent** Identify which local abstractions help an engineer reason about correctness and performance.

### What I did
Read the previous comparison at c11e22a, the pinned program, cost tables and apps/js/src/whole.ts checkedString and lowerWholeBody, src/image.ts Image.string, CTK-JS-029 sources/comparison.json. Created the study with docmgr.

### Why
CTK-JS-029 removed generic equality calls from getChildFormatContext, leaving fourteen identity comparisons under one guard. A shorter worst path can still lose to a frequent early case. Exercise all hits, a miss, a freshly built equal string and an unchecked input.

### What worked
The previous ticket left the profile, native host inputs and six-render Node oracle available. The compiler already supports a separate enumeration pass.

### What didn't work
No setup failure.

### What I learned
The precise extraction boundary is `check_internalized_string → string_identity → br → next literal test`.

### What was tricky to build
Only reorder a chain whose intermediate blocks perform pure literal tests on the same checked SSA value. Reject secondary predecessors, carried values and duplicate literals unless the first match is explicitly preserved. The original string guard must still run. It handles equal strings with different storage. Use a balanced comparison plan over stable image identities and compare with existing linear branches.

### What warrants a second pair of eyes
Review the preservation of effects, metadata and the generic path. Distinguish static recognition from a dynamic hit.

### What should be done in the future
Implement the region, run the focused comparison and review the generated cost.

### Code review instructions
Begin with design-doc/01 and inspect the cited code. Runtime and compiler integration are coordinated in the same worktree.

### Technical details
The baseline policy is `ssrEnumeration: 'separate'`. Heavy jobs are serialized through batch.
