---
Title: Finding time and work in compiled Lisp services before choosing an optimization
Ticket: CTK-CL-PERF-08
Status: active
Topics:
    - testing
    - tooling
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/backend.ts
      Note: Program and installation policy predicates
    - Path: repo://apps/common-lisp/src/world/image.ts
      Note: Image order and installation boundary
    - Path: repo://apps/common-lisp/src/world/machine.ts
      Note: Dispatch and host operation accounting
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/50-ctk.mjs
      Note: Restored event-report service
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/50-drive.py
      Note: Independent command and answer checks
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl/scripts/00-probe.mjs
      Note: First successful diagnostic boundary
ExternalSources: []
Summary: Explain the measured SBCL gap by following actual work in the restored Lisp application.
LastUpdated: 2026-12-16T15:14:12.898187903-05:00
WhatFor: Attributing the Common Lisp performance gap with SBCL
WhenToUse: Use before changing native code selection or proposing a runtime fast path.
---

# Finding time and work in compiled Lisp services before choosing an optimization

**CTK-CL-PERF-08** · [Roadmap](../../CTK-CL-PERF-ROADMAP--common-lisp-performance-roadmap/index.md) · [Preceding qualification](../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/index.md)

## 1. What remains expensive?

The event reporter reads a file, matches regular expressions, classifies the matches and returns a printed summary. In the [first sustained study](../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/reference/50-measuring-sustained-event-report-service.md), the VM took a median 14.299 ms per reply, selective native compilation took 15.426 to 16.042 ms, and SBCL took 0.05833 ms. A short, guarded arithmetic loop can benefit from native compilation by orders of magnitude. A real request can still be slower when only the application files become native.

This ticket asks which portion of that request a change to the compiler actually reaches. Establish the work performed by each program and function. Determine which operations cross the boundary to the language machine. Choose a deployment from one trace and evaluate it in fresh processes. Preserve a second application for the later qualification decision.

### Supported domain

The study operates on the pinned event-report sources, their dependencies, one checked world image per campaign and the synchronous line protocol of PERF-07. The initial engines are VM, ordinary native functions activated by `onEntry` and grouped application functions selected by `onInstall`. SBCL consumes the same input and produces the same output through its own ASDF system. Report the complete call as seen by the client. The measured clocks belong to Gate's timing resource on uu. The two correctness hosts are separate populations. No ratio from the x64 trials describes arm64.

The attribution instrument runs in a trusted source build on a quiescent restored world. No live edit, stack-plan substitution or user debugger callback occurs inside the observed block. Running user programs through the ordinary public API still uses the existing image validation, program verification, filesystem boundaries and memory limits. Neither a profile nor a measured source position grants permission to bypass a guard.

### Research before choosing a lowering

Start with the simplest diagnostic, an exact count of the surviving machine operations. The driver's public totals are insufficient for choosing an optimization because they aggregate the application and all library code. Use a session-local observation of the existing `Machine.step` boundary, as previously exercised by CL-016. Cross-check against `Session.describe()`. Identify the owning code by restored program ordinal and lambda index. Record source spans as explanations. Before using the ordinal across workers confirm ordered program metadata on the same image. A new image may assign different ordinals to textually identical code.

First try one ordinary function in both a VM and a compiled unit. Check that the observed counts agree with the independent VM and native service totals and that a real primitive call is visible. Then use the complete report protocol and the independent oracle. A successful probe justifies a fuller experiment. If an assumption is wrong, repair the probe and revise this design before applying the measurement to deployment.

## 2. Follow a report from the client to a function

An **image** contains persistent Lisp state. A process reads it after constructing host services and before starting the application. An **installed program** consists of verified code plus its own vector of literal values. A code pool identifies a particular installation of that program. Source text alone does not identify the pool. Two lexical functions may have the same source span, and two loads can create distinct installations.

```text
independent event oracle and file manifest
              |
              v
PERF-01 producer --------> checked app.core
              |                    |
      copy into a fresh directory  |
                                   v
client <── pipes ──> service worker restores world
                            |
                          start
                            |
                    compiled application
                      /             \
              runtime services     Lisp libraries
                  |              /               \
                  |       unselected VM     selected executable
                  |              |               |
                  +-------- Machine.step <-------+
                                 |
                            Lisp result
                                 |
                           print and check
```

The service accepts a line and produces one reply. REPORT reruns the Lisp application, including input and formatting. PING returns the previously validated answer. PING still pays for the pipe, line dispatch and reply. Use that duration as a control. Subtracting independent medians obscures the actual latency seen by a client.

### Restoration and activation

In [session.ts](../../../../../../apps/common-lisp/src/world/session.ts), `restore(bytes, configure, limits, world)` reads and validates the envelope. The new session invokes its configuration callback before `restoreImage`. Install the machine instrumentation and the ASDF provider here. The image reader in [image.ts](../../../../../../apps/common-lisp/src/world/image.ts) checks the reconstructed state, prepares program graphs and invokes `machine.installPools(units, backend)`. The order of this map is observable in a trusted diagnostic. Record its ordinal before the normal installation takes ownership.

The public [backend API](../../../../../../apps/common-lisp/src/world/backend.ts) offers several ways to consume a program. The first caller below uses the VM. The next one chooses native compilation when a selected entry is observed. The declaration captures a predicate and does no compilation by itself.

```ts
const vm = restore(image, attachSystems)
const choose = onEntry(native(nativeWindow))
  .when(e => e.id !== 0 && e.file.startsWith('/event-report/'))
  .doc({ summary: 'Compile application programs at first function entry.' })

const description = choose.describe()
const selected = restore(image, session => {
  session.use(choose)
  attachSystems(session)
})
```

An initializer has function index zero. An entry offer concerns the called lambda, while acceptance compiles the program that owns it. On a declined entry the machine can ask again. The installation plan below acts earlier. The supplied key decides which selected programs share a linked image.

```ts
const library = (e: {file: string}) => e.file.startsWith('/cl-ppcre/')
const together = onInstall(native(nativeWindow))
  .when(library)
  .groupBy(e => e.file)
  .doc(({ params }) => ({
    summary: params.grouped ? 'Compile a shared unit per file' : 'Compile units separately'
  }))

together.describe()
together.help()
```

`attachSystems` denotes the existing service callback that attaches the three file roots and resumes the artifact store. `describe()` reports plan structure, `help()` requests documentation and only an actual installation or entry invokes the selector. Use a fresh process for each measured policy. Close the session and file provider after every run. The actual worker in [50-ctk.mjs](../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/50-ctk.mjs) owns these resources. The example omits process setup to show predicate scope.

### Why native invocation and service counts differ

A VM activation contains a code pool, function id, instruction position, argument and local slots, a stack of multiple-value packets and control records. In [Machine.drive](../../../../../../apps/common-lisp/src/world/machine.ts) the VM increments `instructions` before handing the current operation to `step`. A compiled activation asks an executable to resume. The executable either supplies an immediate request or calls a native target. The machine then processes one service at the published instruction position. A service is an operation that requires the machine's semantics.

```text
ordinary bytecode path
    increment instructions
    advance pc
    step(frame, instruction)

native path
    request = resume(id, activation)
    publish pending state
    increment regions
    increment invocations only when generated code actually ran
    advance to the instruction following request.pc
    step(frame, requested instruction)
```

Counting `Machine.step` alone therefore measures two populations. Split on the actual executable of the current frame. A native return to a service can represent many direct instructions. Counting the sites that have a native executable gives neither the number of executed native instructions nor their duration. A caller already active in the VM may stay there while a later call activates the program. Read the current frame.

A function call can also redirect. `FUNCALL` and `APPLY` can invoke a host function that hands the machine a new target and arguments. A host routine may itself enter Lisp. Counting direct call instructions as all calls misses both mechanisms. The existing `Machine.invoke` loop increments the public count once per resolved closure. A successful host invocation and a newly entered Lisp frame are the two cases in the baseline deployment. Check this identity on the supported workload. Generated loops and private stack calls have different counters and require separate accounting.

## 3. Designing the measurement

### 3.1 Input identity

Record the compiler commit and working snapshot, input and source digests, prepared image digest, host, runtime versions, deployment, process order and the expected answer digest. Preserve the original row for each worker. The source manifest comes from the [PERF-01 event oracle](../../CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/scripts/03-events.py). That script computes the report and match offsets independently from the program being tested. A repeated digest of an unchecked first reply would miss a consistent error.

For a given image, an observation names a restored pool by **zero-based position in the installation map** and a function by its index in that pool. Keep the lambda's Core body span and name when present. Keep the initializer's span separately for grouping. The machine's live handles, JavaScript object identity and absolute host paths cannot cross the worker boundary. Verify the recorded attributes when joining the same ordinal across workers. For a second image use a new observation or an explicitly justified comparison by source category. A source label alone cannot authorize a reuse decision.

### 3.2 An exact observation at the machine boundary

The original CL-016 [activation observer](../../../15/CTK-CL-016--general-common-lisp-native-compilation/scripts/21-activation-observer.mjs) checks that actual frames match static control-flow facts. This ticket uses the same boundary for a different question. Count the operations of the executing frame. A runtime callback belongs to the operation that actually triggers it. Restore the previous owner on return from nested execution.

```text
configure(session)
    associate each installed pool with its image ordinal
    map registered host operation indices to human-readable names
    preserve the original step and host procedures

step(frame, op)
    owner = record for frame.pool and frame.id
    count one new entry on the first step of this frame
    count a VM dispatch or a native service, according to frame.executable
    count the opcode and any named call operand
    temporarily establish the owner
        execute the original step and preserve the original result

host operation(args, target)
    charge one actual host call to the current owner or the outside category
    invoke the original operation with the original arguments

at block boundaries
    finish and detach the current table
    start an empty table for the next block
```

An actual host call and an instruction's static call target are different facts. A named target can be rebound. A computed call may have no embedded name. The study must preserve both kinds of evidence. Record occurrences of anonymous code by program and function even when no source-level display name is available.

There is a useful trap in the existing tracing API. `Machine.linkage.matches` can query `observeCall` to determine whether a guard would suppress an observable trace. Counting lookups there counts speculative checks. Installing `Native.observe` can also change which optimizations are eligible. Instead, instrument the call that actually executes on the isolated diagnostic session. Do not alter compiler selection and do not patch a process-wide prototype. The diagnostic may observe internal fields because it is built against one source revision. Its output belongs to the ticket. A permanent profile producer needs the explicit lifecycle and identity contract of PERF-11.

A probe on uu in `r11134` called `(head-of '(42))` through an ordinary program. It returned 42, recorded twelve VM steps or four VM steps and four native services, and observed the same single actual CAR in both modes. The [captured output](../sources/00-probe-x64.txt) shows the frame names and source spans. This verifies the hook on this build. It does not estimate the cost of CAR.

### 3.3 Conservation checks

The existing boundary snapshots in [50-drive.py](../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/50-drive.py) provide independent totals. Check each worker separately before grouping.

| Quantity from the instrument | Independent evidence for that block |
|---|---|
| Sum of VM steps | Increase of `instructions` |
| Sum of machine services for compiled frames | Increase of `native.regions` |
| Services by operation | Per-key increase of `native.requests` |
| Entered Lisp activations and actual host calls | Increase of `calls` in the ordinary baseline |
| Primer, REPORT and PING output | Expected printed packet, count and digest |
| Completed session | All linked images released, zero live code bytes |

If a sum disagrees, isolate the difference by invocation kind before using percentages. An unowned call must remain visible. A cached PING block is a useful negative control for accidental work. Check the denominators of distinct counters separately. For example, do not divide a count of all host calls by the number of generated invocations and label the result a miss rate.

## 4. From work counts to a performance claim

### Why an experiment needs a control

For a fixed input, let `N(f)` be the number of operations attributed to function `f`. Time is not proportional to `N(f)`. A single host call can perform a complete sort or traverse a string. The same opcode in another function can operate on one fixnum. The first ranking is a **work ranking**. Use it to choose an intervention. For an actual time comparison the instrument must be absent from both workers.

The simplest first intervention changes the selection function alone. Rank files by surviving VM dispatches outside the application. Pick the highest-ranked file using a calibration trace. Compile non-initializer entries from that file. Compare a VM worker, the original application-only policy, the chosen file alone and their union. If the winning source cannot be selected precisely by file, record the fraction of unrelated code selected. A whole-file result provides a baseline for the later program-level policy.

```js
const belongs = root => entry => entry.file.startsWith(root)
const inApplication = belongs('/event-report/')
const inHotFile = entry => entry.file === chosenFile
const union = (...rules) => entry => rules.some(test => test(entry))

const policy = onEntry(native(nativeWindow))
  .when(e => e.id !== 0 && union(inApplication, inHotFile)(e))
```

In the worker, compose the predicate once at declaration time. The selector should perform comparisons, not construct an array of rules on every entry. `chosenFile` comes from calibration. The selector has no authority over the callee's semantics. It only chooses whether to request the existing compiler.

```text
freeze the source tree, worker and selection method
prepare one image
run a checked observation worker and derive the ranked file
for each balanced rotation of the four choices
    for each choice in that rotation
        copy one isolated input tree
        restore the common image in a fresh worker
        exercise one REPORT and a PING before measurement
        run both checked blocks without instrumentation
        capture dispatch, activation, heap and lifetime counters
        check the answer and close every resource
compare within each rotation, retaining the signs and spread
```

Use the existing four-order service crossover. Four positions let each policy occupy each position once. The inherited 1,000-report block gives ten positions above empirical p99. The first question is whether work disappears or moves. Count the change in instructions, the services added, the native invocations and transfer words needed, then compare duration and throughput. Setup has a separate cost. A cheaper steady phase does not imply an earlier first useful reply. If the signs disagree, inspect the individual pairs and replicate on another image when the decision depends on the result.

A deeper attribution can use a separate diagnostic timing worker to divide the interval among step and host activity. Track reentry and child intervals explicitly. Record the cost of the instrument relative to the same worker without it. Treat distorted intervals as diagnostic evidence only. The simpler deployment experiment above is necessary even if a time profile appears conclusive.

### Define a fair comparison to SBCL

Use the same record files and report definition. Keep the independently checked answers, the command channel and the distinction between PING and REPORT. Preserve the version, source hashes, compiler policy, cold setup, first invocation, steady block, total process CPU, memory and closure of input providers. SBCL loads its own programs in its own runtime. No bytecode count or Lisp word encoding is shared between the systems. Compare externally observable results and costs. Use internal counts for explaining changes within one implementation.

The VM, on-entry and grouped deployments on the application already have a same-session SBCL reference in [r11054](../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/50-workers.tsv). A later campaign without an SBCL worker must keep that number historical. Never infer a current ratio by dividing observations from different timing windows. PERF-12 will repeat same-session comparisons on two applications.

### How to interpret outcomes

| Observation | Candidate explanation | Next discriminating change |
|---|---|---|
| Many named primitive requests at stable sites | Hot service boundary | Try guarded operations in PERF-09. Require real hits and correct type-condition behavior. |
| Many calls and deep suspension | Transfer cost depends on the continuation | Try the independent executable and deferred publication work in PERF-10. Compare against the constant, read and allocation controls. |
| Much less VM work but more service time | Moving work into expensive transitions can outweigh saved dispatches | Refine the operation or calling convention before enlarging the selected set. |
| Fewer calls or instructions with mixed duration | A change in one counter does not determine elapsed time | Inspect hot and cold phases, repeat on new workers and preserve both signs. |
| Large setup with a useful steady gain | Compilation or linking is not amortized yet | Test the image-bound product policy in PERF-11 and compare total time through a specified number of requests. |
| Report medians improve, second application regresses | Specialization has limited scope | Keep the selection explicit and narrow the published claim. |

The first campaign is calibration. A fixed replay over the same event lines can demonstrate a mechanism and estimate a within-workload contrast, but cannot validate a general optimizer. Freeze a new workload independently in PERF-12.

## 5. Implementation guide and review checklist

### File map

| Resource | Responsibility |
|---|---|
| [PERF-01 event source and oracle](../../CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/scripts/03-events.py) | Read fixed inputs, predict the answer, check the image builder and record hashes. |
| [PERF-07 line protocol](../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/50-drive.py) | Spawn a private client, validate every reply and record the complete request distribution. |
| [PERF-07 worker](../../CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/50-ctk.mjs) | Restore a world, attach the filesystem, select a deployment and check teardown. |
| [Machine](../../../../../../apps/common-lisp/src/world/machine.ts) | `installPools`, `invoke`, `drive`, `step`, `describe` and the host-operation table. |
| [Bytecode](../../../../../../apps/common-lisp/src/world/bytecode.ts) and [Core](../../../../../../apps/common-lisp/src/world/core.ts) | Distinguish an operation span from the lambda definition and its parent program. |
| [Call guards](../../../../../../apps/common-lisp/src/world/native.ts) and [stack planning](../../../../../../apps/common-lisp/src/world/native-stack.ts) | Why observers, site predicates and activation policy can change the generated path. |
| [Gate guide](../../../../../../tools/gate/docs/user-guide.md) and [uu protocol](../../../../../../tools/uu/README.md) | Separate correctness work from controlled timing. |
| [First probe](../scripts/00-probe.mjs) and [ticket configuration](../gate/76-attribution.ts) | Establish that the source build exposes the expected boundaries. |

### Build and run in this order

1. Run the boundary probe on both Gate hosts. Preserve the rows mapping the test function to its source, including the VM instructions in the otherwise native experiment. If the source wrapper changes the Lisp result, stop and diagnose the observer before gathering workload counts.
2. Add one callable entry to the ticket service worker so a study can supply session setup and obtain block snapshots. Keep one copy of the command protocol. The existing observer-free caller must still pass its Gate job. Reuse the separate SBCL harness.
3. Store compact rows under this ticket. Keep detailed tables outside the program's stdout reply channel. Verify the counter identities, source identity, repeated output and closed mapping counts. Compare only on the same image when keys require it.
4. Reuse the four-order crossover, keeping the diagnostic worker separate from timed workers. Verify the capture and published summaries by reading the original Gate records offline.
5. Send the measured paths and costs back to the dependent designs. Reconcile their adoption criteria with any change in what dominates. Commit corrections, scripts, original evidence, checks and a diary before publishing the result.

From the repository root, the initial probe uses the following commands. Run remote work in a named tmux session using the configured Gate route. Use the revision where your own branch started if it differs.

```sh
ticket=ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl
npm run -s gate -- link "$ticket/gate/76-attribution.ts"
npm run -s gate -- test --base 23216db --no-supersede \
  --also cl/attribution-probe --suites cl/attribution-probe
npm run -s gate -- unlink 76-attribution.local.ts
```

### Acceptance criteria

- Account for every VM dispatch and native service of the supported request. Preserve a separate count of actual host calls and every unattributed operation.
- Recover the same ordered image identities on repeated workers. Name the precise input, configuration and intended workload for each conclusion.
- Check the complete application reply on every invocation, and show execution-path evidence alongside the answer. A selected file with zero actual executions is a finding.
- Publish the intervention even if it slows the application. The design serves its purpose when it eliminates an unsupported explanation.

### Later

- Generalize feedback persistence in PERF-11, after the identity and selection boundary is tested.
- Measure interactions with genuine program replacement and new code pools during integrated qualification.
- Investigate asynchronous host and concurrent workloads separately because their ownership and time accounting differ.

## 6. Results, reproducible commands and downstream revisions

`779148f` records the initial guide, and `dff0225` introduces the first census. `64eb543` contains the receipt replay. `da31673` adds sampling. These runs precede integrating PERF-09 through PERF-11 into this branch. The two relevant machine boundaries were probed on x64 and arm64 in `r11134`. Classification by the presence of a native executable separated 12 VM steps for the ordinary form from four VM steps and four services in the native deployment. The host observer saw one actual call to CAR in each.

### Exact work

[The per-session observer](../scripts/01-ledger.mjs) maintains a weak set of frames, counts the individual steps and actual host callbacks, and resolves the installed program on the first observation of a code object. [The driver](../scripts/01-drive.py) decodes the counts against independently reported machine totals, preserves the image and checks every response. [The reader](../scripts/02-read.py) recovers the compressed diagnostic ledger, repeats the checks, and computes rank and paired changes.

[The x64 census](../sources/01-census-x64.work.txt) saw 50,388 VM steps across 43 active functions in two reports. [The arm64 census](../sources/01-census-arm64.work.txt) saw 50,494. Both led to the same two anonymous functions in `/cl-ppcre/repetition-closures.lisp` with 18,936 steps from 132 entries. The busiest entry by count alone, `convert.lisp` program 1467, function 3, had 354 entries and 2,832 steps. Record the source span and the exact image alongside a program number. This guide uses those numbers for reconstruction only.

### Matched intervention

Use [the audit](../scripts/03-audit.py) to replay `r11142` and `r11144`. On these images, choosing the file removed 9,468 VM instructions and 702 runtime calls per report but added 1,416 invocations, 1,848 services, 4,128 input words and 1,968 output words. The paired [summary](../sources/03-replay.tsv) includes every sign. Across eight pairs, the 1,000-report block took an additional median 1,331 ms, with a range of 450 to 1,776 ms. Each pair was slower. The same file added cost to an application-entry policy in all pairs. Do not use dispatch count as a profitability rule.

### CPU sampling as a second observation

I chose a statistical leaf profile over wrapping each individual step in clocks. This leaves the machine's timing-sensitive inner calls alone. An x64 probe (`r11199`) verified synchronous completion of the minimal local inspector commands on Node v24.18.0. [The sampler](../scripts/04-sample.mjs) starts and stops on the two REPORT boundaries, retaining exactly one leaf per observation. It groups by source file and by nearest machine method separately. A sample may contribute to each view. Never add their percentages. The first snapshot begins earlier than the first measured request and the last ends after the last request. This limits interpretation of a sampling interval to a nearby block.

`r11209` uses four matched orders, independent worlds and plain controls with identical counters. [The reader](../scripts/04-read.py) checks the sample totals and derives [the diagnostic results](../sources/clperf08-samples.tsv). The paired median sampling cost was about 585 ms for VM and 523 ms for the selected deployment. VM self samples attributed 44.55% to `machine.ts` and 28.99% to `heap.ts`. Ordinary word classification, field access and bounds lookups account for substantial shares. The labelled host GC row was 1.82%. Under file selection 8.25% was attributed to `native-frame.ts`. 4.83% had no usable label. Preserve that unknown share. Lisp tracing itself appears in application code, including callbacks outside the heap module.

The alternative of a deterministic timer tree remains useful for a particular isolated operation. For this comparison it would run tens of thousands of times per request. A matched control is essential even for statistical sampling.

### Consequences for the next implementation

- PERF-09 should exercise SCHAR, SVREF and the observed character predicates inside the same selected functions. Count declined reads, extra argument words and the cost of generating projections. A smaller service count must be compared with both the old generated code and the VM.
- PERF-10 should exercise a live captured function and a separately owned peer. Count resume and publication independently, including failed admission. Probe debugger visibility after interaction with a service.
- PERF-11 should keep training identity separate from implementation policy. Compare ranking by offers, ranking by work and selection by observed operations. A fresh installation needs its own digest-qualified program identity and current guards.
- PERF-12 should repeat the whole comparison using changed application inputs and an independent algorithm. It should not promote a policy on the basis of an application already used for its design.

### Replaying the original evidence

```sh
ticket=ttmp/2026/12/16/CTK-CL-PERF-08--attributing-the-common-lisp-performance-gap-with-sbcl
python3 -B "$ticket/scripts/03-audit.py" | cmp - "$ticket/sources/03-replay.tsv"
python3 -B "$ticket/scripts/02-read.py" --work "$ticket/sources/01-census-x64.txt"
python3 -B "$ticket/scripts/04-read.py" "$ticket/sources/clperf08-samples.jsonl"
```

To run a new study, first link [76-attribution.ts](../gate/76-attribution.ts) in an isolated worktree and request `cl/attribution-probe`, `cl/attribution` and `cl/service` through Gate. Use `tools/bench/uu.sh` with a unique label for the two plain campaigns. Add [89-profile.ts](../gate/89-profile.ts) after the first configuration to replace only the timing driver. Reserve a third label for the diagnostic. The [diary](../log/01-measurement-and-implementation-diary.md) gives the exact historical commands and the worker setup. The new controls require no public runtime API.
