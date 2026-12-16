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
