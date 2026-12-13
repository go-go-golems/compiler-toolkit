---
Title: Diary
Ticket: CTK-JS-038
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
LastUpdated: 2026-12-12T13:51:56.439172985-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1 — Choose the boundary for output

I created the five tickets and wrote their designs first. The key question is whether a small project-local graph can make a useful semantic restriction explicit before lowering loses it.

### Prompt Context
**User prompts (verbatim)**

ok, create the tickets, their design docs, then work on them, write reports when done, and then when all done give me an overview here. commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill) as usual (agents too)

and design doc writing / although they probably don't need to be all that written out in full detail, but still pretty good so we can retrace your analysis later on

explain the IR design and all that and stuff, a bit, for the intern

**Assistant interpretation** Build, evaluate and publish each of the five approaches. Have agents document their own investigations.

**Inferred user intent** Identify which local abstractions help an engineer reason about correctness and performance.

### What I did
Read the previous comparison at c11e22a, the pinned program, cost tables and apps/js/runtime ArrayPrototypePush, runtime/elements.rtq, pinned react-ssr6.js lines 990–1006. Created the study with docmgr.

### Why
The 030 profile records 46,874 pushes with 78,122 SetElement calls. Compare against the original implementation including growth. Check mixed arguments, holes, an inherited setter and a non-array receiver wherever supported.

### What worked
The previous ticket left the profile, native host inputs and six-render Node oracle available. The compiler already supports a separate enumeration pass.

### What didn't work
No setup failure.

### What I learned
The precise extraction boundary is `ArrayPrototypePush → SetElement for each argument`.

### What was tricky to build
An array is observable. Preserve the order of argument evaluation, receiver identity, returned length and each observable exception. Require compatible fast elements, a safe length and valid prototype assumptions before bypassing element semantics. Fall back before mutation. A single multi-argument call avoids assuming that two different calls can be combined.

### What warrants a second pair of eyes
Review the preservation of effects, metadata and the generic path. Distinguish static recognition from a dynamic hit.

### What should be done in the future
Implement the region, run the focused comparison and review the generated cost.

### Code review instructions
Begin with design-doc/01 and inspect the cited code. Runtime and compiler integration are coordinated in the same worktree.

### Technical details
The baseline policy is `ssrEnumeration: 'separate'`. Heavy jobs are serialized through batch.

## Step 2 — Compare native work and publish the study

I integrated `output` with the shared option, reviewed the focused differential and published the intern report in go-go-parc. The policy stays disabled by default.

### Prompt Context

The verbatim request is in Step 1. I interpreted the request for an intern explanation as a requirement to trace a concrete source operation through selection, verification and emission.

### What I did

I compared `apps/js/src/ssr-output.ts` with `whole.ts` and the `output.counts` evidence under CTK-JS-035/sources.

### Why

Using the same six-render input, profile and enumeration policy lets us isolate the effect of selection. Separate process totals also capture changes in allocation and collection.

### What worked

The differential matched Node. The full workload returned `51078 891038458` with 406,761,501 instructions against 432,447,193. `npm run check -w apps/js` passed after integration.

### What didn't work

A fast push still incurred 94 growth calls. The measurement gives no evidence for combining separate calls.

### What I learned

The selector changed one indirect table entry. The dispatcher called `SSROutputPush` 46,874 times. Of those requests, 19 transferred to the original implementation. The generic builtin made 78,122 calls to `SetElement` before specialization and 19 afterward. The regular keyed store path elsewhere in the program continued to use `SetElement`.

### What was tricky to build

An array is observable. Preserve the order of argument evaluation, receiver identity, returned length and each observable exception. Require compatible fast elements, a safe length and valid prototype assumptions before bypassing element semantics. Fall back before mutation. A single multi-argument call avoids assuming that two different calls can be combined.

### What warrants a second pair of eyes

Review the rooted receiver when the backing store moves.

### What should be done in the future

Review the prototype guard and growth path before enabling more broadly.

### Code review instructions

I compared `apps/js/src/ssr-output.ts` with `whole.ts` and the `output.counts` evidence under CTK-JS-035/sources. Compare the graph in design-doc/01 with the supported and rejected cases in scripts/.

### Technical details

Design a4ccc73, implementation dc177ac, integration 80ca679. Vault commit a5cf4b3 under `Projects/2026/12/12`. I verified the remote tree and fast-forwarded the local vault. The compiler commits remain local.

`batch bash "$A/scripts/11-cases.sh" 5 8` exercised the focused cases. A is the CTK-JS-035 ticket path. The two measurement commands were `batch bash ttmp/2026/12/12/CTK-JS-035--enumeration-and-indexed-access/scripts/13-compare.sh base indexed props dispatch output scan` and the same command with `indexed+dispatch+output+scan` alone. The latter used 377,307,951 instructions. See CTK-JS-035 design-doc/02 for the accounting and scope.
