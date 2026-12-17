---
Title: VM argument packet experiment diary
Ticket: CTK-CL-PERF-12
Status: active
Topics:
    - testing
    - tooling
DocType: log
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/reference/40-copying-vm-call-arguments-in-a-single-pass.md
      Note: Experimental design and adoption assessment
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/40-drive.py
      Note: Verified isolated deployment
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/40-probe.mjs
      Note: Host access order and real service evidence
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/40-snapshot-pairs.tsv
      Note: Measured effects on each policy
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/40-snapshot-review.txt
      Note: Raw evidence checks
ExternalSources: []
Summary: Design, measurements and decisions for the isolated VM study
LastUpdated: 2026-12-16T22:13:14.360322003-05:00
WhatFor: Record the bounded VM follow-up and its validation
WhenToUse: Before resuming the experiment or reading its measurements
---

# VM argument packet experiment diary

## Step 1: Choose an operation and controls before examining a result

I started a new worktree at the combined candidate `e4389bd`. The earlier CPU study identified several active functions. I chose the repeated argument copy in `Machine.step` because it is localized and admits a control with the same code shape. This study covers the event report service only.

### Prompt Context

**User prompt (verbatim)**

> ok, create the tickets, for each Create  a detailed analysis / design / implementation guide that is for a new intern, explaining all the parts of the system needed to understand what it is, with prose paragraphs and bullet point sand pseudocode and diagrams and api references and file references. It should be very clear and technical. Store in the ticket and the nupload to remarkable.
>
> Adjust when and if needed and update the design docs accordingly.
>
> Then work on them, in parallel if appropriate, and after each big milestone,  write a detailed project report for the obsidian vault as a deep dive technical analysis blog post using a textbook writing style (no analogies, see skill).
>  Commit and push the bsidian vault when done (go-go-parc vault).

**Assistant interpretation** — Investigate one bounded VM cost during release qualification. Keep the implementation, protocol, observations and assessment in a ticket overlay. The coordinator owns publications and production decisions.

**Inferred user intent** — Reduce ordinary application cost using evidence that distinguishes useful improvements from unrelated runtime variation.

### What I did

- Created `ctk/cl-perf-12-vm` with `git worktree add -b ctk/cl-perf-12-vm /tmp/ctk-perf12-40-vm e4389bd`. Installed the locked development links with `npm ci --offline --ignore-scripts --no-audit --no-fund`. npm added 40 packages.
- Created the two records with `docmgr doc add --ticket CTK-CL-PERF-12` for `reference` and `log`. Renamed their generated numeric prefixes to `40-` within this isolated worktree.
- Read the argument and root handling in `machine.ts`, verification in `bytecode.ts`, the last-slot hint and compaction in `heap.ts`, the staged installation recipe and the PERF-07/08 service protocol. Wrote the [predeclared design](../reference/40-copying-vm-call-arguments-in-a-single-pass.md).
- The same repository instructions and Gate chapters, feature playbook and diary skill used for [PERF-09](../../CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/log/01-native-operation-design-and-implementation-diary.md) apply. Tests are remote and timed trials use uu's timing request.

### Why

The census records 5,893 ordinary call instructions and two multiple-value call instructions in 50,388 VM steps. The same change on the rare opcode provides a direct control for introducing another branch or moving code inside a large dispatch function.

### What worked

PERF-07 already stages isolated installations and runs a persistent VM after restoring a checked image. PERF-08 already records order, latency and CPU. Both are sufficient for this comparison.

### What didn't work

- During the handoff `rg -n 'calls[?:]|Map<.*string>' apps/common-lisp/src/*native* | head -30` gave `zsh:1: no matches found: apps/common-lisp/src/*native*`. Recursive `rg` with `-g "*native*"` found the files under `src/world` and confirmed the verified call map for PERF-11.
- `rg -n 'class Heap|class Machine|indexed\(' apps/common-lisp/src/{world,vm} | head -80` reported `rg: apps/common-lisp/src/vm: No such file or directory (os error 2)`. Both implementations live under `src/world`.

### What I learned

The verifier tracks packet depth. A direct read of just element zero is not justified by that check. An ordinary array traversal can preserve the supplied packet lengths, roots and mutation boundaries.

### What was tricky to build

The caller stack stays live during invocation, including in host code. Destructively popping packets earlier would remove arguments from the root walk during reentry.

### What warrants a second pair of eyes

Check the correspondence between call forms and the control policies. Compare both conditional choices and the unconditional replacement. Guard against loading the development workspace instead of the staged installation.

### What should be done in the future

Implement the release overlay, validate packet semantics and event work, then measure only the uninstrumented workers.

### Code review instructions

Start with the [design](../reference/40-copying-vm-call-arguments-in-a-single-pass.md), `Machine.step` and `roots(frame)`. Check `git diff --stat e4389bd` to confirm scope.

### Technical details

The input `apps/common-lisp/src/world/machine.ts` has SHA-256 `9f14e96f49d61776c9994594b33fa4669e286fe21c4d490cae678021e741f530`. The prior census used Node v24.18.0. Timing records must identify their actual Node version.

## Step 2: Materialize four checked distributions and isolate the worker

The study now composes the PERF-07 offline installer, the PERF-08 per-instruction observer and the original event worker. The packaging change is a short typed helper, inserted only into fresh staged trees. Nothing is loaded into a long-running developer service. I submitted the paired architecture checks through Gate before any timing request.

### Prompt Context

**User prompt** — See Step 1.

**Assistant interpretation** — Exercise the complete application, poke at unusual packet shapes and measure repeated execution without attaching the observer.

**Inferred user intent** — Keep the experimental setup auditable and small enough to reproduce.

**Commit (design)** — `61f1daf`, “docs(cl): design a controlled VM argument copy experiment for PERF-12”.

### What I did

- [40-drive.py](../scripts/40-drive.py) verifies the machine source digest, materializes the four policies and checks that their staged manifests differ in exactly `machine.ts`. The original VM builds one core per run. Each consumer gets a private copy. The script compares the image and event input hashes before and after each process.
- [40-probe.mjs](../scripts/40-probe.mjs) resolves the installed Lisp workspace by real path. It tests direct VM calls, multiple values, a nonlocal exit, collection and nested Lisp reentry. A synthetic caller covers zero, one and two packets with four shapes each. It mutates the fresh argument vector and checks the packets are unchanged before dispatch returns.
- [89-vm.ts](../gate/40-packets/89-vm.ts) imports the original CL-017 pins and CL-018 source list. The slot number is 89 because `bench/timed` is declared at 50 and must exist before the replacement. Both check and checkpoint use `TK_CHECKS=1` on x64 and arm64.
- [40-read.py](../scripts/40-read.py) reuses the prior service metrics and paired summaries. It separately verifies the checked installations against timing manifests, all reply hashes, operation counts and build identities.

### Why

Counter collection belongs in check workers. The timing worker is the unmodified `50-ctk.mjs` copied into each release. The synthetic frame exercises the actual `Machine.step` through the same method access as the earlier observer. A standalone implementation of flattening would test the wrong code.

### What worked

`npm run -s gate -- link ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/gate/40-packets/89-vm.ts` installed a worktree-local recipe. Planning showed exactly two demands, one per architecture. The client submitted `r11382` with the original design commit and the overlay changes.

### What didn't work

- `cat ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/../CTK-CL-PERF-09*/scripts/03-drive.py | head -130` returned `zsh:1: no matches found: ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/../CTK-CL-PERF-09*/scripts/03-drive.py`. The correct driver is `02-drive.py` and the summary is `03-summary.py`.
- `npm run -s gate -- plan test --base e4389bd --suites cl/vm-packets | tail -23` reported `gate: Command failed: git -C /tmp/ctk-perf12-40-vm add -A` followed by `error: unable to create temporary file: Read-only file system`. Planning writes a temporary Git tree. I reran the exact plan with workspace Git write access, without the output filter. No test ran locally.

### What I learned

The previous release installer can test an in-memory replacement of one file while retaining all dependency links and release checks. No JavaScript loader hook or class-wide monkey patch is needed.

### What was tricky to build

The service worker must import from the selected release at its own path while its current directory is the application's private input directory. The probe resolves that import and the test compares the actual source to the declared SHA-256.

### What warrants a second pair of eyes

The interpreter accepts packets wider than one element, including a packet with no values. The direct copy still visits every present index. Verify that a callback which mutates its argument vector cannot change the operand stack.

### What should be done in the future

Check the Gate outcomes and retain the receipt before timing.

### Code review instructions

Inspect `overlay`, `stage`, `verify` and `execute` in that order. The last function stages one producer and four consumer policies. In check mode it attaches the observer. In timing mode it loads the original worker.

### Technical details

```sh
tmux new-session -d -s ctk12-40-probe -c /tmp/ctk-perf12-40-vm '( ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base e4389bd --suites cl/vm-packets --no-supersede ) >ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/40-probe.log 2>&1'
```

**First receipt.** [x64 j11383](../sources/40-check-x64.txt) passed. Every policy executed 42 frame checks and two real nested calls with forced collections. Across two REPORTs, every policy recorded 50,720 instructions, 5,938 ordinary calls, two multiple-value calls, 7,308 total invocations and 438 Lisp allocations. PING changed none of these counters. The earlier diagnostic measured 5,893 ordinary calls on a different image. Accordingly the offline review compares exact counters for each policy within a single image and verifies the negative-control direction separately in each check run.

```sh
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r11382 cl/vm-packets@x64 > ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/40-check-x64.txt
```

**Receipt formatting.** `git diff --cached --check` identified `trailing whitespace.` on lines 9, 13, 17 and 21 of `sources/40-check-x64.txt`. Gate renders blank payloads with a space after the separator. I retained the original receipt SHA-256 `f6f720ad29ea25ea7e5af95856fd64abdc94c3ec85766db0d3683905248de17b` here and removed that space with `sed -i 's/^    | $/    |/'`. This leaves all nonempty output intact.

## Step 3: Check both machines and submit paired timings

The [Gate receipt](../sources/40-probe.log) records two passes for `r11382` in 6 minutes 39 seconds, including the wait for a free ARM64 core. I checked each release on each host before submitting a timed run. One important result is that independently built images on the two hosts did different amounts of VM work. The two-image check clarifies why all the time comparisons need to share one producer.

### Prompt Context

**User prompt** — See Step 1.

**Assistant interpretation** — Check that packet copying preserves the same application work on each machine and that the intended intervention dominates the negative-control invocation count.

**Inferred user intent** — Make conclusions useful across treatment orders and expose limitations before adoption.

**Commit (code)** — `2896d70`, “test(cl): isolate one-pass VM packet copies across private service installations”.

### What I did

- Retrieved [ARM64 job j11384](../sources/40-check-arm64.txt) after the two checks passed. Its original raw text hash was `20ac0ad04b274918b47da862233e7955e0655147ffbb61d83b370da5020af70d`. Applied the same blank separator cleanup documented in Step 2.
- Compared the manifest for each policy on both hosts. Examined `apps/common-lisp/lib/random.lisp`, `session.ts`, the PERF-08 census and the original producer. Added the checked results and a caution about separate images to the design.
- Submitted `r11393` from `2896d70` with the receipt and design additions in this worktree. The experiment scripts and production code were unchanged from the recorded revisions. The timing process uses the repository's uu driver and its request is managed by Gate.
- Attached file references to the design via `docmgr doc relate --doc` and checked the ticket with `docmgr doctor --ticket CTK-CL-PERF-12 --stale-after 30`.

### Why

Conditional controls help separate the hot operand traversal from changes due to the extra branch. Comparing across different generated images would conflate actual service work with the optimization.

### What worked

The AArch64 run passed all four releases under Node v26.8.1. Both reports together executed 49,973 VM instructions, including 5,850 ordinary calls and two multiple-value calls. The total was 7,210 invocations and 420 Lisp allocations. Each installation matched the corresponding source manifest on uu, where the runtime was Node v24.18.0. The ticket doctor passed.

### What didn't work

No test failures. The Gate client reported different scheduler and executor source identifiers on the server and in this checkout. The receipt identifies both. At the first `gate explain r11393` inspection the timing request was waiting for 12 active cores on uu to fall to at most eight.

### What I learned

The VM's global random state starts from a fresh seed. The census includes calls to `RANDOM`, `DRAW-BELOW` and `NEXT-WORD`. In particular `draw-below` can retry. The observations show cross-image work variation without identifying a unique cause.

### What was tricky to build

The ARM64 run confirms behavior on a second architecture with a different Node version. CPU comparisons need a common deployment target as well as a common image. Only the uu timing result is a performance measurement.

### What warrants a second pair of eyes

Check manifest equality across targets but compare VM step counts only among workers from the same saved image. The probe and timed workers differ in instrumentation.

### What should be done in the future

Audit timed request hashes, VM work, per-process statistics and the intervention against both controls. Keep the release unchanged pending a separate adoption decision.

### Code review instructions

Review the two `40-check-*.txt` receipts, `40-drive.py`'s `verify` and the comparison columns of `40-read.py`.

### Technical details

```sh
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r11382 cl/vm-packets@arm64 > ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/40-check-arm64.txt
tmux new-session -d -s ctk12-40-clperf12-packets -c /tmp/ctk-perf12-40-vm '( PATH="$(pwd)/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT="$(pwd)/ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources" tools/bench/uu.sh 40-clperf12-packets ) >ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/40-clperf12-packets.log 2>&1'
```

## Step 4: Keep the negative control and inspect extension behavior

The first timing found a consistent improvement in ordinary calls but a large disturbance in the rare-call control in one rotation. I kept that rotation and scheduled an independent repeat. A closer review of the public extension boundary also uncovered a case the direct loop could handle differently. That warrants a new candidate before any release decision.

### Prompt Context

**User prompt** — See Step 1.

**Assistant interpretation** — Capture all performance and control outcomes. Assess the proposed implementation against the real host and backend interfaces. The coordinator requested a focused accessor probe and a paired deployment preserving the outer packet snapshot.

**Inferred user intent** — Establish which improvements can transfer safely into the public toolkit.

**Commit (checks)** — `fe68df2`, “docs(cl): verify packet copying and VM work in four staged releases on both hosts”.

### What I did

- Submitted the scoped checkpoint. [r11395](../sources/40-checkpoint.log) reused both prior passes. The [first timing](../sources/40-clperf12-packets.log) ran on CPU 11. I kept all 16 worker rows, the producer record, the state report and reconstructed worker and paired tables.
- Reviewed `Machine.invoke`, `Machine.adopt`, `Platform.install`, `HostCalls.invoke`, `Activation`, `SuspendedFrame`, `native-frame.publish`, `native-stack.stackWords` and the packed call loop in `native-continuation.ts`.
- Added the next comparison to the [design](../reference/40-copying-vm-call-arguments-in-a-single-pass.md) before implementing it. Submitted the exact same first comparison as `r11400` on a fresh image.

### Why

The rare-call control beat the original by 2.801 seconds in rotation zero. Both the ordinary and unconditional direct copies won all four matched comparisons against the original, but dropping an outlying control would overstate confidence. A wider interface review also matters because the interpreter steps native service points after frame publication.

### What worked

`r11393` took 8 minutes 18 seconds including queueing. Its [audit](../sources/40-review.txt) verified all 32,000 responses, 16 workers and checked manifests. The unconditional copy reduced the median 1,000-report elapsed time from 12.274 s to 10.712 s. The median within-rotation change was −1.557 s and the CPU change was −1.555 s. All four orders were faster. Lisp allocations and collection counts were unchanged.

### What didn't work

- The initial status follower `tail -n1 --pid=2372377 -f ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/40-clperf12-packets.log` exited before the external tmux job finished because the isolated process could not observe that PID. Trying to store the absent follower session then produced `Unable to store "m12". Only plain serializable objects can be stored.` I issued the same read-only command with tmux visibility and monitored the result to completion.
- `rg -n '[[:blank:]]+$' ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/40-clperf12-packets.{log,state.txt}` identified a trailing space on the generated CPU group line. The original state file had SHA-256 `854f3e0d6feb5ed550086074d5386439dc03851f0a2ed4b94780b3c780d5c500`. Removed the trailing space only. The [raw JSONL](../sources/40-clperf12-packets.jsonl) remains byte-for-byte intact, SHA-256 `84097ef99d093067599d33e423d6d86aa484d43b55d1932a0a485c2e21c7b1e5`.

### What I learned

The API exposes `Word[]` data through trusted synchronous callbacks. Neither the type nor the ordinary array test guarantees that indexed reads are passive. The current implementation snapshots packet references before it reads any packet elements.

### What was tricky to build

The outer operand stack must remain rooted in both designs. A first packet's getter can replace the next stack reference during the copy. Snapshotting the outer array separates that mutation from choosing the argument packets.

### What warrants a second pair of eyes

Check that the additional study uses the same unmodified timed worker and original comparator in every campaign. Its only additional policy should isolate keeping `slice` while replacing the flattening loop.

### What should be done in the future

Record the repeat separately. Exercise the accessor case through both call forms and a public extension. Measure whether keeping the snapshot retains a useful portion of the gain.

### Code review instructions

Compare [the workers](../sources/40-workers.tsv) and [paired changes](../sources/40-pairs.tsv) with the raw JSONL using the commands below.

### Technical details

```sh
tmux new-session -d -s ctk12-40-checkpoint -c /tmp/ctk-perf12-40-vm '( ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base e4389bd --suites cl/vm-packets --no-supersede ) >ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/40-checkpoint.log 2>&1'
python3 -B ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/40-read.py ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/40-clperf12-packets.jsonl --view workers > ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/40-workers.tsv
python3 -B ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/40-read.py ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/40-clperf12-packets.jsonl --view pairs > ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/40-pairs.tsv
python3 -B ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/40-read.py ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/40-clperf12-packets.jsonl --view review > ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/40-review.txt
tmux new-session -d -s ctk12-40-clperf12-confirm -c /tmp/ctk-perf12-40-vm '( PATH="$(pwd)/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT="$(pwd)/ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources" tools/bench/uu.sh 40-clperf12-confirm ) >ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/40-clperf12-confirm.log 2>&1'
```

## Step 5: Reproduce the getter boundary in a real native service

An indexed accessor on an ordinary packet is sufficient to distinguish the two implementations. Both architectures reproduced the difference through public APIs. This excludes the fastest direct candidate from production even though the event service did not exercise that case.

### Prompt Context

**User prompt** — See Step 1.

**Assistant interpretation** — Test one additional candidate retaining `slice` and replacing only `flat`. Use both ordinary and multiple-value calls, including a getter changing a later slot.

**Inferred user intent** — Preserve the behavior of toolkit extensions while improving steady-state performance.

**Commit (prior measurement and design)** — `3465013`, “docs(cl): record the VM speedup and design the packet snapshot control”.

### What I did

- Added `snapshot` to the staged overlays, a [small driver](../scripts/40-snapshot.py) and a [Gate selection](../gate/40-packets/89-vm-snapshot.ts). Shared the checks and balanced order from the original campaign.
- In the [probe](../scripts/40-probe.mjs) I tested empty and sparse arrays, deletion of a future item and append beyond the captured bound. A synthetic frame exposes the order of outer packet selection and inner word reads for each opcode.
- Through the public platform and backend interfaces, I recorded whether a real native host operation would see the old second argument or its replacement after the getter ran. A separate host supplies a sparse packet to `multiple-value-call`. It is read once and still calls the two-argument target with exactly two values.
- Recomputed all three archived tables from `r11393` with the extended reader using `cmp`. Every file matched.

### Why

The earlier intervention removes both the outer snapshot and the generic array operation. The cheaper change retains the snapshot and makes the word traversal explicit. The additional comparison isolates its performance cost.

### What worked

[Gate r11402](../sources/40-boundary.log) passed in 65 seconds. With `base` and `snapshot` both opcodes read the third outer slot before the first and second packets. With direct traversal the first getter ran before the third outer slot was read. The public call returned tagged words `[2,4]` with the snapshot and `[2,6]` with the unsnapshotted candidate. Both x64 and AArch64 agreed.

### What didn't work

The direct loop changes the observed argument, a correctness failure in the candidate. The diagnostic positively checks for this mismatch. It must not be mistaken for a successful production qualification. An initial attempt to build the Gate log command with `grep -E "ORDER|IMAGE|WORK"` nested inside a double-quoted command produced `SyntaxError: missing ) after argument list` before any shell command ran. I switched to a single-quoted pattern and obtained both receipts.

### What I learned

A frame can be both machine-owned and populated by a trusted provider. The callback receives ordinary arrays and may install getters. The extension's public surface admits the counterexample without custom species, proxies or invalid tagged values.

### What was tricky to build

The getter must replace a later **packet reference**, not just mutate the contents of the later packet. `slice` retains references rather than copying inner values. The test logs each access to make that distinction reviewable.

### What warrants a second pair of eyes

Inspect the two `ORDER` traces and the installed variant hashes in the [x64](../sources/40-boundary-x64.txt) and [ARM64](../sources/40-boundary-arm64.txt) job logs. The raw hashes before stripping the space on blank Gate separator lines were `61728a2640e9abd6ca1075eddd565086d5a8c04bf047fb417ace677c635d1421` and `2c3cf2e57aa52dfa5aad45a0f9d3cc014c4337d1af4ac3ef9396087dbab41142`, respectively.

### What should be done in the future

Measure the snapshot candidate against the original, direct replacement and negative control. Use native service tests for any production follow-up.

### Code review instructions

Read `order` in `40-probe.mjs` alongside `flattenArguments` in `40-drive.py`. Verify that the new candidate retains the reference snapshot for both opcodes, without adding a production selector.

### Technical details

```sh
npm run -s gate -- unlink 89-vm.local.ts
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/gate/40-packets/89-vm-snapshot.ts
npm run -s gate -- plan test --base e4389bd --suites cl/vm-packet-boundary
tmux new-session -d -s ctk12-40-boundary -c /tmp/ctk-perf12-40-vm '( ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate test --base e4389bd --suites cl/vm-packet-boundary --no-supersede ) >ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/40-boundary.log 2>&1'
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r11402 cl/vm-packet-boundary@x64 > ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/40-boundary-x64.txt
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r11402 cl/vm-packet-boundary@arm64 > ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/40-boundary-arm64.txt
```

## Step 6: Confirm the common-path effect on a new image

The repeat reproduced the first campaign's difference between the common path and the rare control. I also linked the snapshot check and submitted its separate timing request. The two jobs have distinct worktree snapshots, and each job shares one image among its own sixteen workers.

### Prompt Context

**User prompt** — See Step 1.

**Assistant interpretation** — Preserve the independent repeat and evaluate it before interpreting the additional control.

**Inferred user intent** — Avoid adopting a change based on a single favorable run.

**Commit (boundary probe)** — `cb2854b`, “test(cl): preserve call operand snapshots and reproduce getter ordering through native services”.

### What I did

- Recorded [checkpoint r11409](../sources/40-boundary-checkpoint.log). Both boundary checks were already proved by `r11402`. Submitted separate timing `r11407` from the snapshot worktree.
- Audited [repeat r11400](../sources/40-clperf12-confirm.log), preserving [its original JSONL](../sources/40-clperf12-confirm.jsonl), [state](../sources/40-clperf12-confirm.state.txt), [workers](../sources/40-confirm-workers.tsv), [paired differences](../sources/40-confirm-pairs.tsv) and [review](../sources/40-confirm-review.txt).

### Why

The first rare-call control had a large outlier. Repeating the entire prespecified comparison on another image checks whether the wide range masks a real position effect.

### What worked

The control-adjusted comparison of `ordinary` against `multi` saved 1.232 seconds per 1,000 reports, about 0.002 seconds from the first run. All four orders favored `ordinary`. The unconditional direct replacement also beat the original in all orders. The 32,000 timed replies and all files passed audit.

### What didn't work

No command failed. The direct candidate still fails the getter comparison by design. The rare-control change was −0.337 seconds paired, so a difference from `base` cannot be attributed solely to the removed intermediate array. I stripped the trailing blank on the generated CPU utilization line, preserving the original raw state SHA-256 `69ec6afdab26f6a66004ade573a55ba4fb053590e6947961eb44b655b35dcf91`. The original JSONL remains SHA-256 `e9b7e29688424e787f0ab188c7d95d398d40194bc00b8972a0e8586dab4faef1`.

### What I learned

Clock time and CPU time moved together. Peak RSS moved in different directions between the first and second campaign. No repeatable memory reduction is established.

### What was tricky to build

The ticket now has two experiment drivers. The stored manifests and within-run checks keep their sources and core images explicit. The additional reader selects the correct checks by the presence of the `snapshot` treatment and verifies the entire four-policy schedule.

### What warrants a second pair of eyes

Check that `r11400` used the committed original comparison before the snapshot driver was added. The raw timing records name `fe68df2+` and the server input tree was `605f36a0b87b7648`.

### What should be done in the future

Compare `snapshot` directly against `all` and `base` in the third run, then decide whether a production follow-up is justified.

### Code review instructions

Compare `ordinary` against `multi` in both sets of paired tables. Do not subtract absolute times between the two deployments.

### Technical details

```sh
tmux new-session -d -s ctk12-40-boundary-checkpoint -c /tmp/ctk-perf12-40-vm '( ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base e4389bd --suites cl/vm-packet-boundary --no-supersede ) >ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/40-boundary-checkpoint.log 2>&1'
tmux new-session -d -s ctk12-40-clperf12-snapshot -c /tmp/ctk-perf12-40-vm '( PATH="$(pwd)/ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet:$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin" OUT="$(pwd)/ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources" tools/bench/uu.sh 40-clperf12-snapshot ) >ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/40-clperf12-snapshot.log 2>&1'
python3 -B ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/40-read.py ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/40-clperf12-confirm.jsonl --view workers > ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/40-confirm-workers.tsv
python3 -B ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/40-read.py ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/40-clperf12-confirm.jsonl --view pairs > ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/40-confirm-pairs.tsv
python3 -B ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/40-read.py ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/40-clperf12-confirm.jsonl --view review > ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/40-confirm-review.txt
```

## Step 7: Recommend the retained snapshot and make archival replay independent of adoption

The last paired campaign showed that keeping the outer snapshot preserved the observed improvement over the original interpreter. The two optimized paths split the direct comparison two orders apiece. Only the snapshot version matched the original getter semantics. The coordinator owns the production patch and release qualification. Everything on this branch remains inside the ticket.

### Prompt Context

**User prompt** — See Step 1.

**Assistant interpretation** — Finish the bounded comparison and keep it reproducible after the tested machine changes in the production tree.

**Inferred user intent** — Preserve the evidence for a release decision, including negative controls and failed design assumptions.

**Commit (repeat)** — `2cda4ca`, “docs(cl): reproduce the ordinary VM call effect across a second saved image”.

### What I did

- Retrieved [timing r11407](../sources/40-clperf12-snapshot.log), [the raw observations](../sources/40-clperf12-snapshot.jsonl) and [CPU placement](../sources/40-clperf12-snapshot.state.txt). Rebuilt the [worker](../sources/40-snapshot-workers.tsv) and [paired](../sources/40-snapshot-pairs.tsv) views and the [audit](../sources/40-snapshot-review.txt).
- Passed the machine source explicitly to the existing verifier. The remote deployment supplies its staged source input. The offline audit reads `e4389bd3d0ff966c28036df71f8a319fbb949745:apps/common-lisp/src/world/machine.ts` with `git show`. Both check SHA-256 before reconstructing an overlay. A direct probe of the Git object reproduced `9f14e96f49d61776c9994594b33fa4669e286fe21c4d490cae678021e741f530`.
- Regenerated all nine derived files from the original JSONL records and compared them with `cmp`. Each file matched exactly. Rechecked the shared verification change on both hosts through [checkpoint r11419](../sources/40-replay-checkpoint.log). It ran both items in 56 seconds. Removed the temporary Gate link.

### Why

A checked-in optimization would change the machine source. Reconstructing the originally tested overlay from an exact Git object lets the evidence survive adoption. A permissive string substitution on a later source could instead validate a different experiment.

### What worked

The original and retained-snapshot medians were 11.977 and 10.544 seconds per 1,000 reports. The paired change was −1.537 seconds across four faster orders. Against the rare control the change was −1.557 seconds, also four faster orders. Against the unsafe direct version it was −52 ms with a range of −923 to +210 ms. Only two of four orders favored the snapshot there. No repeatable cost of preserving the order emerged. All 48 timed workers together verified 96,000 replies, including cached PINGs.

### What didn't work

No application or audit failures. The local `tail -n1 --pid=2445734 -f ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/40-clperf12-snapshot.log` follower remained after Gate completed successfully. `ps -o pid,ppid,stat,comm -p 2445734` showed `Zs`. I checked the exact follower command and stopped only that reader with `kill -TERM 2466496`. Its 143 exit belongs to the redundant log reader. The timing job itself exited zero. As for the other campaigns, I removed trailing whitespace from the generated CPU utilization line. The unmodified state file's hash was `dd0df0a148429945ceca7358d4b641cc7b051b16c2b3bfc5b71e07cb864a867b`. The original JSONL is `4df525997a3ee71ec6a94f4bbe622fbe8a8e4d0099141b2732157ceebb82e63d`.

### What I learned

Reducing host argument traversal cost does not require eliminating the temporary reference array. All four orders improved median and p95 request latency. The p99 changes included both signs. Lisp allocations were identical and peak RSS moved both ways.

### What was tricky to build

The proposed change affects ordinary VM dispatch and service exits when native code needs an ordinary call. It does not handle calls already completed inside a generated continuation. One workload measured on the VM cannot establish a performance result for a native deployment.

### What warrants a second pair of eyes

The original and snapshot helpers agree only within the stated ordinary-array domain. Keep the checks for indexed presence, the original upper bound of the current packet, the outer snapshot and the stack roots across invocation. Verify the public accessor case during production adoption.

### What should be done in the future

The coordinator will assess a production patch under the full integrated checks. There is no policy or default selection change in this study.

### Code review instructions

See the [recommendation and implementation](../reference/40-copying-vm-call-arguments-in-a-single-pass.md). Review the `snapshot` transformation in `40-drive.py` and the public `Backend` and `Platform` observer in `40-probe.mjs` before comparing the timings. The archived reader needs the named Git object and benchmark inputs.

### Technical details

```sh
python3 -B ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/40-read.py ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/40-clperf12-snapshot.jsonl --view workers > ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/40-snapshot-workers.tsv
python3 -B ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/40-read.py ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/40-clperf12-snapshot.jsonl --view pairs > ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/40-snapshot-pairs.tsv
python3 -B ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/40-read.py ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/40-clperf12-snapshot.jsonl --view review > ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/40-snapshot-review.txt
git show e4389bd3d0ff966c28036df71f8a319fbb949745:apps/common-lisp/src/world/machine.ts | sha256sum
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/gate/40-packets/89-vm-snapshot.ts
tmux new-session -d -s ctk12-40-replay-checkpoint -c /tmp/ctk-perf12-40-vm '( ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base e4389bd --suites cl/vm-packet-boundary --no-supersede ) >ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/sources/40-replay-checkpoint.log 2>&1'
npm run -s gate -- unlink 89-vm-snapshot.local.ts
docmgr doctor --ticket CTK-CL-PERF-12 --stale-after 30
```

**Final checks.** `docmgr doctor` passed. Every referenced file in the two new documents resolved, with 43 file links or relations in this diary and 53 in the reference. The archived reader reproduced the nine derived files byte for byte. `git diff --check` reported no whitespace issues. All experiment work stays under `CTK-CL-PERF-12` in `40-` files or directories.
