---
Title: Measurement and implementation diary
Ticket: CTK-CL-PERF-08
Status: active
Topics:
    - testing
    - tooling
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Implementation evidence and decisions for CTK-CL-PERF-08
LastUpdated: 2026-12-16T15:14:17.006703359-05:00
WhatFor: Record the work and its validation
WhenToUse: Before resuming implementation or interpreting the measurements
---

# Implementation diary

## Step 1: Establish the attribution boundary and freeze the first experiment

The earlier release study measured the complete answer, its interactions with the native runtime and slow responses containing collection. The missing information was which code remained interpreted and which operations reached the host. I opened PERF-08 and PERF-12 on the coordinator branch and assigned PERF-09, PERF-10 and PERF-11 to separate worktrees from `23216db`.

### Prompt Context

**User prompt (verbatim)**

> ok, create the tickets, for each Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
> Adjust when and if needed and update the design docs accordingly.
>
> Then work on them, in parallel if appropriate, and after each big milestone,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation**

Explain the measured SBCL gap by following actual work in the restored Lisp application.

**Inferred user intent**

Make each performance claim traceable to correct behavior on a reproducible workload.

### What I did

I read the CL-016 activation observer, the PERF-07 service driver, the call loop in `Machine.invoke`, its guard checks in `linkage.matches` and the image installation sequence. I wrote an intern guide with a falsifiable first intervention and added a real two-mode register and host-call probe to the ticket.

### Why

An application-only deployment still performs more than 23,000 VM dispatches per request. Counting generated invocations or guessing which library owns this work cannot resolve the cause.

### What worked

Gate accepted `r11134` on snapshot `a4f1722b8ca9b2b1`. On x64 the small program executed twelve VM steps, or four VM steps and four compiled service requests. Both selected the named HEAD-OF function and invoked CAR once. The independent public totals matched. All 32 relative links checked in the ticket resolved at this stage.

### What didn't work

While locating the existing hooks, `rg -n 'profile\\(|\\b[Pp]rofil(e|er|ing)\\b|[Vv]isits|dispatch\\b' apps/common-lisp/src/world/machine.ts apps/common-lisp/src/session.ts apps/common-lisp/src/world/session.ts` reported `rg: apps/common-lisp/src/session.ts: No such file or directory (os error 2)`. The implementation is in `src/world/session.ts`. A display command, `grep 'PERF-01 event oracle' ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/design-doc/01-finding-time-and-work-in-compiled-lisp-services-before-choosing-an-optimization.md | true`, printed `grep: write error: Broken pipe`. Reading the lines directly and checking the links confirmed the path. The arm64 probe was initially queued behind the older checkpoint.

### What I learned

The call notification hook can be queried by a guard that never invokes the procedure. It cannot serve as a direct call counter. The existing link selection callback and phase observer also have consequences for native code. I chose a session-scoped observer of the actual step and host procedures for this research pass.

### What was tricky to build

An entry decision sees the span of an individual lambda. An installation decision concerns its complete program. Within one unchanged image a pool position and local function id distinguish both even when source spans are shared. Fresh loads must prove identity before using that position.

### What warrants a second pair of eyes

Check the distinction between the static name of a call and the actual host procedure selected after redirection. Cross-check counters before interpreting any duration.

### What should be done in the future

Run identical workers with the observed program and with no observer. Feed measured paths to the implementation designs and reserve a second application for independent qualification.

### Code review instructions

Start at [the design](../design-doc/01-finding-time-and-work-in-compiled-lisp-services-before-choosing-an-optimization.md), [the probe](../scripts/00-probe.mjs) and [its x64 log](../sources/00-probe-x64.txt). The existing calibration and release evidence is in the sibling PERF-07 ticket.

### Technical details

```sh
docmgr ticket create --ticket CTK-CL-PERF-08 --topics testing,tooling --title 'Attributing the Common Lisp performance gap with SBCL' && docmgr doc add --ticket CTK-CL-PERF-08 --doc-type design-doc --title 'Finding time and work in compiled Lisp services before choosing an optimization' && docmgr doc add --ticket CTK-CL-PERF-08 --doc-type log --title 'Measurement and implementation diary'
docmgr task add --ticket CTK-CL-PERF-08 --text 'Identify the baseline, the command protocol and the limits of the SBCL comparison' && docmgr task add --ticket CTK-CL-PERF-08 --text 'Check dispatch, host calls and service attribution independently on both hosts' && docmgr task add --ticket CTK-CL-PERF-08 --text 'Rank the observed work and run a matched intervention on the same image' && docmgr task add --ticket CTK-CL-PERF-08 --text 'Revise the downstream designs, publish the decision and retain the raw receipts'
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/gate/76-attribution.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 23216db --no-supersede --also cl/attribution-probe --suites cl/attribution-probe
remarquee upload bundle ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/design-doc/01-finding-time-and-work-in-compiled-lisp-services-before-choosing-an-optimization.md --name "CTK-CL-PERF-08 Measuring the application gap" --remote-dir "/ai/2026/12/16/Compiler-Toolkit/Common-Lisp/Performance" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
```

## Step 2: Recover the actual work and test the highest-dispatch file twice

I followed a report through the production machine and repeated the same deployment comparison on a second prepared image. Both showed that compiling the busiest file eliminated interpreted work and increased elapsed time.

### Prompt Context

**User prompt**

See Step 1.

**Assistant interpretation**

Explain the measured SBCL gap by following actual work in the restored Lisp application.

**Inferred user intent**

Make each performance claim traceable to correct behavior on a reproducible workload.

### What I did

- `779148f` records the guide and minimal probe. `dff0225` supplies a block-scoped census and reuses the existing event request harness. `0dc91bf` connects the next three designs.
- Replayed the exact workload counts from both Gate hosts, checked their identities and produced uninstrumented tables independently for `r11142` and `r11144`. Built `scripts/03-audit.py` on the same receipt checker that qualifies PERF-07.
- Shared the two repetition closures and their callers with the three implementation owners.

### Why

Registration, execution frequency, dynamic host calls, instruction count and the profitability of compiling a function are different quantities. Policy needs an experiment which varies what is compiled while holding the image and answers fixed.

### What worked

`r11134` and `r11137` passed on both targets, including the existing service. Over two x64 reports the instrument observed 50,388 VM dispatches, 5,989 host calls and 1,270 entered frames, with no unattributed host call. The arithmetic for the native-service channel and the dynamic hosts reconciled on both architectures. The two biggest repetition closures contributed 18,936 dispatches per two reports. Selecting that file saved 9,468 VM dispatches per report in all eight paired orders.

### What didn't work

All eight selected workers were slower, adding 450 to 1,776 ms per 1,000 requests. The median paired difference was +1,331 ms. An exploratory display call was malformed at the tool layer (the statement ended in a semicolon before a closing parenthesis, `SyntaxError: missing ) after argument list`), so I reran the command with the extra semicolon removed. No shell command was executed by the failed tool call.

### What I learned

Dynamic transfers increased by 1,416 invocations and 1,848 services per request. The new path also carried 4,128 input and 1,968 output words. The gain in dispatch count alone would have led to the wrong deployment choice.

### What was tricky to build

Profile observations begin after restore and the primer at a quiescent boundary. The calls internal to a host entry can be nested. Resolving a host name at a bytecode call site is insufficient for counting actual calls.

### What warrants a second pair of eyes

The identity of a function requires the exact image, its pool and the local function number. A profiled program ordinal has no cross-image meaning on its own. The two campaigns deliberately prepared independent images.

### What should be done in the future

Use CPU sampling as a separate diagnostic to distinguish time in the execution loop from time in transfers, collection and operations. Keep the controls uninstrumented and retain the negative result.

### Code review instructions

Read `01-ledger.mjs` and the conservation checks in `01-drive.py`. Inspect the sorted work reports, then read individual worker rows and `03-replay.tsv`. All policies saw complete identical answers for each fixed input.

### Technical details

```sh
tmux new-session -d -s 'clperf08-files' -c '/home/manuel/code/wesen/go-go-golems/compiler-toolkit' '( PATH="$PWD/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT="$PWD/ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/sources" tools/bench/uu.sh clperf08-files ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/sources/clperf08-files.log 2>&1'
tmux new-session -d -s 'clperf08-replicate' -c '/home/manuel/code/wesen/go-go-golems/compiler-toolkit' '( PATH="$PWD/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT="$PWD/ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/sources" tools/bench/uu.sh clperf08-replicate ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/sources/clperf08-replicate.log 2>&1'
python3 -B ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/scripts/02-read.py  ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/sources/clperf08-files.jsonl > ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/sources/clperf08-files.tsv && python3 -B ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/scripts/02-read.py --pairs ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/sources/clperf08-files.jsonl > ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/sources/clperf08-files.pairs.tsv && python3 -B ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/scripts/02-read.py --work ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/sources/clperf08-files.jsonl > ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/sources/clperf08-files.work.txt
python3 -B ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/scripts/02-read.py  ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/sources/clperf08-replicate.jsonl > ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/sources/clperf08-replicate.tsv && python3 -B ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/scripts/02-read.py --pairs ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/sources/clperf08-replicate.jsonl > ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/sources/clperf08-replicate.pairs.tsv && python3 -B ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/scripts/02-read.py --work ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/sources/clperf08-replicate.jsonl > ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/sources/clperf08-replicate.work.txt
python3 -B ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/scripts/03-audit.py > ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/sources/03-replay.tsv
docmgr task check --ticket CTK-CL-PERF-08 --id 6rxe,8xwi
```

## Step 3: Sample the service and measure perturbation independently

I supplemented the exact work counts with statistical profiles of a complete request block. This distinguishes ordinary value accesses from collector work and measures how much time the instrument adds.

### Prompt Context

**User prompt**

See Step 1.

**Assistant interpretation**

Explain the measured SBCL gap by following actual work in the restored Lisp application.

**Inferred user intent**

Make each performance claim traceable to correct behavior on a reproducible workload.

### What I did

- `64eb543` commits the original two paired campaigns and their audit.
- Probed Node's local inspector on uu. `r11199` confirmed that the current Node build completes the local profiler callbacks synchronously and provides sample and node vectors. Only this ticket's observer depends on that fact.
- Added an optional service worker that records samples only between the two REPORT snapshots. It attributes one leaf per sample and retains the nearest machine action as a separate view. Collected four orders with unprofiled workers as controls in `r11209`. Updated the independent replay to verify the timing receipt, image and every row.

### Why

Charging a clock at every step can distort the ranking of instructions. A statistical sample has less dependence on instruction count. Measuring both policies with and without the profiler reveals the scale of perturbation.

### What worked

The 16 workers agreed within each pair on instructions, calls, native transfers, live bytes and allocations. VM self samples were concentrated in `machine.ts` (44.55%) and `heap.ts` (28.99%). A 7.96% share for `Heap.kind` distinguishes ordinary word classification from compacting the arena. On the selected path, `native-frame.ts` accounted for 8.25%.

### What didn't work

Profiling added a paired median 585 ms to the VM and 523 ms to the selected deployment for a 1,000-request block. I retained the original observer-free comparisons as the speed measurements. A diagnostic display `for i in vm selected; do grep "^$i" ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/sources/clperf08-samples.tsv |grep -E 'block_ms|sample_count|\sfile |\sleaf ' | grep -E 'block_ms|sample_count|machine.ts|heap.ts|garbage coll|frame.ts'|head -13|cut -f1-5;done` emitted `grep: write error: Broken pipe` when head closed the pipe. The reader had already written the complete table and the receipt replay compared it byte for byte.

### What I learned

The Node row labelled garbage collector accounts for only a small fraction of the samples. Lisp collection is implemented by ordinary methods and includes roots provided by other components. Attributing all of heap.ts to collection would be incorrect.

### What was tricky to build

A sampled worker also emits statistics through the request stream. Start and stop at the correct snapshot, and never include time spent encoding the resulting profile in the earlier decisions. Empty symbols in a native stack are retained and labelled unknown.

### What warrants a second pair of eyes

Check the known blind spots of a JavaScript sampling profile, especially anonymous native or host frames. Compare across deployments using the paired blocks, not by subtracting shares from different totals.

### What should be done in the future

Target guarded reads, checked interaction with suspended callers and the selection policy. The downstream designs now have actual hot file names and per-request costs.

### Code review instructions

Read `04-sample.mjs` for the source of each row and `04-read.py` for the separate file, leaf and nearest-frame totals. The first part of `03-replay.tsv` lists both independent timings and the diagnostic.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/gate/89-profile.ts
tmux new-session -d -s 'ctk-08-prof' -c '/home/manuel/code/wesen/go-go-golems/compiler-toolkit' '( ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base dff0225 --no-supersede --also cl/profile-probe --suites cl/profile-probe ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/sources/04-probe.log 2>&1'
npm run -s gate -- unlink 88-impact.local.ts
tmux new-session -d -s 'clperf08-samples' -c '/home/manuel/code/wesen/go-go-golems/compiler-toolkit' '( PATH="$PWD/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT="$PWD/ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/sources" tools/bench/uu.sh clperf08-samples ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/sources/clperf08-samples.log 2>&1'
python3 -B ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/scripts/04-read.py ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/sources/clperf08-samples.jsonl > ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/sources/clperf08-samples.tsv
python3 -B ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/scripts/03-audit.py > ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/sources/03-replay.tsv
```

## Step 4: Publish the two studies and identify the next experiments

I reconciled the exact census, deployment comparisons and profile campaign. The resulting article covers the intervention, the cost of the measurement itself and the limits on interpreting a sampling profile.

### Prompt Context

**User prompt**

See Step 1.

**Assistant interpretation**

Explain the measured SBCL gap by following actual work in the restored Lisp application.

**Inferred user intent**

Make each performance claim traceable to correct behavior on a reproducible workload.

### What I did

- Consolidated the evidence from `da31673` in section 6 of the guide. Replayed `03-audit.py` after the new service client merged.
- Wrote the technical chapter, published it to go-go-parc main at `a7db86b` and closed this workstream in `d304283`. Uploaded the guide and chapter under a new implementation name.

### Why

The evidence needs to distinguish file ranking from a valid performance policy. The following implementation owners used the exact functions rather than relying on a naming heuristic.

### What worked

All 53 internal link checks passed. The vault article contains 3,496 words by the publication script's count. The upload receipt confirms `CTK-CL-PERF-08 Measuring the application gap - Implementation.pdf`.

### What didn't work

An inspection command `grep '^selected' clperf08-samples.tsv|grep -E 'window_ms|sample_count|\sleaf .*#resume|\sfile [[:(]]'|cut -f1-3|head -7` emitted `grep: Unmatched [, [^, [:, [., or [=` and `grep: write error: Broken pipe`. I repeated the display with an awk predicate on the second tab-separated field. It confirmed the unlabelled share of 4.83%.

### What I learned

The simultaneous PERF-11 random-state control in `r11243` reproduced the same nonrandom work on both architectures. The image digest remains necessary for reusing an observation.

### What was tricky to build

Publisher and guide links refer to two different locations. The implementation bundle renders the visible cross-reference text and the vault uses its own article links.

### What warrants a second pair of eyes

Inspect the separation between exact observed steps, sample shares and total elapsed time in the three tables. The campaigns use different images.

### What should be done in the future

Recheck on the integrated release with fixed random-state input. Retain the main application and independent graph controls.

### Code review instructions

Follow the [guide](../design-doc/01-finding-time-and-work-in-compiled-lisp-services-before-choosing-an-optimization.md) from the saved image boundary to the raw receipts.

### Technical details

```sh
python3 -B ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/scripts/03-audit.py | cmp - ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/sources/03-replay.tsv
python3 -B ttmp/2026/12/16/CTK-CL-PERF-ROADMAP--common-lisp-performance-roadmap/scripts/01-reader.py ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/design-doc/01-finding-time-and-work-in-compiled-lisp-services-before-choosing-an-optimization.md ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/reference/01-why-compiling-the-busiest-lisp-code-slowed-a-service-down.md 'CTK-CL-PERF-08 Measuring the application gap'
docmgr task check --ticket CTK-CL-PERF-08 --id wf70
docmgr doctor --ticket CTK-CL-PERF-08 --stale-after 30
```
