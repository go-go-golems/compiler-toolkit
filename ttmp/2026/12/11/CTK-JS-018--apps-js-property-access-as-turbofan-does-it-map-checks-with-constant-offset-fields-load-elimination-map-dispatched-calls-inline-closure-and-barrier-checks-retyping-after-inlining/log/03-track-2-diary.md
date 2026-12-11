---
Title: Track 2 build diary
Ticket: CTK-JS-018
Status: active
Topics:
    - compiler
    - javascript
    - performance
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: apps/js/src/whole.ts
      Note: closure_is lowering (R4), WriteBarrier alwaysInline in compileWhole, retype in speculateWhole
    - Path: apps/js/src/retype.ts
      Note: R5
ExternalSources: []
Summary: "The Track 2 build agent's diary: R4 (closure_is inline, WriteBarrier always-inline) and R5 (retype.ts), measurements, commits."
LastUpdated: 2026-12-11T14:47:43.174395712-05:00
WhatFor: ""
WhenToUse: ""
---

# Track 2 build diary

The Track 2 build agent's diary for CTK-JS-018: R4 and R5 of the design (`design-doc/01-property-access-as-turbofan-does-it.md`
§7, §8). Worktree `compiler-toolkit-wt/js-018t2`, branch `ctk-js-018/track-2`, from 9762d61. Entries oldest first.

## Step 0 — the request (abridged)

The coordinator's brief, 2026-12-11: build Track 2 of CTK-JS-018 end to end up to an opened pull request: R4 (lower
`closure_is` inline, give `WriteBarrier` `meta.alwaysInline`) and then R5 (retyping after inlining: `retype.ts`, local
rules, values only a bailout state uses recomputed in the resume block). Track 1 (R1–R3) is built in parallel by another
agent. Decisions (the user, 2026-12-11): Q3 "Bail out"; Q5 always-inline everywhere, with React's code size and native
compile time compared before and after (more than 10% growth in either: late constants instead); Q6 R5 as local rules.
R4 must not change packages/mid. Standing rules: break compatibility where it makes the design cleaner, list every break;
minimal, focused tests. Conflict avoidance: no edits to tasks.md, changelog.md, index.md; only R4/R5 parts of the design
doc; `whole.ts` edits limited to the `closure_is` branch and one line each in `speculateWhole` and `compileWhole`; R5
runs where R2 will go until Track 1 lands. Tests: focused corpus programs (int32 boundary, -0, NaN, bailouts) captured
under node 22.23.5, the guarded tests touching these ops, native plus Wasm for changed programs; laptop callgrind counts
for sched, props and closures as the progress measure; kernels timed on uu before and after; React size and compile
time on the laptop for Q5. End: one narrowed checkpoint (x86-64, native, apps/js suites), PR, CI, vault report.

## Step 1 — reading, and the baseline

Read the design doc in full, the design diary's first steps, CTK-JS-017's analysis/01 (method, §3 counts, §5 props,
§11), `apps/js/src/whole.ts` (speculateWhole, compileWhole's end, lowerWholeBody's guards), `inline.ts` (all, simplify),
`tjs.ts` (the op set: `checked_float64_to_int32` exists, `untag_int32` refuses −0), `rtq/gc.ts` (WriteBarrier),
`runtime/values.rtq` (`IsClosureOf`: a typeswitch on JSFunction, then `f.shared == sfi`), `ics.ts` (`range`,
`lowerConstruct`'s inline JSFunction test), `packages/mid/src/opt/inline.ts` (`alwaysInline`, `MAX_ALWAYS_CALLER`).

`npm install` in the worktree (it had no node_modules). A second worktree at 9762d61 in the session's scratch space,
with its own `npm install`, holds the baseline builds so that edits here do not mix into them.

`scripts/t2-01-counts.sh OUT [kernel…]`: ours-pgo per unit (sched, props: N 1,000,000 / 3,000,000; closures: 200,000 /
600,000), as v8c-08 counts, plus IsClosureOf and WriteBarrier calls per unit. node is not rerun.
