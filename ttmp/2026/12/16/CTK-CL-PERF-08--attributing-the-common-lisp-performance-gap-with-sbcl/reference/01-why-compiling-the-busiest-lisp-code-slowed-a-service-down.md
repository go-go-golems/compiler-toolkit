---
Title: Why compiling the busiest Lisp code slowed a service down
Ticket: CTK-CL-PERF-08
Status: active
Topics:
    - testing
    - tooling
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: A checked attribution study of interpreted operations, runtime calls, native transfers and statistical profiles on a restored Lisp service.
LastUpdated: 2026-12-16T21:51:38.970325041-05:00
WhatFor: Explain the implementation and interpret the measured evidence
WhenToUse: During review or before using these results in another workload
---

# Why compiling the busiest Lisp code slowed a service down

A compiler for a dynamic language has to decide which portions of a running program justify compilation. In this study the function selection mechanism worked as intended. Each service request executed 9,468 fewer interpreter instructions. Each request also caused 1,416 additional invocations of generated code and 1,848 additional runtime services. Across two independently prepared applications, all eight matched comparisons took longer after enabling the new selection.

This article develops the measurement from the language-level request to the code that executed. It describes an instrument for a restored Common Lisp image, the checks needed to trust its results, a change in deployment policy and a separate statistical profile of the execution engine. It also gives a specific reason to study the cost of the interface between the machine and its generated code.

## A unit of useful work

The event-report service reads the application's event file, uses CL-PPCRE to match the input and returns a fixed printed representation of the report. A Python client computes the expected reply independently, prepares the service and compares each response with that value. The request and reply travel through pipes. The client waits for the previous response before sending the next command.

The application is useful for a deployment experiment because it combines a small application with a much larger library. Most of the instructions ultimately run inside code the application author did not write. A policy based only on the application directory might compile very little of the repeated work. A policy that compiles every dependency might spend most of its time preparing code that never executes. The question is whether identifying concentrated work in the dependencies permits an effective choice between those policies.

In the earlier study [[Projects/2026/12/16/PROJECT REPORT - CTK-CL-PERF-07 - Where a compiled Common Lisp program spends its time|CTK-CL-PERF-07]], the median worker block took about 14.30 seconds per thousand reports on the VM. The corresponding SBCL worker took roughly 58 milliseconds. These numbers describe that earlier deployment on uu and include the request protocol. The present study asks which part of this difference a different choice of compiled functions could change. It compares toolkit deployments directly. Dividing a new VM result by the old SBCL result would combine distinct experiments.

### The computation after restore

A session owns the Lisp world, heap and language machine. A portable image serializes the installed state required to restart an application. Restoration reconstructs the installed program pools and the bindings that refer to them. The language machine can evaluate a function by interpreting verified bytecode. Alternatively, it can dispatch to a linked executable for eligible parts of that function. Both routes must implement the same semantics.

```text
REPORT
  └─ start the restored Lisp entry
       ├─ application functions
       ├─ scanner creation and matching
       │    ├─ closures carrying preceding match state
       │    └─ string, vector and arithmetic operations
       └─ return the complete printed report

Inside one activated function

     VM instruction ───────> machine step ──────> continue or call
                                    ▲
                                    │ service
     generated code ───────> request or result
          ▲                         │
          └── pack live values ─────┘
```

A **function entry** occurs when the machine activates a Lisp function. A **VM dispatch** executes an instruction in an interpreted frame. A **native invocation** is an entry into linked generated code. A single activated function may have many native invocations. When an operation needs a language service, generated code publishes the relevant state and the machine processes that request. The same representation of an instruction can be used for an interpreted step and for a native service. The frame indicates which path supplied it.

A **host call** is the actual invocation of one of the JavaScript implementations registered with the machine. These categories overlap. A VM call instruction may invoke a host implementation. A native service may do the same. A call to `FUNCALL` can redirect to another callee. Adding the number of host calls to the number of VM operations would double count work. A profiling tool should retain the categories and their relationships.

## Establishing identity without changing the optimizer's decisions

A function name is insufficient for this experiment. Anonymous functions are frequent. Repeated activations of a single lambda may have different captures. Two installations of the same definition can refer to different literals. Even the small integer assigned by the compiler to a lambda is local to its program.

The diagnostic associates a function with an image digest, the ordinal of a program in that image and the function's local number. It also retains the file and span of the body and the enclosing unit. In memory, the running session can use the verified code object as a map key. On disk, only the ordinal, number, names and source coordinates are needed. The digest restricts the interpretation of those numbers to a particular image.

The first probe compiled `HEAD-OF`, a Lisp function that applies `CAR`. Calling it on a list containing 42 yielded the correct result on both architectures. Under ordinary execution, the complete expression took 12 VM dispatches. When the definition was compiled, the expression still had four VM dispatches, and there were four services. The observer saw exactly one actual call to the CAR primitive in either deployment. The distinction between the two paths is necessary even for this small example.

### A per-session census

The implementation in `scripts/01-ledger.mjs` is a diagnostic for the trusted source build. It wraps three existing actions on one private machine. It does not install a global profiler or a Lisp call observer. An ordinary language observer can change guard decisions because optimized code must preserve a user's ability to observe calls. The ticket observes the execution already selected by the runtime.

```text
during installation
    record each restored pool's position

on a step within the requested block
    associate the frame's code with its installed program
    if this frame has not yet contributed an entry
        record one entry and remember the frame weakly
    classify this step as interpreted or requested by native code
    record the opcode and any statically named callee
    save the enclosing attribution
    run the original step with this function as the current owner
    restore the enclosing attribution, including on exceptional return

on entry to a registered host procedure
    increment the counter for the actual procedure
    charge it to the current owner or an explicit unowned bucket
    invoke the original procedure
```

The weak set allows the instrument to count a frame exactly once without extending its lifetime. The owner is saved and restored because a host function can enter another Lisp computation. At a quiescent command boundary the frame set and maps can be replaced. A detached snapshot contains integer counts and descriptions. Retaining a frame or closure in that snapshot would make the observer a participant in the lifetime it was measuring.

### Conservation checks

The machine independently reports cumulative instruction, call and native service counts. The client records those statistics at both ends of each block. Subtraction gives totals which can be compared with the more detailed observer. On this form of execution the checks are as follows.

```text
sum(function.vm)                    = change in machine.instructions
sum(function.services)              = change in native.regions
sum(service[opcode])                = change in native.requests[opcode]
sum(function.host) + outside        = observed host invocations
observed host invocations + entries = change in machine.calls
```

The third equality must hold separately for each operation. The final equality relies on the measured execution mode. A future implementation that admits a call entirely inside a generated chain needs its own accounting for those calls. The census also verifies that the sum of the opcode histogram equals a function's VM steps plus services. A cached PING response should cause no observed work in the Lisp machine. Every worker closes its mappings. These controls detect omitted paths, duplicate observations, and measurements taken at the wrong boundary.

## Finding the repeated work

Request `r11137` ran the census on uu and bling. The following counts are for exactly two reports. They exclude the setup and primer.

| Observation | x64 VM | arm64 VM | x64 application on entry |
| --- | ---: | ---: | ---: |
| Installed programs | 1,629 | 1,629 | 1,629 |
| Active functions | 43 | 43 | 43 |
| VM dispatches | 50,388 | 50,494 | 47,302 |
| Native services | 0 | 0 | 854 |
| Actual host calls | 5,989 | 6,000 | 5,951 |
| Entered frames | 1,270 | 1,271 | 1,270 |
| Unowned host calls | 0 | 0 | 0 |

The small differences between independently built images warranted investigation. A later check under PERF-11 held the image and request fixed and varied the initial random-state counter. On both machines the counter settings 0, 1 and the maximum unsigned 64-bit value produced 50,799, 50,546 and 50,079 VM steps. Returning to zero reproduced the original profile. The variation was confined to Alexandria's numeric library and the Lisp random functions. All other functions contributed 46,900 steps in each run. The control demonstrates a source of variation across workers. The original comparisons avoid this confound by using the same prepared image within each campaign.

### Counting calls and counting instructions select different code

The table below identifies the first five functions by dispatch count in the checked x64 VM census. Program and function numbers describe that image only. A dash in the source name means that the function is anonymous.

| Source suffix | Program and function | Entries | Instructions | Instructions per entry |
| --- | --- | ---: | ---: | ---: |
| repetition-closures.lisp | 1561 / 8 | 84 | 11,256 | 134 |
| repetition-closures.lisp | 1553 / 13 | 48 | 7,680 | 160 |
| closures.lisp, `*STRING*=` | 1531 / 1 | 24 | 3,672 | 153 |
| convert.lisp | 1467 / 7 | 66 | 2,946 | 44.6 |
| convert.lisp | 1467 / 3 | 354 | 2,832 | 8 |

The two anonymous repetition functions account for 37.6% of the interpreted steps. The last row receives almost three times as many entries as those two functions together, yet contributes far fewer steps. The same workload can therefore motivate substantially different policies depending on what the profile counts.

The host census provides an independent reason to examine the content of the functions. Over two reports it saw 1,234 actual `FUNCALL` operations, 716 calls to `>=`, 620 to `SCHAR` and 580 to `+`. Matching a character or following an indirect call can require interaction with the language machine even inside a compiled region. A policy needs to know which of those interactions compilation can eliminate.

## Testing the effect of the selection

The experiment ranks library files according to the number of VM operations attributed to non-top-level functions in a calibration run. The highest-ranked library file wins, with the file name as a deterministic tie breaker. The profile is used to choose a file. It supplies no evidence about whether any future call is safe to optimize.

The next step deliberately removes the instrumentation. The producer creates an image. Each measured worker restores a private copy, configures its deployment, starts the same application, checks the primer, then handles two blocks of 1,000 commands. PING returns the cached answer through the same protocol. REPORT performs the requested operation and generates a fresh answer. The driver changes their order according to the worker position. A check of the native link count before and after the reporting block verifies that installation has completed before the repeated interval.

Four deployments allow a direct comparison of two decisions. The first decision concerns the application. The second concerns the selected file.

| Policy | Application compiled on entry | Selected library file compiled on entry |
| --- | --- | --- |
| VM | No | No |
| Entry | Yes | No |
| Selected | No | Yes |
| Both | Yes | Yes |

Each deployment occupies each worker position once per campaign. The order offsets are 0, 1, 3 and 2, with the starting policy rotated across four rows. This balances position and ensures the distinct ordered pairs of neighboring policies are represented. It does not eliminate differences between two independently prepared images or between times of day. The driver records all of these observations so the two campaigns can be read separately.

A paired change uses one observation of each deployment in the same rotation. For example, if `Sᵢ` and `Vᵢ` are elapsed block times in the selected and VM workers of rotation `i`, the statistic is the median of the values `Sᵢ − Vᵢ`. Subtracting the two marginal medians can give a different number.

### Results on the reserved x64 timing resource

| Campaign | VM median block | Selected median block | Median of paired changes | Smallest and largest changes |
| --- | ---: | ---: | ---: | ---: |
| r11142 | 10.470 s | 11.273 s | +0.843 s | +0.450 to +1.109 s |
| r11144 | 9.477 s | 11.147 s | +1.651 s | +1.552 to +1.776 s |

The direction agreed across all eight comparisons. Across the complete set the median increase was 1.331 seconds per thousand requests. The median increase in process CPU consumption over the block was 1.332 seconds. The difference in lifetime peak resident memory was positive in all eight pairs, with a median increase of 34.28 MiB. The median difference in the workers' empirical p99 response times was +3.60 milliseconds. This last quantity is descriptive. Each worker has only ten observations above its empirical 99th percentile.

The program did change substantially. The following changes were the same in every pair apart from floating-point representation of per-request averages.

| Quantity per report | Selected minus VM |
| --- | ---: |
| VM dispatches | −9,468 |
| Calls accounted by the machine | −702 |
| Native invocations | +1,416 |
| Runtime services | +1,848 |
| Packed input words | +4,128 |
| Published output words | +1,968 |

Two linked units accounted for 181,632 live executable bytes. The number of Lisp heap allocations and the number of collections were unchanged in each paired block. A difference in V8 allocation, object lifetime, layout or collection is still possible. The Lisp counters cannot measure those costs.

The selected file also increased elapsed time if the application was already compiled on entry. The paired median increase was 1.265 seconds per thousand requests. The result is therefore robust to this change in the surrounding deployment under the measured conditions.

### What a cost model can and cannot infer

The estimated reduction in VM work is known. The total observed time difference is known. The cost of each eliminated instruction and every newly introduced invocation is not separately identified. Instructions have different costs. Transferring a frame can change locality, the representation of a packet, the amount of work remaining for a host primitive and the ability of the JavaScript engine to optimize the surrounding code.

A useful inequality for adopting a deployment is the following.

```text
saving from removed work
    > extra activation, service, transfer and residual work
      + preparation cost amortized over the expected requests
```

The deployment loses even during the repeated phase in the two campaigns. Under that observed rate, a positive extra preparation cost has no finite recovery point relative to the VM. The same statement need not hold for a different implementation of reads or of the call protocol. The experiment tests a particular path, image population and implementation.

## Locating processor work with an independent observation

Exact activity counts cannot identify how much processor time each kind of work consumed. The second instrument samples the running JavaScript process with the local Node inspector. A probe in `r11199` verified the required completion behavior and sample vectors on the target build. The sampler starts when the client asks for the statistics preceding REPORT and stops at the following snapshot. It is confined to diagnostic workers. The setup and teardown of the profiler are outside the timed request block, although its own observation interval extends slightly past the boundaries of the block.

For each sample the profile supplies a leaf node and the call stack leading to it. The reader constructs separate views by leaf, by leaf's source file and by the closest enclosing machine action. There is one observation per view for each sample. A source file and the corresponding leaf in that file must never be added together. Unlabelled frames remain in the denominator.

The campaign `r11209` crossed the deployment choice with the presence of the profiler. Four measured orders generated 16 independent workers. Each comparison verified equal execution counts, transfers, linkage and Lisp allocations between sampled and plain workers on the same policy. Profiling increased the elapsed block by a median 585 milliseconds on the VM and 523 milliseconds on the selected policy. This measurable perturbation is why the first two campaigns determine the performance result.

| Sampling category | VM median share | Selected median share |
| --- | ---: | ---: |
| All leaves in `machine.ts` | 44.55% | 37.45% |
| All leaves in `heap.ts` | 28.99% | 22.65% |
| All leaves in `native-frame.ts` | absent on this path | 8.25% |
| V8 row labelled garbage collector | 1.82% | 1.85% |
| `Machine.step` | 23.62% | 16.87% |
| `Machine.drive` | 8.62% | 8.78% |
| `Heap.kind` | 7.96% | 6.40% |
| `Heap.get` | 5.35% | 3.75% |
| `Heap.indexed` | 4.49% | 3.20% |

The file shares show that the interpreter and ordinary data access deserve separate attention. At the function level, `Heap.kind` classifies tagged words and consults heap metadata for handles. `Heap.get` and `Heap.indexed` resolve and validate an indexed field. These functions operate during ordinary program execution. The collector additionally traverses roots and marks and compacts objects. Some of the tracing work lies in callbacks supplied by other components. Neither the entire heap file nor the row labelled garbage collector alone measures all the cost of Lisp collection.

The selected workers show the work required to move data between representations. The median leaf shares for `publish` and `pack` were 4.74% and 3.52% respectively. The median share for unlabelled leaves was 4.83%. A JavaScript sampling profile cannot reliably identify all machine instructions executing inside a linked target. Assigning the unlabelled share to a particular compiler optimization would introduce an unsupported conclusion.

## Engineering decisions

The design consequence is that observation, selection and semantic eligibility must be separate operations. Observation measures what a particular installed program did. Selection decides which code deserves the cost of compilation. Eligibility determines under what conditions the replacement can execute without changing behavior. A decision at one stage cannot discharge the obligations of another.

- **Guarded operations.** Count the reads and comparisons for which a service can be avoided. Preserve bounds and type checks, current function bindings and the visibility of mutations. Count the additional words required to supply those facts.
- **Continuation handling.** Follow a callee into a separately linked function and back. A successful return that stays in the generated protocol can have a different cost from publishing the caller and letting the runtime resume it. Record the disposition of both paths.
- **Feedback.** Bind selection to the exact program and make the observation reusable across a matching restore. Check a changed workload, charge preparation, and verify that a changed program cannot silently inherit another image's profile.
- **Qualification.** Repeat the decision with a program whose inputs and answers were frozen independently. Show the VM, the earlier native implementation and the new deployment together.

For the measured release, the default remains VM execution with explicit compilation where there is positive evidence. The most informative negative result is that even a large and precisely verified reduction in dispatches gave the wrong ranking for this workload.

## Reproducing the result

The implementation lives in the compiler repository under `ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl`. In `apps/common-lisp/src/world/machine.ts`, follow `installPools`, `invoke`, `drive` and `step`. Look in `native-frame.ts` for the state copied at the execution boundary. The observer, the policy, the uninstrumented consumer, the sampler and the independent readers are separate files in the ticket. The original data is small enough to replay without access to a live application or a timing host.

```sh
ticket=ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl
python3 -B "$ticket/scripts/03-audit.py" | cmp - "$ticket/sources/03-replay.tsv"
python3 -B "$ticket/scripts/02-read.py" --work "$ticket/sources/01-census-x64.txt"
python3 -B "$ticket/scripts/02-read.py" --pairs "$ticket/sources/clperf08-replicate.jsonl"
python3 -B "$ticket/scripts/04-read.py" "$ticket/sources/clperf08-samples.jsonl"
```

The audit validates the compressed diagnostic records, the response hashes, worker order, program identities, paired tables and the timing receipts. New measurements use the ticket-local Gate configuration and uu's reserved resource. The earlier release experiments in [[Projects/2026/12/16/PROJECT REPORT - CTK-CL-PERF-07 - Where a compiled Common Lisp program spends its time|CTK-CL-PERF-07]] and the separate study of collector roots in [[Projects/2026/12/16/PROJECT REPORT - CTK-CL-GC-01 - Why a Lisp collector scans installed programs|CTK-CL-GC-01]] provide the reference points for interpreting startup and heap behavior.
