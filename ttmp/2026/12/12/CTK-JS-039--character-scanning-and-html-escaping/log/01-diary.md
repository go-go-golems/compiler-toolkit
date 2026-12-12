---
Title: Diary
Ticket: CTK-JS-039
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
LastUpdated: 2026-12-12T13:51:57.279034839-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1 — Choose the boundary for scan

I created the five tickets and wrote their designs first. The key question is whether a small project-local graph can make a useful semantic restriction explicit before lowering loses it.

### Prompt Context
**User prompts (verbatim)**

ok, create the tickets, their design docs, then work on them, write reports when done, and then when all done give me an overview here. commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill) as usual (agents too)

and design doc writing / although they probably don't need to be all that written out in full detail, but still pretty good so we can retrace your analysis later on

explain the IR design and all that and stuff, a bit, for the intern

**Assistant interpretation** Build, evaluate and publish each of the five approaches. Have agents document their own investigations.

**Inferred user intent** Identify which local abstractions help an engineer reason about correctness and performance.

### What I did
Read the previous comparison at c11e22a, the pinned program, cost tables and apps/js/runtime/regexp-object.rtq RegExpBuiltinExec, runtime/regexp.rtq RegExpExecRaw, runtime/strings.rtq SeqCharAt, pinned react-ssr6.js lines 805–839. Created the study with docmgr.

### Why
There were 8,445 calls from escapeTextForBrowser to CallFunction. A scalar first-match scan avoids backtracking stack setup. Replacing the entire escaper would require proving coercion and mutable JavaScript calls. Check all five symbols, no match, a surrogate pair, nonzero flags and a different pattern.

### What worked
The previous ticket left the profile, native host inputs and six-render Node oracle available. The compiler already supports a separate enumeration pass.

### What didn't work
No setup failure.

### What I learned
The precise extraction boundary is `RegExpBuiltinExec → RegExpExecRaw → RegExpMatchAt`.

### What was tricky to build
Specialize the raw matcher only for the exact flag-free character class used by React. A match beginning at i returns [i,i+1] in the runtime register format. Preserve lastIndex handling, custom exec, conversion, HTML substitution and escaping order outside the region. The first unsupported pattern uses the original matcher.

### What warrants a second pair of eyes
Review the preservation of effects, metadata and the generic path. Distinguish static recognition from a dynamic hit.

### What should be done in the future
Implement the region, run the focused comparison and review the generated cost.

### Code review instructions
Begin with design-doc/01 and inspect the cited code. Runtime and compiler integration are coordinated in the same worktree.

### Technical details
The baseline policy is `ssrEnumeration: 'separate'`. Heavy jobs are serialized through batch.

## Step 2 — Separate literal selection from dynamic validation

I built a small expression graph for the first matching UTF-16 unit. The runtime still owns conversions and the observable regexp protocol.

### Prompt Context

The verbatim request is in Step 1. I interpreted the request for an intern explanation as a requirement to trace a concrete source operation through selection, verification and emission.

### What I did

I verified the rewrite to `html_bounds` in `apps/js/src/ssr-scan.ts` and checked the Mid signatures before changing the call.

### Why

A shared raw matcher sees expressions originating outside the recognized literal.

### What worked

`TK_CHECKS=1 node --conditions=ctk-source "$S/scripts/01-plan.mjs"` accepted the exact flag-free spelling. `batch bash "$A/scripts/11-cases.sh" 9` matched Node for the five characters, plain text, emoji, two-byte input, global lastIndex, another pattern and custom exec.

### What didn't work

No failure in these probes.

### What I learned

The first match after a surrogate pair needs a code-unit offset.

### What was tricky to build

Retarget only the builtin edge so fallback reaches the original raw matcher without recursion.

### What warrants a second pair of eyes

Check match register bounds and roots at allocation in `apps/js/runtime/ssr-scan.rtq`.

### What should be done in the future

Count avoided matcher entries on the shared six-render workload.

### Code review instructions

I verified the rewrite to `html_bounds` in `apps/js/src/ssr-scan.ts` and checked the Mid signatures before changing the call. Compare the graph in design-doc/01 with the supported and rejected cases in scripts/.

### Technical details

The scalar search returns a pair of tagged offsets for one code unit or null. The combined integration is under CTK-JS-035.
