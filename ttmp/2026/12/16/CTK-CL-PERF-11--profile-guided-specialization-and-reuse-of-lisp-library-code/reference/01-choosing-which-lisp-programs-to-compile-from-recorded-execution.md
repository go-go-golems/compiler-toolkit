---
Title: Choosing which Lisp programs to compile from recorded execution
Ticket: CTK-CL-PERF-11
Status: active
Topics:
    - testing
    - tooling
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: An image-specific feedback API, a measured library compilation policy and the limits of product reuse in a restored Common Lisp service.
LastUpdated: 2026-12-16T22:33:59.38513406-05:00
WhatFor: Explain the implementation and interpret the measured evidence
WhenToUse: During review or before using these results in another workload
---

# Choosing which Lisp programs to compile from recorded execution

A saved Lisp service makes it possible to observe the programs a particular request executes, select a subset, and apply a compilation policy when another process restores the same image. In this study we used that ability to compile four library programs. The compiler eliminated 52.73% of the original bytecode dispatches. Executing 1,000 reports then took an additional 1.306 seconds at the paired median. The service had fewer bytecode dispatches and substantially more work crossing between generated code and runtime services.

The selection procedure also identified a useful specialization. Restricting the generated guards to observed operator names saved 32,768 linked bytes and 569 ms of startup compared with generating every approved candidate for those four programs. It preserved all 936 fast operations per report. The two findings answer separate engineering questions. Which programs should a deployment compile? Once a program is selected, which sites should receive specialized code?

This chapter describes the implementation in `CTK-CL-PERF-11` and the deployment experiment that led us to keep bytecode for this service. The timed library experiment used the feedback branch before integration with the new reads and continuation protocol. The combined release has a separate comparison in `CTK-CL-PERF-12`. All numbers below refer to a stated study and a fixed image inside that study.

## 1. What an observation identifies

The event-report application reads a file, uses CL-PPCRE to parse it, and returns an ordered summary together with the rejected record numbers. The application depends on several libraries and executes generated closures. A source location can identify the text of a lambda. That location alone cannot identify the complete program in which the lambda runs.

In the Common Lisp compiler, a program contains an initializer and its compiled functions. It is associated with a pool containing the data needed by the definitions. The same form can be evaluated more than once. Macros can introduce several functions with the same source span. After redefinition, a function value retained in Lisp can still refer to an older program. Deciding which function to invoke remains the responsibility of the live machine.

The saved image provides a narrower domain in which stable observations are practical. We use images produced by this compiler, its bounded artifact reader, and a trusted Node deployment. An image contains an ordered map of saved pools. Restoration recovers that order. A feedback key is the digest of the exact image bytes followed by the insertion ordinal of a program in that map. Inside a program, the function index identifies an observed lambda.

```text
exact saved image bytes
    │
    ├── digest and program ordinal ──► observed program
    │                                   └── function id ──► span and calls
    │
    └── verified restore ─────────────► live program and its pool
                                         └── install or defer compilation
```

An ordinal is meaningful only with its image digest. A newly produced image can assign the same ordinal to a different program. Even an apparently identical source tree can create different image bytes. The association is deliberately conservative. A false rejection costs an opportunity to reuse observations. An incorrect admission could apply a policy to an unrelated unit.

There are three distinct identities in the implementation.

- **Observation identity** connects entry counts with a program in the same saved image. It survives restoration into a new process.
- **Execution identity** concerns the actual live function, its captures, the current bindings and its executable. The runtime must check it while serving the request.
- **Product identity** describes native compiler output and the platform and ABI needed to load it. It is resolved by the native window store.

None of these identities supplies the other two. An observation cannot authorize a stale direct call. A product hit cannot make an executable owned by a terminated session live again.

## 2. Record without changing the training engine

The optional owner in `apps/common-lisp/src/node-feedback.ts` makes a private copy of the checked image bytes and computes their digest. It uses the toolkit's `Documented` and `Collection` facilities. Its public methods expose programs, functions and a summary while keeping counters under the owner's control. Each call to `record` contributes one entry. The field `entry.calls` already represents a cumulative count across the program. Adding that field on every offer would repeatedly count earlier calls.

The following is the training pattern used in the service. The caller supplies the image and a synchronous function that runs the requests of interest. The service harness brackets its particular interval with observations before and after the block.

```ts
import { native, onEntry, onInstall } from '@go-go-golems/ctk-common-lisp'
import { feedback } from '@go-go-golems/ctk-common-lisp/node-feedback'
import { nativeWindow } from '@go-go-golems/ctk-run/window'

const image = feedback(bytes)
let enabled = false
const session = image.restore(s => {
  s.use(onEntry(native(nativeWindow)).when(entry => {
    if (enabled) image.record(entry)
    return false
  }))
})
try {
  session.start()             // initialize the workload
  enabled = true
  session.start()
  session.start()
} finally {
  enabled = false
  session.close()
}
const observations = image.save()
const programs = image.programs().describe()
```

The selector always declines compilation during training. Accepting the first entry would attach a compiled executable to that program, changing which later entries the observer could see. Here the ordinary bytecode path stays active throughout the measured population of requests. The real worker supplies the event service's file configuration and verifies its answers. This abbreviated caller illustrates the timing of the callbacks for a configured service.

The feedback record consists of an image identity and nested program and function counts with source spans. It uses the existing Lisp framing and wire description facilities in `src/world/artifact.ts` and `src/world/wire.ts`. There are no references to live Lisp objects, generated instructions or executable files in the record. The reader enforces the configured artifact limits and checks image association. Passing the record to the wrong image is detected while loading feedback with the diagnostic `feedback belongs to a different image`.

`image.save()` serializes the observations. The original Lisp image is still required for deployment. Keeping these artifacts separate allows a trainer to discard, update or compare counts without changing what a subsequent session restores.

### Apply a plan at restore time

The implementation extends the existing plan builders in `src/world/backend.ts`. A plan can select one fixed backend or resolve a backend for an accepted program. The following example composes a deployment from an observed collection and a policy prepared by the application. The chosen keys and backend map are local decisions.

```ts
const deployment = feedback(bytes, observations)
const chosen = deployment.programs().filter(p => selectedKeys.has(p.key))
const standard = native(nativeWindow)
const plan = onInstall(unit => backends.get(unit.program!) ?? standard)
  .when(unit => unit.program !== undefined && chosen.has(unit.program))
  .groupBy(unit => unit.file)
  .doc(({ params }) => ({
    summary: params.grouped ? 'Group selected programs by file.' : 'Install separately.'
  }))

const policy = plan.describe()
const counts = deployment.describe()
const worker = deployment.restore(s => { s.use(plan) })
try {
  const result = worker.start()
  const counters = worker.describe().native
} finally {
  worker.close()
}
```

The selector runs before backend resolution. Grouping runs only for accepted programs. A group is identified by backend object identity together with the label returned by `groupBy`. Two backends may use the same file label while requiring different compiler settings or owners. Using only the file as a group key would lose that distinction. Constructing a new backend for every accepted program would also prevent grouping. The application can decide which programs share a backend by retaining the chosen instances.

Each completed group returns an executable per program. The machine adopts the group before compilation proceeds to the next one. If installation stops later, earlier resources already have an owner. A source initializer, whose effects must run in order, has a different lifetime from a set of programs restored together. The source path preserves that evaluation order. The first-entry plan offers a further option when compiling at installation would create unused units.

Calling `describe()` inspects the plan or the owner's counts. It performs no training, compilation or execution. This is particularly valuable when investigating a selection whose instrumentation would alter the execution path.

## 3. Separate observed work from compiler eligibility

The entry record answers how many times a function was entered. It does not say how long the function ran or which instructions executed. We joined it to a separate dispatch census and a third observation of the compiler's verified candidate sites. The latter comes from the verified stage of the existing native compiler graph. Acquiring a proof here is an analysis operation. The compiler still validates the program that is actually installed.

The join checks program identity, function id, entry count and span. For each function it intersects operator names executed by direct calls with operator names for which the compiler supplied verified sites. This is an estimate of eligible work. If two instructions use the same operator, the name-level intersection cannot determine which instruction ran. We therefore check actual fast operations after installation.

In `r11226`, two diagnostic reports produced 1,265 observed entries across 31 programs and a 2,425-byte record. Eight programs belonged to the application and 23 to the libraries. The table shows the programs that distinguish the proposed strategies. Their ordinals apply only to the calibration image, whose digest begins with `71518f5a`.

| Program | CL-PPCRE source | Entries | VM instructions | Estimated eligible calls |
|---|---|---:|---:|---:|
| 1467 | convert.lisp | 504 | 6,366 | 0 |
| 1561 | repetition-closures.lisp | 84 | 11,256 | 912 |
| 1553 | repetition-closures.lisp | 48 | 7,680 | 492 |
| 1540 | closures.lisp | 132 | 3,852 | 276 |
| 1531 | closures.lisp | 24 | 3,672 | 192 |

The first program has the most entries. The second executes the most bytecode instructions. Zero estimated eligible calls in the first row means the intersection was empty. The backend can still lower ordinary instructions in that program. A conclusion about the value of native compilation requires execution measurements.

We used two criteria for the four-program policy. The estimated eligible count had to exceed the library mean of 2,295 divided by 23. The eligible fraction also had to exceed the library-wide fraction of 2,295 divided by 5,484 direct calls. Both comparisons used counts from the calibration run. The first criterion excluded nineteen programs. All four remaining programs passed the second. A count-only rule would have produced the same membership in this sample. We found no evidence here for paying for an extra selection criterion in production.

## 4. Measure the cost of choosing

Feedback can create costs long before code runs. The Node owner must read and identify the image. A deployment worker may read a profile. A separate analysis worker may construct compiler graphs and extract legal operations. A single elapsed-time observation of a complete process makes these contributions difficult to distinguish.

The preparation experiment `r11267` ran 25 fresh workers in five matched orders. It used a separately built 8,526,781-byte image and a 2,426-byte record with 1,264 calls. The preparation interval began after reading the original image. It included the feedback owner's private copy and digest and, when selected, the read and decode of the saved observations.

| Comparison | Median preparation difference | Median whole-process difference |
|---|---:|---:|
| Identify image vs raw restore | +11.51 ms | +70.73 ms |
| Read record vs identify image | +4.18 ms | −94.19 ms |
| Read record vs raw restore | +15.70 ms | −30.33 ms |
| Extract compiler proofs vs read record | +0.56 ms | +507.42 ms |

The preparation cost of loading feedback exceeded raw restore preparation in every pair. The complete process finished sooner in all five comparisons of read against raw. Those observations are compatible. Median raw restoration took 1,636.03 ms, and its paired variation was large relative to preparation. The unused profile has no identified mechanism for accelerating the Lisp execution. The experiment supports charging the identified preparation cost and reporting the remaining uncertainty.

Proof extraction took place after preparation. Its additional whole-process cost ranged from 301.37 to 810.18 ms. A service that needs a decision for the same image many times should compute the decision outside the serving worker. The worker can then receive the selected keys and operator sets, verify the image and apply its normal compiler checks to the selected programs. Persisting compiler objects or host references in the feedback record would create unnecessary dependencies on the trainer's lifetime.

### Hold the random state constant across compiler comparisons

The two studies observed slightly different call counts under the same service protocol. We tested whether the restored random state could change the amount of work without changing the final application answer. Gate `r11243` varied the random-state counter on x64 and arm64.

| Initial counter | 0 | 1 | 2⁶⁴ − 1 | 0 again |
|---|---:|---:|---:|---:|
| Alexandria numbers.lisp instructions | 2,458 | 2,344 | 1,955 | 2,458 |
| Runtime random.lisp instructions | 1,441 | 1,302 | 1,224 | 1,441 |
| All other files | 46,900 | 46,900 | 46,900 | 46,900 |
| Total | 50,799 | 50,546 | 50,079 | 50,799 |

Restoring the first counter reproduced the original profile. The two leading library programs remained the same in each case. This experiment identifies a source of count variation. It does not explain every difference between independent processes. In the combined release comparison we set a common counter before the primer in both installations and retained separate identities for their images.

## 5. Compare complete deployment policies

The library experiment used 66 fresh workers. The client checked each complete response. A cached `PING` reply provided a separate estimate of channel costs. A `REPORT` required fresh application execution. The service computed a first answer before declaring readiness, so the launch interval includes that primer. Each measured block contained 1,000 reports. This supplies ten observations above the empirical 99th percentile in a worker. The independent comparisons are between processes. Requests within one worker share code, heap state and warmup history.

The following results compare each candidate with the VM in the same rotation. Positive time means additional cost. Whole time here is launch plus the report block. It excludes the separate cached-reply control and warmup exchange.

| Selected programs | VM steps removed | Generated invocations per report | Extra launch ms | Extra block ms | Extra whole ms |
|---|---:|---:|---:|---:|---:|
| Most entries | 12.69% | 555 | 746 | 2,038 | 2,745 |
| Most VM work | 22.43% | 762 | 928 | 1,108 | 2,004 |
| Second most VM work | 15.31% | 654 | 1,527 | 1,734 | 3,333 |
| Both work leaders | 37.74% | 1,416 | 2,106 | 1,101 | 3,170 |
| Four eligible programs | 52.73% | 2,016 | 1,832 | 1,306 | 3,138 |
| Four programs, omit `>=` | 52.73% | 2,355 | 1,720 | 2,351 | 4,040 |
| Four programs, observed operators | 52.73% | 2,016 | 1,197 | 1,383 | 2,641 |

Each column reports a median of the corresponding paired quantity. Adding independently computed medians need not reproduce the median whole-time difference. The first four comparisons use five rotations each. The final three use four each. Some use the same control worker. All 32 comparisons were slower on both clocks.

For the four eligible programs with full specialization, the accounting per report was particularly informative.

```text
13,230 removed bytecode instructions
    = 10,644 generated steps
    +  2,586 runtime service points

2,016 physical invocations of generated code
9,006 words transferred in both directions combined
```

A runtime service point need not invoke a generated function. The machine separately reports whether such an invocation occurred. This distinction enables a direct measurement of how much useful work runs between transfers, as introduced in [[Projects/2026/12/17/PROJECT REPORT - CTK-CL-PERF-08 - Why compiling the busiest Lisp code slowed a service down|CTK-CL-PERF-08]]. The four-program deployment saved about 6.56 VM instructions per invocation. The repeated block consumed an additional 1,315 ms of process CPU and 1,306 ms of elapsed time. The two paths recorded 208,398 Lisp allocations and eleven collections apiece. This evidence is consistent with expensive transitions. It cannot determine how much time the JavaScript host spent allocating temporary objects.

### Which specializations repay their cost?

We held program membership constant and changed the permitted call sites. A backend with a per-program policy accepts an already verified call only when its function id and operator name occur in the selected set. The compiler pipeline retains the other kinds of sites according to its ordinary rules.

```ts
const observedOnly = native(nativeWindow).specialize(site =>
  site.kind !== 'call' ||
  operatorsByFunction.get(site.id)?.has(site.operator) === true)
```

With the selected names the compiler linked 201,864 bytes instead of 234,632. All four orders used less peak memory and started sooner. Median peak RSS fell by 18.13 MiB. Median whole time improved by 653 ms against unrestricted generation. The report block alone shifted by +19 ms with two orders in each direction. The measured advantage comes from preparing less code while retaining frequently used fast operations.

A second intervention disabled one operator, `>=`. Fast operations fell from 936 to 597 per report. Service points and generated invocations each increased by exactly 339. The guard-miss counter remained zero. Removing a guard at compilation means the generated code has no guard to miss at that site. The extra work appears in service counts. The change reduced median launch time by 166 ms, then increased the 1,000-report block by 979–1,137 ms in every order.

A deployment policy therefore needs two independent measurements. Eliminating unused code can reduce preparation. Eliminating frequently executed specializations can increase repeated service time. A single count of installed sites cannot distinguish these outcomes.

## 6. Test the decision on changed input

The selection rule was fixed before measuring changed events. It required an improvement in both repeated and launch-inclusive costs in every matched training order. This is a conservative deployment decision for this workload. It provides no statistical guarantee about unseen programs. Every native candidate lost on both measures in training, so even a choice based on median improvement would have kept the VM.

For the held-out input we changed the service names, rejected records and expected summary. We preserved the frozen decision and also measured alternative deployments to determine how much native product reuse could help. The grouped deployment used two products for four programs. The store's budget was 215,696 bytes of linked payload and two 32-byte SHA-256 fields. Every populated worker hit both products in a different process from the publisher.

| Changed-input comparison | Launch ms | 1,000 reports ms | Combined ms | Lower combined time |
|---|---:|---:|---:|---:|
| Grouped native vs VM | +2,047 | +1,262 | +4,513 | 0/5 |
| Empty store vs VM | +2,766 | +1,578 | +5,000 | 0/5 |
| Populated store vs VM | +1,163 | +2,910 | +4,103 | 0/5 |
| Populated vs empty store | −1,539 | +869 | −806 | 5/5 |
| Populated vs ordinary grouping | −1,064 | +943 | −319 | 4/5 |

A store hit avoids a specific part of compilation, as described in [[Projects/2026/12/16/PROJECT REPORT - CTK-CL-PERF-06 - Reusing native code across fresh Lisp processes|CTK-CL-PERF-06]]. It still requires the compiler to identify a compatible unit, load the product, create live ownership and execute the same runtime transitions. The populated worker saved a median 22.69 MiB of peak memory and 976 ms of process CPU against an empty store. The block itself took longer in all five comparisons. Lookup happens at installation. This study does not identify the cause of the later difference.

The VM control also varied substantially. Two deployments that selected the same VM produced paired block differences between −752 and +1,264 ms. Reporting the range matters when an apparent saving is small. Against the VM the populated native service continued to make 1,671 invocations and 2,143 service requests per report. Its 99th percentile was worse in every pair.

## 7. Did a native worker ever recover its startup cost?

The median block cannot answer a question about the first few requests. `scripts/09-economics.py` compares the observed prefixes directly. For each worker, subtract the sum of the recorded request latencies from the client's complete block clock. The residual contains comparison, digest and loop work. Its contribution to any prefix is between zero and the entire residual.

```text
delta = launch(candidate) - launch(control)
for each pair of measured requests in order
    delta += latency(candidate) - latency(control)
    lower = delta - residual(control)
    upper = delta + residual(candidate)
    if lower >= 0
        the candidate cannot be faster here
    if upper < 0
        the candidate must be faster here
compare final totals using the complete block clocks
```

The primer belongs to launch. With the stated exclusions, the comparison covers answer one through answer 1,001. In all 47 native-versus-VM pairings there was no prefix at which native execution could have been faster, even using the favorable bound. Three held-out native blocks individually beat the VM on repeated time alone. None paid for startup in the observed interval. Beyond that interval the experiment supplies no crossing guarantee.

## 8. Review and reproduction

Start with `apps/common-lisp/src/node-feedback.ts` and the plan builders in `apps/common-lisp/src/world/backend.ts`. Follow their use through `scripts/05-worker.mjs`, then read `05-policy.py` and `05-study.py` in PERF-11. The original worker records, paired tables and frozen decision are under `sources/clperf11-library.*`. The separate preparation data use `clperf11-preparation.*`. The signed differences and all prefix bounds can be recomputed without scheduling a new timing request. The checkpoint `r11228` passed 434 items including 923 Common Lisp tests in each checks mode on each architecture.

The deployment decision for this image is bytecode. The reusable result is the ability to collect observations, select a program, configure its backend and verify the decision against an actual service. The next useful compiler measurement is the cost of executing a longer region between machine transfers. A new policy should be evaluated against the same VM, including the costs it asks each process to pay.
