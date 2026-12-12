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

## Step 2 — Compare native work and publish the study

I integrated `props` with the shared option, reviewed the focused differential and published the intern report in go-go-parc. The policy stays disabled by default.

### Prompt Context

The verbatim request is in Step 1. I interpreted the request for an intern explanation as a requirement to trace a concrete source operation through selection, verification and emission.

### What I did

I compared `apps/js/src/ssr-props.ts` with `whole.ts` and the `props.counts` evidence under CTK-JS-035/sources.

### Why

Using the same six-render input, profile and enumeration policy lets us isolate the effect of selection. Separate process totals also capture changes in allocation and collection.

### What worked

The differential matched Node. The full workload returned `51078 891038458` with 450,466,487 instructions against 432,447,193. `npm run check -w apps/js` passed after integration.

### What didn't work

The first `npm run check -w apps/js` reported TS2322 at `ssr-props.ts(37,7)` because a define value was assigned to a variable inferred as fresh. The agent used `ValueOf<typeof Props>`. The measured regression remained and I excluded props from the joint run.

### What I learned

The benchmark selected six transformations. The result was a regression despite the favorable focused graph. An instruction-count comparison points directly at the caller whose assumptions changed.

### What was tricky to build

An escape means code outside the region can observe identity or modify the object. Stop the proof at unknown uses, aliasing, calls, control merges and relevant bailout states. A write may trigger an inherited setter. Preserve observable stores and only use properties proven to be own data, for example literal definitions. Test redefinition, a setter and an escaping object.

### What warrants a second pair of eyes

Verify the tentative link between numeric first writes and repeated map fills.

### What should be done in the future

Capture expected and observed representation before changing layout prediction.

### Code review instructions

I compared `apps/js/src/ssr-props.ts` with `whole.ts` and the `props.counts` evidence under CTK-JS-035/sources. Compare the graph in design-doc/01 with the supported and rejected cases in scripts/.

### Technical details

Design a4ccc73, implementation a0af24b, integration 80ca679. Vault commit dae56bd under `Projects/2026/12/12`. I verified the remote tree and fast-forwarded the local vault. The compiler commits remain local.

`batch bash "$A/scripts/11-cases.sh" 6 7` exercised the focused cases. A is the CTK-JS-035 ticket path. The two measurement commands were `batch bash ttmp/2026/12/12/CTK-JS-035--enumeration-and-indexed-access/scripts/13-compare.sh base indexed props dispatch output scan` and the same command with `indexed+dispatch+output+scan` alone. The latter used 377,307,951 instructions. See CTK-JS-035 design-doc/02 for the accounting and scope.
