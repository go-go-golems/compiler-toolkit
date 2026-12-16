---
Title: Expansion observations and cross-client stages diary
Ticket: CTK-CL-RET3
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "I measured cached stages in two compiler clients and compared compiler macro attempts with accepted rewrites."
LastUpdated: 2026-12-15T10:51:22.442555522-05:00
WhatFor: "Record the experimental controls, commands and measured observations."
WhenToUse: "Read with the initial and revised Gate logs."
---

# Expansion observations and cross-client stages diary

## Step 1 — Compare demand and macro observation in both clients

I measured cached stages in two compiler clients and compared compiler macro attempts with accepted rewrites. The new driver uses public graph, session and language hooks. It requires no production API changes.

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

**Assistant interpretation** Reproduce the shared stage protocol on both compiler graphs. Identify what observer silence means for an optimizing macro with visible side effects.

**Inferred user intent** Ground toolkit reuse decisions in real clients. Ensure inspection cannot accidentally run the Lisp compiler again.

**Commit (code)** `8e927df` — test(CTK-CL-RET3): compare Lisp and Scheme stage demand and compiler macro effects

### What I did

- Read the revised RET3 guide from `b33701b`. Followed `Session.process` through `Expansion.expand`, `Machine.run` and `Backend.compile`. Followed `apps/scheme/src/nanopass/pipeline.ts` from `forms` to `expanded`, the direct lowering and the checked lowering.
- Ran `docmgr doc add --ticket CTK-CL-RET3 --doc-type log --title 'Expansion observations and cross-client stages diary'` and `docmgr doc add --ticket CTK-CL-RET3 --doc-type reference --title 'Observing expansion and demand across two compiler clients'`.
- Added `scripts/02-stages.mjs` and `gate/89-stages.ts`. Used both compiler packages as workspace imports. Read counters before and after `stages().describe()`, queried identity on repeated reads, and invalidated passive producers. Exercised syntax-rules and MAKE-SYMBOL under name collisions.
- Measured a real Lisp backend extension with a producer demanding both Core and Bytecode, the macroexpand hook, a special incremented by the compiler macro and separate counters for evaluating an argument and calling the runtime function.
- Linked by filename with `npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET3--review-lisp-expansion-control-and-toolkit-boundaries/gate/89-stages.ts`. Ran `npm run -s gate -- test --here --base f42eef7 --no-supersede --suites cl/stages` in tmux and removed only `npm run -s gate -- unlink 89-stages.local.ts` after each request. Copied each job log to `sources/` and preserved both verdicts.
- After the first pass, replaced an overly restrictive assertion of structural bytecode equality with source binding identity and unchanged consumer checks. Added an exact count for the initial backend call. Repeated the suite and compared the two output streams after the four Gate preamble lines with `diff -u`. They agreed.
- Wrote [the comparison report](../reference/01-observing-expansion-and-demand-across-two-compiler-clients.md), linked the measured sources and the compiler entry points via `docmgr doc relate`, and checked the ticket with `docmgr doctor --ticket CTK-CL-RET3 --stale-after 30`.

### Why

The low-level constructor receives a reader occurrence. A full live expansion requires the session's macro runtime. `Machine.run` demands bytecode before invoking an installed backend, which lets us verify nested consumer requests there, while the low-level graph independently measures cold stage demand. Explicitly invalidating a graph containing a user macro could replay its side effects, so invalidation uses passive programs.

### What worked

Local x64 Gate jobs `a7f34e-j2` and `9427b4-j2` both passed. The final trial included two observed and two unobserved live sessions across ordinary and stress collection. Each linked six forms, executed five compiler macro attempts, four calls to TICK and four calls to TWICE. The two observed sessions each produced two compiler macro events. Both Scheme routes returned 42 after the initial expansion and its reload. Neither description nor repeated requests increased producer counts.

### What didn't work

The first check for the coordinator's pending configuration predated its creation.

```text
cat ttmp/2026/12/15/CTK-CL-RET3--review-lisp-expansion-control-and-toolkit-boundaries/gate/88*.ts
zsh:1: no matches found: ttmp/2026/12/15/CTK-CL-RET3--review-lisp-expansion-control-and-toolkit-boundaries/gate/88*.ts
```

The file was available on the subsequent read. My first tmux invocation inside the sandbox returned the following diagnostic.

```text
tmux new-session -d -s cl-ret3-stages-a 'npm run -s gate -- test --here --base f42eef7 --no-supersede --suites cl/stages > ttmp/2026/12/15/CTK-CL-RET3--review-lisp-expansion-control-and-toolkit-boundaries/sources/stages-gate-a.txt 2>&1'
error connecting to /tmp/tmux-1000/default (Operation not permitted)
```

Reran the same command with approved tmux access. No application assertions failed. The negative result is that `Session.observe` by itself cannot distinguish an attempted decline from NOTINLINE suppression.

### What I learned

The language's existing `*MACROEXPAND-HOOK*` supplies attempted call counts for this compiler macro when identified by function identity. The session observer supplies source events for successful expansions. Stage counts alone cannot measure attempts.

### What was tricky to build

A compiler macro can be invoked before the graph exists at top level, or inside resolution for nested syntax. Measuring the protected special and hook counters at backend entry and again on return separates expansion effects from user execution. A backend callback runs inside the active session, so inspecting existing cells avoids recursive submission.

### What warrants a second pair of eyes

Check that future changes preserve the observer's accepted-rewrite contract and the distinction between a suppressed compiler macro and a declined call. Check the independent lifetime cases in the coordinator's ownership experiment.

### What should be done in the future

Repeat this same named suite after ownership changes and include the reached application and Workbench checks at the coordinator's checkpoint. No additional production interface is justified by these observations.

### Code review instructions

Read `scripts/02-stages.mjs` alongside `packages/toolkit/src/stages.ts`, `apps/common-lisp/src/world/expand.ts` and `apps/scheme/src/expand.ts`. Compare `sources/stages-b.txt` to the focused Gate verdict in `sources/stages-gate-b.txt`.

### Technical details

The final tree ID was `e5e4a275cb2f14f1` at `ef1c9da` plus the ticket changes. `OBSERVE.counts` gives attempts, matching hook calls, argument evaluations and runtime calls in that order. The output is a semantic and producer count measurement. It contains no performance estimate.
