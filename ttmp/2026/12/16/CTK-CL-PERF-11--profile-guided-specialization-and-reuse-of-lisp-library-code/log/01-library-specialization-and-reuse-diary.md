---
Title: Library specialization and reuse diary
Ticket: CTK-CL-PERF-11
Status: active
Topics:
    - testing
    - tooling
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Implementation diary for the worker responsible for CTK-CL-PERF-11."
LastUpdated: 2026-12-16T15:22:00-05:00
WhatFor: "Reconstruct the observations, decisions and checks made during work on library specialization."
WhenToUse: "Read before continuing the ticket or reviewing the measurements."
---

# Library specialization and reuse diary

## Step 1: Identify what application-only native compilation leaves behind

The first question is how much execution a policy based on the application directory can reach. I paired each application-only run with its bytecode control within the same rotation of the archived report service study. I also traced the saved program order through the image reader and the two existing deployment plans. These investigations determine which identity can cross a process boundary and which measurements a selection policy needs.

### Prompt Context

**User prompt (verbatim)**

> ok, create the tickets, for each Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
> Adjust when and if needed and update the design docs accordingly.
>
> Then work on them, in parallel if appropriate, and after each big milestone,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation:** Design and implement the library selection and reuse part of the Common Lisp performance roadmap. Coordinate with the workers measuring the cost of a dispatch, changing primitive support and changing the stack ABI.

**Inferred user intent:** Make measured execution cost actionable, expose reusable components consistent with the toolkit, and retain enough evidence for another engineer to reproduce the result. The coordinator handles reMarkable and vault publication.

### What I did

- Confirmed branch `ctk/cl-perf-11` at `23216db` in `/tmp/ctk-perf11-library`. Read the repository, API design, Gate and writing instructions.
- Created the ticket and its separate design and diary with `docmgr ticket create --ticket CTK-CL-PERF-11 --title 'Profile guided specialization and reuse of Lisp library code' --topics testing,tooling && docmgr doc add --ticket CTK-CL-PERF-11 --doc-type design-doc --title 'Specializing and caching hot library programs using measured evidence' && docmgr doc add --ticket CTK-CL-PERF-11 --doc-type log --title 'Library specialization and reuse diary'`.
- Followed `saveImage → programs → restoreImage → Machine.installPools → InstallPlan.install` and the deferred path through `Machine.activate`. Traced `Native.compileGroup`, the site selector and the product store.
- Checked the local reporting tools with `python3 -B -c 'from statistics import median; import csv, pathlib; print(median([1,2,3,4]))'`. The result was `2.5`.
- Ran `python3 -B ttmp/2026/12/16/CTK-CL-PERF-11--profile-guided-specialization-and-reuse-of-lisp-library-code/scripts/01-app-coverage.py > ttmp/2026/12/16/CTK-CL-PERF-11--profile-guided-specialization-and-reuse-of-lisp-library-code/sources/01-app-coverage.tsv` from the checkout root. This reads archived measurements only. No compiler tests or timing ran locally.

### Why

The prior application-only selection identifies source directories. Two closures can have the same source coordinates in different pools, and heap handles only identify objects inside one session. A saved selection needs a durable relation to the particular serialized programs. The existing native product store already has an independent identity for executable content.

### What worked

- The four rotations of PERF-07 request `r11054` agreed on a reduction of 1,543 VM instructions out of 25,098.893 per report. The reduction is 6.1477%. The entry and group arms each added 301 invocations, a ratio of 5.1262 avoided instructions per invocation.
- Pairing report medians by rotation gave a median increase of 1,065.7638 microseconds on entry and 1,681.4667 microseconds for grouped installation. All eight differences were positive. These figures are historical evidence for where to investigate. They cannot identify the cost of a single instruction.
- The reader verifies saved pools in order, then installs the resulting Map without reordering. The position inside the exact image is available to both installation and lazy activation.
- The coordinator agreed to supply image digest, program ordinal, lambda id, dispatch and service evidence from PERF-08. The ABI worker confirmed that pending units remain under normal activation control.

### What didn't work

- `cat apps/common-lisp/test/installation.test.ts |head -88` reported `cat: apps/common-lisp/test/installation.test.ts: No such file or directory`. Listing the test folder located `install.test.ts`.
- `ls -d ttmp/2026/12/16/CTK-CL-PERF-0{3,6}*/{gate,test*,scripts} 2>/dev/null || true` reported `zsh:1: no matches found: ttmp/2026/12/16/CTK-CL-PERF-03*/test*`. I narrowed the glob to the existing `gate` and `scripts` directories.
- `cat apps/common-lisp/src/world/system-facts.ts | head -65` reported `cat: apps/common-lisp/src/world/system-facts.ts: No such file or directory`. The exported Node digest lives at `apps/common-lisp/src/system-facts.ts`.

### What I learned

`ProgramEntry.calls` is the cumulative offer index for a pool across its lambdas. Adding that index into per-lambda totals would count a triangular series. Each declined training offer contributes one sample. `Machine.describe().instructions` counts bytecode steps outside native executables. A native service uses `step` too, but increments separate counters.

### What was tricky to build

A digest supplied independently by a caller would permit a different image to inherit stale preferences. The design binds a digest and a private byte copy in the same Node component and carries the resulting qualified key through installation. Source loads have no image key. A program can select an existing specialized backend, but grouping must keep different backend instances separate even if file labels collide.

### What warrants a second pair of eyes

Review the ordinal at the point of verified installation, especially filtering and duplicate files. Check whether an apparent native win merely changes the number of heap collections. A profiler that observes native regions also changes eligibility for generated stack calls.

### What should be done in the future

Reconcile the guide with actual PERF-08 rows before selecting a deployment. Compare uninstrumented candidates on held-out work and prove cache behavior with distinct processes. Keep the service's output oracle independent of the selector.

### Code review instructions

Read [the coverage calculation](../scripts/01-app-coverage.py) with [its result](../sources/01-app-coverage.tsv). Compare the `REPORT` rows of [the original table](../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/50-workers.tsv) to the implementations of `Machine.drive`, `Machine.activate` and `InstallPlan.install`.

### Technical details

The unit of pairing is the worker rotation. Each input value is a median over the reports in that worker. A paired median of differences can differ from subtracting two marginal medians. This distinction matters when host effects are correlated within a rotation.

## Step 2: Turn the first per-function census into an experiment

While writing the design, I received the first x86-64 census from the PERF-08 worker. This allowed a comparison within the same measured interval of entry counts, bytecode dispatches, named calls and host calls. The comparison changes the candidate set. A high entry count alone would send the first experiment to a different program from the one executing the most bytecode.

### Prompt Context

**User prompt:** Same request as Step 1. The coordinator supplied the first measured PERF-08 rows and requested explicit validation of the image used for replay.

**Assistant interpretation:** Use a real profile to define an experiment, explain the supported domain and implementable interfaces, and separate evidence for a selection from verification of generated code.

**Inferred user intent:** Keep the design responsive to actual measurements and make every reported result reproducible.

### What I did

- Read PERF-08's `01-ledger.mjs`, `01-drive.py` and `02-read.py` from the coordinator's worktree. The diagnostic derives ordinals before installation. It distinguishes named calls from actual host calls. Asked the worker to forward all install arguments when using the wrapper so it does not discard the new optional identity.
- Probed the existing reader via `python3 -B -c "from pathlib import Path; import runpy; p=Path('/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl'); docs=runpy.run_path(str(p / 'scripts/02-read.py')); data,_=docs['read'](p / 'sources/01-census-x64.txt'); print(data['file'], data['study'][0]['engine'])"`. It returned `/cl-ppcre/repetition-closures.lisp vm`.
- Ran `python3 -B ttmp/2026/12/16/CTK-CL-PERF-11--profile-guided-specialization-and-reuse-of-lisp-library-code/scripts/02-library-candidates.py /home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl > ttmp/2026/12/16/CTK-CL-PERF-11--profile-guided-specialization-and-reuse-of-lisp-library-code/sources/02-library-candidates.tsv`. No worker execution or time measurement occurs in this analysis.
- Wrote the guide, added docmgr tasks, related the guide to seven source files and the index to three. The principal review points are in sections 4, 5 and 6 of [the design](../design-doc/01-specializing-and-caching-hot-library-programs-using-measured-evidence.md).

### Why

The two repeated closures may spend more time inside useful generated work per call than the frequent character predicate. The magnitude of that opportunity depends on the number and cost of services that remain. A separate uninstrumented experiment is required.

### What worked

- `r11137` supplies an image digest of `b0c7021b4b448fd424199529bb411f51b0b1e34c7c4fae68795421db31ed0ddf`. Ordinals 1561 and 1553, lambda ids 8 and 13, together account for 18,936 dispatches over 132 entries. Program 1467 has 6,366 dispatches over 504 entries across its observed functions.
- Lambda ids 2 and 3 of program 1467 have the same starting offset. This is a measured reason to include local lambda id in the key.
- The application can reuse `Documented`, `Collection`, `Native.specialize` and `windowStore` directly. No new toolkit abstraction is justified yet.

### What didn't work

- `cat ttmp/2026/12/16/CTK-CL-PERF-07*/gate/45* | grep -nE 'g\.|service|50-' |head -50` reported `zsh:1: no matches found: ttmp/2026/12/16/CTK-CL-PERF-07*/gate/45*`. The relevant suite is `82-service.ts`.
- `rg -n '(^|[^a-z])plan\(' packages/toolkit/src/graph.ts |head` reported `rg: packages/toolkit/src/graph.ts: IO error for operation on packages/toolkit/src/graph.ts: No such file or directory (os error 2)`. `rg -n 'class StageGraph' packages/toolkit/src` found `stages.ts`.
- The first text histogram representation made an operator such as `>=` difficult to distinguish from a delimiter. I changed the TSV fields to JSON maps and regenerated the rows.

### What I learned

Frequency, aggregate dispatch work and marginal time saved answer different questions. The first two select promising experiments. A diagnostic cannot determine the last. The candidate comparison keeps file grouping, backend identity and store conditions under explicit control.

### What was tricky to build

The selected file check in the Gate receipt is separate from the packed diagnostic. Its invocation count of 2,832 happens to equal the VM step count of lambda 3 in program 1467. These observations refer to different arms and different units. They must never be combined.

### What warrants a second pair of eyes

Check the separate ordinal and executable identities, ensure a declined selector never reaches a target resolver, and verify that specialized backends are grouped by object identity. Review the provisional signatures again before implementing them.

### What should be done in the future

The coordinator will deliver the guide and confirm the next stage. The implementation must then exercise both target architectures and the uninstrumented timing study. This step makes no performance claim about the new policy.

### Code review instructions

Read [the derived candidate rows](../sources/02-library-candidates.tsv) alongside the aggregate counters in `r11137`. Review [the extraction script](../scripts/02-library-candidates.py) and the proposed benchmark order in sections 6–8 of the guide.

### Technical details

The ticket is intentionally limited to documentation and offline analysis at this milestone. A code change, a Gate verdict, a device upload and a vault publication are distinct subsequent actions.

### Validation and local commit

`docmgr doctor --ticket CTK-CL-PERF-11 --stale-after 30` reported `All checks passed`. A first Markdown link scan interpreted the inline Python call `docs['read'](...)` as a link. Excluding inline code found 54 links, all resolving. The first `git add -- ttmp/2026/12/16/CTK-CL-PERF-11--profile-guided-specialization-and-reuse-of-lisp-library-code` failed with `fatal: Unable to create '/home/manuel/code/wesen/go-go-golems/compiler-toolkit/.git/worktrees/ctk-perf11-library/index.lock': Read-only file system`. I requested the same scoped local Git operations with worktree metadata access.
