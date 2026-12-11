---
Title: Track C build diary
Ticket: CTK-JS-017
Status: active
Topics:
    - compiler
    - javascript
    - performance
    - backend
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The build of CTK-JS-017 Track C (apps/js: D5 own-field sites, D3 call_targets, D4 inlining in tjs, D6 construct_targets, D7 virtual objects): each phase, every failure with its command and error, measurements, commits."
LastUpdated: 2026-12-10T18:53:28.557159481-05:00
WhatFor: ""
WhenToUse: ""
---

# Track C build diary

The build agent's diary for CTK-JS-017 Track C. Worktree `compiler-toolkit-wt/js-017c`, branch `ctk-js-017/track-c`,
from 3b0b671 (origin/main 80a7cd2 plus the ticket's design). Entries in order, oldest first.

## Step 0 — the request (the coordinator's brief, abridged)

"You are the build agent for **Track C** of ticket **CTK-JS-017** in compiler-toolkit's apps/js: inline-cache holder
paths, polymorphic direct calls, inlining in tjs, direct construct, and virtual objects (allocation sinking). Two other
agents build Tracks A (collector root traffic, division by constants, shared code) and B (native fused branches) in
parallel. Your job: implement Track C end to end, up to an opened pull request."

- The design doc is the spec: Track C is C0–C6, D3–D7, Q3, Q5, Q7.
- Decisions (the user, 2026-12-10: "Then build the same way, with light testing / making progress"): every
  recommendation stands; Q7: accept larger profiled programs and longer compiles within V8's limits, report each real
  program's size and compile time before and after; Q4: `HOT_CALL`/`maxHotCallee` stay in mid (Track A removes them),
  packages/mid is not touched; toFixed exists.
- Standing rules: "we can break any backwards compatibility that would make the design more elegant / streamlined /
  composable / consistent" (`check_closure` replaced, not kept); "minimize test burden … tests really should be focused
  on the work at hand to make progress quickly".
- Testing: focused tests only (polymorphic calls, inlining with bailouts inside the inlined copy, `new F`, objects that
  escape on some paths, materialization at bailouts), captured under node 22.23.5, native plus the specific whole and
  guarded tests; no gate requests while working; at the end one narrowed checkpoint, x86-64 only, native only.
- Timing: C0 and C6 on uu (`tools/bench-js/uu.sh`) and bling (`~/ctk-arm64`), kernels and real programs with sizes and
  compile times.
- Don't edit tasks.md, changelog.md, index.md; in the design doc only Track C's sections.

## Step 1 — reading, and C0's timing before

Read: AGENTS.md, apps/js/README.md, the design doc (all of it), the design diary, `src/tjs.ts`, `narrow.ts`,
`numbers.ts`, `whole.ts`, `ics.ts`, the profile format (`profile.ts`), mid's inliner (`packages/mid/src/opt/inline.ts`,
for the block-splitting pattern), tools/bench-js/README.md, tools/uu/README.md, CTK-JS-015's build diary steps 2–13
(its timing commands).

`npm install` at the worktree's root first (no node_modules in the new worktree).

The diary file: `docmgr doc add --ticket CTK-JS-017 --doc-type log --title "Track C build diary"` made
`log/02-track-c-build-diary.md`; renamed to `log/04-track-c-diary.md` as the brief names it (02 and 03 are left to the
other tracks).

C0, on 3b0b671 before any code change, the same builds as CTK-JS-015:

- uu: `OUT=$PWD/$T/sources/track-c/timing tools/bench-js/uu.sh ctk-js-017c-uu-before --rounds 5 --builds
  node,node-sparkplug,ours,ours-pgo,ours-wasm,ours-pgo-wasm`: "submitted r3567: timing timing/ctk-js-017c-uu-before: 1
  items, expected about 1 h 15 min (measured times)".
- bling: `ttmp/2026/12/09/CTK-JS-008*/scripts/01-bling-bench-detached.sh start . js017c ctk-js-017c-bling-before
  --rounds 5 --builds node,node-sparkplug,ours,ours-pgo,ours-wasm,ours-pgo-wasm`: pid 3412297.
