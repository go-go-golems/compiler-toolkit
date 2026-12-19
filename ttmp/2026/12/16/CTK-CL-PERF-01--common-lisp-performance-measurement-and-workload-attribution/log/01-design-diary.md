---
Title: Design diary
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
Summary: "Decisions, primary sources and publication checks for CTK-CL-PERF-01."
LastUpdated: 2026-12-16T10:25:03.003837316-05:00
WhatFor: "Record the work needed to reproduce and reassess this guide."
WhenToUse: "Before revising the design or starting implementation."
---

# Design diary

## Step 1: Reconstruct the measured baseline

Retained the original scalar rows, timing state and four compressed registry receipts. Added a paired payback calculation and a sensitivity analysis using the existing arithmetic auditor.

### Prompt Context

**User prompt (verbatim)**

> Ok, Create a new roadmap ticket thatn is about making the compiler performant, then design out milestones and how to group them into tickets (not too granular either).
>
> Then for each ticket, Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>  (well, detailed as far as you can design it out for now, you can revise the design docs once more has been implemented later on).

**Assistant interpretation**

Explain a slow request by matching phase, code path, host and object ownership to the same input.

**Inferred user intent**

Give a new contributor enough technical context to implement and challenge the proposal as evidence arrives.

### What I did

- Created the ticket, this log, [the guide](../../CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/design-doc/01-measuring-compiler-cost-execution-and-memory-on-matched-common-lisp-workloads.md) and [the implementation tasks](../tasks.md) with docmgr on `ctk/common-lisp-performance-roadmap`.
- Reviewed [03-paired.py](../../../../../../ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/scripts/03-paired.py), [04-summary.py](../../../../../../ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/scripts/04-summary.py), [02-compare.py](../../../../../../ttmp/2026/12/16/CTK-CL-023--qualify-the-combined-common-lisp-compiler-and-runtime/scripts/02-compare.py), [gate/71-system-bench.ts](../../../../../../ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/gate/71-system-bench.ts), [01-payback.py](../../../../../../ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/scripts/01-payback.py), [r10529.jsonl](../../../../../../ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources/r10529.jsonl), [r10231-comparison.txt](../../../../../../ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources/r10231-comparison.txt).
- Related the primary implementation files and checked relative links. Sent the guide with the repository wrapping header to reMarkable Cloud.

### Why

A ratio of median times conceals how changes in observed order affect payback. Reusing the checked rows preserves the reference answers.

### What worked

The original summary accepted 928 records in 52 workers. The registry comparison returned zero diagnostic or identity changes. The helper never earned back load cost, even where the inline control did.

### What didn't work

No failed guide publication. The historical limitations described in the guide remain separate from this design work.

### What I learned

The stable arithmetic answer is a more durable check than a kernel-hit count.

### What was tricky to build

The helper-specific kernel counter expectation will change when calls fuse. Separate that particular path prediction from the immutable arithmetic checksum.

### What warrants a second pair of eyes

Inspect the paired denominators in scripts/01-payback.py and residual effects not represented by linear mixing. Review the FORMAT case independently.

### What should be done in the future

Reconcile the historical FORMAT driver with the declared character policy and preserve the SBCL difference. Revise the guide before implementing the affected interfaces.

### Code review instructions

Read the guide against the linked files. Run `docmgr doctor --ticket CTK-CL-PERF-01 --stale-after 30`. Reproduce the estimates with `python3 scripts/01-payback.py` from this ticket directory.

### Technical details

The baseline is `ab414dc`. This step covers design and recorded evidence only. The upload confirmation refers to cloud delivery.

```text
remarquee upload bundle ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/design-doc/01-measuring-compiler-cost-execution-and-memory-on-matched-common-lisp-workloads.md --name "CTK-CL-PERF-01 Measurements and workload attribution" --remote-dir "/ai/2026/12/16/Compiler-Toolkit/Common-Lisp/Performance" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
OK: uploaded CTK-CL-PERF-01 Measurements and workload attribution.pdf -> /ai/2026/12/16/Compiler-Toolkit/Common-Lisp/Performance
```
