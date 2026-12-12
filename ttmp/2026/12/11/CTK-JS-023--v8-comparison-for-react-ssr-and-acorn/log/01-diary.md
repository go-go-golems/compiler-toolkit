---
Title: Diary
Ticket: CTK-JS-023
Status: active
Topics:
    - js
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-11T22:40:12.302477882-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1: Establish the comparison

The base is 08bafb2a673bc09166a612cfaf40c679dbb03037. I recorded the planner output before building and used JS-017's native builder with JS-018's workload definitions.

### Prompt Context

```text
Your ticket is CTK-JS-023. Your git worktree is /home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/js-023-v8-compare (branch ctk-js-023/v8-compare). Run every command there and change files only there.

## The task: where V8 beats us on react-ssr and acorn-parse, measured with trace-repl
apps/js is, after CTK-JS-018, about 1.5× node's time over the whole benchmark set (geomean, profiled native, uu). Numeric kernels are at or above node's speed. The object- and string-heavy real programs are well behind: react-ssr 7.2×, acorn-parse 6.2×, deltablue 5.4×, cookie-many 5.3× (time ÷ node). Source: `ttmp/2026/12/11/CTK-JS-018--*/sources/integration/timing/js018i-after-p.csv` (column `ratio_to_node`, build `ours-pgo`).

CTK-JS-017 did the same kind of comparison for three kernels. Read its report, `ttmp/2026/12/10/CTK-JS-017--*/` (the V8-against-ours analysis and its scripts), and follow its method: trace-repl joins our pipeline stages with V8's bytecode and optimized code, plus instruction counts per function under callgrind for our build and V8's `--prof` or perf for node.

Deliver an analysis, not an optimization:
1. For react-ssr and acorn-parse, a profile of where our time goes (functions, then the operation kinds inside the hot ones: property access by site polymorphism, calls, string building and flattening, allocation and GC, generic or bailed-out code, runtime helpers) next to where V8's goes.
2. For each large gap, the mechanism V8 uses that we lack, with evidence from V8's source or its traces (`--trace-opt`, `--trace-deopt`, `--trace-ic`), and an estimate of what closing it would save, in instructions.
3. A ranked list of recommendations, each as a candidate ticket with its scope and expected gain. Mark which are evidenced and which are conjecture.

No production code. No gate request is needed unless you add a test. Commit the analysis document, the scripts and the measurement outputs.

## Standing rules from the user (quote them in your diary)
- "don't overtest / test just barely enough / set up gate setup up front (and make it part of the design doc)"
- "commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)"
- "again, minimal testing, let's move forward."
- "we can break any backwards compatibility that would make the design more elegant / streamlined / composable / consistent" (no shims, no old paths kept alive)
- Gates check correct output, never byte-identical output (AGENTS.md).

## Repository facts
- **Orientation:** compiler-toolkit is an npm-workspaces monorepo. Read `AGENTS.md`, `packages/toolkit/README.md`, `apps/js/README.md` and `apps/js/docs/trace-repl.md` first. apps/js is a V8-shaped JS engine: node's `--print-bytecode` listing → ign SSA → tjs (typed JS IR, speculation with guards and bailouts from a training profile) → mid → native or Wasm; its runtime is written in rtq (`apps/js/runtime/*.rtq`). Node 22.18+ runs the TypeScript directly; tests are `node:test`.
- **Tests:** run only focused tests on the files you change, e.g. `node --conditions=ctk-source --test apps/js/test/<file>.test.ts` (pass files, not directories). Do not run the full suite: other agents share this machine.
- **The gate:** read `tools/gate/docs/user-guide.md` chapters 1 and 8. Run `npm run gate -- plan checkpoint --base origin/main` and paste its real output into your design doc's gate section before you build. Send at most one narrowed `npm run gate -- checkpoint --base origin/main --suites <only the suites you reach> --arch x64` at the end, native only (no interp or rv32emu), and no real-world C suites unless you change `packages/mid` or shared lowering. A timing measurement is `tools/bench/uu.sh LABEL …` (one request, only if your ticket needs a number). Results come back over ssh to uu: the gate needs the network.
- **Scope:** you may change `apps/js/` and `tools/bench-js/` where your task needs it, and your own ticket under `ttmp/`. Do not change `packages/` unless your task needs it, and say why in the design if it does. Other agents are working in parallel on apps/js: CTK-JS-021 (an allocation regression in the speculation passes `access.ts`, `maps.ts`, `retype.ts`), CTK-JS-022 (re-speculation after bailouts, the guard and versioning machinery in `whole.ts`), CTK-JS-019 (a new JS front end) and CTK-JS-020 (QuickJS). Keep your changes to what your task needs, to keep merges small.
- **Scripts:** put every probe, benchmark and temporary program in your ticket's `scripts/` directory, numbered in the order you write them (`01-name.ts`), and commit them.
- **Tickets and diary:** create your ticket with `docmgr ticket create` (ID given below) and a diary with `docmgr doc add --doc-type log`. The diary records the request verbatim, what you did, what failed with the exact command and error, decisions, and commits. Never invent output. The design doc is textbook style (prose paragraphs, full-sentence bullets, pseudocode, tables; no analogies).
- **Commits:** commit on your current branch, with messages starting `<ID>:` and ending with the line `Co-Authored-By: Codex (gpt-6.3-astra) <noreply@openai.com>`, as you go, so the last commit always holds working work. Do not push and do not open a PR; the coordinator does both.
- **Never use `git stash`:** every worktree shares one stash stack with other agents. To set work aside, make a temporary commit.
- **Outside your worktree,** use nothing except reading: the pinned node at `~/.cache/ctk-js/node-v22.23.5-linux-x64/bin/node` and V8's source at `~/.cache/ctk-js/v8-12.4.254.21`.

## Final message
Your ticket path, what you found or built with the real numbers, the gate request id and its result (if you sent one), what is left open, and your last commit hash.
```

### What I did and why

I probed js.ts exports, trace-repl capture help, Valgrind 3.22 and pinned node v22.23.5. The ladder fetched its verified packages into scripts/work. The planner reached zero items. I started 02-count.sh in tmux and 03-v8.sh on React.

### What worked and what didn't

React training recorded 76 functions. An immediate log read with head -10 $t/scripts/work/run.txt raced tmux startup (No such file or directory). The next read worked.

### What I learned and what warrants review

Both drivers do significant work once on their final result. Compare slopes with whole-process samples carefully. Review 01 against sizeOf and 02 against v8c-07. Next collect call edges and the site joins.
