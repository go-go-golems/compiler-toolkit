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

## Step 2 — Measure both clients and test the ordinal shortcut

After `eceb02f` I ran the private Mid allocator over the full Scheme examples and over the activation sets of real native Lisp programs. The largest Lisp frames shrank enough to justify trying a shared operation. I also checked whether each binding could simply retain its position in the activation array.

### Prompt Context

See Step 1 for the full request.

### What I did

- In `scripts/31-census.mjs` collected 197 Lisp functions from the four bootstrap modules, all five examples and CL-016's eight workloads. Used the real native linker and counted its array capacity once per linked unit. Compared actual results with the repository controls.
- Compiled the 13 Scheme examples by both routes, exercised emitted WebAssembly and observed every root plan including bootstrap procedures. Each example is a separate module, so counts include copies of shared library procedures.
- Checked the active prefix of every regular successor of a non-service operation. None discarded a host-visible identity.
- Reassigned a binding in transformed bytecode at a different depth after `leave`. The verifier accepted `[], [0], [1,0]`. A fixed position based on the first occurrence of zero collides with identity one.
- Compared the original solver to an alternative recording the next free slot at each site. The latter avoids rescanning every earlier neighbor of an already dense group.

### Why

One slot per identity simplifies assignment, but repeated scopes enlarge a frame. Fixed ordinal placement needs a guaranteed position across all binding sites. The public compiler graph allows verified bytecode replacement, which has weaker invariants than Core declarations.

### What worked

Local scoped Gate runs on trees `fe2073396e1f3c53` and `100197fbf2d88eb9` passed in 13 and 15 seconds. Both placements used 23,960 bytes of root homes per Scheme route versus 32,384 and 32,376 bytes for distinct homes. The reference algorithm reduced Lisp lexical storage from 9,504 to 8,624 bytes. Of 87 arrays, the library's largest would drop from 808 to 672 bytes and the workloads' largest from 640 to 480. The examples showed no reduction. The comparative trial agreed on all assignments and on sequential prefixes of depth 14, 56 and 224. The first is measured, the larger two quadruple depth to distinguish quadratic input volume from cubic neighbor scanning.

### What didn't work

An exploratory path glob in `rg -n 'verifyCore|unique|binding.*twice|duplicate.*binding|already bound' apps/common-lisp/src/world/{core,verify*,binding*}.ts` produced `zsh:1: no matches found: apps/common-lisp/src/world/verify*.ts`. A directory search located `analyze.ts`. `rg -n 'NODE=' .gate.d/lib.ts` returned no lines, so I followed the existing CL-016 timing script for Node options. No Gate check failed.

### What I learned

The real Lisp programs always used consistent ordinals, but a graph editor can reuse an identity at a different depth. On Scheme, 314 of 828 functions in each route used inconsistent ordinals. Both clients need stable homes. The active list is longer than the lexical live list because it includes debugger and cleanup state.

### What was tricky to build

A logical argument passed to the machine is distinct from scratch array capacity. The loader borrows an array without copying it. Measure actual input and output words separately from reserved bytes. The census observed 4,124 Lisp program points sharing just 679 active arrays, so identical arrays can be deduplicated by identity before assigning homes.

### What warrants a second pair of eyes

Review the shifted bytecode and how `inputs.lisp` retains the real arrays, including repeated references. The synthetic prefixes are an asymptotic diagnostic, not a measured application workload.

### What should be done in the future

Use the reserved uu timing CPU to compare distinct assignment, first-fit neighbor enumeration, first-fit with per-site cursors and the ordinal approach. Only a rule sound for verified bytecode can ship.

### Code review instructions

Review `scripts/31-census.mjs` against the link and `32-compare.mjs` against the original `homeWords`. Reproduce the pre-change runs at this commit and the probe at `eceb02f`.

### Technical details

Both local comparisons ran after linking `gate/70-homes.ts`. Logs and outputs are paired by prefix in `sources/`.

```sh
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base eb52f45 --no-supersede --suites cl/stable-homes
```
