---
Title: Measuring the cost of compiling and running Common Lisp programs
Ticket: CTK-CL-PERF-01
Status: active
Topics:
    - testing
    - tooling
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: A matched compiler, startup, execution, memory and workload study of the merged Lisp implementation.
LastUpdated: 2026-12-16T11:37:18.4751571-05:00
WhatFor: Explain the implementation and interpret the measured evidence
WhenToUse: During review or before using these results in another workload
---

# Measuring the cost of compiling and running Common Lisp programs

In the first experiment two loops evaluate the same integer expression 256 times. One loop takes 4.57 microseconds. The other takes 3,534 microseconds. They accept the same argument, produce the same result and use the same compiler, optimization plan and processor. The second loop calls a named Lisp function.

A separate experiment restores a saved application and processes a small log file. Compiling selected functions on their first call delays the first report by 235 to 645 milliseconds across the two worker orders. Calling the same functions again does not recover that expense in the observed interaction.

These results concern two different quantities. The first asks how much time one execution takes after initialization. The second asks how long a caller waits. A compiler policy needs both quantities and an estimate of how often the caller will use the code before discarding it. This chapter develops measurements that keep the quantities separate. The implementation and the original data are in the `compiler-toolkit` repository under `ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/`.

## What the compiler builds

A Common Lisp file contains forms. Evaluating a form can define a macro that changes how a later form expands. It can also update a function binding or install a definition in a package. These operations affect the order in which a compiler can do its work. Measuring the cost of translating one arithmetic expression would omit much of the work of installing a file.

The toolkit uses a `Session` as the owner of the running Lisp environment. A world supplies packages, symbols and a heap. Compiling a form yields a Core program that records lexical binding and control information. A compiled file can carry relocatable programs to a new session. The receiving session installs the programs, binds their literals to live objects and obtains verified bytecode. Each code pool keeps the data that its functions can reference. Bytecode supplies a common execution contract even when a program subsequently runs on the processor.

```text
Lisp source
    │  read, expand, resolve bindings and control
    ▼
Core programs ────── compile-file ──────► portable artifact
    │                                         │
    └───────── immediate evaluation ────┐      │ relocate and load
                                      ▼      ▼
                                   verified bytecode
                                      │      │
                   machine dispatch ◄─┘      └──► native flow and sites
                          ▲                                │
                          │                                ▼
                          │                          Mid program
                          │                                │
                          │                          lower and link
                          │                                ▼
                          └──── service at a known PC ── generated region
```

The bytecode machine uses the host implementation of the instruction dispatcher. Native deployment analyzes the bytecode and emits Mid, an intermediate representation with explicit values and control-flow edges. The backend selects instructions and allocates registers. The loader makes the linked code callable. A generated region operates on a bounded array of 64-bit words supplied for one invocation. At a runtime service it returns control to the machine. The machine might allocate an object, resolve a callable, move several values into a new frame or transfer control to a handler. The region boundary therefore has a cost even if the generated arithmetic takes very little time.

In `apps/common-lisp/src/world/`, read `bytecode.ts` for the instruction set, `native-flow.ts` for the analysis of reachable instructions, `native-sites.ts` for the choice of guarded operations, `native-transfer.ts` for the inputs at each continuation and `machine.ts` for the service loop. The mapping from one representation to the next is visible in `native.ts`. The same division of responsibility is useful when reading the measurements. A large linking cost suggests a different experiment from a large number of service calls.

## Define the unit of measurement first

The scalar experiment starts a fresh process to build an artifact, then starts separate processes to load it. The CTK deployments share the same CTK file within each rotation. SBCL builds its own file from the same source. This separates the time to make the file from the time to prepare the particular executable representation. It also means that the two build times describe different products.

| Worker or phase | Work charged to the measurement |
|---|---|
| Process startup | Launch through the initial protocol response |
| Build | Compile the common source to the implementation's file format |
| Load | Install that file with the chosen execution policy |
| First | Execute the specified case once, including remaining initialization |
| Steady | Execute a separately measured batch after choosing its repetition count |
| Process resources | Peak resident set, faults and process CPU accounting |
| Profile | Observe passes in another process using the same compilation path |

For a batch with elapsed time `W` and `N` completed requests the reported mean within that batch is `W / N`. The summary takes the median of those per-worker values over orders. The first request remains a separate observation. The worker also executes control operations such as collection and a protocol ping. Adding the measured load and first phases estimates their combined cost. It leaves out collection, transport probes and process startup. In the application experiment a parent process instead records the arrival of the first answer directly.

The scalar measurements are Gate request `r10551` on uu, an x86-64 machine. The code was revision `9b64a50` on snapshot `6d15e04c6c28f304`. The two implementations used Node 24.18.0 and SBCL 2.1.11.debian. The request recorded 928 rows from 52 workers. Six rotations place each deployment in each position. In each rotation two additional workers build the files. Four more workers collect compilation profiles separately. The count follows from `6 × (6 + 2) + 4`. One process running a large number of iterations still supplies a single observation for its position.

### What each deployment controls

The VM deployment executes verified bytecode. Ordinary native execution accepts primitive and small function specializations but declines the whole-loop transformation. Combined native execution accepts the full default set. Entry delays compilation until a call into a definition. The baseline Mid plan uses another selection of compiler passes on the same selected Lisp operations. SBCL supplies an independent reference implementation.

```ts
import { Session, native, onEntry } from '@go-go-golems/ctk-common-lisp'
import { nativeWindow } from '@go-go-golems/ctk-run/window'
import { mid } from '@go-go-golems/ctk-mid'

const eager = native(nativeWindow).plan(mid.standard)
const withoutLoops = native(nativeWindow)
  .specialize(site => site.kind !== 'loop')
const delayed = onEntry(native(nativeWindow)).when(entry => entry.id !== 0)
const session = new Session().use(delayed)
const before = session.describe().native
const policy = delayed.help()
session.close()
```

The selection callback for a specialization runs at compilation. An entry predicate runs when a pending program is entered. Reading the counters leaves the installation unchanged. These distinctions permit a direct control for one optimization and a separate control for the time at which compilation occurs.

### How much work precedes a call

| Median | CTK | SBCL |
|---|---:|---:|
| Compiler process startup | 774.51 ms | 10.57 ms |
| Build wall interval | 26.14 ms | 6.43 ms |
| Build CPU interval | 24.46 ms | 6.40 ms |
| File size | 24,576 B | 5,546 B |
| Compiler peak resident set | 138.15 MiB | 31.75 MiB |

Startup dominates the small CTK compilation. Reducing the body of the build phase by its entire measured 26 milliseconds would still leave most of the fresh process cost. A resident compiler can amortize some of the startup expense. It also retains a live environment whose contents and memory must be controlled.

| Program deployment | Load | First inline call at size 1 | Peak resident set |
|---|---:|---:|---:|
| VM | 13.48 ms | 1.375 ms | 148.81 MiB |
| Ordinary | 748.06 ms | 1.073 ms | 196.06 MiB |
| Combined | 923.59 ms | 0.431 ms | 273.57 MiB |
| Entry | 13.48 ms | 261.264 ms | 244.65 MiB |
| Baseline Mid | 1,030.91 ms | 0.420 ms | 252.51 MiB |
| SBCL | 0.254 ms | 0.019 ms | 43.80 MiB |

Eager combined load created nine linked units totaling 132,080 bytes. Entry load created none. The later first-use measurements find eight links in entry workers across the cases. A producer that reports just the 24,576-byte file omits a deployment cost. A measurement that starts after load omits the largest eager cost.

The process peak covers calibration, the remaining workloads and their allocations. Repetition counts differ between workers because the calibration step seeks a measurable batch. This design gives useful elapsed intervals and weakens any claim that a higher process peak is exclusively the cost of one representation. A memory experiment should use identical allocation and retention schedules and separate live Lisp storage, JavaScript objects, typed arrays, linked code and resident pages.

## Why a source-level call changes the result

Here are the equivalent loop bodies from the frozen corpus. In both versions iteration i adds the square of i and the square of n − i to the running total. All measured arguments in this example fit the integer range handled by the generated operations.

```lisp
(defun affine-norm (x y) (+ (* x x) (* y y)))

(defun numeric-batch (n)
  (let ((total 0))
    (dotimes (i n total)
      (incf total (affine-norm i (- n i))))))

(defun inline-batch (n)
  (let ((total 0))
    (dotimes (i n total)
      (let ((j (- n i)))
        (incf total (+ (* i i) (* j j)))))))
```

The named version has an extra semantic obligation. Lisp code can replace `AFFINE-NORM`. A transformation that embeds the old body must establish which definition is in effect and whether a call should have an observable effect such as tracing. In the measured revision the compiler can prove a small arithmetic implementation of the callee. The loop still executes the operations surrounding each call through the general service protocol.

Three counters help distinguish these cases. An **entry** starts execution of a linked function. A **region** is one request to advance a frame until the next machine operation. A **target invocation** calls generated code. A region starting directly at a machine service can issue its request immediately. It need not invoke generated code. A single entry can involve many regions.

| Per completed call at n = 256 | Arithmetic inside loop | Named helper |
|---|---:|---:|
| Generated invocations | 1 | 2,054 |
| Regions | 1 | 2,830 |
| Successful whole-function or loop specializations | 1 | 256 |
| Elapsed time in combined deployment | 4.57 µs | 3,533.71 µs |

The named case entered 257 functions. It moved 4,615 Lisp words into generated regions and published 2,822. Counts of successful specializations can therefore rise while total execution time rises by a large factor. A useful decision criterion is the total number of transfers eliminated per completed calculation, together with the elapsed time of that calculation.

The following table uses the steady wall interval in microseconds per completed call. The inputs in each row are identical across columns. The independent auditor enumerates the arithmetic answers and checks the resulting batch sums.

| Case | VM | Ordinary native | Combined native | SBCL |
|---|---:|---:|---:|---:|
| Inline, 1 | 18.45 | 21.58 | 2.85 | 0.0153 |
| Inline, 16 | 209.06 | 183.82 | 3.05 | 0.145 |
| Inline, 256 | 3,214.56 | 2,774.54 | 4.57 | 2.11 |
| Named helper, 256 | 3,635.20 | 3,502.01 | 3,533.71 | 2.64 |
| Triangular sum, 256 | 1,559.39 | 1,577.96 | 3.48 | 1.30 |
| Nested simplex sum, 256 | 214,208 | 314,977 | 116.95 | 114.34 |
| Integer line traversal, 256 | 4,034.13 | 4,592.39 | 5.12 | 2.63 |
| Integer promotion, 256 | 1,373.26 | 1,824.94 | 1,841.27 | 1.02 |
| Visible list update, 256 | 2,578.57 | 4,370.84 | 4,497.07 | 1.04 |

The nested sum performs many additions per invocation. Once the full loop runs in a region its dispatch overhead is small relative to the arithmetic. A conclusion about general speed relative to SBCL drawn from this row would be wrong for both of the last two rows. Promotion deliberately crosses a representation boundary. The list update mutates an object that can be observed. Repeating the operation from its initial state after a late guard failure would need a proof that no effect is duplicated. Those two cases constrain how far the arithmetic optimization can be applied.

### From a time difference to a decision

Consider a process that has already paid the cost of starting the runtime. Let D be the additional load time in microseconds for combined deployment, and S the steady time saved per call relative to the VM. Under a constant workload assumption, the additional cost after n calls is `D − nS`. When D is positive and S is positive, the first integral n at which this difference is nonpositive is `ceil(D / S)`. When S is zero or negative there is no load-only recovery under that model.

Compute these values within each order. Taking the difference of the summary medians would destroy the pairing. A simple implementation is

```text
for each rotation:
    d = native.load_us - vm.load_us
    for each case:
        v = vm.batch_us / vm.completed
        c = native.batch_us / native.completed
        record d, v - c
        if v > c:
            record ceil(d / (v - c))
        otherwise:
            record "never" for this rotation
```

In `r10551` the combined deployment recovered its extra load expense at 269 to 310 inline calls of size 256 in this model. With a single iteration per call it took 54,957 to 67,412 calls. The nested sum required five calls in every order. The visible store and integer promotion never paid for the extra load. The named function gave five positive savings, with payback between 2,742 and 9,688 calls, and one negative saving. On the earlier snapshot `r10529` that case was slower in all six orders. The historical run used a different timing CPU and a working snapshot. The high transfer counts reproduced. The sign of the small end-to-end advantage did not.

This calculation excludes the first-call premium, late compilation, garbage collection outside the measured phases, changing input distributions and invalidation. For example, after an edit, some or all of the previous installation cost can recur. A selector that makes its decision on function name and call count alone can overestimate how often the next installed body will execute.

## What a pass profile can establish

Instrumenting the compiler changes the work being measured. The worker protocol has a separate profile mode, and the evidence index records that mode on the worker. The combined load profile recorded 228.42 ms of self time for allocation and emission, 124.30 ms for assembling nine windows and 116.30 ms for cleanup simplification. The loader accounted for 78.75 ms. These numbers locate costs in this instrumented run. They should not be subtracted from elapsed time measured in another process.

The SSA verifier ran 102 times and changed no IR. The Mid verifier ran 68 times and changed no IR. Their job is to detect invalid programs. The unrolling pass also reported no changes across 34 runs with 13.93 ms of self time. That observation supports a controlled experiment in which the pass is omitted from a derived plan, all the results are checked, and load and execution phases are measured again. It gives no estimate of the pass's value on a new application. Verification and transformation have different success criteria even when their change counters are identical.

## Testing the conclusion on a separate application

The repository includes an event report in `apps/common-lisp/examples/event-report/`. A regular expression supplied by CL-PPCRE extracts a service name, a status and a duration from each valid input record. Alexandria supplies statistical operations. Six of the seven lines match. The third line must be reported as invalid. The program produces a summary for each service, including the number of slow requests. A macro defines the duration threshold used by the parser.

An application can return a plausible total even when a capture is wrong. To test the scanner independently, the driver computes the start and end offsets from the token boundaries of each line. It compares the entire sequence of matches, including the absence of a match for line three. It also checks the printed report against fixed results. Gate request `r10606` ran these checks on uu and bling. A separate SBCL process on uu rebuilt the application and printed the before and after results.

```text
producer    bootstrap → load → settle features → warm load → save image
             │
             ├─ copy image and cache → VM restore → first report → repeat → scan
             └─ copy image and cache → selected native restore → same operations

each copy   edit rules and preserve the timestamp
             → compile rules, parser and summary → report
             → load without rebuilding → report → close
```

The producer establishes the features available to the Lisp reader before saving its world. A change to these features can affect subsequent compilation even when a source file has not changed. Each worker receives a private copy of both the image and the file cache. A worker edits the cutoff from 400 to 200 milliseconds and restores the file timestamp. The system must notice the content change and recompile all three affected components. The number of slow requests for the API service changes from one to two. The ledger and worker summaries stay unchanged. A further load compiles no files.

The independent timing request `r10619` used revision `6ae49ca`. Both workers used the same initial image in each of the two execution orders. The parent clock starts before launching the process and stops at the first printed answer marker. The phase clocks inside the worker isolate individual operations.

| Measurement in milliseconds | VM first in order | Native second | VM second in order | Native first |
|---|---:|---:|---:|---:|
| Process through first answer | 2,203.85 | 2,848.43 | 2,684.59 | 2,919.18 |
| Restore phase | 1,456.26 | 1,460.23 | 1,837.64 | 1,473.25 |
| First report phase | 88.02 | 728.52 | 89.90 | 789.21 |
| Immediate second report | 42.22 | 45.91 | 40.56 | 66.71 |
| Edit and reload | 4,205.16 | 4,277.90 | 4,263.22 | 4,972.51 |
| First report after edit | 13.48 | 346.29 | 14.38 | 457.04 |

The native selector chose application functions. The first report linked eight units. The edited load linked one, and the next report linked seven more. Each report used 301 invocations and 427 regions, with 577 incoming words and 714 outgoing words. The direct scan of the library's regular expression used zero native invocations under this policy. A faster implementation of the selected arithmetic would leave that scan unchanged. The original hypothesis that a small selected application would recover its setup expense quickly has no support in these interactions.

The two orders give each policy a turn in each position. They supply little information about the distribution of delays in a long-running service. The state log for this trial also records activity on other CPUs in the timing CPU's group, with a maximum reported neighbor utilization of 12.9%. The precise difference between two nearby wall intervals should carry less weight than the reproduced linking and invocation counts.

## Accounting for a complete Lisp system

The third study uses a small system under ASDF, the package that plans and executes build and load actions for Lisp components. The application has a mutable counter. Installing the application establishes a known initial value. Two calls must yield 41 and 42. Saving an image after these calls changes the next two expected answers to 43 and 44. These results establish that restoration preserved the live state. The worker checks the compiled and loaded file lists as well. A correct counter with an unnecessary rebuild would describe a different workload.

Gate request `r10546` ran to completion in 42 minutes on CPU 15 of uu. The 984 records cover one producer and 72 additional processes. Six policies rotate through six positions, once for a cold source installation and once for restoration. Each restore uses the same 4,545,164-byte image. The producer's SHA-256 digest is recorded alongside the worker receipts. This shared input removes variation from generating an independent image for each deployment.

| Policy | Cold through first answer | Restored through first answer | Linked before first restored call | Restored process peak | Later ASDF load |
|---|---:|---:|---:|---:|---:|
| Bytecode VM | 17.07 s | 1.65 s | 0 | 303 MiB | 0.345 s |
| All eager | 102.56 s | 45.38 s | 1,052 | 1,415 MiB | 0.567 s |
| All on entry | 116.62 s | 1.86 s | 0 | 429 MiB | 9.020 s |
| Definitions on entry | 59.40 s | 1.83 s | 0 | 429 MiB | 8.706 s |
| Application eager | 19.09 s | 2.44 s | 11 | 324 MiB | 0.375 s |
| Application definitions on entry | 17.65 s | 1.82 s | 0 | 310 MiB | 0.560 s |

All times and peaks in this table are medians across six orders. Cold installation executes the system's own bootstrap code. An entry selector admitting every program therefore compiles most of the programs that eager installation compiles. Both policies had linked 2,291 units by the first cold call. On restoration the first call needs very few units. Each of the on-entry policies linked just one by the end of that call. This is why the same choice can help one sequence dramatically and do little for another.

There is a second complication. A later request to load the already current system still executes the dependency manager. The unrestricted on-entry worker reached 176 links by the end of the study. The application-only on-entry worker reached two. Timing only the first request would conceal much of that difference. The measured steady calls on this small counter took 17.42 µs on the VM and 27.88 to 29.54 µs across the native policies. The observed application gives no steady savings to repay additional compilation.

### An audit trail for the measurements

The experiment stores original JSON Lines streams and the scheduler's timing records. A new offline script calls the three workload auditors before projecting the records into tables. It checks for a successful Gate result on the recorded snapshot, a consistent label and revision and a successful timing envelope. A separate digest identifies each complete JSON Lines stream. The application also records a digest of its source inputs. The ASDF study records the shared image digest. The older harness did not record a separate source hash in its rows. The index leaves that field empty of data, represented by a dash.

```text
04-requests.tsv    request → label, revision, snapshot, CPU, digests
                           │
04-workers.tsv             └─ worker → mode, role, engine, order, resources
                                       │
04-phases.tsv                          └─ ordinal → line, phase, answer, counters
```

Follow worker `r10551-4` in the index. It is the combined program worker in rotation zero. Filter its rows to the steady phase, case `numeric` and size 256. The elapsed interval and invocation count are totals. Divide each by the completed count to recover the per-call quantities. The line number points back to the original JSON for the full per-operation request breakdown. In the event study the phase ordinal also matters, since each line contains the entire process record. Cumulative counters in that record are differenced at adjacent boundaries. A resident reading or a peak must remain an observation at a point.

To reconstruct the tables from the repository root, use the following offline commands with an ordinary Python interpreter and assertions enabled.

```sh
base=ttmp/2026/12/16
ticket=$base/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution
python3 "$ticket/scripts/04-index.py"
python3 "$ticket/scripts/01-payback.py" "$ticket/sources/clperf01-scalar.jsonl"
python3 "$ticket/scripts/03-events.py" audit "$ticket/sources/clperf01-events.jsonl"
python3 "$base"/CTK-CL-RET6--*/scripts/05-summary.py "$ticket/sources/clperf01-system.jsonl"
```

The repository keeps the scalar loop source and validation rules in the CL-022 ticket's `scripts/03-workload.lisp` and `scripts/04-summary.py`. The system study reuses the CL-017 protocol and RET6's `scripts/04-measure.py`. The application worker is `scripts/03-events.mjs` in this ticket. Repeating a timed run requires the matching revision and its Gate timing configuration. Running the old scalar validator on a compiler that deliberately eliminates helper invocations would fail a mechanism check. Preserve that check for the control and derive the new expected mechanism independently.

### What remains unresolved

The comparison also identified an unrelated problem in the historical formatted-output control. The mixed-case test expected SBCL to uppercase the characters åø, while the toolkit's declared case mapping in this path is ASCII. The new driver records the exact result of each implementation and adds a separate ASCII example. The independent field sweep still reports 281 equal results and 42 differences among 323 pairs. This change corrects an expectation and preserves the discrepancy for language work.

The prior named conformance comparison of requests `r8844` and `r10231` found 21,818 passes, ten failures and two omissions among 21,830 names in each of four configurations. The names and diagnostics agreed. A fresh comparison is required after changing execution or memory management. These historical counts do not qualify the new code.

The strongest opportunities are now specific. The helper case needs a proof across a live function binding. Startup needs a way to select and group compilation units using expected reuse and lifetime. The promotion and allocation cases need more efficient transitions between generated code and the machine. Each proposal has a control workload where it should help, an application where the benefit is uncertain, and a correctness obligation that can be checked independently of elapsed time.
