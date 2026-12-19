---
Title: Design and measurement diary
Ticket: CTK-CL-GC-01
Status: active
Topics:
    - testing
    - tooling
DocType: log
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Design evidence and decisions for CTK-CL-GC-01
LastUpdated: 2026-12-16T13:51:46.833668926-05:00
WhatFor: Record the work and its validation
WhenToUse: Before resuming implementation or interpreting the measurements
---

# Design and measurement diary

## Step 1: Establish the scope and the runtime contracts

I opened a dedicated ticket alongside the performance review. The engineering question is whether a new collector can reduce tail latency while preserving the behavior of old objects, host fields and pending allocation arguments.

The first decision was to keep changes to collection policy separate from the production heap until the new path has measured evidence. I selected the existing pinned service and a source edit to test how much a young collector could skip.

### Prompt Context

**User prompt (verbatim)**

> should we try different garbage collection architectures? the GC Handbook got a new release recently in 2025 I think, I think a lot of progress has been made. What kind of GC do we use?
>
> make a new docmgr ticket and Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
>
> for the GC work.
>
> Is it possible to create an API that makes building / experiment / composing / reusing garbage collectors as elegant as say, our IR toolkit?
>
> remember our js api design guidelines:
>
> Create a JS API based on a fluent builder pattern around a core grammar of composable components that can be customized with lambdas (that can be run at build time, but also at runtime depending on the component / grammar), with an IR / DAG pattern, or a more direct one (say, mutations) if used for runtime stuff. You can use "fragments" to extend individual components methods / attributes.

**Assistant interpretation**

Design a small collector grammar and measure its assumptions against real Common Lisp heaps. Keep the experiment in the ticket and deliver a technical guide on reMarkable.

**Inferred user intent**

Determine how to compare and reuse sound collectors with explicit boundaries between plan construction, execution and inspection.

### What I did

- Read the heap, native scanner, C traversal and session restore paths, then the second clients in Scheme, Elixir and JavaScript.
- Read `packages/toolkit/docs/api-design.md`, `src/docs.ts` and `src/collection.ts`. A plan can use the existing passive handles and documentation mechanism.
- Checked the [edition history](https://gchandbook.org/editions.html) and the [MMTk generational guide](https://docs.mmtk.io/tutorial/mygc/gencopy.html) for background.
- Created the ticket with a plan for measurement, implementation and qualification.

### Why

A large cost in a small number of service requests and a large cost on every native transition call for different experiments. Changing the collector cannot remove a transition that runs without allocating.

### What worked

The tool created an index, design document and diary. `docmgr task check --help` confirmed stable IDs and grouped completion. `xkmd` is complete.

### What didn't work

The simple assumption that every old reference changes through `Heap.set` is contradicted by `copyStorage` and `attach`. No failed shell commands in this step.

### What I learned

The optional C traversal shares the root, weak, slide and retirement protocol. The host still invokes metadata providers and owns publication.

### What was tricky to build

A symbol is an immediate word and can own host edges. A weak payload is not a strong edge even if its bit pattern names a valid handle.

### What warrants a second pair of eyes

Review the role of bulk writes, side metadata and reuse of the implicit allocation-order boundary. A trace restricted to marked owners is a diagnostic, not an implementation of a minor collection.

### What should be done in the future

Add instrumented controls with a single incoming edge per child. Run the probe on both Gate workers and then measure a real application.

### Code review instructions

Start with `apps/common-lisp/src/world/heap.ts` and `apps/common-lisp/src/node-heap.ts`. Compare `apps/common-lisp/test/heap.test.ts` with the planned graph cases.

### Technical details

```sh
docmgr ticket create --ticket CTK-CL-GC-01 --title 'Composable garbage collection for Common Lisp and the compiler toolkit' --topics testing,tooling
docmgr doc add --ticket CTK-CL-GC-01 --doc-type design-doc --title 'Designing and measuring a generational Lisp heap with reusable collector components'
docmgr doc add --ticket CTK-CL-GC-01 --doc-type log --title 'Design and measurement diary'
docmgr task list --ticket CTK-CL-GC-01
docmgr task check --ticket CTK-CL-GC-01 --id xkmd
```

Baseline production revision `e544e74`. The ticket starts at `dbf24a3`.

## Step 2: Probe the real collector and compare four discovery rules

I committed the ticket charter in `9374a8e`. I then built an executable plan grammar and a recording heap under `scripts/`. A declaration runs a build callback. The plan reuses the toolkit graph for the dependent computations. A separate subscriber observes one completed collection at a time.

Both workers passed the final service experiment. The ten full intervals wholly within the report stream separate short-lived work from the first slide and the forced flush. They show a small young live set and a large host traversal.

### Prompt Context

**User prompt**

See Step 1.

**Assistant interpretation**

Design a small collector grammar and measure its assumptions against real Common Lisp heaps. Keep the experiment in the ticket and deliver a technical guide on reMarkable.

**Inferred user intent**

Determine how to compare and reuse sound collectors with explicit boundaries between plan construction, execution and inspection.

### What I did

- Verified the visibility of the native scan, slot lookup and compact entry point and the toolkit's passive collection and documentation behavior in `r11066` on both architectures.
- Verified DAG invalidation, one computation per shared source, cyclic reachability, build snapshot isolation and contextual documentation in `r11069`.
- Built direct and indirect controls with distinct scalar, vector copy, weak, host, immediate-owner and young-cycle paths.
- Built private images with PERF-01, used the same report oracle, edited a threshold with its timestamp preserved and checked the dependent recompilations, warm reload and final reply.
- Summarized the receipts in `sources/03-study.tsv` and audited post-slide counts and bytes across boundaries.

### Why

The real question is whether a smaller set of roots still finds every object the actual collector retains. The probe never frees an object based on an experimental rule. Using the production mark once avoids asking an arbitrary provider to enumerate twice.

### What worked

`r11083` passed the corrected seven-survivor control. `r11088` passed on uu and bling. Of 1,386,005 new words in ten interior x64 intervals, 2,865 survived (0.2067%). On arm64, 3,299 of 1,385,548 survived (0.2381%). Only 30 of 311,040 old strong fields belonged to dirty live holders on either worker. The scalar and bulk rule still missed 32 and 40 young survivors. Recorded host edges explained all remaining survivors. Repeated application loading reclaimed old objects too.

### What didn't work

`cat > ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/gate/84-age.ts` reported `zsh:1: no such file or directory: ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/gate/84-age.ts`. `npm run -s gate -- link ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/gate/84-age.ts` returned `gate: ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/gate/84-age.ts: no such file or directory`. I created `gate/` and reran the command. `rg -n 'class Graph|use\\(|set\\(|node\\(|stages\\(|\\bget\\(' packages/toolkit/src/graph.ts` returned `rg: packages/toolkit/src/graph.ts: IO error for operation on packages/toolkit/src/graph.ts: No such file or directory (os error 2)`. The implementation is in `stages.ts`.

The same probe command below failed first in `r11072` with `AssertionError [ERR_ASSERTION]: The expression evaluated to a falsy value: assert(heap.alive(w))`. Adding names in `r11075` gave `AssertionError [ERR_ASSERTION]: byOld not live`. I had recorded a provider's edges without forwarding them. I added `yield w` on every path, including the old and immediate cases. The second control now routes an old cell and symbol through a provider. The exact rejected rows and stack traces are in `sources/02-{control,named}-*.txt`. This was instrumentation loss, not a production heap change.

`rg -n '(machine:|machine =|get machine|\\.machine\\.)' apps/common-lisp/src/world/{session,runtime,read}.ts` reported `rg: apps/common-lisp/src/world/runtime.ts: No such file or directory (os error 2)`. The session owns the machine in `session.ts`.

### What I learned

The host yielded 638,732 fields in the ten interior uu traces. A tiny dirty arena cannot by itself establish low pause time. A complete nursery needs a less expensive rule for stable host state.

### What was tricky to build

An old word can reach a young word through a symbol's metadata. A live young owner can also have outgoing host edges. The first observed service row covers the time since a prior collection during restore. I excluded it from the complete intervals, and separated the forced flush.

### What warrants a second pair of eyes

Check the generator forwarding in `02-observe.mjs` and how the full scan restricts the comparison to live old owners. In particular the last variant consumes an oracle unavailable to an independent nursery.

### What should be done in the future

Measure whether installed program names explain repeated side traversal, then specify an implementation that does not depend on the oracle.

### Code review instructions

Start with `00-probe.mjs` and `01-study.mjs`. Follow the synthetic witnesses through `02-controls.mjs`. Compare an individual `CYCLE` with the headings in `04-audit.py`. Review the raw Gate artifacts before relying on an aggregate.

### Technical details

All service executions used Gate in tmux. I used the repository's ticket client and a separate session per attempt. File names in `sources/` track request labels.

```sh
mkdir -p ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/gate
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/gate/84-age.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base dbf24a3 --no-supersede --also cl/gc-probe --suites cl/gc-probe
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base dbf24a3 --no-supersede --also cl/gc-age --suites cl/gc-age
python3 -B ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/scripts/04-audit.py 03-study > ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/sources/03-study.tsv
```

No compiler sources were altered. All timing numbers are from separate timing requests.

## Step 3: Prepare a matched intervention on installed code names

The first experiment in `ffaaa0a` showed how often a full scan invokes host providers. I wanted to know whether the repeated walk of every installed program's bytecode was worth removing before building a nursery. I selected only machine-owned live code pools for an exact, ordered distinct list of their symbol identities.

This experiment remains in the ticket scripts. No untrusted image supplies an executable collector callback. No program is edited during this comparison.

### Prompt Context

**User prompt**

See Step 1.

**Assistant interpretation**

Design a small collector grammar and measure its assumptions against real Common Lisp heaps. Keep the experiment in the ticket and deliver a technical guide on reMarkable.

**Inferred user intent**

Determine how to compare and reuse sound collectors with explicit boundaries between plan construction, execution and inspection.

### What I did

- Probed the exact machine and metadata associations on a newly defined function. Replaced its names with the ordered projection, collected, and checked that `(twice 21)` returned 42. `r11091` passed on both architectures.
- Extracted the existing PERF-07 VM service worker to `52-worker.mjs`. Its optional session callback runs after the checked primer and is charged to preparation. The Python driver accepts an explicit worker path.
- Composed the two unchanged scanners with the original and projected providers. The projection iterates only installed programs. Every invocation during the unclocked check re-derives the original ordered set for comparison.

### Why

The simpler experiment changes the cost of enumerating the same edges. It keeps full reachability, weak handling, relocation and retirement fixed. A young design would change all four. The two earlier service experiments are independent users of the same worker. Reusing the scripts avoids a second clock and protocol.

### What worked

`r11094` passed all six checks on uu and bling. The original heap-size and priming workers passed with the extracted entry point. All six earlier worker, event and range tables were reproduced from the recorded timing runs. The smaller `r11091` probe also checked the explicit ownership lookup and the retained result.

### What didn't work

The first probe logged `gate: bling unreachable: ssh: connect to host 100.117.186.55 port 22: Connection timed out` before submission. The tmux retry returned “The automatic permission approval review did not finish before its deadline. Do not assume the action is unsafe based on the timeout alone. You may retry once, or ask the user for guidance or explicit approval.” A detached request was accepted and completed.

`git show 4cd6823:ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/53-ctk.mjs` and `git show 4cd6823:ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/53-time.sh` reported that each path `does not exist in '4cd6823'`. The priming intervention reuses both 52 entry points.

### What I learned

A snapshot of names is different from a snapshot of owners. The former preserves identity. Each cycle must still resolve current membership in the metadata table. Even a symbol that is interned today may be conditional tomorrow.

### What was tricky to build

The worker must apply the intervention at one comparable point and account for the time and storage of that work. Only existing pools are projected. Membership in the installed-program map is the authority. Empty providers elsewhere have other lifetimes.

### What warrants a second pair of eyes

Review the private test seam and domain of stable installed programs. A production version would expose this choice where `Machine.register` registers a verified program. It must never memoize arbitrary providers.

### What should be done in the future

Submit the four-arm timing comparison, audit every reply and compare durations and process peaks within rotation.

### Code review instructions

Review `05-pools.mjs` before `05-drive.py` and its verification function. Then compare the earlier PERF-07 `52-ctk.mjs` with `52-worker.mjs`. The two earlier valid choices still use their original order and setup timing.

### Technical details

```sh
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base dbf24a3 --no-supersede --also cl/gc-probe --suites cl/gc-probe
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base ffaaa0a --suites cl/gc-probe --detach
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/gate/86-pools.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base dbf24a3 --no-supersede --also cl/service-heap,cl/service-prime,cl/gc-names --suites cl/service-heap,cl/service-prime,cl/gc-names
```

## Step 4: Measure the stable projection and replay suffix index mutations

I committed the intervention at `b45cc69`. The first matched timing request reduced individual pauses. A fresh image reproduced the direction in all eight additional scanner pairs. I then tested a constraint on the proposed nursery that a full mark cannot measure, namely whether the old prefix can remain indexed without rehashing it.

This is still a diagnostic experiment. It changes no released collector and decides no object's actual lifetime.

### Prompt Context

**User prompt**

See Step 1.

**Assistant interpretation**

Design a small collector grammar and measure its assumptions against real Common Lisp heaps. Keep the experiment in the ticket and deliver a technical guide on reMarkable.

**Inferred user intent**

Determine how to compare and reuse sound collectors with explicit boundaries between plan construction, execution and inspection.

### What I did

- Ran two balanced four-arm timings and replayed their independent answer and workload checks. Catalogued the Gate receipts, hashes, projected word counts and per-rotation differences.
- Probed the existing heap's bucket method with two colliding handles at the last bucket. Implemented reverse suffix removal on private arrays and checked every original key against the expected post-slide membership and ordinal.
- Ran `cl/gc-age` and `cl/gc-names` together as checkpoint `r11114` on both hosts.

### Why

A full index rebuild visits every mature object. If the table can safely forget exactly the most recent insertions, that source of old-generation work can be removed. No alternative hash function is needed.

### What worked

The timing comparison `r11101` saved a paired median 162.24 ms in portable compactions and 156.80 ms in native ones. `r11106` saved 166.17 and 166.31 ms. Preparation added about 19 ms in each group. The second image was different and the source hashes matched. The two replays checked 844,641 and 844,793 key outcomes over 18 full traces each. Original scans, full publication and output checks all passed.

### What didn't work

Simple forward removal failed the intended negative control in `r11111`. Clearing the home bucket hid the second colliding key at bucket zero. A lookup can stop at the first hole. Removing in reverse order kept the earlier key reachable. A full-service latency win was not uniform. Four of sixteen comparisons regressed through setup and all reports.

### What I learned

Allocation order makes the young suffix a suffix of insertions even after a resize, because the current rebuild inserts in slot order. This is an implementation invariant to test when changing the index.

### What was tricky to build

The replay keeps even the old records that the full mark declared dead. This is intentional for the data structure test. It does not show that every retained old edge is valid after a real young collection.

### What warrants a second pair of eyes

Check the signed charge deltas in both `06-*-pairs.tsv` and `06-pairs.tsv`. Look at individual rotations, not just the medians. Check that the test uses copies of starts, arena and buckets and the exact production lookup.

### What should be done in the future

Separate the effects of materialization and deduplication. Describe the actual integration point and why the retained program must not change under a cache.

### Code review instructions

Read `07-index.mjs` from the collision witness through replay. Run `08-receipts.py` to verify every measurement and summarize the reverse index replay. The state receipts have trailing blanks removed. Raw timed JSONL is unchanged.

### Technical details

```sh
tmux new-session -d -s 'clgc01-pools' -c '/home/manuel/code/wesen/go-go-golems/compiler-toolkit' '( PATH="$PWD/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT="$PWD/ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/sources" tools/bench/uu.sh clgc01-pools ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/sources/clgc01-pools.log 2>&1'
tmux new-session -d -s 'clgc01-repeat' -c '/home/manuel/code/wesen/go-go-golems/compiler-toolkit' '( PATH="$PWD/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT="$PWD/ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/sources" tools/bench/uu.sh clgc01-repeat ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/sources/clgc01-repeat.log 2>&1'
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base dbf24a3 --no-supersede --also cl/gc-probe --suites cl/gc-probe
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base dbf24a3 --no-supersede --also cl/gc-age,cl/gc-names --suites cl/gc-age,cl/gc-names
set -e
python3 -B ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/scripts/06-compare.py ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/sources/clgc01-pools.jsonl > ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/sources/06-workers.tsv
python3 -B ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/scripts/06-compare.py ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/sources/clgc01-pools.jsonl --pairs > ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/sources/06-pairs.tsv
set -e
python3 -B ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/scripts/06-compare.py ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/sources/clgc01-repeat.jsonl > ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/sources/06-repeat-workers.tsv
python3 -B ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/scripts/06-compare.py ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/sources/clgc01-repeat.jsonl --pairs > ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/sources/06-repeat-pairs.tsv
python3 -B ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/scripts/04-audit.py 07-replay > ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/sources/07-replay.tsv
python3 -B ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/scripts/08-receipts.py > ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/sources/08-receipts.txt
```

## Step 5: Separate traversal from representation and check the public examples

The repeated comparisons and index study are in `8da9b52`. They left one important ambiguity. Avoiding a generator and reducing the number of references changed together. I added the two intermediate controls in `9200097`, ran them against another checked image, and made the proposed callers executable as a type contract. I then completed the guide and sent it to reMarkable.

### Prompt Context

**User prompt**

See Step 1.

**Assistant interpretation**

Design a small collector grammar and measure its assumptions against real Common Lisp heaps. Keep the experiment in the ticket and deliver a technical guide on reMarkable.

**Inferred user intent**

Determine how to compare and reuse sound collectors with explicit boundaries between plan construction, execution and inspection.

### What I did

- Reused the PERF-07 service worker, pinned image producer, receipt reader and controlled rotation. Added an ordinary list with duplicates and a packed distinct representation in the same driver.
- Checked the language of plans against the public compiler packages. The source declaration is a contract test. It does not export anything from the application.
- Recomputed every table from archived records, related the design and ticket to twelve files with docmgr and reviewed every link in the guide.

### Why

The cheapest useful change to a full collector may be preparing the representation of a single class of host references. A packed table is attractive only if its cost can be distinguished from eliminating repeated instruction traversal. A typed caller makes scanner mismatches and callback timing concrete.

### What worked

Gate `r11119` passed on both architectures. Timing `r11122` on uu produced 16 workers and one build record. Ordinary lists saved a paired median 148.02 ms per 1,000 reports in compaction. Removing duplicates saved another 20.25 ms. The ordinary array and packed distinct forms had mixed signs with a paired change of +0.02 ms for packing. `r11124` accepted the proposed callers and consumed all three expected type errors. `docmgr doctor` passed. The upload printed `OK: uploaded CTK-CL-GC-01 Composable garbage collection.pdf -> /ai/2026/12/16/Compiler-Toolkit/Common-Lisp`.

### What didn't work

The first `apply_patch` attempt to add the third campaign to the receipt reader reported `apply_patch verification failed: Failed to find expected lines in /home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/scripts/08-receipts.py`. I had omitted the existing line `records = runpy.run_path(str(scripts/'04-audit.py'))['records']` in my context. I corrected the patch against the file and replayed all three campaigns. Packing yielded no consistent saving. Removing duplicates alone did not consistently improve p99.

### What I learned

Preparing a list accounted for most of the observed benefit. The corresponding hypothesis for a short-lived compiler still needs a build-through-first-response measurement. The proposed scanner type can reject a mismatched domain without exposing slot indexes or requiring a second set of collection classes.

### What was tricky to build

The projection worker must continue to check the answer and final live counts. The separate age study also checks the independently predicted edited result. Timing alone cannot expose the loss of a program's uninterned names. Tests with mutable programs remain necessary before deployment.

### What warrants a second pair of eyes

Review the lifetime of the program behind each verified pool, the reservation trigger in `Heap.make`, the requirement to snapshot roots once and the ownership of captured policy state. The proposed public contract has no runtime implementation. The private experiment relies on source fields, and a full-trace oracle is not a legal online barrier.

### What should be done in the future

Try an owned list on an explicitly stable installation path before a nursery. If the young path becomes useful, record eligibility vetoes by host subsystem and use the existing full collector to check inclusion.

### Code review instructions

Open `scripts/09-storage.py` and `10-storage.py` together. Check every rotation in `sources/10-workers.tsv` and the first column of `10-pairs.tsv`. Read `scripts/11-api.ts` last. The only runtime builder in this ticket is the observation plan in `01-study.mjs`.

### Technical details

```sh
npm run -s gate -- unlink 86-pools.local.ts
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/gate/88-storage.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base dbf24a3 --no-supersede --also cl/gc-storage --suites cl/gc-storage
tmux new-session -d -s 'clgc01-storage' -c '/home/manuel/code/wesen/go-go-golems/compiler-toolkit' '( PATH="$PWD/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT="$PWD/ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/sources" tools/bench/uu.sh clgc01-storage ) >/home/manuel/code/wesen/go-go-golems/compiler-toolkit/ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/sources/clgc01-storage.log 2>&1'
set -e; python3 -B ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/scripts/10-storage.py ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/sources/clgc01-storage.jsonl > ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/sources/10-workers.tsv; python3 -B ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/scripts/10-storage.py ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/sources/clgc01-storage.jsonl --pairs > ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/sources/10-pairs.tsv
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/gate/89-api.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base dbf24a3 --no-supersede --also cl/gc-contract --suites cl/gc-contract
python3 -B ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/scripts/08-receipts.py > ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/sources/08-receipts.txt
docmgr doctor --ticket CTK-CL-GC-01 --stale-after 30
remarquee upload bundle ttmp/2026/12/16/CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/design-doc/01-designing-and-measuring-a-generational-lisp-heap-with-reusable-collector-components.md --name "CTK-CL-GC-01 Composable garbage collection" --remote-dir "/ai/2026/12/16/Compiler-Toolkit/Common-Lisp" --latex-header-file ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/03-wrapping.tex --toc-depth 2 --non-interactive
```

The reMarkable receipt is [12-reader.txt](../sources/12-reader.txt). The archive reader requires the sibling PERF-07 ticket.

## Step 6: Publish the measurement report

Commit `8145d7c` records the checked guide and its delivery. I wrote a separate article following one program registration through exact marking, the controlled trials and the remaining proof obligations for the young collector.

### Prompt Context

**User prompt**

See Step 1.

**Assistant interpretation**

Design a small collector grammar and measure its assumptions against real Common Lisp heaps. Keep the experiment in the ticket and deliver a technical guide on reMarkable.

**Inferred user intent**

Determine how to compare and reuse sound collectors with explicit boundaries between plan construction, execution and inspection.

### What I did

I created [Why a Lisp collector scans installed programs](../reference/01-why-a-lisp-collector-scans-installed-programs.md) and copied the same body into the dated project directory of go-go-parc. The vault commit after rebase is `1607010`.

### Why

The implementation guide is organized by the order of a future change. An article can develop the narrower question of how an installed program affects the response time of a long running service.

### What worked

The article body was identical in the ticket and vault at publication. The normal push updated `origin/main` from `3a18c84` to `1607010`. Both local and remote tracking heads reported `1607010`.

### What didn't work

The first `git push origin main` after vault commit `ae9d731` reported `! [rejected] main -> main (fetch first)` and `error: failed to push some refs to 'ssh://github.com/go-go-golems/go-go-parc'`. I fetched the two new upstream commits. Their six reports under December 15 were disjoint from my article. I rebased my sole unpublished commit and retried without force.

### What I learned

The best evidence for a change is the agreement between the trace, the paired service experiments and the control that retains duplicate references. The additional packed representation did not improve the case for changing representation.

### What was tricky to build

I kept the user-visible article independent of the remote execution details, kept those commands with this diary and included the archive reader in both documents.

### What warrants a second pair of eyes

Review the distinction between an observed host edge and a production barrier and the denominator used for survival. The remaining work list is intentionally open.

### What should be done in the future

Carry the measurements forward to the installation and retirement experiments in section 9 of the guide.

### Code review instructions

Read the article alongside `sources/03-study.tsv`, `sources/06-repeat-pairs.tsv` and `sources/10-pairs.tsv`. `git show --stat 1607010` in the vault shows one changed file.

### Technical details

```sh
cd ../go-go-parc
git push origin main
git fetch origin main
git log --oneline --left-right --max-count=7 main...origin/main
git diff --name-only main...origin/main
git rebase origin/main
git diff --check origin/main..HEAD
git diff --stat origin/main..HEAD
git push origin main
git rev-parse --short HEAD
git rev-parse --short origin/main
```
