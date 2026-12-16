---
Title: Stable home placement investigation diary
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
Summary: Measure the storage constraints of Scheme roots and Lisp activations before extracting a common operation.
LastUpdated: 2026-12-15T21:54:03.030610767-05:00
WhatFor: "Choose storage for simultaneously active values in two compilers."
WhenToUse: "Reviewing spill layout or GC root placement."
---

# Stable home placement investigation diary


## Step 1 — Observe the actual placement inputs

The baseline is `eb52f45` on `ctk-cl/ret5-homes`. I inspected the existing placement and live-state code before changing production sources. The local Gate probe observed the actual Scheme root groups and a complete Lisp function layout before the call into the linking service.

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

**Assistant interpretation.** Evaluate whether Lisp activation storage and Scheme root storage should share Mid's stable assignment.

**Inferred user intent.** Keep a small, measured, composable core while improving the industrial compiler. I own the placement experiment in the review. The coordinator owns the final checkpoint and publication.

### What I did

- Read the revised design and followed `keepPreciseRoots`, `nativeFlow`, `frameLayout` and the call to `Native.compile`.
- Created this diary with `docmgr doc add --ticket CTK-CL-RET5 --doc-type log --title 'Stable home placement investigation diary' --summary 'Measure the storage constraints of Scheme roots and Lisp activations before extracting a common operation.'`
- Added `scripts/30-observe.mjs`, `scripts/30-probe.mjs` and `gate/70-homes.ts`. Applied a process-local loader observation to the Scheme compiler in a fresh process. Used the toolkit stage instrument for Lisp.

### Why

Counting emitted reloads misses values whose redundant saves disappear. Counting syntactic lexical uses misses bindings a debugger still observes. Inspect actual pre-elimination Scheme groups and the verified Lisp active sets.

### What worked

Local Gate `r1` passed the one x64 check on tree `663f2917b63809a4` in four seconds. In Scheme, `proc32` had 20 groups and nine assigned identities. Lisp function zero had 17 program points, three identities and four distinct active arrays. The link received the same frame width that the stage reported. See `sources/30-probe-output.txt`.

### What didn't work

No check failed. During navigation `cat apps/scheme/test/examples.test.ts` reported `cat: apps/scheme/test/examples.test.ts: No such file or directory`. `rg -n 'function stage|result:|\\.result =' packages/toolkit/src/{instrument,graph}*.ts` and `ls .gate.d/*local* 2>/dev/null` reported `zsh:1: no matches found: packages/toolkit/src/graph*.ts` and `zsh:1: no matches found: .gate.d/*local*`. I enumerated the actual directories instead. The example checks live in `scheme.test.ts`, `data.test.ts` and `numbers.test.ts`.

### What I learned

Lisp extends the active array on entry and restores an earlier array on scope exit. Identical array references therefore represent repeated constraints. Try ordinal positions as the simplest alternative alongside first-fit coloring. A binding reused at a different position would invalidate the ordinal approach.

### What was tricky to build

The Scheme pass has no public interface for its pre-elimination plans. I used the synchronous source-loader hook from CTK-046 to record the plans at the reservation call. The probe runs through the same named Gate suite as the later experiment.

### What warrants a second pair of eyes

Confirm that instrumentation leaves both assignment and reservation unchanged. The results concern local identity, not an equality relation across workers.

### What should be done in the future

Measure all Scheme examples on both routes, Lisp library sources, examples and the CL-016 workload. Compare total pairs, repeated groups, frame widths and transfer bytes. Try a collision in a verified layout.

### Code review instructions

Read the injection site in `30-observe.mjs` beside `packages/mid/src/opt/gcroots.ts`. Compare the `sites` stage with the actual linker argument in `30-probe.mjs`.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/gate/70-homes.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base eb52f45 --no-supersede --suites cl/stable-homes
```
