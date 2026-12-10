---
Title: Build diary
Ticket: CTK-JS-016
Status: active
Topics:
    - compiler
    - javascript
    - benchmarks
    - backend
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "The build agent's diary for CTK-JS-016: phases P0–P6 of design-doc/01, every command, failure, compile-time curve and timing table, and the commits."
LastUpdated: 2026-12-10T07:26:47.144346383-05:00
WhatFor: ""
WhenToUse: ""
---

# Build diary

The build agent's diary for CTK-JS-016 (the design agent's is 01-diary.md). Worktree
`compiler-toolkit-wt/js-016`, branch `ctk-js-016/real-programs`. Laptop: i7-1165G7, 8 threads; node v24.18.0 runs the
compiler; node v22.23.5 (`~/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node`) captures. Scratch:
`/tmp/claude-1000/s/311601399593/scratchpad` (below: `$S`). Chronological, oldest first.

## Step 0 — the request

The user, 2026-12-10, on the design's questions: "design questions: go with your recommendations".

The coordinator's brief to this agent (abridged where it only lists paths):

> You are the build agent for ticket **CTK-JS-016** in compiler-toolkit: "apps/js: real-program benchmarks, and native
> compile time linear in function size". The design is written and approved; your job is to implement it, end to end,
> up to an opened pull request. […] Its base, PR #59 (`ctk-js-007/objects`), is now merged into origin/main (merge
> commit e8172b7). First `git fetch origin && git rebase origin/main` […]
>
> ## The user's decisions
> The user answered the design's questions Q1–Q8 (§8) on 2026-12-10: "design questions: go with your
> recommendations". So the decisions are:
> - Q1: DeltaBlue is downloaded data only (the gate fetches it with `g.fetch`), never vendored or in an npm package;
>   raytrace and earley-boyer stay out.
> - Q2: one function builds a program's native code, with `optimizeMid`, for both runWhole and bench-js. The P6
>   "before" timing runs both forms.
> - Q3: `uses` stops being in creation order. That is toolkit 0.3.0 (a minor version). The commit and `docs/guide.md`
>   say how the API changed; add to `docs/design.md`'s decisions.
> - Q4: cold IC miss paths out of line is a separate ticket, not this one.
> - Q5: a size threshold for the allocator only if P5's numbers need it.
> - Q6: a gate suite of its own (`bench-js-programs`) added in P1, with a generous timeout that is cut after P4.
> - Q7: P1 bisects react-ssr's compiled failure at R = 1 and fixes it in apps/js with a corpus case before react-ssr
>   joins the set. Until then the set has nine programs.
> - Q8: report collections per run next to times for splay, deltablue, react-ssr and acorn-parse.
> […]
> ## How to work
> - Your own diary […] Never invent output.
> - Commits: commit and push your own work, in small commits by phase. A toolkit change gets its test, and a type
>   change a case in `packages/toolkit/test/types.test.ts`. […]
> - Phases: follow design §7 in order. If the code shows that the design is wrong somewhere, change the design doc
>   first […]. The compile-time aim is measured: the slopes per pass from the design's scripts […], before and after,
>   on React with and without caches.
> - Refactors: the end result is gated, not each step. Replace old paths directly; no shims. […]
> - Timing (P6): only on uu (`tools/bench/uu.sh`) and bling (`~/ctk-arm64`), never on the laptop. The kernels and the
>   real-program set, before P2 and after P5. Also make the compile-time table. […]
> - Another agent (CTK-JS-015, worktree `js-015`) works in parallel inside apps/js runtime […]. Your apps/js changes
>   (react-ssr's fix, the native build function) should stay small and local so merges stay easy.
> ## Finishing
> 1. The `pr` verdict passes. Push. 2. Open the PR with `gh pr create` […] 3. Wait for the GitHub Actions run […]
> 4. Vault report […] 5. Final message […] Don't merge the PR.

A course correction from the coordinator while I read, quoting the user (2026-12-10): "minimize test burden in both
subagents. things will be tested in full at integration timie, and tests really should be focused on the work at hand
to make progress quickly. btw we can break any backwards compatibility that would make the design more elegant /
streamlined / composable / consistent". What changes: only focused tests of what I touch while working (every toolkit
change still has its test, in both `TK_CHECKS` modes); no milestone `test` requests, no separate checkpoint, no `pr`
event; the final verdict is **one checkpoint with `--suites` limited to what the change reaches, x86-64 only**, with a
few real-world C suites kept as a correctness check on shared code; `test:quickjs` and `test:dist` only if quick;
GitHub CI still checked. Compatibility may be broken where it makes the design cleaner, with no shims; each break is
listed in the minor-version commit, docs/guide.md, the design doc and this diary. The measurements stay.

## Step 1 — rebase, reading, the ticket's decisions

`git fetch origin && git rebase origin/main`: the three ticket commits replayed onto e8172b7 (45c087f now);
`git push --force-with-lease origin ctk-js-016/real-programs:ctk-js-016/real-programs` ("+ 16b7549...45c087f
(forced update)"). Read design-doc/01 in full, 01-diary.md, scripts/ and scripts/programs/, tools/bench-js (js.ts,
bench.ts, render.ts, the test), .gate.d/35-suites-bench.ts and 02-data.ts, the gate user guide chapters 1 and 8.
tasks.md: the answers ticked; changelog: the decisions and the user's testing message; index.md: Overview and Summary
filled.

No `qjs-run` binary on this laptop (searched ~/.cache, ~/code/wesen, the third-party directory: only plain `qjs`
builds, which the check script does not take); with the user's "minimize test burden", `test:quickjs` is skipped
unless one turns up.
