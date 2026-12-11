---
Title: Track 1 build diary
Ticket: CTK-JS-018
Status: active
Topics:
    - compiler
    - javascript
    - performance
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The Track 1 build agent's diary for CTK-JS-018: R1 (map checks, constant-offset fields), R2 (maps.ts), R2c (hoisting), R3 (map dispatch); each phase, its failures, counts and commits."
LastUpdated: 2026-12-11T14:51:30.156924813-05:00
WhatFor: ""
WhenToUse: ""
---

# Track 1 build diary

The Track 1 build agent's diary. Worktree `compiler-toolkit-wt/js-018t1`, branch `ctk-js-018/track-1`, from 9762d61.
Entries oldest first. Never invented output: every listing below is pasted from a run.

## Step 0 — the request (abridged)

The coordinator's brief, 2026-12-11: build Track 1 of CTK-JS-018 (design-doc/01 phases 1.1–1.8: R1 map checks with
constant-offset fields, R2 load elimination `maps.ts`, R2c hoisting with loop-entry states, R3 map-dispatched calls) end
to end, up to an opened pull request; Track 2 (R4, R5) is built by another agent in parallel. Decisions (the user,
2026-12-11): Q3 "Bail out" (speculative code never rejoins after a generic call; untrained call targets, unseen maps at a
dispatch and the slow paths of known calls and keyed accesses bail out for the rest of the invocation); every other
recommendation stands (Q1 additive profile fields, Q2 prototype maps + mutable bit + no compiled prototype writes, Q4
hoisting not peeling, Q7 R1d, Q8, Q9 no maps in the image, Q10). Rules: no compatibility shims (old IC paths the design
retires are deleted, every break listed); tests focused on the work; laptop callgrind counts per phase; no gate requests
until one narrowed x86-64 checkpoint at the end; uu kernel timing before and after; merge origin/main once it has #66.
Don't edit the ticket's tasks/changelog/index; keep `whole.ts` edits clear of Track 2's (`closure_is` lowering, one line
each in speculateWhole and compileWhole, `retype.ts`, code beside `simplify`).

## Step 1 — reading, and the counts before

Read AGENTS.md, apps/js/README.md, the design doc (all of it), the design diary, the ticket's scripts, and the code the
design changes: `whole.ts` (all), `ics.ts` (all), `tjs.ts`, `inline.ts`, `virtual.ts`, `profile.ts`, `runtime/ics.rtq`,
`runtime/maps.rtq`, InitialMap and the literal allocations in `objects.rtq`/`js.rtq`, the feedback hooks in `ir.ts`.

New script `scripts/06-track1-counts.sh OUT_DIR`: ours-pgo's instructions per unit under callgrind, as CTK-JS-017's
v8c-08 counts them, without node (analysis/01's node numbers: sched 150.3, props 84.1, nbody 1,063.5). On 9762d61:

```
sched: N 1000000 / 3000000; ours-pgo Ir 1777681848 / 5331015310 -> 1776.7 per unit
props: N 1000000 / 3000000; ours-pgo Ir 928709409 / 2784709409 -> 928.0 per unit
nbody: N 20000 / 60000; ours-pgo Ir 308070199 / 922670199 -> 15365.0 per unit
```

the design's "today" exactly. (The first version of the script let `profile`'s stderr through: a 32 KB listing in the
output file; now redirected.)

## Step 2 — merging origin/main

The coordinator: CTK-JS-017 merged, origin/main 874cfa6 (PR #67: #65, #62, #64, #66). `git merge origin/main` before any
code change of this track: no conflict (the branch had only ticket files). Merge commit b546bbc. In apps/js/src only
`engines.ts`, `index.ts`, `rtq/externs.ts` changed; Tracks A (mid's root pass, division) and B (fused branches) change
the backend, so the "before" counts are taken again on the merged tree.
