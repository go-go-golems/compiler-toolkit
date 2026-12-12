---
Title: Diary
Ticket: CTK-049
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
LastUpdated: 2026-12-12T15:32:05.146949345-05:00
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

I checked branch and ticket availability and created the ticket, task, design and log with docmgr. I started from `apps/js/src/maps.ts`.

### Why

Compare a returning slow path and a terminal bailout in two concrete transformations.

### What worked

The existing source and CTK-JS-030 and 035 studies identify a concrete operation to examine.

### What didn't work

No ticket creation failures. No implementation attempted.

### What I learned

A returning getter changes which facts survive on a continuing path.

### What was tricky to build

Keeping the transformation local requires a precise boundary for what the surrounding compiler has already proved.

### What warrants a second pair of eyes

State invalidation and joins.

### What should be done in the future

Revisit the proposed experiment after CTK-046.

### Code review instructions

Read design-doc/01 and `apps/js/src/maps.ts`.

### Technical details

No gate, timing or production edits.

### Audit follow-up

The original design is in `9f6f1d5`. After recording the two-revision measurements in `c79c941`, I updated the index and design with CTK-046's findings. Use the existing excluded keyed load as the negative case before changing any effect contract. The implementation task is still open. The initial docmgr doctor check passed.

## Step 2 — Locate the last safe choice of miss behavior

I compared the ordering in speculateWhole with maps.ts, ssr-indexed.ts and the output append helper.

### Prompt Context

See Step 1 for the verbatim request. I interpreted this step as part of the dependency audit and publication, with follow-up implementation deferred.

### What I did

I compared the ordering in speculateWhole with maps.ts, ssr-indexed.ts and the output append helper.

### Why

The earlier audit supplied a candidate. I checked the actual code at d1ac52e before implementing it.

### What worked

The existing interfaces expose the needed values without a compatibility layer.

### What didn't work

No implementation commands failed in this step.

### What I learned

A returning getter cannot replace a terminal miss after load elimination. The append helper is selected at an indirect call table and has to preserve a returning effect.

### What was tricky to build

Separate the compiler's structural guarantees from the language and runtime obligations.

### What warrants a second pair of eyes

Give projection and load elimination one effect decision. Test aliasing, a terminal exit and array append.

### What should be done in the future

Give projection and load elimination one effect decision. Test aliasing, a terminal exit and array append.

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

## Step 3 — Tie returning replacements to the heap analysis

After the protected split at `b59c9c7`, I made the TJS heap analysis and the lowering query the same keyed bailout operand. Two local selectors now check the heap effect before they introduce a returning helper.

### Prompt Context

See Step 1 for the verbatim request. I interpreted this step as part of the dependency audit and publication, with follow-up implementation deferred.

### What I did

I implemented keyedBailout and allowsReturningCall in maps.ts, used them in whole.ts and both local projections, then exercised four join graphs and a native fixture with a getter, an unrelated object, a plain field, a packed append and a setter.

### Why

Keep a terminal miss terminal where the original graph used it. Replacing that miss with arbitrary JS after a load was removed is unsound. The existing kill classification is the relevant precondition for a returning helper.

### What worked

`batch bash "$J/scripts/02-test.sh" apps/js/test/map-effects.test.ts` passed all four cases. One of two loads was removed on the direct and bailout paths, neither on getter and append. `batch env TMPDIR="$(realpath "$J/scripts/work")" TK_CHECKS=1 node --conditions=ctk-source --stack-size=4000 "$E/scripts/01-miss.ts" > "$E/sources/miss.txt"` matched Node with one indexed and one output selection. The consolidated switch program passed in the preceding run.

### What didn't work

`batch bash "$J/scripts/02-test.sh" apps/js/test/map-effects.test.ts apps/js/test/guarded-strings.test.ts` initially passed four of five and reported `TypeError: function join has no block 'resume'` at inline.ts:61. I had given the synthetic state a name without its target. Added a block with tagged arguments and a generic keyed call, then reran only the new graph file.

### What I learned

An unrelated receiver also loses the field fact when a getter returns. It can mutate any captured object. The shared helper predicate checks only that heap facts were already discarded.

### What was tricky to build

The continuation for a bailout is named by an attribute. Ordinary edge traversal cannot see it. The simplifier follows these edges separately.

### What warrants a second pair of eyes

Check ordering and exceptions separately. The output helper changes a table entry after TJS and still goes through a call. The dataflow predicate does not imply purity or non-allocation.

### What should be done in the future

Keep conservative invalidation until a measured consumer supplies stronger guarantees.

### Code review instructions

Compare map-effects.test.ts with sources/miss.txt and the code in ssr-indexed.ts.

### Technical details

See Step 2 for the implementation request and the refactoring guidance.

## Step 4 — Compare terminal and returning paths, including indirect append

The implementation checkpoint is `0b9cfe0` and the corresponding vault report is `b3f8bfe`. I completed design-doc/02 using the evidence in this ticket.

### Prompt Context

See Step 1 for the verbatim request. I interpreted this step as part of the dependency audit and publication, with follow-up implementation deferred.

### What I did

Changed the synthetic append from a named runtime call to call_js with the actual callee, receiver and argument order from whole.ts. The native fixture exercises both packed and setter behavior.

### Why

Each design needs its own measurable or behavioral outcome. Only a measured active path should be credited with reducing renderer time.

### What worked

`batch bash "$J/scripts/02-test.sh" apps/js/test/map-effects.test.ts` passed 4/4 again with the indirect append. The consumed field remains twice on the returning paths and once on the other two. The complete article body was compared with the vault copy. The task and ticket were closed and the doctor check passed.

### What didn't work

No failures during the documentation and closure step.

### What I learned

Changed the synthetic append from a named runtime call to call_js with the actual callee, receiver and argument order from whole.ts. The native fixture exercises both packed and setter behavior.

### What was tricky to build

The two timing requests share the common compiler code. They cannot attribute an individual speed change to this ticket.

### What warrants a second pair of eyes

Review the domain limitations at the end of design-doc/02 before reusing this transformation.

### What should be done in the future

No more changes are required for this ticket. The comparison is filed in CTK-JS-040.

### Code review instructions

Review `0b9cfe0` with `Projects/2026/12/12/PROJECT REPORT - CTK-049 - Which heap facts survive a returning miss.md` in go-go-parc.

### Technical details

See Step 2 for the implementation request and the refactoring guidance.
