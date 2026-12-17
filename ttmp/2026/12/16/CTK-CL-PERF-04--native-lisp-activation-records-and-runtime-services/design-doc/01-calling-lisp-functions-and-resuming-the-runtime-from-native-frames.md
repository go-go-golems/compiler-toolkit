---
Title: Calling Lisp functions and resuming the runtime from native frames
Ticket: CTK-CL-PERF-04
Status: active
Topics:
    - backend
    - frontend
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/backend.ts
      Note: Activation and execution contract
    - Path: repo://apps/common-lisp/src/world/machine.ts
      Note: Request and unwind semantics
    - Path: repo://apps/common-lisp/src/world/native-abi.ts
      Note: Frame layout
    - Path: repo://apps/common-lisp/src/world/native-frame.ts
      Note: Publish and restore
    - Path: repo://apps/common-lisp/test/native-machine.test.ts
      Note: Execution controls
    - Path: repo://packages/run/src/native/window.c
      Note: Synchronous buffer ownership
ExternalSources: []
Summary: Let generated callers and callees share a bounded execution stack and publish precise state at service exits.
LastUpdated: 2026-12-16T10:25:07.232634867-05:00
WhatFor: Calling Lisp functions and resuming the runtime from native frames
WhenToUse: Use after the first guarded call proof and before borrowing heap storage.
---

# Calling Lisp functions and resuming the runtime from native frames

**CTK-CL-PERF-04** · Milestone C • execution · [Performance roadmap](../../CTK-CL-PERF-ROADMAP--common-lisp-performance-roadmap/design-doc/01-making-common-lisp-programs-fast-to-build-start-and-run.md)

## The problem after arithmetic fusion

[PERF-02](../../CTK-CL-PERF-02--native-calls-and-guarded-specialization-across-lisp-functions/design-doc/01-keeping-arithmetic-calls-in-native-code-across-live-definitions.md) can remove a call when the entire computation is pure, the current target is known and every speculative effect can be discarded. A real Lisp application also invokes closures, allocates objects, writes cells, returns multiple values, signals conditions and crosses dynamic cleanup scopes. Replaying one of those operations can change a program's answer. This ticket changes how generated code preserves progress across calls.

Input is an installed, verified Common Lisp program in one synchronous Session. Implement transitions for same-installation direct calls, checked function values and nested returns. Begin with known arities and known packet storage. Preserve ordinary machine dispatch for argument processing, host primitives, dynamic effects and frames that cannot be represented directly. Include recursion up to the available checked storage, then continue through the machine. The domain includes code that uses both bytecode and native executables in one call chain.

### An observable test for progress

```lisp
(defparameter *log* nil)
(defun pair-of (x) (values x (1+ x)))
(defun visit (f x)
  (unwind-protect
       (multiple-value-bind (a b) (funcall f x)
         (push a *log*)
         (values b a))
    (push :cleanup *log*)))

(multiple-value-list (visit #'pair-of 4))  ; (5 4)
*log*                                      ; (:CLEANUP 4)
```

The callee returns one packet containing two Lisp words. A packet can also have zero values, which differs from a single NIL. Cleanup runs once, and the protected result survives cleanup. Replace the callee with one that throws to an enclosing CATCH. The body after the call must then be skipped, while cleanup still runs. Include a cleanup that itself transfers control. These cases determine what a native call must preserve.

## Current path and existing contracts

Read [backend.ts](../../../../../../apps/common-lisp/src/world/backend.ts). An `Activation` exposes a program counter, arguments by binding id, mutable slots, local identities and a stack of packets. The [machine](../../../../../../apps/common-lisp/src/world/machine.ts) owns additional state including a pool, active executable and dynamic control records. `Executable.resume(id, frame)` returns a `Request` immediately before the instruction at the reported program counter. The result includes whether generated code ran, transfer counts, completed steps and fast-path counts.

```text
Machine.drive
  -> Executable.resume
       -> transferAt ------------------> immediate request
       -> pack -> invoke -> publish ---> generated request
  -> select instruction at published pc
  -> update counters and call region observer
  -> step performs the requested operation
  -> next frame or result
```

[Native flow](../../../../../../apps/common-lisp/src/world/native-flow.ts) computes normal and nonlocal successors, packet depth and active and live bindings. [NativePoint](../../../../../../apps/common-lisp/src/world/native-abi.ts) distinguishes a debugger-visible active binding from one needed for a future computation. [Transfer analysis](../../../../../../apps/common-lisp/src/world/native-transfer.ts) uses toolkit backward dataflow to compute inputs for a segment. A minimal input set does not describe all roots of a suspended caller. [Frame publication](../../../../../../apps/common-lisp/src/world/native-frame.ts) returns actual values to the machine before any callback can collect or reenter.

## Proposed execution model

Keep one authority for Lisp effects in `Machine`. Allow a generated dispatcher to own a bounded segment of activations during a synchronous invocation. At its exit, reconstruct the machine state for every suspended caller and the innermost frame before executing a service. Use the existing instruction semantics for calls delegated back to the machine. Give each dispatch its own borrowed range so a nested host call cannot overwrite suspended storage.

```text
machine frames       generated segment while borrowed
+---------------+    +-----------------------------------+
| outer caller  | -> | A, suspended after call arguments  |
+---------------+    |     return to A at continuation k  |
                     +-----------------------------------+
                     | B, suspended awaiting packet      |
                     +-----------------------------------+
                     | C, before store or service at p   |
                     +-----------------------------------+
                                      |
                               publish A, B, C
                                      |
                      machine performs C's effect once
```

### Record layout and identity

These are proposed logical fields. Derive physical positions from [the existing layouts](../../../../../../apps/common-lisp/src/world/native-abi.ts) and the verifier. Never index a word buffer from an unchecked Lisp value.

| Field group | Meaning | Checked by |
|---|---|---|
| Owner | Installation, function index, current closure and pool | Machine and live call guard |
| Continuation | Caller offset, return instruction, destination packet, call phase | Flow and instruction semantics |
| Value storage | Arguments, lexical slots, named captures, packet lengths and values | Per-point layout |
| Dynamic boundary | Host control depth and materialization point | Machine |
| Root description | Lisp word positions and active identities, excluding raw metadata | Verified frame map |
| Capacity | Segment extent, frame extent and packet extent | Run entry and generated checks |

Use offsets relative to the borrowed segment. No JavaScript address or raw host stack pointer is a Lisp value. Validate each continuation against a reachable call instruction and a particular executable. Preserve pool liveness for old closures. A new global binding may affect a later lookup but cannot replace the code already running in a frame.

### Transition semantics

```text
enter call site with evaluated function and arguments:
    if tracing, an unsupported target or insufficient space:
        publish before call and let Machine.step invoke it
    validate live target, arity, layout and destination
    record suspended caller and the post-call continuation
    install callee arguments, captures, owner and entry point
    continue in generated dispatcher

return from callee:
    if result packet cannot be represented:
        publish while the packet is rooted for machine completion
    else:
        write exactly the returned number of values
        pop callee and resume caller after the call

on host operation:
    publish all suspended frames with their precise phases
    release access to borrowed storage
    notify the observer before the operation
    run the existing machine operation exactly once
    resume from the resulting machine state
```

A pre-call failure may use the original call. A suspended caller whose callee has begun must resume waiting for the result. A completed store must never be relabeled as an unexecuted store. Define these transitions in the verifier first. For the first cut, materialize at each unsupported dynamic control operation and let the ordinary unwinder handle it. Reenter generated code only from a verified resumption point. Keep a path that materializes and finishes in the VM when no native continuation exists.

## Implementation sequence

1. **Produce maps from current data.** Extend `nativeFlow` and [site verification](../../../../../../apps/common-lisp/src/world/native-sites.ts) with call suspension and result maps. Reuse `tk.std.dataflow` for propagation. Verify joins with zero, singleton and multiword packets, slot reuse, nonlocal edges and debugger visibility. Derive frame space from these maps. Use exact-fit and one-word-short buffers as boundary tests, independent of the eventual capacity choice.
2. **Prove a small dispatcher.** Route a known same-module caller and callee through one checked generated control-flow graph with static slots. This fits the existing constant-offset window for a bounded, statically assigned case. Compare with helper substitution. A graph per call context duplicates recursive paths and cannot serve as the full stack implementation.
3. **Support variable-depth calls.** Extend [Run's checked entry](../../../../../../packages/run/src/native/window-image.ts) and [native bridge](../../../../../../packages/run/src/native/window.c) with bounded indexed access to an owned activation range. The existing verifier accepts fixed prefixes. Define and verify index arithmetic, word alignment, full-width overflow checks, access widths and bounds before lowering, and confirm both backends preserve the checks. Indexed access must not grant unrestricted memory operations. Prefer one generated dispatch loop over a host C stack that cannot reliably publish its suspended frames.
4. **Implement the host exit.** Expand the internal resume result to describe a checked segment when required. Materialize ordinary frames before callbacks. Use `Machine.invoke`, `drive`, `step` and `unwind` as the only service implementation. Preserve the timing of tracing hooks, region observers and error handling. Defer to the existing call operation whenever a call hook could change its target.
5. **Integrate memory and code lifetimes.** Register the materialized frames with ordinary root enumeration before collection. During the initial implementation forbid collection inside a borrowed segment. Hand the stable map description to [PERF-05](../../CTK-CL-PERF-05--compact-lisp-storage-and-native-garbage-collection/design-doc/01-allocating-and-tracing-lisp-objects-across-the-native-runtime-and-its-host.md). Respect pending compilation, old executable leases, cleanup packets and callbacks that invoke another Session.

Directly optimizing JavaScript packet copies is a cheaper control. Measure it first with the same trace. It can reduce transfer cost without addressing the number of machine round trips. Only adopt the more complex dispatcher if profiles show useful reductions on nested calls and real applications after accounting for map generation, dispatch and publication.

## Verification and measurement

Use [machine tests](../../../../../../apps/common-lisp/test/native-machine.test.ts), [frame tests](../../../../../../apps/common-lisp/test/native-frame.test.ts), [transfer tests](../../../../../../apps/common-lisp/test/native-transfer.test.ts), [callback tests](../../../../../../apps/common-lisp/test/callbacks.test.ts) and [Run's window tests](../../../../../../packages/run/test/window.test.ts). For every supported transition, force suspension, trigger a collection at publication and compare both the answer and ordered observable effects against VM execution.

- Exercise mutual recursion, an indirect closure with a captured cell, a changed global target, an active older target, tracing and a callback that rebinds the next callee.
- Cover zero values, one NIL, many values, optional arguments delegated to the machine, a handoff at capacity and a packet whose count is known only at runtime.
- Test nested cleanup, a new transfer during cleanup, handlers, debugger-visible bindings and reentry with a pending packet. Check that each user effect appears once.
- Corrupt map offsets, packet extents, return destinations and root categories in verifier tests. Reject unsafe layouts before the in-process bridge can use them.

Measure logical Lisp calls, target invocations, completed generated calls per invocation, service reasons, published words, stack high-water, fallbacks by cause, link bytes and total request time. Keep counters diagnostic in separate runs. Repeat [the paired protocol](../../CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/design-doc/01-measuring-compiler-cost-execution-and-memory-on-matched-common-lisp-workloads.md) on the helper, visible store, callbacks, recursive workloads and the held-out application. Record both host verdicts. If state publication dominates, identify which fields actually cross the boundary before extending supported operations.

## Later

- Concurrent movement of stack storage would require a different borrowing and synchronization contract.
- General stack capture beyond current Lisp control semantics has no application requirement here.

## Implementation revision after the first two pilots

The starting integrated tree is `8f1f0fd`, merging the grouped restoration checkpoint `67469cc` into the call pilot `de5728f`. PERF-02 now provides `Linkage.resolve` and `Linkage.matches`. PERF-03 supplies `Native.compileGroup`, the checked `verified` stage and independent window leases. The r10616 private leaf experiment increased instruction and spill counts on both hosts. Use one native entry with an explicit frame stack before asking Run to support machine call instructions in its trusted leaf subset. Retain the existing machine implementation of effects.

### The working boundary

Accept a noncapturing, fixed-arity installed DEFUN with a named call to itself, a directly mentioned fixed-arity helper, or a checked function value that identifies a member of that set. Treat the other members as a closed set during one synchronous transfer. Compile only the directly mentioned definitions and the root. An edge to a third definition can publish the active chain and enter the ordinary machine. This avoids specializing a whole library because one entry calls it. Use the authoritative verified bytecode already held by a program pool. Reuse its structural walk, native flow and arithmetic guards.

The first implementation handles tagged arithmetic, forward control flow, lexical binding, multiple-value packets, nested calls and returns. It materializes at operations delegated to the machine, including dynamic binding, allocation, stores outside a private lexical slot, signaling and nonlocal transfer. Publication can happen inside a callee. The caller must be waiting for that return, never poised to repeat the call. Preflight all compiled definitions and primitive permissions on entry. A changed target, pending policy or tracing takes the ordinary path. Do not enter the segment while a per-region observer requires individual machine effects.

### Smallest sufficient new shared primitive

An unrolled sequence of statically placed frames would duplicate code proportional to nesting. Instead give [Run's window verifier](../../../../../../packages/run/src/native/window-image.ts) a second admissible base expression, a runtime byte address masked with a constant whose low alignment bits are zero. The greatest possible unsigned address is the mask itself. Validate the immediate displacement and last complete eight-byte access against the function's declared width without wrapping the sum. Recheck after target preparation. No new C entry point, arbitrary pointer, import, trap operation or hidden process state is required. The same restricted access can express bounded slot arrays outside Lisp, including a native allocation trial. The bridge still holds exactly one verified, non-shared word prefix during an invocation.

Use the smallest covering power-of-two stride and an extent derived from a selected word budget. Index the stack from its first frame using an aligned byte offset. Check space for the next frame before pushing. A mask alone cannot justify executing a Lisp call, since wraparound could overwrite a suspended caller. Use the same explicit bound on repeated work used by the existing loop experiment or return to the ordinary machine earlier. Record the high-water depth and actual calls rather than inferring them from physical frame writes.

```text
ordinary call to a selected entry
  -> bind live cells and check target installation
  -> one checked native invocation
       use frame-relative offsets for arguments, locals and packets
       push by storing parent call point and a verified return selector
       pop by copying a packet into the caller and switching to its successor
       stop before unsupported work, guard failure or stack exhaustion
  -> reconstruct parent continuations and the final pre-service state
  -> release the borrowed data before callbacks or collection
  -> Machine.drive executes the pending operation once
```

Use a builder control on the existing native plan for the stack budget. Keep the existing default until the integrated comparison. Inspect that control without forcing a stage. Derive a verified description from the closed set at build time, and publish only scalar facts to the specialization selector. Measure scratch capacity per installed unit as well as elapsed time. Include the cost of this additional lowering when comparing a one-shot deployment.

### Tests to run before accepting the pilot

1. Run a masked-address probe on both native emitters. Include the last valid lane, a high-bit input, a negative selector, misalignment, an excess immediate, a nonconstant mask and a caller using a shorter subarray. This is an extension of the existing Run window tests.
2. Differential tests exercise multiple return sites, recursion, a live helper that changes, an indirect call, empty and multiple packets, and nested lexical slots. Count completed native calls independently of invocations.
3. Force a service while callers are suspended. Trigger Lisp collection and callback reentry at that point. Verify argument order, result consumption, pending cleanups, active lexical slots, and whether any visible operation ran twice. Exercise storage limits using the exact required extent and one frame less.
4. Submit the paired comparison with an ordinary native configuration and VM control. Report transfer counts and any decline in coverage in addition to steady time. Revisit the default only after checking application behavior.

## Implementation and adoption decision

At `5eb7a6b`, `native(link).stack(words)` offers this optimization to named, fixed-arity definitions without captures, optional arguments, keyword parameters or rest arguments. Roots already served by a kernel or loop retain that choice. Plan construction considers eligible named definitions referenced by the root. A candidate must contain an eligible call, fit at least two frames and fit the verified window. A function outside this subset continues to execute through the existing compiler and machine. Calls into other code remain possible.

For the measured cases the caller supplied one 64 KiB memory page in eight-byte words. This is an experimental storage budget, not an inferred optimum. The existing native plan leaves the optimization disabled by default. The budget covers frames. Fixed metadata and guard lanes depend on the linked function and precede the frames. Passive inspection can read the requested budget before resolving any symbols.

```ts
import { native, Session } from '@go-go-golems/ctk-common-lisp'
import { nativeWindow } from '@go-go-golems/ctk-run/window'

const target = native(nativeWindow).stack(65536 / BigInt64Array.BYTES_PER_ELEMENT)
const configuration = target.describe()
const session = new Session().use(target)
try {
  // Load definitions and run the application with this deployment.
  const actual = session.describe().native
} finally {
  session.close()
}
```

Read `apps/common-lisp/src/world/native-stack.ts` for the site plan and checked decoding, `native-stack-mid.ts` for Mid control flow, `native.ts` for composition with groups, and `machine.ts` for reconstruction. `Machine.adopt` recreates the suspended callers and their control records before the top frame performs an effect. The missing operand suffix in each parent has already supplied arguments to the child. Re-executing its call would duplicate work. The deepest frame still contains the service operands.

### Results on uu

[Request r10794](../sources/clperf04-calls.log) produced four order rotations with distinct consumer processes. The table shows median wall microseconds per operation after calibration. The last column excludes the host call into the root. `helper` is the ordinary native compiler with its existing specializations. A service workload also pays for the remainder of the computation after publication.

| Case | VM | helper | stack | SBCL | Generated child calls |
|---|---:|---:|---:|---:|---:|
| Fibonacci 12 | 2467.67 | 2590.31 | 17.36 | 2.444 | 464 |
| Descend 16 | 89.76 | 95.24 | 4.95 | 0.092 | 16 |
| Descend 256 | 1424.59 | 1445.73 | 12.88 | 1.300 | 256 |
| Indirect 16 | 105.86 | 120.86 | 5.99 | 0.100 | 17 |
| Multiple values 16 | 121.34 | 124.11 | 5.86 | 0.122 | 17 |
| Allocate at the leaf, 16 | 95.88 | 111.08 | 76.45 | 0.113 | 16 |

The Fibonacci computation transferred six input and three output words with one invocation, down from 4,646 input and 2,322 output words with 1,394 invocations. With an allocating leaf the private segment published seventeen frames, and the full computation still needed nineteen native invocations. The single pure computation and the service-heavy one have different costs even when both use the stack.

Native load medians were 468.34 ms and 847.70 ms respectively. Including this difference would require 107–182 warm tree calls within each paired order, compared with 7,455–13,198 calls to the allocating case. These estimates divide each order's incremental load time by its warm saving. They exclude first-call effects. Both policies linked eight libraries totaling 110,112 bytes. Their peak resident medians were 196.2 and 258.8 MiB. Calibrated batch counts differ substantially, so these peaks do not isolate frame storage. The integrated application measurements belong to PERF-07. Keep the facility explicit while there is no demonstrated general startup or memory benefit.

### Reviewing the evidence

- [07-calls.lisp](../scripts/07-calls.lisp) and [07-calls.py](../scripts/07-calls.py) pair Lisp source with a closed-form or iterative answer and a second accounting check for every logical edge.
- Run `python3 -B ttmp/2026/12/16/CTK-CL-PERF-04--native-lisp-activation-records-and-runtime-services/scripts/08-summary.py` from the repository root to validate [332 rows](../sources/clperf04-calls.jsonl) and reproduce [the full table](../sources/08-summary.tsv). The table includes order, range, first use and CPU time.
- [The scoped checkpoint](../sources/08-checkpoint.log) passed all 422 items on both native architectures and the relevant type checks. [The original plan](../sources/08-plan.txt) identifies the remaining consumers of Run for the combined qualification. This checkpoint alone is insufficient evidence about other applications.
