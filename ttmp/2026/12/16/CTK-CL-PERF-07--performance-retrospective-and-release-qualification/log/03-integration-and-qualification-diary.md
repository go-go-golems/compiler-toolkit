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

## Step 4: Compare fresh installations under the same workload and recover all six integrated timings

Commit `784ad0e` records the two independent composition checks and the ASDF receiver. The VM startup samples taken hours apart had different costs. Measuring the difference between those jobs would mix compiler changes with scheduling, system load and artifact variation. Commit `bbaaf7c` builds three isolated source installations in one request and checks each answer with the same PERF-01 oracle.

### Prompt Context

**User prompt**

See Step 1.

**Assistant interpretation**

Integrate the two development tracks, reassess shared abstractions and select supported deployment policies.

**Inferred user intent**

Make each performance claim traceable to correct behavior on a reproducible workload.

### What I did

- Refactored `scripts/03-events.py` in PERF-01 to expose preparation, fresh-worker observation and verification of one worker. The existing reports from that ticket and the integrated run still regenerate byte for byte.
- Generated the reverse source delta from `e544e74` to `ab414dc`. The generated input covers 22 paths. Retained only its generator and pinned digest in Git. The three releases are the original, original plus the current heap module, and integrated.
- Used the existing application staging script, checked its manifest, installed with an empty offline cache, and observed fresh producer and consumer processes. The two consumers receive the same starting image for each order. Both architectures passed `r10993`. Submitted the six permutations as the isolated timing request `r11010`.
- Reissued the independent matcher and combined application as checkpoint `r11012` with the corrected tool declaration. Saved all six original integrated timings, including the ASDF result recovered through the original request after the client disconnected.

### Why

A cold compile, a restored application and a sustained kernel charge different costs. The three-release comparison isolates the storage change from the rest of the integrated compiler. Using all permutations balances which version builds the shared application image and which version is observed first, middle or last.

### What worked

The six original summaries passed their own workload checks. Replaying them with `cmp` against the published tables produced six matches. At `e544e74` the recursive tree took 24.22 µs with the stack, 5,332.93 µs with ordinary native calls and 2.48 µs with SBCL. All four warm product rotations reached the first answer earlier than preparation from scratch in both workloads. ASDF application selection recorded one first link and two links at the end. Eager restore used 1,052 before entry.

### What didn't work

The first integrated source and application measurements did not support causal attribution by subtraction across revisions. The script-only solution stages the releases side by side. There was no application failure in `r10993`. A local evidence listing with `tail -3 clperf07-revisions.log 23-composition.log clperf07-products.log` returned `tail: option used in invalid context -- 3`. Using `tail -n 3` worked.

### What I learned

The application-specific policy reaches its answer in 2.1084 s at a process peak of 306.37 MiB. Eager native needs 58.117 s and 1,431.1 MiB. The VM still leads at 1.9875 s and 298.88 MiB. These describe a receiving policy on one image. They are not improvements over every earlier compiler build.

### What was tricky to build

An image contains paths and the results of its producer. Each permutation uses the first producer as the common origin, so one consumer never warms another consumer’s private state. Manifest digests establish what was staged. Workload outputs establish its behavior. The script never requires equal generated code between releases.

### What warrants a second pair of eyes

Inspect whether the heap-only release is representative of the compact layout changes. It takes `world/heap.ts` alone and does not enable a native scanner. Read the per-phase pairs before attributing a whole-process difference to collection.

### What should be done in the future

Finish the release comparison, map the per-case dispositions to the historical records, and distinguish clocked workload time from the longer Gate request including queue delay. Maintain the original timing and memory records alongside the decision.

### Code review instructions

Start with `scripts/22-prepare.py` and `scripts/22-revisions.py`. Compare `verify_row` with the previous controls using `git show 784ad0e:ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/scripts/03-events.py`. Check `sources/22-compare.log` and each `clperf07-*.state.txt` for the timed process scope.

### Technical details

The delta SHA-256 is `25c18d24767488ddf5860952bc6a228b201c042e18f116b2e74590db2f9129b3`. The launch commands below record local paths for diagnosis. Use fresh labels when repeating a timing. The original run used the Gate snapshot to carry the generated file. The saved source tables omit only trailing blanks in CPU-state text.

```sh
python3 -B ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/22-prepare.py
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/gate/80-revisions.ts
tmux new-session -d -s 'ctk-clperf07-22-compare' -c '/home/manuel/code/wesen/go-go-golems/compiler-toolkit' '( ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base e544e74 --no-supersede --also cl/event-revisions --suites cl/event-revisions ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/22-compare.log 2>&1'
tmux new-session -d -s 'clperf07-revisions' -c '/home/manuel/code/wesen/go-go-golems/compiler-toolkit' '( PATH="$PWD/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT="$PWD/ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources" tools/bench/uu.sh clperf07-revisions ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-revisions.log 2>&1'
tmux new-session -d -s 'ctk-clperf07-23-composition' -c '/home/manuel/code/wesen/go-go-golems/compiler-toolkit' '( ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base e544e74 --no-supersede --also run/match-windows,cl/combined-receivers --suites run/match-windows,cl/combined-receivers ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/23-composition.log 2>&1'
```

Replay each audited table from the repository root.

```sh
python3 -B ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/scripts/05-summary.py ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-system.jsonl | cmp - ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-system.tsv
python3 -B ttmp/2026/12/16/CTK-CL-PERF-02--native-calls-and-guarded-specialization-across-lisp-functions/scripts/04-summary.py ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-helpers.jsonl | cmp - ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-helpers.tsv
python3 -B ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/scripts/03-events.py audit ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-events.jsonl | cmp - ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-events.tsv
python3 -B ttmp/2026/12/16/CTK-CL-PERF-03--compiler-throughput-and-native-compilation-units/scripts/05-summary.py ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-groups.jsonl | cmp - ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-groups.tsv
python3 -B ttmp/2026/12/16/CTK-CL-PERF-04--native-lisp-activation-records-and-runtime-services/scripts/08-summary.py ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-calls.jsonl | cmp - ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-calls.tsv
python3 -B ttmp/2026/12/16/CTK-CL-PERF-06--persistent-native-code-and-fast-lisp-application-startup/scripts/03-summary.py ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-products.jsonl | cmp - ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-products.tsv
```

## Step 5: Join the deployment verdicts and investigate call suspension

The six timing records were preserved in `2bae4e0`. The deployment and pressure probes completed during the longer registry runs. Three questions determined the follow-up study.

> what's the biggest point to address, do you think?
>
> is it the GC / allocation?
>
> what does "reconstructing the suspended lisp calls" mean?

### Prompt Context

**User prompt**

See Step 1.

**Assistant interpretation**

Integrate the two development tracks, reassess shared abstractions and select supported deployment policies.

**Inferred user intent**

Make each performance claim traceable to correct behavior on a reproducible workload.

### What I did

- Reconnected after a second interruption. `r10901` passed 49 deployment items, `r10954` passed 23 pressure items and `r11012` passed four combined checks. Captured logs from the existing requests.
- Recovered all 54 workers from `r11010`. Added the controlled repeat to `scripts/12-time.sh` and launched `r11056` from the same `bbaaf7c` with the same temporary data. The restored VM results had a different direction from the cold builds.
- Read the call records from `r10991`. Committed four matched leaf programs at `60420fe`. `r11040` checked all 16 answers per engine on uu and all CTK engines on bling. Requested the timing in `r11047`. The separate sustained service study has its own diary.
- Merged `cf46597` as `3026aa7` after reviewing scope. Reproduced four memory tables. The README and parent report index are at `96fd556`.

### Why

One pair allocation in the recursive example coincides with a transition to the language machine, two primitive calls and a return through the published frames. An allocation counter alone cannot explain the delay. Process residency requires a different control.

### What worked

The four native cohort checks, two per architecture, each performed 4,129 edits and checked 26,534 result packets. They opened and released 8,258 images and closed with zero live native bytes and zero programs. FORMAT recorded 25 passing driver tests, 281 exact pairs and 42 other pairs out of 323. The known character case difference remains visible.

In the first release rotation the integrated build saved a paired median 5.377 s over the original. All six pairs improved. The release manifest `c13fa9448d57309f5603c12c4530219bf0c2d15d8fe88c32396869e07f2265c5` agrees with the offline installation check. The restored VM used 3.54 MiB more peak memory at the paired median.

### What didn't work

Attached clients returned `gate: the connection closed`. A separate `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate status r10833` query met “The automatic permission approval review did not finish before its deadline. Do not assume the action is unsafe based on the timeout alone. You may retry once, or ask the user for guidance or explicit approval.” The tmux waits on the original requests worked. No replacement jobs were submitted.

`python3 -B ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/13-audit.py revisions` returned `AssertionError` at `assert 'on tree ' + snapshot + ' (HEAD ' + commit in log`. Gate spells a snapshot with changes as `bbaaf7c+` in the records, `bbaaf7c + changes` in the launch log, and `bbaaf7c (+changes)` in the status receipt. The reader now checks all three. The seven available studies replayed after the correction.

`cat ttmp/2026/12/16/CTK-CL-PERF-04--native-lisp-activation-records-and-runtime-services/scripts/07-calls.mjs` reported `No such file or directory`. The script is `07-calls.py` and delegates to CL-022 and the CL-016 worker. Fourteen-line log excerpts omitted the Alexandria conclusion. The updated capture uses Gate's documented 200-line diagnostic window. End-of-line blank space was trimmed from display logs. The first text-generation call for this entry returned `SyntaxError: Unexpected identifier 's'` before writing the file. Template literals fixed the quoting.

### What I learned

The worker timed 44.16 ms of Lisp collection within 1,655.737 ms CPU for the allocating case. Its timers exclude V8's own collection. Two x86-64 memory controls attributed about 27 MiB of a post-edit difference to reusable local V8 pages. These results do not justify changing production heap flags.

### What was tricky to build

The number of active native frames includes the leaf. Callers resume after their call while the leaf still owns its operands at the primitive operation. Machine frames become roots before block identity allocation. Replaying source to recreate the stack would duplicate effects.

### What warrants a second pair of eyes

Compare `publishStack` and `Machine.adopt` with `scripts/24-boundary.py`. Check the difference between changing one primitive and measuring the allocator in isolation. Inspect [the V8 controls](../reference/40-resident-memory-ownership-and-control-experiments.md) and their residuals.

### What should be done in the future

Reconcile the registries, the repeated release experiment and individual service observations before choosing defaults.

### Code review instructions

Compare the two end records per cohort. Check that the clean installation and the integrated timing worker report the same release manifest. The underlying programs and reference inputs are pinned in the ticket scripts.

### Technical details

The launches appear in Steps 3 and 4. Reconnected via `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate wait ID` in tmux in the corresponding worktrees for `r10818`, `r10823`, `r10833`, `r10894`, `r10901`, `r10954`, `r11012` and `r11010`. Retrieved `clperf07-revisions.jsonl` and the CPU-state file from `ctk-uu/results/` after the timing passed.

```sh
set -e; bash ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/14-receipts.sh ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate r10901 deploy; bash ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/14-receipts.sh ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate r10954 pressure; echo done
tmux new-session -d -s 'ctk-clperf07-24-boundary' -c '/home/manuel/code/wesen/go-go-golems/compiler-toolkit' '( ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 2bae4e0 --no-supersede --also cl/boundary-check,cl/boundary-reference --suites cl/boundary-check,cl/boundary-reference ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/24-boundary.log 2>&1'
tmux new-session -d -s 'clperf07-boundary' -c '/home/manuel/code/wesen/go-go-golems/compiler-toolkit' '( PATH="$PWD/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT="$PWD/ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources" tools/bench/uu.sh clperf07-boundary ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-boundary.log 2>&1'
tmux new-session -d -s 'clperf07-revisions-repeat' -c '/home/manuel/code/wesen/go-go-golems/compiler-toolkit' '( bash ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/12-time.sh bbaaf7c clperf07-revisions-repeat revisions ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-revisions-repeat.log 2>&1'
set -euo pipefail; cd ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification
python3 -B scripts/40-read.py r10983 | cmp - sources/40-compare.tsv
python3 -B scripts/40-read.py r11021 | cmp - sources/40-repeat.tsv
python3 -B scripts/41-read.py r10999 r11007 r11018 | cmp - sources/41-comparison.tsv
python3 -B scripts/41-read.py r11021 r11021 | cmp - sources/41-repeat.tsv
echo verified
```

## Step 6: Separate the cost of an allocation from reconstructing its callers

I integrated the controlled boundary experiment and two service studies. The results separate work that recurs on a nonallocating call from work that occurs only at an actual collection. I also repeated all six permutations of the old release, heap intervention and integrated release.

The first six permutations supported a build-time improvement. The second rotation independently showed a gain on every build, and the restored VM again used more peak memory. A change to the GC alone cannot explain the performance of the complete application.

### Prompt Context

**User prompt**

See Step 1.

**Assistant interpretation**

Integrate the two development tracks, reassess shared abstractions and select supported deployment policies.

**Inferred user intent**

Make each performance claim traceable to correct behavior on a reproducible workload.

### What I did

- Preserved deployment and pressure evidence at `76b2c0a`. The controlled profile started in `60420fe`. The shared worker checker now accepts a study definition without requiring another benchmark parser.
- Integrated the service protocol at `dbf24a3` and the scanner/capacity comparison at `1d5d678`. The experiments have their own diary entries in this ticket.
- Replayed nine timing receipts with checksums. Rebuilt the service and heap tables and compared each against the committed worker-derived table.
- Recorded Git tree and blob IDs in `sources/15-inputs.tsv` for the deployed, measured and replay inputs.

### Why

A batch that calls CONS includes suspension, a host operation, argument/result transfer, and resumption. An adjacent nonallocating primitive allows the suspending path to run with zero Lisp collections.

### What worked

`r11047` shows 5.739 µs for the constant stack leaf at depth 16 and 84.865 µs for CAR of a constant list. Neither allocates a Lisp object. Replacing the second read with CONS costs a paired median 6.264 µs, with one reversal. In `r11056`, all six builds saved time and peak memory, with paired medians of 3.861 s and 30.922 MiB. A restored VM gained 4.617 MiB of peak memory and spent an extra 107.374 ms reaching its first answer at the paired median.

`r11054` marked exactly 11 of each 1,000 reports on our engines. `r11064` independently measured the actual compaction intervals. Doubling the initial arena reduced the count to three while increasing the median maximum. The result depends on the produced image. Both hosts passed the underlying service checks.

### What didn't work

The first standalone `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate status r11047` lookup encountered the automatic approval review timeout described in Step 5. The combined status capture succeeded. No timing job was resubmitted. `head -110 ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/52-worker.mjs` reported `No such file or directory`. The correct file is `52-ctk.mjs`. Piping concatenated files to head emitted `cat: write error: Broken pipe` when the reader closed. The scripts and records were unaffected.

### What I learned

The first read dominates the recursive slowdown at depth 16 even with no allocation. A lower p99 can follow from a change in rank alone. It is useful to study collections as a source of request latency separately from recurring call cost.

### What was tricky to build

The two service campaigns have independent image and CPU assignments. Only paired rows within one campaign support a controlled comparison. Measured revision labels with a plus sign require the Gate tree and configuration as well as a Git commit.

### What warrants a second pair of eyes

Check that each of the four profiles enters the same geometric depth. Audit the ledger of grouped workers for late GC and closure effects. Review `sources/52-events.tsv` for first-slide costs before interpreting the scanner comparison.

### What should be done in the future

Compare pre-service collection against automatic scheduling, charge that amount to setup, and finish the registry and real-system verdicts. Track the collector design separately in CTK-CL-GC-01.

### Code review instructions

Start with `scripts/24-boundary.py` and `scripts/25-summary.py`. The shared validation is in PERF-04 `scripts/08-summary.py`. Check indices and measures in `scripts/51-summary.py` and `scripts/52-summary.py`. Check the archive IDs in `scripts/15-manifest.py`.

### Technical details

The minimal Git probes `git ls-tree -rz e544e74 -- apps/common-lisp/src/world/heap.ts` and `git cat-file --batch` identified blob `82ab79c1383fc40df108371fa107343b7f115681` with 29,436 bytes.

```sh
python3 -B ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/25-summary.py ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-boundary.jsonl > ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-boundary.tsv
python3 -B ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/22-revisions.py audit ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-revisions-repeat.jsonl > ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-revisions-repeat.tsv
python3 -B ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/13-audit.py > ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/13-timings.tsv
python3 -B ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/15-manifest.py > ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/15-inputs.tsv
python3 -B ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/51-summary.py ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-service.jsonl  | cmp - ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/50-workers.tsv
python3 -B ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/51-summary.py ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-service.jsonl --ranges | cmp - ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/50-ranges.tsv
python3 -B ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/52-summary.py ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-service-heap.jsonl  | cmp - ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/52-workers.tsv
python3 -B ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/52-summary.py ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-service-heap.jsonl --ranges | cmp - ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/52-ranges.tsv
python3 -B ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/52-summary.py ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clperf07-service-heap.jsonl --events | cmp - ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/52-events.tsv
```

## Step 7: Reconcile the complete ANSI registry and audit actual stack use

I committed the controlled call and release comparisons at `96e431e`. The charged preparation study from `0481cf6` was integrated at `bedfb12`. The GC ticket then reused the same worker with an explicit post-primer function (`b45cc69`). The additional studies do not change the production source frozen at `e544e74`.

Both full registry requests completed. The combined comparison preserves every prior result, including failures. Its optional native stack counters are entirely zero. I separated the statement “enabling this option preserved outcomes” from the additional execution evidence a release needs.

### Prompt Context

**User prompt**

See Step 1.

**Assistant interpretation**

Integrate the two development tracks, reassess shared abstractions and select supported deployment policies.

**Inferred user intent**

Make each performance claim traceable to correct behavior on a reproducible workload.

### What I did

- Captured the four ordinary and two stack-enabled evaluations with `05-capture.sh`. They ran on the same Gate tree, `22c6da2f963e6eba`.
- Recreated the exception table and per-chapter statistics. Joined both candidates to the two previous baselines and each other using `02-compare.py`.
- Ran a positive control on a known recursive definition with a passive read of the completed `verified` stage. Submitted the first three contiguous chapters as `r11108` to count candidate functions, planned functions and actual execution.
- Extended the receipt reader to replay all twelve scheduled PERF-07 studies. The shared `receipt` function can also validate a separate experiment with a different label and table name. Recorded input IDs for the original worker and later service reuse.

### Why

The compiler selects native specializations by proof and call shape. A successful evaluator running with a nonzero stack budget is insufficient evidence for a nested native call. A separate site census identifies how often the planner finds a target without disabling the path with a region observer.

### What worked

Ordinary `r10818` completed in 150 minutes 18 seconds. Optional `r10823` completed in 151 minutes 41 seconds. Each profile accounted for all 21,830 names. Of these, 21,818 passed, ten failed and two were omitted. The joins found zero changes to dispositions or failure diagnostics. All 21,828 samples per stack-enabled worker were recorded. `r11103` produced one top-level unit, one named function and one selected stack plan with an actual nested call on both architectures.

All twelve timing records now replay under `13-audit.py`. The six tables of worker summaries, ranges and intervals from 52 and 53 remained reproducible after the callback extraction.

### What didn't work

`python3 -B ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/02-compare.py r10818 r10823` reported `02-compare.py: error: unrecognized arguments: r10823`. The second input requires `--stack`. I corrected the command without running the registry again. An exploratory lookup under the performance sources returned `zsh:1: no matches found: ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/clgc*.txt`. The GC records are in CTK-CL-GC-01.

The optional profile recorded zero nested calls, zero segments and no publications on either architecture. These evaluations alone provide no positive evidence for those paths.

### What I learned

The full registry contains 658,050 native entries per native profile and extensive generated execution. Comparing ordinary and optional invocations on each host changes only `GET-UNIVERSAL-TIME.3`. Invocation counts are diagnostics. The ordered results and known failure texts remain the criterion.

### What was tricky to build

The setup loads RT before choosing the native backend. Only subsequent compilation sees that selection. An ordinary observer would disable stack specialization. Reading a completed stage and verifying that its computation count did not change avoids that confounder.

### What warrants a second pair of eyes

Read the per-name coverage with the tested budget in `01-stack.mjs`. Contrast it with the focused stack calls, capacity cases, restored event application and checked composition runs. Check that the new census claims only the chapters it processes.

### What should be done in the future

Finish the scope census, the queued JavaScript checkpoint job on bling and the six real CL-PPCRE application workers. Report any unexplained differences by name.

### Code review instructions

Inspect `sources/17-comparison.txt`, `sources/r10818/15-exceptions.tsv` and `sources/r10823/stack.tsv`. Follow `scripts/18-scope.mjs` from its positive control through `Native.compile`. Check `sources/13-timings.tsv` against the checked-in input IDs.

### Technical details

The following command recovered both profiles. Its first comparison invocation used the positional form described above. The second command uses the actual CLI.

```sh
set -e; bash ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/05-capture.sh ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate r10818
bash ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/05-capture.sh ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate r10823 stack
python3 -B ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/02-compare.py r10818 --stack r10823 > ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/17-comparison.txt
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/gate/87-stack-scope.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base b45cc69 --no-supersede --also cl/scope-probe --suites cl/scope-probe
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base b45cc69 --no-supersede --also cl/stack-scope --suites cl/stack-scope
python3 -B ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/13-audit.py | cmp - ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/13-timings.tsv
python3 -B ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/15-manifest.py | cmp - ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/15-inputs.tsv
```

## Step 8: Distinguish stack planning from execution

Commit `3c0dc12` froze the complete registry comparison and the first passive census instrument. Both architectures completed that census in `r11108`. It provides a useful negative result. A native invocation need not involve a function with a stack plan. The next experiment distinguishes unused plans from entry guards that declined work.

### Prompt Context

**User prompt**

See Step 1.

**Assistant interpretation**

Integrate the two development tracks, reassess shared abstractions and select supported deployment policies.

**Inferred user intent**

Make each performance claim traceable to correct behavior on a reproducible workload.

### What I did

- Captured the packed transcripts behind `cl/stack-scope` on both hosts. I used the CL-018 reader and the current ticket's existing sample verifier to compare the three chapters by name with `r10823`.
- Added the original census script and Gate definition to the input manifest. Preserved the two positive controls and all raw scope results.
- Counted entries, continuations and returned chains by wrapping `Executable.resume` only for units in which the existing planner created a stack layout. The wrapper leaves `substitutable`, observer policy and the requested operations intact. Gate `r11126` checked the positive path. I submitted `r11130` against the same chapter list.

### Why

All 21,828 active registry samples in each optional native profile had zero stack runs. This could reflect either the available shapes in the program population or a problem reaching completed plans. Comparing raw invocations alone cannot discriminate these causes.

### What worked

In the first three chapters each host executed 2,894 cases without failures. All 2,894 dispositions, all counter rows and all active sample identities matched the full run. There were 1,834,070 native invocations across 2,875 cases. I counted 17,778 units, 32,925 functions and 2,103 named functions, including 1,438 in the captured or variable-arity partition and five already specialized. The 660 remaining functions produced nine plans. Nine selection callbacks ran. The separate DESCEND control entered its planned executable once and returned one chain on each host.

### What didn't work

The plan count alone did not explain why no stack segment was entered. Adding a regular `Native.observe` callback would disable the optimization. I left the regular observer unset. No compiler default changed.

### What I learned

Counting at the stage graph answers a compile-time question. A callback on a returned executable answers an execution question. The two measurements must remain separate, just as passive assembly inspection must remain separate from evaluating an IR.

### What was tricky to build

A counter captured by a surviving executable could pin its input graph. The table holds numbers and copied names. The closure bound to `resume` holds the original callable and the per-unit counter map. The test observer only runs in this ticket.

### What warrants a second pair of eyes

Review the conditional classification of the 660 named functions. They satisfy one preliminary shape screen. They are not necessarily eligible, and the nine layouts cannot be extrapolated to the rest of the suite. The later measurement must preserve path selection as well as semantic results.

### What should be done in the future

Compare the completed dispatch census with `r11108`. Record any path change due to instrumentation before interpreting its counts.

### Code review instructions

Start at `scripts/19-scope.py`. The reader sends each original log through CL-018's digest and inventory verifier, then uses the approved ticket's case-level sample audit. Inspect `sources/19-scope.txt`. Compare `scripts/18-scope.mjs` with `3c0dc12` for the exact second intervention.

### Technical details

```sh
python3 -B ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/19-scope.py > ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/19-scope.txt
python3 -B ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/15-manifest.py > ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/15-inputs.tsv
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base b53b352 --no-supersede --also cl/scope-probe --suites cl/scope-probe
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base b53b352 --no-supersede --also cl/stack-scope --suites cl/stack-scope
```

The original command used the three selected chapters of the pinned data. Its Gate result was `PASS` on tree `1c961392fd30aa21` after 27:03.

## Step 9: Check actual native entries and close the first qualification matrix

The stack selection census now distinguishes plans, dispatches and accepted continuations. The integrated checkpoint and all six upstream system runs have a final verdict. I joined these with the prior language results before making a recommendation.

### Prompt Context

**User prompt**

See Step 1.

**Assistant interpretation**

Integrate the two development tracks, reassess shared abstractions and select supported deployment policies.

**Inferred user intent**

Make each performance claim traceable to correct behavior on a reproducible workload.

### What I did

- Committed the added dispatch observations in `23216db` and recorded the two service helper changes used in PERF-08 at `dff0225`.
- Recovered the existing Gate requests from the scheduler after a client disconnect. Extracted the six application receipts with `scripts/14-receipts.sh`.
- Verified the 12 timing receipts, input manifest, language join, dispatch analysis and upstream totals using the replay below.

### Why

A planner can accept code whose surrounding workload never invokes it. A job client can disconnect while the scheduler continues the tests. Both situations require a second observation before reporting the result.

### What worked

- `r11130` passed 2,894 cases per host. The same positive control as `r11126` recorded an actual chain. Five planned functions were never entered. Four entered once each with 28 continuations in total and no accepted chain.
- `r10833` passed the integrated checkpoint in 215.6 minutes with 2,640 items run and 50 already proven. `r10894` passed six suites in 192.7 minutes. Each upstream result checked 1,624 perltestdata cases and 80 simple cases. Five upstream exclusions remain.
- The final replay printed `all-matched`. The manifest has 147 records including the later instrument changes.

### What didn't work

The waiting client `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate wait r10894` ended with `gate: the connection closed` in `sources/14-combined.resumed2.txt`. The status query retrieved its final PASS. In this ticket, `rg -n 'scope|budget|stack|recommen' ../../../../../../apps/common-lisp/README.md` reported `rg: ../../../../../../apps/common-lisp/README.md: IO error for operation on ../../../../../../apps/common-lisp/README.md: No such file or directory (os error 2)`. I repeated the lookup at the repository root. A later search for total labels, `rg -n 'unhandled|TOTAL|total|failures|passing|success' ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/r10894-asdf-native-ppcre-preload-x64.txt`, had no matches. The fixture runner logs totals as `checked`.

### What I learned

All four executed plans have the name `(SETF %F)`. A lexical binding need not match a global function cell of that name. We measured no accepted chains. We did not record a specific failing predicate for each attempted transition.

### What was tricky to build

The worker receipt only establishes a Gate result. The test logs supply the suite-specific exclusions. Repeated output from a loader can give two copies of a line, so the replay tests for the presence of each total in each deployment.

### What warrants a second pair of eyes

The two excluded pathname names and ten current failures deserve separate language work. Recheck identity and debugger visibility as the next continuation protocol becomes available.

### What should be done in the future

Use the same release matrix with a separate request that proves admission to the new optional path in PERF-12.

### Code review instructions

Start at `sources/14-combined.status.txt` and the six `r10894-*.txt` logs. Read `sources/19-dispatch.txt` beside `scripts/18-scope.mjs`. The earlier language join remains `sources/17-comparison.txt`.

### Technical details

```sh
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate status r10894
bash ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/14-receipts.sh ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate r10894 combined
python3 -B ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/19-scope.py --dispatch > ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/19-dispatch.txt
python3 -B ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/15-manifest.py > ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/15-inputs.tsv
set -eo pipefail; python3 -B ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/13-audit.py|cmp - ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/13-timings.tsv; python3 -B ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/15-manifest.py|cmp - ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/15-inputs.tsv; python3 -B ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/02-compare.py r10818 --stack r10823 |cmp - ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/17-comparison.txt; python3 -B ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/19-scope.py --dispatch |cmp - ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/19-dispatch.txt; for f in ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/r10894*.txt; do grep -Fq '1624 checked' "$f"; grep -Fq '80 checked' "$f"; done; echo all-matched
```

## Step 10: Publish the integrated decision and its limits

I wrote the end-to-end comparison after recovering all release verdicts. The individual optimizations can be useful while a larger selection still loses on deployment costs. The report explains both observations.

### Prompt Context

**User prompt**

See Step 1.

**Assistant interpretation**

Integrate the two development tracks, reassess shared abstractions and select supported deployment policies.

**Inferred user intent**

Make each performance claim traceable to correct behavior on a reproducible workload.

### What I did

- Global qualification evidence is at `a7eb4b8`. The scoped publication and close commit is `7084c8f`.
- Consolidated the residency, debugger, compiler and restored-application studies in the same report. Extended the design with the decision and links to each evidence set.
- Published the project report to the vault in `db5de83` and sent a separate implementation edition to reMarkable. The first edition remains available.

### Why

The combined recommendation has to cover correctness, time to first answer, steady state, deployment memory and the differences between candidate selection and actual execution.

### What worked

The reader upload ended with `OK: uploaded CTK-CL-PERF-07 Architecture review and qualification - Implementation.pdf`. The vault push advanced `1607010..db5de83` on main. The ticket doctor reported all checks passed.

### What didn't work

There was no new failure in the final publication. The production decisions explicitly exclude the unobservable-on-return but debugger-visible FLET rewrite, and no stack gain is claimed for the registry.

### What I learned

Across twelve paired orders the integrated compiler improved producer time and peak memory. The restored VM peak increased in every comparison. The sign of the application launch effect was inconsistent across the two campaigns.

### What was tricky to build

Separate treatment of pressure and ordinary endpoints changes the interpretation of process residence. A worker after forced pressure is an inadequate estimate of capacity during normal operation.

### What warrants a second pair of eyes

Check the actual command boundary for each experiment. The service block, first reply, build process, and complete release comparison charge different work.

### What should be done in the future

PERF-08 follows the installed code from this measurement. PERF-12 should rerun the comparison on an independent program as well as the event service.

### Code review instructions

Review the two revision tables, the reader bundle and the 12 replayed measurements before comparing any later release. The index links to the full report.

### Technical details

```sh
docmgr task check --ticket CTK-CL-PERF-07 --id x1pg,j6la
docmgr task check --ticket CTK-CL-PERF-07 --id eoku
python3 -B ttmp/2026/12/16/CTK-CL-PERF-ROADMAP--common-lisp-performance-roadmap/scripts/01-reader.py ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/design-doc/01-making-a-performance-decision-for-the-shared-toolkit-and-common-lisp.md ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/reference/41-where-a-compiled-common-lisp-program-spends-its-time.md 'CTK-CL-PERF-07 Architecture review and qualification'
docmgr doctor --ticket CTK-CL-PERF-07 --stale-after 30
```
