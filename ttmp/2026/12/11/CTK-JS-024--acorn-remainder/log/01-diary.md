---
Title: Diary
Ticket: CTK-JS-024
Status: active
Topics:
    - js
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: ""
LastUpdated: 2026-12-11T22:40:14.439346547-05:00
WhatFor: ""
WhenToUse: ""
---

# Diary

## Step 1: Isolate Track C

I started at 08bafb2, also origin/main. The first plan is recorded in the design. The comparison straddles the integration merge so that Tracks A and B are constant.

### Prompt Context

**User prompt (verbatim)**

~~~~
Your ticket is CTK-JS-024. Your git worktree is /home/manuel/code/wesen/go-go-golems/compiler-toolkit-wt/js-024-acorn-remainder (branch ctk-js-024/acorn-remainder). Run every command there and change files only there.

## The task: the rest of acorn-parse's profiled regression
CTK-JS-017's Track C (PR #66: polymorphic direct calls, inlining in tjs, virtual objects) made profiled acorn-parse about 2.4× slower on both uu and bling, in both native and Wasm. CTK-JS-018 recovered about a third (ours-pgo 0.66, ours-pgo-wasm 0.75 after ÷ before). Against CTK-JS-017's runs before Track C, acorn-parse profiled is still about 1.45× slower natively and 1.8× as Wasm. Sources: `ttmp/2026/12/10/CTK-JS-017--*/` (Track C's diary and the integration diary) and `ttmp/2026/12/11/CTK-JS-018--*/sources/integration/` (timing tables, `log/04-integration-diary.md`). The user dropped gate bisects for this earlier; find the cause by local means.

1. Find the cause locally: callgrind instruction counts per function on the laptop for acorn-parse built from the commit before #66, the commit after #66, and current main; diff the tjs and mid of the functions that grew; switch Track C's features off one at a time through `compileWhole` options where they exist (polymorphic calls, tjs inlining, virtual objects). Name the mechanism with evidence (e.g. code growth past an inlining budget, a bailout loop, a megamorphic site turned into a long dispatch chain).
2. Fix it in the design that fits, recorded in a short design doc with the gate section. A fix that changes inlining or dispatch heuristics must not slow the kernels: check sched, props, nbody and closures by instruction counts locally.
3. A focused test that locks the fix in (for example, an instruction-count or compiled-shape assertion on a small corpus program that reproduces the mechanism).
4. One timing request (`tools/bench/uu.sh`) at the end with acorn-parse and the real-program set, before (origin/main) and after, and one narrowed checkpoint.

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
~~~~

**Assistant interpretation** Identify the costly dynamic operation before choosing a fix.
**Inferred user intent** Recover the parser without trading away the kernels.

### What I did
I used docmgr ticket create and doc add, inspected the history and CTK-JS-018 integration report, and ran the clean checkpoint plan. Scripts 01 and 02 use the repository benchmark and the CTK-JS-017 native symbol technique.

### Why
The integration parent includes other optimizations absent at 80a7cd2. One full parse includes the checksum visitor and exercises a different input from training.

### What worked
The workload helper returned N2-INPUTreact.production. The pinned ladder downloaded under scripts/work using CTK_THIRD_PARTY.

### What didn't work
`git log --oneline --grep='pull request #66'` returned nothing. The integration merge was named manually. After `tmux -L js024 new-session -d -s counts "bash $s/02-count.sh before after main noinline nopoly novirtual >$s/work/log 2>&1"`, `tmux -L js024 ls` said "no server running on /tmp/tmux-1000/js024". Retrying detached with -c did not persist either. Attached tmux in a PTY worked.

### What I learned
WholeOptions has no individual switches. Script 02 varies the target cap, callee cap and virtualizeAll in disposable archives.

### What was tricky to build
The older compiler imports HOT_CALL from mid. Extract mid alongside apps/js and link it in the snapshot.

### What warrants a second pair of eyes
N=1 weights the final traversal more than N=8.

### What should be done in the future
Check the local result against the full workload.

### Code review instructions
Read scripts/01-build.ts then scripts/02-count.sh.

### Technical details
Run from the root with s set to this ticket's scripts directory. Generated archives, binaries and logs stay in ignored work/.

## Step 2: Pin the complete lowering pipeline

Commit c542a79 recorded the harness. Its first run made it through mid optimization but exposed a module identity problem when selecting x64 instructions.

### Prompt Context
See Step 1. The purpose is to compare actual historical builds, preserving the identity of each compiler's IR.

### What I did
I extended the archive in 02-count.sh to include packages/backend and apps/wasm and linked their workspace names locally.

### Why
A toolkit lowering checks that its source module belongs to the same IR definition. Importing mid twice creates two definitions.

### What worked
Training took 75344 ms for 204 functions. The listing and profile were cached for reuse. The Git commit worked with escalated metadata access.

### What didn't work
`bash $s/02-count.sh before after main noinline nopoly novirtual` stopped at "TypeError: select-x64.run(…) takes a mid module, got a Module". The retry uses the matching backend. `git add $t` and `git commit -m 'CTK-JS-024: isolate Track C with a shared Acorn capture and native counts' -m 'Co-Authored-By: Codex (gpt-6.3-astra) <noreply@openai.com>'` both reported "fatal: Unable to create '/home/manuel/code/wesen/go-go-golems/compiler-toolkit/.git/worktrees/js-024-acorn-remainder/index.lock': Read-only file system". A truncated profile listing (`rg '^[^ ]' $s/work/js/*profile.txt |sort -nrk3|head -15`) printed "sort: write failed: 'standard output': Broken pipe" after head exited.

### What I learned
The hottest calls by training count include fullCharCodeAtPos and fullCharCodeAt (28,386 entries each).

### What was tricky to build
The workspace loader resolves from the importing file. The consumer and producer of mid must both resolve inside the archive.

### What warrants a second pair of eyes
The common toolkit did not change between the snapshots. Only the dependencies whose resolution mattered needed to be extracted.

### What should be done in the future
Keep the archive local and use the real bench driver for timing.

### Code review instructions
Check the symlinks in 02-count.sh and the shared input file in 01-build.ts.

### Technical details
The local comparison uses the same stack and heap sizes for each build.
