---
Title: Integration and qualification diary
Ticket: CTK-CL-PERF-07
Status: active
Topics:
    - testing
    - tooling
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Implementation evidence and decisions for CTK-CL-PERF-07
LastUpdated: 2026-12-16T11:54:30.530214163-05:00
WhatFor: Record the work and its validation
WhenToUse: Before resuming implementation or interpreting the measurements
---

# Implementation diary

## Step 1: Select an immutable integrated candidate and launch separate registries

Chose `e544e74` as the first fully integrated application and Run implementation. The original tickets' logs preserve the intervening implementations and qualification results. I am using one clean worktree per measurement or configuration so the evidence files never become inputs to a different run.

### Prompt Context

**User prompt (verbatim)**

> Then implement, you can use subagents when appropriate. All should commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> After each milestone / significant work is done:
>  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation**

Integrate the two development tracks, reassess shared abstractions and select supported deployment policies.

**Inferred user intent**

Make each performance claim traceable to correct behavior on a reproducible workload.

### What I did

- Reviewed the [registry protocol](../reference/01-running-and-reconciling-the-common-lisp-qualification-registries.md). Linked the ordinary CL-018 recorders alone in one worktree and the PERF-07 stack version in another. Launched `r10818` and `r10823`. Each has a local tmux wait client. The scheduler holds the actual work after submission.
- Added `scripts/12-time.sh`. Used the original timing protocols in separate detached worktrees for the six workload families. Launched `r10826` for ASDF and `r10828` for arithmetic. The other four short studies use the same queue in sequence.
- Submitted a complete standard checkpoint for the shared runtime integration.

### Why

The subset registry tested earlier exercised no actual stack pushes, despite a passing recursion control. The full census records which names actually ran through the added representation.

### What worked

Both ordinary deployment profiles and the stack profile began on both architectures. `bash -n` accepted the timing driver. Re-running the original evidence index at the merged revision gave the same 130 workers and 1,953 phase rows.

### What didn't work

An early `tail -2 ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/11-stack.log` during detached worktree initialization reported `No such file or directory`. The file appeared when the second session started. Its actual Gate request is `r10823`. The server still reports `b24aba9e4bbc` against this worktree's `6be1c63176d2`. No server redeployment was performed.

### What I learned

The Gate fingerprint of each suite distinguishes the actual execution policies while the underlying compiler tree remains identical. A value printed for every case permits a census of coverage independently of pass totals.

### What was tricky to build

Each historical worker has its own source and timing contract. The benchmark launcher deliberately links only one ticket overlay at a time, since each replaces the same timing name.

### What warrants a second pair of eyes

Check exact native instruction entry, reported machine requests and how the native stack profile records zero-work cases. Check for changed diagnostics even if the totals agree.

### What should be done in the future

After all ledgers are available, execute the named comparisons. Review saved code and owner lifetimes and test simultaneous opt-ins under collection.

### Code review instructions

Compare [the ordinary plan](../sources/10-ordinary.plan), [the separate stack plan](../sources/11-stack.plan), the two launch logs and `scripts/12-time.sh`.

### Technical details

```sh
tmux new-session -d -s 'ctk-perf07-10-ordinary' -c '/home/manuel/code/wesen/go-go-golems/compiler-toolkit' '( set -e && git worktree add -q --detach /tmp/ctk-perf07-10-ordinary e544e74 && cd /tmp/ctk-perf07-10-ordinary && npm ci --offline --ignore-scripts --no-audit --no-fund && git rev-parse HEAD && git status --short && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/52-observe.ts && npm run -s gate -- plan test --base 9b64a50 --also cl/rt-vm,cl/rt-native --suites cl/rt-vm,cl/rt-native > /home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/10-ordinary.plan && cat /home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/10-ordinary.plan && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 9b64a50 --also cl/rt-vm,cl/rt-native --suites cl/rt-vm,cl/rt-native --no-supersede --detach ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/10-ordinary.log 2>&1'
tmux new-session -d -s 'ctk-perf07-11-stack' -c '/home/manuel/code/wesen/go-go-golems/compiler-toolkit' '( set -e && git worktree add -q --detach /tmp/ctk-perf07-11-stack e544e74 && cd /tmp/ctk-perf07-11-stack && npm ci --offline --ignore-scripts --no-audit --no-fund && git rev-parse HEAD && git status --short && npm run -s gate -- link ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/gate/stack/73-stack.ts && npm run -s gate -- plan test --base 9b64a50 --also cl/rt-native --suites cl/rt-native > /home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/11-stack.plan && cat /home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/11-stack.plan && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 9b64a50 --also cl/rt-native --suites cl/rt-native --no-supersede --detach ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/11-stack.log 2>&1'
tmux new-session -d -s 'ctk-perf07-12-integrated' -c '/home/manuel/code/wesen/go-go-golems/compiler-toolkit' '( set -e && git worktree add -q --detach /tmp/ctk-perf07-12-integrated e544e74 && cd /tmp/ctk-perf07-12-integrated && npm ci --offline --ignore-scripts --no-audit --no-fund && git rev-parse HEAD && git status --short && npm run -s gate -- plan checkpoint --base 9b64a50 > /home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/12-integrated.plan && cat /home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/12-integrated.plan && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base 9b64a50 --no-supersede --detach ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/12-integrated.log 2>&1'
tmux new-session -d -s 'clperf07-system' -c '/home/manuel/code/wesen/go-go-golems/compiler-toolkit' '( set -e; bash ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/12-time.sh e544e74 clperf07-system system > /home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-system.log 2>&1 ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-system-launch.txt 2>&1'
tmux new-session -d -s 'clperf07-helpers' -c '/home/manuel/code/wesen/go-go-golems/compiler-toolkit' '( set -e; bash ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/12-time.sh e544e74 clperf07-helpers helpers > /home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-helpers.log 2>&1 && bash ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/12-time.sh e544e74 clperf07-events events > /home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-events.log 2>&1 && bash ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/12-time.sh e544e74 clperf07-groups groups > /home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-groups.log 2>&1 && bash ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/12-time.sh e544e74 clperf07-calls calls > /home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-calls.log 2>&1 && bash ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/12-time.sh e544e74 clperf07-products products > /home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-products.log 2>&1 ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-helpers-launch.txt 2>&1'
```
