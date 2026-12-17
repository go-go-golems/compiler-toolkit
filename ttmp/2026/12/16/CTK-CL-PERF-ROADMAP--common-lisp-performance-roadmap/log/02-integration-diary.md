---
Title: Integration diary
Ticket: CTK-CL-PERF-ROADMAP
Status: active
Topics:
    - frontend
    - backend
    - testing
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Implementation evidence and decisions for CTK-CL-PERF-ROADMAP
LastUpdated: 2026-12-16T10:53:09.582768561-05:00
WhatFor: Record the work and its validation
WhenToUse: Before resuming implementation or interpreting the measurements
---

# Integration diary

## Step 1: Establish a common revision and split the work

The design and evidence commit `9b64a50` contains the [roadmap](../design-doc/01-making-common-lisp-programs-fast-to-build-start-and-run.md) and seven implementation guides. The user then requested implementation and a series of reports. This diary records decisions that affect the integrated branch.

### Prompt Context

**User prompt (verbatim)**

> Then implement, you can use subagents when appropriate. All should commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> After each milestone / significant work is done:
>  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation**

Coordinate the implementations and document the measured outcomes at each milestone.

**Inferred user intent**

Make each performance claim traceable to correct behavior on a reproducible workload.

### What I did

- Ran `docmgr doctor --ticket <id> --stale-after 30` on all eight ticket ids. Each passed. Each upload returned `OK: uploaded` in `/ai/2026/12/16/Compiler-Toolkit/Common-Lisp/Performance`.
- Started PERF-01 in the main workspace and gave the live call, compiler policy and independent heap census work separate branches `ctk/cl-perf-02`, `ctk/cl-perf-03` and `ctk/cl-perf-05` from the same tree.
- Reviewed the existing vault article on RET6 to preserve the project series and its date layout.

### Why

The historical reference already supplies the matched arithmetic and conformance controls needed to start independent pilots. Collect a clean integrated baseline concurrently and block adoption on the resulting evidence.

### What worked

All linked guides resolved. Git committed the intended 58 paths. Existing unrelated working files were excluded.

### What didn't work

`git diff --cached --check` reported `sources/r10529.state.txt:3: trailing whitespace.` The worker's CPU utilization line ended with a space. Removed that space and reran the check. The JSONL measurement rows were unchanged.

### What I learned

Restoration order is shared by live definition lookup and grouped preparation. PERF-03 can build on the early PERF-02 commits once the registration split is stable.

### What was tricky to build

Each timing configuration replaces the same Gate entry. Dedicated detached worktrees at the common revision allow the configurations to stay isolated without changing their source identities.

### What warrants a second pair of eyes

Review the combined registration and activation order before drawing conclusions from the individual results.

### What should be done in the future

Publish milestone evidence and integrate only after reviewing both behavior and costs.

### Code review instructions

Start with `git show --stat 9b64a50`, [the task list](../tasks.md) and the individual implementation logs.

### Technical details

The original root branch is `ctk/common-lisp-performance-roadmap`. Gate uses the repository's scoped Tailscale client. Tests count native x64 and arm64 by default. The VM is a Lisp deployment within those suites.

## Step 2: Integrate the first six implementations and freeze the qualification candidate

Closed the baseline with `3865b9e`, pushed its full project article to go-go-parc at `9d32224`, and integrated each completed line on the local compiler branch.

### Prompt Context

**User prompt**

See Step 1.

**Assistant interpretation**

Coordinate the implementations and document the measured outcomes at each milestone.

**Inferred user intent**

Make each performance claim traceable to correct behavior on a reproducible workload.

### What I did

- `c35d927` merges PERF-02 and `5d269b6` merges PERF-03. The two lines share helper code.
- `dabd7b1` merges PERF-04 including the joint emitter and updated experiment. `52d522f` merges PERF-05 implementation. `22c5694` merges PERF-06. `f391095` merges registry tooling. `e544e74` records the last heap evidence before the candidate freeze.

### Why

A single build must support on-demand compilation, a multi-owner code image, nested calls and storage changes. A set of separate successful checkouts would not establish that result.

### What worked

Checkpoints `r10663`, `r10677`, `r10805`, `r10757` and `r10798` passed their ticket-specific scopes. The first named comparison pilot matched the two earlier registries on a short chapter and checked a positive recursion control.

### What didn't work

The shared emitter signature conflicted during `git merge --no-edit f3172eb` in PERF-04. An isolated helper experiment initially failed when combined with the stricter window partition. See the exact messages and resolution in PERF-04 Step 3. No unresolved conflict remained when integrating that branch.

### What I learned

The economics of the generation unit depend on how often installed code runs and how long each owner survives. A grouped image with one old closure remains a full image. A restored application can save installation time with native products while still getting a quicker first result from the VM.

### What was tricky to build

The registry is independent of the application and measurement controls. Gate pass counts establish that a requested observation completed. Compare historical and new named dispositions separately.

### What warrants a second pair of eyes

Check the measurements, worker contracts, error records and shared runtime changes. Revisit all proposed defaults with an independent client.

### What should be done in the future

Complete the named matrices, tests across packages, measurements and reports. Retain worktree-specific overlays only while needed.

### Code review instructions

Review `git log --first-parent 9b64a50..e544e74`. The implementation histories live in each ticket's log directory. The final assessment starts in [PERF-07](../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/index.md).

### Technical details

Ordinary VM and generated code deployments run in `r10818`. `r10823` uses the bounded stack on the same revision under its own Gate overlay. A scoped Gate client reaches the shared scheduler over the existing private route.

## Step 3: Publish the implementation series and join the application choices

The first six tickets now have technical reports in the compiler checkout and the go-go-parc vault. Qualification remains open on the frozen compiler at `e544e74`. The subsequent commits contain experiments, receipts and documentation.

### Prompt Context

**User prompt**

See Step 1.

**Assistant interpretation**

Coordinate the implementations and document the measured outcomes at each milestone.

**Inferred user intent**

Make each performance claim traceable to correct behavior on a reproducible workload.

### What I did

Published the reports in milestone order and verified each pushed commit. In the compiler ticket the same narrative appears as a reference document.

| Work | Compiler report | Vault | Article |
|---|---|---|---|
| PERF-01 | `3865b9e` | `9d32224` | [Measuring the cost of compiling and running Common Lisp programs](../../CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/reference/01-measuring-the-cost-of-compiling-and-running-common-lisp-programs.md) |
| PERF-02 | `4b2fefe` | `eda7ca4` | [Compiling calls across live Common Lisp function bindings](../../CTK-CL-PERF-02--native-calls-and-guarded-specialization-across-lisp-functions/reference/02-compiling-calls-across-live-common-lisp-function-bindings.md) |
| PERF-03 | `a0d5fbc` | `fc16e57` | [Grouping native code without merging Lisp object lifetimes](../../CTK-CL-PERF-03--compiler-throughput-and-native-compilation-units/reference/02-grouping-native-code-without-merging-lisp-object-lifetimes.md) |
| PERF-04 | `705d1ae` | `51548b9` | [Compiling recursive Lisp calls with precise runtime reentry](../../CTK-CL-PERF-04--native-lisp-activation-records-and-runtime-services/reference/01-compiling-recursive-lisp-calls-with-precise-runtime-reentry.md) |
| PERF-05 | `6324de0` | `f9d0d23` | [Stable identities and compact storage in the Common Lisp heap](../../CTK-CL-PERF-05--compact-lisp-storage-and-native-garbage-collection/reference/02-stable-identities-and-compact-storage-in-the-common-lisp-heap.md) |
| PERF-06 | `b9f467f` | `88eb82f` | [Reusing native code across fresh Lisp processes](../../CTK-CL-PERF-06--persistent-native-code-and-fast-lisp-application-startup/reference/02-reusing-native-code-across-fresh-lisp-processes.md) |

Linked all six from the parent index, added an execution policy table to the Common Lisp README and documented how to compose a private product store with grouped restore and bounded calls. Saved the reMarkable receipts with the parent ticket.

### Why

The language reference should explain which object owns a choice, how to inspect it and when that choice runs. The measured results belong beside the deployment choices, where a reader can follow the original benchmark. A later compiler and a different workload may produce different recommendations.

### What worked

The vault accepted all six reports. The local and remote main pointers both identified `88eb82f` after the last of these pushes. Each reader upload returned `OK: uploaded` under `Performance/Implementation`. The existing PDFs were left untouched. Before the new index entries, a local link scan resolved all 715 file references across the eight tickets.

### What didn't work

The first README draft used `compiler.describe()`. The native target inherits `Documented.help()`. The installation plan and product store each implement `describe()`. Corrected the example before publication. A shell evidence listing with `ls ttmp/2026/12/16/CTK-CL-PERF-04--native-lisp-activation-records-and-runtime-services/sources/*calls*.tsv` returned `zsh:1: no matches found: ttmp/2026/12/16/CTK-CL-PERF-04--native-lisp-activation-records-and-runtime-services/sources/*calls*.tsv`. The original table is `08-summary.tsv` and still reproduces.

### What I learned

The scalar helper gains depend on which call remains inside generated code. Grouping makes many libraries cheaper to open, but a saved closure can keep the entire group live. A product store skips part of target preparation while most of the upstream compiler still runs.

### What was tricky to build

The vault recognizes wiki links and the PDF reader does not. `scripts/01-reader.py` keeps the displayed reference labels in a temporary article copy. Both the authoring source and the pushed article retain their original links. It bundles the guide before the report.

### What warrants a second pair of eyes

Check the examples against the callback timing in `apps/common-lisp/src/world/backend.ts` and the store owner rules in `packages/run/src/native/window-store.ts`. The three examples in the public guide exercise independent selection, grouping and product reuse.

### What should be done in the future

Reconcile every currently running registry, timing and workload observation in PERF-07. Use the results to write the concluding report before closing the roadmap.

### Code review instructions

Start at the roadmap index and follow the report and receipt for each ticket. Compare `apps/common-lisp/README.md` with the actual receiver check in PERF-07 `scripts/21-combined.mjs` and `r11012`.

### Technical details

To inspect the source documents use `git show` at the listed compiler revisions. The reader uploads were run sequentially so the cloud client had one writer, with the per-ticket output redirected to the corresponding receipt.

```sh
python3 -B ttmp/2026/12/16/CTK-CL-PERF-ROADMAP--common-lisp-performance-roadmap/scripts/01-reader.py ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/design-doc/01-measuring-compiler-cost-execution-and-memory-on-matched-common-lisp-workloads.md ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/reference/01-measuring-the-cost-of-compiling-and-running-common-lisp-programs.md 'CTK-CL-PERF-01 Measurements and workload attribution'
python3 -B ttmp/2026/12/16/CTK-CL-PERF-ROADMAP--common-lisp-performance-roadmap/scripts/01-reader.py ttmp/2026/12/16/CTK-CL-PERF-02--native-calls-and-guarded-specialization-across-lisp-functions/design-doc/01-keeping-arithmetic-calls-in-native-code-across-live-definitions.md ttmp/2026/12/16/CTK-CL-PERF-02--native-calls-and-guarded-specialization-across-lisp-functions/reference/02-compiling-calls-across-live-common-lisp-function-bindings.md 'CTK-CL-PERF-02 Guarded calls and specialization'
python3 -B ttmp/2026/12/16/CTK-CL-PERF-ROADMAP--common-lisp-performance-roadmap/scripts/01-reader.py ttmp/2026/12/16/CTK-CL-PERF-03--compiler-throughput-and-native-compilation-units/design-doc/01-choosing-when-and-how-much-common-lisp-code-to-compile.md ttmp/2026/12/16/CTK-CL-PERF-03--compiler-throughput-and-native-compilation-units/reference/02-grouping-native-code-without-merging-lisp-object-lifetimes.md 'CTK-CL-PERF-03 Compilation policy and throughput'
python3 -B ttmp/2026/12/16/CTK-CL-PERF-ROADMAP--common-lisp-performance-roadmap/scripts/01-reader.py ttmp/2026/12/16/CTK-CL-PERF-04--native-lisp-activation-records-and-runtime-services/design-doc/01-calling-lisp-functions-and-resuming-the-runtime-from-native-frames.md ttmp/2026/12/16/CTK-CL-PERF-04--native-lisp-activation-records-and-runtime-services/reference/01-compiling-recursive-lisp-calls-with-precise-runtime-reentry.md 'CTK-CL-PERF-04 Native frames and services'
python3 -B ttmp/2026/12/16/CTK-CL-PERF-ROADMAP--common-lisp-performance-roadmap/scripts/01-reader.py ttmp/2026/12/16/CTK-CL-PERF-05--compact-lisp-storage-and-native-garbage-collection/design-doc/01-allocating-and-tracing-lisp-objects-across-the-native-runtime-and-its-host.md ttmp/2026/12/16/CTK-CL-PERF-05--compact-lisp-storage-and-native-garbage-collection/reference/02-stable-identities-and-compact-storage-in-the-common-lisp-heap.md 'CTK-CL-PERF-05 Heap layout and collection'
python3 -B ttmp/2026/12/16/CTK-CL-PERF-ROADMAP--common-lisp-performance-roadmap/scripts/01-reader.py ttmp/2026/12/16/CTK-CL-PERF-06--persistent-native-code-and-fast-lisp-application-startup/design-doc/01-restoring-a-compiled-lisp-application-without-rebuilding-its-native-code.md ttmp/2026/12/16/CTK-CL-PERF-06--persistent-native-code-and-fast-lisp-application-startup/reference/02-reusing-native-code-across-fresh-lisp-processes.md 'CTK-CL-PERF-06 Native artifacts and startup'
```

## Step 4: Extend the roadmap with measured work on two real applications

The first integrated qualification is complete. The next four milestones proceed from an observation of the earlier release. The new request is recorded below.

> ok, create the tickets, for each Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
> Adjust when and if needed and update the design docs accordingly.
>
> Then work on them, in parallel if appropriate, and after each big milestone,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

### Prompt Context

**User prompt**

See Step 1.

**Assistant interpretation**

Coordinate the implementations and document the measured outcomes at each milestone.

**Inferred user intent**

Make each performance claim traceable to correct behavior on a reproducible workload.

### What I did

- Created five new docmgr tickets, integrated the three design branches at `0dc91bf` and uploaded all five first editions to reMarkable.
- Published the first release report at `db5de83` in go-go-parc and the updated reader edition. Compiler work `a7eb4b8`, `7084c8f` and `ce1765c` contains the final qualification and decision.
- Implemented PERF-08's census and paired intervention in `dff0225` and `64eb543` and the PERF-12 graph and matched pilot in `0ae6424`. The three independent implementation branches cover operations, calls and feedback.

### Why

An entry counter can demonstrate reach without establishing cost. A second application and separately billed preparation distinguish general effects from changes that help a particular shape of program.

### What worked

All five `reader-next-*.txt` receipts confirm upload. The new module oracle and each host agreed on all 149 complete answers. The independent collector study remains available as CTK-CL-GC-01.

### What didn't work

The cost of the selected library rose despite a large reduction in interpreted work. The graph pilot's per-index channel occupied most of the SBCL block. The guides now specify a complete in-language sweep. A receipt display command `tail -2 sources/reader-next-{9,10,11}.txt` printed `tail: option used in invalid context -- 2` and I read the confirmation lines with `grep '^OK:' sources/reader-next*.txt`.

### What I learned

A reduction in one machine's activity can be accompanied by much more frequent generated-code entries. The planned work has to record transfers and work as well as latency.

### What was tricky to build

The first integrated branch remains the comparison input even while the measurement, guide and qualification scripts evolve. Snapshot identifiers and application digests establish which comparisons are valid.

### What warrants a second pair of eyes

Review the separation between a portable image profile and a native product, and the rules on admission to a continuation when read operands are projected.

### What should be done in the future

Integrate the three branches with their own tests and requalify the resulting release against the independent graph and the matched service.

### Code review instructions

Open the roadmap guide and follow E through H. The initial receipt for each new guide is under `sources/reader-next-*.txt`. Open the active ticket diary for the actual Gate commands and verdicts.

### Technical details

```sh
docmgr task add --ticket CTK-CL-PERF-ROADMAP --text 'Qualify the measured attribution of VM and native work before selecting more code in PERF-08' && docmgr task add --ticket CTK-CL-PERF-ROADMAP --text 'Review guarded operations and checked continuations from PERF-09 and PERF-10 at their shared dispatch boundary' && docmgr task add --ticket CTK-CL-PERF-ROADMAP --text 'Validate image-specific feedback and product reuse in PERF-11 on changed workloads' && docmgr task add --ticket CTK-CL-PERF-ROADMAP --text 'Requalify both applications, review toolkit contracts and publish the integrated findings in PERF-12' && docmgr task check --ticket CTK-CL-PERF-ROADMAP --id 7ylv
grep '^OK:' ttmp/2026/12/16/CTK-CL-PERF-ROADMAP--common-lisp-performance-roadmap/sources/reader-next*.txt
```
