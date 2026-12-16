---
Title: Recoverable Common Lisp heap pressure
Ticket: CTK-CL-019
Status: complete
Topics:
    - frontend
    - testing
DocType: index
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Deliver a bounded Lisp storage condition from a refused arena reservation in the active machine.
LastUpdated: 2026-12-16T05:37:36.130519021-05:00
WhatFor: Support recovery with a finite hard word cap and an independently measured emergency allowance.
WhenToUse: When changing Lisp allocation, roots, invocation, transfer, condition dispatch or image initialization.
---

# Recoverable Common Lisp heap pressure

A size check can already signal a Lisp `STORAGE-CONDITION`. At the CTK-CL-018 release snapshot, an allocation that exceeded `HeapOptions.maxWords` instead raised a host diagnostic before any Lisp condition handler ran. A protected cleanup succeeded in that experiment because the failed array was much larger than the available space. A nearly full live heap raises a second question. How can the runtime deliver a condition and unwind when the recovery path itself allocates?

This ticket covers a finite, explicitly configured heap attached to a live Common Lisp session. Keep the existing condition and control machinery, protect the stated hard limit and measure how much space representative recovery paths consume. A failed operating system allocation and a compiler bootstrap with no running Lisp machine need different treatment.

- [Analysis, design and implementation guide](design-doc/01-bounded-allocation-condition-delivery-and-recovery-in-the-common-lisp-runtime.md)
- [Implementation diary](log/01-heap-pressure-and-recovery-implementation-diary.md)
- [Task list](tasks.md) and [change history](changelog.md)
- [Earlier pressure and recovery evidence](../../15/CTK-CL-018--common-lisp-release-qualification/reference/90-sustained-execution-ownership-and-fault-recovery.md)

All experiments belong under `scripts/`, Gate definitions under `gate/` and observations under `sources/`. The working branch is `ctk-cl/019-storage` at base `8df03f6`.

## Results at the verified implementation

The [application guide](../../../../../apps/common-lisp/README.md#recovering-from-a-bounded-lisp-heap) shows how to specify a finite `HeapOptions.maxWords` and inspect `session.describe().recoveryWords`. A bounded `Session` protects 44 Lisp words within its hard limit while executing Lisp and owns a two-word condition record. Ordinary allocation failures can now signal a `STORAGE-CONDITION` while the current Lisp handlers and dynamic bindings are still available. A host memory failure, bootstrapping without a running Lisp machine and arbitrary recovery code that consumes the allowance remain outside that guarantee.

- Production `c07e5ea` implemented delivery through the live machine. Its [hardware audit](sources/40-records-local.txt) covers 288 near-full attempts, 96 successful transfers and 32 deliberate hard failures. Its [checkpoint](sources/31-verdict.txt) passed 366 fresh items, including 807 Common Lisp tests per mode and architecture.
- Production `01ccbcf` prepares the reservation once per session and activates it only around the outer drive. The [repeat audit](sources/57-replay-local.txt) preserved the same observed behavior on both workers, using the VM and generated code, both toolkit checks modes and two collection schedules. The [checkpoint](sources/53-verdict.txt) passed all 366 fresh items with 809 Common Lisp tests per mode and architecture.

- Production `6d2adb3` shares one temporary root reader between the current result and the prepared condition. [Gate r9903](sources/66-verdict.txt) ran 20 correctness checks split across the two workers and four instrument qualifications on x64. The [final checkpoint](sources/65-verdict.txt) ran all 366 items afresh, including 810 Common Lisp tests per architecture and mode. The [archive review](sources/67-constrained-local.txt) confirms the same pressure, transfer, collection and native invocation counts.

## Performance studies

- The [short](sources/42-costs-local.txt) and [repeated](sources/47-late-local.txt) comparisons showed mixed directions for all five bounded versus unlimited workloads. This includes both arithmetic and allocation kernels on both engines.
- [Longer direct calls](sources/51-direct-local.txt) isolated a +13.97% paired median cost for a host call to `CONS` under a finite budget relative to the previous revision. Reusing the reservation removed duplicate setup. The measured cost remained in [the first measurement](sources/58-reused-local.txt) and [a quiet replay](sources/60-repeat-local.txt), where the finite revision change was +12.54%.
- [Retaining only an existing NIL](sources/64-inert-local.txt) increased the cost of a direct `CONS` call in default sessions by a paired median of 10.87% on `8df03f6` and 11.07% on `01ccbcf`.
- The [root-source experiment](design-doc/01-bounded-allocation-condition-delivery-and-recovery-in-the-common-lisp-runtime.md#separating-a-root-source-from-reservation-entry) separates reservation entry from a second change in the bounded session. Retaining one already-live `NIL` changes the number of registrations competing with per-call owners, without allocating Lisp data.
- The [first consolidated comparison](sources/68-cost-local.txt) gave −4.24% at a fixed finite budget, with [substantial activity on the other cores](sources/cl19-direct-3a2c81b.state.txt). This is insufficient evidence for a general speedup.
- The [low-activity repetition](sources/70-final-local.txt) measured a +1.24% finite revision change (+0.26% to +1.58%) and a +0.67% paired median for enabling the limit on `6d2adb3` (−1.87% to +4.17%). Keep the single session reader. The result supports a much smaller direct-call penalty with a residual cost in this run. [All eleven archival checks](sources/70-verify.txt) passed.
- The [reproduction guide](design-doc/01-bounded-allocation-condition-delivery-and-recovery-in-the-common-lisp-runtime.md#reproduce-the-comparisons) identifies each source revision and its matching historical data.

## Publication

[Recovering from allocation failure in Common Lisp](https://github.com/go-go-golems/go-go-parc/blob/main/Projects/2026/12/16/PROJECT%20REPORT%20-%20CTK-CL-019%20-%20Recovering%20from%20allocation%20failure%20in%20Common%20Lisp.md) accompanies the [review and delivery diary](log/02-review-and-delivery-diary.md). The project report describes the independently tested revision. The combined compiler has a separate qualification record.
