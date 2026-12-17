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
RelatedFiles: []
ExternalSources: []
Summary: Paired event-service experiment on argument packet copies
LastUpdated: 2026-12-16T22:13:11.157148759-05:00
WhatFor: "Review a VM change without modifying the candidate release"
WhenToUse: "Before evaluating ordinary call packaging or extending the benchmark"
---

# Copying VM call arguments in a single pass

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
