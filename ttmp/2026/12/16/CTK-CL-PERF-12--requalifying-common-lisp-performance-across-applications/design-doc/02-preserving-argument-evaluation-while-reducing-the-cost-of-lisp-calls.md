---
Title: Preserving argument evaluation while reducing the cost of Lisp calls
Ticket: CTK-CL-PERF-12
Status: active
Topics:
    - testing
    - tooling
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/machine.ts
    - Path: repo://apps/common-lisp/src/world/backend.ts
    - Path: repo://apps/common-lisp/test/native-machine.test.ts
    - Path: repo://apps/common-lisp/test/platform.test.ts
ExternalSources: []
Summary: A measured change to argument copying that preserves evaluation, packet widths, stack roots and the observable order of reads.
LastUpdated: 2026-12-16T22:53:49.032463657-05:00
WhatFor: Implement and independently qualify the chosen VM intervention.
WhenToUse: Before changing how Lisp calls obtain their arguments.
---

# Preserving argument evaluation while reducing the cost of Lisp calls

## 1. Why this change belongs in the qualification

While the release was running, a separate study asked how to reduce the cost of the VM which remains the preferred deployment for both applications. A restored service executed 5,893 ordinary call instructions and two multiple-value calls across two diagnostic reports in one controlled image. The exact count varies when the saved random state changes. Even a small repeated cost at ordinary calls can therefore affect a whole application. An optimization limited to multiple-value calls provides a useful control under the same instruction mix.

The existing implementation has one shared site. Open [machine.ts](../../../../../../apps/common-lisp/src/world/machine.ts) at `Machine.step` and follow the cases `call` and `mvCall`. The operation obtains the target, copies the argument packet references with `slice`, flattens one level of arrays, invokes the function while all operands remain on the caller, and finally replaces the relevant portion of the stack with the result. The experiment changed only preparation of the argument array.

The production input for this addition is `e4389bd3d0ff966c28036df71f8a319fbb949745`, the exact source qualified in the [main guide](01-checking-the-compiler-against-sbcl-on-a-second-application-and-reviewing-the-toolkit.md). Retain that release's evidence unchanged. The implementation below requires a separate round of correctness checks and a fresh installation comparison. It does not assign any of the VM improvement to the earlier native code changes.

### Supported inputs

The internal operation consumes verified Common Lisp calls in this machine. The active stack is an ordinary array of result packets. A packet is an array of Lisp words represented by JavaScript `bigint` values. Its length describes the number of returned values. The caller has the function packet and the number of argument packets required by the verified instruction. Our synchronous platform and backend interfaces can provide ordinary JavaScript arrays with sparse positions or indexed accessors. Accessors may replace an outer packet, remove a later word or extend an inner array during argument preparation. The retained implementation preserves the original access order in this domain.

The compiler's verifier, heap ownership rules and the runtime's existing call and arity checks still apply. This work has no new external parsing or serialization surface. User-defined array species, proxies that replace the fundamental array operations, and modifications to shared JavaScript intrinsics are outside this experiment. The representation required by the existing public interfaces remains unchanged.

## 2. Understand the machine before editing it

A **packet** represents the values produced by a Lisp expression. A **word** is a single Lisp value in the machine's compact representation. A packet may contain zero, one or multiple words. The current evaluation context determines whether the machine must use one value or preserve a whole packet.

```lisp
(values (values 10 11) (values) 12)
;; Single-value contexts select the first value or NIL.
;; The result has three values, 10, NIL and 12.

(multiple-value-call #'values (values 10 11) (values) 12)
;; All three argument packets contribute. The empty packet contributes no word.
;; The result has three values, 10, 11 and 12.
```

The `one` operation selects the primary value and supplies NIL for an empty packet. `values` combines scalar operands. `call` and `mvCall` already share the final preparation and invocation code. Do not introduce a second dispatch implementation. Both instructions need correct packet handling when the machine resumes a call after generated execution. The implementation cannot assume a single element merely because most ordinary calls in the profile have that shape.

```text
before a call with three argument packets

   untouched prefix       target      arguments
┌───────────────────┬─────────────┬──────────┬─────┬──────┐
│ other live values │ [function]  │ [10, 11] │ [ ] │ [12] │
└───────────────────┴─────────────┴──────────┴─────┴──────┘
                     start         start + 1

snapshot of packet references       [[10, 11], [], [12]]
fresh array supplied to invoke      [10, 11, 12]
```

The stack prefix remains live. The function word is obtained before the argument materialization. A successful synchronous primitive may return a packet immediately. Other calls push a new activation whose outcome will arrive later. A nonlocal transfer may also unwind across this site. The machine already handles all three cases. The minimum implementation that can improve the measurement changes only the expression producing the fresh argument vector.

### The two relevant API boundaries

[`Backend.compile` and `Executable.resume`](../../../../../../apps/common-lisp/src/world/backend.ts) let a compiler return a request describing an instruction for the ordinary machine to perform. The activation passed to the executable includes a `Word[][]` operand stack. A backend can make a legal packet's indexed values observable. [`Platform.install`](../../../../../../apps/common-lisp/src/world/platform.ts) permits a synchronous host definition to return a word array. Lisp can consume this packet with `MULTIPLE-VALUE-CALL`. The two boundaries make the timing of reads a property an application can observe.

A private stack that completes an operation in [`native-continuation.ts`](../../../../../../apps/common-lisp/src/world/native-continuation.ts) may deliver a result directly. Those operations never execute this helper. A native service with an unperformed call reaches `Machine.step` and can benefit. Consequently, the intervention is applicable to the VM and to some native paths. A native timing is necessary before claiming any benefit there.

## 3. The correctness counterexample

The simplest alternative is to keep `stack.slice(start + 1).flat()`. It already has the desired behavior and makes a strong control. A direct loop over the source stack removes the temporary outer array. It also interleaves reading the references with reading their contents.

The staged experiment supplies a wrapped native backend. When the backend reaches the host operation `CAPTURE-PAIR` it has already evaluated both arguments. It publishes two ordinary packets representing 1 and 2. Reading the first word replaces the second packet in the outer stack with a packet representing 3. A host implementation that returns its arguments makes the difference visible to Lisp.

```text
initial stack entries        A → [getter]        B → [2]
on reading A[0]              replace B by [3] in the outer stack, return 1

copy references first        capture A, B     read A[0], original B[0]     (1, 2)
read each immediately        read A[0]        look up replacement B[0]     (1, 3)
```

Gate `r11402` reproduced the difference on both hosts. The more compact direct loop is disqualified. A guard for specially marked dense, privately owned packets would require origin tracking through every producer, interpreter return and compiler exit. The retained snapshot performed well enough that such an extension has no measured justification.

### Width and sparse packets

The inner loop also has observable timing. Record each packet length **once**, when reaching that packet. Test whether the current index is present immediately before reading it. In an array with entries at positions zero and two, reading position zero can append another word. Iteration over the original three positions must skip the hole and exclude the new word. A loop testing `j < packet.length` each time would read it. A copy that eagerly fetches every slot would also turn a missing entry into an argument.

These details are exercised by the host and backend probes in the ticket's `scripts/40-probe.mjs`. The staged driver `scripts/40-drive.py` creates four installations at a time from a single machine revision. Its reader verifies the precise code submitted to Gate. Those probes have already tested the relevant Node features and the supported control paths on both architectures.

## 4. Implementation

Retain the two-stage read. Keep the call to `slice` directly at the original call site. Replace the use of the general array operation with a short helper local to `machine.ts`. No generic collection API is needed. The code accepts a one-level packet list and owns only the fresh argument array. The machine continues to own everything else.

```text
flattenArguments(packets)
    args = a new ordinary word array
    for every present packet index, in order
        packet = packets[index]
        width = packet.length
        for each index from zero up to width, exclusive
            if this index is present
                append packet[index] to args
    return args

execute call or mvCall
    start = stack.length - instruction.count - 1
    fn = stack[start][0]
    args = flattenArguments(stack.slice(start + 1))
    outcome = invoke(fn, args)
    truncate stack to start
    if an immediate result exists, push the result packet
```

The alternative of reusing an operand packet as the argument vector would expose the caller's own array to a callee. It could change the roots scanned during reentry. A shared scratch buffer would need lifetime management across nested calls and callbacks. Both introduce additional contracts and neither was necessary for the measured result.

Time is linear in the number of copied packet positions and the sum of their observed lengths. The temporary snapshot contains references. The fresh argument vector contains the present words. We retain both allocations. The improvement is a reduction in host work for this known representation. It is not a claim that the Lisp collector runs less often.

### Work sequence

1. Read the current call, return and unwind paths in [machine.ts](../../../../../../apps/common-lisp/src/world/machine.ts). Locate the two opcodes in [bytecode.ts](../../../../../../apps/common-lisp/src/world/bytecode.ts). Keep instruction verification and source spans unchanged.
2. Add a permanent regression case to [native-machine.test.ts](../../../../../../apps/common-lisp/test/native-machine.test.ts) using the existing wrapped executable pattern. Assert that a later outer replacement cannot redirect the captured argument. Count how many times the getter and host procedure run.
3. Add a host-provided sparse, changing packet in [platform.test.ts](../../../../../../apps/common-lisp/test/platform.test.ts). Check zero and multiple values, the exact read sequence, and a reentrant call with collection while the argument is reachable through the caller.
4. Apply the measured helper to the one shared site. Compare its source identity with the staged candidate. Run both checks settings through Gate on x64 and arm64. If source identity differs, establish the reason before interpreting the measurements.
5. Freeze a new production revision. Run the whole affected qualification on it. Do not transfer an earlier release verdict to a later revision.

## 5. What the staged measurements say

The first two service interventions in `r11393` and `r11400` compared the prior implementation, an ordinary-call change, a rare-opcode control and a change to both opcodes. The ordinary intervention consistently beat the rare control. The control itself varied, which is one reason to compare fresh workers in balanced orders. The direct variant changed observable behavior under the counterexample. Its measurements supported trying another implementation. They did not qualify the direct loop.

`r11407` used the prior implementation, the rare control, the direct version and the snapshot-preserving loop. Four rotations let each policy occupy each launch position. Each worker answered 1,000 application reports and 1,000 cached replies. Each response was checked. Use a worker as the independent observation. The 1,000 reports in a worker share a heap and a code lifetime.

| Deployment | Median wall time for 1,000 reports |
|---|---:|
| Prior machine | 11.977 s |
| Rare-call control | 12.047 s |
| Direct loop with an observable difference | 10.721 s |
| Retained outer snapshot and a specialized inner copy | 10.544 s |

Within each order the retained snapshot saved between 1.075 and 1.760 seconds compared with the prior machine. The median saving was 1.537 s. The paired process CPU saving for the report interval was about 1.535 s. Paired differences against the direct version changed sign. The median cached-reply block increased by about half a millisecond. Memory and tail results were mixed. The corresponding production decision is to retain the reference snapshot and test the simpler specialized inner loop on the complete release.

## 6. Qualification and release decision

Repeat the staged [graph](../scripts/06-impact.py) and [event](../scripts/07-event.py) scenarios with the integrated revision as the new control and a second deployment containing the chosen implementation. Reuse the same worker schedule, random-state control, client boundaries, product budget, correctness oracles and independent SBCL results. Record both directions of producer order. Each campaign contains one build per release. Do not count repeated consumers of an image as additional compiler builds.

For correctness, use [the existing detached release profiles](../scripts/04-qualification.sh) with the new candidate revision, including the exact case-name and failure-content joins. Compare the preceding integrated revision directly to the new one. Recheck redefinition, fault handling, heap pressure, cached products, both scanners and the debugger in [the composition exercise](../scripts/08-composed.mjs). Require the same language answers and report performance changes in either direction. The purpose of the pilot is to choose a defensible change to test in production. Actual deployment claims belong to the subsequent measurements.

## Later

- A different operand representation needs evidence that snapshot or argument allocation dominates the remaining host work.
- Arbitrary JavaScript metaprogramming on arrays is outside the word-packet interface studied here.
- A general call-planning API across languages would need a second compiler with the same call, rooting and observation contract.
