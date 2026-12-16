---
Title: Collector diary
Ticket: CTK-CL-RET4
Status: active
Topics:
    - frontend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/gate/51-graphs.ts
      Note: Gate registration
    - Path: repo://ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/scripts/10-graphs.mjs
      Note: Shared graph observations
    - Path: repo://ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/sources/10-probe.txt
      Note: Known-cycle control
ExternalSources: []
Summary: Measure shared graph observations across Common Lisp and Scheme collectors.
LastUpdated: 2026-12-15T20:08:35.188625287-05:00
WhatFor: ""
WhenToUse: ""
---

# Collector diary

## Step 1 — Locate the two observation boundaries

I started on branch `ctk-cl/ret4-graphs` from `84ba92f12a12c16b67eea4a04eead18f104a5d30`. This branch owns experiment A of the [RET4 design](../design-doc/01-reviewing-object-layouts-and-library-boundaries-across-compiler-clients.md). A correct result needs to distinguish which paths survived, whether they still alias and when collection happened.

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

**Assistant interpretation** Run the two collectors against a shared oracle and determine the useful boundary of reuse.

**Inferred user intent** Exercise the same behavior across compiler clients before factoring out representation-specific code.

### What I did

I checked `git status --short --branch`, `git rev-parse HEAD`, both existing heap tests, the two collectors, CL primitive registration, Scheme lowering and host imports. I read the toolkit README, manual, design and API checklist and Gate's user guide chapters 1 and 8 and feature test playbook. `docmgr doc add --help` confirmed the log document command before creating this diary.

### Why

One graph can have multiple paths to a vertex. A count of reachable vertices cannot detect mistaken aliases. A collection during construction can leave accidental local roots live. Both cases require a check at the precise boundary where only selected roots remain reachable.

### What worked

`node -v` reported v24.18.0, `npm -v` reported 11.16.0 and `tmux -V` reported 3.4. `npm install --offline --ignore-scripts` added 40 packages with no tracked changes. The existing `(ctk observe)` extension supports synchronous observations and the Scheme heap exports three counters.

### What didn't work

`ls -d node_modules*` reported `zsh:1: no matches found: node_modules*`. The offline install supplied the missing workspace links.

### What I learned

CL `Heap.alive` checks current membership without collecting. The Scheme heap exports cumulative collection and reclaimed-byte counts, while `__copied` is only the payload plus headers at the latest collection. The `main` function resets those counters. Scheme's `pollHeap` runs at each procedure entry with a nonempty heap under stress.

### What was tricky to build

The existing `app.instantiate()` uses the Mid interpreter. For a compiled fixture I will request the Scheme compiler's Wasm output and probe a small `%observe` import, mirroring the identity result from the standard host. The callback can read the module's counters without retaining pointers across moves. The existing application heap tests still cover its standard host.

### What warrants a second pair of eyes

The callback must not accidentally collect, publish another root, or preserve a stale address. The selected-root container must be the only route into the graph at the first collection after construction.

### What should be done in the future

Run the minimal cycle before compiling the full graph fixture. Test one missing edge independently of the exhaustive generator.

### Code review instructions

Start with `apps/scheme/src/heap.ts` at `pollHeap`, `forward` and `collect`. Compare `apps/common-lisp/src/world/heap.ts` at `roots`, `compact` and `alive`. The graph domain is defined in the last third of `apps/common-lisp/test/heap.test.ts`.

### Technical details

Three vertices have nine possible directed edges including self-loops. The eight possible root sets yield 4,096 cases. Two expansions of the three-bit root mask find every vertex because any shortest simple path has at most two edges.

## Step 2 — Verify an observation inside a suspended caller

Both paths preserved the two-vertex cycle and kept distinct indices distinct. A single entry to `suspend` increased `__collections` from 27 to 28 on both Wasm programs. CL retained two vectors occupying eight words above its initialized world, rejected the disconnected self-loop and returned to the original count once I released the root.

### Prompt Context

**User prompt** See step 1.

**Assistant interpretation** Check a known cycle and the profiling hook before scaling the study.

**Inferred user intent** Eliminate any dependence on an assumed compiler operation or unreliable collector counters.

### What I did

I linked `gate/51-graphs.ts` with `npm run -s gate -- link ttmp/2026/12/15/CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/gate/51-graphs.ts`. I used the compiler's direct and checked stages and compiled each to a Wasm module, then installed a `%observe` import which echoes its argument and samples three exported counters. The CL test gets the actual EQ primitive from the registered procedures for a World.

### Why

An observed count after `main` would include collections during the vector constructors. The script checks the two markers occur in the intended order. The first marker follows the return of `build`, and the second precedes the first graph read.

### What worked

The elevated plan selected `cl/ret4-graphs` on x64 and arm64. In `ret4-graphs-probe` I ran the following command, the local Gate command for subsequent entries.

```sh
CTK_THIRD_PARTY=/home/manuel/code/wesen/go-go-golems/_third_party npm run -s gate -- test --here --base 84ba92f --no-supersede --suites cl/ret4-graphs
```

The narrowed x64 Gate test passed on tree `2a648e49bc2e66e9`, local request `r1`, job `d7d41e-j2`. The [probe results](../sources/10-probe.txt) retain the application output.

### What didn't work

- `npm run -s gate -- plan test --base 84ba92f --suites cl/ret4-graphs` reported `gate: Command failed: git -C /tmp/ctk-cl-ret4-graphs add -A`, `error: unable to create temporary file: Read-only file system` and `fatal: updating files failed`. The linked worktree uses the parent repository's Git directory. The same plan succeeded with escalation.
- `tmux capture-pane -pt ret4-graphs-probe -S -100` returned `error connecting to /tmp/tmux-1000/default (Operation not permitted)`. Elevated capture succeeded.
- The Gate guide's jobs path did not contain this local run. `tools/gate/src/here.ts` uses `gated/local-jobs`. In checking the job code `rg -n 'running|logs|log' tools/gate/src/{here,executor}.ts` reported `rg: tools/gate/src/executor.ts: No such file or directory (os error 2)`. `rg -n 'output|max|bytes|tail' tools/gate/src/{log,hostd}.ts` reported `rg: tools/gate/src/log.ts: No such file or directory (os error 2)`. The other two matched files supplied the directory and remote log length limit.

### What I learned

The probe's copied count was 120 bytes, the sum of two 40-byte vertex vectors and the 40-byte root container. The cumulative reclaimed count was already 248 bytes and did not change across the interval. Dead construction temporaries can disappear before the helper. This makes the separate bounded reclamation experiment necessary.

### What was tricky to build

The import runs while `main` is active. A synchronous call to a Wasm counter export returned an ordinary number without running another Scheme procedure. Each marker is an immediate integer, so the host holds no Scheme pointers.

### What warrants a second pair of eyes

Counting a retained root container as a vertex would give a false discrepancy between CL and Scheme live storage. Keep its cost separate.

### What should be done in the future

Extend the probe in place with the full matrix. Verify a deliberately removed edge fails.

### Code review instructions

Check `scripts/10-graphs.mjs` at this checkpoint alongside the first two records in `sources/10-probe.txt`. Run the local Gate command with the ticket suite linked.

### Technical details

The selected graph has rows 4, 2 and 1 with root mask 1. Its reachable mask is 5. CL uses three fields plus one header per vertex. Scheme includes a payload length in each vector and a separate three-element selected-root vector.
