---
Title: Implementation diary
Ticket: CTK-CL-PERF-01
Status: active
Topics:
    - testing
    - tooling
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Implementation evidence and decisions for CTK-CL-PERF-01
LastUpdated: 2026-12-16T10:53:03.767324596-05:00
WhatFor: Record the work and its validation
WhenToUse: Before resuming implementation or interpreting the measurements
---

# Implementation diary

## Step 1: Stage clean baselines and reconcile FORMAT

I revised the guide with the existing character policy and selected the pinned event report for an independent application. I started both clean timing requests from the committed docs and comparison inputs. These jobs use the existing controlled uu protocol.

### Prompt Context

**User prompt (verbatim)**

> Then implement, you can use subagents when appropriate. All should commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> After each milestone / significant work is done:
>  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation**

Explain a slow request by matching phase, code path, host and object ownership to the same input.

**Inferred user intent**

Make each performance claim traceable to correct behavior on a reproducible workload.

### What I did

- Inspected `characters.ts`, `format.ts` and the CL-014C `30-format.mjs` driver. Kept the mixed-case input, added a portable ASCII variant, asserted both full strings and made field checks run before the final differential count.
- Linked the CL-022 and RET6 timing configurations in separate detached worktrees. The ordinary host lookup failed. The scoped tailnet client reached both executors.
- Submitted the original timing commands again after verifying the staged tree on uu. Requested `cl/format` separately.

### Why

An exact, documented case difference must remain observable. Skipping the input could hide a regression in capitalization, space handling or the declared character repertoire.

### What worked

The Tailscale probes found both workers connected. The retry staged the tree in 24.4 seconds and submitted r10546. The second request reused the staged tree and submitted r10551.

### What didn't work

`npm run gate -- hosts` returned `gate: ssh to manuel@uu.local failed (exit 255): ssh: Could not resolve hostname uu.local: Name or service not known`. Use `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate hosts`. The original simultaneous timing submissions failed before scheduling. [System log](../sources/clperf01-system.log) reports `gate: the copy to uu failed (rsync exit 10): rsync: [sender] write error: Broken pipe (32) / rsync error: error in socket IO (code 10) at io.c(883) [sender=3.2.8]`. [Scalar log](../sources/clperf01-scalar.log) reports `gate: the copy to uu failed (rsync exit 255): rsync: [sender] write error: Broken pipe (32) / rsync error: unexplained error (code 255) at io.c(883) [sender=3.2.8]`. A broad status request ended with `gate: the connection closed`. I used narrow host and request observations instead.

### What I learned

Both configurations have the same source tree fingerprint. The same staged snapshot can serve both requests. Their schedules and output labels stay independent.

### What was tricky to build

A client disconnect can occur before or after scheduling. I checked the per-client logs for a request id before retrying. The failed attempts had none.

### What warrants a second pair of eyes

Check the exact original scalar output and confirm the separate numeric field suite executes. The running Gate server has a different code hash from the current client.

### What should be done in the future

Collect receipts, validate timing record identities and implement the held-out provider edit and scan experiment.

### Code review instructions

Inspect the driver diff and compare the guide's character-mapping rule to `apps/common-lisp/src/world/characters.ts`. Use the archived validators before summarizing timing data.

### Technical details

The following commands launched the initial workers, then the individual retries and the format check.

```sh
tmux new-session -d -s clperf01-system -c /home/manuel/code/wesen/go-go-golems/compiler-toolkit 'set -e; (git worktree add -q --detach /tmp/ctk-clperf01-system 9b64a50 && cd /tmp/ctk-clperf01-system && npm ci --offline --ignore-scripts --no-audit --no-fund && npm run -s gate -- link ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/gate/52-measure.ts && PATH="/tmp/ctk-clperf01-system/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources tools/bench/uu.sh clperf01-system) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources/clperf01-system.log 2>&1' && tmux new-session -d -s clperf01-scalar -c /home/manuel/code/wesen/go-go-golems/compiler-toolkit 'set -e; (git worktree add -q --detach /tmp/ctk-clperf01-scalar 9b64a50 && cd /tmp/ctk-clperf01-scalar && npm ci --offline --ignore-scripts --no-audit --no-fund && npm run -s gate -- link ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/gate/53-paired.ts && PATH="/tmp/ctk-clperf01-scalar/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources tools/bench/uu.sh clperf01-scalar) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources/clperf01-scalar.log 2>&1'
tmux new-session -d -s 'clperf01-system-2' -c '/tmp/ctk-clperf01-system' '( PATH="/tmp/ctk-clperf01-system/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources tools/bench/uu.sh clperf01-system ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources/clperf01-system-2.log 2>&1'
tmux new-session -d -s 'clperf01-scalar-2' -c '/tmp/ctk-clperf01-scalar' '( PATH="/tmp/ctk-clperf01-scalar/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources tools/bench/uu.sh clperf01-scalar ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources/clperf01-scalar-2.log 2>&1'
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-014C--common-lisp-streams-pathnames-and-formatted-output/gate/57-format.ts && npm run -s gate -- plan test --base 9b64a50 --also cl/format --suites cl/format && tmux new-session -d -s 'clperf01-format' -c '/home/manuel/code/wesen/go-go-golems/compiler-toolkit' '( ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 9b64a50 --no-supersede --also cl/format --suites cl/format ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources/clperf01-format.log 2>&1'
```

## Step 2: Verify the independent field checks

Gate ran the patched comparison in r10553. The change touches the test driver only. All 25 Node tests passed, and the separate field worker completed and recorded the observable differences.

### Prompt Context

**User prompt**

See Step 1.

**Assistant interpretation**

Explain a slow request by matching phase, code path, host and object ownership to the same input.

**Inferred user intent**

Make each performance claim traceable to correct behavior on a reproducible workload.

### What I did

- Ran the planned `test --base 9b64a50 --no-supersede --also cl/format --suites cl/format` and retrieved [the complete record](../sources/r10553-format.txt).
- Checked task 3004 and updated the changelog.

### Why

Retain exact results in addition to the suite status. Recording a single boolean would obscure the independent rounding evidence.

### What worked

Case 9 printed the two expected strings. The field worker checked 303 results and 20 overflows in 323 pairs, with 281 identical printed strings, 42 different and 44 midpoint ties. These counts are distinct.

### What didn't work

The default log view contained only the last 40 lines, excluding the case record. Fetching `--tail 500` covered the complete job.

### What I learned

The character policy test previously prevented the field check from running even though the Node test harness itself showed no failures.

### What was tricky to build

The suite uses the process exit for the comparison in addition to the Node test count. Both have to pass.

### What warrants a second pair of eyes

Check whether additional string comparisons require a separate documented case rule before changing any application code.

### What should be done in the future

Move to the independent application trace while the ASDF and scalar workers run.

### Code review instructions

Compare `30-format.mjs` and `30-fields.mjs` with the JSON rows prefixed CHARACTER-CASE and FIELDS.

### Technical details

```sh
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r10553 cl/format@x64 --tail 500 > ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources/r10553-format.txt && grep -E 'CHARACTER-CASE|FIELDS |# (pass|fail) |ℹ (pass|fail)' ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources/r10553-format.txt | head && docmgr task check --ticket CTK-CL-PERF-01 --id 3004 && docmgr changelog update --ticket CTK-CL-PERF-01 --entry "Reconciled the mixed character case comparison and ran the independent field checks through Gate r10553."
```
