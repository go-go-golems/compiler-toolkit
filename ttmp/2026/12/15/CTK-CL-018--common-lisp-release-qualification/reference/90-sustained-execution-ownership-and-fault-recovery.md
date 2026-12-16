---
Title: Sustained execution, ownership and fault recovery
Ticket: CTK-CL-018
Status: active
Topics:
    - frontend
    - testing
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/debugger.ts
      Note: Live stop and restart ownership
    - Path: repo://apps/common-lisp/src/world/file-loader.ts
      Note: Positioned reads and cleanup
    - Path: repo://apps/common-lisp/src/world/heap.ts
      Note: Lisp reachability, arena size and reservation limit
    - Path: repo://apps/common-lisp/src/world/machine.ts
      Note: Program pruning and native release
    - Path: repo://apps/common-lisp/src/world/native-abi.ts
      Note: Direct, guarded and service operations
    - Path: repo://apps/common-lisp/src/world/session.ts
      Note: Direct calls and submission cleanup
    - Path: repo://apps/common-lisp/test/sqlite.ts
      Note: Nested foreign transfers under collection
    - Path: repo://packages/run/src/native/window-image.ts
      Note: Lifetime of the runner image and each open reference
    - Path: repo://packages/run/src/native/window.c
      Note: Explicit native window ownership and close
    - Path: repo://ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/49-reload.mjs
      Note: Measured source-reload exposure
    - Path: repo://ttmp/2026/12/15/CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/49-window.mjs
      Note: Observation controls for retained native code
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/91-churn.mjs
      Note: Single-name and file histories
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/92-limit.lisp
      Note: Positive storage condition fixture
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/92-recovery.mjs
      Note: Debugger and finite arena controls
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/93-load.mjs
      Note: Interrupted real Linux handle and retry
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/94-native.mjs
      Note: Full native service coverage
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/95-sqlite.mjs
      Note: Synchronous C callback transfers
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/96-assess.mjs
      Note: Independent packet and owner reconciliation
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/scripts/96-memory.mjs
      Note: Private allocation counters and one controlled trim per measured endpoint
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/91-full-raw.txt.gz
      Note: Raw observations from uu and bling
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/91-full-verdict.txt
      Note: r8828 completed matrix
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/95-raw.txt
      Note: All two-host fault observations
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/95-verdict.txt
      Note: r9050 two-host verdict
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/96-final-assess-local.txt
      Note: Gate reassessment of the complete archived records
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/96-first-local.txt
      Note: Per-profile measured endpoints
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/96-memory-raw.txt.gz
      Note: Complete matched x64 and arm64 allocator records plus controls
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/96-repeat-raw.txt.gz
      Note: Three equal local peaks and subsequent calls
    - Path: repo://ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification/sources/96-repeat.txt
      Note: Original pilot and repeated local checks verdict
ExternalSources: []
Summary: Controlled session lifetime, code retirement and recovery under concrete host and language faults.
LastUpdated: 2026-12-16T01:52:45.929120779-05:00
WhatFor: Decide which long-lived, debugging and interruption behaviors have direct evidence in each compiler profile.
WhenToUse: Before changing the heap, program ownership, native boundary, debugger or file and foreign services.
---

# Sustained execution, ownership and fault recovery

## Read this before running the compiler

A Common Lisp session is a stateful application. A caller can install a function, obtain a closure for its current definition, replace the symbol's function binding, and continue to call either version. A collector that releases the first program at the moment of replacement invalidates the held closure. A collector that retains every old program makes memory proportional to all past edits. Neither behavior is acceptable for interactive development.

This part of [CTK-CL-018](../index.md) measures that distinction and the effect of interruptions on a session that will receive another request. Start with the [release guide](../design-doc/01-qualifying-a-long-running-common-lisp-compiler-and-runtime.md), especially its sustained-execution and endurance sections. The [installation study](08-building-and-qualifying-an-offline-common-lisp-source-installation.md) supplies the corresponding evidence for system edits, portable files, initial-world identity and image compatibility. This document covers task `z54a`.

**Supported input domain.** The experiment uses trusted, deterministic programs in the repository's Common Lisp implementation. Tests run inside a single Node process per profile on Linux x86-64 and AArch64. The VM uses the default bytecode backend. Native execution uses `native(nativeWindow)` and the synchronous service contract. The host grants a disposable file root, a small set of named operations and the pinned SQLite 3.54.1 in-memory binding. The tests observe only their own heap, resources and callbacks. Each deliberately faulty request uses a specific intervention described below. No unreviewed Lisp or external library is executed.

The release question is whether the named operations complete with the right results, caller-visible effects and resource owners during these measured sequences. We have no production uptime or workload distribution. Report the observed UTC interval and operation counts per process. Do not infer a production lifetime or performance guarantee. Record throughput comparisons only through the repository's separate timing protocol on uu.

## Identify each owner

The application API is [apps/common-lisp/src/index.ts](../../../../../../apps/common-lisp/src/index.ts). [Session](../../../../../../apps/common-lisp/src/world/session.ts) compiles, installs and calls Lisp definitions. `Session.use` controls subsequently compiled units. Existing definitions retain their compiled representation. `Session.evaluate` reads, expands and executes source. `Session.compile` returns a portable compiled file whose code is instantiated by `Session.load`. `Session.call` invokes an existing function designator directly, which prevents the measurement driver from creating an extra compiled wrapper on every observation.

A Lisp word can be an immediate value or a tagged reference managed by the [heap](../../../../../../apps/common-lisp/src/world/heap.ts). A JavaScript variable holding that word is insufficient to retain a Lisp object across collection. A caller that needs the value beyond the current request uses [World.retain](../../../../../../apps/common-lisp/src/world/world.ts) and eventually releases the returned root. The session also keeps its most recent result packet until the next submission. Arrange the last result before collecting to consist of immediate integers. An accidentally retained closure in that packet would invalidate the experiment.

```text
           Lisp world                               host
      ┌──────────────────┐
      │ symbol function  │──► new closure ──► pool B ──► program B ──► native B
      └──────────────────┘
      ┌──────────────────┐
      │ retained root    │──► old closure ──► pool A ──► program A ──► native A
      └──────────────────┘          │
                          captured cells and literal graph

release root → collect unreachable objects → prune program A → close native A
```

The [machine](../../../../../../apps/common-lisp/src/world/machine.ts) indexes executable units by their Lisp pool. The machine's index does not determine Lisp reachability. After collection, `Machine.describe` first prunes dead keys and invokes each discarded executable's `close` method. `Session.describe` requests that description and adds heap and stream counters. This order matters. Reading the kernel mapping count immediately after a Lisp collection but before pruning can overstate the number of live windows.

[Native windows](../../../../../../packages/run/src/native/window.ts) are handles for machine-code images. [The window builder](../../../../../../packages/run/src/native/window-image.ts) creates a temporary directory, links a shared object and removes the temporary files. A live handle can keep the executable mapping after unlink. CL-016 [counted those mappings independently](../../CTK-CL-016--general-common-lisp-native-compilation/scripts/11-views.mjs). Repeat the same Linux observation by counting executable rows with a `ctk-window-` shared-object path in the current process's mapping table. Exclude the one-time Node addon. Keep only counts. Compare the physical mapping count with the linked and released totals. A source-only test with a fake native handle could count calls to `close` while missing a native loader leak.

### Minimal, composed and observational calls

```js
const session = new Session()
session.evaluate('(defun compute (x) (+ x 1))')
const world = session.world
const name = world.package('COMMON-LISP-USER').find('COMPUTE')
const old = world.retain(world.symbol(name).function.get())
try {
  session.use(native(nativeWindow))
  session.evaluate('(defun compute (x) (+ x 2))')
  const x = world.heap.integer(40n)
  session.call(old.get(), x) // 41, from the earlier VM closure
  session.call(name, x)      // 42, through the current function binding
} finally {
  old.release()
  world.heap.collect()
  world.heap.verify()
  const { programs, native, streams } = session.describe()
  session.close()
}
```

The actual tests keep each workload in one backend so the exact owner count is independently predictable. The mixed example above demonstrates how a client can compose them. An observer of a native service is installed through `native(nativeWindow).observe(event => ...)` before compiling the function. It runs synchronously between a completed native region and the requested host operation. The [RegionEvent contract](../../../../../../apps/common-lisp/src/world/backend.ts) distinguishes a region that entered machine code from an immediate service. A positive invocation delta proves actual native entry for a named operation.

## Derive the workload from prior evidence

Read the final rows of the CL-017 [x64](../../CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/49-reload-x64.txt) and [arm64](../../CTK-CL-017--common-lisp-system-loading-and-platform-integration/sources/49-reload-arm64.txt) reload records. [49-reload.mjs](../../CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/49-reload.mjs) booted ASDF, loaded CL-PPCRE tests, rebuilt after a feature change and then reused the products. The first and second builds each compiled 43 source components. The third compiled none. Both final sessions held 1,709 programs after 4,534 native links and 3,866 releases. Subtraction gives 668 still-live native units. [49-window.mjs](../../CTK-CL-017--common-lisp-system-loading-and-platform-integration/scripts/49-window.mjs) separately measured retained host IR with a weak reference. These are recorded exposures, not implementation limits.

A prior count of 4,097 in [the loader test](../../../../../../packages/run/test/window.test.ts) counts calls into native code. It does not measure independent Lisp definitions. No distinct long single-name Lisp edit trace was available. The control below creates one, using the measured number of actual native links. The same input counts on both engines make implementation differences visible.

| Series | Input construction | Exposure per process |
|---|---|---|
| Single-name control | Replace a function in the same session, using source evaluation and one retained predecessor per observation interval. | 4,534 installed definitions including the initial definition |
| File cohort | Create 43 names in distinct files. Replace one prior live-program population of 1,709 definitions. Grow by retaining 668 replaced closures. Release them in groups, then repeat the fixed phase. | 43 + 1,709 + 668 + 1,709 = 4,129 installed definitions |
| Interruption controls | Drive a known service, request, read or callback without interruption, then inject the named fault and repeat a successful request. | One trial per distinct effect and control path, with a 43-operation loop where repeated ownership is at issue |

These generated definitions model replacement and ownership. The real dependency behavior is covered by the [two-system ASDF run](../scripts/84-consumer.mjs) and the earlier full CL-PPCRE rebuild. Re-running the upstream suite per generated replacement would mix planner state and source parsing into the ownership experiment. The file cohort uses genuine `CompiledFile` encoding, decoding and loading. The single-name control exercises direct interactive evaluation. The two inputs deliberately separate identity turnover from a growing package of distinct interned names. An ever-growing namespace would retain symbols even if every superseded program had been released.

### Sequence and checkpoints

Use one deterministic permutation of the 43 file indices per edit group. Retain the event seed and derivation in the record. Process the final partial group rather than rounding the exposure up. A stamped function returns the definition's generation and a computed value on its input. The explicit input and generation give an independent expected packet. Before controlling the live set, run a small probe to confirm what the loaded fixture owns, that the compiler actually invokes the selected backend and that the observer can see its independent mappings.

```text
initialize one session and take a post-library baseline
install the first definition of every selected name
for every edit group
    retain the function words that should survive replacement
    install distinct successors
    call the new functions through their names
    force collection and prune
    call the retained functions through their old words
    verify result packets, liveness, owners and physical mappings
    release the selected external roots
    force collection, verify, prune, and check retirement
grow the retained set to one prior live native population
release in reverse groups, observing each transition
repeat the original fixed experiment with the same initial name set
close the session and check complete program and window retirement
```

The probe and driver must avoid hidden host roots. Keep scalar counters, numeric labels and printable results. A retained old closure is an explicit `World.retain` result that belongs to the experiment. A saved identifier used for a liveness check is a raw tagged word that does not participate in the root set. A diagnostic retaining an entire graph or live debug stop in an array would change host memory independently of the Lisp workload.

### Measurements and decision rules

At each checkpoint collect the traced heap, verify it, read `Session.describe()` to prune, and check `session.platform().describe()`. For the host-memory reading let the JavaScript turn end and request an exposed Node collection. Reuse the CL-017 process-memory fields. The pilot must confirm the current worker exposes these capabilities, including the self-only descriptor and child counts, before the full run relies on them.

| Owner | Measurement | Interpretation |
|---|---|---|
| Lisp values | Live object count, used and reserved words, allocation, collection and reclamation totals | Track live references separately from arena capacity. Explicit held words survive. Released fixture closures and unique pools disappear. |
| Compiled code | `programs` and `native.linked - native.released` | A known number of active and externally held definitions determines the expected program delta. A native profile must enter machine code. |
| Executable memory | `native.liveBytes` and live window mappings | Compare ownership and final release. Record sizes without constraining code generation. |
| Streams and providers | Open and pending stream counts, tracked file wrappers, own file descriptor count | Every handle opened by the file trial must close exactly once. Compare quiescent descriptors against the initialized process baseline. |
| Foreign calls | Open handles, active calls, retained callbacks | Counts are nonzero in the nested callback. They must return to zero at the observed idle boundary. |
| Host runtime | Node RSS, V8 live and reserved heap, external and ArrayBuffer bytes, own child count | Record the complete series. Inspect allocator retention separately from traced objects. The experiment must not leave worker subprocesses. |

A high RSS value does not establish a leak. Test the exact owners first and compare fixed phases before and after deliberate retention. A capacity increase that persists after release is distinguishable from a retained program. If an owner count is wrong, preserve the first failing interval and inputs, reduce the responsible schedule, and change production code only after reproducing the fault. No fixed RSS threshold is justified by this evidence.

## Interrupt actual operations

Use a fresh session for each fault family and reuse that same session within a family. A new process for every failing request would hide contaminated dynamic bindings and unreleased calls. Record the control result, the operation that actually failed, the observable state during transfer and the next ordinary result. Use the two engines independently. Cross-check packets against fixed expected values first and against the other engine second.

### Debug before unwinding

Read [recovery.test.ts](../../../../../../apps/common-lisp/test/recovery.test.ts) and [debugger.ts](../../../../../../apps/common-lisp/src/world/debugger.ts). A debugger callback is synchronous. `stop.frames().describe()` exposes argument and lexical locations as printable values. `stop.evaluate` executes a nested form while the dynamic bindings are live. It does not implicitly install lexical names from the selected stack frame into the evaluator. Capture lexical values through the frame description and dynamic values through the nested evaluation.

```text
outer request with *scope* = :outer
  establish restart clauses and a declining condition handler
    enter FAIL-HERE with a known argument and a derived local
      bind *scope* = :inner
      signal ERROR inside UNWIND-PROTECT
        inspect frames, evaluate dynamic scope, collect
        invoke the selected restart by identity
      cleanup records its effects in the inner scope
  restart clause observes the restored outer scope
next request exercises ABORT, then a normal call
```

Use two same-named restarts with distinguishable actions to check selection by identity. The debugger can inspect `stop.restarts().describe()` and invoke `stop.restarts().get(id).invoke(value)`. The escaping invocation transfers control. Assertions placed after the invocation inside that callback would not run. Check the result and cleanup sequence in the driver after the call. Exercise an explicit ABORT clause and a separate unhandled error. After the transfer, invoking a saved restart must report expiration. Avoid retaining the complete stop beyond that one check.

### A known heap budget

[Heap.make](../../../../../../apps/common-lisp/src/world/heap.ts) accounts for the header word and the payload. It compacts the live graph before deciding whether a reservation fits. With `maxWords` set, a request beyond the limit can produce the host diagnostic `heap word limit exceeded`. Do not report that host error as a Lisp `STORAGE-CONDITION` unless a Lisp handler actually observed it.

First run the fixture without a maximum. Measure its initialized live size and the arena capacity after a complete ordinary execution. Use that demonstrated capacity as the finite budget for a second world with verification enabled. Run the successful small call first. Invoke the same previously compiled function with an array payload larger than the remaining capacity. The function records a visible mutation before allocation and allocates a small witness during `UNWIND-PROTECT` cleanup. A direct `session.call` avoids spending the measured allowance on compiling another driver. Observe the actual refusal, dynamic state, cleanup witness and next successful call. The deliberate failure uses the Lisp arena limit. It must not exhaust the operating system.

### Partial file reads and nested LOAD

A [FileSystem](../../../../../../apps/common-lisp/src/world/file-system.ts) supplies root-relative paths. `nodeFiles(root)` owns the Linux directory capability. Its caller closes that provider. The [file loader](../../../../../../apps/common-lisp/src/world/file-loader.ts) owns each opened pathname handle, performs positioned reads and closes it in a `finally` block. A borrowed stream has different ownership, so this experiment explicitly uses pathnames.

Wrap the real provider's `open` operation. For a chosen inner file return a valid prefix on the first read, then fail the next read with a named interruption. A prefix ending after a visible complete form makes accidental partial execution observable. The outer file loads the inner file inside a dynamic extent with cleanup. Observe the Lisp condition and pathname, whether any prefix effect escaped, the outer cleanup, restored load path, package, readtable and every opened handle. Disable the fault and load the same files successfully. A missing file alone would test lookup before any handle had been read.

### Foreign exits and pending cleanup

Use the pinned SQLite amalgamation from `sqlite-3.54.1/0/sqlite-amalgamation-3540100` and [the installed binding](../../../../../../apps/common-lisp/src/node-sqlite.ts). The [CL-017 query fixture](../../../../../../apps/common-lisp/test/sqlite.ts) establishes a real native callback protocol. The only database is an in-memory connection. A callback invokes a second query synchronously. A named host observation inside the inner row collects the heap, records the open-handle count and current callback roots, then Lisp issues a nonlocal transfer carrying allocated values.

```text
Lisp outer extent → C query → Lisp row → C query → Lisp row
                                                   collect
                                                   throw packet
Lisp cleanup      ← C exit  ← unwind   ← C exit  ← unwind
   collect with a pending packet
   close database
   inspect packet, counts, fresh query and next ordinary call
```

The returned packet must cross both C invocations. Compare this path with normal callback completion, an early stop and a signaled row error. Use `session.platform().assertIdle()` after explicit close and verify zero retained callbacks and active calls. A handwritten JavaScript callback alone cannot exercise SQLite's abort return, argument copying, handle leases or the transfer back into Lisp.

### Service coverage and guard invalidation

[The native ABI](../../../../../../apps/common-lisp/src/world/native-abi.ts) classifies bytecode operations into direct, guarded and mandatory service operations. A service resumes the existing machine at a precise bytecode position. An immediate service may require no machine-code invocation for that particular region. Use [CL-016's activation study](../../CTK-CL-016--general-common-lisp-native-compilation/scripts/21-activation-observer.mjs) and [native-flow.test.ts](../../../../../../apps/common-lisp/test/native-flow.test.ts) as starting cases.

A compact source corpus must reach ordinary control, boxed and dynamically scoped variables, closures, optional argument handling, multiple values, indirect calls, nonlocal exits and cleanup. Collect on **every** reported service event in the selected source, including requests that precede cleanup or resume. Keep counts by operation and compare against the complete current set capable of requesting a service. Record missed operations explicitly. Check the program's expected value and mutation log with and without the observer. An ordinary independent VM execution supplies the control for observable effects. An observer interruption has no ordinary execution equivalent, so use the same visible prefix and an intentional Lisp exit as its control.

In a second case, install a synchronous host operation between an observable Lisp store and a guarded arithmetic use. Change the active operator cell in that operation, retain its old value and collect. Check that the rest of the application observes the replacement without duplicating the store. Restore the original operator in the host driver's `finally` block. Confirm the next call observes the original implementation. This mutation is a private runtime test of guard invalidation. Lisp applications need not modify the standard package.

Finally reproduce the interruption just before `SCOPE` in protected code. Collect before throwing from the observer. The cleanup consumes a saved cons, allocates a result and must execute exactly once. Count the corresponding resume event. A second request must still execute normally. A result-only check could miss a duplicated store or a repeated cleanup.

## Implementation and review order

1. Run the smallest observation probe under Gate. Check the Linux counters in a disposable process, the real executable mapping, an old and a new closure, explicit release, the completed-program counts, and the pinned history row parser. Use its observation to settle the expected deltas and the initial workload cost.
2. Implement one reusable ticket-level recorder for the single-name and file-cohort sequences. Keep resource state with the tested session, preserve primitive observations in newline-delimited records and retain the measured controls. Use the existing stage and backend APIs. No global registry or alternative compiler path is needed.
3. Run the extended sequences through Gate on Linux x64 and arm64. Keep the backend, toolkit checking mode, counts, seed and UTC interval together. Record elapsed exposure rather than using it as a correctness criterion.
4. Add the recovery, budget, loader, service and SQLite cases. Keep the replay source and first failure before any fix. For a demonstrated implementation defect add a focused application regression alongside the minimum correction.
5. Reconcile the raw rows against the expected owners and work counts. Include the first discrepant transition, if present, and separate observations of retained host memory. Publish the per-profile evidence and its limits here.

### Later

- A production service-level claim requires observed customer workloads and deployment history.
- An asynchronous foreign API would require a distinct lifetime contract. The current platform permits synchronous callbacks.
- Exhaustion of process memory and persistent storage belongs in a separately provisioned failure environment.

## Initial observations

The narrow [ownership probe](../scripts/90-probe.mjs) ran first. [Its x64 record](../sources/90-first-results.txt) showed 31 loaded library programs after the initial collection. Loading a stamped definition left 32 programs, overlapping a retained definition left 33, and releasing its explicit root returned the count to 32. The native versions had one, two and one executable mappings respectively. The observed closure's pool is slot 1, also used in [Machine](../../../../../../apps/common-lisp/src/world/machine.ts). Each fresh definition created an additional transient native initializer for the mutable `LOAD-TIME-VALUE` cell. It had already been released by the first quiescent observation. Counting cumulative links alone would therefore overstate ownership.

The first two-engine [pilot](../sources/91-pilot-raw.txt) passed on both architectures in Gate [r8823](../sources/91-pilot-verdict.txt). Its single-name series made one replacement group after the starting definition. Its file series used 43 initial files, a 43-replacement baseline, a 43-owner growth phase, complete drain and 43 more replacements. The observed owner sets, independent mapping counts, file counts and post-close state agreed with the model. This verifies the required observation mechanisms on these hosts before scaling the input.

[90-observe.mjs](../scripts/90-observe.mjs) derives the full plan from the earlier reload records. It hashes the two complete input records in x64 then AArch64 order with SHA-256. The first unsigned little-endian 32-bit integer yields seed `3875438509`. [91-churn.mjs](../scripts/91-churn.mjs) chooses `(seed + epoch + withinGroup) mod width`. This is a repeatable rotation. There is no reliance on host random state. Every held and current closure is called again after collection, and every released function and its pool are checked for retirement.

The pilot's longest 44-definition and 172-definition native exposures in the remote worker records were approximately seven and 26 seconds. Scaling by the selected counts gives about twelve and eleven minutes for one full profile. The Gate plan reserves 24 minutes per native job for two separate processes, with the same 60-minute outer timeout used for the earlier reload study. VM exposures fit the earlier short-test envelope. These are scheduling estimates based on the pilot. Elapsed time is not a verdict condition or a throughput comparison.

## What the full series established

[Gate r8828](../sources/91-full-verdict.txt) ran eight jobs on tree `87c21faa2f05d134`. Each job started a fresh checks-off Node process followed by a fresh checks-on process. The x64 worker on uu used Node 24.18.0 and the arm64 worker on bling used Node 26.8.1. A difference between the workers may include the Node version and the allocator as well as the architecture.

[The independent reconciliation](../scripts/96-assess.mjs) reads the [compressed, unedited Gate log output](../sources/91-full-raw.txt.gz). In addition to reconstructing all 16 identities it checks the packet counts without executing the compiler. Every install immediately invokes its definition. Every sample records counters *before* the calls on current and held functions. Consequently, a sample's packet count equals the installed definition count plus the sum of current and held owners at all prior samples in the same process. A missing call would appear at the first subsequent sample. The reconciliation also reconstructs phase boundaries and compares live programs and mappings at each row.

| Quantity | Single-name process | File-cohort process | Total over 16 processes |
|---|---:|---:|---:|
| Collected observations | 215 | 195 | 3,280 |
| Definition installations | 4,534 | 4,129 | 69,304 |
| Verified invocation packets | 4,853 | 26,534 | 251,096 |
| Explicit host root releases | 106 | 4,086 | 33,536 |
| Native links in a native process | 9,068 | 8,258 | 69,304 across eight native processes |
| Physical native entries in a native process | 43,358 | 216,401 | 1,039,036 across eight native processes |

The equality between total links and total installations is incidental. Each generated definition in these fixtures also executes a temporary initializer. Half the processes used the native backend. The source and compiled-file paths do not promise any particular number of links. In contrast, the end of each session must release all linked programs.

### Ownership at the peak and after release

The measured library contributes 31 program owners at rest. Replacing the single name alternates between 32 and 33 owners when one predecessor overlaps the current definition. With 43 current definitions the file workload starts at 74 owners. Retaining 668 obsolete definitions raises the total to 742. The native mappings go from 43 to 711 and return to 43. Session close leaves zero program owners and zero generated mappings. This observation concerns the machine and executable windows. The script still owns a World containing interned names, so closing the session does not imply an empty world heap.

```text
                                     inherited     current   retained    total
first fixed period after release             31          43          0       74
peak of intentional overlap                  31          43        668      742
last fixed period after release              31          43          0       74
closed machine                                0           0          0        0
```

No observation showed a surviving discarded function or pool. The driver compared each stale numerical handle with `heap.alive` after releasing its actual root. The descriptor count stayed at 21 in each initialized process. Child count, active foreign calls, retained callbacks, open handles, open streams and pending stream operations were zero at each quiescent sample.

### Fixed-set observations by profile

The table below is derived from [96-first-local.txt](../sources/96-first-local.txt). Time measures the elapsed span of an actual session, with instrumentation active. These are exposure records from scheduled correctness jobs. No throughput claim follows from them. The longest individual session lasted 500.803 seconds. Parallel execution does not justify adding the durations to infer continuous service life.

For the single name, compare the first and last released checkpoints. For the file cohort, compare the last released checkpoint in each full 1,709-edit fixed period. Each process had identical traced object counts and identical used words at **all** its released fixed checkpoints. The table reports one value for each. The boundary samples vary across processes. Compiler construction and runtime initialization are part of each observation. Memory pairs show the start and end observations in MiB, rounded to one decimal place.

| Host | Engine | Checks | Series | Seconds | Objects | Live words | RSS | Used V8 heap |
|---|---|---|---|---:|---:|---:|---:|---:|
| x64 | vm | off | single | 13.571 | 1127 | 3259 | 134.2 → 138.2 | 21.7 → 22.5 |
| x64 | vm | on | single | 12.430 | 1127 | 3259 | 135.1 → 140.1 | 21.7 → 22.5 |
| x64 | vm | off | cohort | 18.512 | 1253 | 3637 | 153.4 → 191.3 | 23.4 → 23.5 |
| x64 | vm | on | cohort | 15.901 | 1252 | 3634 | 153.5 → 192.5 | 23.5 → 23.6 |
| x64 | native | off | single | 397.034 | 1126 | 3256 | 254.8 → 277.0 | 25.1 → 21.8 |
| x64 | native | on | single | 500.803 | 1127 | 3259 | 262.5 → 284.9 | 26.1 → 23.1 |
| x64 | native | off | cohort | 383.327 | 1253 | 3636 | 277.7 → 299.1 | 24.2 → 24.2 |
| x64 | native | on | cohort | 457.161 | 1253 | 3636 | 289.0 → 320.9 | 25.2 → 25.5 |
| arm64 | vm | off | single | 5.904 | 1127 | 3259 | 128.7 → 144.3 | 21.5 → 22.2 |
| arm64 | vm | on | single | 6.119 | 1127 | 3259 | 130.8 → 141.9 | 21.4 → 22.2 |
| arm64 | vm | off | cohort | 8.080 | 1253 | 3636 | 164.5 → 178.3 | 23.2 → 23.3 |
| arm64 | vm | on | cohort | 8.068 | 1253 | 3637 | 164.2 → 177.6 | 23.2 → 23.3 |
| arm64 | native | off | single | 327.164 | 1127 | 3258 | 205.1 → 204.9 | 25.2 → 21.7 |
| arm64 | native | on | single | 424.102 | 1127 | 3259 | 201.1 → 231.8 | 25.9 → 22.6 |
| arm64 | native | off | cohort | 312.970 | 1253 | 3637 | 207.3 → 222.4 | 24.0 → 24.2 |
| arm64 | native | on | cohort | 399.297 | 1252 | 3634 | 235.0 → 229.1 | 25.1 → 25.2 |

All eight cohorts grew the Lisp arena from 8,192 to 32,768 words. The corresponding change to Node's ArrayBuffer count was exactly `(32,768 − 8,192) × 8 = 196,608` bytes on every profile. The live Lisp data returned to the earlier size. Retaining this capacity therefore accounts for only a small fraction of the observed RSS increase. For example, the x64 checks-on VM gained 38.953125 MiB of RSS while retaining just under 0.15 MiB of additional used V8 heap. Its total V8 heap capacity changed from about 91.3 to 156.0 MiB. Total capacity and resident pages measure different quantities. Counting the capacity increase as resident usage would overstate that evidence.

The x64 native checks-off cohort is a useful control. Its total V8 capacity stayed at 159.5 MiB while RSS increased by about 21.45 MiB. The arm64 native checks-on cohort ended with about 5.84 MiB *less* RSS. A fixed live set alone therefore cannot explain the resident-memory history. These profiles justify a separate pressure experiment.

### Design addendum for host allocation attribution

The question is how much resident memory the host allocator can return at the end of an otherwise healthy session. Restrict the experiment to the two Linux workers with the existing private Node-API builder, a glibc allocation interface and readable self-process memory counters. Probe that interface on each host before running a larger experiment. Use ordinary C declarations and `bindings(package).source(text).bind(...).plan().get('module')`, with an interned Lisp name in the private world checked through `Session.call`. No production operation, platform setting or external process is needed.

The simplest approach is to stop at the endpoint table. That already distinguishes Lisp arena bytes and V8 capacity but cannot say whether a Linux allocator has free resident extents. A second approach is a targeted request to release unused host pages. Apply that request once in a diagnostic process, after comparing with an identical C call that performs no release. Keep the full-series results separate because an allocator intervention changes future behavior.

```text
open a private session and install the observation procedure
run one full rotation of 43 names
retain 668 obsolete definitions, using the same source, loader and root owner
drain the retained set and run a final full rotation
after the driver's ordinary full collection and before its validation calls
    record V8 and Linux process counters
    call the procedure without a trim request and record the same counters
    call the procedure with malloc_trim(0) and record the same counters
    compare owners and the ordinary current definitions
close and check resources as in the complete series
```

One rotation before and after growth touches each current name exactly once. It is enough to reproduce the same peak retained population with a smaller number of fresh compilations. This deliberately changes the number of fixed edits, so the diagnostic can establish a mechanism but cannot apportion every byte in r8828. Include Linux `Rss` and anonymous resident pages, V8 used, reserved and physical heap bytes, plus the private allocator's free and used byte counters where available. Report the signed changes separately, without asserting a minimum reduction. A negative or unchanged result is informative. Unreturned memory could still be in live native structures, partially occupied allocator pages, V8 mappings, the active loader or another process-owned region. A trim response does not justify making the intervention a regular session policy.

The first private x64 probe exercised `mallinfo2`, `malloc_trim`, `/proc/self/smaps_rollup`, `getHeapStatistics` and a subsequent Lisp call in one Node process. The [probe log](../sources/96-probe-local.txt) shows 143,278,080 resident bytes before the no-op and 143,298,560 afterward. The trim reduced the reading to 132,091,904 bytes. This process had not yet redefined any functions. Startup alone can therefore leave memory that the allocator can return.

That observation calls for a matched compiler control. Reuse [the existing churn driver](../scripts/91-churn.mjs) and hold constant the initial 43 definitions, 43 edits in the first rotation, 668 middle edits and 43 final edits, for 797 installs per process. In the immediate-release variant release old definitions after each group of at most 43 replacements. In the retained variant accumulate all 668 before draining. Each run takes the same number of checkpoint samples. Each must repeat the active and held calls, so the retained variant intentionally invokes more functions. Report that difference and avoid interpreting the contrast as a pure allocation-rate estimate. Apply the identical no-op and trim intervention to both groups at the final released observation. This control is more informative than using a just-started process as the sole comparison.

## Recovery results by fault

[Gate r9050](../sources/95-verdict.txt) ran each of the four suites on both hosts. Every job started separate checks-off and checks-on processes. Each process ran its VM and native cases independently. The [raw rows](../sources/95-raw.txt) include the condition, stack frame, binding values, operation counts, return packets and resource counts. The counts below are per engine and per checks mode on a single host unless noted. VM code recorded zero physical native entries.

| Exercise | Observed behavior in every profile | Native entries |
|---|---|---:|
| [Debugger](../scripts/92-debug.lisp) | 129 stops and 129 cleanups across 43 restart, ABORT and unhandled-error triples | 6,665 |
| [Arena](../scripts/92-budget.lisp) | 43 refused requests, 43 successful retries, 87 visible mutations including the warm-up | 1,419 |
| [Nested load](../scripts/93-load.mjs) | 43 interruptions and 43 complete retries, 215 reads, 172 opens and 172 closes | 3,139 |
| [SQLite](../scripts/95-sqlite.mjs) | 172 protected queries, 688 observed callback or cleanup boundaries, 172 fresh connection checks | 11,137 |

### How to read the first debugger packet

The initial call enters RISKY with X equal to 0. Its local Y is 1. [The controller](../scripts/92-recovery.mjs) inspects those values through the frame at source offsets 260 through 280 of `92-debug.lisp`. Both dynamically active handlers decline the condition. The callback evaluates a nested form while the inner scope is still live, forces collection, then passes the resulting list to the second SUPPLY action. The four values in the first packet are

```lisp
(:INNER 0 (:NOTICED :OUTER-HANDLER))
:OUTER
(:NOTICED :OUTER-HANDLER (:CLEANUP :INNER))
1
```

The first value observes the frame before cleanup. The next two values observe the resumed outer scope and the cleanup executed while the inner scope was live. The last value proves that this request ran one cleanup. An invocation through the saved restart reports expiration after return. The controller repeats the case through ABORT, then lets a third error cross the host boundary. Each following ordinary request sees `:TOP`. The program count is 36 before and after this sequence, including the debugger's nested evaluations.

### What the heap refusal means

Each warmed world demonstrated 4,096 words of capacity. At the first attempted oversize allocation, the request was for 828, 829 or 831 array elements according to the exact collected world. The host reported `92-budget.lisp:339: heap word limit exceeded`. The Lisp storage handler recorded zero calls and the debugger received no stop. A program requiring delivery as a recoverable Lisp `STORAGE-CONDITION` cannot rely on this particular boundary.

The protected body incremented its counter before allocating. At the first refusal the immediate snapshot was `:TOP`, `2`, `0` and `(:INSIDE 2)`. After the final successful retry it was `:TOP`, `87`, `0` and `(:INSIDE 87)`. The used-word totals in each session returned to their measured pretrial level. The experiment proves that the attempted large reservation leaves adequate space for this small cleanup in this fixture. It makes no claim about the ability to allocate after every possible form of resource exhaustion.

### What the interrupted file contains

[The inner source](../scripts/93-load-inner.lisp) starts with `(incf *prefix*)` and a newline, exactly 16 bytes. The wrapped ByteFile returns those bytes on its first read. On the second positioned read it forces collection and throws the named failure. Lisp observes `(:INTERRUPTED "/inner.lisp")`. The outer cleanup runs and records its own pathname and private readtable. No prefix effect occurs on the interrupted request. The successful retry runs both prefix and body. After 86 total attempts both counters equal 43 while the cleanup count equals 86. The package, readtable, load path and truename all return to their previous values. The count of open descriptors starts and ends at 21.

### Native requests, resumed code and the missing guard case

The first corpus missed one operation. [The failing log](../sources/94-first-local.txt) records `"missing":["function"]`. A valid function cell normally lets generated code continue without a service request at the function lookup. The [corrected corpus](../scripts/94-native.lisp) requests a deliberately absent function and handles `UNDEFINED-FUNCTION`. This single case forces transfer at the original lookup. Both observed variants subsequently collected at all 26 operation kinds that can request service under the current ABI.

`bind`, `block`, `call`, `catch`, `cleanup`, `closure`, `defun`, `done`, `function`, `global`, `go`, `ifBound`, `leave`, `mvBind`, `mvCall`, `progv`, `protect`, `read`, `reserve`, `resume`, `return`, `scope`, `set`, `specialDef`, `tagbody`, `throw`.

The [native driver](../scripts/94-native.mjs) compares ordinary values and mutation histories against an independent VM session. It changes the multiplication operator after recording a visible write. One request returns 6, the following ordinary call returns 9, and the mutation serial advances once per call. A separate observer interrupts the first SCOPE after PROTECT. It collects before throwing. The cleanup copies the previous cons onto a fresh witness list and updates its counter. The saved value is `(4 . 7)` on the interrupted path and NIL on the next normally completed path. The VM and unobserved native cases supply a corresponding intentional Lisp exit.

| Variant | Reported service regions | Physical invocations | Invocations with nonzero entry PC | Guard misses during 86 writes |
|---|---:|---:|---:|---:|
| Native, observed | 2,868 | 1,622 | 1,434 | 43 |
| Native, observed, specialization disabled | 3,104 | 1,856 | 1,668 | 0 |

Both observed runs recorded 43 forced interruptions and 43 matching resumes. The two event histograms differ only in `call`, which rose from 328 to 564. This is evidence that policy selection changed the generated execution path while preserving the tested values. It supplies no speed comparison. The request count and the physical invocation count differ because some resumed positions immediately request a machine operation.

### Foreign callback lifetime

[The SQLite program](../scripts/95-sqlite.lisp) has a three-row table. It uses the aggregate query inside each outer row. The complete variant visits all three rows. The stop, signaled error and thrown packet variants terminate after the first row. Each cleanup reads the ownership triple before closing the database.

| Site | Open handles | Active calls | Retained callbacks |
|---|---:|---:|---:|
| Outer row, including the observing operation | 1 | 2 | 1 |
| Inner row, including the observing operation | 1 | 3 | 2 |
| Pending cleanup, including the observing operation | 1 | 1 | 0 |
| After explicit close | 0 | 0 | 0 |

The THROW path returns both `(#("1" "水🙂") #("id" "label"))` and `(#("3") #("n"))` after those collections. The error path returns `:ROW-ERROR` and the original string `"row failure 1"`. The following database opens a different in-memory connection and asks SQLite for its version. The exact result is `"3.54.1"`. Both the 35 live programs and the 21 process descriptors return to the pretrial count.

### Separate the missing signal from a missing handler

The arena test observes no Lisp signal. The simplest interpretation is that the host limit bypassed the condition mechanism. An alternative would be a broken handler or a marker that never changes. To distinguish these, run a positive control in the same bounded world after the final successful call, leaving the earlier measurements intact.

[The hash-table preflight](../../../../../../apps/common-lisp/src/world/hash-tables.ts) checks `capacity(n)` before allocating any buckets. The first excluded size is `storageLengthLimit`, exposed in this implementation as [ARRAY-DIMENSION-LIMIT](../../../../../../apps/common-lisp/src/world/arrays.ts). Ask for that exact size. The preflight signals `STORAGE-CONDITION`. The same kind of declining handler should increment `*signals*` exactly once, an outer clause should observe the condition, and an ordinary follow-up request should still see the preceding cleanup witness. This is a CTK-specific boundary observation, not a portable requirement that all Common Lisp hash tables use the array limit.

The [first local control run](../sources/92-signal-local.txt) confirms [the preflight fixture](../scripts/92-limit.lisp) returns `STORAGE-CONDITION` and 1 in both backends and both checks modes. The following call sees `:TOP`, 87 writes, one observed storage signal and the existing cleanup witness `(:INSIDE 87)`. The preflight and the allocator refusal therefore have distinct visible behavior in the same bounded Lisp world.

### Follow-up design for repeated peaks

The [first completed x64 native job](../sources/96-x64-allocator.txt) in the matched trial left roughly 26–27 MiB of additional resident memory after the trim in the retained variant relative to its release control. Almost all of the difference is anonymous memory. The extra live V8 data and the Lisp arena capacity alone do not explain its size. Simply interpreting that difference as a leak would confuse capacity that can be reused with allocations accumulated on every replacement.

To distinguish these cases, use the same driver, backend, process accounting and post-collection intervention before the first peak and after each of three equal peaks on the local x64 worker. The first peak establishes exposure, the second asks whether capacity can be reused, and a third gives a second distinct interval within the same process to see whether the same increase recurs. These intervals share the process and are not independent statistical trials. Keep one 43-name rotation between peak sets so later calls can still verify each current function. The count is 43 initial names, 43 initial edits and three groups of 668 held replacements plus 43 fixed edits, or 2,219 installations. Inspect the measured deltas between released observations without an RSS threshold. Any monotonic pattern remains an observation for this host, duration and workload. This local diagnostic does not change the release qualification of the separately measured two-host profiles.

### What a second and third peak did locally

The [local x64 Gate request](../sources/96-repeat.txt) ran the original pilot plus both repeated-peak programs. The [compressed record](../sources/96-repeat-raw.txt.gz) contains every checkpoint from both engines with checks off and on. Each process completed 2,219 installations, 2,176 explicit releases and 38,970 checked invocation packets. All four fixed observations have 74 live programs. Native observations report 43 executable windows with a total of 592,368 live ELF bytes. Both engines return to exactly 3,640 live Lisp words in the checks-off worlds and 3,643 words in the checks-on worlds. The arena grows once from 8,192 to 32,768 words.

The cells under edit counts below are RSS in MiB after requesting a host trim. Edit 86 is the first released rotation before a peak, and the next three samples each follow a fresh peak, drain and subsequent fixed rotation. The last column gives the three corresponding physical heap readings reported by V8.

| Engine | Checks | Edit 86 | Edit 797 | Edit 1,508 | Edit 2,219 | V8 physical MiB |
|---|---|---:|---:|---:|---:|---|
| vm | off | 134.91 | 187.39 | 187.46 | 187.60 | 98.7 / 98.7 / 99.2 |
| vm | on | 136.11 | 179.04 | 188.59 | 188.74 | 86.9 / 96.7 / 97.2 |
| native | off | 275.00 | 295.46 | 301.17 | 306.18 | 160.3 / 161.5 / 160.3 |
| native | on | 280.71 | 311.33 | 311.75 | 312.99 | 162.0 / 162.3 / 162.8 |

VM checks-off changed by about 0.21 MiB across the two reuse intervals. VM checks-on rose by about 9.55 MiB at the second peak, alongside an increase of about 9.85 MiB in V8's physical heap reading. The third observation changed by only about 0.15 MiB in RSS. The first two samples alone would have missed this delayed growth.

Native checks-off gained another 5.71 and 5.01 MiB in successive reuse intervals. Native checks-on gained 0.42 and 1.24 MiB. Both native sessions had 419,704 ArrayBuffer bytes at the three post-peak samples. The final close had zero programs and zero generated mappings while the process still occupied approximately 305.32 and 312.59 MiB respectively. There is residual anonymous memory growth to investigate. These measurements establish neither an unbounded leak nor a fixed ceiling.

Trace the explicit release path through [Machine.release](../../../../../../apps/common-lisp/src/world/machine.ts), [the native executable](../../../../../../apps/common-lisp/src/world/native.ts), [the runner's window wrapper](../../../../../../packages/run/src/native/window-image.ts) and [the Node-API close function](../../../../../../packages/run/src/native/window.c). A closing window removes the wrap, calls `dlclose` and frees its C allocation. The disappearing generated mappings confirm that the image ownership changed. That counter cannot tell how much of the surrounding JavaScript, loader or allocator state is resident.

A useful follow-up is to keep the same schedule of held handles while comparing two distinct activities. The first opens multiple handles to one compiled image through the existing private `withWindowImage` callback in the runner. The second generates separate images via `nativeWindow`. [The existing runner test](../../../../../../packages/run/test/window.test.ts) demonstrates the first operation. Multiple handles to one image may share mappings, so count both handle releases and distinct mappings in that comparison. Preserve independent writable invocation scratch and explicit handle closure in either case. This belongs to the compilation-unit review.

### What remained after matching both Linux workers

All eight jobs in [the last two-host request](../sources/96-memory-verdict.txt) passed. Each of the following rows compares two fresh processes. Each performed 797 installations. The left number in a pair is the run that released batches at 43 retained functions. The right number is the run that kept up to 668 simultaneously. The two workloads verified 3,142 and 13,162 invocation packets respectively. The workload includes exercising every retained function, so the invocation counts necessarily differ.

The [process records](../sources/96-memory-raw.txt.gz) are 515,161 uncompressed bytes with SHA-256 `00ce516579acb7bcbaeb7f88878700361b9b7f729bbd02b4560c356c5307b4ce`. The [record reader](../scripts/96-assess.mjs) recomputes the [summary](../sources/96-final-assess-local.txt). RSS and V8 physical heap refer to the observations after the no-op control, before requesting `malloc_trim(0)`. Returned memory is the decrease in RSS at that request. The last column subtracts the post-trim release observation from the post-trim retain observation. Every number in those columns is in MiB and the differences use unrounded bytes.

| ISA | Engine | Checks | RSS | V8 physical | Returned | Extra after trim |
|---|---|---|---|---|---|---:|
| x64 | vm | off | 158.0 / 192.6 | 68.7 / 99.5 | 8.2 / 2.5 | 40.3 |
| x64 | vm | on | 156.1 / 188.4 | 68.7 / 96.8 | 4.7 / 6.5 | 30.5 |
| x64 | native | off | 282.1 / 311.4 | 161.0 / 162.0 | 3.7 / 6.7 | 26.2 |
| x64 | native | on | 291.6 / 320.6 | 163.0 / 163.5 | 9.1 / 10.9 | 27.1 |
| arm64 | vm | off | 165.6 / 173.3 | 79.0 / 75.2 | 10.9 / 10.7 | 7.9 |
| arm64 | vm | on | 164.7 / 169.5 | 79.5 / 74.2 | 13.3 / 11.1 | 7.0 |
| arm64 | native | off | 211.1 / 241.0 | 94.8 / 95.0 | 20.1 / 20.7 | 29.2 |
| arm64 | native | on | 235.2 / 266.8 | 96.4 / 96.8 | 24.3 / 26.4 | 29.4 |

All 16 trims reported success. In every case the observed RSS decrease equaled the decrease in anonymous memory while V8's physical heap reading was unchanged. The preceding no-op changed RSS by at most one 4 KiB page in these runs. The released workloads had an 8,192-word Lisp arena and the peak workloads had a 32,768-word arena. The live set at this point ranged from 3,640 to 3,643 Lisp words.

On x64 the VM's larger V8 physical heap accounts for much of the observed gap. On arm64 the V8 physical figure is lower after the larger workload. Native execution leaves an additional 26–30 MiB on both ISAs despite very similar V8 physical heap sizes within each row. The native result therefore merits a separate loader and allocator experiment. A memory budget for a deployed process has to include all these owners. The explicit Lisp arena limit only budgets Lisp words.

The same request observed eight positive preflight controls for `STORAGE-CONDITION` in addition to the allocation refusals. The [final assessment](../sources/96-final-assess.txt) validated the archived samples and controls. The records support separate claims for successful root release, normal condition dispatch and recovery from a failed host submission. They do not establish a Lisp-level exit from a genuinely full heap. That is a separate change.

## Reproduce or review the records

The code used for the trials is the private tree at `a98a6ae`, including the CL-018 integration at `d2416f2`. Changes from that point in this worktree are ticket-only. The churn driver is in `5ec3104`. The original fault fixtures are in `2928c42`. The positive storage observation and matched retention variant are in `820d7ef`. A new compiler revision requires a fresh run before making the same claims about it.

The normal repository checkout and [private installation instructions](08-building-and-qualifying-an-offline-common-lisp-source-installation.md) describe the workspace dependencies. The Linux worker needs the existing native toolchain and Node headers. The query case uses the cached SQLite files. The host allocation case also uses glibc, `/proc/self/smaps_rollup` and the ordinary process's self-mapping files. The driver reads aggregate memory numbers from its own process. It installs C procedures only in the isolated diagnostic world.

The short evidence review is independent of native compilers and SQLite. Use the repository root in a tmux session. Link only this ticket's record reader. Its single x64 Gate job reads the actual captured data from both hosts.

```sh
ticket=ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification
(
  set -e
  npm run -s gate -- link "$ticket/gate/96-assess.ts"
  trap 'npm run -s gate -- unlink 96-assess.local.ts' EXIT
  npm run -s gate -- test --here --base 075da21 --no-supersede --suites cl/churn-records
)
```

The following commands rerun the controlled experiments. They use the same baseline as the recorded branch. Substitute the actual branch base for a future candidate. The [request wrapper](../../../14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate) requires the project's existing access to the shared scheduler. A desktop `--here` trial only speaks for that host.

```sh
ticket=ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification
gate=ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate
(
  set -e
  npm run -s gate -- link "$ticket/gate/90-endurance.ts" "$ticket/gate/91-churn.ts" \
    "$ticket/gate/92-faults.ts" "$ticket/gate/96-memory.ts"
  trap 'npm run -s gate -- unlink 90-endurance.local.ts 91-churn.local.ts 92-faults.local.ts 96-memory.local.ts' EXIT
  "$gate" test --base 075da21 --no-supersede \
    --suites cl/endurance-probe,cl/churn-pilot,cl/residency-probe
  "$gate" test --base 075da21 --no-supersede \
    --suites cl/churn-vm-single,cl/churn-vm-cohort,cl/churn-native-single,cl/churn-native-cohort
  "$gate" test --base 075da21 --no-supersede \
    --suites cl/fault-recovery,cl/fault-load,cl/fault-native,cl/fault-sqlite
  "$gate" test --base 075da21 --no-supersede \
    --suites cl/residency-vm,cl/residency-native
)
```

To repeat the local x64 peak experiment independently, link the same memory configuration after the previous shell has unlinked its files.

```sh
ticket=ttmp/2026/12/15/CTK-CL-018--common-lisp-release-qualification
(
  set -e
  npm run -s gate -- link "$ticket/gate/96-memory.ts"
  trap 'npm run -s gate -- unlink 96-memory.local.ts' EXIT
  npm run -s gate -- test --here --base 075da21 --no-supersede \
    --suites cl/residency-repeat-vm,cl/residency-repeat-native
)
```

The [diary](../log/90-sustained-execution-and-recovery-diary.md) records each actual submission and log retrieval. For a fresh candidate, keep its records in a distinct ticket directory and preserve the Gate request IDs together with the code revision. The `log` command defaults to a tail. Make sure each long process has a START and END, every intermediate SAMPLE is present, and the assessor can account for all 16 sessions. The raw full history is 2,341,865 bytes before compression, with SHA-256 `49fbbd948950f4cc21025b41b5ba65623034adaa87e5917dbe96e12349963ec8`. This identifies the recorded evidence. A future correct compiler can produce different counters, sizes and bytes.
