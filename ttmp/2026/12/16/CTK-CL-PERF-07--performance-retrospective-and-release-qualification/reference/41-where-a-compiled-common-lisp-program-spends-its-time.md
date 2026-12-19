---
Title: Where a compiled Common Lisp program spends its time
Ticket: CTK-CL-PERF-07
Status: active
Topics:
    - testing
    - tooling
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: An integrated study of compiler cost, runtime transitions, memory ownership, application latency and language qualification on two architectures.
LastUpdated: 2026-12-16T13:45:07.82788229-05:00
WhatFor: Explain the implementation and interpret the measured evidence
WhenToUse: During review or before using these results in another workload
---

# Where a compiled Common Lisp program spends its time

The same native compiler can finish a 256-iteration integer calculation in 6.98 microseconds and take 117.5 microseconds to sum the integers from one to sixteen. The second function makes a single pair and reads its first field at the bottom of a recursive call. In the measured implementation, that small change determines which part of the system has to complete the computation.

This article examines the integrated Common Lisp compiler in `compiler-toolkit`. It follows a call from its source form to machine code, accounts for the work done when execution returns to the language runtime, and uses that account to choose how to deploy an application. The central engineering question is how much useful work the next compilation or transition will enable. Answering it requires measurements of the actual application as well as controlled examples.

## Reading a timing result

The comparison starts with the merged implementation at `ab414dc` and a fixed integrated compiler at `e544e74`. Both implement a persistent Lisp world with live function bindings, verified bytecode, native compilation and a saved-image format. The integrated compiler adds mechanisms for eliminating selected calls, keeping nested calls in generated code, sharing libraries, compacting heap metadata and reusing executable products. A single revision comparison measures the combined effect. To understand any individual mechanism we must also be able to omit it while holding the other decisions fixed.

The initial methodology is in [[Projects/2026/12/16/PROJECT REPORT - CTK-CL-PERF-01 - Measuring the cost of compiling and running Common Lisp programs|CTK-CL-PERF-01]]. For this study I used three types of observations.

- **Workload comparisons** run equivalent programs and validate answers. The Linux x86-64 timing host, uu, ran the throughputs and launch studies in Gate's reserved timing class. The Linux AArch64 host, bling, supplied independent correctness evidence. All elapsed performance comparisons here are from uu.
- **Interventions** change one choice such as the expression at a recursive leaf, the grouping of program pools, or the time when a receiver compiles an installed definition. Work counters check whether the intended path actually ran.
- **Qualification** compares the status of every registered language test, the diagnostics of failing cases and the behavior of complete installed systems. The correctness of a faster program remains an independent requirement.

The timed scalar and recursive runs used Node 24.18.0 and SBCL 2.1.11.debian. A process compiles a source artifact and separate processes load it. The program worker calls a named function with a fixed integer argument and verifies the aggregate answer. The driver increases the count until the estimated command round trip or a millisecond of clock uncertainty contributes at most one percent of the intended batch time. It requests a collection and then measures a fresh batch of that length. This procedure controls the fixed command cost. Effects of JIT compilation, interruption and collection can still change the measured duration.

A batch gives elapsed time per completed calculation. The median of several such observations is useful for comparing steady costs. A response percentile requires the actual duration of each request. The later application experiment uses a different protocol for that reason.

For paired effects, let `a[i]` be an observation of a baseline policy in order `i` and `b[i]` the candidate observation from the same order. The reported paired change is `median(b[i] − a[i])`. A table showing the two independent medians can therefore differ slightly from the reported change. The sample ranges in this report describe the runs that actually occurred. They do not predict the full distribution of future deployments.

## The representation of a pending call

A Lisp source file contains top-level forms. The frontend resolves names and expands macros in a world that can change while the file is being processed. It produces a resolved representation called Core. The bytecode compiler lowers this representation into a program containing instructions, functions, lexical binding descriptions and literals. A verifier determines the legal instruction boundaries and checks the stack and control state a function can have at each reachable point.

A program pool is the installed unit of code and literals. An argument or local variable can refer to a word in the Lisp heap. A function binding also holds a word. Replacing the binding changes the target of a later name lookup. A closure saved before that change can still refer to the original function, whose program must remain available.

The bytecode machine already knows how to represent suspended work. An activation contains the current function, arguments, lexical slots, pending value packets, active control regions and the instruction position. A packet is the ordered list of values produced by one evaluation. A packet can be empty. Keeping only the first value loses information that a multiple-value consumer may use later.

The native backend uses much of the same information. `Native.extend` in `apps/common-lisp/src/world/native.ts` adds stages to a graph. A stage is evaluated when a client needs its result. The graph records the dependency of each decision on its inputs.

```text
Core ────────────► integer proof ────────┐
                                         ▼
verified bytecode ─► control flow ──► candidate sites ──► transfer plans
                                         │
                            checked sites and stack plans
                                         │
                                    Mid program
                                         │
                           selected optimization passes
                                         │
                           checked Run window and linker
                                         │
                         executable entry and local mapping
```

The integer proof can establish a safe fixed-width path for a restricted body. Flow analysis computes the locations of values, possible successors and the effects that require runtime support. Site selection combines these facts with the current definition lookup. Verification and the frame plan determine what generated code may access. Mid is the representation chosen for this lowering. Other compiler clients can choose a different representation without changing the toolkit's stage graph.

A Run window is an entry into compiled code using a bounded array of 64-bit words. `Machine` supplies the active state. Generated code executes a region and reports the next operation, or finishes the function. The machine can handle a request and enter compiled code again. One source call can therefore account for many generated invocations.

### What an allocating leaf changes

The following two definitions have equal integer results on the measured inputs. Their last operations differ.

```lisp
(defun descend-batch (n)
  (if (zerop n) 0 (+ n (descend-batch (1- n)))))

(defun allocate-batch (n)
  (if (zerop n) (car (cons 0 nil))
      (+ n (allocate-batch (1- n)))))
```

At depth sixteen the leaf has sixteen waiting callers. The suspended addition in each caller needs the current value of `n` and a position at which to receive the recursive result. The bounded native stack represents this information in a fixed layout. If all operations remain eligible, a single invocation can perform the descent, the additions and the final return.

In `allocate-batch`, `CONS` requests a service. A collector might run while the service creates the pair. It needs a precise set of live Lisp references. A condition might enter the debugger, which needs the live arguments and lexical variables. A nonlocal exit might cross a pending block. Those observations depend on the suspended callers even though the visible source operation is confined to the leaf.

```text
native records at the first service      machine frames after publication

n = 16, waiting at call             ───► receive child value, then add 16
n = 15, waiting at call             ───► receive child value, then add 15
             …                                        …
n =  1, waiting at call             ───► receive child value, then add 1
n =  0, operands of CONS ready      ───► perform CONS, then evaluate CAR
```

There are two operations in the conversion. `publishStack` in `apps/common-lisp/src/world/native-stack.ts` checks the segment depth, the recorded program positions, each caller's allowed target and the continuation identity. It decodes the arguments, active slots and packet prefix of each live frame. `Machine.adopt` in `apps/common-lisp/src/world/machine.ts` updates the existing root activation and creates machine frames for its suspended children. The machine registers the live words before constructing the identities required for control transfers.

```text
for each saved frame from the root to the leaf
    validate the current function and legal service position
    recover arguments, local values and pending packets
    if the frame is waiting for its child
        resume after the call when the result arrives
    otherwise
        keep the current instruction and its operands
    make the activation visible to the runtime

for each live control region
    restore its scope or block identity
perform the requested operation exactly once
```

Reconstructing a suspended call means converting its saved state into this second representation. No Lisp expression needs to be evaluated a second time. This distinction matters whenever some earlier expression modified a binding, wrote to a stream or invoked a user callback. A valid continuation preserves those effects.

## Separating service cost from garbage collection

The first comparison uses the same compiler, image protocol and runtime on all four orders of Gate request `r10991`. The stack configuration adds a budget of 8,192 words, the number of 64-bit words in a single 64 KiB Mid memory page. This is an explicit experimental budget. It bounds the generated segment and leaves the language machine responsible for further calls.

| Operation | VM µs | Native with ordinary calls µs | Native with stack µs | SBCL µs |
|---|---:|---:|---:|---:|
| Binary recursion at depth 12 | 3,329.13 | 5,332.93 | 24.22 | 2.477 |
| Sum at depth 16 | 126.53 | 191.97 | 7.61 | 0.0919 |
| Sum at depth 256 | 2,234.27 | 2,655.81 | 13.33 | 1.307 |
| Indirect call at depth 16 | 174.06 | 233.01 | 8.33 | 0.0998 |
| Multiple values at depth 16 | 194.22 | 231.47 | 9.59 | 0.1229 |
| Sum with one allocated leaf at depth 16 | 137.23 | 189.57 | 117.51 | 0.1176 |

The binary recursion executed 464 nested calls within one generated invocation. The ordinary native deployment needed 1,394 invocations. The allocating version of the sum needed 19 invocations even with the stack enabled. It published 17 frames and issued two primitive call requests. This is one reason an execution engine capable of native arithmetic can remain slower than a VM on some inputs. More of the operation occurs in preparation, transfer and resumption than the final arithmetic suggests.

The existing worker, `41-ctk.mjs` in the CL-016 ticket, measures the CPU interval of `Heap.compact` and records the bytes added to the Lisp arena. For the four calibrated stack batches of `allocate-batch(16)`, the totals give a useful upper bound on the benefit of reducing the observed Lisp collector time alone.

| Observation | Value |
|---|---:|
| Completed calls | 14,336 |
| Lisp arena allocation | 344,064 bytes |
| Lisp collections | 7 |
| CPU time inside the Lisp collector | 44.160 ms |
| CPU time in the four batches | 1,655.737 ms |
| Fraction inside the Lisp collector | 2.67% |

The 24 bytes per result consist of the pair's handle word and its two fields. The JavaScript objects representing arguments and continuations are outside this accounting. Two of the batches recorded no Lisp collection and took 122.76 and 104.88 microseconds per result. Reducing the measured collector interval to zero while keeping all other work fixed would leave more than 97% of this CPU cost. It is still possible for allocation, JavaScript collection or state conversion to be expensive. The first comparison cannot separate those costs.

### A read-only control for the cost of entering the runtime

The change from a constant to `(car (cons 0 nil))` adds a primitive read as well as an allocation. A direct comparison cannot tell us which is expensive. The next experiment uses the same recursive argument, continuation and result in four functions. Only the expression at depth zero varies. The definitions are in `scripts/24-boundary.lisp` and the comparison is in `sources/clperf07-boundary.tsv`.

| Leaf at depth 16 | Time per result in µs | Lisp bytes | Frames published | Native invocations | Primitive requests |
|---|---:|---:|---:|---:|---:|
| `0` | 5.74 | 0 | 1 | 1 | 0 |
| `(car '(0))` | 84.86 | 0 | 17 | 18 | 1 |
| `(car (nth 0 '((0))))` | 86.76 | 0 | 17 | 19 | 2 |
| `(car (cons 0 nil))` | 93.02 | 24 | 17 | 19 | 2 |

The first read of a literal pair accounted for a large increase. It published every waiting caller even though no Lisp object was allocated and no Lisp collection occurred. The second read did not have to expose an additional chain of callers. It added another primitive request after the machine already owned the frames. The last two rows provide an allocation contrast with the same observed counts for primitive requests, frames and native invocations.

In `r11047`, the paired median change from the second read to the allocating expression was 6.26 microseconds. Its sign varied by execution order. The change from the constant to the first read was positive in all four orders at every measured depth. It increased with the number of waiting callers.

| Depth | Median paired increase for the first read in µs | Range across orders in µs |
|---:|---:|---:|
| 0 | 4.16 | 3.09–5.14 |
| 1 | 8.93 | 7.09–10.55 |
| 16 | 79.17 | 72.87–84.47 |
| 64 | 273.81 | 263.26–284.06 |

These differences include executing `CAR`, publishing the chain, performing the request and returning through ordinary continuations. They do not measure the cost of the decoder alone. They do rule out the hypothesis that collecting Lisp pairs is necessary for the large increase. The size of the increase is related to the depth at which a service becomes necessary.

This result suggests two subsequent experiments. The smaller one would make a validated pair read possible inside the generated segment. It must respect the live binding of `CAR`, return NIL on NIL and preserve the ordinary type condition and debugger state for other operands. It must also account for the representation of the pair. A stable handle is an identity, not an address from which generated code can read without the heap's participation. The second experiment would keep a suspended segment in its existing layout across more services. It would need precise enumeration of every live word, control destinations for nonlocal exits and a way to materialize frames when a debugger requests them. The read experiment has fewer obligations and an existing four-function control.

## How selective native compilation behaves in an application

The event reporter loads a system with Alexandria, CL-PPCRE and application code. It reads events, runs a regular expression, interprets the captures and produces a report. Changing one dependent source file changes the expected report. The harness independently computes that result and checks the work performed during an edit and a warm reload.

A deployment can retain the verified bytecode interpreter, install native code eagerly, or wait until a selected function is called. Selection and grouping answer different questions. The selector decides which programs require a native executable. Grouping decides which selected programs may share one linked library. An application can use both without combining their Lisp namespaces, literal vectors or lifetimes.

```ts
const application = (source: { file: string }) =>
  source.file.startsWith('/event-report/')

const entry = onEntry(native(nativeWindow))
  .when(e => e.id !== 0 && application(e))

const grouped = onInstall(native(nativeWindow))
  .when(application)
  .groupBy(e => e.file)
```

The first policy delays compilation until a non-initializer entry from an application file is used. The second selects application programs as the image is installed and groups them by source. Dependencies outside that selection can continue executing in the VM. A profile of the entire system must therefore include work remaining in the interpreter.

### First response, repeated response and the control channel

The sustained test in `r11054` issued 1,000 REPORT commands and a separate block of 1,000 PING commands in each fresh worker. Four rotations placed the four engines in different positions. Each worker served a checked primer before the measured blocks. REPORT asked the application to produce a new result. PING sent the already computed bytes over the same communication channel. Both required request processing and result validation by the harness.

| Engine | Median response in ms | p95 in ms | p99 in ms | Reports per second | Lifetime peak MiB |
|---|---:|---:|---:|---:|---:|
| VM | 14.299 | 24.087 | 55.326 | 63.21 | 394.60 |
| On entry | 15.426 | 26.151 | 55.320 | 59.05 | 407.78 |
| Grouped install | 16.042 | 26.788 | 58.078 | 56.01 | 410.97 |
| SBCL | 0.05833 | 0.07118 | 0.07767 | 16,296.44 | 158.71 |

The median column is the median of the four worker medians. Throughput includes all requests and their checks. Taking the reciprocal of one median omits the contribution of unusually long requests. Peak memory includes the process's own startup procedure. In particular, SBCL compiled source during setup. The memory number cannot be interpreted as the size of the live report data.

The VM took about 245 times the median response time of SBCL in this workload. Cached replies took a median of 27.02 microseconds in the VM and 9.85 microseconds in SBCL. This channel difference is material to a 58-microsecond reference time. It is far too small to explain an application difference exceeding 14 milliseconds. Subtracting two separately measured medians would create a new quantity of uncertain meaning, so the article reports both observations.

### Counting the work left after compilation

The three toolkit deployments executed the same program. Both native policies linked the selected application, while most library work remained in the language machine. The counters show how little the choice of grouping changed that execution.

| Work per report unless indicated | VM | On entry | Grouped install |
|---|---:|---:|---:|
| Bytecode dispatches | 25,098.893 | 23,555.893 | 23,555.893 |
| Lisp calls | 3,618.536 | 3,599.536 | 3,599.536 |
| Native invocations | 0 | 301 | 301 |
| Transfer words in and out | 0 / 0 | 577 / 714 | 577 / 714 |
| Linked images for the worker | 0 | 8 | 4 |
| Live executable bytes | 0 | 118,880 | 86,424 |

The selected code avoided 1,543 VM dispatches per request, about 6.15 percent. It introduced 301 generated invocations and transferred 1,291 words per report. Four linked images reduced library management and retained code, while the execution counts stayed the same. The selected native deployments were slower on this workload. Reducing library count alone cannot address the remaining interpreter work.

One useful next profile would attribute each request to its originating program, function and operation. Record how often the runtime has to take over, how many frames it receives and which operation returns to generated code. Aggregate the results by module. A module with many compilations and few executions has a different problem from a module that repeatedly requests the same read operation. Enable a proposed change on the latter and use a held-out input to check whether the resulting reduction in transfers improves total service time.

## Distinguishing throughput from long pauses

Each VM and selective-native worker allocated 208,758 Lisp objects in a block of 1,000 reports. For each implementation the eleven requests containing a collection were its eleven slowest. That observation identifies a strong predictor of the tail. Adding the entire response durations at those positions accounts for only 4.40 to 4.89 percent of all response time across the workers. Even this sum includes the normal work of each report. It is an upper bound on the time spent in their Lisp collections.

To test possible interventions, two further campaigns held the application deployment at VM execution, restored a common image within a campaign and measured the full interval of `Heap.compact`. The absolute measurements vary between images and timing sessions. Comparisons within a campaign preserve the application and order controls.

### Increasing the initial arena

In `r11064` a larger initial allocation of 524,288 words reduced the frequency of collection. At this size the restored application had 398,022 free words before the first measured block. At the ordinary size it had 4,806. The campaign crossed the size choice with the implementation of the heap scanner.

| Scanner and initial size | Collections | Median collection in ms | p99 in ms | Median worker maximum in ms | Reports/s | Peak MiB |
|---|---:|---:|---:|---:|---:|---:|
| Portable, default | 11 | 36.63 | 43.26 | 75.14 | 91.23 | 393.09 |
| C, default | 11 | 37.17 | 43.60 | 74.09 | 91.66 | 395.51 |
| Portable, large | 3 | 40.50 | 23.30 | 82.28 | 84.56 | 413.97 |
| C, large | 3 | 48.95 | 24.14 | 97.56 | 84.22 | 413.64 |

An empirical p99 computed from 1,000 requests has ten higher ranks. Reducing the number of collections from eleven to three can move the p99 observation out of the group of requests containing a collection. At the same time the typical collection became longer, peak memory rose and throughput fell. A policy chosen to improve this one percentile would perform worse under several other criteria.

### Moving the first slide before service

A newly restored world contained a cluster of live records above temporary material. The first automatic collection moved about 39,000 words. In `r11086` an explicit collection after the checked primer moved 39,053 words before the first measured report. The first automatic collection at the default capacity then moved just 99 words. The median worker maximum fell from 73.84 to 55.75 milliseconds. The sum charging preparation and service through 1,000 reports increased from 11.895 to 12.650 seconds.

The larger arena reversed the effect on the maximum. Its median worker maximum went from 72.33 to 94.87 milliseconds despite a shorter first automatic collection. Part of the request interval lies outside `Heap.compact`. The measurement cannot uniquely assign this residual to JavaScript collection, scheduling, the report itself or allocator work elsewhere in the process. The safe deployment decision is to retain automatic collection as the default.

### Reducing the work of a full mark

A separate study followed the references in installed programs. Preparing the names attached to verified code pools reduced median full collection duration from roughly 33 to 18 milliseconds on two independently prepared images. A third study isolated most of this saving in avoiding repeated traversal of the bytecode. The same investigation found that around two in a thousand newly allocated words survived steady service. It also found live references that a barrier on arena stores would miss.

[[Projects/2026/12/16/PROJECT REPORT - CTK-CL-GC-01 - Why a Lisp collector scans installed programs|CTK-CL-GC-01]] describes the graph experiment, the ordered lists and the limits of those observations. The name projection is a ticket experiment on a stable program. It needs an ownership and invalidation contract before deployment. It did not change the compiler compared in this article.

## How memory is retained after the last reference disappears

A portable image contains a serialized subset of the state of a Lisp world. While the program is running, several other sorts of memory are resident. The JavaScript engine reserves capacity for its own objects. The Lisp heap has its own allocation boundary. The executable loader retains pages subject to explicit ownership. The operating system can keep physical pages resident in any of these mappings. Removing Lisp references, releasing native code, reducing committed memory in a JavaScript space and reducing process RSS are four experimentally distinguishable events.

To identify the relevant layer, the residency study compared two schedules in fresh workers. The workers performed the same program changes but kept obsolete definitions alive for different lengths of time. Each eventually released its references and verified the surviving world. For each schedule the experiment collected Linux mapping information, allocator statistics and V8 space counters at specified points. A traced replication included V8's count of locally pooled chunks. Another worker retained ordinary JavaScript arrays, released them and induced collection. This control supplied an estimate of how much physical memory corresponded to a change of one reported chunk on that host.

```text
same edits, different intervals of retention
         │
         ├── release superseded definitions and check live Lisp state
         ├── collect, read live bytes, page counts and mappings
         ├── apply stronger host pressure in a diagnostic worker
         └── repeat observations in the same process
```

In the untraced x64 comparison the workers differed by 27.59 MiB after an ordinary collection. Following the stronger request, the difference was 0.07 MiB. In the traced comparison the respective differences were 33.48 and 6.50 MiB. The latter pair differed by 110 local chunks at the first reading and zero at the second. In the array control the release of 34.496 MiB coincided with an increase of 138 chunks. Multiplying 110 by the observed 0.250 MiB per chunk gives 27.5 MiB. The change in the traced process difference was 26.98 MiB.

This agreement explains a substantial part of the additional x64 residency. It cannot identify an owner for every page in a physical mapping. In particular, several MiB of private writable mappings remained unexplained in the traced comparison. The arm64 experiment reproduced sensitivity to pressure but lacked the same direct chunk counters. The evidence for the specific V8 mechanism is therefore confined to x64. Request `r11021` repeated the diagnostics on the final candidate.

For a service operator the relevant operational measures are peak residency during growth, the steady live set and how much capacity remains resident while idle. A production worker has no obligation to perform the stronger diagnostic action. Supplying only the final post-pressure reading would understate actual capacity requirements. The runtime still checks the number of owned programs and mappings after release. Those counts establish whether references are being retired correctly. A monotonic resident high-water mark alone would make that question unanswerable.

## An optimization rejected by the debugger

A local function established by `FLET` can allocate a closure even if subsequent code never calls it. Consider a compiler pass that examines a fully expanded body and removes the construction of definitions with no lexical uses. The tempting premise is that a closure whose value never reaches an ordinary operation cannot affect the result.

The ticket implements a post-expansion experiment in `scripts/30-elide.mjs`. In one method workload, 256 iterations traversed seven nodes per iteration. Each visit initially allocated four closures. Keeping just one would give 1,792 instead of 7,168. The measured change matched this prediction. Automatic collections fell from ten to five. The compiler could still represent and execute both programs and the tested calls returned the expected answers.

The decisive experiment stopped inside an error handler while the lexical environment was active. It inspected the local functions, collected and verified the heap, invoked a restart and observed the answer. Both versions returned 42. At the baseline stop the debugger could find `ONLY-DEBUG`. At the optimized stop the binding was missing.

The observation set of this implementation includes debugger-visible lexical bindings. A use count computed only from the ordinary body omits a real observer. A correct version of the transformation would have to retain the binding or provide sufficient information to reconstruct its value with the appropriate identity and captures at an observation point. The measured savings do not establish the cost or correctness of that further operation. The rewrite stays in the ticket.

## When native code pays for its preparation

A useful positive control is a function where nearly all repeated arithmetic lies inside a region with proven operand and callee conditions. The numeric-256 experiment in `r10828` includes the same requested computation under the combined native implementation, a guarded helper and SBCL. Per-call medians were approximately 5,402, 6.98 and 2.64 microseconds respectively. The paired median helper-to-SBCL ratio was 2.56. The paired ratio is computed from observations in matching rotations, so it need not equal the ratio of marginal medians.

A guarded helper performs a sequence of related operations before returning to the runtime. The selected source must have the required binding, representation and range. The guard discharges the assumptions for this particular execution. The original semantic path remains necessary if those assumptions do not hold. That change in the frequency of runtime interaction is the principal distinction from a complete service that must open a file, construct scanners, follow closures, handle dynamic environments and return several values. The latter work remains even inside a program that uses the same backend.

### The effect of selection, grouping and reuse

The deployment experiment `r10826` restored the same 4,545,156-byte ASDF image in different workers. One deployment installed native code as each program became available. Another limited installation to the application. A VM worker supplies the cost of restoring and running the program without native installation.

| Restored deployment | Median time through first answer | Approximate peak memory | Linked units |
| --- | ---: | ---: | ---: |
| VM | 1.988 s | 299 MiB | 0 |
| Eager native installation | 58.117 s | 1,431 MiB | 1,052 |
| Application selection | 2.108 s | 306 MiB | 1 |

The source graph of a system contains installation and expansion work. Many of its functions will never execute on a particular request. Compiling them consumes resources in a deployment that must pay for preparation itself. Once a function executes, separate compilation can incur repeated costs in lowering, allocation, emission, validation and executable mapping. Grouping amortizes some of these costs. Waiting for the first entry moves costs later. Persisting a product can avoid portions of compilation for an equivalent subsequent deployment.

These decisions were varied separately.

- In `r10978`, grouping reduced the time through the first answer by a paired median of 110.7 milliseconds compared with separate units. The reduction through the full request sequence was 122.6 milliseconds. All five orders agreed on direction.
- Waiting for entry reduced first-answer cost by 737.6 milliseconds relative to grouping, yet increased cost through the full sequence by about 151 milliseconds. A different number of requests changes the decision.
- In `r11002`, reusing verified native products saved about 471 milliseconds at launch for the scalar program and about 104 milliseconds for the ASDF case against ordinary native compilation. The VM still answered sooner in those comparisons. The result supports reuse in a deployment which already benefits from native execution.

### Separating a release effect from an individual intervention

The historical release comparison staged three complete installations from the relevant source closure in `ab414dc` and `e544e74`. The intermediate installation isolates the compact storage change. Each of the six possible installation orders was used. A producer, a restored VM worker and an application-selected worker were launched for each installation in each order. This gives 54 fresh processes per campaign. The second campaign repeated the same protocol. The comparison subtracts the original observation from the integrated one within each order and then takes the median.

| Quantity | Campaign r11010 | Replication r11056 |
| --- | ---: | ---: |
| Producer elapsed | −5.377 s | −3.861 s |
| Producer peak RSS | −30.32 MiB | −30.92 MiB |
| Restored VM peak RSS | +3.54 MiB | +4.62 MiB |
| Restored VM through first | +157 ms | +107 ms |
| Application-selected through first | −22 ms | +86 ms |

The producer became faster and used less peak memory in every comparison. The restored VM used more peak memory in every comparison, with a longer time to first answer in ten of twelve. The application-selected timing changed direction across campaigns. These signs constrain the release recommendation. A release can improve the cost of building an image and regress the cost of serving the first request. One aggregate score would erase that information.

## Qualifying what actually ran

A language experiment needs a definition of coverage. In this implementation the candidate set includes the functions described by a verified program. Several additional conditions separate a candidate from an observed native transition.

```text
all registered language cases
  └─ executed cases
       └─ installed programs
            └─ functions with a viable stack plan
                 └─ entered roots
                      └─ calls admitted to a particular chain
                           └─ result, cleanup and visible debugger state
```

The complete ordinary inventory in `r10818` and the stack-enabled run in `r10823` each used the recorded ordered names. The joining script compares disposition by name and the diagnostic payload of a failure. It also distinguishes a missing test from an explicitly excluded one. Every ordinary profile accounted for 21,830 names. Of these, 21,818 passed, ten failed and two were omitted. The omissions concern `LOAD-PATHNAME.1` and `LOAD-TRUENAME.1`. Four failures concern `LOOP` and six concern numeric output in `FORMAT`. None of the joined dispositions or failure payloads changed against the earlier inventories. The two missing executions remain an explicit limitation on the comparison.

Although ordinary native execution was frequent, the optional stack counters were zero over all 21,828 executed cases on each architecture. A supplementary census in `r11130` followed 2,894 cases in three chapters of the suite. Each host produced the same classification.

| Selection stage | Count | Interpretation |
| --- | ---: | --- |
| Installed units | 17,778 | Each has its own top-level function. |
| All functions | 32,925 | Includes top-level functions. |
| Unnamed inner functions | 13,044 | Common among generated and lexical forms. |
| Named inner functions | 2,103 | Five specialized, 1,438 captured or variable, 660 remaining. |
| Offered stack plans | 9 | Static eligibility reached this point. |
| Planned roots that actually ran | 4 | Four entries, all named `(SETF %F)`. |
| Observed continuations at those roots | 28 | A continuation can exist without a compatible peer. |
| Accepted stack chains | 0 | The optional path was unexercised by this sample. |

The four entries came from `IGNORABLE.6`, `IGNORABLE.8`, `FLET.17` and `LABELS.17`. Existing stack admission relies on a known and matching callee. Many lexical functions have no corresponding global identity. This is a plausible explanation for poor coverage. The census did not instrument the individual reason for every refusal. A separate recursive `DESCEND` control was accepted. These facts justify examining how a live function object and its captures could be used to establish a peer identity across compilation units.

### Composition, invalidation and the second client

The system check in `r11012` combined the deployment choices on each host. It restored 19 selected units in two groups. On the first run both products were published. On reuse both products were found. A real scanner call continued to return the expected match. After an upgrade both products had to be rebuilt. A separate check observed a live frame in the debugger and followed the program through a collection and resumption.

A small pattern compiler exercised the same executable infrastructure independently. Its two decision strategies chose either the leftmost remaining test or one that split more alternatives. For the two Boolean inputs, exhaustive evaluation takes four combinations. The leftmost program had six nodes and performed eight tests in aggregate. The other had five nodes and performed six. Both produced the expected results. The test exercised linked windows with independent lifetimes, including reuse, eviction and final close. A generic executable interface can share the representation of a compiled product and its ownership rules. It has no reason to make a decision about the visibility of `ONLY-DEBUG`.

The integrated checkpoint `r10833` accounted for 2,690 items, with 2,640 executed and 50 already proven by the scheduler. The six upstream CL-PPCRE jobs in `r10894` exercised source and preload combinations on both architectures. Each checked 1,624 Perl fixtures and 80 simple fixtures, retaining five upstream exclusions. The installation, live system and pressure checks in `r10901` and `r10954` passed as well. This set of checks qualifies the recorded candidate in the tested scope. It is a checkpoint and a series of directed system tests. A complete repository pull-request verdict would be a different request.

## Decisions and reproduction

For the first integrated release, use the portable image with VM execution as the general application starting point. Keep native selection, grouping, persistent products and the bounded stack available for explicit deployments. Use selective compilation for regions which demonstrably benefit, and check the tradeoff at a request count that represents the deployment. Preserve the debugger observation contract. Keep the experimental collection policy and local-function rewrite out of the default runtime.

For the next release the most informative experiment is to rank installed functions by the actual work they perform, change the selection on the same image, and then measure both the avoided operations and the new transfer costs. A second independent program is necessary before making a broad performance recommendation.

The study is reproducible from the compiler repository. The candidate source is `e544e74`, the original release is `ab414dc` and the supplemental instruments are identified individually in the ticket. In a checkout containing the results, these commands operate on stored data and do not measure the local machine.

```sh
ticket=ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification
python3 -B "$ticket/scripts/13-audit.py" | cmp - "$ticket/sources/13-timings.tsv"
python3 -B "$ticket/scripts/15-manifest.py" | cmp - "$ticket/sources/15-inputs.tsv"
python3 -B "$ticket/scripts/02-compare.py" r10818 --stack r10823
python3 -B "$ticket/scripts/19-scope.py" --dispatch
```

The first reader reruns the original answer checks and binds the tables to the request, snapshot, toolchain, timing host and raw-data digest. The second identifies the exact revisions of the compiler and the instruments. The final two reproduce the registry joins and the selection census. For a fresh run, use the numbered configurations in the same ticket and the repository Gate protocol. Replaying an old table and measuring a new release answer different questions.

### Related chapters

- [[Projects/2026/12/16/PROJECT REPORT - CTK-CL-PERF-01 - Measuring the cost of compiling and running Common Lisp programs|CTK-CL-PERF-01]] defines the workload and its semantic oracle.
- [[Projects/2026/12/16/PROJECT REPORT - CTK-CL-PERF-02 - Compiling calls across live Common Lisp function bindings|CTK-CL-PERF-02]] develops guarded helpers.
- [[Projects/2026/12/16/PROJECT REPORT - CTK-CL-PERF-03 - Grouping native code without merging Lisp object lifetimes|CTK-CL-PERF-03]] explains compilation units and installation.
- [[Projects/2026/12/16/PROJECT REPORT - CTK-CL-PERF-04 - Compiling recursive Lisp calls with precise runtime reentry|CTK-CL-PERF-04]] describes activation records and bounded stack execution.
- [[Projects/2026/12/16/PROJECT REPORT - CTK-CL-PERF-05 - Stable identities and compact storage in the Common Lisp heap|CTK-CL-PERF-05]] studies compact storage.
- [[Projects/2026/12/16/PROJECT REPORT - CTK-CL-PERF-06 - Reusing native code across fresh Lisp processes|CTK-CL-PERF-06]] documents native products and their invalidation.
