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

## Step 3: Freeze an independent application path

The character comparison landed at `9cfc6be`. I added an independent installed-application study using CL-PPCRE, Alexandria and ASDF. The new worker exercises the exact event report the project already uses. The input is a service trace with one rejected line and a macro provider that can change without a timestamp change.

### Prompt Context

**User prompt**

See Step 1.

**Assistant interpretation**

Explain a slow request by matching phase, code path, host and object ownership to the same input.

**Inferred user intent**

Make each performance claim traceable to correct behavior on a reproducible workload.

### What I did

- Wrote `scripts/03-events.mjs`, `scripts/03-events.py`, `scripts/03-timing.sh` and `gate/75-events.ts`. Followed the existing worker protocol for clocks, data fetch and artifact identity.
- Submitted r10606 against both native hosts with a separate SBCL control. Each process verifies the image, capture offsets, statistics before and after the edit, compile action sequence and complete close.

### Why

The clean scalar trial demonstrates arithmetic under a particular call boundary. The application adds real parsing, hashing, filesystem access and dependency revalidation. Pair a policy with the VM on identical saved bytes.

### What worked

[r10606](../sources/clperf01-probe.log) passed the three selected jobs including both architectures and the forced SBCL rebuild. The restored app took the intended native path for both versions, then released all links.

### What didn't work

No failed run in this step. The initial arithmetic repeat shows that the sign of the helper-only comparison is variable. Preserve both samples.

### What I learned

The clean r10551 worker on CPU 11 measured positive helper savings in five orders and negative in one. That differs from all six negative in r10529 on CPU 15. The robust observation is high call traffic, not a universal VM win.

### What was tricky to build

ASDF installs a new reader feature after loading CL-PPCRE. Settle that change before saving the application. Each worker edits a private copy of the cache and inputs so an earlier order cannot influence the next.

### What warrants a second pair of eyes

Check the service boundary at FIRST-REPORT. It includes Node startup, file access, installation, application call, printing and observation. The narrow phase counter sums do not include the entire parent interval.

### What should be done in the future

Collect the two-position rotation and index the three distinct studies. Report the peak and per-request quantities separately.

### Code review instructions

Read the events worker with the application directory, especially the independent offset computation and compiled file list. Review the source and pin digests in each raw record.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/64-asdf.ts && npm run -s gate -- link ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/gate/75-events.ts && npm run -s gate -- plan test --base 9b64a50 --also cl/perf-events,cl/asdf-events-reference --suites cl/perf-events,cl/asdf-events-reference && tmux new-session -d -s 'clperf01-probe' -c '/home/manuel/code/wesen/go-go-golems/compiler-toolkit' '( ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 9b64a50 --no-supersede --also cl/perf-events,cl/asdf-events-reference --suites cl/perf-events,cl/asdf-events-reference ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources/clperf01-probe.log 2>&1'
python3 ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/scripts/04-summary.py ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources/clperf01-scalar.jsonl > ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources/clperf01-scalar.tsv && python3 ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/scripts/01-payback.py ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources/clperf01-scalar.jsonl > ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources/clperf01-payback.tsv
```

## Step 4: Publish the matched baseline and index its evidence

Ran the published driver in `6ae49ca` and audited all three requests after the final ASDF worker exited. The project report is in `reference/01-measuring-the-cost-of-compiling-and-running-common-lisp-programs.md`. The complete article is also on go-go-parc main at `9d32224`.

### Prompt Context

**User prompt**

See Step 1.

**Assistant interpretation**

Explain a slow request by matching phase, code path, host and object ownership to the same input.

**Inferred user intent**

Make each performance claim traceable to correct behavior on a reproducible workload.

### What I did

- Verified the scalar, system and event-report packets through the existing auditors. Added `scripts/04-index.py` and the three checked tables under `sources/04-*`. A writer probe `python3 -c 'import csv,io; o=io.StringIO(); csv.writer(o,delimiter="\t",lineterminator="\n").writerow(["a",None,"b"]); print(repr(o.getvalue()))'` produced `'a\t\tb\n'`. I used a dash for unavailable fields to avoid ambiguous trailing separators.
- Preserved all JSONL rows. Stripped trailing spaces from the CPU activity lines in the human-readable state logs. Compared the ticket and Obsidian bodies before committing and pushing the one vault note.

### Why

The elapsed intervals have different meanings. Direct links from a worker identity and phase ordinal to the source line make each calculation reconstructible. The original inputs and the independent result checks remain available.

### What worked

`r10551` passed 928 scalar observations from 52 processes. `r10546` passed in 42:01 with one ASDF image producer plus 72 workers in six orders. `r10619` passed both application orders, including the timestamp-preserving edit. The index reports three requests, 130 workers and 1,953 phases.

### What didn't work

The selected native policy did not improve the held-out interaction. The first answer took 2.85 and 2.92 seconds compared with 2.20 and 2.68 for bytecode. It relinked eight units across the edit and the following answer. A timing neighbor reached 12.9% in this short study.

### What I learned

On restore, compiling all 1,052 units took 45.38 s through first output compared with 1.65 s for the VM. Unrestricted first entry deferred work into a later ASDF load taking 9.02 s. Observing only the first answer would have missed it.

### What was tricky to build

One harness records one line per phase, another records nested phase snapshots. The application counters are cumulative. Only the changes between observations should be attributed to one operation.

### What warrants a second pair of eyes

Verify the digest and name of the current application inputs before replaying. Check that a new mechanism supplies its own dynamic path expectations. The scalar check fixes the historical number of helper invocations.

### What should be done in the future

Use these controls for the integrated comparison in PERF-07. Retain both the conditional and never-payback cases.

### Code review instructions

Follow [the article](../reference/01-measuring-the-cost-of-compiling-and-running-common-lisp-programs.md) and [the request table](../sources/04-requests.tsv) to the original rows. The three Gate configurations are in CTK-CL-022, CTK-CL-RET6 and this ticket.

### Technical details

```sh
python3 ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/scripts/03-events.py audit ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources/clperf01-events.jsonl > ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources/clperf01-events.tsv
python3 ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/scripts/05-summary.py ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources/clperf01-system.jsonl > ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources/clperf01-system.tsv && python3 ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/scripts/04-index.py
```
