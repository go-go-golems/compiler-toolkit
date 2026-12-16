---
Title: Bounded allocation, condition delivery and recovery in the Common Lisp runtime
Ticket: CTK-CL-019
Status: active
Topics:
    - frontend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/README.md
      Note: Embedding API and practical recovery limits
    - Path: repo://apps/common-lisp/src/world/condition-classes.ts
      Note: Allocate the standard storage condition record
    - Path: repo://apps/common-lisp/src/world/conditions.ts
      Note: Ordinary signal, debugger and condition construction
    - Path: repo://apps/common-lisp/src/world/heap.ts
      Note: Header charging, in-flight roots and the existing physical ceiling
    - Path: repo://apps/common-lisp/src/world/machine.ts
      Note: Fault classification, active roots and pending control transfer
    - Path: repo://apps/common-lisp/src/world/reader.ts
      Note: Literal error translation must preserve active storage refusals
    - Path: repo://apps/common-lisp/src/world/recovery-macros.ts
      Note: Handler and restart expansion selects an action before unwinding
    - Path: repo://apps/common-lisp/src/world/session.ts
      Note: Cold and restored initialization, result ownership and close
    - Path: repo://apps/common-lisp/test/heap.test.ts
      Note: Compaction and exact-boundary reservation checks
    - Path: repo://apps/common-lisp/test/storage-pressure.test.ts
      Note: Permanent bounded session, reader, image and reentrancy regressions
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/92-recovery.mjs
      Note: Original CL-018 host-only refusal and preflight comparison
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/70-pressure.ts
      Note: Reproducible demand and accounting requests
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/71-before.ts
      Note: Historical negative control only
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/gate/73-compare.ts
      Note: Check each ordinary workload independently before measuring
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/01-probe.mjs
      Note: Trace five charged words and check exact class and parent dispatch
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/02-demand.lisp
      Note: Twelve protected paths including caller, handler, restart, debugger and host callback
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/02-demand.mjs
      Note: Measure charged words across moving collection and controlled exits
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/03-before.mjs
      Note: Historical full-heap and preallocated-record controls
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/04-reader.mjs
      Note: Valid 46-word integer classified as a reader error with 44 free words
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/06-historical.mjs
      Note: New assertions for unchanged CL-018 budget and preflight fixtures
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/07-exits.mjs
      Note: Hard-failure and repeated rearming controls
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/08-timing/runner.py
      Note: Balanced order and exact fingerprint for each worker
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/08-timing/sources.py
      Note: Pin the two source revisions by independently generated digests
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/08-timing/worker.mjs
      Note: Use the real Lisp kernels and the direct CONS primitive
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/10-costs.py
      Note: Validate fingerprints and counters then compute per-round ratios
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/11-owners.mjs
      Note: Count peak registrations across successful and exceptional submissions
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/12-dispose.mjs
      Note: Exercise the exact shutdown boundary during a collecting and throwing resource release
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/scripts/exercise.mjs
      Note: Shared marks for prepared and physically constrained recovery
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/22-demand-arm64.txt
      Note: Unchanged compiler on bling under 96 measured paths
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/22-demand-x64.txt
      Note: Unchanged compiler on uu under 96 measured paths
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/22-verdict.txt
      Note: Independent Gate outcomes for both workers in r9274
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/24-before-hardware.txt
      Note: Historical zero-margin and measured-margin trials on both workers
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/26-reader-local.txt
      Note: Preimplementation VM and native observations with checks off and on
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/31-verdict.txt
      Note: Full production branch checkpoint on both workers
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/34-hardware-raw.txt
      Note: 288 constrained runtime rows and matching controls on two hardware workers
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/36-exits-raw.txt
      Note: 128 exit and nested-exhaustion attempts on both workers
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/37-stage-local.txt
      Note: Verify imports, occupancy and the charged words used for the cost model
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/39-workers-raw.txt
      Note: Unclocked evidence for each separately fingerprinted comparison
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/40-records-local.txt
      Note: Verified comparison of every backend, collection schedule and trigger
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/42-costs-local.txt
      Note: Short-batch differences and warm-up sensitivity
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/43-verdict.txt
      Note: Exclude the reused single-batch qualification at the historical Gate base
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/45-repeat-raw.txt
      Note: Qualify eight fresh fingerprints with six sample positions
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/47-late-local.txt
      Note: Check paired differences and early-versus-late drift
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/49-host-raw.txt
      Note: Independent isolated primitive qualifications
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/51-consolidated.txt
      Note: Exact article command verifies four archived data cohorts
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/51-direct-local.txt
      Note: Measured 13.97 percent paired finite regression on 1048576 calls per batch
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/53-01ccbcf.json
      Note: Inventory of the session-owned implementation in the timed source pair
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/53-c07e5ea.json
      Note: Original per-drive inventory kept with all earlier timing records
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/53-verdict.txt
      Note: All 366 fresh checkpoint items with 809 CL tests per mode and worker
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/54-exits-raw.txt
      Note: Nested and hard-limit transfer observations after the lifetime change
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/54-hardware-raw.txt
      Note: Rerun of the original full-data and trigger set
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/54-host-raw.txt
      Note: Four fresh worker qualifications with the original direct workload
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/54-verdict.txt
      Note: Twenty fresh Gate jobs on the session-owned candidate
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/57-replay-local.txt
      Note: Independent profile and charge summary of the second implementation
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/58-reused-local.txt
      Note: Paired medians with wide dispersion in the unchanged controls for r9879
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/60-repeat-local.txt
      Note: Independent check of the remaining 12.54 percent direct penalty
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/61-refined-local.txt
      Note: One inert owner reproduces the extra bounded root count without allocating Lisp data
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/62-close-raw.txt
      Note: Eight shutdown observations before changing the condition root
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/62-host-raw.txt
      Note: Four fresh unbounded worker fingerprints for the extra-source experiment
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/62-owners-raw.txt
      Note: Registration counts in both checks modes on both hardware workers
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/64-inert-local.txt
      Note: Measured +10.87 and +11.07 percent direct-call changes in the inert experiment
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/64-verify.txt
      Note: Independent checks for two constrained and six timing datasets
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/65-focused.txt
      Note: Consolidation regression typecheck, pressure, heap and adjacent suites
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/65-verdict.txt
      Note: Final 366-item checkpoint and both 810-test Common Lisp configurations per architecture
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/66-exits-raw.txt
      Note: Revised transfers and exact hard-limit attempts
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/66-hardware-raw.txt
      Note: Revised full-pressure, literal and historical measurements
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/66-host-raw.txt
      Note: Requalified direct budget control after consolidation
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/66-owners-raw.txt
      Note: Revised idle root count and exceptional close on both architectures
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/66-verdict.txt
      Note: Twenty-four fresh qualifications and probes after consolidation
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/67-constrained-local.txt
      Note: All constrained charges and generated invocation totals in the new session
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/68-cost-local.txt
      Note: All direct cost medians for the consolidated candidate under simultaneous work
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/68-timing-log.txt
      Note: Host conditions and the explicit timing warning for the occupied processor group
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/68-verify.txt
      Note: Ten tested archive readers over every distinct workload to this stage
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/69-direct.txt
      Note: Direct replay on the same CPU with only six other scheduled jobs
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/70-final-local.txt
      Note: Final paired finite revision change +1.24 percent
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/70-verify.txt
      Note: Eleven fresh checks covering every hardware and timing dataset in the reproduction guide
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/cl19-direct-3960f94-replay.jsonl
      Note: Quiet-host replay with identical userspace digests
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/cl19-direct-3960f94.jsonl
      Note: Direct host call repeats with the prepared reservation
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/cl19-direct-3960f94.state.txt
      Note: Cache group activity during r9879
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/cl19-direct-3a2c81b-replay.jsonl
      Note: Low-activity repetition of the same four direct-call budget variants
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/cl19-direct-3a2c81b-replay.state.txt
      Note: Other CPUs in the same group had 0.1–0.3 percent activity during the repetition
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/cl19-direct-3a2c81b.jsonl
      Note: Budget comparison after root consolidation on the occupied host
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/cl19-direct-5d26273.jsonl
      Note: Long direct-call workload on the original implementation
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/cl19-inert-624a799.jsonl
      Note: Same two unlimited graphs with and without one inert reference
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/cl19-ordinary-120ed7b.jsonl
      Note: Paired ordinary allocation timing on uu
    - Path: repo://ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure/sources/cl19-repeat-ea0e106.jsonl
      Note: Balanced six-batch measurement on uu
ExternalSources: []
Summary: Translate a configured word-budget refusal into a live Lisp condition with measured headroom.
LastUpdated: 2026-12-16T03:03:22.010114787-05:00
WhatFor: Explain runtime ownership, control transfer, resource accounting and implementation steps.
WhenToUse: Before changing the heap, condition service, invocation boundary or session initialization.
---

# Bounded allocation, condition delivery and recovery in the Common Lisp runtime

## Using this guide

At production revision `6d2adb3`, an initialized bounded session reserves 44 Lisp words **inside** the hard ceiling during an outer execution. The same machine, condition service and selected nonlocal exit govern recovery on both engines. [The implemented ownership](#implementing-the-single-reader) uses one session root reader to protect the prepared condition and the active result packet. [The embedding examples](#embedding-api) show the public caller. The rest of the guide explains the original behavior, the measurement of the allowance and the experiments that led to this implementation.

- [Choosing the allowance](#hardware-observations-and-chosen-initial-allowance) explains why the runtime protects 44 Lisp words within a finite budget.
- [Constrained execution](#constrained-execution-on-the-implemented-runtime) follows actual recovery with all ordinary space occupied and deliberate failures at the hard ceiling.
- [The isolated direct call](#measured-cost-of-an-isolated-call) separates the cost of a fresh outer execution from list and arithmetic kernels.
- [The lifetime experiment](#experiment-with-reservation-lifetime) describes the later, session-owned reservation and its activation boundaries.
- [The registration experiment](#separating-a-root-source-from-reservation-entry) isolates the additional collector owner from the active reservation. The [shutdown probe](#the-exact-end-of-the-temporary-owners-lifetime) determines when that owner may be released.
- [The decision](#repetition-with-an-idle-processor-group-and-the-final-decision) compares the three production candidates and the controlled root experiment.
- [Reproducing the comparisons](#reproduce-the-comparisons) identifies the exact code and offers a local Gate command over the archived records. [The checkpoint](#integrated-production-checkpoint) gives the separate branch verdict.

## The question this ticket answers

A Lisp program can sometimes make progress after an allocation fails. It might discard a cache, return a smaller result through a restart or transfer control to a caller that owns less data. These operations must run while the handlers and the protected dynamic bindings are still live. They may themselves allocate. A condition service that constructs its first condition only after filling the last available word may be unable to explain the very failure that invoked it.

The starting revision is `8df03f6`. It has the same production code as `d088918` and the original CL-018 observations. Read [the earlier fault matrix](../../../15/CTK-CL-018--common-lisp-release-qualification/reference/90-sustained-execution-ownership-and-fault-recovery.md) and [the original fault rows](../../../15/CTK-CL-018--common-lisp-release-qualification/sources/95-raw.txt) before changing the runtime.

The earlier workload obtained a 4,096-word arena from a successful warm execution. It made an explicit store and then requested one word more array payload than the space remaining in the entire arena. A sampled checks-on native world had 3,269 live words, so even a payload of 828 words was larger than the 827 free words before the object header. The host observed `92-budget.lisp:339: heap word limit exceeded`. The storage handler saw nothing. The unwind cleanup still allocated a witness. A following request completed normally.

The [positive control](../../../15/CTK-CL-018--common-lisp-release-qualification/scripts/92-limit.lisp) asked for a hash table at the implementation's excluded bucket count. The capacity check in [hash-tables.ts](../../../../../../apps/common-lisp/src/world/hash-tables.ts) raised a typed Lisp fault before allocating buckets. In the same world the handler ran and observed `STORAGE-CONDITION` exactly once. The two failures take different paths.

| Question | CL-018 evidence | Further proof needed |
|---|---|---|
| Can a handler observe an explicitly classified storage problem? | Yes, at a checked hash-table boundary. | Ensure this existing case continues to work. |
| Can a handler observe refusal of a legal object by the configured heap budget? | The host received the failure. | Deliver it to the live Lisp machinery and recover by an ordinary transfer. |
| Was the earlier heap full of live data? | Hundreds of words were still free. | Retain real heap objects up to the ordinary allocation boundary. Collect there and verify the remaining capacity. |
| Can protected cleanup allocate? | The original small witness fit. | Measure its cost, include a handler, a restart and nested execution, and show the hard cap is never exceeded. |
| Does limiting the Lisp arena also limit process RSS? | It limits the logical words used by the Lisp arena. | Treat host allocator failure, RSS, native windows and compiler memory as separate problems. |

The original pressure program is deliberately useful as a failing regression. It declares a declining storage handler. A handler that returns normally has declined the condition, so an eventual host diagnostic alone cannot tell whether delivery happened. Count the visits and observe the dynamic state before, during and after cleanup.

## Supported execution domain

The proposed behavior is for a synchronous, active CTK Common Lisp session whose world has an explicitly bounded **Lisp word arena**. It assumes a completed bootstrap or successful image restoration, enough room for the initial program, and a host that can continue running JavaScript. The authoritative boundary is a legal Lisp allocation requested while [Machine.drive](../../../../../../apps/common-lisp/src/world/machine.ts) is active. Direct host-to-Lisp calls, bytecode operations, runtime services from generated native code, nested calls and frame preparation all use this path. The design covers both default and optimized execution without a backend-specific handler stack.

The following cases have different owners.

- The reader, compiler, graph relocator and host setup can allocate when no Lisp activation is running. Before the live service exists there is no current handler chain to consult. Existing host diagnostics remain applicable.
- A size validator can reject an impossible representation before asking the arena to reserve space. Existing Lisp type and storage checks keep their ordinary semantics.
- The collector can make a reservation fit by dropping garbage. Only a request that still fails after this collection may initiate budget recovery.
- A usable recovery path has a finite allocation demand. It may free owner references, leave dynamically active code and return to a smaller live state. An arbitrary handler that continually allocates, an unbounded interactive debugger expression and an exhausted operating system are outside that promise.
- The budget counts words in this arena. Neither a temporary second backing array during growth nor host strings, stack space, code mappings or application-owned foreign memory are charged as Lisp words. Do not advertise this option as process isolation.

This ticket targets a hard maximum and a measured amount of space protected *within* it. A bounded program may encounter a Lisp storage condition while some physical arena words remain. Those words permit the runtime to deliver the condition and execute a bounded recovery. The maximum itself is never increased.

## Read the implementation in this order

| Layer | Source and principal entry points | Responsibility |
|---|---|---|
| Public embedding API | [index.ts](../../../../../../apps/common-lisp/src/index.ts), [session.ts](../../../../../../apps/common-lisp/src/world/session.ts) · `Session`, `call`, `evaluate`, `describe`, `restore`, `close` | Own one submission, result packet, bootstrap and host resources. |
| Storage | [heap.ts](../../../../../../apps/common-lisp/src/world/heap.ts) · `make`, `filled`, `allocate`, `compact`, `scope`, `verify` | Decide whether an object fits, keep input words alive and publish only a completed object. |
| Names and roots | [world.ts](../../../../../../apps/common-lisp/src/world/world.ts) · `World`, `retain`, package cells | Preserve ordinary Lisp references across movement. Distinguish host ownership from saved world roots. |
| Call and control | [machine.ts](../../../../../../apps/common-lisp/src/world/machine.ts) · `call`, `drive`, `invoke`, `arguments`, `unwind` | Own execution, live frame roots, dynamic bindings and pending exits. |
| Fault data | [faults.ts](../../../../../../apps/common-lisp/src/world/faults.ts) · `LispFault`, `fault` | Carry classified failure information to a still-live machine. |
| Condition data | [condition-classes.ts](../../../../../../apps/common-lisp/src/world/condition-classes.ts) · `allocate`, `make`, `layout` | Allocate a Lisp condition and its slot representation. |
| Delivery | [conditions.ts](../../../../../../apps/common-lisp/src/world/conditions.ts) · `problem`, `signal`, `enter` | Select handlers in dynamic order, invoke the debugger if needed and support normal nonlocal exits. |
| Restarts | [restarts.ts](../../../../../../apps/common-lisp/src/world/restarts.ts), [debugger.ts](../../../../../../apps/common-lisp/src/world/debugger.ts) | Associate choices with the live condition and distinguish duplicate restart names by identity. |
| Native transitions | [native.ts](../../../../../../apps/common-lisp/src/world/native.ts), [native-abi.ts](../../../../../../apps/common-lisp/src/world/native-abi.ts), [native-frame.ts](../../../../../../apps/common-lisp/src/world/native-frame.ts) | Enter generated code and publish the exact service state before code can allocate or collect in the host. |
| Images | [image.ts](../../../../../../apps/common-lisp/src/world/image.ts) · `restoreImage`, [session.ts](../../../../../../apps/common-lisp/src/world/session.ts) · `Session` constructor | Install the saved world before deriving new host-owned state. |

### The arena, handles and roots

A `Word` is a signed 64-bit value represented by a JavaScript bigint. Immediate values can be encoded without allocating an object. A heap handle is a stable identity. The handle table maps that identity to a kind, a current offset and a payload length. The backing `BigInt64Array` stores one header word followed by the payload. A pair occupies three words. A simple vector of length `n` occupies `n + 1`. An object can move during compaction while its handle remains unchanged.

```text
symbol cell ──────────────┐
current Lisp frame ───────┼── stable handle ── table entry ── arena offset
temporary retained owner ─┘                        │
                                                   └── kind, payload length

arena before collection    [dead object][live object][free]
arena after collection     [live object][free.............]
                            ↑ new offset, same handle
```

The collector cannot see a bigint hidden in an ordinary JavaScript local. `heap.scope(keep => ...)` owns temporary words only through the synchronous callback. `world.retain(word)` gives an explicit owner with `get()` and `release()`. It survives later collections. `heap.worldRoots` supplies the persistent subset used for image traversal. A runtime observation is not automatically a persistent reference.

[Heap.make](../../../../../../apps/common-lisp/src/world/heap.ts) receives either all the object's fields or a length plus a repeated initial value. During a collection it must protect every in-flight strong field and the initial value of a weak reference under construction. Raw numeric payloads are different. The existing layout table already accounts for that distinction. Preserve that path. Invoking a condition callback *inside* the collector could reenter it while table offsets and retirement callbacks are in progress.

### Where the current execution can fail

```text
Session.call
  └─ KernelSession.submit              owns the result and service cleanup
      └─ Machine.call                  roots function and arguments
          └─ Machine.drive
              ├─ start()               resolve callable, prepare &REST
              │    └─ Machine.invoke   no new callee frame until arguments fit
              └─ frame loop
                   ├─ execute bytecode or resume generated code
                   ├─ publish the requested machine operation
                   ├─ execute a primitive or control operation
                   └─ catch a classified Lisp fault
                        └─ Conditions.problem
                             ├─ select or construct the condition object
                             ├─ signal dynamic handlers
                             └─ enter debugger if nobody transfers
```

The two catch sites matter. The first protects `start()`, including a direct call to a host primitive. The second protects the running instruction. At the second site, `Machine.drive` converts a nonlocal crossing into `unwind` and continues the frame loop. The saved operation, pending transfer and dynamic bindings are still available. A catch in `Session.submit` would occur after much of that state had been removed.

`Machine.arguments` builds a rest list before pushing the target frame. Some earlier arguments can already exist in the heap when the next pair fails. The caller's arguments, not an unpublished target frame, own those words at that moment. `Machine.call` retains the direct function and arguments. A host redirect in `invoke` also retains the current redirect. A test must fail during rest-list construction and then force collection inside the recovery path. Testing only a body that has already entered the target misses this state.

### How ordinary conditions are dispatched

A normal checked primitive throws a `LispFault` carrying its type and optional Lisp fields. `Conditions.problem` roots those fields, calls `ConditionClasses.make` and enters `signal`. The condition constructor can allocate a record, evaluate slot defaults and invoke Lisp code. The dynamic handler list is scanned from most recent to least recent. While an individual handler runs, its group and more recent groups are inactive. A handler can decline, invoke a restart, throw to a catch or transfer to an enclosing clause.

The [nominal type table](../../../../../../apps/common-lisp/src/world/nominal-types.ts) places `STORAGE-CONDITION` under `SERIOUS-CONDITION`. A handler for `ERROR` alone is therefore the wrong positive control. Test a handler for the exact class, another for the serious parent, and an unrelated class that must remain inactive.

The implementation should call the same `signal` and `enter` for a word-budget refusal. The difference is how the runtime obtains the condition word when fresh construction might consume the remaining space. A second condition dispatcher would risk diverging from restart visibility, the debugger, dynamic binding restoration and nonlocal transfers.

## Proposed recovery protocol

### Separate the two limits

Let `M` be the number of words configured through `HeapOptions.maxWords`. Let `B` be the measured recovery allowance for a bounded session. The ordinary limit while the machine is armed is `N = M − B`. The arena can have physical capacity up to `M`. Keeping `M` as the growth limit permits the arena to grow in the usual amortized increments. In particular, `capacityWords` can exceed `N`. The allocation check therefore cannot use backing-array capacity alone.

A small example illustrates the accounting without depending on a policy constant. If exactly one word is free below `N`, allocation of an empty simple vector fits. A pair needs three words. If the collector cannot reclaim at least two, the request for the pair initiates recovery. The caller never observes a partial pair. A supplied value that is otherwise unreachable must still be traced during this collection. The test should deliberately arrange that the in-flight argument is its sole remaining owner.

```text
0                   used                      N                  M
│ live and garbage   │ ordinary free space     │ protected words  │
└────────────────────┴─────────────────────────┴──────────────────┘
                                     collect before refusing
                                                ↓
0                live after collection         N                  M
│ same live data   │ allocation still too large                   │
└──────────────────┴───────────────────────────┴──────────────────┘
                                switch to recovery and signal once
```

The reservation is active only while the machine executes an outermost synchronous drive. Nested calls reuse that drive's state. A standalone `Heap`, a bare `World` and an ordinary unlimited `Session` have no reservation. The limited session needs enough capacity after bootstrap and while starting a drive to accommodate the live set and `B`. Starting a request with fewer than `B` words available cannot promise the same recovery behavior.

Keep the decision in `Heap.make`. No primitive, constructor or native emitter should have its own version. Reuse the existing collection with the fields in flight. Let the normal allocation path check layout and initialize the object. On refusal, finish compaction, change the reservation state and throw the session's known fault before any growth, handle creation, allocation accounting or publication for the refused object. Host allocation failure while growing the underlying typed array is distinct.

```text
allocate(kind, fields)
    size ← payload length + header
    if stress or backing store full or current limit at risk
        compact with all in-flight references protected
    consider a completed recovery using current live words
    if armed and used + size exceeds N
        temporarily permit allocations up to M
        raise the known allocation fault
    if used + size exceeds M
        raise the existing heap word limit diagnostic
    grow only as necessary within M
    initialize the object and publish its handle
```

The simplest alternative is to turn every physical overflow into a typed fault and use the existing constructor. With zero space left it is impossible to allocate even a slotless two-word record. A preallocated record alone still leaves no room for a captured clause closure, rest arguments or a cleanup witness. Increasing the limit during delivery would make `maxWords` inaccurate. An internal allowance plus one retained record addresses both failures. This changes the ordinary capacity of bounded sessions and must be visible in the user's documentation.

### Give the emergency record one runtime owner

[ConditionClasses.allocate](../../../../../../apps/common-lisp/src/world/condition-classes.ts) creates a record of the requested nominal class. The standard `STORAGE-CONDITION` has no required instance fields. It can be represented by the record header and class word. Keep one such record in the session's condition service under an explicit temporary root. A retained record is a real Lisp value, so a handler can return it, inspect it or save it in a global. Subsequent arena refusals in this session may deliver the same identity. They express the same condition class without per-occurrence fields. Ordinary explicitly constructed conditions still have ordinary identities.

Use a distinguished `LispFault` as the delivery request. Give the heap only the error object and the allowance it needs to apply. Let the condition service recognize that exact object and supply the retained word. A message comparison could translate a similarly worded host exception. A class-name comparison would accidentally reuse the record for an unrelated, explicitly constructed storage problem. Both would create a misleading diagnostic.

Initialize once after the successful branch in [Session's constructor](../../../../../../apps/common-lisp/src/world/session.ts). For a cold session that means after loading the standard library. For a restored session it means after the saved world has been relocated, the symbol table reconnected and the nominal definitions installed. Reusing a record created before image restoration risks a stale class reference. The existing `Conditions.close` owns the release. Temporary retained words are absent from `imageLiveness` unless separately reachable from persistent roots. A user who deliberately saved the last condition in a global keeps that ordinary value across an image round trip. Restoration still creates a fresh runtime owner.

```text
cold start ────── load standard library ──┐
                                           ├─ initialize finite-heap recovery
restore ───────── restoreImage ────────────┘         │
                                                     ├─ retain condition
outermost Machine.drive ──── arm ── run ── disarm    ├─ use for every drive
nested Machine.call ───────────────┘                 │
Session.close ───────────────────────────────────────┴─ release temporary owner
```

The obvious alternative is to serialize the service state in the image. That would persist a host budget, a transient delivery status and an allocation that is useful only when the restoring host requests the service. The owner is reconstructed from the destination heap. No new image selector, persistent root kind or serialization format is needed.

### Deliver through the live machine

Use the existing two fault boundaries in `Machine.drive` and share the logic that invokes `onFault`. The first handles direct calls before a frame has been pushed. The second handles the current frame and decides whether a nonlocal crossing should resume a suspended caller. Neither should attempt to resume the failed primitive. A side effect completed before its failed allocation is already visible.

A subtle case arises when a normal primitive fails for another reason. `Conditions.problem` may itself hit the ordinary limit as it constructs the original condition. The event is now a genuine budget refusal. If the service has not already dispatched this specific refusal, dispatch the reserved condition exactly once. This is a bounded handoff. Do not begin a second delivery inside the active emergency handler. If the handler exhausts the hard allowance, the existing hard-limit diagnostic propagates through the ordinary unwinder.

```text
classify(cause)
    if cause is not a Lisp fault or there is no condition service
        return cause
    try to dispatch the original Lisp fault
    if dispatch itself raised the distinguished allocation fault
        and the original fault was different
            dispatch that allocation fault once
    propagate the actual exit or diagnostic from dispatch
```

The existing condition path can still invoke `*DEBUGGER-HOOK*`, present restart choices to a synchronous host debugger and perform a nonlocal exit. Supply the already available host diagnostic to `Conditions.enter`. It does not need to allocate a stream merely to print the condition. A debugger that evaluates arbitrary programs has its own allocation needs. The acceptance workload uses a bounded callback and checks the restart identity while the frame is live.

### Keep the allowance open through nonlocal cleanup

[HANDLER-CASE and RESTART-CASE expansion](../../../../../../apps/common-lisp/src/world/recovery-macros.ts) is essential to understanding the lifetime. The handler constructs a function that will run the selected clause. It transfers that function to an enclosing block. Only after unwinding does the caller invoke the function. Restarts can also carry a list of supplied arguments. Handler selection alone therefore does not establish that it is safe to protect the whole allowance again.

```text
BLOCK finished
    FUNCALL
        BLOCK selected
            RETURN-FROM finished
                install handler group
                    run protected expression
                    on match
                        RETURN-FROM selected
                            closure for selected clause

normal result    → finished
storage signal   → select closure → run intervening cleanup → selected
                 → invoke selected closure → caller continues
```

A nonlocal exit crossing a synchronous host call is represented by `Crossing` with a `Transfer`. The unwinder can suspend it in a `pending` control while `UNWIND-PROTECT` runs. When the cleanup finishes, `resume` passes the same transfer back to `unwind`. The control stack already roots the packet, including its closure. Preserve that ownership. Recording the transfer's identity does not require another packet root, handler stack or copied control array.

```text
                      after collection, ordinary request fails
        armed ──────────────────────────────────────────────────► delivering
          ▲                                                           │
          │                    exact exit from delivery               │
          │                 arrives at its destination                │
          │                                                           ▼
          └── enough space for continuation and next reserve ─── eligible

outer drive finally releases its reservation from any state
```

1. The refused reservation switches to delivery before throwing the typed fault. Nested calls and cleanup may now use up to `M`. A second failed reservation at this point cannot recursively dispatch another storage condition.
2. Observe the exit escaping **this delivery**. A restart or handler can run nested control operations. Those are unrelated to finishing the original transfer. Match the transfer identity at the actual `block`, `catch` or `tagbody` destination. Keep the allowance open across every intervening protected cleanup.
3. At that destination permit rearming. Recheck the available space at an allocation boundary, with normal compaction when the ordinary limit is at risk. Avoid collecting in the middle of publishing a packet. Require room for one complete measured continuation and one subsequent reserve before rearming. Using `2 × B` free words is a conservative bound derived from these two obligations. An ordinary oversize request with ample free space must be refused and dispatched again, including in a second independent `HANDLER-CASE` in one `PROGN`.
4. If cleanup supersedes the selected transfer, its original destination is never reached. Keep the conservative state until the outer drive ends. The outer `finally` always releases the reservation and any remembered transfer. A new outer drive starts with its own check.

Rearming on any return from a handler is too early because a declining handler returns and search continues. Rearming on every nonlocal destination is too early because the cleanup may perform its own local catch. A single delivery per entire drive is simpler and safe for bounded cleanup, but two unrelated operations in one evaluation would unexpectedly differ from two separate evaluations. The identity check plus an available-space check targets this exact distinction without trying to infer the end of arbitrary Lisp execution.

## How to measure the allowance

A count of live words after a handler returns can be much smaller than the handler's demand. A restart may have allocated rest arguments and a closure and then made both unreachable by the time we inspect the result. An allocation count alone treats a one-word empty vector and a long list equally. Track allocated **words** instead.

For a snapshot `s = heap.describe()` define `A(s) = s.usedWords + s.reclaimedWords`. Allocating `k` words increases `usedWords` by `k`. Reclaiming `j` decreases `usedWords` by `j` and increases `reclaimedWords` by `j`. Moving a live object changes neither. Within one heap the difference `A(end) − A(start)` therefore counts every word successfully charged over an interval, including object headers and objects later collected. It is a conservative upper bound on additional space required during that interval if no garbage can be reclaimed.

Test this observation first on a pair and a one-element vector. Expect three words for the pair and two for the vector. Drop the pair, collect and verify the cumulative count stays at five. Also check a failed reservation increments neither the allocation count nor `A`. The current `HeapStats` already exposes the required fields. A new allocation listener would increase the cost of every hot allocation and introduce callback timing into a critical path.

Use one synchronous named operation installed through `session.platform().install` to sample the current heap. It returns an immediate word. The first mark is inside the protected expression just before a controlled failure. Record intermediate marks in the handler, cleanup and selected clause. Take the final sample in JavaScript immediately after `Session.call` returns or throws, before printing the result or making another submission. Snapshot and collect at selected points and run `heap.verify()`. The ordinary and stress schedules differ in when they reclaim garbage. The cumulative accounting must work in either schedule.

| Control | Purpose |
|---|---|
| Successful protected expression | Attribute normal cleanup and continuation work. |
| `(error *prepared-storage*)` with a condition made in advance | Exercise the real handler search, recovery thunk and transfer without fresh instance construction. |
| `(make-hash-table :size array-dimension-limit)` | Exercise a real preflight fault and its ordinary condition constructor, including any additional conservative cost. |
| Exact handler, serious parent and unrelated error | Check the nominal hierarchy and that a declining handler can precede an escaping one. |
| Restart with an argument, captured lexical data and allocating cleanup | Account for the argument list, closure, pending packet, cleanup and selected action. |
| Decline with no exit | Confirm a bounded diagnostic and cleanup without a recursive signal. |
| Synchronous debugger restart | Exercise inspection and a host-selected exit without compiling another program at the boundary. |

Take the largest total word charge from these specific complete paths across the VM and native service execution, both checks settings and both hardware workers. Include first-use costs, not just warmed values. Use this measured bound as `B`. It belongs to an explicit set of paths. The protection is not an estimate of what arbitrary user code may need. If the real constrained path later needs more words than the model, add its measured demand and repeat the near-full experiments. Do not conceal the discrepancy with an unexplained multiplier.

### Force a real near-full live set

A request larger than the whole heap is necessary as a control, but cannot establish sufficiency of `B`. Derive `M` from the backing capacity of the identical warm fixture in an unbounded session. Rebuild the fixture with that finite maximum. If loading the fixture or the reserved record would leave insufficient space, record the observed live set and select the next ordinary arena growth step that fits. In the inner protected expression, retain a freshly filled vector until all required handlers and protected cleanup have run.

```text
place retained data at the target
    collect with the active caller and all bindings live
    gap ← M − B − used
    keep a vector of length gap − 1        // its header consumes the last word
    collect and verify
    require M − used equals B
request one further word
    ordinary ceiling is crossed
    dispatch along the measured path
    collect in the handler and in cleanup
    verify no duplicate store and inspect the returned packet
release the test owner and collect
    repeat in the same live world
```

An ordinary successful allocation that exactly fills `N` must work. A one-word empty vector is a useful first rejected object because there is no payload to confuse with header charging. Repeat using a call that requires multiple `&REST` pairs with space for only the first pair, constructing the failure before the new callee exists. Also force pressure while allocating a condition for a different fault. Test a genuinely overlarge request after freeing the padding and exercise independent handlers in a single Lisp evaluation.

A negative experiment must keep the padding live and request more than the entire remaining recovery space from a handler. Count all handler visits and cleanup visits. The request should reach the existing physical-limit diagnostic without an unbounded cascade of conditions. Release the padding, inspect the previous store and execute a normal call in the same world. A separate negative case should exercise an unrelated host exception with similar text. Only the distinguished allocation refusal is eligible for delivery.

### Embedding API

The minimal caller uses the existing constructor. In these examples `budget` is a host-chosen number of words for the complete world, including protected capacity. The source for `RUN` is loaded before it is invoked under pressure.

```ts
import { Heap, Session, World } from '@go-go-golems/ctk-common-lisp'

const world = new World(new Heap({ maxWords: budget, verify: true }))
const session = new Session(world)
try {
  session.evaluate(source, 'application.lisp')
  const values = session.call(world.intern('RUN'), world.heap.integer(BigInt(request)))
  consume(values)
} finally {
  session.close()
}
```

A Lisp caller can select a fallback by making the choice explicit around the operation that owns the policy. The allocator itself cannot infer whether repeating an operation would be safe.

```lisp
(defun run (n)
  (handler-case
      (values (make-array n :initial-element 0) :allocated)
    (storage-condition (condition)
      (values nil (type-of condition)))))
```

A host may compose a synchronous debugger with the same embedding API. In the following caller, `RUN-WITH-EXIT` offers a restart named `USE-SMALL` with one argument. Select the actual live restart identifier. Do not cache a choice beyond its stop.

```ts
session.debug(stop => {
  if (stop.describe().type !== 'STORAGE-CONDITION') return
  const choices = stop.restarts()
  const useSmall = choices.describe().find(choice => choice.name === 'USE-SMALL')
  if (useSmall) choices.get(useSmall.id).invoke(world.nil)
})
session.call(world.intern('RUN-WITH-EXIT'))
```

Passive inspection should reuse `session.describe()`. Add the fixed `recoveryWords` count to the session description so an embedder can calculate normal capacity without duplicating a policy constant. A bare heap continues to report only arena counters. The new field describes the configured allowance, not a promise that all of it remains available during a callback.

```ts
const { heap, recoveryWords } = session.describe()
const ordinaryLimit = heap.maxWords - recoveryWords
const charged = heap.usedWords + heap.reclaimedWords
```

A configurable second quota would let a caller accidentally choose a value insufficient to run the standard delivery path. Keep one existing budget option and surface the measured cost in the description and runtime documentation. No builder, extra callback, source transformation or condition-specific session method is needed.

## Implementation and review sequence

1. Commit the design and run the accounting and dispatch controls against `8df03f6` before changing source. Preserve the driver, Lisp forms, Gate configuration and raw machine records in this ticket. Record hardware, Node version, checks mode, actual native invocation counter and every observed word delta.
2. Add the bounded allocation decision and its narrow internal reservation interface to `heap.ts`. Include exact-boundary, garbage-reclaimed, in-flight construction and hard-ceiling tests alongside the current [heap tests](../../../../../../apps/common-lisp/test/heap.test.ts). Verify the unbounded path retains ordinary allocation behavior.
3. Prepare the retained record in `conditions.ts` after session initialization in `session.ts`. Integrate the allocation fault with the two existing `drive` boundaries and the destination branch of `unwind` in `machine.ts`. Coordinate the adjacent entry-policy work before merging. Cover the public description with a typed caller and update the Common Lisp user guide in the same change.
4. Exercise the full matrix in the table below. Treat an unanticipated host diagnostic, escaped Lisp handle, duplicate store, unserved cleanup, false rearm or missing native invocation as an investigation. Include the exact command and failure in the diary. Keep passing and failing observations separate.
5. Use Gate's normal Common Lisp checks and a checkpoint on the combined candidate. Record what the checkpoint actually executed. Keep allocation measurements separate from timing. If timing becomes relevant, the repository's `tools/bench/uu.sh` owns that request.

| Scenario | Required observation |
|---|---|
| Standalone tiny heap and ordinary unlimited session | Existing tests still pass. No runtime-only owner on a bare heap. |
| Exact normal bound, then one-word request after collection | First object is complete. Second dispatches exactly once with the handler live. Physical usage stays within the configured limit. |
| Previously unreachable objects at the bound | Reclamation permits the request without any condition. |
| Declining handler, serious parent, restart and selected clause | Expected order, value packet and scope. Prior stores are visible once. |
| Cleanup that allocates and collects with an exit pending | Saved packet remains valid. Caller bindings are restored. |
| Direct primitive, pre-frame `&REST`, ordinary condition creation | Each applicable live fault boundary can deliver. No unpublished callee is required for recovery. |
| Do not handle, or consume more than the emergency allowance | One attempted delivery. The host can inspect the diagnostic and retained state. |
| Two independent handlers, same drive and separate submissions | Both recover when headroom permits. An inner transfer in cleanup cannot by itself rearm. |
| VM and emitted native path on x64 and arm64, checks both ways | Same semantic observations. Native service counters prove actual execution. |
| Collection stress and image restoration into a bounded destination | Valid condition class and retained values after GC. Save does not serialize dormant service state. Close releases its temporary root. |

### Later

- Process-level memory budgets need host allocator and operating-system policy beyond Lisp arena accounting.
- Bootstrap and reader pressure before any live Lisp activation need an embedding diagnostic policy.
- Unbounded interactive recovery needs an application-level resource policy.
- Program-specific automatic retry needs application semantics for already completed effects.
- A general change to root registration would require measurements with different applications, host engines and numbers of long-lived roots. The isolated direct-call result alone cannot justify changing the heap registry.

## Preimplementation observations

### Verify counting and delivery before measuring

The x64 [accounting probe](../sources/20-first-local.txt) charged three words for a pair and two for a one-element vector. A refused empty vector left the allocation count at two and the cumulative charge at five. Releasing the pair and collecting moved the live vector to the start of the arena. The charge was still five. Releasing the vector changed the split to zero used and five reclaimed. This validates the arithmetic of `A` on an arena whose contents both move and disappear.

[The Lisp probe](../scripts/01-probe.lisp) uses a condition constructed in advance and the checked hash-table boundary. Both entered the exact handler once and reached a clause for `SERIOUS-CONDITION`. Neither entered the `ERROR` clause. Only the prepared case received the original identity. The two-word cost of the prepared record is observed from its actual payload length and the existing header layout.

### Measure paths against the unchanged compiler

The [driver](../scripts/02-demand.mjs) runs the [same Lisp source](../scripts/02-demand.lisp) through the VM and the native window backend. Each case records the cumulative charge at `BEGIN`, `HANDLER`, `DETAIL`, any pending callback or debugger, `CLEANUP`, `SELECTED` and `RESULT` as applicable. The first charge is subtracted from every subsequent sample. The driver collects and verifies the heap at those boundaries. The stress schedule additionally collects on every allocation.

The [first local measurements](../sources/21-demand-local.txt) are in words. Each displayed value covers the entire path from the mark before the trigger to the return from the submission, including any result allocation. Blank cells are cases that intentionally use a different trigger.

| Path | Ordinary | Prepared condition | Hash-table preflight |
|---|---:|---:|---:|
| Successful expression, allocating cleanup | 6 | | |
| Exact `HANDLER-CASE` | | 29 | 37 |
| Parent `SERIOUS-CONDITION` | | 29 | 37 |
| `RESTART-CASE` with argument | | 36 | 44 |
| Same restart crossing a synchronous host callback | | 36 | 44 |
| Host debugger choosing a live restart | | 36 | 44 |
| Declining handlers and an unhandled diagnostic | | | 20 |

Inspect the preflight path through the synchronous host callback. The record below lists **cumulative** words. The handler is reached after eight words. Two default float objects in `hash-tables.ts` cost three words each. A slotless condition consumes two more. The handler constructs a pair of list cells for six words. The pending host call must keep the selected transfer alive while marking a further observation. No callback root is inferred from a JavaScript local.

```text
BEGIN      HANDLER     DETAIL     PENDING     CLEANUP     SELECTED     RESULT
    0 ───────► 8 ───────► 14 ───────► 22 ───────► 28 ───────► 32 ───────► 44
                +6           +8          +6           +4          +12
```

The four result elements account for the last twelve words. The prepared condition gives the same selected outcome with no charge before `HANDLER`. Its peak charge of 36 is a closer model of emergency delivery. The preflight peak of 44 includes the additional first-use path through ordinary construction. Choosing the larger observed amount also covers a conservative allowance for that difference. The separate prepared record is already live at `BEGIN`. It is *not* subtracted a second time from the recovery allowance.

### Demonstrate exhaustion with live data

The [historical driver](../scripts/03-before.mjs) first observed the warm fixture's 8,192-word capacity. In the bounded session it retained a real vector inside the protected call until a collection reported exactly 8,192 live words. The [local full-heap records](../sources/23-before-local.txt) show that each of the first three submissions completed its single write and failed before the cleanup witness could be installed.

| Remaining words | Trigger | Entry to handler | Completed witness | Effect seen by caller |
|---:|---|---|---|---|
| 0 | Empty Lisp vector | No | No | Host diagnostic |
| 0 | Checked hash-table construction | No | No | Host diagnostic |
| 0 | Already constructed condition | Yes | No | Host diagnostic |
| 44 | Already constructed condition | Yes | Yes | Selected packet after 36 charged words |
| 44 | Checked hash-table construction | Yes | Yes | Selected packet after 44 charged words |

The full case reports `02-demand.lisp:1274: heap word limit exceeded`. The source position is the allocating cleanup. It can replace the earlier failure during unwinding. This is why the marks matter. The prepared object allowed entry to the handler at zero available words. It did not allow the handler to allocate even its two-element detail list. The unchanged checks-off VM record has `BEGIN` and `HANDLER` at 8,192 live words with a zero charge difference, followed by the host diagnostic. This is a concrete negative result for the simpler preallocated-record-only design.

### Preserve historical expectations

In [CL-018's archived test](../../../15/CTK-CL-018--common-lisp-release-qualification/scripts/92-recovery.mjs), `PRESSURE` installed a declining handler. That test explicitly expected a host failure, zero signals and no debugger visits. Preserve those records as evidence about the release candidate. With this change the *same Lisp fixture* must instead report one storage visit and one debugger stop for each declined refusal, with the original store and allocating witness still visible. A declined failure can still end at the host. A second fixture with an escaping handler must deliver a normal caller result. These two expectations test different recovery choices.

The regression for a user-held condition must keep the delivered object in a Lisp global, force collection, save an image and restore it into another bounded world. A reference in the restored global should still classify as `STORAGE-CONDITION`. New refusals should use the destination's freshly initialized service object. Clear the global and the borrowed result before inspecting liveness after close. A dormant service reference alone must never force a dormant record into an image.

### A valid integer can be misreported as invalid input

[The synchronous reader](../../../../../../apps/common-lisp/src/world/read.ts) runs as an ordinary installed Lisp function. Its [literal builder](../../../../../../apps/common-lisp/src/world/reader.ts) translates local construction errors into reader diagnostics. That builder catches any JavaScript `Error`. Since a `LispFault` is itself an `Error`, an allocator fault needs to retain its identity through this boundary.

The [reader control](../scripts/04-reader.mjs) constructs a hexadecimal literal consisting of `#x1` and 704 zero digits. Each 16 hex digits give a full 64-bit limb. The value is `2^2816`. It requires 44 zero limbs, one more for the leading one, and a header. The unrestricted `READ` returned the exact integer. Constructing the same number independently charged 46 words. The [protected call](../scripts/04-reader.lisp) then used a complete input stream and a collection with 8,148 of 8,192 words live.

On the unmodified runtime, [both local engines, with checks off and on](../sources/26-reader-local.txt), chose the `READER-ERROR` clause. Eight words were charged after the mark. The number is representable in the world but too large for this request's remaining allowance. A malformed token and a storage restriction need different treatment.

Preserve a typed storage fault through the literal builder before mapping ordinary local errors. Keep genuine malformed tokens on the existing reader path. A specific check here is preferable to changing every typed Lisp fault or every host exception into a storage issue. Repeat with the valid literal and with a malformed token after the change. This case is inside a running machine. Reading top-level source before execution has no such current handler.

### How to replay the baseline

Use the compiler and ticket at `828c0e1`, the measured preimplementation revision. The ordinary probes are in [gate/70-pressure.ts](../gate/70-pressure.ts). The [historical controls](../gate/71-before.ts) deliberately encode the original behavior and are only linked at this revision. A new implementation must use the updated integration expectations. Run the commands from the repository root in a tmux session with the installed workspace links.

```sh
ticket=ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure
(
  set -e
  npm run -s gate -- link "$ticket/gate/70-pressure.ts" "$ticket/gate/71-before.ts"
  trap 'npm run -s gate -- unlink 70-pressure.local.ts 71-before.local.ts' EXIT
  npm run -s gate -- test --here --base 8df03f6 --no-supersede \
    --suites cl/storage-probe,cl/storage-demand,cl/storage-before,cl/storage-literal
)
```

The [shared scheduler wrapper](../../../14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate) accepts `test --base 8df03f6 --no-supersede --suites …` for the two hardware workers. The [diary](../log/01-heap-pressure-and-recovery-implementation-diary.md) separates the submitted requests from their verdicts and preserves their exact invocations. These are logical allocation and semantic observations. No local timing comparison is used.

### Hardware observations and chosen initial allowance

The [x64 hardware record for r9274](../sources/22-demand-x64.txt) identifies the worker as an AMD Ryzen 9 3950X with Node v24.18.0. The probe and demand jobs both passed. Its eight demand profiles each have twelve rows, including the ordinary controls. Every profile peaked at 44 words. This matches the independent local x64 observations on an Intel Core i7-1165G7 with Node v24.18.0. The [arm64 records](../sources/22-demand-arm64.txt) identify Node v26.8.1. Node reported the CPU model as `unknown`. [All four hardware jobs passed](../sources/22-verdict.txt). Across the two worker architectures there are sixteen profiles and 192 demand rows. Every path in the table above had the same cumulative charge in all sixteen profiles. The record for each native invocation includes a strictly positive observed entry count.

The proposed allowance is therefore **44 Lisp words inside the hard maximum**. The record itself costs a further two live words and is charged to ordinary capacity. For a bounded session the passive description should report `recoveryWords = 44`. For the unbounded session the value is zero. The active service does not change `HeapStats.maxWords`. The ordinary limit of the example 8,192-word heap is 8,148 words, including the condition record. A second, independent delivery after a transfer can be armed when at least 88 words are available for the first continuation and the next reserve.

This is a reproducible bound for the listed paths rather than a claim about every handler. Continue to test the real refusal under maximum live data after the implementation lands. In particular, inspect the post-collection live set at the failing request, charges during nested callbacks, cleanup and the selected action, and the peak usage while the retained vector is still reachable.

### Verify the full-data control on both workers

[Gate r9279](../sources/24-verdict.txt) passed both worker jobs. Its [forty historical observations](../sources/24-before-hardware.txt) cover five triggers on two architectures, two engines and two checks settings. Every observed warm capacity was 8,192 words. All 24 zero-margin cases failed after zero successful charges, including eight that entered the handler for an already prepared condition. All sixteen 44-word-margin cases selected the expected two-value result. The charged totals were 36 for the prepared condition and 44 for preflight in every profile.

## Implemented ownership and first regressions

The first implementation at `c07e5ea` used a per-drive `reserve` operation at [the arena boundary](../../../../../../apps/common-lisp/src/world/heap.ts). The outermost drive installed the reservation. Calling `delivered` made the selected transfer eligible for rearming. Calling `release` removed this reservation when the drive left. The [lifetime experiment](#experiment-with-reservation-lifetime) separates preparation from activation. A nested machine call installs no other owner. The normal check and the physical limit share the same allocation and compaction routine.

[Conditions.prepareStorage](../../../../../../apps/common-lisp/src/world/conditions.ts) retains the condition after the session has either loaded its library or completed image restoration. It supplies the machine with the measured count and a distinguished Lisp fault. Both fault boundaries use [Machine.dispatchFault](../../../../../../apps/common-lisp/src/world/machine.ts). If a normal fault hits this refusal during its construction, the method makes one further dispatch attempt. During emergency delivery any crossing that escapes the handler can be identified by the original transfer object at `unwind`. It remains ineligible until that object reaches its destination. Another ordinary condition with the same printed text has no access to the prepared record.

The [first seven permanent regressions](../../../../../../apps/common-lisp/test/storage-pressure.test.ts) cover the prepared condition, rest-list creation before frame publication, partial condition construction, repeated recovery, hard failure during handler or pending cleanup, direct primitive entry, raw host errors, reader classification, image liveness and session close. [The first local session request](../sources/29-session.txt) passed the type check and both checks modes. [The adjacent regression request](../sources/30-previous.txt) passed 82 existing tests in each mode, including the native machine and reader suites. The [application reference](../../../../../../apps/common-lisp/README.md#recovering-from-a-bounded-lisp-heap) documents the public budget and passive session description.

## Constrained execution on the implemented runtime

Two complete hardware requests exercised the source at `c07e5ea`. [Gate r9459](../sources/34-verdict.txt) passed all ten jobs. [Gate r9473](../sources/36-verdict.txt) passed both destination and hard-limit jobs. The [runtime records](../sources/34-hardware-raw.txt) and [transfer records](../sources/36-exits-raw.txt) retain the marks used by the [independent record assessment](../scripts/09-assess.py). The [checked summary](../sources/40-records-local.txt) also records the invocations actually reported by generated code.

### Recoveries with no ordinary capacity available

[The shared driver](../scripts/exercise.mjs) runs the same receiving code for both the original controls and [the constrained trial](../scripts/05-full.mjs). The ordinary limit was 8,148 words in an 8,192-word arena. In the first trial the protected expression requested an empty vector with 8,148 live words. In the second it requested a call to a function taking `&REST` with 8,145 live words. The first pair cost three words. The second could not fit. The third trial evaluated `(car 1)` at 8,148 live words. There was no ordinary capacity to build the original type-error instance.

Each trigger ran with six different recovery choices under both execution engines, both checks settings, both collection schedules and both workers. This gives `3 × 6 × 2 × 2 × 2 × 2 = 288` constrained paths. The 240 selected exits returned the right packet. The 48 deliberately declined cases each preserved their store, completed cleanup and went through the debugger. The first handler mark saw exactly the three-word partial charge for the rest case and no prior charge in the two other cases.

| Recovery choice | Attempts | Additional charged words after refusal |
|---|---:|---:|
| Exact `HANDLER-CASE` | 48 | 29 |
| Parent `SERIOUS-CONDITION` | 48 | 29 |
| Restart with an argument | 48 | 36 |
| Restart crossing a suspended host callback | 48 | 36 |
| Debugger selecting a restart by identity | 48 | 36 |
| Decline with an unhandled diagnostic | 48 | 12 |

The largest additional charge was 36 of 44 protected words. The largest total including construction before the refusal was 39. These counts differ from a sampled live set. The ordinary schedule reached a sampled maximum of 8,168 words. Collecting on every allocation and at every mark reduced the maximum to 8,162. The released fixed state ranged from 3,410 to 3,413 words. Each of the eight native profiles reported 999 actual invocations during the 18 constrained calls. The fixture confirms that the prepared instance, callback transfer, protected cleanup and receiving closure can survive collection.

### A precise exit boundary and hard exhaustion

[The second Lisp fixture](../scripts/07-exits.lisp) performs a block selection, a catch, a tagbody exit and a further block selection in one drive. The [host driver](../scripts/07-exits.mjs) drops and collects the old padding, then fills ordinary capacity inside the next protected expression. The final block selection verifies rearming after a `GO`. The ordinary test file separately uses two successive handler cases in a single `PROGN`.

The failure control fills **all** 8,192 words during a handler. A second control drops the padding and executes a local throw inside protected cleanup before filling all 8,192 words there. Although that cleanup temporarily has enough space for two allowances, the local catch does not complete the original transfer. Any rearm at that catch would incorrectly refuse the request for the final pad.

In both cases the next empty vector reached the hard diagnostic. A nonallocating counter in cleanup and an independent submission checked that each attempt completed one store, one signal visit and one cleanup. The sixteen profiles produced 96 completed transfers and 32 hard failures across 128 attempts. A succeeding independent call followed each hard failure. The real program can still exhaust its measured allowance. This result bounds the response to that exhaustion and verifies that the runtime does not recurse into another storage delivery.

### Results against earlier source programs

- The [successor harness](../scripts/06-historical.mjs) imports the unmodified CL-018 budget and preflight Lisp programs. All eight worker profiles observed `(:TOP 2 1 (:INSIDE 2))` and one debugger visit after the decline, followed by `(:TOP 3 1 (:INSIDE 3))` on success. The preflight then raised the count to two. The earlier source diagnostic still reports `92-budget.lisp:339: heap word limit exceeded` for the declined allocation.
- The corrected [literal driver](../scripts/04-reader.mjs) returned `STORAGE-CONDITION` for the valid 46-word integer in all eight profiles and `READER-ERROR` for `#xQ`. A subsequent unpadded read returned the exact integer. To see the original `READER-ERROR` expectation for the valid literal, use `04-reader.mjs` at `828c0e1`.
- The demand controls still produced the original 44-word maximum. The result is a bound for the specified paths. It does not give an arbitrary handler enough space to compile a new program or grow an unbounded sequence.

### Reproduce the post-change results

In a tmux session at the repository root, use the recorded revision and its installed workspace links. The first request checks the program. The second reads this ticket's immutable worker records. A new run needs its own evidence files before the record reader can assess it.

```sh
ticket=ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure
gate=ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate
(
  set -e
  npm run -s gate -- link "$ticket/gate/70-pressure.ts" "$ticket/gate/74-records.ts"
  trap 'npm run -s gate -- unlink 70-pressure.local.ts 74-records.local.ts' EXIT
  "$gate" test --base 8df03f6 --no-supersede \
    --suites cl/storage-probe,cl/storage-demand,cl/storage-full,cl/storage-literal,cl/storage-historical,cl/storage-exits
  npm run -s gate -- test --here --base 8df03f6 --no-supersede --suites cl/storage-records
)
```

## Measure ordinary allocation cost separately from recovery demand

The allocator now checks a reservation when it makes an object. A bounded drive also installs and releases that reservation. Neither cost is visible in the number of words consumed. A controlled timing on uu should separate the branch added to ordinary unbounded execution from the cost of enabling the bounded service. Keep the existing application's source entry points and the scheduler's `tools/bench/uu.sh` path.

### Paired ordinary workloads

Use four configurations in isolated Node processes. The first two use the source graph at `8df03f6` with either no explicit limit or a finite cap. The second two use `c07e5ea` with the same respective budget choices. A private working copy of the application source in each process avoids module cache sharing. Apply only the reverse source patch to the baseline copy and verify the resulting package and source inventory against a digest made from the original Git revision. Both use the same workspace packages. The temporary version comparison is not a second runtime shipped to users.

A single timing request can then execute all four cases on one reserved worker. Two independent requests would add processor, load and clock differences to a relatively small expected effect. A single process that toggles modes would conflate the two configurations' JavaScript optimization histories. Use separate processes in balanced order.

```text
A    existing unlimited       B    existing finite limit
C    candidate unlimited      D    candidate finite limit

round 1       A       B       D       C
round 2       B       C       A       D
round 3       C       D       B       A
round 4       D       A       C       B
```

Each configuration occupies each order position once, and each ordered adjacent pair occurs once. Four rounds are the smallest complete design for those four positions. Report paired per-round ratios, their median and spread. These paired results are descriptive. The timed script must record the actual tree, source digest, worker version, engine and allocation counts.

Use [the CL-015 arithmetic and list kernels](../../../15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/scripts/47-input.lisp) with the complete octet domain `0…255`. Both return the sum `256 × 255 / 2 = 32,640`. The list kernel allocates 256 pairs, reverses the list and reduces it. The arithmetic kernel controls for a loop without the list. A separate host-to-Lisp case calls the ordinary `CONS` primitive once for each of the same 256 inputs and reads the result. It exercises the outer-drive cost directly. It has no generated Lisp body, so it belongs in one host series. The two Lisp kernels run on both VM and native and must prove that the latter entered emitted code.

Choose an ample finite budget from the capacity occupied in the pilot. Use an additional ordinary arena growth step to separate the active guard from cap-induced collection. Report collections and successful word charges for each batch. Run first use separately, warm at the same count used for measurement, then measure fresh work. Adopt [the CL-017 calibration criterion](../../../15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/39h-runs.py) of at least 100 ms per pilot batch so one millisecond of scheduling noise is at most one percent of that interval. Use a common count across all four variants for each workload and backend. Keep the raw durations of the measured batches even if a faster run later falls below the pilot target.

Read the ratios in this order.

- `D / C` compares the bounded candidate with the ordinary candidate in the same revision.
- `C / A` estimates the change for an unlimited caller from the previous compiler to this one.
- `D / B` estimates the revision change for an explicitly bounded caller.
- `B / A` shows the previous implementation's own response to setting a limit.

Qualify the staging mechanism through a minimal Gate probe before using it. Request distinct Gate items for each version, backend and finite/unlimited choice. The probes execute the exact checksum and counter paths without recording timings. The timed command alone is submitted through `tools/bench/uu.sh` after the fingerprints are verified. Keep caveats such as abnormal worker load, mismatched charge distributions and unstable ratios beside the results. No speed threshold determines correctness.

### Pilot source, private installation and cost model

The [staging probe](../sources/37-stage-local.txt) verified [both manifests](../scripts/08-timing/sources.json) from clean temporary package roots. The [staging code](../scripts/08-timing/sources.py) hashes a sorted inventory of filenames and content digests from the package manifest and source tree. The before and candidate copies each contain 148 files. The baseline is reconstructed by applying a [reviewable reverse patch](../scripts/08-timing/before.patch) to a private copy of the candidate application. A fresh Node process resolves the public package name inside the selected root. The probe also verifies the selected file's real path and the presence or absence of the new field in each revision. No installed app files are modified.

The pilot observed an 8,192-word arena and at most 3,549 live words after collection. An ordinary 256-pair list adds 768 words. Their sum, 4,317, exceeds half the pilot arena. [The allocator's ordinary growth rule](../../../../../../apps/common-lisp/src/world/heap.ts) may double the capacity when a triggered collection leaves more than half of the arena occupied. Use that next 16,384-word capacity from the beginning in all four configurations. Position the finite maximum another ordinary growth step away at 32,768. The worker checks that capacity is unchanged and that each list or direct-primitive repetition charged 768 words for 256 allocations. The arithmetic control should charge zero.

The [worker](../scripts/08-timing/worker.mjs) obtains the call count, actual native invocations, allocations, cumulative charges and collection count immediately around each batch. The [coordinator](../scripts/08-timing/runner.py) runs each variant in a separate process, including pilot calibration. The host case is included only in the VM worker because invoking `CONS` directly has no generated caller. Its reported per-call time includes the API, argument preparation, dispatch, allocation, element access and checksum. It does not isolate the cost of a single reservation comparison in compiled machine code.

Each qualified combination has a SHA-256 fingerprint over the driver and measurement inputs, the shared Lisp fixture, the exact source inventory, the budget policy and the backend. The protocol uses the same instrumented worker in an unclocked Gate probe and in the timed process. The qualified inputs include the worker, the coordinator, the private source preparation, the reverse patch, the measurement wrapper, `tools/uu/timed.sh` and the CPU calibration source. The [initial local checks](../sources/38-fingerprints.txt) ran the isolated staging probe and all eight version, budget and backend combinations.

### First result and the effect of warm-up

Gate request [r9501](../sources/39-verdict.txt) executed the staging test and each of the eight checks on uu. The [unclocked workers](../sources/39-workers-raw.txt) produced 60 observations. The [timed request](../sources/41-measure.txt) r9517 used CPU 11 on uu with Node v24.18.0 and checks disabled. Its [scheduler record](../sources/cl19-ordinary-120ed7b.state.txt) reports a clock change from 3,795 to 3,791 MHz and up to 4.1% activity on another CPU of that group. Each of the [390 timing records](../sources/cl19-ordinary-120ed7b.jsonl) had the matching worker fingerprint. [The analysis](../scripts/10-costs.py) verifies the inventory, invocation, checksum, budget and schedule and prints [the complete paired results](../sources/42-costs-local.txt). Use the exact short-batch driver at `120ed7b` to regenerate these observations. The `+` in the timed Gate revision identifies an uncommitted evidence file in the submitted worktree. The worker independently verified both package hashes.

Each row reports the median across four independent process runs. Times are microseconds per call. The sums and lists each include all 256 elements. A direct `CONS` is one primitive application. Report `D / C` as the median of four paired changes. Dividing the two median times can give a different value.

| Short batch | Calls | Collections | A | B | C | D | D / C range and median |
|---|---:|---:|---:|---:|---:|---:|---|
| VM sum | 64 | 0 | 2,219 | 2,213 | 2,173 | 2,273 | −6.36% to +4.90%, median −1.05% |
| VM list | 32 | 1 | 3,726 | 3,573 | 3,654 | 3,660 | −7.27% to +2.81%, median −0.57% |
| Direct `CONS` | 65,536 | 15 | 3.077 | 2.832 | 2.752 | 2.780 | −11.01% to +8.31%, median −0.79% |
| Native sum | 64 | 0 | 2,892 | 2,854 | 3,298 | 2,936 | −15.74% to +8.31%, median −10.18% |
| Native list | 16 | 0 | 9,771 | 9,960 | 10,067 | 10,347 | −12.81% to +12.33%, median +4.79% |

All 80 sampled batches exceeded 100 ms. The checksum, capacity, allocations and collections match within each workload. Yet all twenty paired comparisons, including the baseline and revision comparisons, changed sign across the four rounds. Focusing on the median in isolation would be misleading. There is also strong evidence of movement during a process. Relative to its immediately preceding warm-up, the VM sum sample took a median 0.58–0.59 times as long depending on configuration. Native list took 1.37–1.44 times as long. The data support neither a fixed overhead estimate nor the conclusion that enabling a reservation accelerates ordinary code.

### Repeated-batch design

To test whether the single warm-up hid a different long-running result, repeat the comparison with six equal measured batches after that warm-up. Divide them into two successive windows of three and report the median within each window. Three is the smallest odd sample count for which one unusually short or long batch cannot determine the median. A second window tests the direction of drift. A second full timing using the original single batch would repeat the same short history. Measuring six independent processes per case would also remove the within-process trend we want to estimate.

Keep the four balanced process orders, calibration, counters, capacity and two source graphs. Record all six samples, including any below the pilot target. Qualify all eight worker fingerprints again after altering the loop. Calculate the paired comparisons with the late-window medians, record early-to-late changes and treat the four blocks as the independent units. Six measurements sharing a process do not give six independent process histories. The late window describes this interval of work, with no guarantee that the process has reached a stationary distribution.

### Establish which worker actually ran

The repeated-batch qualification exposed an important distinction between reading a file at execution and naming it in a cached verdict. At this ticket's base, `tools/gate/cache.ts` excludes paths under `ttmp/` from the tree index passed to the fingerprint function. The exact workload files can be present in the execution sandbox while a change to those files is absent from the cache key. Changing the loop in `worker.mjs` alone produced [r9523](../sources/43-verdict.txt) with nine previous passes and zero new executions. Its [worker log](../sources/43-repeat-raw.txt) names the previous jobs and contains a single `sample` per workload. A six-batch qualification must include `sample-1` through `sample-6`. Discard this result for the follow-up.

A task-specific fix uses [the comparison suite's command](../gate/73-compare.ts), which this Gate revision includes in the job definition. Build the following SHA-256 digest over the complete script directory, shared Lisp fixture and timing support files. The names are repository-relative paths encoded as UTF-8 and ordered by their bytes. All the names in this experiment are ASCII.

```text
H = SHA256.initialize()
for name in sorted(files):
    H.update(name, NUL, SHA256(bytes_of(name)))
pin = H.finish()
```

Pass `pin` as an argument to the staging probe, each of the eight worker probes and the timed request. [The worker setup](../scripts/08-timing/sources.py) recomputes it from the files actually received. A mismatch prevents measuring a different workload. The digest binds the job to the script and fixture contents. Within that job, a separate fingerprint still distinguishes the eight specific runtime, engine and budget combinations. A [three-job local check](../sources/44-pin-local.txt) verified that the TypeScript and Python digest procedures agreed. The earlier short-batch evidence was already matched by the full worker fingerprint, so the discovery does not invalidate those records.

The pin changed the outcome of the qualification. [Request r9524](../sources/45-verdict.txt) ran all nine items on uu. The [new logs](../sources/45-repeat-raw.txt) contain 160 records with distinct fingerprints for each of eight workers. There are 20 `first` rows, 20 `warm` rows and 20 in each of the six measured positions. The staging command and all eight executed workers had the same input pin. The unclocked probes use one repetition throughout.

### Repeated workloads and interpretation

The recorded driver revision is `ea0e106`. Its [timing request r9535](../sources/46-measure.txt) ran on CPU 15 on uu and returned [791 records](../sources/cl19-repeat-ea0e106.jsonl). The [scheduler state](../sources/cl19-repeat-ea0e106.state.txt) reports 3,795 MHz before, 3,789 MHz afterward and up to 3.1% activity on another CPU of the same group. Both [record readers](../sources/47-costs.txt) passed. The [late-window results](../sources/47-late-local.txt) give individual per-process ratios and the [short-batch reader](../sources/47-short-local.txt) reproduced the first comparison using the same analysis code.

The following table uses microseconds per call for the median of the last three batches in each process, then the median across four processes. Paired changes are again calculated within each block first. A positive change means the numerator took longer.

| Workload | A | B | C | D | D / C | C / A | D / B | B / A |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| VM sum | 1,795 | 1,732 | 1,853 | 1,714 | −4.74% | +2.30% | −0.97% | −4.34% |
| VM list | 2,493 | 2,452 | 2,542 | 2,524 | −0.52% | −0.62% | +2.62% | −3.01% |
| Host `CONS` | 2.235 | 2.194 | 2.292 | 2.412 | +5.26% | −1.31% | +10.92% | −3.17% |
| Native sum | 2,979 | 2,418 | 2,522 | 2,509 | −0.81% | −5.95% | −1.58% | −8.98% |
| Native list | 4,986 | 4,412 | 3,938 | 4,221 | +3.44% | −8.06% | −4.84% | +0.35% |

The change from short to repeated batches is large enough to affect interpretation. The native list median across all variants and positions moved from 8,551 µs in batch one to 4,046 µs in batch six. The later three-batch median within each process was 0.77–0.81 times its early median across the four configurations. The corresponding VM list ratios were 0.79–0.82. Calibration on earlier calls alone did not predict this behavior. Of 96 batches per workload, 77 VM list and 65 native list measurements fell below the calibration target. The other 288 batches stayed above 100 ms. No sample was discarded.

For the current runtime the paired `D / C` changes crossed zero in each of the five workloads. The VM list changed by −17.18% to +26.28% across the four rounds. The native list changed by −12.10% to +11.87%. The evidence does not isolate a consistent cost of enabling the finite budget for these application kernels. The nonallocating control also moved substantially, and the data do not establish a cause for the within-process changes.

The direct `CONS` case warrants attention. The finite revision comparison `D / B` changed by +3.62%, +18.23%, +22.11% and +1.81%. All four rounds were slower with the new implementation, unlike the shorter comparison. A direct primitive pays for a fresh outer drive for each allocation. This observation gives a reason to isolate that specific workload before drawing a conclusion about per-drive work.

### Isolating the direct primitive

The simplest follow-up would repeat the same four timed processes for `CONS`, each after first running the arithmetic and list workloads. That would leave the effect of the two prior workloads in the host's execution history. Instead, load the same application but enter only the direct primitive workload. Keep the four balanced orders, fixed capacity, finite limit, exact checksums and six measured batches. Run each configuration in its own fresh process and qualify all four new fingerprints independently.

Choose a single count for these direct calls. The shortest batch in the repeated `CONS` series averaged 1.8417 µs per application. A one-millisecond disturbance represents one part in a thousand of a one-second batch, a smaller fraction than the observed +1.81% to +22.11% effect. At that rate a one-second batch requires at least `ceil(1,000,000 / (1.8417 × 256))` repetitions. The next power of two in the existing doubling protocol is 4,096, giving 1,048,576 applications per batch. Record any batch that proves faster. The longer test uses the same application import, test code, timing method and analysis. Its different execution history is an intentional change.

The calculation still estimates the whole public primitive call, including the returned element check. It cannot establish a cost per comparison in `Heap.make`. Compare `D / B`, `D / C` and the two controls in this setting. Report both the earlier observation and this follow-up even if they disagree.

### Measured cost of an isolated call

The isolated measurement ran the exact source pair `8df03f6` and `c07e5ea` from driver `5d26273`. The [four fresh jobs](../sources/49-verdict.txt) in r9693 supplied [32 unclocked records](../sources/49-host-raw.txt). Their common pin was `1225fbe42ef699a9a85497222359b5bcb7c82761b0be11a6d94b656b4b11e6ed`. The [timing request r9698](../sources/50-direct.txt) returned [128 records](../sources/cl19-direct-5d26273.jsonl). The [archived analysis](../sources/51-direct-local.txt) verifies all four fingerprints and the 96 measured batches. Each batch included 1,048,576 successful applications, 3,145,728 words and 245 collections. The [scheduler](../sources/cl19-direct-5d26273.state.txt) used CPU 15 on uu. Its clock changed from 3,796 to 3,791 MHz. No other CPU in the same group exceeded 0.2% activity during the measurement.

| Isolated primitive | A | B | C | D |
|---|---:|---:|---:|---:|
| Early median in µs per call | 1.8793 | 1.8759 | 1.9226 | 2.1514 |
| Late median in µs per call | 1.8650 | 1.8611 | 1.8956 | 2.1322 |
| Paired late / early ratio | 0.9902 | 0.9848 | 0.9917 | 0.9966 |

| Paired comparison | Block 1 | Block 2 | Block 3 | Block 4 | Median |
|---|---:|---:|---:|---:|---:|
| Current limit, D / C | +16.63% | +11.38% | +13.33% | +10.49% | +12.36% |
| Default revision, C / A | +0.51% | +2.48% | −0.59% | +2.65% | +1.50% |
| Finite revision, D / B | +18.58% | +13.66% | +14.28% | +13.66% | +13.97% |
| Original limit, B / A | −1.14% | +0.43% | −1.41% | −0.21% | −0.68% |

All 96 samples exceeded the one-second target. The isolated experiment confirms a penalty for the frequent bounded calls in this workload. Each of the four finite revision differences exceeds the largest absolute difference in either control. That contrast merits a focused change. The data have not identified which CPU instructions or allocations cause the difference. The experiment compares complete calls, including root registration, dispatch, result handling and checking the returned pair. It cannot attribute the penalty to a particular JavaScript operation or extend it to arbitrary Lisp code.

## Experiment with reservation lifetime

### The observed duplication

The original implementation at `c07e5ea` prepares a condition object and its distinguished refusal once per bounded session. `Machine.drive` calls `Heap.reserve` for every fresh outer drive. That method independently constructs a record with limits and phase, a result object and methods for marking delivery and releasing ownership. `Machine` tracks both a configured `storage` field and an active `reservation` field. The heap also retains a reference to the active reservation.

The direct-call workload makes 1,048,576 outer drives per timed batch. The configured word count, refusal identity and hard limit are identical across all of those drives. The phase, selected transfer and heap's active owner have narrower lifetimes. Repeating the construction of the stable fields on every entry is unnecessary. The observed extra cost could instead be due to steps such as the allocator's fast-path predicate. This experiment tests one hypothesis while keeping the predicate and the generated caller unchanged.

### Domain and invariants

The same initialized synchronous `Session` and legal active allocations remain in scope. The session can make repeated calls, enter a Lisp callback synchronously through the host, select nonlocal exits while a cleanup is pending and reach the hard limit. A restored world has its own session, condition classes, marker and allowance. Keep one owner for the fixed configuration and one explicit association between an active heap and the reservation currently installed on it.

- The measured allowance stays at 44 words inside `M`. The prepared Lisp condition remains a separate two-word object retained by `Conditions`. The reservation owns no additional Lisp root.
- A bare heap, idle session, completed drive and heap after session close use only the hard limit. A new outer drive starts armed even if the previous one ended during a delivery.
- Two drives of the same machine reached through a synchronous nested call share the active reservation. The inner call cannot reset or release it. The original machine's `running` flag already identifies this relationship.
- The collector still publishes no incomplete object and protects the same in-flight fields. Neither compaction, typed condition dispatch, image traversal nor rearming logic changes.
- The controlling identity for `delivered()` remains the selected transfer, including through host suspension and nested cleanup. Completion of an arbitrary inner drive is never evidence of recovery.

### Proposed ownership and operation

Keep a small reusable reservation object allocated once when the service prepares a bounded session. Let the heap derive `N` and `M - 2B` once from its immutable maximum. The heap's existing active field becomes a borrowed reference, present only for the outer drive. Keep the actual classed `LispFault` with the condition service and machine. The heap needs only the opaque refusal object. The public `Session` constructor, `HeapOptions`, `call`, `describe`, `close` and image APIs do not change. Replace the internal immediate reservation operation directly. No user-facing option selects the two designs.

```text
bounded Session after bootstrap or restore
    Conditions ─── temporary owner ── prepared Lisp record
    Machine.storage ── typed refusal and reusable reservation
                               │
              outer entry      │      outer finally
                 attach        │         detach
                               ▼
    Heap.active reservation, present only during that drive
```

```text
prepareStorage():
    skip if the session uses the ordinary unlimited budget
    prepare and retain the condition as before
    refusal = the one typed marker
    storage = { refusal, reservation: heap.reservation(B, refusal) }

outer drive:
    reservation.enter()                  # set armed before the first allocation
    try:
        run the same dispatch loop
        when the selected transfer arrives:
            reservation.delivered()
    finally:
        reservation.leave()              # drop heap's active reference
        clear the selected transfer

nested drive:
    use the existing active reservation   # no enter, no leave

close idle session:
    drop the prepared condition owner
    release the machine's storage reference
```

Creation of a reservation must not activate it. On entry preserve the existing refusal to overwrite an active owner. On leave detach only the reservation that owns the association. Another idle reservation prepared against that heap cannot disarm an active operation. A field on the prepared reservation can expose the immutable `words` value to `session.describe()` without retaining a duplicate machine variable. Markers and limits belong to the reservation's configuration. Its phase is relevant only while the heap owns an active reference. An outer entry overwrites the phase before publishing that reference. This permits recovery from a hard failure in the previous call.

`Session.submit` already marks the session active for its synchronous duration and rejects a second independent submission. Internal callbacks and nested operations reuse the live machine. `Session.close` already refuses to run during an active submission. Use those boundaries rather than introducing another reentrancy flag or queue. On shutdown, `Conditions.close` releases its temporary owner and clears the machine's reference. No session state remains attached to an idle heap. Restoration must build its own reservation only after `restoreImage` has installed the destination world.

### Alternatives and how to decide

Keeping the current code is the simplest alternative. It already implements the correct semantics. Its duplicate active reservation field and measured penalty motivate the experiment. Permanently arming the heap at session construction would be shorter, but would also change allocations made by the embedder between calls. Resetting at every nested drive would allow a callback to open a second delivery while the first transfer is suspended. Caching a pool of reservation objects would add an allocation policy for a state that only one outer drive uses. Special-casing `CONS` or changing its host call path would answer a different question.

Retain the revision if it preserves every tested behavior and gives a simpler ownership model or a measured benefit that justifies its complexity. The speed estimate is evidence for a decision, not an automated correctness threshold. Preserve both results when the data are inconclusive. Reassess another implementation only if the remaining cost can be isolated without a separate call path or duplicated root management.

### Implementation and verification sequence

1. Keep the existing pressure and timing evidence at `c07e5ea`. Before changing runtime code, review this addition and publish the updated guide.
2. Replace the internal reservation constructor and change the machine and condition service to use the single configured owner. Add a focused heap test that separates preparation from activation, checks that a second owner cannot take over, leaves during delivery, and enters again at the ordinary limit. Use an existing full-data fixture to verify idle allocations and close after actual session pressure. Check the permanent tests in both toolkit checks modes.
3. Rerun the constrained, literal, historical and transfer probes on both hardware workers with VM and real native execution. Compare the observed charges, invocation counts, hard limits, effects and root lifetimes to the archived evidence. Re-run the ordinary branch checkpoint.
4. Freeze the candidate source and repeat the same direct A/B/C/D workload. Keep A/B at `8df03f6`. Only replace the candidate graph in C/D, its reverse patch and source manifest. Preserve old records and their own inventory. Verify that the timed worker, coordinator, schedule, fixture and wrappers are byte-for-byte the earlier instrumented programs, then qualify all four new fingerprints on uu before measuring. Use `tools/bench/uu.sh` in tmux and the same analysis of early and late medians. Compare within-block effects in each measurement. A subtraction of wall times across different timing requests would confound changes in execution conditions with changes to the runtime.
5. Interpret the results and explain which implementation remains. Keep the unchanged Lisp workload and the negative results in the ticket and article.

### Evidence for the session-owned candidate

The implemented change is `01ccbcf`. [Heap.reservation](../../../../../../apps/common-lisp/src/world/heap.ts) constructs the fixed limits and returns an object with `words`, `enter()`, `delivered()` and `leave()`. [Conditions.prepareStorage](../../../../../../apps/common-lisp/src/world/conditions.ts) gives [the machine](../../../../../../apps/common-lisp/src/world/machine.ts) this reservation with the typed refusal. The machine no longer retains a separate active reservation field. Its existing outer-drive test guards `enter` and `leave`, while `Machine.unwind` still identifies the selected transfer before calling `delivered`. [Session.describe](../../../../../../apps/common-lisp/src/world/session.ts) reads the configured count directly from that reservation. There is no change to `Heap.make`'s allocation decision.

Two additional permanent tests isolate the ownership changes. The [heap test](../../../../../../apps/common-lisp/test/heap.test.ts) fills the entire hard capacity before the first drive. It tries to install a second owner, asks that inactive owner to leave, then proves that the original owner's refusal still applies. It exits during delivery and tries another drive at the same budget. The [session test](../../../../../../apps/common-lisp/test/storage-pressure.test.ts) verifies all remaining words are available to the embedder between submissions. At a debugger stop it attempts to close an active session. The session refuses. Both a Lisp function and a direct primitive reach delivery on subsequent independent calls. The host can still fill all remaining words after closing.

[The first focused run](../sources/52-reservation.txt) passed the typecheck and 19 heap, 8 session and 82 adjacent tests in each checks mode. [Request r9855](../sources/54-verdict.txt) ran 20 fresh Gate items, including the 19 heap and 8 session tests on each worker, six hardware probes on each worker and four new timing qualifications. [The independent archive audit](../sources/57-replay-local.txt) checks the new [full-data](../sources/54-hardware-raw.txt) and [exit](../sources/54-exits-raw.txt) records. Both versions produced 288 bounded cases, 96 successful transfers and 32 controlled hard failures each. Charges after refusal were 29, 36 and 12 words for the same respective classes of exit. Every native profile again recorded 999 entries on the constrained calls and 291 on the exit controls. Sampled peak occupancy was 8,168 words with ordinary collection and 8,162 under stress. The post-release live set again occupied 3,410–3,413 words.

For the comparison, only the revision constant, the generated manifest and the patch changed inside `scripts/08-timing` between `5d26273` and `3960f94`. The [new unclocked records](../sources/54-host-raw.txt) contain four fresh worker fingerprints and all 32 expected observations. The pin is `d501553f78001777e96f2f0df15f362edbd58b97c8fc5b0809dce72e2d6483f7`. The source inventory changed from `e18746995d62…` to `8ee6583727a0…` in C/D. The A/B application digest remained `dab64b6d5377…`. The exact command in the diary compares the actual timing worker, coordinator, wrapper, Lisp fixture and configuration with their earlier Git contents.

### Timing with one reservation per session

[Request r9879](../sources/56-direct.txt) ran the revised direct comparison on CPU 11. The [checked summary](../sources/58-reused-local.txt) confirms that all 128 [measured records](../sources/cl19-direct-3960f94.jsonl) came from the independently qualified input graphs. All 96 timed batches exceeded one second and each performed 1,048,576 calls, charged 3,145,728 words and triggered 245 collections. The [six archive readers](../sources/58-verify.txt) all passed.

The [host record](../sources/cl19-direct-3960f94.state.txt) shows a run time of 286 seconds and clocks of 3,795 and 3,784 MHz at the two endpoints. Other CPUs in the same cache group showed 2.8–9.4% activity. In the earlier direct comparison those figures were 0.1–0.2%. The measured B/A control used the same two baseline sources as before, yet the four changes ranged from −13.99% to +3.83%. Both revised bounded comparisons were positive in every block, with a large spread. An independent repetition of the identical qualified workload and schedule can check the sensitivity to the host conditions. Keep this first measurement in the report and the archive.

| Run | A μs | B μs | C μs | D μs | D/C | C/A | D/B | B/A |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| Per drive, `r9698` | 1.8650 | 1.8611 | 1.8956 | 2.1322 | +12.36% | +1.50% | +13.97% | −0.68% |
| Per session, `r9879` | 2.1750 | 2.0872 | 2.2676 | 2.4343 | +8.55% | +4.20% | +16.98% | −4.04% |
| Per session, `r9881` | 1.8725 | 1.8652 | 1.8889 | 2.1105 | +11.68% | +0.93% | +12.54% | −0.03% |

The time columns give the median of the four late per-call medians. Compute each percentage separately within each block first and then summarize those four percentages by their median. For `r9879` the finite revision changes D/B were +18.18%, +6.51%, +15.78% and +30.61%. The current budget changes D/C were +10.20%, +3.33%, +15.92% and +6.90%. Changes in both other comparisons crossed zero. CPU and wall D/C and D/B agreed to the displayed precision. Such agreement does not eliminate shared cache or memory interference.

[The independent replay r9881](../sources/59-direct.txt) used the same CPU and the same four qualified fingerprints. Its [state file](../sources/cl19-direct-3960f94-replay.state.txt) recorded 0.1–0.2% sibling activity and a duration of 247 seconds, with frequencies 3,796 and 3,789 MHz. The archive reader checked all [128 records](../sources/cl19-direct-3960f94-replay.jsonl) against the original [worker qualification](../sources/54-host-raw.txt) and the same `01ccbcf` application inventory. [All seven readers](../sources/60-verify.txt) passed. The Gate label recorded `8ddf511+` at submission. The independently checked instrumentation revision was still `3960f94`.

The replay's [paired summary](../sources/60-repeat-local.txt) shows much less variation in the baseline control. B/A was −0.03%, ranging from −3.57% to +0.48%. D/C was +11.68% (+7.90% to +14.18%) and D/B was +12.54% (+10.36% to +14.87%). Every measured batch again performed the same work and completed 245 collections. The small numerical movement from +13.97% to +12.54% does not establish a speedup. The intervals here are observed ranges of four blocks. They are not confidence intervals.

Preparing the reservation once removes redundant setup and the machine's independent active field. The simpler ownership is useful in itself. The measured direct penalty persists. Its cause requires another experiment.

## Separating a root source from reservation entry

### What is being varied

A bounded session using `01ccbcf` calls `World.retain` once on its prepared condition. This method registers a function that returns the condition as a temporary collector root. The owner lasts for the session. It never contributes to `Heap.imageLiveness` on its own. A default session lacks this extra root source. All submissions can still register and remove the short-lived sources on which argument construction and active frames depend.

`Heap.roots` adds one reader to the `sources` set and returns a disposer that removes that exact reader. `Machine.call` uses it to protect its function and arguments. `Machine.drive` uses it to protect the frames and dynamic bindings of the outer drive. Host invocation may add a further owner for the active primitive. Each call therefore mutates the same set that contains the long-lived condition owner. Even if two measurements perform the same number of collections, the cost of repeated updates to this set could depend on how many registrations survive each call. The experiment must measure that dependence before assigning a cause to the observed cost.

The scope is a single initialized `Session`, the public `Session.call` path for `CONS`, and an already live `NIL` symbol. Keep both application source graphs, the exact driver schedule and the checked return value. All four configurations have the ordinary unlimited budget. The second member of each pair retains one extra reference to `NIL` from just after session creation through the timed calls. `NIL` is already permanently reachable. The added reference changes the number of root registrations without creating a Lisp object, installing an allowance or calling `reservation.enter()`. The owner is disposed even if the measurement throws. The new experiment has distinct labels, qualification records and an explicit worker fingerprint.

| Group | Application | Extra temporary source |
|---|---|---|
| A | `8df03f6` | None |
| B | `8df03f6` | `world.retain(world.nil)` |
| C | `01ccbcf` | None |
| D | `01ccbcf` | `world.retain(world.nil)` |

Run an unclocked observation first. Wrap the public `Heap.roots` method in a test-only subclass that counts registrations and disposals while delegating to the original implementation. Measure the number live at idle, the per-call additions, peak simultaneous registrations, balance on return and balance after close. Check the same lifecycle under an exceptional primitive call. Compare the unchanged default session against the additional inert source and a genuinely bounded session. A different active source count during a timed loop would need to be explained separately. The timed driver uses the original uninstrumented heap.

This is a second experiment. The B/A and D/C ratios now estimate the effect of the additional source in each application version. They no longer compare two budgets. Start from the same 256 inputs, 4,096 repetitions and four orders used for the preceding direct-call measurements. Check all worker digests and records with Gate. Trace the Lisp allocations, collections, initial live counts, checksum and clock state. Every group must show the ordinary unbounded session behavior. A consistent effect without any additional Lisp objects from the inert source would isolate a sensitivity to the extra root registration. It would say nothing specific about an engine's private table layout, hash policy, or garbage collector.

### Which change this would justify

Keeping the independent `World.retain` is the simplest alternative if the additional source has no measurable effect. If it explains the remaining cost, an existing session owner covers the required lifetime. `KernelSession` registers its result reader before completing initialization and detaches it at close. A result is replaced frequently. The reader itself spans the whole session and has the same runtime-only reachability needed for the prepared condition.

One option would be copying a reference into every returned packet. That would expose an implementation detail in returned values and allocate on every call. Another would be tracking a second set or stack of reserved roots in the heap. The existing temporary owner can enumerate both values, and it runs only when the collector scans roots. There is no need for a second collection mechanism. Keep each call's actual arguments and active frames independently rooted for their present dynamic lifetimes.

```text
prepareStorage after library initialization or restore:
    if bounded:
        condition = allocate a slotless instance in the final world
        machine.storage = { condition, refusal, reservation }

session's existing temporary reader:
    if storage exists:
        enumerate storage.condition
    enumerate each value of the current result packet

delivery:
    if problem is this session's refusal:
        use machine.storage.condition

close at idle:
    invalidate new submissions and clear the result
    try to release host resources and streams
    finally:
        detach the session reader
        drop the storage record and onFault callback
```

The allocation and the assignment of the storage record must have no intervening Lisp allocation. A session cannot be closed during an active submission. Suspended callbacks, the evaluator's nested result replacement and ordinary result clearing all leave the session reader active. Saving uses persistent world roots and therefore includes a prepared condition only if program state retains it. The destination initializes a new slotless record after it has installed the image. Test both identity and liveness of the saved record, the continued survival of the new one after application references are removed and its eventual collection after close.

Before attempting that production change, check the additional-source probe, review the observed effect and publish the updated design. Repeat all focused, hardware and checkpoint checks on an accepted revision. Restore the original budget comparison for the final direct measurement and requalify its independently hashed workers. Preserve all preceding observations.

### Unclocked source counts

The first [local observation](../sources/61-owners-local.txt) confirmed that the public `Heap.roots` method sees both the long-lived registration and the short-lived ones. The [refined probe](../scripts/11-owners.mjs) compares live words before and after the inert addition in the same session. The default random-state seed can occupy different numbers of words in two new worlds. Requiring identical absolute live counts across separate startup runs would therefore be inappropriate. Both runs passed with checks off and on using [the ticket suite](../gate/77-owners.ts).

| Configuration at `01ccbcf` | Idle sources | During `CONS` | During invalid `CAR` | After close |
|---|---:|---:|---:|---:|
| Unlimited | 6 | 8 | 11 | 3 |
| Unlimited with one inert owner | 7 | 9 | 12 | 3 |
| Bounded | 7 | 9 | 12 | 3 |

These are [observations](../sources/61-refined-local.txt) on the default startup image. The failed `CAR` call means `(car 1)` with no handler. Its temporary registrations all release, as do those of `CONS`. Each session returns to its previous count after both calls, and all worlds retain the same three readers after final shutdown. Adding the inert source costs zero Lisp words within the measured session. A bounded session additionally contains its own prepared condition.

[Gate request r9885](../sources/62-verify.txt) ran the counting probe on both architectures, with checks off and on. [All four observations](../sources/62-owners-raw.txt) agreed on the source counts in the table. The four x64 timing [qualification logs](../sources/62-host-raw.txt) produced 32 rows with four distinct fingerprints under the new script pin `53a6df626add4378baa9b2792b3c1356d26ddb91b62ad5838d208c847e636d76`. All 32 rows had the default unlimited ceiling and all 16 candidate rows reported zero protected words. The driver revision is `624a799`. The Git difference in `worker.mjs` changes only configuration, inert registration, the associated startup check and release. The measured loop is identical.

### The exact end of the temporary owner's lifetime

The proposed change has one subtle shutdown dependency. [KernelSession.close](../../../../../../apps/common-lisp/src/world/session.ts) currently detaches the result reader, invalidates the active session and clears its packet before calling [Platform.close](../../../../../../apps/common-lisp/src/world/platform.ts) and [Streams.dispose](../../../../../../apps/common-lisp/src/world/streams.ts). An independent condition owner is still present until `Conditions.close` in the outer `finally`. [HostCalls.close](../../../../../../apps/common-lisp/src/world/host-call.ts) invokes user-supplied disposers synchronously. Those disposers can run the collector or throw.

If the measured evidence supports consolidation, preserve the same lifetime for both objects. Invalidate public submissions immediately by moving the current release callback into a local variable and clearing its field on the session. Clear the result before running any host disposer. Keep the single reader alive until the existing `finally`, where it is detached immediately before `Conditions.close`. This preserves the condition through a collection in the disposer even when that callback throws. A new lifetime flag or finalizer is unnecessary.

The [shutdown probe](../scripts/12-dispose.mjs) first obtains a delivered condition as an ordinary return value. A second call replaces that result with an owned host resource. No persistent Lisp path references the condition. During shutdown its disposer checks that a new submission is refused, collects, checks that the old condition is still alive but unreachable from the image roots, and throws a known diagnostic. The probe verifies the same diagnostic reaches the host, the disposer executes exactly once and collecting again after close reclaims the condition. This exercises a release path that would be silently changed by simply appending the condition to today's result reader.

[The first local run](../sources/62-close-local.txt) and [r9892](../sources/62-close-verdict.txt) passed. The [hardware rows](../sources/62-close-raw.txt) cover a fresh and restored world on each architecture in each checks mode. All eight visits to the disposer preserved the runtime condition until its proper release. A recording of how many words were live is included for inspection. Each check is about the actual object and its owners rather than the total live size of unrelated state.

### Measuring the extra source on its own

[Timed request r9895](../sources/63-inert.txt) took 251 seconds on CPU 15 of uu. The [recorded state](../sources/cl19-inert-624a799.state.txt) shows 0.1–0.3% activity on other CPUs in that group and frequencies of 3,794 and 3,791 MHz at the endpoints. All 128 [observations](../sources/cl19-inert-624a799.jsonl) matched the source inventories and worker fingerprints. The [independent reader](../sources/64-inert-local.txt) checked all 96 timed batches, each with 1,048,576 calls, 3,145,728 charged words and 245 collections. [All eight archive checks passed](../sources/64-verify.txt).

| Source revision, no ceiling active | Ordinary μs | With retained NIL μs | Four paired differences | Paired median |
|---|---:|---:|---|---:|
| `8df03f6`, B/A | 1.8581 | 2.0699 | +10.66%, +11.07%, +10.13%, +12.89% | +10.87% |
| `01ccbcf`, D/C | 1.8727 | 2.0936 | +11.64%, +8.21%, +10.50%, +12.21% | +11.07% |

The revision effects at constant registration counts were +1.50% for C/A and +1.38% for D/B. Those are a separate comparison. Each of the eight primary pairs slowed down with only an extra `NIL` owner. The earlier code at `8df03f6` has no prepared condition, no reservation logic and no `STORAGE-CONDITION` path in `Heap.make`. Yet it exhibited almost the same effect. The additional registration is sufficient to explain most of the observed penalty on this workload. The evidence does not identify an internal mechanism in V8, or establish the same effect on longer computations.

This positive control justifies testing the design above. Use the standard session root reader for the prepared condition and its current packet while preserving each value's lifetime. Keep the existing public API, marker, 44-word budget, collection decisions and transfers. Restore the original budget comparison before measuring this candidate.

### Reproduce the owner and shutdown probes

Run this on the exact source revision to examine. The unclocked instrumentation lives entirely under `scripts/`. In particular, it does not override the heap implementation of the timer. The [checked local invocation](../sources/64-owners-before.txt) below uses the current architecture with checks off and on. For both workers use the same request without `--here`.

```sh
ticket=ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure
(
  set -e
  npm run -s gate -- link "$ticket/gate/77-owners.ts"
  trap 'npm run -s gate -- unlink 77-owners.local.ts' EXIT
  npm run -s gate -- test --here --base 8df03f6 --no-supersede \
    --suites cl/storage-owners,cl/storage-dispose
)
```

The registration probe reports the idle count and the increment while an operation is active. Sum those two numbers for the peak. Its failed primitive path must return to the idle number. To see the effect of one additional independent owner before consolidation, use a tree at `a75b075`. In that tree `01ccbcf` supplies the production source and the ticket contains both tests.

### Implementing the single reader

Revision `6d2adb3` stores the condition, refusal marker and reservation in [Machine.storage](../../../../../../apps/common-lisp/src/world/machine.ts). [Conditions.prepareStorage](../../../../../../apps/common-lisp/src/world/conditions.ts) allocates the slotless instance and publishes that record without another Lisp allocation in between. The condition service no longer keeps its own `World.retain` handle. The delivery branch reads `storage.condition` only when the incoming fault has exactly the associated identity. The ordinary constructor and its temporary scope are unchanged.

The [session](../../../../../../apps/common-lisp/src/world/session.ts) already owned a temporary root reader for the current packet. The reader is registered before bootstrap or restoration begins. When the collector invokes it, a bounded session includes the current prepared condition in addition to the result. Until the storage record exists and in all ordinary unlimited sessions, it returns the result directly. It never changes the caller’s packet. The revision therefore introduces no per-call copying for this purpose. The existing release function is captured locally when shutdown begins, and detached in the original `finally` immediately before condition teardown.

```text
                 persistent world state                session reader
                          │                            /            \
                 symbols, globals, ...         current packet       storage.condition
                          │                              \         /
                          ▼                               ▼       ▼
                   image traversal                   live collector
                          │                               ▲
                          └───────── also traced ──────────┘
```

The [focused test request](../sources/65-focused.txt) passed the Common Lisp typecheck, 19 heap tests, 9 pressure tests and 82 adjacent regressions per checks mode. A new permanent test verifies exception identity and condition lifetime inside a collecting host disposer. The local [owner trace](../sources/65-owners-local.txt) and [shutdown trace](../sources/65-close-local.txt) also passed. [Gate request r9903](../sources/66-verdict.txt) ran all 24 items afresh. Across both architectures and checks modes, [the independently instrumented readers](../sources/66-owners-raw.txt) now show six idle registrations for a bounded session, eight for direct `CONS` and eleven for the failure path. The intentionally added `NIL` owner continues to give seven, nine and twelve. All eight disposal traces preserve the condition during the disposer and release it after close.

The [full-data observations](../sources/66-hardware-raw.txt) and [exit records](../sources/66-exits-raw.txt) passed the [same independent assessment](../sources/67-constrained-local.txt) as the earlier implementations. The [three archive readers](../sources/67-assess.txt) each covered 192 control and demand rows for the twelve calibration paths, 288 near-full attempts, 96 completed transfers and 32 hard failures. Each native profile recorded 999 generated invocations in the near-full trial and 291 in the separate transfer trial. The charged costs after the refusal remained 29 words for the exact and parent clauses, 36 for restart, callback and debugger and 12 for the decline. Peak samples remained at 8,168 words with ordinary collection and 8,162 under stress.

For the final comparison, `3a2c81b` reinstates the exact original budget groups. The timing worker, runner, probe program, shell wrappers, Lisp fixture and timing configuration match `5d26273`. The only changes in `scripts/08-timing` from the original direct test are the candidate revision constant, reverse patch and source manifest. The [new manifest](../sources/53-6d2adb3.json) has application digest `4c024272616b…` for C/D. A/B retain `dab64b6d5377…`. All four [qualification workers](../sources/66-host-raw.txt) verified the new script pin `19593408fae3a6b844805e5018b6eae580732ac3a6f8bc63e757281690d9b646`. Only D had a positive protected allowance, exactly 44.

### The first bounded measurement with the shared reader

[Gate r9933](../sources/67-direct.txt) used the consolidated application and the original budget controls. The [timing log](../sources/68-timing-log.txt) shows sustained activity on CPU 15's cache group through the wrapper's two-minute wait. CPU 31, its second hardware thread, was fully occupied in the last three startup checks. The wrapper then proceeded with the timed job. During the actual 323-second measurement the [state file](../sources/cl19-direct-3a2c81b.state.txt) reports 6.8–9.7% activity on the other logical processors in that group. CPU 15 measured 3,690 MHz before and 3,786 MHz after the run. [The host snapshot](../sources/67-hosts.txt) gives the simultaneous load, including work from other Common Lisp qualification branches.

The result is a valid workload execution. [All ten archive readers](../sources/68-verify.txt) passed. Its [128 recorded rows](../sources/cl19-direct-3a2c81b.jsonl) matched all four qualified fingerprints, the four orders and all phases. The [analysis](../sources/68-cost-local.txt) reports 245 collections and 3,145,728 words in every one of the 96 timed batches. Each batch again lasted more than one second. A/B/C/D took 2.4095, 2.4919, 2.4132 and 2.2712 μs per call at the respective late medians.

| Comparison | Four paired changes | Median |
|---|---|---:|
| Budget on the consolidated implementation, D/C | −10.16%, −7.60%, −10.84%, +1.85% | −8.88% |
| Default revision change, C/A | +10.43%, −1.40%, +12.03%, −4.30% | +4.52% |
| Finite revision change, D/B | −3.34%, −13.48%, −4.51%, −3.97% | −4.24% |
| Original budget control, B/A | +2.65%, +5.30%, +4.60%, +1.51% | +3.62% |

The positive direct-call penalty observed in the earlier bounded measurements did not recur. The earlier B/A control centered near zero when other activity was low. Here B/A was positive in every block and C/A varied by more than sixteen percentage points. A general speedup claim would require much stronger evidence. The appropriate follow-up is one independent repetition of the same workload with fewer concurrent jobs on the host. Preserve both observations and apply the same summaries.

### Repetition with an idle processor group and the final decision

[The first placement check](../sources/69-before.txt) still showed the two four-worker test requests and six long-running applications on uu. [A second check](../sources/69-before2.txt) showed only the six long-running jobs. The [repetition r10176](../sources/69-direct.txt) used CPU 15 again. Those six applications were present at both endpoints. The [processor record](../sources/cl19-direct-3a2c81b-replay.state.txt) reports 0.1–0.3% activity on the other logical processors in the same group and 3,794 and 3,788 MHz at its endpoints. The timed interval was 252 seconds.

The [recorded workload](../sources/cl19-direct-3a2c81b-replay.jsonl) contains the same 128 rows by schedule, four worker digests, two application inventories and Node v24.18.0 as r9933. Gate recorded the submitting revision as `24c40bc+`. No timing input or application source had changed from `3a2c81b`. [All eleven archival analyses](../sources/70-verify.txt) passed. The [paired summary](../sources/70-final-local.txt) again verified exactly 1,048,576 direct calls, 3,145,728 charged words and 245 collections in each of 96 timed batches. Every timed batch lasted more than one second.

| Control | A | B | C | D |
|---|---:|---:|---:|---:|
| Late elapsed μs per call | 1.9903 | 1.9497 | 1.9638 | 1.9739 |
| Late CPU μs per call | 1.9901 | 1.9495 | 1.9635 | 1.9736 |
| Early elapsed μs per call | 1.9651 | 1.9725 | 1.9840 | 1.9890 |

| Comparison | Four paired changes | Paired median |
|---|---|---:|
| Budget on consolidated implementation, D/C | +0.21%, +1.14%, −1.87%, +4.17% | +0.67% |
| Default revision change, C/A | −1.38%, −5.44%, +3.15%, −4.46% | −2.92% |
| Finite revision change, D/B | +1.13%, +1.58%, +0.26%, +1.35% | +1.24% |
| Original budget control, B/A | −2.27%, −5.85%, +0.95%, −1.81% | −2.04% |

**Keep the implementation at `6d2adb3`.** The design has one reusable reservation per bounded session and one temporary session reader for the condition and packet. It preserves the measured allowance and all tested lifetimes. Across the three lower-activity direct comparisons, the paired finite revision change D/B was +13.97% with setup on each drive, +12.54% with a reusable reservation and +1.24% after sharing the root reader. All four final D/B changes remain positive. The final comparison within `6d2adb3` between finite and default budgets had mixed signs. The data support a substantial reduction in the observed penalty for these host calls. They provide no assurance of zero cost, no general application speedup and no independent estimate of the effect on other JavaScript engines. The controlled `NIL` registration experiment explains why simply moving reservation construction earlier was insufficient.

A new root registry, specialized single-primitive call path or different collector would complicate ownership and require separate evidence. None is needed to keep the actual bounded execution envelope and remove the extra registration. The direct timing is sensitive to the set of owners installed in a session. Long-running application kernels should be measured with their own profiles and real workloads.

## Reproduce the comparisons

The following analysis runs on the evidence committed with this ticket. It does not run a timer or need new worker reservations. Use tmux from the repository root. The two configuration links select only the evidence readers.

```sh
ticket=ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure
(
  set -e
  npm run -s gate -- link "$ticket/gate/74-records.ts" "$ticket/gate/75-costs.ts"
  trap 'npm run -s gate -- unlink 74-records.local.ts 75-costs.local.ts' EXIT
  npm run -s gate -- test --here --base 8df03f6 --no-supersede \
    --suites cl/storage-records,cl/storage-replay,cl/storage-constrained,cl/storage-costs,cl/storage-late,cl/storage-direct,cl/storage-reused,cl/storage-repeat,cl/storage-inert,cl/storage-session-cost,cl/storage-final
)
```

Each distinct driver has a recorded instrumentation revision. An exact repetition uses the same driver. To rerun one of them, prepare a private worktree containing the exact revision and its workspace dependencies. Use the corresponding configuration in the table. The comparison checks the public application's source graph against the baseline `8df03f6` and the specified candidate manifest. The first three use [the original candidate](../sources/53-c07e5ea.json). The next two use [the lifetime change](../sources/53-01ccbcf.json). The last uses [the consolidated owner](../sources/53-6d2adb3.json). Running it on a newer application revision would change the question.

| Measurement | Driver revision | Gate file | Profiles |
|---|---|---|---|
| Short | `120ed7b` | `73-compare.ts` | Staging and `a` through `d` on `vm` and `native` |
| Repeated | `ea0e106` | `73-compare.ts` | Staging and `a` through `d` on `vm` and `native` |
| Direct, per-drive setup | `5d26273` | `76-host.ts` | `a` through `d` on `host` only |
| Direct, session setup and repetition | `3960f94` | `76-host.ts` | `a` through `d` on `host` only |
| Direct, inert owner | `624a799` | `76-host.ts` | `a` through `d` on `host` with no finite budget |
| Direct, combined owner and repetition | `3a2c81b` | `76-host.ts` | `a` through `d` on `host` with the original budget groups |

The direct-call measurements use the selection below. The preceding comparisons use the staging suite `cl/storage-stage` plus the eight corresponding `cl/storage-check-<variant>-<profile>` suites. Use a fresh timing label and output directory so an independent repetition keeps the archived files intact.

```sh
ticket=ttmp/2026/12/16/CTK-CL-019--recoverable-common-lisp-heap-pressure
(
  set -e
  npm run -s gate -- link "$ticket/gate/76-host.ts"
  trap 'npm run -s gate -- unlink 76-host.local.ts' EXIT
  npm run -s gate -- test --base 8df03f6 --no-supersede \
    --suites cl/storage-check-a-host,cl/storage-check-b-host,cl/storage-check-c-host,cl/storage-check-d-host
)
```

Retrieve the four job logs with `npm run -s gate -- log REQUEST cl/storage-check-a-host@x64 --tail 25` and the other three letters. Verify the distinct worker fingerprints, complete per-worker phases and script pin. The exact remote commands and log capture paths used here are in the implementation diary. For a new measurement, link the same configuration and submit the timing through the repository wrapper. The wrapper owns CPU placement and copies the result and scheduler records.

```sh
(
  set -e
  npm run -s gate -- link "$ticket/gate/76-host.ts"
  trap 'npm run -s gate -- unlink 76-host.local.ts' EXIT
  OUT="$PWD/$ticket/sources" tools/bench/uu.sh cl19-direct-replication
)
```

To compare the new records, point the matching entry in `gate/75-costs.ts` at the new logs and timing file, then run the archival check from this section. Preserve the measured label as the JSONL basename because the reader verifies it on every line. Scripts `08-timing/sources.py` and `08-timing/runner.py` are the relevant inventory and scheduling implementations. The latter is only invoked through Gate.

## Integrated production checkpoint

The production branch at `c07e5ea` passed [r9296](../sources/31-verdict.txt) with 366 of 366 items freshly run on tree `577ed8df21643a97`. Both x64 and arm64 ran 807 Common Lisp tests with checks off and 807 with checks on. Workbench reported 56 tests per mode on x64. Both x64 typechecks passed. The [request](../sources/31-checkpoint.txt) records the scheduler code revision warning. These numbers describe the configured checkpoint, which does not run every optional conformance program. The separate worker and workload probes complement that verdict.

The session-owned implementation at `01ccbcf` passed [r9842](../sources/53-verdict.txt) with all 366 items freshly run on tree `e1355600351a5f5b`. Each architecture ran 809 Common Lisp tests in each checks mode. Workbench again reported 56 per mode and both typechecks passed. The [submitted request](../sources/53-checkpoint.txt) records the same scheduler warning. Gate reported deployed scheduler `b24aba9e4bbc` and checkout `f00d4eacdefd`.

The consolidated session at `6d2adb3` passed [r9897](../sources/65-verdict.txt) with **366 of 366 fresh items** on tree `ce0c90ad29fe33cb`. Both x64 and arm64 passed 810 Common Lisp tests with checks off and 810 with checks on. Workbench passed 56 tests in each mode on x64. Both x64 typechecks passed. The [submission record](../sources/65-checkpoint.txt) includes the deployed-scheduler warning described above.
