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

## Step 2: Recover interrupted clients and check the first complete integrated rotation

Commit `76d41b2` records the launch. Five local clients lost their connections while the jobs were held by the server. I checked the original request identifiers before taking any further action.

### Prompt Context

**User prompt**

See Step 1.

**Assistant interpretation**

Integrate the two development tracks, reassess shared abstractions and select supported deployment policies.

**Inferred user intent**

Make each performance claim traceable to correct behavior on a reproducible workload.

### What I did

- Reattached wait clients for `r10818`, `r10823`, `r10833` and `r10826` in the original detached worktrees. Retrieved the results of `r10828`, which had already finished. Submitted the remaining studies in one sequential tmux session beginning with `r10885`.
- Integrated the last native-frame evidence (`615fdf9`, merge `afa5208`), and the isolated closure study (`5e21335`, merge `c855e90`). These are documentation, experiment and evidence changes. The frozen compiler remains `e544e74`.

### Why

The jobs already existed on the remote scheduler. A second submission could waste hours, and two writers sharing a timing label would invalidate the provenance of the result.

### What worked

`r10828` reported PASS. The stored input hash, expected 52-worker sequence, 928 records, checksums and per-operation counters passed `04-summary.py`. The 256-element named calculation took 6.98 microseconds with helper substitution and 5,401.71 without, versus 2.64 for SBCL. Each of the six paired orders favored the specialization.

### What didn't work

The Step 1 commands ending in `gate wait r10818`, `gate wait r10823`, `gate wait r10833` and the two `bash ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/12-time.sh e544e74 clperf07-{system,helpers} …` launches ended with `gate: the connection closed`. Original logs are preserved. A separate `cd ttmp/2026/12/16/CTK-CL-PERF-03--compiler-throughput-and-native-compilation-units && python3 scripts/07-combine.py` reported `FileNotFoundError: [Errno 2] No such file or directory: 'ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/scripts/03-workload.lisp'`. In `a0d5fbc` I made the sibling fixture path relative to the ticket. Running from the root and from the ticket now reproduces the stored TSV with `cmp`.

### What I learned

Ticket evidence, workload input and Gate receipts are separate data. A successful reconnect alone would not establish that a recovered file belongs to the recorded request.

### What was tricky to build

Interrupted timing clients miss the final transfer from uu to the local ticket. I copied the completed JSONL and state into temporary names after checking the terminal status, then renamed them and ran the original analyzer. Whitespace at the end of a CPU state line was stripped.

### What warrants a second pair of eyes

Check the recovered [receipt](../sources/clperf07-helpers.receipt.txt) against the [initial launch](../sources/clperf07-helpers.log), the label and revision inside [the table](../sources/clperf07-helpers.tsv), and the record count in the raw JSONL.

### What should be done in the future

Finish the other study families, then test the installed stack, grouped products and both scanners together. The closure transformation stays isolated because it removed an observable debugger binding in the two-host study.

### Code review instructions

Compare [the closure study](../reference/30-eliminating-unused-flet-allocations.md) with [its results](../sources/31-summary.tsv). No elapsed time is implied by those collection counts. Use `git diff e544e74..HEAD -- apps packages` to distinguish later evidence from production changes.

### Technical details

```sh
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate status r10828
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/ssh manuel@uu.local 'cat ctk-uu/results/clperf07-helpers.jsonl'
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/ssh manuel@uu.local 'cat ctk-uu/results/clperf07-helpers.state.txt'
python3 -B ttmp/2026/12/16/CTK-CL-PERF-02--native-calls-and-guarded-specialization-across-lisp-functions/scripts/04-summary.py ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-helpers.jsonl > ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-helpers.tsv
tmux new-session -d -s 'clperf07-events' -c '/home/manuel/code/wesen/go-go-golems/compiler-toolkit' '( set -e; bash ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/12-time.sh e544e74 clperf07-events events > /home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-events.log 2>&1 && bash ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/12-time.sh e544e74 clperf07-groups groups > /home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-groups.log 2>&1 && bash ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/12-time.sh e544e74 clperf07-calls calls > /home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-calls.log 2>&1 && bash ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/12-time.sh e544e74 clperf07-products products > /home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-products.log 2>&1 ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-events-launch.txt 2>&1'
```

## Step 3: Qualify shared windows with a second compiler and restore the combined application

The first integrated evidence commit was `31ef389`. I used real ordered pattern graphs for the Run review and a pinned ASDF application for the runtime review. Both checks use the existing Gate executors in both toolkit checks settings.

### Prompt Context

**User prompt**

See Step 1.

**Assistant interpretation**

Integrate the two development tracks, reassess shared abstractions and select supported deployment policies.

**Inferred user intent**

Make each performance claim traceable to correct behavior on a reproducible workload.

### What I did

- Added the `apps/match` two-strategy projection to Mid and verified every allowed Boolean subject tuple against the original decision program. Grouped both exports and checked the old handles after removing the product.
- Restored a VM-built image in four independent processes. Varied the heap and build identity, edited a live definition and checked debugger reentry and cleanup while the collector was active.
- Reused CL-018's deployment and upstream launchers at `e544e74` (`r10901` and `r10894`). Added the existing FORMAT, churn and fault selections in a separate detached worktree (`r10954`).

### Why

The full language registry supplies little control over which optimizations are actually reached. A small cross-product with independently checked results can force both the success and invalidation paths.

### What worked

Both `r10887` and `r10890` passed on each host. The shape of the two decision graphs matched the application's documented example. A receiver published two products, then the next two receivers hit both products, including the one using the native scanner. A changed deployment built two new products. Each receiver published 27 frames. All library counts balanced at close.

### What didn't work

An early `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate status r10826 > ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-system.receipt.txt` followed by `grep '^PASS ' ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-system.receipt.txt` exited 1 because the file began `ACTIVE  timing timing/clperf07-system`. The second timing lane had started a different job. No partial timing data was imported. A file search for `packages/run/test/*store*` returned `zsh:1: no matches found: packages/run/test/*store*`. These tests live in `packages/run/test/window.test.ts`.

### What I learned

Word indexing, independent ownership and executable reuse are usable without any Lisp objects. The match client only needs the Run window, the Mid builder and its own decision program. Lisp-specific liveness and the private calling convention belong in the application.

### What was tricky to build

Both match programs accept the same inputs. Changing the sign of the action range for the second owner makes a local-index error observable. The product lookup is separately observed to ensure a successful recompilation cannot masquerade as a cache hit.

### What warrants a second pair of eyes

The application controls do not infer speed from the number of generated pushes. Review which invocations are part of the debugger and which test the pure calculation. The match counts refer to the original host evaluation.

### What should be done in the future

Wait for all profiles and the upstream deployment cases. Run the scoped composition checkpoint after the test artifacts have settled.

### Code review instructions

Review the [independent lowerer](../scripts/20-match.mjs), [receiver](../scripts/21-combined.mjs) and [recorded results in the guide](../design-doc/01-making-a-performance-decision-for-the-shared-toolkit-and-common-lisp.md).

### Technical details

```sh
tmux new-session -d -s 'ctk-clperf07-20-match' -c '/home/manuel/code/wesen/go-go-golems/compiler-toolkit' '( ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base e544e74 --no-supersede --also run/match-windows --suites run/match-windows ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/20-match.log 2>&1'
tmux new-session -d -s 'ctk-clperf07-21-combined' -c '/home/manuel/code/wesen/go-go-golems/compiler-toolkit' '( ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base e544e74 --no-supersede --also cl/combined-receivers --suites cl/combined-receivers ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/21-combined.log 2>&1'
tmux new-session -d -s 'ctk-perf07-14-combined' -c '/home/manuel/code/wesen/go-go-golems/compiler-toolkit' '( set -e && git worktree add -q --detach /tmp/ctk-perf07-14-combined e544e74 && cd /tmp/ctk-perf07-14-combined && npm ci --offline --ignore-scripts --no-audit --no-fund && git rev-parse HEAD && bash ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/12-candidate.sh combined ab414dc ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/14-combined.log 2>&1'
tmux new-session -d -s 'ctk-perf07-15-deploy' -c '/home/manuel/code/wesen/go-go-golems/compiler-toolkit' '( set -e && git worktree add -q --detach /tmp/ctk-perf07-15-deploy e544e74 && cd /tmp/ctk-perf07-15-deploy && npm ci --offline --ignore-scripts --no-audit --no-fund && git rev-parse HEAD && bash ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/12-candidate.sh deploy ab414dc ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/15-deploy.log 2>&1'
tmux new-session -d -s 'ctk-perf07-16-pressure' -c '/home/manuel/code/wesen/go-go-golems/compiler-toolkit' '( set -e && git worktree add -q --detach /tmp/ctk-perf07-16-pressure e544e74 && cd /tmp/ctk-perf07-16-pressure && npm ci --offline --ignore-scripts --no-audit --no-fund && git rev-parse HEAD && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/gate/57-format.ts && npm run -s gate -- link ttmp/2026/12/16/CTK-CL-023--qualify-the-combined-common-lisp-compiler-and-runtime/gate/50-deployment.ts && npm run -s gate -- link ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/gate/75-events.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/85-streams.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/91-churn.ts && npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/92-faults.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base ab414dc --no-supersede --also cl/format,cl/deployment,cl/perf-events,cl/qual-printing,cl/fault-recovery,cl/fault-load,cl/fault-native,cl/fault-sqlite,cl/churn-vm-single,cl/churn-vm-cohort,cl/churn-native-single,cl/churn-native-cohort --suites cl/format,cl/deployment,cl/perf-events,cl/qual-printing,cl/fault-recovery,cl/fault-load,cl/fault-native,cl/fault-sqlite,cl/churn-vm-single,cl/churn-vm-cohort,cl/churn-native-single,cl/churn-native-cohort ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/16-pressure.log 2>&1'
```
