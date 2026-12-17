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
