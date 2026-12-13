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

## Step 2 — Preserve the guard and partition literal identities

I extracted the guarded TJS chain into a local arm graph and emitted branches to the original exits.

### Prompt Context

The verbatim request is in Step 1. I interpreted the request for an intern explanation as a requirement to trace a concrete source operation through selection, verification and emission.

### What I did

I linked arm origins to source tests in `apps/js/src/ssr-dispatch.ts` and checked the exit permutation before emission.

### Why

The original guard has already paid the cost of establishing a unique identity. Only the sequence of tests is left to shorten.

### What worked

`TK_CHECKS=1 node --conditions=ctk-source "$E/scripts/01-tree.mjs"` checked five unsorted hits and three misses. `batch bash "$A/scripts/11-cases.sh" 6 7` selected one chain and matched Node on both output lines.

### What didn't work

No failure in these probes.

### What I learned

The unchanged miss edge can lead to a further test. Reordering the pure prefix still preserves it.

### What was tricky to build

Each skipped block needs a single predecessor and private values. An otherwise identical comparison with another consumer cannot disappear.

### What warrants a second pair of eyes

Check signed ordering against tagged image addresses and ensure every leaf tests equality.

### What should be done in the future

Use the full renderer to decide whether branch reduction matters.

### Code review instructions

I linked arm origins to source tests in `apps/js/src/ssr-dispatch.ts` and checked the exit permutation before emission. Compare the graph in design-doc/01 with the supported and rejected cases in scripts/.

### Technical details

The bound is ceil(log2(n)) partitions plus one equality. The fixture printed `1 2 3 4 5 6` and `7 1 7 7`. Integration is recorded under CTK-JS-035.

## Step 3 — Compare native work and publish the study

I integrated `dispatch` with the shared option, reviewed the focused differential and published the intern report in go-go-parc. The policy stays disabled by default.

### Prompt Context

The verbatim request is in Step 1. I interpreted the request for an intern explanation as a requirement to trace a concrete source operation through selection, verification and emission.

### What I did

I compared `apps/js/src/ssr-dispatch.ts` with `whole.ts` and the `dispatch.counts` evidence under CTK-JS-035/sources.

### Why

Using the same six-render input, profile and enumeration policy lets us isolate the effect of selection. Separate process totals also capture changes in allocation and collection.

### What worked

The differential matched Node. The full workload returned `51078 891038458` with 431,377,426 instructions against 432,447,193. `npm run check -w apps/js` passed after integration.

### What didn't work

The improvement was only 0.25% across the process despite the local reduction.

### What I learned

Three chains were selected in the pinned renderer. The self instruction counts isolate the functions where changes occurred.

### What was tricky to build

Only reorder a chain whose intermediate blocks perform pure literal tests on the same checked SSA value. Reject secondary predecessors, carried values and duplicate literals unless the first match is explicitly preserved. The original string guard must still run. It handles equal strings with different storage. Use a balanced comparison plan over stable image identities and compare with existing linear branches.

### What warrants a second pair of eyes

Verify the leaf equality and the guard on dynamic strings.

### What should be done in the future

Keep the simple linear lowering as default given the small process effect.

### Code review instructions

I compared `apps/js/src/ssr-dispatch.ts` with `whole.ts` and the `dispatch.counts` evidence under CTK-JS-035/sources. Compare the graph in design-doc/01 with the supported and rejected cases in scripts/.

### Technical details

Design a4ccc73, implementation fa83cb9, integration 80ca679. Vault commit f534754 under `Projects/2026/12/12`. I verified the remote tree and fast-forwarded the local vault. The compiler commits remain local.

`batch bash "$A/scripts/11-cases.sh" 6 7` exercised the focused cases. A is the CTK-JS-035 ticket path. The two measurement commands were `batch bash ttmp/2026/12/12/CTK-JS-035--enumeration-and-indexed-access/scripts/13-compare.sh base indexed props dispatch output scan` and the same command with `indexed+dispatch+output+scan` alone. The latter used 377,307,951 instructions. See CTK-JS-035 design-doc/02 for the accounting and scope.
