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
LastUpdated: 2026-12-16T22:14:06-05:00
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

## Step 3: Bind training observations to the restored image

**Design commit:** `9e44fce` — `docs(cl): design image-bound library feedback from measured work`.

**Base merge:** `88a4a6f` — merge `dff0225`, the coordinator's shared service protocol and attribution worker, preserving the design commit.

The coordinator confirmed delivery of the guide to `/ai/2026/12/16/Compiler-Toolkit/Common-Lisp/Performance/CTK-CL-PERF-11 Profile guided library compilation.pdf`. The first implementation binds the bytes to the profile at construction and carries the derived program identity into both deployment paths.

### Prompt Context

**User prompt:** Same request as Step 1. The coordinator approved implementation after delivery and specified `dff0225` as the new Gate base.

**Assistant interpretation:** Make the saved-image profile usable by host code without any dependency on the research scripts. Preserve the ordinary restoration path and the existing meaning of entry offers.

**Inferred user intent:** Support reproducible policy selection across worker processes with stable identity and independently validated compiler inputs.

### What I did

- Ran `git merge --no-edit dff0225` in the dedicated branch. `python3 -B ttmp/2026/12/16/CTK-CL-PERF-11--profile-guided-specialization-and-reuse-of-lisp-library-code/scripts/02-library-candidates.py | cmp ttmp/2026/12/16/CTK-CL-PERF-11--profile-guided-specialization-and-reuse-of-lisp-library-code/sources/02-library-candidates.tsv -` confirmed that the adjacent merged reader recovers all rows.
- Updated the guide with PERF-08's uninstrumented `r11142` result. Each rotation of the repetition file took longer than VM. Across 1,000 reports the median paired increase was 842.89 ms. Calls alone and VM dispatch counts alone both need independent time comparisons.
- Added `./node-feedback`. A private image copy is hashed by the existing Node digest. Its restore delegates to the common `resume` helper. Only that path supplies an identity to the verified pool installation. Both scheduling branches qualify program ordinals before applying any filter.
- Built the bounded feedback record with the current artifact and wire helpers. The owner records one observation per eligible training callback and provides ordered toolkit collections. Added tests for colliding spans, shared pools, original byte-buffer mutation, raw restoration, replacement definitions, malformed inputs and live versus detached observations.
- Linked `ttmp/2026/12/16/CTK-CL-PERF-11--profile-guided-specialization-and-reuse-of-lisp-library-code/gate` through `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate link ttmp/2026/12/16/CTK-CL-PERF-11--profile-guided-specialization-and-reuse-of-lisp-library-code/gate`. Ran `tmux new-session -d -s ctk11-image -c /tmp/ctk-perf11-library "ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base dff0225 --suites cl/feedback --no-supersede > ttmp/2026/12/16/CTK-CL-PERF-11--profile-guided-specialization-and-reuse-of-lisp-library-code/sources/03-image.log 2>&1"`.

### Why

A profile digest supplied as a separate argument would rely on the caller to connect the right bytes. Keeping the private byte copy and the hash with one Node owner avoids this class of mistake. The portable world sees only an optional identifier. It retains no image buffer for pending programs.

### What worked

[Gate request r11152](../sources/03-image.log) passed the focused `cl/feedback` check on x86-64 and AArch64. This includes the application type check, the Node workspace export probe, training under `TK_CHECKS=1` and restored execution through the existing WebAssembly-backed test linker. Worker execution took four seconds. This is a narrowed check, separate from the later native integration exercise.

### What didn't work

- `ls -d node_modules* || true` reported `zsh:1: no matches found: node_modules*`. The root Gate CLI runs TypeScript directly. No local dependency installation was needed.
- `ls -la ttmp/2026/12/16/CTK-CL-PERF-11--profile-guided-specialization-and-reuse-of-lisp-library-code/gate || true` reported `ls: cannot access 'ttmp/2026/12/16/CTK-CL-PERF-11--profile-guided-specialization-and-reuse-of-lisp-library-code/gate': No such file or directory`. I created the ticket directory and added the numbered configuration.
- `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate plan test --base dff0225 |head -18` failed while building Gate's temporary Git index with `error: unable to create temporary file: Read-only file system` and `fatal: updating files failed`. Running the same plan with scoped Git metadata access succeeded. At that time the branch contained documentation only and the plan listed zero demands.

### What I learned

The application package can provide the Node operation as a subpath alongside its filesystem and foreign interfaces. Existing toolkit collection filtering retains handles while a detached description remains an earlier snapshot. The test witnesses both after further entries.

### What was tricky to build

`Buffer` is a subtype of `Uint8Array` with its own behavior for slices. Copying the entire supplied view with `new Uint8Array(bytes)` keeps hashing and restore on identical bytes even if the caller overwrites the input buffer. The image byte budget is checked before that copy.

### What warrants a second pair of eyes

Check the pending activation conflict boundary with the ABI work. Verify that mixed backend groups cannot share a compiled target based only on file or callback descriptions. Confirm that all observation and restore timing stays outside the uninstrumented request block.

### What should be done in the future

Implement target callbacks, verify grouped ownership, demonstrate a real hit in a new process and measure independent cohorts. Full workspace checks are still pending.

### Code review instructions

Read `apps/common-lisp/src/node-feedback.ts` first, then trace `resume → restoreImage → Machine.installPools`. Review the field-level malformed records in `test/feedback.test.ts` alongside the actual artifact and wire helpers.

### Technical details

`cl/feedback` deliberately runs only focused checks, needed for a short edit loop. The subsequent checkpoint retains the application tests in both modes. No timing or correctness test ran on the local workstation.

## Step 4: Resolve a backend after admission and group only compatible programs

**Previous implementation commit:** `f2be626` — `feat(cl): train and replay bounded image-specific entry observations`.

The separate image identity and admission callbacks are now in place. This step lets an admitted program choose a backend while retaining the ordering, lifetime and reentrancy rules of the existing plans.

### Prompt Context

**User prompt:** Same request as Step 1. The coordinator asked for measurements of different cohorts, including rejected decisions, and an explanation of how to use the new API in combined controls.

**Assistant interpretation:** Extend the existing plan grammar without introducing a second grouping mechanism. Document the behavior for users who specialize one program and share another backend across many programs.

**Inferred user intent:** Preserve composability of arbitrary backend choices and keep decisions independently testable.

### What I did

- Added a function alternative to the providers accepted by `onInstall` and `onEntry`. The `dynamic` flag in their descriptions reports this choice. A factory receives the same event as the preceding admission predicate. Inspecting plans does not run these callbacks.
- Partitioned grouped owners by resolved backend and group label. Kept a separate list of groups in order of first acceptance. A deployment without a grouping function needs only a singleton group per owner.
- Extended the existing recursive activation and sequential source tests, added interleaved groups A, B, A and a later distinct label, and documented the API in `apps/common-lisp/README.md`.
- Ran `tmux new-session -d -s ctk11-plans -c /tmp/ctk-perf11-library "ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base dff0225 --suites cl/feedback --no-supersede > ttmp/2026/12/16/CTK-CL-PERF-11--profile-guided-specialization-and-reuse-of-lisp-library-code/sources/04-plans.log 2>&1"`.

### Why

A file label is insufficient once each accepted program may select a different linker, proof filter or observer. A backend's help and description omit executable behavior. Comparing object identity reuses deliberately shared instances and keeps independent choices separate.

### What worked

[Gate request r11166](../sources/04-plans.log) passed on uu and bling. It ran the application type check with the profile, installation and entry tests under checks, covering native windows and WebAssembly execution. The scheduled items took eleven seconds. The recursive test observed a single target choice for the accepted third entry, with suspended callers, dynamic bindings and multiple values preserved.

### What didn't work

The combined `git add -- apps/common-lisp ttmp/2026/12/16/CTK-CL-PERF-11--profile-guided-specialization-and-reuse-of-lisp-library-code && git diff --cached --check -- apps/common-lisp ttmp/2026/12/16/CTK-CL-PERF-11--profile-guided-specialization-and-reuse-of-lisp-library-code && git diff --cached --stat -- apps/common-lisp ttmp/2026/12/16/CTK-CL-PERF-11--profile-guided-specialization-and-reuse-of-lisp-library-code && git commit -m 'feat(cl): train and replay bounded image-specific entry observations' -- apps/common-lisp ttmp/2026/12/16/CTK-CL-PERF-11--profile-guided-specialization-and-reuse-of-lisp-library-code && git rev-parse --short HEAD && git status --porcelain` command received `The automatic permission approval review did not finish before its deadline.` The review explicitly allowed one retry. I narrowed staging to the named files, checked the index and committed separately. These local operations succeeded. No Gate job failed in this step.

### What I learned

An A, B, A experiment needs a third group with a different label on A to catch incorrect outer-map traversal. The expected order for the fixture is A for the shared label, B for the same label and finally A for the other label. Release counts confirm separate ownership.

### What was tricky to build

The pending offer is removed before both callbacks. A recursive call can therefore continue in bytecode during either one. The accepted callback must see the original entry object, including the same offer number. The static unfiltered path constructs no callback event.

### What warrants a second pair of eyes

Verify behavior when a callback creates a fresh backend for every program. This is a valid deployment that intentionally prevents grouping across programs. Check that per-program specialized variants and the control use the same linking partition in timing trials.

### What should be done in the future

Extend the shared service harness at its image-opening and reply-validation boundaries. Use the same producer bytes in distinct processes to train, select, build, verify hits and test changed inputs. Report the cold, warm and rejected choices independently.

### Code review instructions

Read `InstallPlan.install` and `Machine.activate` beside the dynamic tests in `install.test.ts` and `entry.test.ts`. The branch base is `dff0225`. The application itself imports no script from the research ticket.

### Technical details

The working clock jumped by several hours between the earlier Gate receipt and staging the implementation commit. The execution times above come from Gate receipts. They do not include that gap.

## Step 5: Derive a library cohort and prove reuse between independent processes

**Previous implementation commit:** `b9de4d1` — `feat(cl): choose per-program backends and partition compatible install groups`.

The service now has three independent sources of evidence. A census counts dispatched operations, public feedback counts function entries and a proof-only backend describes eligible operator sites. The application imports none of the study scripts. The study itself requests normal compiler stages instead of copying the native operator eligibility rules into Python.

### Prompt Context

**User prompt:** Same request as Step 1. The coordinator requested comparison of real cohorts, including visible negative decisions, and authorized two additions to the existing PERF-07 protocol.

**Assistant interpretation:** Validate both the public API and the chosen deployment on real workloads before the controlled study. Keep fresh processes and compare application output to SBCL independently.

**Inferred user intent:** Avoid a new optimization that saves instructions on paper but costs more time in deployment.

### What I did

- Extended `50-ctk.mjs` with an image-opening callback and `50-drive.py` with an explicit expected response, a reusable block checker and a timed launch-to-ready measurement. Preserved the existing service interface for the earlier studies.
- Added [the driver](../scripts/05-study.py), [Node worker](../scripts/05-worker.mjs), [policy calibration](../scripts/05-policy.py), [independent changed input](../scripts/05-heldout.txt) and [result reader](../scripts/06-read.py). The initial selector screens the library cohort using both aggregate fraction and absolute count relative to the observed library population.
- Ran `tmux new-session -d -s ctk11-proof -c /tmp/ctk-perf11-library "ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base dff0225 --suites cl/library-profile --arch x64 --no-supersede > ttmp/2026/12/16/CTK-CL-PERF-11--profile-guided-specialization-and-reuse-of-lisp-library-code/sources/05-proof.log 2>&1"`. Captured the result via `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r11188 cl/library-profile --tail 20`.
- Extended the suite from a fresh-process proof to all scheduling and guard variants, with a separate SBCL command. Ran `tmux new-session -d -s ctk11-service -c /tmp/ctk-perf11-library "ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base dff0225 --suites cl/library-profile,cl/library-reference --no-supersede > ttmp/2026/12/16/CTK-CL-PERF-11--profile-guided-specialization-and-reuse-of-lisp-library-code/sources/05-service.log 2>&1"`. Captured both the reference and service jobs using `gate log r11201 cl/library-reference --tail 12` and `gate log r11201 cl/library-profile --tail 29` through the same client.
- Removed mutable fields and update methods from the public observation handles. A private counter can change through the recording owner while callers hold a frozen view. Ran `tmux new-session -d -s ctk11-views -c /tmp/ctk-perf11-library "ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base dff0225 --suites cl/feedback --no-supersede > ttmp/2026/12/16/CTK-CL-PERF-11--profile-guided-specialization-and-reuse-of-lisp-library-code/sources/05-views.log 2>&1"` for the new JavaScript immutability check.

### Why

A standalone consumer test which shares a JavaScript object with the producer can accidentally measure already-open code. Here each process exits before the next starts. Only the exact image, bounded profile, external selection data and owner-only products cross the process boundary.

### What worked

- [r11188](../sources/05-proof.log) passed the initial x86-64 probe. Its candidate operators included 2,300 of 5,504 direct library calls. Two products totaling 215,696 bytes were stored, hit with a different input and independently invalidated by a build or site change.
- [r11201](../sources/05-service.log) passed on both architectures. The [job records](../sources/05-service.txt) identify two groups from 4 programs on each host. The [SBCL job](../sources/05-reference.txt) confirmed both training and held-out replies. The latter includes two rejected input lines, a new service name, and status and latency values at the decision boundaries.
- [r11221](../sources/05-views.log) confirmed that JavaScript cannot overwrite a view while its counts continue to advance. Both architecture checks passed.
- The corpus ranks maximum entry count and maximum dispatch count differently. On both hosts the four-program candidate removed 13,230 VM instructions per training report, yet omitting a comparison left this metric unchanged. Generated work must be measured separately.

### What didn't work

`ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --help |grep -E 'arch|host|request' |head -8` reported `gate: unknown argument --help`. The Gate user guide section 4.4 documents `--arch x64` and focused suite selection. Early `gate log r11188` queries while the job was active had no completed items. The final log was available once the request finished.

### What I learned

Each producer's digest and a few VM counts differed. The cohort remained the same on the checked hosts. Matching exact bytes within each study permits this variation without assuming identical generated code or transferring arbitrary ordinals between unrelated images.

### What was tricky to build

The count of direct calls with a supported operator can overestimate specialization. Multiple PCs within one function can share a name. The study's intersection therefore screens candidates by name, then uses the existing site proofs and guards. A worker requesting the verified graph returns no executable after inspecting it, so its diagnostic result is separate from the deployment timings.

### What warrants a second pair of eyes

The selection test is conservative. It requires reductions in both request-block time and launch plus block in every paired training rotation. A candidate may still be useful for a different deployment horizon. Review the individual paired differences and the independent changed-input results before interpreting a rejection.

### What should be done in the future

Run the controlled timing request and the final checkpoint, validate the returned rows against this exact revision, and update the guide with the empirical decision.

### Code review instructions

The path from `gate/78-library.ts` to `05-study.py` starts the same service driver with a pinned image, separate directories, fresh processes and independent controls. Review the opportunity ranking in `05-policy.py` and the producer and consumer product assertions before considering timing.

### Technical details

The timing enrollment uses the prior 275 s for 16 measured workers and 142 s for the checked nine-worker setup. The timeout also allows 18.26 s per block, the slowest PERF-07 report throughput expressed as block time, and uses the checked launch cost for all 77 processes. The estimate and timeout are expressed directly in the ticket's Gate configuration.

**Handle hardening commit:** `c7e3010` — `fix(cl): expose read-only live feedback handles to JavaScript`.

## Step 6: Isolate a cause of variation between service profiles

**Study implementation commit:** `d5f54cb` — `test(cl): calibrate verified library cohorts and exercise cross-process reuse`.

Fresh producer measurements did not all contain the same number of entries. The first x86-64 profile observed 1,270, the initial reuse proof 1,268 and the later x86-64 run 1,254. The same ordinal ordering and chosen programs did not explain this difference. I traced `RANDOM` calls back to the existing Lisp library state and varied that value in a separate diagnostic.

### Prompt Context

**User prompt:** Same request as Step 1, including the request to adjust the work as needed.

**Assistant interpretation:** Verify whether image state can affect workload coverage and document how a valid paired experiment controls it.

**Inferred user intent:** Keep claims about optimization independent of changes in the amount of useful work being performed.

### What I did

- Submitted `tmux new-session -d -s ctk11-timing -c /tmp/ctk-perf11-library "PATH=\"/tmp/ctk-perf11-library/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:\$(dirname \"\$(command -v node)\"):/usr/local/bin:/usr/bin:/bin\" OUT=\"/tmp/ctk-perf11-library/ttmp/2026/12/16/CTK-CL-PERF-11--profile-guided-specialization-and-reuse-of-lisp-library-code/sources\" tools/bench/uu.sh clperf11-library > ttmp/2026/12/16/CTK-CL-PERF-11--profile-guided-specialization-and-reuse-of-lisp-library-code/sources/clperf11-library.log 2>&1"` as `r11226`. The timing workload consists of 66 independent measured workers. Its expected duration from workload size is longer than Gate's initial five-minute prediction based on the smaller previous benchmark.
- Read the checkpoint plan with `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate plan checkpoint --base dff0225`, then submitted `tmux new-session -d -s ctk11-checkpoint -c /tmp/ctk-perf11-library "ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base dff0225 --no-supersede > ttmp/2026/12/16/CTK-CL-PERF-11--profile-guided-specialization-and-reuse-of-lisp-library-code/sources/06-checkpoint.log 2>&1"` as `r11228`. Both requests use the tested production code from `d5f54cb`. The optional state study was added later as a separate test-only suite.
- Reviewed `apps/common-lisp/lib/random.lisp`, `KernelSession` and the existing readable random-state tests. The service contribution from `RANDOM` is visible in [the observed per-function data](../sources/02-library-candidates.tsv).
- Added the [state probe](../scripts/07-random.mjs) and [case driver](../scripts/07-random.py). Ran `tmux new-session -d -s ctk11-drift -c /tmp/ctk-perf11-library "ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base dff0225 --suites cl/library-state --no-supersede > ttmp/2026/12/16/CTK-CL-PERF-11--profile-guided-specialization-and-reuse-of-lisp-library-code/sources/07-random.log 2>&1"` and retrieved `gate log r11243 cl/library-state --tail 24`.

### Why

A fresh image carries mutable application state. Work differences between fresh producers can be legitimate even if the service reads identical event text and returns identical answers. A controlled state intervention is a better test of this explanation than comparing two independently built images.

### What worked

[The two-host result](../sources/07-random.txt) showed dispatch totals of 50,799, 50,546, 50,079 and 50,799 for counters 0, 1, 2⁶⁴ − 1 and a repeat of 0. Each worker returned the expected answer. Only Alexandria's `numbers.lisp` and `lib/random.lisp` varied. The combined contribution from all other files was 46,900 in every case. A fresh process repeating the first state reproduced the full profile.

### What didn't work

An initial `gate log r11188 --tail 18` followed by `gate log r11188 cl/library-profile --tail 18` during the prior live request could only report `no item that has an outcome failed`. I retrieved the complete logs after the verdict. No state-probe job failed.

### What I learned

Counts from distinct images have a real semantic source of variation. The selected two repetition programs stayed stable. The intervention is sufficient to change the workload, even though it cannot explain every independent source of elapsed-time noise.

### What was tricky to build

The state assignment must run after restore and before any application primer. An assignment at configure time would precede restoration of the saved world. An assignment after the first REPORT would mix different random states inside one measurement.

### What warrants a second pair of eyes

The probe verifies full equality only when revisiting the same state within the same host. It reports cross-host similarities without gating on identical compiler output or aggregate work counts.

### What should be done in the future

When changing the producer or library, retain one shared image per pairing or explicitly specify the random state. Repeat the cohort calculation for the new image regardless of apparent ordinal agreement.

### Code review instructions

Read the last two statements of the worker's image-opening callback, then follow the four workers and the independently aggregated per-file counts. The [narrowed Gate receipt](../sources/07-random.log) and [job records](../sources/07-random.txt) refer to the same request.

### Technical details

The unsigned endpoints and one adjacent state test reproducibility and wrap behavior without a search over random seeds. All observations came from checked workers through Gate. No diagnostic calls were inserted into the already submitted timed workers.

## Step 7: Add independent controls for profile preparation

**State study commit:** `108e1ae` — `test(cl): isolate profile variation from the saved random state`.

The full checkpoint completed successfully. The original service comparison includes a selected deployment but does not bound the cost of preparing the measurements themselves. I added a small crossover with no native linking and the existing two-report correctness protocol. This keeps training and proof-only costs visible even when the deployment decision declines every native candidate.

### Prompt Context

**User prompt:** Same request as Step 1.

**Assistant interpretation:** Include the cost of adopting the workflow and distinguish that cost from request throughput.

**Inferred user intent:** Support a practical decision about using the feature, including when running a profile is worthwhile.

### What I did

- Reviewed the [planned checkpoint](../sources/06-plan.txt) and [final receipt](../sources/06-checkpoint.log). The full `r11228` checkpoint completed all 434 items in 8 minutes 3 seconds. It covered both Common Lisp targets and modes with 923 checks each, the workbench, Gate, related type checks, the two service profiles and the SBCL oracle. Gate's own test workspace recorded five skips.
- Extended the ticket's [worker](../scripts/05-worker.mjs) to isolate digest-only and profile-read operations. Added [08-cost.py](../scripts/08-cost.py) and a [timing selector](../scripts/08-time.sh). A `setup` argument selects the additional study and the regular command still selects the long service trial.
- Ran `tmux new-session -d -s ctk11-prepare -c /tmp/ctk-perf11-library "ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base dff0225 --suites cl/library-preparation --no-supersede > ttmp/2026/12/16/CTK-CL-PERF-11--profile-guided-specialization-and-reuse-of-lisp-library-code/sources/08-prepare.log 2>&1"` and captured `gate log r11261 cl/library-preparation --tail 15` using the same scoped client.

### Why

An empty serving decision is a legitimate outcome. In that case we still need to identify the incremental cost of copying image bytes, reading feedback, training and deriving verified sites. Timing the complete compiler for one selected program cannot answer those questions separately.

### What worked

[Gate request r11261](../sources/08-prepare.log) passed on both hosts. Training, replay and proof extraction agreed on 31 programs and 1,274 calls within the x86-64 image, and 31 programs and 1,271 calls within the AArch64 image. [The job details](../sources/08-prepare.txt) retain the distinct input digests.

### What didn't work

The first benchmark design combined image identity and policy adoption. It could not isolate the profile reader when the serving policy selected a nonempty cohort. The added controls address that gap. No command failed in this step.

### What I learned

The same short service protocol can check profile membership in independent processes without acquiring a timing slot. Only timing mode enables the measurement clocks. The probe and measurement share the exact admission and restoration implementation.

### What was tricky to build

The timed setup workers must retain the short request count. Passing the ordinary measured-service flag to the protocol would issue 1,000 requests and conflate preparation with steady state. The setup mode keeps the check protocol's two requests and measures the outer worker transaction plus the prepare and restore phases explicitly.

### What warrants a second pair of eyes

Check that the outer process time includes the primer, warmup, two PINGs, two reports, artifact work and process exit. It cannot be interpreted as a single request latency. The inner preparation clock begins after the main image file has already been read.

### What should be done in the future

Validate all 25 measured workers, record the between-rotation variation and compare the fixed sample size with the launch cost of selected native code.

### Code review instructions

The deployment study and setup crossover share `05-worker.mjs`. Review `08-cost.py` at `run` and `analyze` and the dispatch in `08-time.sh`. The final checkpoint predates these ticket-only controls. The application code is unchanged.

### Technical details

There is one full cyclic rotation over all five positions for each arm. The initial untimed producer and training run establish a shared image and reference sample. No controls are installed in the production package.

## Step 8: Measure real deployments and test the break-even assumption

**Previous implementation commit:** `abe6e61` — `test(cl): separate profile setup costs and record the full checkpoint`.

**Evidence commit:** `b6280d1` — `test(cl): publish paired library and profile preparation measurements`.

The two timing requests completed on uu. I retained the bytecode decision, including the rejected alternatives. The important distinction is between the effect of a change on an existing native deployment and the choice of deployment itself. A populated native store and a narrower set of guards both improved startup for their respective native controls. Those improvements did not make the measured native configurations economically attractive for this service.

### Prompt Context

**User prompt:** Same request as Step 1.

**Assistant interpretation:** Compare actual, previously unseen data and fresh-process costs. Report the negative deployment result with enough evidence to repeat or revisit it after changes to the compiler.

**Inferred user intent:** Establish whether the added compiler capabilities can close the observed gap and identify the remaining expenses without assuming that a removed VM dispatch represents a speedup.

### What I did

- Submitted the service and preparation protocols to the shared timing scheduler, preserving the independent images and worker records in the ticket. The [first receipt](../sources/clperf11-library.log) is `r11226`, job `j11227`, tree `99372714896226d3` on CPU 7. The [second receipt](../sources/clperf11-preparation.log) is `r11267`, job `j11268`, tree `acf0c5aba1ec586f` on CPU 15. The measured trees were based on `d5f54cb` and `abe6e61` respectively. The host [service state](../sources/clperf11-library.state.txt) and [preparation state](../sources/clperf11-preparation.state.txt) retain frequencies and neighboring CPU activity. I trimmed trailing whitespace on the CPU utilization lines. The original JSONL rows are unchanged.
- Verified the order, checksums, image identities, deployment decisions, linking, product publication, reuse and cleanup from the archives. Extended [the reader](../scripts/06-read.py) to apply the same identity and ownership checks to calibration and fresh-process product records as to measured rows.
- Calculated the per-worker and paired values with the original service measurement definitions. Added [the cumulative analysis](../scripts/09-economics.py), which bounds client overhead at every answer prefix, and checked the first and last half of each request block before considering any forecast.
- Updated sections 8 through 10 of [the guide](../design-doc/01-specializing-and-caching-hot-library-programs-using-measured-evidence.md) and the [ticket overview](../index.md). Recorded the result with the coordinator. Removed this worktree's two private Gate links once both requests had returned.

### Why

A single speed comparison between an all-native build and the VM would combine policy, compilation, store access, launch and runtime. The first group of experiments holds the deployment strategy fixed while changing program admission. The second keeps program membership fixed while changing verified call guards. The third uses the same grouped members and changes product reuse on a different input. The independent short study isolates preparation and training. These comparisons make a negative conclusion useful for the next implementation.

### What worked

- [The service reader](../scripts/06-read.py) reported `clperf11-library.jsonl verified workers 66 programs 31 frozen choice vm`. Seven candidates lost all 32 training comparisons on both the block and the launch-plus-block measure. No native combination could be faster at any prefix of its matched series, across 47 comparisons through answer 1,001. Several comparisons used the same VM worker.
- The dense candidate removed 13,230 VM steps per report. Those corresponded to 10,644 native steps and 2,586 services, including 2,016 actual invocations. It incurred a paired median of 1,306 ms more across 1,000 reports. Lisp heap allocations and collections were unchanged.
- Enabling only observed call names preserved 936 fast operations per report with no guard misses, saved 32,768 linked bytes and reduced median paired peak RSS by 18.13 MiB versus the default choices on these programs. The launch improvement of 569 ms survived the request block in all four pairs. Omitting `>=` removed 339 fast operations and added 339 services and invocations per report. The block became 1,013 ms slower at the paired median.
- All five populated workers on changed input hit both products. Against the empty store, the populated store improved launch by 1,539 ms and the sum of launch and block by 806 ms at the paired median. The VM still won all five launch-plus-block comparisons against the populated store, by a median of 4,103 ms.
- [The preparation reader](../scripts/08-cost.py) reported `verified 25 workers 8526781 image bytes 2426 feedback bytes`. Copying and identifying bytes added 11.51 ms at the paired median. Reading the record added another 4.18 ms. Proof extraction increased short transaction time in each comparison, by 301 to 810 ms.

### What didn't work

No submitted timing request or data reader failed. The first attempt to display too much evidence at once exhausted the available tool output, so I reran the offline readers and extracted the small summary tables. Reusing a product did not produce a faster REPORT block than publishing on an empty store. It improved startup enough to lower the total in all five pairs. The existing service data does not establish why the warm-store blocks ran slower, and the deployment controls varied considerably.

### What I learned

The four-program screen's second condition, the fraction of direct calls with a verified name match, made no additional exclusions in this sample. Counting calls alone picked a different program with zero eligible direct operations. The largest launch saving from the call policy came from reducing code generated for operations that this workload never exercised during profiling. The selective guard result is conditional on the observed input.

### What was tricky to build

The service measures whole blocks and individual responses. Per-response clocks omit the digest update and some loop work. Assigning the block's entire residual equally to every response would create fictitious timestamps. For each partial sum the analysis gives the candidate either none or all of its own residual and the control the opposite extreme. The resulting lower bound remained nonnegative at every native prefix. The startup and final block clocks are exact for the defined sum. The intervening PING and warmup protocol stays excluded.

### What warrants a second pair of eyes

Review the exact input digest and the clock boundaries. The storage result compares the same grouped programs and guards. The observed-only result compares ungrouped programs on the training input. Combining both improvements into one projected result would require a new measurement. The 47 native comparisons reuse their rotation's VM control and should not be treated as 47 independent statistical experiments.

### What should be done in the future

Repeat the checked comparison after the independent native operation and continuation work. The operator proof map remains compatible with that work as confirmed by the PERF-09 owner. Use the same procedure to derive a new selection on the new image. The coordinator is responsible for integration, the external milestone report and publication.

### Code review instructions

Begin with [the compact deployment table](../sources/clperf11-library.summary.tsv). For a particular launch or block result, read [the paired table](../sources/clperf11-library.pairs.tsv) and then the two rows in [the worker table](../sources/clperf11-library.workers.tsv) sharing the study and rotation. Compare the [decision](../sources/clperf11-library.decision.json) with the function `choose` in [05-policy.py](../scripts/05-policy.py). Check the exact sample sizes and program choices in [the program table](../sources/clperf11-library.programs.tsv). Inspect [the preparation comparisons](../sources/clperf11-preparation.pairs.tsv) separately.

### Technical details

The timing commands below ran from `/tmp/ctk-perf11-library`. The first Gate request took 19 minutes 49 seconds including scheduler and transfer time. The second took 1 minute 46 seconds. The timing host recorded 1,171 seconds and 103 seconds respectively. These durations are not request latencies.

```sh
tmux new-session -d -s ctk11-timing -c /tmp/ctk-perf11-library "PATH=\"/tmp/ctk-perf11-library/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:\$(dirname \"\$(command -v node)\"):/usr/local/bin:/usr/bin:/bin\" OUT=\"/tmp/ctk-perf11-library/ttmp/2026/12/16/CTK-CL-PERF-11--profile-guided-specialization-and-reuse-of-lisp-library-code/sources\" tools/bench/uu.sh clperf11-library > ttmp/2026/12/16/CTK-CL-PERF-11--profile-guided-specialization-and-reuse-of-lisp-library-code/sources/clperf11-library.log 2>&1"
tmux new-session -d -s ctk11-cost -c /tmp/ctk-perf11-library "PATH=\"/tmp/ctk-perf11-library/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:\$(dirname \"\$(command -v node)\"):/usr/local/bin:/usr/bin:/bin\" OUT=\"/tmp/ctk-perf11-library/ttmp/2026/12/16/CTK-CL-PERF-11--profile-guided-specialization-and-reuse-of-lisp-library-code/sources\" tools/bench/uu.sh clperf11-preparation setup > ttmp/2026/12/16/CTK-CL-PERF-11--profile-guided-specialization-and-reuse-of-lisp-library-code/sources/clperf11-preparation.log 2>&1"
```

Before using Python's strict paired iteration for the new offline script, the local feature probe `python3 -B -c 'print(list(zip([1], [2], strict=True)))'` returned `[(1, 2)]`. The final archive checks and removal of local links used the following commands.

```sh
ticket=ttmp/2026/12/16/CTK-CL-PERF-11--profile-guided-specialization-and-reuse-of-lisp-library-code
python3 -B "$ticket/scripts/06-read.py" "$ticket/sources/clperf11-library.jsonl"
python3 -B "$ticket/scripts/09-economics.py" "$ticket/sources/clperf11-library.jsonl" > "$ticket/sources/clperf11-library.summary.tsv"
python3 -B "$ticket/scripts/08-cost.py" read "$ticket/sources/clperf11-preparation.jsonl"
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate unlink
```

Both checks used the saved JSONL on the local machine. All compiler execution, SBCL comparisons and timed workers ran through Gate. There were no changes to compiler code after the [434-item checkpoint](../sources/06-checkpoint.log).

`docmgr doctor --ticket CTK-CL-PERF-11 --stale-after 30` reported `All checks passed`. I checked 151 relative Markdown links throughout the ticket against the current tree and left the coordinator's publication task open.
