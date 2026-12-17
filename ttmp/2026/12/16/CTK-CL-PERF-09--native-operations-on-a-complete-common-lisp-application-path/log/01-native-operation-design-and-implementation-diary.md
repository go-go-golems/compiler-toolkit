---
Title: Native operation design and implementation diary
Ticket: CTK-CL-PERF-09
Status: active
Topics:
    - testing
    - tooling
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Independent notes for the guarded operation study."
LastUpdated: 2026-12-16T21:53:33.580045-05:00
WhatFor: "Keep design assumptions, probes, failed attempts and decisions reproducible."
WhenToUse: "Review each step alongside its source change and evidence."
---

# Native operation design and implementation diary

## Step 1: Relate the cost of a single request to a complete workload

I started from `23216db` in the isolated `ctk/cl-perf-09` worktree at `/tmp/ctk-perf09-reads`. I followed the path from a report's source form to a call that cannot stay inside generated code. One immediate question was whether a cheap primitive can force the publication of every suspended caller. The previous measurements answer that question for a controlled example. They leave open which primitives account for time in the application.

### Prompt Context

**User prompt (verbatim)**

> ok, create the tickets, for each Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
> Adjust when and if needed and update the design docs accordingly.
>
> Then work on them, in parallel if appropriate, and after each big milestone,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation** — Own CTK-CL-PERF-09, connect the existing call, heap and window contracts to a measured operation family, then implement and measure it after the design upload and profile are available.

**Inferred user intent** — Reduce the measured distance to SBCL through general compiler improvements. Supply enough detail for an intern to reproduce the analysis, find the guard that makes an operation legal and decide when to reject a performance hypothesis.

### What I did

- Read `AGENTS.md`, the toolkit README, guide, design and API policy, the two required Gate chapters and the feature-test playbook. Read the docmgr, diary, git and textbook skills.
- Probed `docmgr status --summary-only` in the isolated worktree. It found the local ticket tree and 216 tickets. Inspected the ticket, document, task and relation interfaces before using them.
- Created the workspace and independent diary. Recorded the measured baseline from PERF-07 and inspected `native.ts`, `native-sites.ts`, `native-mid.ts`, `native-stack*.ts`, `native-transfer.ts`, `heap.ts` and the language primitives.
- Coordinated the call-site boundary with PERF-10. That work owns the continuation protocol. Operation guards may require extra inputs after the function cells and before the first packed frame. Any read there must be valid each time generated code resumes.

### Why

A single primitive request can change what the runtime must expose to a caller. The experiment needs separate counts for operation hits, service exits, published callers, transfer words and wall time.

### What worked

The existing selector, generated miss branch and verified window already define where an operation may run and where the original bytecode must resume. The PERF-07 data preserve both a representative service and a leaf-only intervention.

### What didn't work

No command failed in the initial inspection. Existing timings cannot identify the expensive operator in the report. Their counts aggregate all the calls.

### What I learned

The ordinary entry, loop and packed stack can each recognize operations. Adding a new name to a recognizer shared by all three is safe only if every consumer understands the new operation and can supply its proof.

### What was tricky to build

A projected field can contain another heap object. The field word remains useful as an ordinary Lisp value, but treating it as another projected object without a fresh identity and shape check would read the wrong state after mutation or a service.

### What warrants a second pair of eyes

Review any plan that retains a literal from a peer after its function is rebound. Confirm that a diagnostic observer cannot create an unaccounted re-entry between projection and use.

### What should be done in the future

Use PERF-08 to choose an operation family. Keep the profile and observer separate from clean timings. Ask the coordinator to publish the reviewed guide before code changes.

### Code review instructions

Start with the guide's evidence table, follow a failed guard to `Machine` and compare the scope of the proposed proof with the existing window verifier. No new compiler behavior is claimed in this step.

### Technical details

```sh
docmgr ticket create --ticket CTK-CL-PERF-09 --title 'Native operations on a complete Common Lisp application path' --topics testing,tooling
docmgr doc add --ticket CTK-CL-PERF-09 --doc-type design-doc --title 'Keeping common Lisp reads and calls in generated code'
docmgr doc add --ticket CTK-CL-PERF-09 --doc-type log --title 'Native operation design and implementation diary'
```

The task IDs and file relations are in `tasks.md` and the document frontmatter. The source commit for the application is `23216db`. The archived timings belong to the PERF-07 study and keep that study's revisions.

### Guide review and validation

I reread the worked example as an intern and checked the route from the transfer planner into `Machine.drive`. The VM instruction counter excludes service requests that still cause a machine step. I made that distinction explicit in the table commentary. I also clarified that building a diagnostic graph does not link an executable. The first link check resolved all 38 design references and four index references. `docmgr task check --ticket CTK-CL-PERF-09 --id bwa5` marked the trace complete. `docmgr doctor --ticket CTK-CL-PERF-09 --stale-after 30` returned `All checks passed`. Gate and timing runs await the measured operator selection.

Two filename probes needed correction while preparing the reproduction instructions.

```text
$ rg 'native|cl/' .gate.d/*lisp*.ts | head -14
zsh:1: no matches found: .gate.d/*lisp*.ts

$ rg -n 'g\.suite|timing|50-time|bench/uu.sh' ttmp/2026/12/16/CTK-CL-PERF-07*/gate/*50* | head -8
zsh:1: no matches found: ttmp/2026/12/16/CTK-CL-PERF-07*/gate/*50*
```

Listing the directories showed the shared workspace suite in `.gate.d/10-suites-packages.ts` and the sustained-service timing definition in the PERF-07 ticket's `gate/82-service.ts`. The guide now uses the actual linked file names. The two PERF-07 receipts confirm run IDs `r11047` and `r11054`.

## Step 2: Select indexed reads and character relations from the VM census

The PERF-08 census arrived before implementation. It changes the priority from a possible list projection to the two classes of operation that occur on the regular-expression path. Ordinary entry must receive the improvement because the previous report policy recorded no packed runs.

### Prompt Context

**User prompt** — See Step 1. The instruction to adjust the design when needed applies to the new profile.

**Assistant interpretation** — Compare the census with the sustained baseline, constrain the implementation to a real problem and revise the guide before upload.

**Inferred user intent** — Demonstrate a change on a real application with controlled evidence for both the compiler mechanism and the net performance effect.

**Commit (design)** — `a8ea7d0` supplied the first complete guide, task list and diary.

### What I did

- Read the archived first entry worker in PERF-07 `sources/clperf07-service.jsonl`. Subtracting the pre-block request counts and dividing by 1,000 gives 427 services, including 165 calls, 55 scopes, 35 block entries, 92 leaves and 45 done operations per request. The worker had zero packed runs.
- Read PERF-08 `sources/01-census-x64.work.txt` and checked `scripts/01-ledger.mjs` and `scripts/02-read.py` to distinguish actual host dispatches from direct sites. Verified the language contracts against `arrays.ts`, `strings.ts` and `text-forms.ts`.
- Revised the design and marked task `emvn`. Agreed with the continuation owner to keep indexed projections in ordinary transfers and permit character comparisons through shared immediate lowering.

### Why

Two anonymous CL-PPCRE functions account for 18,936 of 50,388 VM steps in two reports. Compiling only the application misses this cost. The proposed indexed reads and two observed relations account for 1,374 host calls and 1,348 statically named calls across the whole workload.

### What worked

The existing comparison parser distinguishes exact relations and case folding. The heap represents simple strings and general vectors directly. A receiver and index can be checked from live sources and matched again at the actual call.

### What didn't work

No command failed during the census review. The aggregate census cannot prove that each counted operation occurred in a selected function or that its arguments can be recovered at entry.

### What I learned

An actual host invocation of `CHAR=` need not arise from a statically named bytecode call. The census reported 256 actual invocations and 230 direct calls. Admission policy needs its own control.

### What was tricky to build

A receiver may have been produced by a global lookup or a captured read. Both are machine services. The current entry packet can supply that value without invoking a lookup twice.

### What warrants a second pair of eyes

Check that a stale projection cannot match on the wrong entry and that a failed character relation still validates the final argument. Check that packed roots decline a frame-only projection.

### What should be done in the future

After publication implement character lowering and guarded reads, then measure with admission fixed. Keep the original application-only policy as a separate reach control.

### Code review instructions

Read the new profile table and selected-design subsection. Compare the four host counts with `HOST vm` and the eligibility bound with `DIRECT vm`. Review the frame-only guard requirement with PERF-10.

### Technical details

All census totals in the design are for two complete reports in `r11137`. Timings still come solely from the archived PERF-07 runs.

## Step 3: Lower ordered character comparisons through the existing immediate guard

After the coordinator verified the reMarkable upload of the `83deb3a` revision, I merged PERF-08's existing worker and census protocol. The shared comparison code now emits a relation on encoded Unicode scalars only after independently checking every tag. This applies to ordinary calls, private loops and nested native calls.

### Prompt Context

**User prompt** — Step 1, implementation after publication.

**Assistant interpretation** — Keep the new operation in the existing builder policy and require real machine evidence for valid and invalid operands.

**Inferred user intent** — Extend the shared compiler mechanism with tests that expose incorrect shortcuts in the fast path.

**Commits** — `83deb3a` revised the guide with the measured selection. `fe43a3a` merged the PERF-08 harness at `dff0225` without rewriting either guide.

### What I did

- Ran `npm ci --offline --ignore-scripts --no-audit --no-fund`. It installed 40 packages in the isolated worktree.
- Reused `comparison` from `text-forms.ts` to select case-sensitive relations and the established Mid operations for exact comparisons. Checked earlier unsigned i64 comparisons in `native-stack-mid.ts` and the window whitelist.
- Added paired native and WebAssembly tests for Unicode order, equality, mixed tags, a late type error, distinctness, folded predicates, a restartable loop and a packed recursive caller.
- Linked the ticket-only suite with `npm run -s gate -- link ttmp/2026/12/16/CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/gate/77-reads.ts`. Its scope is the workspace type check followed by this test file with checks enabled.

### Why

A tagged character is a monotonically increasing encoding of the Unicode scalar. An arithmetic tag test based on the bitwise OR of all operands cannot establish that every tag equals 11. A trailing fixnum zero leaves the OR unchanged.

### What worked

The elevated plan selected precisely one job on each native architecture. Gate `r11146` passed both, running two tests per engine in the paired test definitions. See [the receipt](../sources/01-char.log). No local tests or timings ran.

### What didn't work

```text
$ rg -n 'character.*(error|α)|handler-case.*type-error|CHAR<=' apps/common-lisp/test/strings.test.ts | head -10
rg: apps/common-lisp/test/strings.test.ts: IO error for operation on apps/common-lisp/test/strings.test.ts: No such file or directory (os error 2)
$ npm run -s gate -- plan test --base 23216db --suites cl/guarded-reads | tail -14
gate: Command failed: git -C /tmp/ctk-perf09-reads add -A
error: unable to create temporary file: Read-only file system
error: apps/common-lisp/src/world/native-arithmetic.ts: failed to insert into database
error: unable to index file 'apps/common-lisp/src/world/native-arithmetic.ts'
fatal: updating files failed
```

Repository search located `world-strings.test.ts`. The Git object database is shared and read-only to a sandboxed Gate client. Repeating the plan with reviewed access produced the expected two jobs.

### What I learned

A declined ordinary call and a loop or peer optimization have independent selection. The matched comparison will use the same entry set with and without the ordinary operators.

### What was tricky to build

A false comparison does not exempt later operands from type checks. The test checks the datum supplied by the Lisp type condition and that exactly one original call was requested.

### What warrants a second pair of eyes

Check that the parser recognizes only exact character relations here and does not accidentally accept folded string calls. General distinctness needs all-pairs checking, so the primitive retains higher arities.

### What should be done in the future

Add checked indexed reads and a service ablation that separately shows the effect of admission, comparisons and reads.

### Code review instructions

Review the small changes in `native-arithmetic.ts`. Follow the negative cases in `native-reads.test.ts` and check the two architecture lines in the receipt.

### Technical details

```sh
tmux new-session -d -s ctk09-01-char -c /tmp/ctk-perf09-reads '( ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 23216db --suites cl/guarded-reads --no-supersede ) >ttmp/2026/12/16/CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/sources/01-char.log 2>&1'
```

## Step 4: Prepare checked array elements and preserve a call's original operands

I added an indexed read to the ordinary activation path. The packer resolves potential receivers and indices from values already demanded by the current transfer plan. It copies a single checked field. The generated call must still establish primitive identity, valid evidence and equality of the actual receiver and index. No guest address is derived from a Lisp handle.

### Prompt Context

**User prompt** — Step 1, implement the selected design and revise it using evidence.

**Assistant interpretation** — Keep the initial optimization applicable to measured library functions while protecting nested results, observation, conditions and collection.

**Inferred user intent** — Use the shared IR and verifier to make a consequential new operation safe. Show what happens on invalid inputs and changing heap state.

**Commit (code)** — `4325d31` is the preceding character-relation change.

### What I did

- Introduced `native-reads.ts` for straight-line source recovery, the four-field evidence layout and sampling. A source uses an already populated input lane or the program's literal word. The ordinary transfer plan owns the source list.
- Extended the ordinary site recognizer, frame verification, demand integration and Mid guard. Explicitly excluded frame-only reads from packed entry. The continuation owner knows about `layout.reads`. Peers and independent loops still recognize only operations on immediate operands.
- Added native and WebAssembly fixtures for nested `SCHAR` on an `SVREF` result, incoming packets, collection after mutation, invalid indices and shapes, trace and redefinition, declined operators and a graph with a forged offset. Added separate checks for a replacement during argument evaluation and symbols in another package.
- Extracted the distribution of existing direct calls from PERF-08's archived profile with `python3 -B ttmp/2026/12/16/CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/scripts/01-site-summary.py`. [This table](../sources/01-site-summary.tsv) is an analysis of recorded observations. It did not run the compiler.

### Why

The leading two closure bodies execute 378 direct `SCHAR` calls in two reports. No direct `SVREF` or character comparison occurs in those functions. Testing only those leaders would say nothing about the other operations, so a second cohort admits every function that had a direct candidate in the checked VM census.

### What worked

Gate `r11149` passed the initial read cases and type check on both architectures. [Receipt](../sources/02-reads.log). A nested projection uses the first checked result as a new receiver and verifies the second storage kind independently. After a miss it writes a non-object word into that result lane before sampling any dependent projection.

### What didn't work

The initial controller submission for the integration probe was interrupted before execution by a review timeout.

```text
$ tmux new-session -d -s ctk09-03-service -c /tmp/ctk-perf09-reads '( ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 23216db --suites cl/operation-service --no-supersede ) >ttmp/2026/12/16/CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/sources/03-service.log 2>&1'
exec_command failed: CreateProcess { message: "Rejected(\"The automatic permission approval review did not finish before its deadline. Do not assume the action is unsafe based on the timeout alone. You may retry once, or ask the user for guidance or explicit approval.\")" }
```

The single authorized retry included the added guard cases. It successfully submitted `r11158`.

### What I learned

The current array implementation classifies direct `string` and `vector` storage as simple rank-one arrays. A descriptor can represent other valid shapes. Leaving descriptors with the ordinary primitive provides the original array checks and conditions and avoids speculative work on displacement chains.

### What was tricky to build

A copy of a previously valid handle can become stale after an update and collection. Every entry invalidates its projection flags before sampling. Any nested consumer must read either a currently prepared field or the non-object word installed on its producer's miss. The raw i64 contents of an unprepared result never count as a live root.

### What warrants a second pair of eyes

Check the lifetime of the projection with PERF-10. Observe the number of extra input words and the effect of excluding packed root admission. Inspect the final cost to functions containing several indexed calls where one branch never executes.

### What should be done in the future

Run the verified service ablations and compare the marginal cost. Keep the default entry policy independent.

### Code review instructions

Read `native-reads.ts` beside `native-transfer.ts` and the offsets in `native-frame.ts`. Follow the validity conjunction to `native-mid.ts`. Inspect each miss case in `native-reads.test.ts` before interpreting timing.

### Technical details

```sh
tmux new-session -d -s ctk09-02-reads -c /tmp/ctk-perf09-reads '( ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 23216db --suites cl/guarded-reads --no-supersede ) >ttmp/2026/12/16/CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/sources/02-reads.log 2>&1'
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/gate/78-operations.ts
tmux new-session -d -s ctk09-03-service -c /tmp/ctk-perf09-reads '( ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 23216db --suites cl/guarded-reads,cl/operation-service --no-supersede ) >ttmp/2026/12/16/CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/sources/03-service.log 2>&1'
```

Gate `r11158` subsequently passed all four items with the additional cell-replacement checks and service verification. [The x64 work log](../sources/03-work-x64.txt) and [the arm64 work log](../sources/03-work-arm64.txt) both show the same two-report reduction of 378 `SCHAR` host calls for the two leaders. With all ten active function identities selected, the candidate treatments avoided 1,346 of 1,348 direct target calls. Read the follow-up step for the transfer costs and paired timing study.

## Step 5: Isolate missed guards and ablate the measured service

The first complete comparison accounted for every removed host call. Its two unresolved `SCHAR` calls warranted a targeted diagnostic before timing could inform adoption. I added an observer to the diagnostic flavor only and recorded the actual resumption slice. The timed process installs no ledger and uses no observer.

### Prompt Context

**User prompt** — See Step 1, measure and revise the design based on new facts.

**Assistant interpretation** — Show successes and failures in a complete service and avoid a change designed specifically for the remaining isolated call.

**Inferred user intent** — Keep compiler design decisions attributable to reproducible measurements and the actual language semantics.

**Commits** — `a56a0ee` implemented guarded indexed reads. `a307794` recorded the worker selection, differential protocol and verified controls used for the clean timing experiment.

### What I did

- Added `scripts/02-service.mjs`, `scripts/02-drive.py`, `scripts/03-summary.py` and `gate/78-operations.ts`. Reused PERF-07's service consumer and PERF-08's program attribution. The ticket-specific parts select operations from the observed admission set, reconcile the guard and request deltas, and schedule two controlled comparisons.
- Submitted `r11172` with `tools/bench/uu.sh`. The only worktree addition at submission was the log being written under `sources`, so the receipt records `a307794 + changes`.
- Added a diagnostic observer recording only the call location, verified instruction names and heap kinds for rejected guards. Checked scalar boundary pairs and stale evidence across entry paths.
- Recorded the implementation path and diagnostic totals in section 7 of the guide. Checked the narrowed milestone plan against `23216db`.

### Why

The complete application uses more than one kind of value-producing operation. The largest two closures can test the marginal value of string reads. They never evaluate the other candidates. Additional members selected by actual dispatch are required to attribute the other guards.

### What worked

Both targets passed `r11181`, including 36 scalar pairs across all six ordinary predicates, a repeated projection after a service and branch, and the seven diagnostic treatment workers. [x64 evidence](../sources/04-miss-x64.txt) and [arm64 evidence](../sources/04-miss-arm64.txt) agree on the exact missed site and original argument kinds.

### What didn't work

The straight-line plan cannot predict the index computed by `1-` in `scanner.lisp` at the only missed PC. This costs one outstanding `SCHAR` request per report. No command failed in this step.

### What I learned

A selected site and correct runtime operand types do not prove availability at entry. The index is only computed at PC 153, the same location where the activation resumes. The call at PC 155 must still check the index. Predicting arithmetic in the packer for this sole call would add another implementation of part of the operator grammar.

### What was tricky to build

Some services already avoid a generated invocation because the next instruction requires immediate work. Counting one saved invocation per removed host call would overstate the benefit. Use the actual invocation counter.

### What warrants a second pair of eyes

Compare the original and later diagnostic work counts, especially the two `SCHAR` misses, with the observer enabled only in the second diagnostic. Check link and dispatch counts within each paired comparison. Absolute dispatch totals vary between independent image builds.

### What should be done in the future

Assess the clean timing distributions and scope any adoption claim to the measured treatment. Refresh the article evidence after integration if other ticket changes alter admission.

### Code review instructions

Begin with the release-independent `01-site-summary.tsv`. Trace the matching predicate in `02-service.mjs`. Inspect the checks in `02-drive.py` and verify the single selected call sequence in the recorded logs.

### Technical details

```sh
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r11158 cl/operation-service@x64 > ttmp/2026/12/16/CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/sources/03-work-x64.txt && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r11158 cl/operation-service@arm64 > ttmp/2026/12/16/CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/sources/03-work-arm64.txt
tmux new-session -d -s ctk09-clperf09-ops -c /tmp/ctk-perf09-reads '( PATH="$(pwd)/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT="$(pwd)/ttmp/2026/12/16/CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/sources" tools/bench/uu.sh clperf09-ops ) >ttmp/2026/12/16/CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/sources/clperf09-ops.log 2>&1'
tmux new-session -d -s ctk09-04-guard-path -c /tmp/ctk-perf09-reads '( ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 23216db --suites cl/guarded-reads,cl/operation-service --no-supersede ) >ttmp/2026/12/16/CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/sources/04-guard-path.log 2>&1'
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r11181 cl/operation-service@x64 > ttmp/2026/12/16/CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/sources/04-miss-x64.txt && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r11181 cl/operation-service@arm64 > ttmp/2026/12/16/CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/sources/04-miss-arm64.txt
npm run -s gate -- plan checkpoint --base 23216db --suites test/apps/common-lisp,cl/operation-service
```

## Step 6: Compare warm workers and check the Common Lisp workspace

I compared the complete service on uu's isolated timing CPU. The two operation families each shortened every paired report block. The wider library cohort still took longer and reached a higher peak resident size than the same run's VM. This distinction determines the deployment recommendation.

### Prompt Context

**User prompt** — Step 1, implement the performance roadmap and document the actual result.

**Assistant interpretation** — Quantify the effect of the implementation with an unchanged admission set and state which costs remain.

**Inferred user intent** — Support decisions about moving ordinary work to generated code with application evidence, including negative conclusions.

**Commit (code)** — `d67287e` added the Unicode boundary comparison, stale projection regression, missed-call diagnostic and implementation walkthrough. The warm timing input was `a307794`.

### What I did

- Recorded the [timing receipt](../sources/clperf09-ops.log), [CPU isolation state](../sources/clperf09-ops.state.txt) and [original JSONL](../sources/clperf09-ops.jsonl) from `r11172`. The copied CPU state file had one trailing blank on its group activity line. I stripped that trailing blank for the repository whitespace check. The JSONL is unmodified.
- Ran the audit twice, once for individual worker rows and once for paired differences. It checked all reply hashes, input identity, fresh worker protocol, selected function identities, rotation order, closed image counts and absence of diagnostic ledgers.
- Requested the reached Common Lisp workspace and operation study via the narrowed checkpoint. The [r11190 receipt](../sources/06-checkpoint.log) records the final result.

### Why

An opportunity count cannot capture the cost of additional guards, projection packing, changed transfer demand or fewer native invocations. The control and treatments ran in distinct private processes and shared the same source and producer image.

### What worked

- Two leaders reduced the median elapsed block from 10.959 to 10.693 seconds for 1,000 checked reports. Both orders improved.
- In the broader selection, the previous operators took 13.239 seconds, comparisons took 12.580 seconds and both additions took 11.704 seconds. The paired change for the combined treatment was −1,502 ms, ranging from −1,729 to −729 ms across four rotations.
- Gate `r11190` passed all 386 listed items, 384 executed and two already proven. There were 935 tests per check mode on each of x86-64 and AArch64. The complete-service study passed on both.

### What didn't work

The wider native selection was slower than VM in every rotation. Its median block was 21.4% longer and its paired lifetime peak resident memory increase was 107.53 MiB. The leader-only p95 was worse in both rotations despite the lower total time. No command failed during the analysis.

### What I learned

For the same wider native selection there were 673 fewer host calls and 454 fewer invocations per report, at a net increase of 595 Lisp words transferred. The number of Lisp allocations and collections stayed identical. Compare this mechanism against the remaining 3,938 services per report.

### What was tricky to build

The median of paired differences can differ from the difference of the medians. Use one row per independent process and match within a rotation. Keep the two-leader orders separate from the wider crossover.

### What warrants a second pair of eyes

The operator treatments hold the entry predicate fixed. The VM comparison includes that predicate's cost together with the cost of invoking generated code. The historical SBCL timings came from a different run and are not a paired reference.

### What should be done in the future

The measured service excludes first-use linking. Measure the same eight pools on a fresh, restored application. Keep startup costs and sustained requests in separate tables.

### Code review instructions

Read `scripts/03-summary.py` before `sources/05-paired.tsv`. Check the `all/base` and `all/vm` rows for elapsed block time, resident memory, input and output words, native invocations and call requests. See section 8 in the design for interpretation.

### Technical details

```sh
set -e
python3 -B ttmp/2026/12/16/CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/scripts/03-summary.py ttmp/2026/12/16/CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/sources/clperf09-ops.jsonl > ttmp/2026/12/16/CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/sources/05-workers.tsv
python3 -B ttmp/2026/12/16/CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/scripts/03-summary.py ttmp/2026/12/16/CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/sources/clperf09-ops.jsonl --pairs > ttmp/2026/12/16/CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/sources/05-paired.tsv
tmux new-session -d -s ctk09-06-checkpoint -c /tmp/ctk-perf09-reads '( ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base 23216db --suites test/apps/common-lisp,cl/operation-service --no-supersede ) >ttmp/2026/12/16/CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/sources/06-checkpoint.log 2>&1'
```

## Step 7: Account for first-use compilation and hand off the verified evidence

The steady-state advantage was measurable, but it did not answer what the caller pays to create native code on the first report. I added a scoped first-use worker over the same restored applications and the same admission policy. A separate untimed probe measures Mid value counts and frame extents. The timed worker records nested phase intervals without walking the graph.

### Prompt Context

**User prompt** — Step 1. The performance analysis covers compiler work and execution. The coordinator will publish the final report and close the ticket.

**Assistant interpretation** — Measure first-use cost separately from steady-state response latency and support review of all raw data from a clean checkout.

**Inferred user intent** — Identify the benefit and the cost of the new operations without implying an unconditional increase in performance.

**Commits** — `e86b379` recorded the warm evidence and checkpoint. `97aeac6` shared the admission predicate, factored the image setup, and introduced the first-report study. The final evidence commit follows this entry.

### What I did

- Reused the shared service protocol, with one predicate for the warm and startup workers. The warm evidence audit still reproduced its checked-in paired table exactly after the extraction.
- Added a ticket-only first-entry wrapper around `Session.start`, `Backend.compile` and the native link callback. The first Gate probe exercised those exact callback boundaries and verified all linked pools were released. No clock ran in the structural check.
- [Gate r11211](../sources/07-build.log) passed both the original service protocol and the first-use probe on uu and bling after the refactor. The native targets agreed on the 82 generated functions and all three Mid counts. Both probes use the ten function identities observed in eight program pools.
- Submitted [Gate timing r11224](../sources/clperf09-startup.log). Its only uncommitted addition at submission was the log redirection. The raw JSONL and CPU-state record are in `sources`. I removed one trailing blank from the CPU-state activity line, preserving all readings.
- Reconciled the raw rows with `scripts/09-evidence.py`, updated the index and guide, and added file relations and a change log. The open publication task belongs to the coordinator.

### Why

The selected operators increased generated IR size. They could reduce service work while increasing first-use latency. Those two outcomes have different implications for short-lived processes and resident applications.

### What worked

The structural check counted 39,656 Mid values with the old operator set and 41,176 with both improvements. The corresponding per-pool maximum frame counts summed to 577 and 615 words. File sizes were unchanged within each target. The offline review reproduced the four TSV files and reconciled the diagnostic counts on both architectures, apart from aggregate VM instruction totals which varied by image.

### What didn't work

The first native report was more expensive with both additions in all four matched rotations. Median first-use wall time increased from 5,272.446 to 5,698.751 ms. The paired difference was +238.602 ms. Warm savings do not repair the measured native deficit against the VM. No command failed after the first-use probe.

### What I learned

The paired increases for the backend, its link callback and remaining work were +242.480, +149.737 and +92.743 ms. Here `nativeWindow` includes target generation and assembly. The timer does not isolate the dynamic loader. The eight compiled program pools cover many more functions than the ten active identities that caused compilation.

### What was tricky to build

The checked first-use protocol must validate the same service replies without including graph measurement in native compilation timings. The probe therefore traverses Mid only when timers are disabled. The first-report timer wraps the first call to `Session.start` and removes itself immediately.

### What warrants a second pair of eyes

The crossover calculation in the guide is illustrative. First-use timing excludes response I/O. The sustained wall clock includes the exchange. The samples are separate, and other Gate jobs were active outside the reserved group during the first-use comparison. No validation justifies using 159 reports as an automatic admission threshold.

### What should be done in the future

Track program scope, accepted operations and continuation costs separately when the other performance tickets are integrated. The coordinator owns final reader and Obsidian publication. Task `3gn2` remains open until that handoff is complete.

### Code review instructions

Start with the guide's results and sections 7–9. Compare `07-worker.mjs` with the live machine's `activate` and `link` methods. Run the offline evidence command to reproduce the derived tables. The checked-in [review](../sources/09-review.txt) records the 20 warm and 16 cold workers.

### Technical details

```sh
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/startup/79-compiler.ts
tmux new-session -d -s ctk09-07-build -c /tmp/ctk-perf09-reads '( ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 23216db --suites cl/operation-service,cl/operation-compiler --no-supersede ) >ttmp/2026/12/16/CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/sources/07-build.log 2>&1'
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r11211 cl/operation-compiler@x64 > ttmp/2026/12/16/CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/sources/07-compile-x64.txt && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r11211 cl/operation-compiler@arm64 > ttmp/2026/12/16/CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/sources/07-compile-arm64.txt
tmux new-session -d -s ctk09-clperf09-startup -c /tmp/ctk-perf09-reads '( PATH="$(pwd)/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT="$(pwd)/ttmp/2026/12/16/CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/sources" tools/bench/uu.sh clperf09-startup ) >ttmp/2026/12/16/CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/sources/clperf09-startup.log 2>&1'
set -e
python3 -B ttmp/2026/12/16/CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/scripts/08-startup-summary.py ttmp/2026/12/16/CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/sources/clperf09-startup.jsonl > ttmp/2026/12/16/CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/sources/08-workers.tsv
python3 -B ttmp/2026/12/16/CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/scripts/08-startup-summary.py ttmp/2026/12/16/CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/sources/clperf09-startup.jsonl --pairs > ttmp/2026/12/16/CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/sources/08-paired.tsv
python3 -B ttmp/2026/12/16/CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/scripts/09-evidence.py > ttmp/2026/12/16/CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/sources/09-review.txt
```

### Final review

I rechecked all 81 guide links and the other 28 Markdown links in this workspace. Every target existed. `docmgr doctor --ticket CTK-CL-PERF-09 --stale-after 30` reported all checks passed. Re-running `scripts/09-evidence.py` reproduced the recorded review. I removed this worktree's three temporary Gate links with `npm run -s gate -- unlink` for `79-compiler.local.ts`, `78-operations.local.ts` and `77-reads.local.ts`. The original numbered recipes remain in the ticket. All implementation and measurement tasks are checked. The publication task remains open for the coordinator.
