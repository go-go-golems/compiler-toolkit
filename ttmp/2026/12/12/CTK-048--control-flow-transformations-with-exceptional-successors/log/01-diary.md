---
Title: Diary
Ticket: CTK-048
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
LastUpdated: 2026-12-12T15:31:58.194948392-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1 — Define the first experiment

I scoped this follow-up to a design. The user requested execution of CTK-046 only. Implementation and evaluation remain open.

### Prompt Context

**User prompts (verbatim)**

> wich underlying IR (mid?)
>
> Would this benefit other frontends / uses of mid as well? What's your take on the current state of mid, has it grown too complex and too "god-class" where every change in a frontend / backend / other IR somehow also changes mid, thus adding cross concern complexity?

> ok, can you write a vault report about all this investigating about mid and compiler toolkit as a whole, first?

> actually, do 046 first, and then write the vault report, since that's basically the same. Create tickets, and if you have already all the information to write a design document, then do so, but if you think it would benefit to do some of the analysis and other work before, then do that.
>
> commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> Then do 046, writing a detailed document and analysis in the ticket, and when done also write a full vault report about it, then tell me what would be next, reasonably concisely.

> and then stop

**Assistant interpretation** I scoped this follow-up to a design. The user requested execution of CTK-046 only. Implementation and evaluation remain open.

**Inferred user intent** Identify evidence for changing CTK's boundaries before investing in shared abstractions.

### What I did

I checked branch and ticket availability and created the ticket, task, design and log with docmgr. I started from `packages/toolkit/src/frag.ts`.

### Why

Investigate a split around a guarded operation with normal and exceptional exits.

### What worked

The existing source and CTK-JS-030 and 035 studies identify a concrete operation to examine.

### What didn't work

No ticket creation failures. No implementation attempted.

### What I learned

A graph can still be valid SSA after the wrong handler edge is removed.

### What was tricky to build

Keeping the transformation local requires a precise boundary for what the surrounding compiler has already proved.

### What warrants a second pair of eyes

Block arguments and edge updates.

### What should be done in the future

Revisit the proposed experiment after CTK-046.

### Code review instructions

Read design-doc/01 and `packages/toolkit/src/frag.ts`.

### Technical details

No gate, timing or production edits.

### Audit follow-up

The original design is in `9f6f1d5`. After recording the two-revision measurements in `c79c941`, I updated the index and design with CTK-046's findings. Start with the original protected terminator when a valuable operation actually requires a protected split. The implementation task is still open. The initial docmgr doctor check passed.

## Step 2 — Identify the protected successor

I traced THROWING through translate.ts and the pending check in whole.ts. A protected comparison has its own catch_branch before the normal test branch.

### Prompt Context

See Step 1 for the verbatim request. I interpreted this step as part of the dependency audit and publication, with follow-up implementation deferred.

### What I did

I traced THROWING through translate.ts and the pending check in whole.ts. A protected comparison has its own catch_branch before the normal test branch.

### Why

The earlier audit supplied a candidate. I checked the actual code at d1ac52e before implementing it.

### What worked

The existing interfaces expose the needed values without a compatibility layer.

### What didn't work

No implementation commands failed in this step.

### What I learned

The exceptional edge is edge zero. A guard placed before an earlier operation checks its exception could bypass the original handler.

### What was tricky to build

Separate the compiler's structural guarantees from the language and runtime obligations.

### What warrants a second pair of eyes

Implement the protected split after the previous continuation and test both getter and cleanup throws.

### What should be done in the future

Implement the protected split after the previous continuation and test both getter and cleanup throws.

### Code review instructions

Start at design-doc/01 and its evidence from CTK-046.

### Technical details

**User prompt (verbatim)**

> Ok, implement all tickets, make sure to write a vault report when each is done, and commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> And then run benchmarks and give me benchmark results (compared to node)

> remember, no backwards compatibility needed, you can refactor and do all the things you want for a high quality result.

**Assistant interpretation** Implement the four open designs following CTK-046 on the existing combined branch, publish each result and measure React SSR versus Node.

**Inferred user intent** Use concrete compiler changes to evaluate the architecture and the remaining runtime gap.
