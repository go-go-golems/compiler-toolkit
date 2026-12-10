---
Title: Build diary
Ticket: CTK-JS-015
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
Summary: "The build agent's diary for CTK-JS-015: the user's answers, phase 0's timing, phases 1-7 as built, every failure with its command, the gate verdicts, the after timing and the pull request."
LastUpdated: 2026-12-10T08:00:00-05:00
WhatFor: ""
WhenToUse: ""
---

# Build diary

The build agent's diary for CTK-JS-015 (the design agent's is `01-diary.md`). Commands run from the worktree
`compiler-toolkit-wt/js-015`, branch `ctk-js-015/doubles-strings`, unless they say otherwise. `$T` is the ticket folder;
`$S` the build agent's scratchpad (`/tmp/claude-1000/s/311601399593/scratchpad`).

## Step 1: The request and the user's answers

### Prompt Context

**The brief (verbatim, abridged where it only lists paths):** "You are the build agent for ticket **CTK-JS-015** in
compiler-toolkit's apps/js: "unboxed doubles in object fields and array elements, and string fast paths". The design is
written and approved; your job is to implement it, end to end, up to an opened pull request. … Its base, PR #59
(`ctk-js-007/objects`), is now merged into origin/main (merge commit e8172b7). First `git fetch origin && git rebase
origin/main` (only the three CTK-JS-015 ticket commits replay), then `git push --force-with-lease origin
ctk-js-015/doubles-strings`."

"**The user's decisions.** The user answered the design's questions Q1–Q9 (§10.1) on 2026-12-10: "design questions: go
with your recommendations". So every recommendation in §10.1 is decided, and D1–D9 (§10.2) stand. Write this into the
ticket first: tick the task, add a changelog entry, and quote the user's words in your diary."

"**How to work** … **Phases:** follow design §8 in order (phase 0 timing before the first code change on uu and bling,
then phases 1–7). If the code shows that the design is wrong somewhere, change the design doc first … **Refactors:** the
end result is gated, not each step. … **Testing (the user's policy):** while building, run tier 0 only … Per design D9,
send one `npm run gate -- test --base origin/main` request after phase 2. At the end, the final verdict is a **narrowed
checkpoint** … on x86-64 and AArch64. Native only … **Timing:** only on uu and bling, with apps/js's benchmark protocol
… Before (phase 0) and after (phase 7). The kernels that matter are nbody, arrays, strbuild, strsearch and numstr against
node's tiers, plus all the others so slowdowns are seen. … Also record the React rung's mid size and native compile time
before and after phase 2 (design §10.3). **Another agent** (CTK-JS-016 …) works in parallel on toolkit/mid/backend
compile time and on bench-js real-program benchmarks. Stay within apps/js …"

"**Finishing** 1. Narrowed checkpoint passes on both hosts. Push. 2. Open the PR … 3. Wait for the GitHub Actions run … 4.
**Vault report** … 5. Final message … Don't merge the PR."

**The user's answers to Q1-Q9 (verbatim, as the brief quotes them):** "design questions: go with your recommendations".

### What I did

- `git fetch origin && git rebase origin/main`: the three ticket commits replayed (df2b3ee ticket created, e22284c
  design doc, 53fc3a5 the changelog's hash). `git push --force-with-lease origin
  ctk-js-015/doubles-strings:ctk-js-015/doubles-strings`: `+ 1ab5ac5...53fc3a5 (forced update)`.
- tasks.md: the answers' task ticked. changelog.md: the answers, quoted.

## Step 2: Phase 0, the timing before

### What I did

On 53fc3a5 (origin/main e8172b7 plus the ticket's documents), before any code change:

- uu: `OUT=$PWD/$T/sources/timing tools/bench-js/uu.sh ctk-js-015-uu-before --rounds 5 --builds
  node,node-sparkplug,ours,ours-pgo,ours-wasm,ours-pgo-wasm`: "submitted r3401: timing timing/ctk-js-015-uu-before: 1
  items, expected about 15 min (measured times)".
- bling: `ttmp/2026/12/09/CTK-JS-008*/scripts/01-bling-bench-detached.sh start . js015 ctk-js-015-bling-before
  --rounds 5 --builds node,node-sparkplug,ours,ours-pgo,ours-wasm,ours-pgo-wasm`: pid 2537515.

## Step 3: The user's update on testing and compatibility

**The user (2026-12-10, verbatim, as the coordinator relayed it):** "minimize test burden in both subagents. things will
be tested in full at integration timie, and tests really should be focused on the work at hand to make progress
quickly. btw we can break any backwards compatibility that would make the design more elegant / streamlined /
composable / consistent".

What this changes (the coordinator's reading):

- Tests: only focused tests of what I touch, while I work. **No `test` gate request after phase 2** (D9's middle step
  is dropped). At the end, one narrowed checkpoint (`--suites` limited to what the change reaches) **on x86-64 only**,
  unless something is AArch64-specific. GitHub CI on the PR is still checked.
- Compatibility: any backwards compatibility (APIs, image or runtime formats, flags, internal interfaces) may be broken
  when that makes the design more elegant, streamlined, composable or consistent. No shims, no old paths. Each break is
  recorded in the design doc and here.
- Timing before and after on uu and bling stays.
