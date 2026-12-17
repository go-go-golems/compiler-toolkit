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
