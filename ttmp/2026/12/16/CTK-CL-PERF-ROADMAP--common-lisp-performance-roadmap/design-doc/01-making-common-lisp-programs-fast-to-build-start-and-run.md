---
Title: Making Common Lisp programs fast to build, start and run
Ticket: CTK-CL-PERF-ROADMAP
Status: active
Topics:
    - frontend
    - backend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/machine.ts
      Note: Dynamic state and dispatch
    - Path: repo://apps/common-lisp/src/world/native.ts
      Note: Graph and installation path
    - Path: repo://apps/common-lisp/src/world/session.ts
      Note: Public deployment choices and lifetime
    - Path: repo://packages/toolkit/docs/api-design.md
      Note: Authoring rules for extensions
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources/01-payback.tsv
      Note: New workload sensitivity results
ExternalSources: []
Summary: Separate startup, throughput and memory decisions using the system merged in PR 126.
LastUpdated: 2026-12-16T10:24:56.694948111-05:00
WhatFor: Making Common Lisp programs fast to build, start and run
WhenToUse: Use this first to choose a workstream or revise the plan after new measurements.
---

# Making Common Lisp programs fast to build, start and run

**CTK-CL-PERF-ROADMAP** · Milestone A through D

## The performance question

How much time, space and preparation does it take to deliver a correct Lisp answer? A command that runs once pays to initialize its process, load definitions and make its first call. An editor repeats that sequence for changed definitions while old functions may remain live. A server spends most of its time inside loaded functions. Improving any of these uses can make another worse. We will publish a decision for each, with the cost a user pays and the evidence that explains it.

This is a design for the Common Lisp implementation merged in PR 126, commit `ab414dc`. Its tree matches `7fdf658`. The scope includes source, portable compiled files, saved applications, ASDF system loads and live replacement in the existing single-owner Session model. Targets are the existing native x86-64 and AArch64 hosts. Use uu for controlled performance measurements and SBCL comparisons. Use both hosts for correctness. All proposals below are future work unless a section names a recorded run or an existing interface. The compiler has a working native backend today.

### A pair of programs that motivates the project

Read [the complete input](../../../../../../ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/scripts/03-workload.lisp). Both loops sum the same integer expression. Only one crosses a named function boundary.

```lisp
(defun affine-norm (x y) (+ (* x x) (* y y)))

(defun numeric-batch (n)
  (let ((s 0))
    (dotimes (i n s)
      (incf s (affine-norm i (- n i))))))

(defun inline-batch (n)
  (let ((s 0))
    (dotimes (i n s)
      (let ((j (- n i)))
        (incf s (+ (* i i) (* j j)))))))
```

At n = 256 both must produce 11,184,896. In [r10529](../../../../../../ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources/r10529.tsv) the median steady times per invocation in microseconds were as follows. The VM executes verified Common Lisp bytecode. Ordinary native disables the optional specializations. Combined native uses the selected arithmetic and loop paths. SBCL is an independent implementation.

| Input, n = 256 | VM | Ordinary native | Combined native | SBCL |
|---|---:|---:|---:|---:|
| Inline arithmetic | 4,191 | 4,362 | 8.03 | 2.11 |
| Same arithmetic via helper | 5,898 | 7,006 | 6,826 | 2.64 |
| Nested sum, SIMPLEX | 354,830 | 467,160 | 119.69 | 114.28 |
| Visible store to a cons cell | 4,255 | 8,050 | 7,884 | 1.03 |

One combined inline invocation entered generated code once. The helper case entered it 2,054 times, even though its arithmetic kernel succeeded 256 times. The unit of optimization is too small for that computation. The store case has a different obstacle. The current fast loop may abandon private calculations and replay them. Repeating an observable update is incorrect. These observations lead to separate designs for pure computations and resumable execution with effects.

CTK's timed calls include its host call and result extraction. SBCL repeats calls inside Lisp. Treat SBCL as context for end-to-end cost. Compare CTK variants under the same calling convention to assign causes. Shared math does not by itself establish identical generated work.

### Where the work goes

```text
source -> reader, expansion, resolution -> Core program
                                               |
portable file or image -> relocate ------------+
                                               |
                                      verified bytecode
                                        /           \
                      session Machine <--- VM       native plan
                          ^      |                  /         \
                          |      |                flow     proofs
                          |      |                  \         /
                          |      |               sites + transfers
                          |      |                       |
                          |      |                 Mid -> target
                          |      |                       |
                          |      +---- resume ----> loaded window
                          +-------- request + live values ---+
```

- A [Session](../../../../../../apps/common-lisp/src/world/session.ts) owns a world of symbols, bindings, objects and installed programs. `compile` can execute compile-time effects. `load` installs definitions and runs initializers. `call` invokes a function identified by a Lisp word. `close` releases resources.
- The [backend contract](../../../../../../apps/common-lisp/src/world/backend.ts) receives a stage graph. A program pool ties code and constants to installed closures. An optional executable belongs to that pool. The [machine](../../../../../../apps/common-lisp/src/world/machine.ts) owns the dynamic Lisp continuation, including calls, exits and cleanup.
- The [native plan](../../../../../../apps/common-lisp/src/world/native.ts) uses toolkit graphs to prove eligible sites and lower to Mid, one of the toolkit's IRs. A Mid program represents functions as operations and control flow amenable to optimization. Run [verifies and loads](../../../../../../packages/run/src/native/window-image.ts) a target library. A window is an entry with a bounded array of machine words supplied by the caller.
- A [heap](../../../../../../apps/common-lisp/src/world/heap.ts) handle identifies a Lisp object across compaction. The process also owns JavaScript objects, backing stores and loaded machine code. A process peak cannot tell you which of these remains live.

Here is an existing deployment choice, using the same session interface for each run.

```ts
import { Session, native, onEntry } from '@go-go-golems/ctk-common-lisp'
import { nativeWindow } from '@go-go-golems/ctk-run/window'

const policy = onEntry(native(nativeWindow)).when(e => e.id !== 0)
const settings = policy.describe()
const s = new Session().use(policy)
try {
  const file = s.compile('(defun twice (x) (+ x x))', 'twice.lisp')
  s.load(file)
  const answer = s.evaluate('(twice 21)')
  const cost = s.describe().native
} finally {
  s.close()
}
```

The selector skips initializer entries. A call can make its entire pool native. The expression evaluates to a packet of Lisp words. Use the existing printer or checked worker to decode it. Describing a policy must never trigger compilation. A plain `new Session()` supplies the VM comparison.

## Four milestones and seven deliverables

Each ticket owns an experimental decision, the implementation to test it, the semantic tests and the measurement. Splitting each optimization into a ticket would lose its end-to-end cost. A single runtime rewrite would make it difficult to isolate regressions.

```text
A              01 matched evidence
                   /          \
B        02 guarded calls      03 compilation units
                 |                   |
         review proof, ownership and cost together
                 |                   |
C        04 native frames            |
                 |                   |
         05 allocation and GC -------+--> 06 startup and reuse
                                            |
D                         all results --> 07 qualification
```

### A. Freeze an honest comparison

[PERF-01 · Measurement and attribution](../../CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/design-doc/01-measuring-compiler-cost-execution-and-memory-on-matched-common-lisp-workloads.md) supplies one checked workload set, identities for results, memory accounting and an integrated ASDF rerun. Resolve the known FORMAT harness dispute openly. True user-visible costs include process creation, boot, source build, artifact load, first useful work, repeated work and teardown. Keep each observable. Reject a comparison when an answer or the work performed differs unexpectedly.

### B. Change two independent causes

- [PERF-02 · Guarded calls](../../CTK-CL-PERF-02--native-calls-and-guarded-specialization-across-lisp-functions/design-doc/01-keeping-arithmetic-calls-in-native-code-across-live-definitions.md) keeps a pure named helper inside a compiled loop while preserving definition replacement, tracing and exact arithmetic. Compare substitution with a shared private callee. Reuse the earlier CL-024 experiments as hypotheses. They are outside the merged baseline. This ticket absorbs that investigation and the RET8 call-boundary review.
- [PERF-03 · Compilation policy](../../CTK-CL-PERF-03--compiler-throughput-and-native-compilation-units/design-doc/01-choosing-when-and-how-much-common-lisp-code-to-compile.md) measures when compilation pays and how to group target preparation. Investigate optional transforms, assembler work and library lifetime separately. Use the existing entry selector first.

Both can begin after A. Keep the other track fixed for each pilot. At the review, repeat the helper with both changes enabled. Resolve who owns each proof, link, counter and invalidation before adopting either. If a direct call increases code preparation more than it saves, retain the substitution results and use the frame work to address other calls.

### C. Carry the result into real programs

- [PERF-04 · Frames and services](../../CTK-CL-PERF-04--native-lisp-activation-records-and-runtime-services/design-doc/01-calling-lisp-functions-and-resuming-the-runtime-from-native-frames.md) needs the live-call contract from 02. It makes callers, results, roots and exact continuation points representable across nested generated calls. Test effectful code and interruption.
- [PERF-05 · Storage and collection](../../CTK-CL-PERF-05--compact-lisp-storage-and-native-garbage-collection/design-doc/01-allocating-and-tracing-lisp-objects-across-the-native-runtime-and-its-host.md) can start its census after 01. Native allocation and tracing depend on 04. Reduce metadata overhead, then compare a checked allocation path and an exact native collector against the current heap with identical live objects.
- [PERF-06 · Installed applications](../../CTK-CL-PERF-06--persistent-native-code-and-fast-lisp-application-startup/design-doc/01-restoring-a-compiled-lisp-application-without-rebuilding-its-native-code.md) can trace artifacts after 03. Publish reusable native products only when the frame and heap layouts from 04 and 05 have explicit identities. Test fresh processes, changes to providers and live old closures.

If 04 or 05 retains an existing layout, identify that layout explicitly. No downstream design requires a particular experiment to win. An explicit rejection with measurements resolves a dependency.

### D. Retrospective and qualification

[PERF-07 · Adoption and architecture](../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/design-doc/01-making-a-performance-decision-for-the-shared-toolkit-and-common-lisp.md) assembles whole applications and the independent conformance evidence. Review toolkit changes with another real compiler client. Make a separate recommendation for development, a one-shot command, a restored application and sustained service. Record the losing alternatives. A configuration that only improves a synthetic case remains an experiment.

## Quantitative decision method

A simple policy would compile every program eagerly. Older [RET6 measurements](../../../../../../ttmp/2026/12/16/CTK-CL-RET6--review-native-compilation-units-and-ownership-across-compiler-clients/design-doc/01-choosing-a-native-compilation-unit-and-measuring-repeated-compiler-work.md) saw 1,052 eager links for a saved system and about 72 seconds to restore. The VM took 2.16 seconds. Selecting on entry deferred much of the cost to later requests. That study predates the merged code. Repeat it before choosing any default.

On the smaller r10529 workload a portable build took 31.70 ms, VM load 15.39 ms and combined native load 1,241.87 ms. Combined peak resident memory was 203.7 MiB versus 146.7 MiB for VM and 43.8 MiB for SBCL. The complete process also paid about 0.9 s of CTK startup. Timing the arithmetic alone omits costs a user pays.

```text
for each matched worker order:
    extra = native.load - vm.load
    saved = vm.steady_per_call - native.steady_per_call
    if extra > 0 and saved > 0:
        crossover = ceil(extra / saved)  # same time units
    report extra, saved and whether a crossover exists

for each real deployment trace:
    replay startup, builds, loads, first calls, repeats and edits
    compare observed time and peak memory on matching answers
    check that the mechanism predicted by the pilot actually ran
```

The [new sensitivity study](../../../../../../ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources/01-payback.tsv) finds a load-only crossover of 253–322 repetitions for inline arithmetic at 256 and 4–5 for the nested sum. The helper, promotion and store controls recover no load cost under any measured order. A balanced mix of inline and helper calls gives 649–1,190 equivalent calls under linear mixing. That is a model, not a workload estimate. Interleaving, first use and collection can invalidate it. Do not encode any of these numbers as a universal threshold.

## Working agreement

1. Before implementation update the ticket with the actual starting commit, input identities, upstream decisions and a falsifiable prediction. Keep scripts and raw receipts under the owning ticket. Read [the Gate guide](../../../../../../tools/gate/docs/user-guide.md) and [API principles](../../../../../../packages/toolkit/docs/api-design.md).
2. Keep Common Lisp binding, effects and rooting policy in the application. Extend Run for target loading or checked execution and Mid for genuine IR semantics. Only generalize orchestration after showing another client. Preserve build-time and runtime callback timing.
3. Commit a reproducer, then the smallest integrated change, then the evidence and retrospective. Use Gate for correctness and controlled uu timing for numbers. Record exact failures and revision decisions in the diary. Speed and size are reported. Correct behavior is required.
4. Return a comparison of answers, latency, throughput, memory, compiled bytes, coverage and operational complexity. Document which result overturned an assumption and revise the next guide.

The historical [four-profile comparison](../../../../../../ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources/r10231-comparison.txt) preserves 21,818 passes, ten known discrepancies and two omitted cases per profile. It covers one corpus. The FORMAT issue and the missing full PR verdict are separate records. This roadmap conveys no fresh release verdict.

## Later

- Concurrent compilation and parallel collection require synchronization outside the current Session model.
- A standalone runtime independent of Node needs a separate host and deployment contract.
- New CPU targets and unrelated language features would change the comparison domain.
