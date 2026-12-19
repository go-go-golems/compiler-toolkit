---
Title: Heap implementation diary
Ticket: CTK-CL-PERF-05
Status: active
Topics:
    - backend
    - frontend
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/heap.ts
      Note: Slot ownership and tracing
    - Path: repo://apps/common-lisp/test/native-heap.test.ts
      Note: Native boundary tests
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-05--compact-lisp-storage-and-native-garbage-collection/sources/02-results.tsv
      Note: Matched pair experiment
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-05--compact-lisp-storage-and-native-garbage-collection/sources/03-residency.tsv
      Note: Repeated edit and release controls
ExternalSources: []
Summary: Host heap representation, allocation, tracing and measured controls.
LastUpdated: 2026-12-16T10:52:40.73662825-05:00
WhatFor: Capture the evidence for the memory workstream.
WhenToUse: Before reproducing a heap experiment or changing its runtime boundary.
---

# Heap implementation diary

## Step 1: Establish a worktree and a stable population

I started the heap work in `/tmp/ctk-perf05-memory` on `ctk/cl-perf-05` at `9b64a50`. This branch isolates the heap from the concurrent compiler and entry policy experiments. I revised the design to specify what can be tested independently of the forthcoming native frame maps and introduced the matched population checks before touching the runtime.

### Prompt Context

**User prompt (verbatim)**

> Then implement, you can use subagents when appropriate. All should commit at appropriate intervals and keep a detailed diary as you work (using the diary format from the skill)
>
> After each milestone / significant work is done:
>  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation** Implement the independent storage and tracing work in PERF-05. The coordinator owns the vault reports and publication.

**Inferred user intent** Judge representation changes on observable language behavior and memory and execution costs.

### What I did

- Read the CL-018 sustained study and the existing `Heap`, checked the frozen r10529 and r10231 controls and extended the design. Created this log with `docmgr doc add --ticket CTK-CL-PERF-05 --doc-type log --title 'Heap implementation diary'`.
- Added `gate/51-heap.ts`, `scripts/01-workload.mjs` and `scripts/01-timing.sh`. The two-host diagnostic and the timing workers share one workload and independent answers.
- Prepared the new workspace with `npm install --offline --ignore-scripts --no-audit --no-fund`. It added 40 packages. Linked this ticket with `npm run -s gate -- link ttmp/2026/12/16/CTK-CL-PERF-05--compact-lisp-storage-and-native-garbage-collection/gate` and submitted `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 9b64a50 --suites cl/heap-population --no-supersede` in tmux.

### Why

The reference inputs have stable names and answers but they do not isolate the incremental resident cost of a large live population. A bounded arena and alternating live and dead pairs fix both the payload allocation and amount of movement. This separates metadata cost from changing list length and resizing of Lisp payload storage.

### What worked

The local planner identified the declared x64 and arm64 demands after the linked-worktree permission correction. The remote verdict is recorded separately.

### What didn't work

- `ls -ld node_modules` returned `ls: cannot access 'node_modules': No such file or directory` on the fresh worktree. Installed workspace dependencies offline.
- `npm run -s gate -- plan test --base 9b64a50 --suites cl/heap-population` initially returned `gate: Command failed: git -C /tmp/ctk-perf05-memory add -A` and `error: unable to create temporary file: Read-only file system`. The linked worktree needs permission to access the shared Git object store even when Gate plans locally. Reran with the project escalation mechanism and got a two-item plan.

### What I learned

The prior CL-018 study ties its 668 retained closures and 43 active files to an ASDF receipt. The benchmark derives both counts with the same reader. The 256 list elements match the scalar study. A full paired allocation cycle creates 342,016 objects and must move 513,024 words.

### What was tricky to build

Two processes can have equal live Lisp data and unequal allocator and V8 reservation. The diagnostic records Lisp counters and explicitly collects V8 before reading the memory observation. The timing worker omits that intervention. Hot Lisp code sees the same arguments and follows the same declared input per backend.

### What warrants a second pair of eyes

Review whether the reservoir of deleted map keys survives a peak. Verify that the list program does real native work and that unobserved allocations cannot invalidate the arithmetic control.

### What should be done in the future

Compare the stock measurements with dense metadata, then reconsider the retained map and marking frontier based on the measured outcomes. Keep native allocation independent until the runtime protocol is agreed with PERF-04.

### Code review instructions

Start with `pairs` and `list` in [the worker](../scripts/01-workload.mjs). Check the [registration](../gate/51-heap.ts) against actual imports and `history` from CL-018. Review [the first request](../sources/01-probe.txt).

### Technical details

Only the routed Gate client schedules tests. The three process types occupy every order position once per timing request. The command uses `tools/bench/uu.sh` with the same scoped transport as the repository's Gate wrapper.

Gate r10548 on `8702eab2554ecaba` passed both declared items in 7 seconds. This is the diagnostic control, not a complete checkpoint. The service reported Gate `b24aba9e4bbc` and this client `6be1c63176d2`. The tests used the server scheduler.

## Step 2: Separate descriptor cost from lookup and marking

I replaced each retained descriptor object with a small integer slot and parallel typed columns. Adjacent offsets define length. Growth doubles capacity, while a drop below one quarter releases storage down to twice the occupied slots so another growth needs at least one live population of additions. The full word key still belongs to a JavaScript map. The timing and memory results justify a further experiment on that map.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Use an intermediate measured implementation before choosing a native-facing layout.

**Inferred user intent** Address compiler memory and throughput at the same time.

**Commit (control)** `9b1bb29` — matched pair and list workloads.

### What I did

- Measured the stock implementation with `PATH="/tmp/ctk-perf05-memory/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT=/tmp/ctk-perf05-memory/ttmp/2026/12/16/CTK-CL-PERF-05--compact-lisp-storage-and-native-garbage-collection/sources tools/bench/uu.sh perf05-stock`. Repeated with label `perf05-columns` after editing `heap.ts`. The paired requests r10555 and r10571 passed. Separate requests r10548 and r10566 ran the diagnostic on both hosts.
- Started the independent CL-018 residency control r10557 with `npm run -s gate -- link ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/gate/96-memory.ts && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 9b64a50 --no-supersede --suites cl/residency-vm,cl/residency-native`.
- Added [an offline analyzer](../scripts/02-results.py). Ran `python3 scripts/02-results.py stock:r10548 columns:r10566` in the ticket. Retained raw measurement rows and normalized trailing spaces in the CPU state and worker log receipts.

### Why

A signed handle remains stable while descriptors move. Typed columns remove a retained object per allocation, without changing the matching rule, lookup key or host metadata registry. Keeping the table isolates the remaining cost of full-key lookups.

### What worked

The diagnostic passed both hosts on tree `61645b6a54ab6abc`. At 342,016 objects x64 median live JavaScript memory fell from 54.224 to 38.578 MiB. Backing storage increased by 4.500 MiB. The three-cycle workload took a median 1,788 ms versus 1,913 ms. The median within-position ratio was 0.917.

### What didn't work

The traversal-only loop regressed in every order position, with median within-position ratio 1.062. The VM and native program samples were mixed. A smaller descriptor does not itself justify changing the heap.

### What I learned

At the allocated sample the candidate's used V8 heap remains 21.9 MiB above the empty reading. The map retains one bigint key per object even though the full key already exists in the object header.

### What was tricky to build

During compaction the write slot can equal the current read slot. Compute the source extent using the old offset and successor before writing the new start. Delay the sentinel write until the end. Weak liveness still uses the completed mark set throughout movement.

### What warrants a second pair of eyes

The timing requests had different run labels and tree ids. Both had the same workload digest, architecture, Node version, phase counts and passed results. Avoid comparing unrelated load phases. The independent host diagnostic does not serve as a timing measurement.

### What should be done in the future

Try replacing only the key map with a packed index using exact header comparisons. Retest a stale handle, sparse serials across heaps, high water followed by a small retained world and the same program checks.

### Code review instructions

Compare the control code at `9b1bb29` to this checkpoint, and read [the comparison](../sources/02-results.tsv) alongside the matching JSONL and host state.

### Technical details

The initial candidate stores one byte of kind and one double precision integer word offset per reserved slot plus a sentinel. Bounds remain full JS safe integers. Timing per phase is the median of cycles within each fresh process. The complete three-peak row sums all measured windows in each process before comparison.

## Step 3: Resolve stable handles through arena headers

The remaining map accounted for most of the metadata. A packed lookup uses a bucket to identify a possible slot, then compares the complete signed word in the corresponding header. Rebuilding from surviving slots avoids tombstones. This reduced resident memory further, but the first measurements reveal a lookup and application time risk.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Compare a compact index with both previous layouts.

**Inferred user intent** Reduce retained memory without sacrificing application execution.

**Commit (prior candidate)** `e88831f` — dense descriptor columns.

### What I did

- Replaced the remaining full-key map with numeric buckets and full-key equality. Added heap tests for alternate-world allocations, equal folded keys, retries after an interrupted metadata callback, weak cleanup on each side of a target and a persistent image snapshot.
- Collected the same controls via the ticket's `cl/heap-population` and `tools/bench/uu.sh perf05-sparse`. Retrieved the independent retained and released CL-018 controls from r10557.
- Ran `python3 scripts/02-results.py stock:r10548 columns:r10566 sparse:r10610`. The first sparse measurement precedes the new unit tests. They require their own later Gate verdict.

### Why

A header already contains the full handle. Storing the same identity in a map retained a second representation in V8. The new index keeps a slot number instead. Each probe validates the original header before accepting it.

### What worked

r10610 passed on both hosts. x64 reported a median 16.784 MiB live V8 heap and 16.466 MiB of backing storage at the peak versus 54.224 and 7.966 MiB for the stock implementation. On arm64 the corresponding numbers were 16.586 and 16.466 versus 54.039 and 7.966. r10557 passed all four residency items in 5 minutes 13 seconds.

### What didn't work

- `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r10557 "cl/residency-vm@x64 arm64" --tail 2000` returned `gate: r10557 has no demand cl/residency-vm@x64 arm64 (cl/residency-vm@x64, cl/residency-vm@arm64, cl/residency-native@x64, cl/residency-native@arm64)`. A zsh scalar kept the two intended architecture names together. Supplying the four complete demand names separately collected all 16 sessions.
- Timing r10614 passed all arithmetic checks, but the VM sample slowed by a median paired factor of 1.141 and traversal by 1.230. Neighbors in CPU 11's group were busy up to 11.6 percent, so repeat before interpreting marginal differences. The three peak samples included both gains and a loss.

### What I learned

The allocated population's measured host heap increase was now only about 0.12 MiB. Metadata moved into 8.5 MiB of typed storage. Transient tracing can still consume considerable memory.

### What was tricky to build

Hash collisions can arise from a different full identity at the same lookup location. The new test toggles the same bit in both halves of a handle. A lookup that accepts equal folded hashes without comparing the actual word would silently accept this false identity.

### What warrants a second pair of eyes

Inspect the index load bound and the width of encoded slots. Exercise shrink and reuse. Check that the time cost is reduced by a measured improvement in lookup or marking before deploying this design.

### What should be done in the future

Use the dense slots for exact marking and exploit locality of repeated access to the same object. Preserve full identity checks and revalidate the application controls.

### Code review instructions

Read `bucket`, `entry` and `compact` in `heap.ts`. Compare [the timings and diagnostic rows](../sources/02-results.tsv) against the matching worker records.

### Technical details

Open addressing uses at most half the bucket array. The capacity and the typed value width are separate choices. A compact 32-bit slot plus one is used only when every stored id fits, with exact doubles for larger capacities.

## Step 4: Trace exact slots and verify host ownership

The heap now marks each occupied slot once, visits side metadata at its discovery position, and clears weak references while the old index is still valid. The collector owns these arrays for one traversal. An image snapshot materializes its stable identities before the next slide. The hot path remembers the last successful handle lookup until compaction.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Reduce transient tracing cost and determine the remaining host memory cost.

**Inferred user intent** Keep real cross-world identity and recovery behavior while reducing memory pressure.

**Commit (previous index)** `7bf0bd3` — checked sparse index.

### What I did

- Changed `mark` and `compact` in `heap.ts`. Added a single-slot unrooted access hint and a lossless numeric hash path when the entire handle fits in a JavaScript safe integer.
- Replayed `cl/heap-population` on both hosts, r10621. Called `tools/bench/uu.sh perf05-marks` through the route, r10634. Rechecked the output with `python3 scripts/02-results.py stock:r10548 columns:r10566 sparse:r10610 marks:r10621`.
- Submitted `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 9b64a50 --no-supersede` as r10636. This includes the package, stock control suite and repeated peaks with the new representation.
- Added [the residency reader](../scripts/03-residency.py) and replayed the control with `python3 scripts/03-residency.py r10557`.

### Why

The full-key live set duplicated every handle. During a collection each object has exactly one old slot, so mark one byte per slot and retain complete keys for metadata owners. Reuse explicit queue order so that host callbacks traverse the same graph.

### What worked

r10621 passed. The matched median of the summed three-cycle cost fell to 0.589 of control. Compaction alone reached 0.345. Release reached 0.010. x64 median RSS immediately after allocation fell from 210.1 to 136.8 MiB. Compare [the raw records](../sources/02-results.tsv) for distinct positions.

### What didn't work

- `python3 scripts/03-residency.py r10557` initially stopped at `assert (r['heap']['usedWords'],r['heap']['objects'],r['programs']) == (` with `AssertionError`. Some fresh VMs started with one extra object and three extra words. I traced the possible widths to `CTK:RANDOM-SEED` in `session.ts`. A session starts with a random unsigned 64-bit counter that may occupy a fixnum, a one-limb integer or a two-limb integer. Raw records lack the seed, so this is a plausible mechanism, not proof about a specific session. The reader now reports each total and verifies exact added live words and objects above that process's own recorded boot, in addition to exact equality across fixed checkpoints inside a process.
- VM and native timings were slower and CPU 11's sibling was busy 24.5 percent in r10634. No application speedup claim follows from this run. Compare in one timing request before recommending a changed execution policy.

### What I learned

The historical residual repeated on x64. At the retained and released endpoints all sessions had 387 words in 129 added objects, with the same live code bytes in each pair. Native x64 retained 26.02 and 27.82 MiB more after trim. The physical V8 difference was only 1.25 and 2.75 MiB. The two arm64 native differences were 39.02 and 12.98 MiB, showing that a specific residual is not a property of the heap format.

### What was tricky to build

Weak referents can precede or follow the weak record in address order. Liveness by old slot must be consulted before moving either record. Clearing an old lookup after moving a slot can accidentally retain a different object. Invalidate all cached access before movement.

### What warrants a second pair of eyes

The host owner set excludes arena identities without side metadata. Verify that image saving still returns the full set of live arena identities and that failed provider enumeration leaves no marks.

### What should be done in the future

Finish r10636 and the release analysis, then evaluate generated group construction and native scanning independently against the published slot contract.

### Code review instructions

Check `heap.ts`, the last two cases of `heap.test.ts` and [the analysis](../sources/03-residency.tsv).

### Technical details

The work list uses numbers for slots and bigints for host-only owners. Every marked slot is appended once. Traversal is iterative. Metadata-only cycles are suppressed by the same owner set used in retirement.

## Step 5: Separate scanning from construction

Two experiments use the existing Run host facilities. A generated leaf fills a bounded, private frame of unpublished records. An optional Node scanner marks strong edges and yields at host-owned metadata. Both tests preserve one owner for publication, weak edges and relocation. Neither forces application code to choose a given deployment.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Find native work that can run without an untracked pointer through a service boundary.

**Inferred user intent** Compare sound alternatives in working Lisp programs before choosing defaults.

**Commit (portable mark)** `2c383aa` — compact slots, weak order and independent memory analysis.

### What I did

- Replayed `python3 scripts/03-residency.py r10557 r10636` with the six packed candidate records. The existing VM and native worker validation and service tests in r10636 passed, 372 Gate items in 9 minutes 21 seconds. Live words, objects and code budgets matched. Linux trim still left residual host memory.
- Added `Heap.construct` with a separate frame and a complete check before any descriptor becomes visible. The generated Mid example uses `nativeWindow` and all 668 × 256 pair records are read back.
- Added `src/node-heap.ts` and `src/world/heap-scan.c`. Run's Node builder compiles an addon once on demand. The C loop validates each borrowed extent, stops at host-owned records and performs bounded full-key probes. The TS heap owns callbacks, weak clearing, sliding and retirement.
- Sent `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 9b64a50 --no-supersede` with `--suites cl/heap-native,typecheck/apps/common-lisp` and separately `--suites cl/heap-traversal`. The request IDs were r10684 and r10688. Called routed `tools/bench/uu.sh perf05-native` as r10691. Replayed `python3 scripts/05-native-results.py` against the saved JSONL.

### Why

The existing page ABI already permits an in-place synchronous function. Keeping the arena private eliminates native pointers into compactable storage. A fast strong-field walk cannot skip JS owners, so it operates on a queue that is shared between the two runtimes during one mark and discarded on return.

### What worked

All native boundary and traversal cases passed on both hosts. The checked 17-process timing rotation returned the expected sums and native invocation mode. Three sweeps of the 171,008-pair list went from 107.84 ms to 27.28 ms median. Forty-three forced collections of 11,008 pairs inside loaded Lisp worlds went from 169.83 to 96.38 ms in the VM and 172.71 to 93.15 ms with native execution. The generated constructor reduced the median measured build interval from 101.57 to 90.53 ms.

### What didn't work

Setup for the scanner cost 84 to 91 ms in median samples, excluding imports. The summed VM windows with setup were 1.16 times control. The native deployment showed 0.947, based on just two order positions. The batch compiler cost a median 190.81 ms. The total standalone batch sample was 1.641 times control. A cold session cannot justify enabling either automatically on this evidence.

### What I learned

The ownership boundary matters separately from the cost of scanning. A program with many active host owners has to return to JS at each owner, so the standalone field speed ratio substantially overstates the benefit in a loaded Lisp runtime.

### What was tricky to build

The native queue pauses on an arena owner before its strong fields. JS marks provider edges, clears that owner's watch flag and resumes at the same slot. A host-only owner consumes its queue entry entirely in JS. These rules preserve breadth-first observation order and avoid a callback with outstanding native pointers.

### What warrants a second pair of eyes

Review the C view checks, all queue arithmetic and the ownership model for pressure recovery. The queue stores slot ids, while identity comparison always uses all 64 bits of an arena header.

### What should be done in the future

Harden the opt-in entry point and extend negative coverage. Repeat the noisy portable control and candidate in one timing request, and run an unlinked checkpoint.

### Code review instructions

Read [the native tests](../../../../../../apps/common-lisp/test/native-heap.test.ts), the [measured worker](../scripts/04-native.mjs), [phase table](../sources/05-native-results.tsv) and [retention analysis](../sources/03-residency.tsv).

### Technical details

Every timing interval uses the same compiler and workload source in that request. The total sums instrumented phases only. Process creation, imports, post-run assertions and session shutdown are outside those windows. Inputs are synthetic for the standalone leaf. The Lisp worker invokes its actual defined functions and checks both return values, retained words, object release and whether native calls occurred.

## Step 6: Check both paths and repeat the original heap beside the candidate

The first comparisons timed the variants in separate requests. A quieter matched rotation put each control immediately beside the corresponding candidate and reversed their order within every position. It changes the conclusion about traversal. Application results remained much smaller than the heap-only effect.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Distinguish representation costs from differences between timing requests and worker environments.

**Inferred user intent** Retain a simple default that earns its cost in actual programs.

**Commit (boundary and observations)** `16ecaa7` — checked construction and optional Node scanning.

### What I did

- Added the `@go-go-golems/ctk-common-lisp/node-heap` opt-in export and documented a complete session. The existing stage script copies all TS and C sources and exports, with no new runtime dependency.
- Matched both heaps against the independent 4,096 graph/root cases, raw integer limbs, stale identities, interrupted traversal, recovery and a 65,536-pair list. Refused shared scratch views, required a live handle when attaching arena metadata and kept the C frontier within the representable queue range.
- Replayed `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 9b64a50 --no-supersede --suites typecheck/apps/common-lisp,cl/heap-native,cl/heap-traversal`. Repeated after correcting the test annotation.
- Built [the paired harness](../scripts/06-paired.sh) from the original worker and a checksum-verified `git show 9b64a50:apps/common-lisp/src/world/heap.ts`. Only the relative numeric helper import changes in that control. Both process variants receive an explicit `World` with the selected heap. The harness removes only its generated inputs when done.
- Ran `bash ttmp/2026/12/16/CTK-CL-PERF-05--compact-lisp-storage-and-native-garbage-collection/scripts/06-paired.sh perf05-pair`. Rechecked the original serial comparisons and `python3 scripts/02-results.py --pair perf05-pair` after retrieving the diagnostic logs.

### Why

With only a handful of process positions per request, a shift in neighbor utilization can dominate a small difference. Pair in both directions at every rotation of heap, VM and native. Preserve the earlier records as a check on the stability of the conclusion.

### What worked

r10713 passed five items. All arithmetic, history and native mode checks passed for r10719 and r10722. CPU 11's peers were busy at most 1.1 percent. Allocating 342,016 pairs went from 273.60 to 162.24 ms and compacting to exactly half as many went from 234.87 to 48.07 ms. Traversal went from 50.03 to 28.77 ms. All six ratios for each of these operations were below one. The three complete cycles had a matched median ratio of 0.374. Across the application list windows the VM ratio was 1.011 and the native executor ratio 0.965.

### What didn't work

- The first expanded request r10707 passed the four behavioral items but `npm run check` on uu reported `test/native-heap.test.ts(17,35): error TS2345: Argument of type 'Uint8Array<SharedArrayBuffer>' is not assignable to parameter of type 'Uint8Array<ArrayBuffer>'.` The test helper inferred the type from a private buffer, preventing the intentionally shared negative input. I annotated the argument as `Uint8Array` so the test now accepts precisely the scanner's parameter type.
- My first README edit read a truncated buffer. `git diff --stat` reported 253 lines changed. I reconstructed the original file from `git show HEAD:apps/common-lisp/README.md` and inserted only the new section. The staged change adds 26 lines.
- The initial log fetch loop used `set -- $pair` in zsh. The message was `zsh:1: no such file or directory: ttmp/2026/12/16/CTK-CL-PERF-05--compact-lisp-storage-and-native-garbage-collection/sources/r10713 cl/heap-native--x64.txt`. I split the request name from the suite with explicit prefix and suffix removal. Both architecture logs are present.

### What I learned

The paired observation does not support the earlier traversal regression. It also does not demonstrate that all Lisp programs benefit. The process data still include independent JS engine warmup effects. Read profiles and elapsed windows separately.

### What was tricky to build

The control needs the actual original class and current world services, without carrying a second production implementation. A generated input with the original file digest and a single import relocation solves that. Both process types execute identical generated workload code.

### What warrants a second pair of eyes

Check the variant order against the raw JSONL, starting with the `empty` and `list` records. Confirm the control class is used for the Lisp programs as well as the synthetic populations.

### What should be done in the future

Compare ordinary CL-016 workloads in both deployments and replay actual CL-018 debugger, restart and observer interruption scenarios before recommending a collector.

### Code review instructions

Start with [the paired results](../sources/06-pair.tsv), [the host state](../sources/perf05-pair.state.txt) and [the generation step](../scripts/06-generate.py).

### Technical details

The allocated x64 sample held 54.270 versus 16.790 MiB of V8 data, 7.966 versus 16.466 MiB of array backing, and 210.160 versus 154.023 MiB of RSS. The arm64 RSS sample changed from 205.828 to 141.863 MiB. These are post-V8-GC observations in separate diagnostics. They are not maxima or samples taken during the timing intervals.

## Step 7: Decide using independent Lisp workloads, ownership and the final checkpoint

The final default uses compact TypeScript scanning. The Node addon is available to applications that can amortize initialization. A synchronous checked generated leaf can publish initialized pairs and cells. The normal compiler still allocates through the existing service. A final per-kind census showed a larger source of temporary allocations in the generic visitor.

### Prompt Context

**User prompt** See Step 1.

**Assistant interpretation** Demonstrate useful changes on real Lisp operations while keeping ownership and recovery behavior observable.

**Inferred user intent** Select a sound default without conflating artificial collector stress, application performance and memory remaining after release.

**Commit (API and controls)** `c4d4e2a` — opt-in Node host and per-position baseline pairing.

### What I did

- Ran `bash ttmp/2026/12/16/CTK-CL-PERF-05--compact-lisp-storage-and-native-garbage-collection/scripts/06-paired.sh perf05-programs programs` and repeated it with `perf05-programs-b`. Gate checks r10734 and r10764 preceded timing requests r10737 and r10776. Checked every workload's returned value, deployment mode, code release, source digest and workload order.
- Used `bash ttmp/2026/12/16/CTK-CL-PERF-05--compact-lisp-storage-and-native-garbage-collection/scripts/08-recovery.sh` to replay CL-018. It links both suites with the two original release drivers. A temporary local copy changes only the heap import and the relative fixture locations. The checks themselves run unchanged. Gate r10742 passed all eight demands.
- Sent `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base 9b64a50 --no-supersede` after removing all ticket links. Gate r10757 ran on tree `425b0f1b21dede66`. No application code changed after submission.
- Added `scripts/10-census.mjs` as a diagnostic instrument around the internal allocation and compaction functions, using the same observation point as CL-016. Linked `gate/57-heap-census.ts` and sent `ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base 9b64a50 --no-supersede --suites cl/heap-census`. Both r10802 demands passed. Removed the temporary link and read the two logs with `python3 scripts/10-census.py r10802`.
- Reran the residency reader with per-process backing, executable window counts, external bytes, no-op deltas, allocator trim and nonanonymous bytes. Added a detailed [decision report](../reference/01-storage-experiment-controls-and-adoption-decision.md), corrected the design to describe the actual exchange window and linked both to the ticket.

### Why

The measured list traversal and repeated peaks are direct tests of the representation. They reveal little about the cost of Lisp dispatch, parsing, nonlocal exits or compilation. Actual programs and recovery paths are required to interpret the benefit.

### What worked

- r10757 passed 411 items in 5 minutes 9 seconds, including 881 Common Lisp tests on each host with checks off and on. Workbench passed 56 with both settings. Gate reported 287 with five skipped. Both typechecks passed.
- CL-018 observed all 25 service kinds and 43 interrupted cleanups with specialization enabled and disabled. The debugger control covered three distinct outcomes over 43 rounds, including nested evaluation. Pressure delivery and successful recovery repeated 43 times per profile.
- Each CL-016 deployment made 20,572 measured allocations and 16 collections. The diagnostic census accounted for all 78,098 allocated and released words by kind and verified movement against the heap after every collection. The generic visitor alone accounted for 48,896 words.
- `docmgr doctor --ticket CTK-CL-PERF-05 --stale-after 30` passed. Both the [quiet](../sources/07-programs.tsv) and [repeat](../sources/09-repeat.tsv) tables preserve individual positions.

### What didn't work

The native warmup in the 16-element CL-016 prelude slowed by paired medians of 15.5 and 5.4 percent. The VM parser and native visitor and byte-array losses from the first run did not repeat under the heavier load. Neighbor activity reached 8.9 percent in r10776. I kept its data separate. The primary observations show similar aggregate application time and a large reduction in the large-population test. Defaulting to the C scanner would have slowed setup-inclusive measurements by 11 percent in the VM and 4 percent in native execution.

### What I learned

Closures accounted for 36,868 of 78,098 allocated words. The generic visitor produced 7,168 closures. A follow-up should locate their producers and escape paths before specializing a new allocator. Less than one percent of the allocated words moved. Most cost cannot be inferred from arena movement alone.

The candidate's x64 native retained process still had 27.44 to 31.55 MiB more RSS after trim than the early release control. Anonymous pages accounted for nearly all of the difference. Both processes retained 43 native code windows with equal live code bytes. No single owner was established for the remaining pages.

### What was tricky to build

Generated controls and the installed program must use the same Lisp program and lexical behavior. Both diagnostics and timed executions check actual results independently. For census purposes a JS map records every live handle but contributes no registered Lisp roots. Insertion order lets the probe determine which words should have moved independently of the index's slot changes.

### What warrants a second pair of eyes

Review `src/world/heap-scan.c` alongside the JS frontier protocol. Verify that no provider is reached with a borrowed native pointer. Compare startup, program work, cold compiler work and measured allocation separately in the two CL-016 sweeps.

### What should be done in the future

The coordinator handles combined integration with the new suspended execution and deployment policies. Further study should identify generic dispatch allocations, the native warmup regression and the anonymous residual. The checked leaf is experimental and has no automatic compiler call site.

### Code review instructions

Read the [decision report](../reference/01-storage-experiment-controls-and-adoption-decision.md), then compare [the census](../sources/10-census.tsv), [recovery](../sources/08-recovery.txt) and [checkpoint](../sources/09-checkpoint.txt). Timing jobs used the routed uu helper. All behavioral verdicts came from Gate.

### Technical details

The timing scripts rotate three collectors through every position in fresh processes. The census and residency probes are separate instrumented executions. Timer state text has trailing spaces removed. Gate fetch configuration banners and a failed empty log capture remain local in the ticket's ignored `sources/dist` directory. The saved demand logs and JSONL records contain the measurements.
