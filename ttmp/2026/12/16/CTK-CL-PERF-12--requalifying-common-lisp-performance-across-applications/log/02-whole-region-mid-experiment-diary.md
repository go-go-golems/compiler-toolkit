---
Title: Whole-region Mid experiment diary
Ticket: CTK-CL-PERF-12
Status: active
Topics:
    - testing
    - tooling
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Lab record for a separately implemented Mid graph service.
LastUpdated: 2026-12-16T22:54:54.963173872-05:00
WhatFor: Record experiments, implementation decisions and verification.
WhenToUse: Before repeating the direct Mid control or interpreting its timings.
---

# Whole-region Mid experiment diary

## Step 1: Isolate the traversal and preserve its caller contract

The [first installed campaign](../sources/clperf12-package-graph.tsv) recorded 2,140,194 generated invocations across 597 Lisp entries per sweep. The coordinator requested a separate hand-lowered control in CTK-CL-PERF-12. This diary covers that experiment. The main ticket diary covers the integrated language runs.

### Prompt Context

**User prompt (verbatim)**

> ok, create the tickets, for each Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
> Adjust when and if needed and update the design docs accordingly.
>
> Then work on them, in parallel if appropriate, and after each big milestone,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation**

Use the established dependency workload, mathematically independent answers and client protocol to ask how a single generated body affects execution cost. Keep the language implementation fixed.

**Inferred user intent**

Explore a consequential optimization opportunity with the current toolkit before designing a new compiler abstraction.

### What I did

Created `/tmp/ctk-perf12-region` from `c98f1c9` on `ctk/cl-perf-12-region`. Verified the instructions and API guidance were unchanged from the prior worktree. Read the [main guide](../design-doc/01-checking-the-compiler-against-sbcl-on-a-second-application-and-reviewing-the-toolkit.md), graph producer, Lisp worklist, closure oracle, two service programs, client, earlier Mid windows and current verifier. Created [the design](../design-doc/02-measuring-whole-region-execution-of-the-dependency-sweep-in-mid.md) and this dedicated diary through docmgr.

### Why

Changing the underlying algorithm would make an execution comparison ambiguous. The experiment keeps the sparse row order, queue discipline and reduction while studying one explicit representation and two transfer schedules.

### What worked

`npm install --offline --ignore-scripts --no-audit --no-fund` added 40 packages. `docmgr status --summary-only` identified the separate worktree. The existing service driver accepts an alternate worker command via `serve(..., driver=...)` and performs all exact output comparisons. The verified native subset admits fixed and masked integer memory accesses. The measured graph fits 3,332 words with power-of-two capacities and three-bit shifts.

### What didn't work

The initial workspace inspection `ls -ld node_modules tools/gate/node_modules` reported `ls: cannot access 'node_modules': No such file or directory` and `ls: cannot access 'tools/gate/node_modules': No such file or directory`. An offline root workspace installation supplied the dependencies. One display pipeline, `git ls-tree -r --name-only c98f1c9 | grep "CTK-CL-PERF-12--" | cut -c1-150 | head -52`, stopped the upstream display early with `cut: write error: Broken pipe`. Reading the ticket directories directly resolved the display issue. An early attempt to quote those two diagnostics in a JavaScript writing helper yielded `SyntaxError: Invalid or unexpected token`. I changed that text to a template literal. The failed attempt executed no workspace command.

### What I learned

An equal affected set cannot establish equal queue order. The constructor prepends each neighbor, so the revised representation must reverse every row during conversion.

### What was tricky to build

A single-sweep request must cross the channel once under both schedules. One schedule will call the same range export 149 times while retaining the total in the shared frame. The other will call it once. Both plans include the same initial pack and final scalar conversion.

### What warrants a second pair of eyes

Check the masked-address proof, dynamic query bounds, distinction between weighted sums and identities, and what the independent control can establish about the actual Lisp compiler.

### What should be done in the future

Run the minimal native-loop probe on uu and bling. Implement the range and test changed data under the same handle before measuring.

### Code review instructions

Read the index constructor and reduction in `scripts/02-impact.lisp`, then sections 2 and 3 of the design. Compare frozen identities in `sources/02-answers.json`. Look at `packages/run/src/native/window-image.ts` before proposing a new interface.

### Technical details

```sh
git worktree add -b ctk/cl-perf-12-region /tmp/ctk-perf12-region c98f1c9
cd /tmp/ctk-perf12-region
npm install --offline --ignore-scripts --no-audit --no-fund
docmgr status --summary-only
git status --short --branch
docmgr doc add --ticket CTK-CL-PERF-12 --doc-type design-doc --title 'Measuring whole-region execution of the dependency sweep in Mid'
docmgr doc add --ticket CTK-CL-PERF-12 --doc-type log --title 'Whole-region Mid experiment diary'
docmgr doc relate --doc ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/design-doc/02-measuring-whole-region-execution-of-the-dependency-sweep-in-mid.md --file-note "ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/02-impact.lisp:Preserve the two ordered worklists and scalar reduction" --file-note "ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/02-answer.py:Verify all module memberships and the pinned projection" --file-note "ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/02-drive.py:Reuse the exact first response, FULL, REPORT, SWEEP and PING client" --file-note "packages/mid/src/control.ts:Express loops with typed labels" --file-note "packages/run/src/native/window-image.ts:Enforce the memory range proof and native subset"
set -e
docmgr doctor --ticket CTK-CL-PERF-12 --stale-after 30
for f in ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/design-doc/02-measuring-whole-region-execution-of-the-dependency-sweep-in-mid.md ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/log/02-whole-region-mid-experiment-diary.md; do
 rg -o --no-filename --replace '$1' '\]\(([^)# ]+)\)' "$f" | while read -r link; do
    test -f "$(dirname "$f")/$link" || { echo "missing $f $link"; exit 1; }
 done
done
wc -w ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/design-doc/02-measuring-whole-region-execution-of-the-dependency-sweep-in-mid.md ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/log/02-whole-region-mid-experiment-diary.md
```

## Step 2: Probe a masked loop and implement a reusable range export

The pre-implementation design commit is `959d311`. A minimal check precedes the full emitter because the native verifier checks address form again after target selection.

### Prompt Context

**User prompt**

See Step 1.

**Assistant interpretation**

Implement the sparse representation in existing Mid and Run APIs and verify the control paths through the repository scheduler.

**Inferred user intent**

Obtain a real hand-lowered program with the same data and traversal, preserving the ability to identify limitations of its comparison with Lisp.

### What I did

Added the [loop probe](../scripts/60-probe.mjs) and [ticket Gate file](../gate/66-region.ts). After `r11431` passed, added [the Mid emitter](../scripts/60-region.mjs), [service](../scripts/60-service.mjs) and [fresh-process driver](../scripts/60-drive.py). The service constructor times loading, hashing, parsing, converting, lowering, optimizing and linking independently. Every invocation shares the same checked frame. The control client swaps in changed relations without relinking.

### Why

Coupling the interval and seed in three header words lets both schedules execute the same code. Reusing `02-drive.py` keeps the original first response, full sets, scalar checks, cached PING and process accounting. `05-time.sh` already accepts a study and appends the label and revision. No new launcher is necessary.

### What worked

The [probe receipt](../sources/60-probe.txt) passed on Linux x86-64 and Arm64 with checks enabled. Reusing a handle with a changed range and a value above 32 bits worked. `gate plan test` selected only the two requested items. The complete `r11529` check was submitted with supersession disabled. The planner showed both items at rank one behind live jobs. The final checkpoint will include the additional explicit row-order assertion and timing argument order.

### What didn't work

`npm run -s gate -- plan test --base c98f1c9 --suites cl/region-probe --no-supersede` printed `gate: unknown argument --no-supersede`. Planning does not submit requests. I removed that flag on the plan alone. The first sandboxed `npm run -s gate -- plan test --base c98f1c9 --suites cl/region-probe` then failed at `git -C /tmp/ctk-perf12-region add -A` with `error: unable to create temporary file: Read-only file system` and `fatal: adding files failed`. The same preview with git metadata write permission succeeded. The real request retained `--no-supersede`.

### What I learned

The structure of the sparse index is sufficient to express the queue through typed block parameters. The visited marks and queued words can stay inside a single verified frame. The request protocol still dominates a very small synthetic arithmetic probe, so the probe has no timing interpretation.

### What was tricky to build

Forcing the scalar reduction to overwrite the forward mask with the intersection makes the exact data available without a second reference algorithm. The previous backward FIFO contents remain available before the next request. In check mode a prepend implementation also compares the positions of every encoded row in both directions.

### What warrants a second pair of eyes

Review the index and address type conversions, especially the dynamic width of sums, the cursor after the final edge and the arity of each loop block. The only host work between queries is endpoint advancement and counted entry.

### What should be done in the future

Run the isolated measurement, inspect both host verdicts, archive the raw observations and check the final configuration. No timing is a correctness criterion.

### Code review instructions

Start at `60-drive.py:changed` and compare the three explicit traces. Follow `run` in the service process, then `emitRange` and its nested emitter. Locate the invocation count check in `verify` and the identity check in `02-drive.py:sweep`.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/gate/66-region.ts
npm run -s gate -- plan test --base c98f1c9 --suites cl/region-probe --no-supersede
npm run -s gate -- plan test --base c98f1c9 --suites cl/region-probe
tmux new-session -d -s perf12-region-60-probe -c /tmp/ctk-perf12-region 'ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base c98f1c9 --suites cl/region-probe --no-supersede > ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/60-probe.txt 2>&1'
tmux new-session -d -s perf12-region-60-graph -c /tmp/ctk-perf12-region 'ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base c98f1c9 --suites cl/region --no-supersede > ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/60-graph.txt 2>&1'
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate explain r11529
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate hosts
```

## Step 3: Count logical work independently and submit fresh comparisons

Commit `476da28` added the Mid emitter, service, driver and the two-host Gate workload. I used the queue time to separate algorithm work from measured runtime, then saved the first architecture's evidence.

### Prompt Context

**User prompt**

See Step 1.

**Assistant interpretation**

Make the experiment auditable even when one timing block is too short to estimate much about a deployment.

**Inferred user intent**

Determine whether a coherent compiler region merits investigation without conflating a hand-written lowering and actual Common Lisp performance.

### What I did

Recomputed enqueues and degree-weighted edge counts from the independent reachability answer matrix in [`60-audit.py`](../scripts/60-audit.py). Added an offline worker reader with response, invocation and source identities. Reused the PERF-07 receipt verifier. Submitted the single-response phase as `r11532` and the final, strengthened ordered-row inspection on both architectures as `r11534`. The [guide](../design-doc/02-measuring-whole-region-execution-of-the-dependency-sweep-in-mid.md) records the workload counts, measurement clocks and reproduction commands.

### Why

The edge count per search varies with the reachable set. Charging each search for every edge or treating 149 native entries as 149 client round trips would misstate the work. Only the endpoint schedule changes between these two native modes.

### What worked

Both the [Arm64 job](../sources/60-graph-arm64.txt) and [x64 job](../sources/60-graph-x64.txt) of [`r11529`](../sources/60-graph.txt) checked all membership pairs twice per schedule across check modes. The cycle edit gave 977 and reversing the relation's input order retained 800 while changing the queue. Separately, [the logical workload](../sources/60-work.tsv) yielded 12,280 enqueues per direction with 80,314 and 73,441 visits to adjacency entries. Regenerating that table and comparing it with `cmp` succeeded. The checkpoint preview selected only the two desired architecture jobs.

### What didn't work

The x64 half of the graph check remained queued after the Arm64 job returned. Gate reported the shared host load and scheduling constraints. I left both requests intact. The two-host test passed after 26 minutes and 1 second including the queue. The measurement was still queued.

### What I learned

A 149-call service reaches 596 invocations after the first sweep, 298 primer requests and one repeated sweep. Its single-call peer reaches 300. Both return the same two sweep replies. The cached control enters neither native body.

### What was tricky to build

Splitting readiness into worker-owned phases and a client-owned remainder keeps startup visible. The SBCL producer is outside its service lifetime. The direct Mid construction occurs inside each fresh service.

### What warrants a second pair of eyes

Check the direction swap in `workload` when deriving the number of times a queue row is scanned. Also check that the worker reader requires full evidence for all six orders before aggregating any timing.

### What should be done in the future

Archive both checkpoint reports and the full timing evidence. Use the observed single-response spread to decide whether to add the planned longer matched block.

### Code review instructions

Read both directional rows in `60-work.tsv`. Confirm the load and store arithmetic against the emitted search and reduction loops. Compare the original service protocol in `02-drive.py` with `60-drive.py:verify`.

### Technical details

```sh
tmux new-session -d -s clperf12-region-once -c /tmp/ctk-perf12-region 'PATH="/tmp/ctk-perf12-region/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-perf12-region/ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources tools/bench/uu.sh clperf12-region-once 1 > ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/clperf12-region-once.log 2>&1'
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r11529 cl/region@arm64 > ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/60-graph-arm64.txt 2>&1
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r11529 cl/region@x64 > ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/60-graph-x64.txt 2>&1
python3 -B ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/60-audit.py --workload > ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/60-work.tsv
docmgr doc relate --doc ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/design-doc/02-measuring-whole-region-execution-of-the-dependency-sweep-in-mid.md --file-note "ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/60-region.mjs:Emit typed queue and reduction loops over a disjoint checked layout" --file-note "ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/60-service.mjs:Own one mapping and the endpoint schedules" --file-note "ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/60-drive.py:Compare every membership and mutation against the closure oracle" --file-note "ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/60-audit.py:Audit work, measurements and gate receipts" --file-note "ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/gate/66-region.ts:Link the two-host checks and reserved-core measurement"
npm run -s gate -- plan checkpoint --base c98f1c9
tmux new-session -d -s perf12-region-60-checkpoint -c /tmp/ctk-perf12-region 'ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base c98f1c9 --no-supersede > ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/60-checkpoint.txt 2>&1'
python3 -B ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/60-audit.py --workload | cmp - ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/60-work.tsv
```

## Step 4: Compare call schedules under two service lifetimes

Commit `51f029a` archived the graph correctness and logical work. Three timing jobs then produced 54 worker records. I kept both single-reply results and a long block, with separate signed contrasts and load reports.

### Prompt Context

**User prompt**

See Step 1.

**Assistant interpretation**

Compare the ability to execute the same lowered graph computation under one or many native transfers. Keep the first response and repeated service behavior distinct.

**Inferred user intent**

Use the current backend to identify a plausible region-design opportunity while retaining the substantial cost of constructing a fresh service.

### What I did

Inspected [r11532](../sources/clperf12-region-once.log). The per-query arm and SBCL differed by roughly the time of one cached response. Submitted [r11537](../sources/clperf12-region-batch.log) with the same 149 replies per block as the number of modules in the primer. The first job's load record showed 11.7% activity on another CPU in the same L3 group. Submitted one independent [r11539](../sources/clperf12-region-recheck.log) using the original scope. Extended the offline reader to expose the first post-primer exchange and median of the others. Added the three tables, phase costs, setup asymmetry and limitations to [the design](../design-doc/02-measuring-whole-region-execution-of-the-dependency-sweep-in-mid.md).

### Why

A one-command measurement can reflect the state of the calling service as much as the generated code. All three jobs kept the original service, endpoint conversion, ordering, FASL producer and client. I checked the actual files against `476da28`. Only analysis and evidence changed since the first timing submission.

### What worked

[The three receipts](../sources/60-jobs.tsv) bind the head, snapshot, CPU, duration, input records and verified TSV. All three jobs passed. Medians for one whole call were 479.173, 455.648 and 472.009 microseconds per checked reply. Corresponding per-query medians were 768.163, 521.014 and 775.893. SBCL medians were 719.903, 713.632 and 720.858. The initial checkpoint report on [x64](../sources/60-checkpoint-x64.txt) passed. The reader reproduced every table in the offline check.

### What didn't work

The hypothesis that one can assign a fixed per-entry cost did not survive the longer block. The paired median per additional entry changed from 1,933 ns to 433 ns and then 2,044 ns. No timed job failed. I kept the original load disturbance visible and its evidence intact. Only trailing horizontal whitespace was removed from the text state files.

### What I learned

The [149-reply workers](../sources/clperf12-region-batch.tsv) directly exhibit the effect. Each per-query worker's first post-primer sweep was slower than its median of the remaining 148 sweeps. A cached reply also changed, though by less. The counters do not identify an optimizer transition or a specific hardware cause.

### What was tricky to build

The service clocks include client bookkeeping around the block but exclude it between each pair of individual exchange timestamps. A worker's first reply after launch, first active reply after priming and median of later replies are three different quantities. Aggregate each across six workers without pooling correlated commands.

### What warrants a second pair of eyes

Audit every row of the signed query versus whole contrasts. Verify the phase clocks, especially the roughly 512 ms outside the seven whole-worker preparation timers. The direct control has no Lisp runtime or exposed Lisp heap. Projecting this timing onto an actual Lisp program would overstate what was tested.

### What should be done in the future

Finish the Arm64 checkpoint. Hand the results and all unsupported assumptions to the coordinator for the application qualification report.

### Code review instructions

Start at `60-jobs.tsv`. Recompute the reader outputs. Read `60-audit.py:describe` and `02-drive.py:sweep` to check the timer scopes. The raw JSONL, receipt, launch and CPU state are retained under each common prefix.

### Technical details

```sh
tmux new-session -d -s clperf12-region-batch -c /tmp/ctk-perf12-region 'PATH="/tmp/ctk-perf12-region/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-perf12-region/ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources tools/bench/uu.sh clperf12-region-batch 149 > ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/clperf12-region-batch.log 2>&1'
tmux new-session -d -s clperf12-region-recheck -c /tmp/ctk-perf12-region 'PATH="/tmp/ctk-perf12-region/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-perf12-region/ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources tools/bench/uu.sh clperf12-region-recheck 1 > ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/clperf12-region-recheck.log 2>&1'
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate status r11532 > ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/clperf12-region-once.receipt.txt
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate status r11537 > ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/clperf12-region-batch.receipt.txt
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate status r11539 > ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/clperf12-region-recheck.receipt.txt
sed -i 's/[ \t]*$//' ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/clperf12-region-*.state.txt
set -e
python3 -B ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/60-audit.py ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/clperf12-region-once.jsonl > ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/clperf12-region-once.tsv
python3 -B ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/60-audit.py --pairs ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/clperf12-region-once.jsonl > ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/clperf12-region-once-pairs.tsv
python3 -B ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/60-audit.py --medians ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/clperf12-region-once.jsonl > ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/clperf12-region-once-medians.tsv
set -e
python3 -B ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/60-audit.py ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/clperf12-region-batch.jsonl > ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/clperf12-region-batch.tsv
python3 -B ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/60-audit.py --pairs ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/clperf12-region-batch.jsonl > ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/clperf12-region-batch-pairs.tsv
python3 -B ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/60-audit.py --medians ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/clperf12-region-batch.jsonl > ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/clperf12-region-batch-medians.tsv
set -e
python3 -B ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/60-audit.py ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/clperf12-region-recheck.jsonl > ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/clperf12-region-recheck.tsv
python3 -B ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/60-audit.py --pairs ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/clperf12-region-recheck.jsonl > ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/clperf12-region-recheck-pairs.tsv
python3 -B ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/60-audit.py --medians ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/clperf12-region-recheck.jsonl > ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/clperf12-region-recheck-medians.tsv
python3 -B ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/60-audit.py --receipts ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/clperf12-region-once.jsonl ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/clperf12-region-batch.jsonl ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/clperf12-region-recheck.jsonl > ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/60-jobs.tsv
set -e
python3 -B ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/60-audit.py --workload | cmp - ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/60-work.tsv
for label in once batch recheck; do
  stem=ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/clperf12-region-$label
  python3 -B ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/60-audit.py --medians "$stem.jsonl" | cmp - "$stem-medians.tsv"
  python3 -B ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/60-audit.py --pairs "$stem.jsonl" | cmp - "$stem-pairs.tsv"
done
python3 -B ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/60-audit.py --receipts ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/clperf12-region-once.jsonl ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/clperf12-region-batch.jsonl ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/clperf12-region-recheck.jsonl | cmp - ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/60-jobs.tsv
git diff --quiet 476da28 -- ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/60-{service.mjs,region.mjs,drive.py} ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/gate/66-region.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate explain r11534
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r11534 cl/region@x64 > ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/60-checkpoint-x64.txt 2>&1
```

## Step 5: Close the two-host checkpoint and deliver the experiment

Commit `910ee60` collected timing evidence and revised the guide. The [final checkpoint](../sources/60-checkpoint.txt) for tree `1114ff4c38167819` then passed on both architectures.

### Prompt Context

**User prompt**

See Step 1.

**Assistant interpretation**

Preserve the final evidence from both hosts and remove the worktree-local configuration once the jobs finish.

**Inferred user intent**

Keep the comparison reproducible without changing the shared test schedule or the production compiler.

### What I did

Retrieved [Arm64 job j11536](../sources/60-checkpoint-arm64.txt) and compared the output lines with [x64 job j11535](../sources/60-checkpoint-x64.txt). Included both links in the design. Verified that `66-region.local.ts` was the only local configuration before unlinking it.

### Why

The initial test ran before the stronger row-order inspection. The checkpoint proves that check ran on both architectures and with both toolkit check settings.

### What worked

Gate reported `2 items, 2 run, 0 shared, 0 already proven`. Each host log contains four complete graph results and twelve control graph observations. Each complete graph result includes both response digests, the correct sweep total and a released window. The cleanup command printed `removed .gate.d/66-region.local.ts`.

### What didn't work

No checkpoint job failed. Bling waited for a core while the full language jobs ran. The final elapsed time of 23 minutes 25 seconds includes that queue wait.

### What I learned

Both targets used the same frame. The linked object sizes differ substantially, which can reflect binary packaging and gives no direct instruction count or performance comparison.

### What was tricky to build

The test and checkpoint shared a suite name. Their recorded tree identifiers and Gate configurations distinguish their scopes. The timing jobs recorded the final worker sources even though the offline analysis changed later.

### What warrants a second pair of eyes

Check that the qualification report treats this implementation as a hand-lowered control. Host transfer counts refer to the experiment's export and cannot be converted into a guaranteed Lisp speedup.

### What should be done in the future

The coordinator owns the article, delivery, and any decision about a compiler implementation. Any follow-up region proposal needs a proof for the actual typed data, effects, aliases, observations and lifetime requirements of the Lisp program.

### Code review instructions

Read design sections 5 and 6, then compare the two checkpoint logs. Run the documented receipt and summary checks from the worktree. The only code introduced by the experiment is inside this ticket.

### Technical details

```sh
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r11534 cl/region@arm64 > ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/60-checkpoint-arm64.txt 2>&1
ls -l .gate.d/*.local.ts
npm run -s gate -- unlink
test ! -L .gate.d/66-region.local.ts
git diff --check c98f1c9..HEAD
set -e
docmgr doctor --ticket CTK-CL-PERF-12 --stale-after 30
for f in ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/design-doc/02-measuring-whole-region-execution-of-the-dependency-sweep-in-mid.md ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/log/02-whole-region-mid-experiment-diary.md; do
 rg -o --no-filename --replace '$1' '\]\(([^)# ]+)\)' "$f" | while read -r link; do
    test -f "$(dirname "$f")/$link" || { echo "missing $f $link"; exit 1; }
 done
done
wc -w ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/design-doc/02-measuring-whole-region-execution-of-the-dependency-sweep-in-mid.md ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/log/02-whole-region-mid-experiment-diary.md
```
