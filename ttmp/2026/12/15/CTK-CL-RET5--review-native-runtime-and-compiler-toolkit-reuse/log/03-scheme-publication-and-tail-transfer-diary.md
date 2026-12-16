---
Title: Scheme publication and tail transfer diary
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
Summary: "Measure precise root publication, forwarding and tail transfer with real Scheme programs."
LastUpdated: 2026-12-15T21:53:48.953315224-05:00
WhatFor: ""
WhenToUse: ""
---

# Scheme publication and tail transfer diary


## Step 1 — Observe a real optimized Scheme call before designing counters

I began from `eb52f45` in `/tmp/ctk-cl-ret5-scheme`. The RET5 design asks which mechanisms apply equally to Common Lisp and Scheme. I needed to distinguish a root saved by the compiler from an object that the collector actually relocates. I tested the existing profiler with a small program that allocates a dead pair before a live one, enters a procedure and then reads the live pair.

### Prompt Context

**User request (verbatim)**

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

**Assignment**

Measure the Scheme side of the review and return reproducible scripts, verdicts and findings to the coordinator. Keep the collector and compiler mechanisms reusable. The coordinator handles shared documents and publication.

### What I did

- Read the RET5 guide, the Gate guide and playbook, toolkit documentation, current Scheme heap and engine tests, and Mid's precise root pass.
- Created a dedicated log via `docmgr doc add` and linked `gate/66-scheme.ts`.
- Tested `compiler` with both routes, `keepCollectorsCalled`, `mid.standard`, `profileMid` in block mode and `readProfile`. Checked SSA and Mid before emitting Wasm.

### Why

Profiling basic blocks already works on every target. Adding counters to every save and reload would duplicate that feature. The bounded data area also allows independent measurement of stack usage after optimization.

### What worked

Local Gate `r1` passed on x86-64 tree `dd2da09c3db53ab9`. Both routes returned 42, exported one collection and recorded one call to `collect`. Each ran 29 distinct profiled blocks. `enter` was inlined but the volatile root save and reload both retained the call origin at `probe.scm:3:5`. The reload also identified the pair constructor at `probe.scm:2:35`.

### What didn't work

A file lookup with `sed -n '1,92p' packages/run/src/web.ts` reported `sed: can't read packages/run/src/web.ts: No such file or directory`. The package manifest points to `src/run/web.ts`. The command `ls -lt /home/manuel/.cache/ctk-gate/gated/local-jobs | head -8` found the probe job and then printed `ls: write error: Broken pipe` after the consumer stopped. The Gate request itself passed.

### What I learned

The collector compacts live objects back to the original heap base after copying them to a temporary area. A collection alone does not prove that an object's address changed. Scheme roots are volatile i64 loads and stores in Mid, and frame initialization stores have no call origin.

### What was tricky to build

The profiler places counters immediately after the initial memory size. Scheme may claim more than its initial pages. The probe fixes the minimum equal to the bounded maximum before reserving profiling pages, so the collector never touches the counters.

### What warrants a second pair of eyes

An instrumented block may have a nominal return after a tail transfer. Do not attribute instructions past the transfer to that block's dynamic executions.

### What should be done in the future

Measure real forwarding, merges, call forms and peak root usage. Then test an intentionally stale reference and a held-out shared result.

### Code review instructions

Read `scripts/10-scheme-probe.mjs` with `sources/10-probe-job.txt`. Compare the origins with `keepPreciseRoots` in `packages/mid/src/opt/gcroots.ts` and the copying loop in `apps/scheme/src/heap.ts`.

### Technical details

```sh
docmgr doc add --ticket CTK-CL-RET5 --doc-type log --title 'Scheme publication and tail transfer diary'
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET5--review-native-runtime-and-compiler-toolkit-reuse/gate/66-scheme.ts && CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base eb52f45 --no-supersede --suites cl/scheme-roots
```
