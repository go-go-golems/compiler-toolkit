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

## Step 3: Resume with one build at a time

The laptop rebooted before the corrected build produced a library. I committed the pending archive and diary changes first (6256586). I switched script 01 to the benchmark's in-place optimizeMid followed by buildNative with optimize false to avoid retaining a cloned IR.

### Prompt Context

**User prompt (verbatim)**

~~~~
Continue CTK-JS-024 in this worktree. Commit your uncommitted work first.

1. Find the cause. Count acorn-parse only, one build at a time, in this order: `before`, `after`, `main`. Compare the functions that grew. Then run an ablation (`noinline`, `nopoly`, `novirtual`) only if the comparison does not already name the cause, starting with the most likely one, and stop as soon as one explains it.
2. Fix it with the smallest change that addresses that cause. If the regression is the price of something that helps the other programs more, or the fix would need a new mechanism, do not build it: report the evidence and recommend.
3. If you fix it: one focused test for the mechanism, and instruction counts for sched and nbody to show they did not get slower. Nothing else locally.
4. If you fix it: one `npm run gate -- checkpoint --base origin/main --suites <only what you reach> --arch x64`, and one timing request for the real programs against origin/main, with the results written into your ticket.

CTK-JS-021 (PR #81, branch ctk-js-021/alloc-regression) changes `apps/js/src/access.ts` and `maps.ts` and fixes keyed accesses that bailed out on double arrays. Read that diff before you conclude, in case it is the same cause.

## Rules for the rest of this ticket
The laptop ran out of memory and rebooted because agents ran too many builds at once. `/tmp` was wiped; your worktree is intact. The user then said: "run the codex agents, and make sure they don't over test and overengineer things."

**Running things**
- One heavy command at a time (a whole-program build, valgrind, a trace-repl capture). Wait for it before you start the next. No parallel builds and no loops that fan out.
- Do not use tmux or leave background jobs behind. Run commands in the foreground or with your own exec session.
- You run under a 14 GB memory cap. A command that exceeds it is killed (exit 137). Make the command smaller; do not retry it unchanged.
- Keep outputs you need inside the worktree, not in /tmp.

**Testing: only what is exactly necessary**
- Run only the test file that covers the code you changed. No full suites, no repeated runs to be sure, no extra benchmarks beyond what your task below names.
- If a result answers the question, stop measuring.

**No overengineering**
- The smallest change that does the job. No new framework, abstraction, option, tool or generality that your task does not need today; put such ideas in one "Later" line each.
- A negative result is a good result: if the evidence says the change is not worth it, say so and stop.

**Documents**
- The design doc in your ticket is the full report a reader needs: the problem with its numbers, the evidence with commands and file:line references, the decision and the simplest alternative, what was built, the results, open questions. Textbook prose, no analogies. Complete, but no longer than that needs.
- Scripts you ran go numbered in `scripts/`. Do not commit raw dumps or any file of about 1 MB or more; put a small summary in the report.
- Keep the diary current, commit as you go (same message format as before), do not push, no pull request.

**Final message:** the result with its numbers, what is left open, the report's path, and your last commit hash.
~~~~

**Assistant interpretation** Limit the experiment to the first explanation that fits the evidence.
**Inferred user intent** Protect shared memory and avoid a speculative change.

### What I did
I read `git diff origin/main...ctk-js-021/alloc-regression -- apps/js/src`. This checkout's branch changes ics.ts, tjs.ts and whole.ts. It removes keyedDoubles, accepts all fast element kinds, and recognizes unboxed stores to store_field and store_transition.

### Why
The distinguishing signal would be growth in keyed misses on double arrays.

### What didn't work
The interrupted command from Step 2 had no completed count. The first call after reboot lost the saved command helper ("TypeError: eval(...) is not a function"). Restoring the helper allowed the commit.

### What worked
I ran `bash $s/02-count.sh before`, then the same command for after and main, waiting for each exit 0. Each checksum matched. `python3 $s/03-diff.py before after main` showed 4,941,254,717 → 13,402,935,994 → 7,092,995,823 instructions. I filtered anonymous host addresses out of the ranked table. An inspection pipeline `grep '???:' $s/work/acorn-parse-before.txt|head -20|cut -c1-62` produced a broken pipe when head exited. A source search included a missing path ("rg: packages/mid/src/eval.ts: No such file or directory (os error 2)"). The actual mid evaluator is in ir.ts.

### What I learned
The collection count is 26 throughout. Image slot visits rose from 78,240,650 to 390,214,966, then fell to 147,696,343. CollectGarbage and EvacuateImageSlot account for more than the entire net Track C increase. No ablation is needed.

### What was tricky to build
The collector visits a whole object for each dirty card. Inlined copies get distinct cache sites in the same image FixedArray, so the number of slots per visit and number of visits both grow.

### What warrants a second pair of eyes
A later card can already have been marked again by evacuation of the first object that overlaps it. Clearing it blindly loses live roots.

### What should be done in the future
Carry the next unvisited object across the card loop.

### Code review instructions
Start at ScanDirtyCards and the first-object table in src/rtq/gc.ts.

### Technical details
The report gives the static IR and dynamic comparisons. All generated data remains ignored.

## Step 4: Scan an overlapping object once

I changed ScanDirtyCards in apps/js/runtime/gc.rtq to retain the end of the last scanned object. The only production change is a local cursor and the decision to keep a possibly renewed card mark. Commit edab19d recorded Step 3.

### Prompt Context
See Steps 1 and 3. The intent is the smallest fix for the measured cost.

### What I did
I extended the existing image holder by enough slots to put two roots one card apart. The interpreter call hook counts visits to the first one. The heap verifier and a second collection check survival.

### Why
Reducing inlining would penalize other programs and leave the same behavior on any large image object.

### What worked
`node --conditions=ctk-source --test --test-name-pattern='two dirty cards' apps/js/test/gc.test.ts` passed one test. `PROGRAMS='sched nbody' bash $s/02-count.sh main fixed` ran sequentially and matched Node. Sched was 15,485,959 → 15,486,009 (the 50 instructions are in host library code), nbody 34,307,978 → 34,295,244.

### What didn't work
`git commit -m 'CTK-JS-024: attribute the Acorn increase to repeated image slot evacuation' -m 'Co-Authored-By: Codex (gpt-6.3-astra) <noreply@openai.com>'` hung in ssh-keygen. After I stopped that signing child it reported "error: ssh-keygen died of signal 15" and "fatal: failed to write commit object". I used --no-gpg-sign for local commits after that. `diff -u <(sed -E 's/ \[.*//;s/\.so.*/.so/' $s/work/sched-main.txt) <(sed -E 's/ \[.*//;s/\.so.*/.so/' $s/work/sched-fixed.txt)|head -60` printed "diff: standard output: Broken pipe" after displaying the relevant lines.

### What I learned
The observed sched difference comprises index +40, _dl_new_object +4, strlen +20 and strcspn −14.

### What was tricky to build
A card may also contain the next object's start. Resume at scannedEnd, even when the first object was already covered.

### What warrants a second pair of eyes
A conservative mark can survive after the last pointer is overwritten. It costs a later scan but never loses a pointer.

### What should be done in the future
Measure on uu against the existing r4260 baseline. The source diff from ff1540c to origin/main is empty for apps, packages and tools/bench-js.

### Code review instructions
Read apps/js/runtime/gc.rtq:224–249 and apps/js/test/gc.test.ts:219–239 together.

### Technical details
The plan reaches eight x64 suites, including stress/js-gc. See the report for the exact command.

## Step 5: Remote validation blocked before submission

Commit 5c21fb8 contains the collector change and test. I attempted the requested checkpoint and timing. The client could not forward the scheduler socket.

### Prompt Context
See Step 3. The intent is one narrowed x64 verdict and one real-program timing.

### What I did
I used the x64 items of the changed plan and the r4260 timing protocol. I checked the baseline against origin/main and recorded the results in the design.

### Why
The benchmark request runs one tree. Reusing the measured baseline with unchanged compiler and harness avoids modifying the benchmark or requesting a second run.

### What worked
The plan identified only JS suites. The baseline diff was empty.

### What didn't work
Both commands exited 2 with `gate: no forwarded socket from manuel@uu.local after 15 s:`.

```sh
npm run gate -- checkpoint --base origin/main --suites test/apps/js,test/tools/bench-js,typecheck/apps/js,typecheck/tools/bench-js,ladder/js,bench-js,stress/js-gc,bench-js-programs --arch x64
OUT=ttmp/2026/12/11/CTK-JS-024--acorn-remainder/scripts/work/results tools/bench/uu.sh js024-acorn bench-js --rounds 3 --builds node,ours,ours-pgo,ours-wasm,ours-pgo-wasm --workloads programs
```

`ssh -o BatchMode=yes -o ConnectTimeout=10 manuel@uu.local true` was still waiting on a local Unix socket after 99 seconds without output. I terminated only that process (exit 143). I alerted the user to the possible SSH agent blocker.

### What I learned
No request ID was issued. No speedup can be claimed from the local evidence alone.

### What was tricky to build
The gate timeout precedes the request itself (tools/gate/src/deploy.ts:101–121).

### What warrants a second pair of eyes
Check the remote gate and measured times before integration.

### What should be done in the future
Submit when the SSH agent is available.

### Code review instructions
The design contains the commands, revision references, numbers and limitations.

### Technical details
The client returned no stderr from SSH. The cause of the socket timeout is unconfirmed.

## Review by the coordinator: acorn counted with the fix

The coordinator (Claude) ran the missing count, `PROGRAMS=acorn-parse batch bash scripts/02-count.sh fixed`: 7.09 to 3.21 billion instructions, output equal to Node's. The table is in the design doc. The gate could not be reached earlier because the coordinator's own cgroup test had frozen the laptop's ssh-agent. The checkpoint is r4518 and the timing request r4536, both sent for 7d31a77.
