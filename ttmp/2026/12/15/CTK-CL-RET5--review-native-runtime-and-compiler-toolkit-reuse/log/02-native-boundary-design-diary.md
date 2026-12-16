---
Title: Native boundary design diary
Ticket: CTK-CL-RET5
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "I traced compiler liveness, call transfers and the native scalar host across Scheme and Common Lisp."
LastUpdated: 2026-12-15T10:32:40.174859215-05:00
WhatFor: "Document design evidence, review and open dependencies."
WhenToUse: "Read before refreshing the guide for implementation."
---

# Native boundary design diary

## Step 1 — Prepare and review the initial guide

I traced compiler liveness, call transfers and the native scalar host across Scheme and Common Lisp. The guide records proposed interfaces separately from the current runtime at aa14f52.

### Prompt Context

**User prompt (verbatim)**

> ok, the goal is to create an industrial-grade lisp compiler. continue following the roadmap and for whatever tickets ahead of you Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
> As you then go trough the tickets and work (in parallel subagents or serially), before you start a ticket, make sure to flesh out the design document in full with all the gained new knowledge, and then start working on them, commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> After each ticket is done,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>
> Do add some "retrospective" tickets in there that are used to assess and refactor and tighten up things and take a step back, to stay in line with building a powerful reusable toolkit, using common lisp as a pressure point to make the thing coherent, elegant, reusable, consistent, around a set of sound core components.
>
> Leverage the fact that we can so easily define IRs and compiler passes and different approaches to be bold and not hesitate to run experiments and try different avenues.
>
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation** Prepare the native retrospective guide, with scoped experiments and criteria for moving a component into shared code.

**Inferred user intent** Use two production compiler clients to justify simplification, and measure the cost of speculative optimizations rather than inferring it from emitted code.

### What I did

- Ran `docmgr doc add --ticket CTK-CL-RET5 --doc-type log --title 'Native boundary design diary'`.
- Compared CL-016's activation proposal with `apps/scheme/src/lower.ts`, the native host, RET2's numeric caller, `tk.std.liveness` and the precise Mid root pass.
- Traced a request's last-use arguments and two small slot assignments. Checked the actual Scheme argument convention, the existing rational list fixture and the earlier pass ablation summary.
- Read the full draft, recorded `sources/design-review.md`, revised the guide and ran `docmgr doc relate` for eight paths.

### Why

A shared i64 transport conceals the difference between untagged integers, stable heap identities and moving references. Correct publication depends on the location of a collection relative to the call.

### What worked

The existing toolkit supplies the general liveness solver with separate queries for values before and across an operation. Mid also contains a specific candidate for sharing the assignment of stable root slots.

### What didn't work

The initial source lookup assumed there was a dedicated liveness test file.

```text
ls packages/toolkit/test/*live*
zsh:1: no matches found: packages/toolkit/test/*live*
cat packages/toolkit/test/liveness.test.ts | head -87
cat: packages/toolkit/test/liveness.test.ts: No such file or directory
```

`rg -n 'tk.std.liveness' packages/toolkit/test` located the relevant cases in `blocks.test.ts` and `types.test.ts`. The first draft also described one counter update where the Scheme fixture performs two. I corrected it in the review.

While copying the first request into the diary, the downstream sed exited at the closing line before the producer had finished writing.

```text
sed -n '/^### Prompt Context/,/^>  Commit and push/p' ttmp/2026/12/15/CTK-CL-012--common-lisp-macro-expansion-and-compilation-phases/log/01*.md | sed '/^>  Commit and push/q' >> ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/log/02-native-boundary-design-diary.md
sed: couldn't flush stdout: Broken pipe
```

I compared both prompt blocks with `diff -u` using a single sed range and quit per file. The blocks matched completely.

### What I learned

The solver excludes last-use operands from the set spanning an operation. Even when every operation saves at most two references, a triangle of conflicts requires three stable slots.

### What was tricky to build

An edge can consume a value as an operand while its destination uses a distinct block parameter. The guide distinguishes the required request snapshot from the values live on continuation entry. It also keeps active cleanup and host roots visible across re-entry.

### What warrants a second pair of eyes

Check whether CL-016 retains stable slots and an accessible bounded memory operation. Confirm the actual publication sequence, code-pool release and transfer handling before proposing shared code.

### What should be done in the future

Refresh the site and transport description against the completed implementation. Repeat the native workloads on both hosts through Gate. Measure timing on uu and record negative results.

### Code review instructions

Read `sources/design-review.md` and compare the request example against `packages/toolkit/src/std/liveness.ts`. Verify `homeWords` in `packages/mid/src/opt/gcroots.ts`. Run `docmgr doctor --ticket CTK-CL-RET5 --stale-after 30`.

### Technical details

The design uses the existing `coverage: 'all'` query and separates captures, outbound operands, return values and control records. The examples are source traces. The only historical size figures come from RET2. No implementation or code test was performed in this step.
