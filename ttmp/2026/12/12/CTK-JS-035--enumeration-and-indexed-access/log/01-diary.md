---
Title: Diary
Ticket: CTK-JS-035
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
LastUpdated: 2026-12-12T13:51:53.925390872-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1 — Choose the boundary for indexed

I created the five tickets and wrote their designs first. The key question is whether a small project-local graph can make a useful semantic restriction explicit before lowering loses it.

### Prompt Context
**User prompts (verbatim)**

ok, create the tickets, their design docs, then work on them, write reports when done, and then when all done give me an overview here. commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill) as usual (agents too)

and design doc writing / although they probably don't need to be all that written out in full detail, but still pretty good so we can retrace your analysis later on

explain the IR design and all that and stuff, a bit, for the intern

**Assistant interpretation** Build, evaluate and publish each of the five approaches. Have agents document their own investigations.

**Inferred user intent** Identify which local abstractions help an engineer reason about correctness and performance.

### What I did
Read the previous comparison at c11e22a, the pinned program, cost tables and apps/js/runtime/keys.rtq ForInNext, runtime/objects.rtq GetProperty, src/whole.ts get_keyed. Created the study with docmgr.

### Why
The 030 edges table charges 13,542 JSGetKeyed calls to pushStartGenericElement and 12,024 to exports.createElement. The competing solution is the existing generic read. Check fallback under deletion, a getter and a changed prototype.

### What worked
The previous ticket left the profile, native host inputs and six-render Node oracle available. The compiler already supports a separate enumeration pass.

### What didn't work
No setup failure.

### What I learned
The precise extraction boundary is `ForInNext(o,i,keys) → key; JSGetKeyed(o,key) → value`.

### What was tricky to build
The position is a candidate descriptor number. Re-read the current map at the read. Require a matching descriptor name and an own data field. Use the existing representation-aware field loader. Hidden names, inherited names, numeric keys and deleted or redefined properties can break the correspondence. Fall back to one ordinary keyed read on every miss. Never move the read across a call.

### What warrants a second pair of eyes
Review the preservation of effects, metadata and the generic path. Distinguish static recognition from a dynamic hit.

### What should be done in the future
Implement the region, run the focused comparison and review the generated cost.

### Code review instructions
Begin with design-doc/01 and inspect the cited code. Runtime and compiler integration are coordinated in the same worktree.

### Technical details
The baseline policy is `ssrEnumeration: 'separate'`. Heavy jobs are serialized through batch.

## Step 2 — Compare native work and publish the study

I integrated `indexed` with the shared option, reviewed the focused differential and published the intern report in go-go-parc. The policy stays disabled by default.

### Prompt Context

The verbatim request is in Step 1. I interpreted the request for an intern explanation as a requirement to trace a concrete source operation through selection, verification and emission.

### What I did

I compared `apps/js/src/ssr-indexed.ts` with `whole.ts` and the `indexed.counts` evidence under CTK-JS-035/sources.

### Why

Using the same six-render input, profile and enumeration policy lets us isolate the effect of selection. Separate process totals also capture changes in allocation and collection.

### What worked

The differential matched Node. The full workload returned `51078 891038458` with 429,905,960 instructions against 432,447,193. `npm run check -w apps/js` passed after integration.

### What didn't work

While generating the harness with `python3 - "$A" "$D" <<'PY'`, nested delimiters ended the input early with `zsh:42: parse error near 'done'`. I used sed and a separate END delimiter. `batch bash "$A/scripts/13-compare.sh" base indexed props output scan` reported `aborted before dispatch`. I retried with the literal ticket path and included dispatch. Both the isolated series and the combined invocation completed.

### What I learned

The pass selected 14 static reads. During six renders `exports.createElement` made 10,824 calls to `SSRGetEnumerated` and the same number to `LoadField` through it. Its remaining ordinary keyed calls numbered 1,200. The dynamic calls through the specialized helper all reached the field loader. This is a property of the measured workload. The mutation and inherited-property cases deliberately require the fallback.

### What was tricky to build

The position is a candidate descriptor number. Re-read the current map at the read. Require a matching descriptor name and an own data field. Use the existing representation-aware field loader. Hidden names, inherited names, numeric keys and deleted or redefined properties can break the correspondence. Fall back to one ordinary keyed read on every miss. Never move the read across a call.

### What warrants a second pair of eyes

Check the descriptor after a mutation between enumeration and access.

### What should be done in the future

Retain speculative bailout behavior before attempting the next keyed site.

### Code review instructions

I compared `apps/js/src/ssr-indexed.ts` with `whole.ts` and the `indexed.counts` evidence under CTK-JS-035/sources. Compare the graph in design-doc/01 with the supported and rejected cases in scripts/.

### Technical details

Design a4ccc73, implementation 79f702d, integration 80ca679. Vault commit 113b865 under `Projects/2026/12/12`. I verified the remote tree and fast-forwarded the local vault. The compiler commits remain local.

`batch bash "$A/scripts/11-cases.sh" 5 8` exercised the focused cases. A is the CTK-JS-035 ticket path. The two measurement commands were `batch bash ttmp/2026/12/12/CTK-JS-035--enumeration-and-indexed-access/scripts/13-compare.sh base indexed props dispatch output scan` and the same command with `indexed+dispatch+output+scan` alone. The latter used 377,307,951 instructions. See CTK-JS-035 design-doc/02 for the accounting and scope.
