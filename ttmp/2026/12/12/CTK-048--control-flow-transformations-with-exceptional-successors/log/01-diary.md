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

## Step 3 — Keep exception transfer with the original comparison

JS-040 commit `95fa49b` introduced a local branch. I used the same mechanism for a protected test with a separate boolean continuation, after checking the exact graph emitted by the translator.

### Prompt Context

See Step 1 for the verbatim request. I interpreted this step as part of the dependency audit and publication, with follow-up implementation deferred.

### What I did

`batch node --conditions=ctk-source "$H/scripts/01-protected.ts" > "$H/sources/protected.txt"` showed the comparison, its catch terminator and the one-operation normal successor. I added normalTest and moved the actual terminator with its test.

### Why

A preceding protected getter already has a terminator. Splitting a second time inside that getter would risk losing the handler. The accepted shape proves it is safe to start after the normal edge instead.

### What worked

`batch bash "$J/scripts/02-test.sh" apps/js/test/guarded-strings.test.ts` passed both native Node differentials with toolkit checks. The two programs took 44.1 and 41.6 seconds on this run, so I combined their source into one program for subsequent checks.

### What didn't work

No failed protected checks. A scratch directory lookup `ls -l "$J"/scripts/work/ctk-costs*/` reported `no matches found` after the collector removed its working files as designed.

### What I learned

Normal edges have no arguments in this shape. Exceptional edges and their arguments can remain untouched. Strict equality on evaluated values permits the fast path to omit a throwing call.

### What was tricky to build

The branch consuming the predicate can be in a different block. Require that continuation to be private and empty apart from its branch. Reject prior effects sharing a protected terminator.

### What warrants a second pair of eyes

Review state at the two getter exits, the noncanonical subject and a finally that supersedes either result.

### What should be done in the future

Recheck the consolidated fixture at integration. No broader change to inlining or numeric narrowing.

### Code review instructions

Read sources/protected.txt with normalTest and guardLiteralChains. Both are application functions.

### Technical details

See Step 2 for the implementation request and the refactoring guidance.

## Step 4 — Record the protected and ordinary graph distinction

The implementation checkpoint is `b59c9c7` and the corresponding vault report is `38b77cb`. I completed design-doc/02 using the evidence in this ticket.

### Prompt Context

See Step 1 for the verbatim request. I interpreted this step as part of the dependency audit and publication, with follow-up implementation deferred.

### What I did

Compared the real protected fixture with the renderer. The renderer head begins in b1205 with a normal branch. The protected path is demonstrated by an independent native case.

### Why

Each design needs its own measurable or behavioral outcome. Only a measured active path should be credited with reducing renderer time.

### What worked

The combined guard fixture passed with toolkit checks in the integrated run of the two JS files. Its two selected chains include a protected and an unprotected chain. The complete article body was compared with the vault copy. The task and ticket were closed and the doctor check passed.

### What didn't work

No failures during the documentation and closure step.

### What I learned

Compared the real protected fixture with the renderer. The renderer head begins in b1205 with a normal branch. The protected path is demonstrated by an independent native case.

### What was tricky to build

The two timing requests share the common compiler code. They cannot attribute an individual speed change to this ticket.

### What warrants a second pair of eyes

Review the domain limitations at the end of design-doc/02 before reusing this transformation.

### What should be done in the future

No more changes are required for this ticket. The comparison is filed in CTK-JS-040.

### Code review instructions

Review `b59c9c7` with `Projects/2026/12/12/PROJECT REPORT - CTK-048 - Splitting a protected comparison while preserving its handler.md` in go-go-parc.

### Technical details

See Step 2 for the implementation request and the refactoring guidance.
