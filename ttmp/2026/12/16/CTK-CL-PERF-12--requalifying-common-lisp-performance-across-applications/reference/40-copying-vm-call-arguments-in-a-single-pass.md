---
Title: Copying VM call arguments in a single pass
Ticket: CTK-CL-PERF-12
Status: active
Topics:
    - testing
    - tooling
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/bytecode.ts
      Note: Verification of stack depth and call instructions
    - Path: repo://apps/common-lisp/src/world/machine.ts
      Note: Call packet copy and frame roots
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/gate/40-packets/89-vm.ts
      Note: Gate recipe for checks and timing
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/40-drive.py
      Note: Staged installations and source digests
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/40-probe.mjs
      Note: Packet semantics and nested collection probes
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/scripts/40-read.py
      Note: Paired service summaries and audit
ExternalSources: []
Summary: Paired event-service experiment on argument packet copies
LastUpdated: 2026-12-16T22:13:11.157148759-05:00
WhatFor: Review a VM change without modifying the candidate release
WhenToUse: Before evaluating ordinary call packaging or extending the benchmark
---

# Copying VM call arguments in a single pass

**Recommendation** — Keep the outer `slice`. Replace only `flat()` with the indexed loop in [the snapshot candidate](#a-bounded-implementation-that-preserves-packet-access-order). Its median elapsed time for 1,000 reports was 10.544 seconds against 11.977 seconds for the original VM. It matched the access order of both opcodes through a custom backend. Removing `slice` changed a real host call's result. This ticket stores experimental installations only. [The final comparison](#snapshot-results-and-production-decision) explains the scope of adoption.

## Question and scope

How much does creating a temporary array of Lisp argument packets cost on the ordinary bytecode interpreter? The source snapshot is `e4389bd3d0ff966c28036df71f8a319fbb949745`. The earlier [VM census](../../CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/sources/01-census-x64.work.txt) recorded 5,893 `call` and 2 `mvCall` instructions across two reports. Samples attributed to `Machine.step` include packaging, branching and dispatch. The count identifies a frequent operation. Only elapsed time on the entire service can tell us what the change is worth.

The study covers interpreter execution of the existing event service and controlled VM packets. It leaves the separate qualification application untouched. All alternative sources live in disposable private installations. No release switch or runtime API changes.

## Execution model

A Lisp expression produces a packet of zero, one or several words. The compiler normally emits a `one` instruction where exactly one value is required. [Bytecode verification](../../../../../../apps/common-lisp/src/world/bytecode.ts) checks how many packets are on the stack. It does not imply that each packet has exactly one element. Both call forms in [Machine.step](../../../../../../apps/common-lisp/src/world/machine.ts) prepare a fresh argument array before entering `invoke`.

```text
caller stack before invoke
  earlier packets | function packet | packet 0 | packet 1 | ... | packet k−1
                                      └──────── borrowed while copying ─────┘
existing   slice packet references → flatten into fresh words → invoke
proposed   visit packets once      → append to fresh words    → invoke
```

Use the existing `Packet = Word[]` contract. The frame owns a dense array of packets. For each packet, visit present indexes in order, preserving the hole handling of one-level `flat()`. No Lisp allocation or call intervenes during the copy. Keep the caller's packets in place until `invoke` finishes because `roots(frame)` enumerates them while a host procedure or argument binder can allocate. The callee receives an independent mutable vector.

```text
copy(stack, first)
    args = []
    for packet in stack[first .. end)
        for j in [0 .. length(packet))
            if j is present in packet
                append packet[j] to args
    return args
stackBase = stack.length − op.count − 1
value = invoke(stack[stackBase][0], copy(stack, stackBase + 1))
truncate stack to stackBase
publish returned packet if present
```

The simplest change is to keep `slice().flat()`. It specifies this behavior clearly and stays the control. Copying only primary words could be cheaper, but would silently lose non-primary values on wider packets. An arena for reused arguments would require ownership analysis across redirects, tracing callbacks and recursive entry. A fresh array and one copy isolate the temporary array cost without changing those contracts.

## Predeclared comparison

Stage four otherwise identical distributions with the [PERF-07 installer](../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/22-revisions.py). Verify each manifest, file identity and image. The experiment changes one expression in `Machine.step` and adds one helper where needed.

| Variant | Ordinary call | Multiple-value call | Role |
| --- | --- | --- | --- |
| `base` | slice and flatten | slice and flatten | Unmodified VM |
| `ordinary` | copy | slice and flatten | Targeted intervention |
| `multi` | slice and flatten | copy | Negative control with the same conditional and rare use |
| `all` | copy | copy | Simplest production candidate with no conditional |

Use the [existing event service](../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/50-drive.py). Its independent answer, warmup, pre/post counters, hash checks, one-request-at-a-time protocol and close checks remain mandatory. Check both architectures with Gate first. Include zero arguments, multiple values, sparse and mixed packets, reentrant invocation and an allocation during an active call. Check the actual event opcode counts in a separate untimed observer. Compare the work of every installation and the image bytes before and after each worker.

Then run on uu through `tools/bench/uu.sh`. Reuse [PERF-08's four-order design](../../CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/scripts/01-drive.py). The four variants each occupy every order position once. Each fresh worker executes 1,000 REPORTs and 1,000 cached PINGs in alternating block order. PING controls for the service transport and does no VM work. Four rotations balance position and predecessor without treating requests from a single process as independent installations.

Report per-rotation elapsed and CPU deltas against `base`, plus `ordinary` against `multi`, request quantiles, peak process RSS, Lisp allocations and collection counts. If both `ordinary` and `all` win while `multi` has a similar gain, the evidence for packet copying as the cause remains weak. A change in JS machine code layout can affect timings by itself. Preserve the negative result if the controls do not separate. A positive result calls for separate production tests before adoption. This study cannot measure exact JS allocation or predict speed on the independent application.

## How the experiment is isolated

[40-drive.py](../scripts/40-drive.py) passes one replacement to PERF-07's `stage`. Each source tree is private. The installer regenerates the dependency closure, checks the files against `SHA256SUMS` and links workspaces with offline npm. `stage` also verifies that the replacement is byte-for-byte equal to the declared variant before execution. The digest of all manifest lines excluding `machine.ts` must match across releases. The four complete manifests must differ.

The base installation alone produces an application image. Image and input hashes are checked immediately before and after each worker. The image is identical across policies *within a run*. A new build can change both the image digest and the amount of VM work, so each host supplies its own matched controls.

```text
PINNED SYSTEMS + event-report             e4389bd source
             │                                 │
             │                    stage base, ordinary, multi, all
             │                                 │
             └──► checked base image            │
                         │                      │
                         └──► private input + selected installation
                                                │
                ┌───────────────────────────────┴───────────────────┐
                ▼                                                   ▼
    checks on both targets                                 timings on uu
    40-probe.mjs + PERF-08 ledger                          unchanged 50-ctk.mjs
    exact opcodes, callbacks and answers                   latency, CPU, RSS, answers
```

[40-probe.mjs](../scripts/40-probe.mjs) verifies that the package import resolves inside the installation. The synthetic frames use the real `step` method and intercept only `invoke`. For each opcode they cover the empty packet list, each of the four packet shapes alone and every ordered pair of shapes. Thus `2 × (1 + 4 + 4²) = 42` cases compare the delivered vector with the original `flat` semantics, then change that vector and check the caller stack. The four shapes are empty, singleton, wide and sparse. A real Lisp caller also passes a newly allocated pair to a host function that collects, invokes a Lisp closure that allocates and collects again before checking the pair. The probe exercises both calling forms, zero arguments, multiple values and a nonlocal exit. A production change would also require the repository's full application checks.

### The inserted TypeScript

For `all` the packing expression becomes `const args = copyArguments(stack, start + 1)`. The first argument is the caller's complete stack. The second is the index immediately after the function packet. The loop bounds preserve both levels of order and avoid recursion when the program supplies many values.

```ts
function copyArguments(stack: Packet[], first: number): Word[] {
  const args: Word[] = [];
  for (let i = first; i < stack.length; i++) {
    const packet = stack[i];
    for (let j = 0, n = packet.length; j < n; j++)
      if (j in packet) args.push(packet[j]);
  }
  return args;
}
```

The `ordinary` and `multi` controls put a conditional at this one expression. The untaken branch is the original `stack.slice(start + 1).flat()`. `all` has no opcode test. The possible changes include generic JS array processing, temporary allocation and how the runtime compiler optimizes the loop. The measurement cannot separate those mechanisms.

### Reproduction

For a new deployment, use an isolated worktree at `cb2854b`, which contains both policies and the unchanged VM used for the displayed measurements. The installer intentionally refuses a changed machine preimage. From that worktree install the locked workspaces, link [the ticket Gate configuration](../gate/40-packets/89-vm.ts), and run the one named suite on both targets. The suite requests the existing pinned system dependency and needs no manual downloads.

```sh
T=ttmp/2026/12/16/CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications
npm ci --offline --ignore-scripts --no-audit --no-fund
npm run -s gate -- link "$T/gate/40-packets/89-vm.ts"
npm run -s gate -- test --base e4389bd --suites cl/vm-packets --no-supersede
```

Inspect the resulting `gate log` for each architecture before starting timing. Run `tools/bench/uu.sh` in a persistent terminal such as tmux. Use a fresh label for any repeat to avoid overwriting an earlier result. Point `OUT` at the ticket sources directory. The recorded session and transport commands are in the [experiment diary](../log/40-vm-argument-packet-experiment-diary.md).

The [offline reader](../scripts/40-read.py) invokes no compiler or benchmark. It reconstructs the tested machine using `git show e4389bd3d0ff966c28036df71f8a319fbb949745:apps/common-lisp/src/world/machine.ts`, then verifies each overlay's digest. It needs that Git object and the original benchmark inputs. A later edit of the installed `machine.ts` does not affect the audit. `--view workers` reconstructs one line per worker. `--view pairs` computes signed deltas as candidate minus reference within the same rotation, with the median, range and the number of negative deltas. `--view review` compares the checked installations with the timing records. It also needs the two captured Gate receipts for the selected policy set. Unlink the local configuration after the measurement.

```sh
npm run -s gate -- unlink 89-vm.local.ts
```

## Checked execution on two architectures

Gate [r11382](../sources/40-probe.log) ran this focused suite in 6 minutes 39 seconds, including queueing. Both hosts exercised all four distributions. Every release passed 42 synthetic packet cases and two reentrant call forms. In each row below, every policy produced the same complete opcode vector, allocation count and answers for two REPORTs. PING dispatched no Lisp instructions.

| Receipt | Node | VM steps | `call` | `mvCall` | Total invocations | Lisp allocations |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| [uu, x86-64](../sources/40-check-x64.txt) | 24.18.0 | 50,720 | 5,938 | 2 | 7,308 | 438 |
| [bling, AArch64](../sources/40-check-arm64.txt) | 26.8.1 | 49,973 | 5,850 | 2 | 7,210 | 420 |

`call` counts occurrences of one bytecode instruction. Invocations include calls entered after host redirection. Neither is a count of JS allocations. On x86-64 the `ordinary` overlay removes one intermediate slice operation from each of 5,938 dispatches, while `multi` removes two. Both policies create a fresh argument vector for every call.

The two hosts used the same staged file manifests and different core images. The service runs Lisp's `RANDOM` as part of its work, as seen in the [earlier census](../../CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/sources/01-census-x64.work.txt). [Session initialization](../../../../../../apps/common-lisp/src/world/session.ts) supplies a new seed and [the library](../../../../../../apps/common-lisp/lib/random.lisp) keeps its state in a Lisp object. Its rejection loop can repeat. This is one reason a fresh image can perform different work. The observed cross-image difference cannot be attributed exclusively to random state, host architecture or Node version. The experiment compares only workers derived from one producer.

## First timing and a refinement of the contract

The [checkpoint](../sources/40-checkpoint.log) reused both earlier passes. The [first timing run](../sources/40-clperf12-packets.log) executed sixteen checked workers on uu. [Raw records](../sources/40-clperf12-packets.jsonl), [machine state](../sources/40-clperf12-packets.state.txt), [workers](../sources/40-workers.tsv), [paired deltas](../sources/40-pairs.tsv) and [the audit](../sources/40-review.txt) preserve the individual observations. Each worker made 1,000 REPORT and 1,000 PING requests. Timed REPORT blocks all executed 25,094,100 instructions and 3,617,695 calls with 208,622 Lisp allocations and eleven collections.

| Variant | Median REPORT block, s | Paired change from base, s | Range of changes, s | Faster orders |
| --- | ---: | ---: | ---: | ---: |
| `base` | 12.274 | — | — | — |
| `ordinary` | 10.830 | −1.526 | −2.913 to −1.336 | 4/4 |
| `multi` | 12.210 | −0.153 | −2.801 to +0.420 | 3/4 |
| `all` | 10.712 | −1.557 | −1.719 to −1.292 | 4/4 |

The unconditional copy reduced the median block by 12.7%. Its paired CPU reduction was 1.555 seconds. The paired PING change was −1.889 milliseconds across 1,000 replies. The measured peak RSS change of +0.268 MiB varied from −2.320 to +2.375 MiB. Neither memory savings nor a general tail-latency improvement follows from this measurement. `ordinary` beat `multi` in every order by a median 1.234 seconds. In the first order, however, the control itself beat `base` by 2.801 seconds. Keep that observation and repeat all rotations on a newly built image before drawing a conclusion.

### Why the stack snapshot may matter

The built-in interpreter initializes frames with an empty JS array and maintains the stack with pushes, pops and truncation. [Native frame publication](../../../../../../apps/common-lisp/src/world/native-frame.ts) fills each active packet from checked words or keeps an existing slot. [Stack reconstruction](../../../../../../apps/common-lisp/src/world/native-stack.ts) builds packet arrays using `push`. These ordinary paths explain why an event-report run can succeed with the direct loop.

The public interfaces cover more cases. [Platform.install](../../../../../../apps/common-lisp/src/world/platform.ts) accepts a trusted synchronous [HostFunction](../../../../../../apps/common-lisp/src/world/host-call.ts) returning `Word[]`. `HostCalls.invoke` returns the array supplied by the host. `Machine.invoke` distinguishes arrays from redirects but does not copy or freeze each element. A [Backend](../../../../../../apps/common-lisp/src/world/backend.ts) can populate `Activation.stack`, and `Machine.adopt` accepts `SuspendedFrame.stack`. The types alone do not imply dense arrays of inert data properties. The bounded production question covers ordinary arrays with in-order indexed access, including holes and getters. Custom species and proxies are outside the comparison.

Consider an accessor on the first packet that replaces the second stack slot. `slice` fixes all packet references **before** `flat` reads the first word. Direct traversal can see the replacement. Preserving holes inside one packet does not guarantee the original read order across packets.

```text
before                      stack = [ [fn], A, B ]
A[0] getter                 stack[2] = C, then return a
slice followed by flatten   copy [A, B], then read a, b
one direct traversal        read a, then get stack[2] and read c
```

The second intervention keeps `stack.slice(start + 1)` and replaces only the inner `flat` operation. Take each packet's length once, visit its present indexes in order and retain a fresh argument vector. Skip missing packet slots in the copied suffix. Keep the outer stack available for the normal invocation and do not dereference elements twice. This deliberately retains a temporary array and removes the interleaving of packet-reference and word reads. Restricting the optimization to ordinary `call` would not protect a caller whose stack was published by a custom backend.

The additional diagnostic will compare both opcodes with a getter that changes a later stack slot, sparse packets, a length-changing getter, and a backend returning to a host service. It will distinguish the observable difference in the direct candidate from the behavior required for the snapshot candidate. Retain the original negative control, `base` and `all` in a third balanced study, replacing `ordinary` with `snapshot`. This keeps all four positions and provides a direct paired comparison of `snapshot` with the original, the cheaper candidate and the rare-use intervention. The repeat of the original experiment and this new comparison have distinct image identities and must be reported separately.

### A bounded implementation that preserves packet access order

The [snapshot driver](../scripts/40-snapshot.py) uses the same materializer, worker, verifier and order schedule. It changes only the chosen set of policies. The new `snapshot` expression in `Machine.step` is `flattenArguments(stack.slice(start + 1))`. In the ordinary-array domain, the private shallow copy fixes the reference at each present position. A later getter can mutate the contents of an already selected packet, exactly as before.

```ts
function flattenArguments(packets: Packet[]): Word[] {
  const args: Word[] = [];
  for (let i = 0; i < packets.length; i++) {
    if (!(i in packets)) continue;
    const packet = packets[i];
    for (let j = 0, n = packet.length; j < n; j++)
      if (j in packet) args.push(packet[j]);
  }
  return args;
}
```

The outer check skips holes in the snapshot. The inner condition checks index presence *at the time of the visit*. Saving `n` before reading the first member means a getter can remove a pending item but cannot make a newly appended item beyond the original length appear in this call. This also matters for arity checking, which sees the resulting word count. No type, arity, tracing or heap check is removed.

The focused diagnostic in `40-probe.mjs` uses a trusted host returning a sparse packet with an indexed getter. `multiple-value-call` receives exactly two values although the getter appends one during the traversal. The probe also wraps the standard native backend with a custom `Executable.resume`. It sets a getter on the first argument packet of a real native-to-host call. That getter replaces the later operand. The host function returns the observed words, making the difference visible to the Lisp caller. The same test records property access order on isolated `call` and `mvCall` instructions. Only the original and snapshot variants are expected to preserve all these observations. Passing the experimental suite means each diagnostic predicted its own outcome.

The [additional Gate recipe](../gate/40-packets/89-vm-snapshot.ts) selects `cl/vm-packet-boundary`. Link it alone after unlinking the first recipe. The time command remains `tools/bench/uu.sh` with a fresh label. The following commands select the second diagnostic and timing policy.

```sh
npm run -s gate -- link "$T/gate/40-packets/89-vm-snapshot.ts"
npm run -s gate -- test --base e4389bd --suites cl/vm-packet-boundary --no-supersede
# After checking both receipts, run the timing driver in tmux.
OUT="$T/sources" tools/bench/uu.sh 40-clperf12-snapshot-repeat
npm run -s gate -- unlink 89-vm-snapshot.local.ts
```

### The observed difference

Gate [r11402](../sources/40-boundary.log) ran the boundary probe on [x86-64](../sources/40-boundary-x64.txt) and [AArch64](../sources/40-boundary-arm64.txt). Both hosts produced the same traces. The public backend and platform example evaluated `(capture-pair 1 2)`. The two tagged words `[2n, 4n]` represent the two Lisp values 1 and 2. The unsnapshotted replacement returned 1 and **3**.

| Variant | `call` reads | `mvCall` reads | Values at public interface |
| --- | --- | --- | --- |
| `base` | outer 3, inner 1, inner 2 | outer 3, inner 1, inner 2 | 1, 2 |
| `snapshot` | outer 3, inner 1, inner 2 | outer 3, inner 1, inner 2 | 1, 2 |
| `multi` | outer 3, inner 1, inner 2 | inner 1, outer 3 | 1, 2 |
| `all` | inner 1, outer 3 | inner 1, outer 3 | 1, 3 |

The generated caller enters `Machine.step` on a pending host call. An optimization in this switch therefore reaches both the VM and native service exits. Calls executed entirely by generated code and the completed-service path in [native-continuation.ts](../../../../../../apps/common-lisp/src/world/native-continuation.ts) do not use this copy. A production change should preserve the outer `slice` on both VM opcodes and leave the native protocol alone. Native performance would need a separate remeasurement.

## Repeat on an independently built image

[Run r11400](../sources/40-clperf12-confirm.log) used [CPU 15](../sources/40-clperf12-confirm.state.txt) and the same direct comparison as r11393 on CPU 11. Its [16 workers](../sources/40-confirm-workers.tsv) executed 25,100,096 VM instructions, 3,618,610 invocations, 208,641 Lisp allocations and eleven collections per 1,000 REPORTs. The [raw observations](../sources/40-clperf12-confirm.jsonl) passed [the same audit](../sources/40-confirm-review.txt). Compare [paired changes](../sources/40-confirm-pairs.tsv) within that second image.

| Variant | Median REPORT block, s | Paired change from base, s | Range of changes, s | Faster orders |
| --- | ---: | ---: | ---: | ---: |
| `base` | 11.978 | — | — | — |
| `ordinary` | 10.371 | −1.631 | −2.011 to −0.979 | 4/4 |
| `multi` | 11.656 | −0.337 | −0.675 to −0.011 | 4/4 |
| `all` | 10.045 | −1.676 | −2.425 to −1.590 | 4/4 |

The most informative comparison is `ordinary` against `multi`. Both insert a conditional in the same position. The earlier and later campaigns respectively saved a paired median 1.234 and 1.232 seconds per 1,000 REPORTs. All eight comparisons favor operating on the common path. Even `multi` moved the timing despite changing around one use per report. These controls support testing the cost of repeated packet processing. They cannot tell how much of that cost comes from generic flattening, allocation or code layout. The getter counterexample still excludes the unsnapshotted implementation.

## Snapshot results and production decision

[Timing r11407](../sources/40-clperf12-snapshot.log) measured a fresh image on [uu CPU 15](../sources/40-clperf12-snapshot.state.txt). [The raw records](../sources/40-clperf12-snapshot.jsonl), [workers](../sources/40-snapshot-workers.tsv), [paired changes](../sources/40-snapshot-pairs.tsv) and [audit](../sources/40-snapshot-review.txt) agree on 32,000 timed replies. Every REPORT block executed 25,107,776 instructions and 3,619,632 calls with 209,008 Lisp allocations and eleven collections.

| Policy | Median REPORT block, s | Paired change vs base, s | Range of changes, s | Faster orders |
| --- | ---: | ---: | ---: | ---: |
| `base` | 11.977 | — | — | — |
| `multi` | 12.047 | −0.012 | −0.291 to +0.276 | 2/4 |
| `all` | 10.721 | −1.256 | −1.743 to −0.838 | 4/4 |
| `snapshot` | 10.544 | −1.537 | −1.760 to −1.075 | 4/4 |

The ratio of the median block durations gives a **12.0% reduction** for `snapshot`. Its paired change in CPU time was −1.535 seconds. Against the rare-call control the paired saving was 1.557 seconds, again in four out of four orders. The direct comparison between `snapshot` and `all` split two orders each way, with a paired change of −52 ms and a range from −923 to +210 ms. These four comparisons cannot establish equivalence, but they give no evidence of a consistent penalty for preserving the snapshot.

| Metric | Original median | Snapshot median | Paired change |
| --- | ---: | ---: | ---: |
| Per-worker p50 | 10.562 ms | 9.078 ms | −1.474 ms |
| Per-worker p95 | 18.247 ms | 16.680 ms | −1.557 ms |
| Per-worker p99 | 46.570 ms | 44.719 ms | −1.846 ms |
| CPU time per 1,000 reports | 11.938 s | 10.505 s | −1.535 s |
| Cached PING block | 34.763 ms | 35.553 ms | +0.520 ms |
| Process peak RSS | 390.143 MiB | 389.654 MiB | −0.539 MiB |

The paired column is the median of the four within-order changes. It can differ from the difference between the two medians, even in sign. Every order improved p50 and p95. One p99 comparison grew by 0.632 ms. Peak RSS improved in only two of four orders. The experiment shows lower elapsed time and median request latency on this VM workload. It supplies no repeatable improvement in Lisp memory traffic or peak process size, and it does not isolate the JS runtime's allocation behavior.

### Production assessment

- **Use one helper for both opcodes.** `flattenArguments(stack.slice(start + 1))` at `Machine.step` keeps the caller rooted and delivers a fresh mutable argument array. Preserve the two presence checks and the captured inner length. The outer snapshot is required by the observable accessor order. The snapshot installation used machine SHA-256 `286a69b01499abf70f724ba992dfa8ab8c5bafeaee678c6c507518ee908b2a98`.
- **Apply it only at the existing handoff.** Pending services from generated code reach the same VM switch. Completed services, cross-unit continuation packets and operations executed in generated code have their own checked transitions. No native calling convention or default needs to change. The timing workers used the VM. Native performance remains unmeasured here.
- **Qualify a production patch separately.** Preserve the host, getter, sparse packet, reentry and collection cases. Run the normal application and integrated checks plus independent application measurements. This ticket-only comparison makes no SBCL claim. Its evidence concerns the cost of packaging arguments on one event service.
- **Reproduce the reading.** In a checkout containing these receipts and the pinned Git commit, use `python3 -B "$T/scripts/40-read.py" "$T/sources/40-clperf12-snapshot.jsonl" --view pairs`. Select `workers` or `review` to inspect those views. The earlier inputs end in `packets.jsonl` and `confirm.jsonl`. The three deployments verify 96,000 timed replies from 48 fresh workers in total.
