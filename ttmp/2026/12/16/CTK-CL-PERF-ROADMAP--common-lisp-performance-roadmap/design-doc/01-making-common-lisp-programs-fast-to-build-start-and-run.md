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

## Extending the roadmap after the first release

The [integrated report](../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/reference/41-where-a-compiled-common-lisp-program-spends-its-time.md) establishes the baseline against which later choices must be measured. There is a large difference between a guarded arithmetic loop and an application that frequently requests runtime operations. The latter is the subject of the next four milestones. All five guides and the [collector experiment](../../CTK-CL-GC-01--composable-garbage-collection-for-common-lisp-and-the-compiler-toolkit/design-doc/01-designing-and-measuring-a-generational-lisp-heap-with-reusable-collector-components.md) are available in the reader collection. The production input for the next phase is `e544e74`.

- [CTK-CL-PERF-08 · Attributing the Common Lisp performance gap with SBCL](../../CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/design-doc/01-finding-time-and-work-in-compiled-lisp-services-before-choosing-an-optimization.md)
- [CTK-CL-PERF-09 · Native operations on a complete Common Lisp application path](../../CTK-CL-PERF-09--native-operations-on-a-complete-common-lisp-application-path/design-doc/01-keeping-common-lisp-reads-and-calls-in-generated-code.md)
- [CTK-CL-PERF-10 · Shared native calls and precise Common Lisp suspension](../../CTK-CL-PERF-10--shared-native-calls-and-precise-common-lisp-suspension/design-doc/01-a-calling-convention-for-compiled-lisp-modules-and-precise-suspension.md)
- [CTK-CL-PERF-11 · Profile guided specialization and reuse of Lisp library code](../../CTK-CL-PERF-11--profile-guided-specialization-and-reuse-of-lisp-library-code/design-doc/01-specializing-and-caching-hot-library-programs-using-measured-evidence.md)
- [CTK-CL-PERF-12 · Requalifying Common Lisp performance across applications](../../CTK-CL-PERF-12--requalifying-common-lisp-performance-across-applications/design-doc/01-checking-the-compiler-against-sbcl-on-a-second-application-and-reviewing-the-toolkit.md)

### Dependency order and supported scope

```text
PERF-07 ──> PERF-08 counts and paired intervention
                │          │                │
                │          └─> PERF-10      │
                └─> PERF-09     calls       └─> PERF-11
                    operators      │             profile and reuse
                        │          │                 │
                        └──────────┴─────────────────┘
                                   │
                        PERF-12 two applications
                        + release and toolkit review
```

The supported domain remains the existing synchronous Common Lisp implementation, its checked images and live bindings. The comparison includes identical event-report inputs, a changed-input check for profile reuse and an independent graph of build dependencies. It retains separate evidence for x64 and arm64 correctness, measured x64 service and compiler costs, installation boundaries, and the language registry. The SBCL comparisons cover the shared application behavior. Their results do not extend to all programs accepted by SBCL.

1. **E. Localize and intervene.** The measured cost of the event service motivates observing the installed program. The simplest guide to selection would be the number of function entries. That can overvalue short predicates. PERF-08 instead counts dispatched instructions, host calls and services by program and tests a specific selection. Even this stronger ranking is a hypothesis. Two campaigns found 9,468 avoided VM dispatches per request and 1,416 extra native invocations. All eight pairs were slower.
2. **F. Reduce the cost of executing useful work.** PERF-09 follows the observed reads and predicates. PERF-10 follows the live callers and their return path across compilation units. Both must offer their normal fallback when a guard cannot be proved, retain the complete observable program state, and show code actually executed. Simply compiling a larger fraction of the program would reproduce the failed selection experiment. The shared point of review is the frame layout and its projection of live values.
3. **G. Decide where to compile.** PERF-11 uses image identity and a point of observation. Keep the collection independent from policy and from the ownership of mapped code. Compare individual strategies and held-out requests. A fixed file list is easier to specify but loses the causal relation between the observation and the program revision. A positive hit on the wrong program would invalidate the comparison.
4. **H. Qualify the joint effect.** PERF-12 checks the entire program, then pays for build, installation, startup, instruction transfer and resource lifetime on both the calibration service and the independent workload. The first pilot established that the SBCL client protocol dominated small per-vertex queries. A whole sweep inside Lisp amortizes the channel while complete per-index results remain the semantic oracle. Every default needs a named beneficiary and a measured comparison with the ordinary VM.

### Criteria for a reusable core

An experiment uses existing compiler stages, plans, executable owners and passive descriptions where possible. A shared abstraction needs another real use and the same ownership constraints. A function cell, live binding, debugger-visible record and heap projection belong to Common Lisp. The shared backend can describe and own a generated product without understanding those operations. Keep those choices explicit even when a particular experiment can be implemented as one call.

Collector changes remain independent. The first series found that moving the time of a full collection could move pauses outside a measured interval, and that ordinary arena writes did not cover every surviving edge. The collector study therefore requires an explicit provider contract before changing generational behavior. This decision avoids conflating collector, call and compiler changes in one cost claim.
