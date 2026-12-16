---
Title: Compiling recursive Lisp calls with precise runtime reentry
Ticket: CTK-CL-PERF-04
Status: active
Topics:
    - backend
    - frontend
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: How native code executes nested Lisp calls, publishes live frames and returns control to the language runtime.
LastUpdated: 2026-12-16T12:23:36.600355783-05:00
WhatFor: Explain the implementation and interpret the measured evidence
WhenToUse: During review or before using these results in another workload
---

# Compiling recursive Lisp calls with precise runtime reentry

A program can execute a large amount of machine code and still spend most of its time in the runtime that invokes it. Each return to that runtime transfers machine state and selects the next operation. In a recursive computation, this cost can occur at every edge of the call tree. The work in CTK-CL-PERF-04 makes a set of ordinary Lisp calls executable in a single native invocation. The central problem is to recover the exact state of all pending calls when an operation needs the language runtime.

The distinction is observable. A Common Lisp debugger can report the arguments and local variables of a suspended call. A restart can transfer control to an older activation. A garbage collection must find objects held only in those activations. A function name can acquire a new definition while an old function object remains callable. The design consequently needs an account of what a frame contains, which part of that information is live at every instruction, and who owns it when the runtime starts doing work.

## Counting calls in the source program

The test program contains a direct recursive definition.

```lisp
(defun tree-batch (n)
  (if (< n 2)
      n
      (+ (tree-batch (1- n))
         (tree-batch (- n 2)))))
```

Let `C(n)` count activations, including the initial call. The two base cases have count one. For larger inputs the function creates two subcomputations, then combines their answers.

```text
C(0) = C(1) = 1
C(n) = 1 + C(n − 1) + C(n − 2)
C(n) = 2 F(n + 1) − 1
```

Here `F` is the Fibonacci sequence with `F(0) = 0` and `F(1) = 1`. At 12 there are 465 activations and 464 parent-to-child calls. The result is 144. An independent iterative implementation in the driver checks the result. The edge count provides a second test. An implementation can get 144 by immediately handing the entire computation to the bytecode machine. In that case the program has the correct answer, but it has supplied no evidence that the new path works.

Before this change, a native invocation of a resumable Lisp function could return at a call instruction. The host machine would inspect the callee, perform the call and arrange a later resumption. In the measurement below, the original deployment required 1,394 invocations to compute this example once. The value is a measurement of this compiler on this program. It is not an invariant of the language.

The earlier work on [[Projects/2026/12/16/PROJECT REPORT - CTK-CL-PERF-02 - Compiling calls across live Common Lisp function bindings|CTK-CL-PERF-02]] addresses a narrower situation. A small eligible helper inside a loop can have its arithmetic substituted in the caller. Recursive calls need save points for operations still pending in the parent. In the example, once the left result has been computed, the right child must return to an activation which still holds the left result.

## One compiled function with internal control transfers

This implementation generates a Mid control-flow graph for a bounded set of definitions. A transfer to an eligible child is a branch inside this graph. Each live invocation has its own region of a private word array. The generated code updates a frame offset as it enters and leaves these regions. The machine stack used by the host does not grow by one host call per Lisp call.

A simpler approach would retain the existing service on every function call. That requires little additional compiler logic and remains the behavior when no specialization applies. It also retains the transition cost we set out to measure. Another possibility is a target-specific calling convention and stack maps for machine return addresses. The existing checked native window already supports integer computation, branches and a bounded region of memory. Reusing this contract makes the control transfers available through the same Mid lowering on both native targets. It also makes it possible to test the control graph independently with WebAssembly.

```text
verified bytecode   +   live function definitions
        │                         │
        └───────────┬─────────────┘
                    ▼
        layout and instruction maps
                    │
                    ▼
             Mid control graph
                    │
    ┌───────────────┴────────────────┐
    │ generated code                 │
    │                                │
    │ caller at pc k ──push──► child │
    │    ▲                       │   │
    │    └── return packet ──────┘   │
    │        resume at k + 1         │
    └───────────────┬────────────────┘
                    │ completion or pending service
                    ▼
       decode and adopt all live frames
                    │
                    ▼
       ordinary Lisp machine dispatch
```

A deployment supplies the budget in eight-byte words. One 64 KiB page is the explicit frame budget used by the experiment. The permanent header and the function-cell information take additional space. Zero is the default, which leaves nested calls with the ordinary dispatcher.

```ts
import { native, Session } from '@go-go-golems/ctk-common-lisp'
import { nativeWindow } from '@go-go-golems/ctk-run/window'

const compiler = native(nativeWindow)
  .stack(65536 / BigInt64Array.BYTES_PER_ELEMENT)

const settings = compiler.describe()
const explanation = compiler.help()
const session = new Session().use(compiler)
try {
  session.evaluate(`(defun down (n)
                      (if (zerop n) 0 (+ n (down (1- n)))))`)
  const result = session.evaluate('(down 16)')
  const statistics = session.describe().native
} finally {
  session.close()
}
```

The builder records a policy. Inspecting the builder does not inspect a Lisp world. At compilation time a site selector can accept or decline individual candidates. For example, the following extension limits the new mechanism to self-recursion candidates while retaining the other optimizations. A one-member plan can also contain indirect calls back to the same definition.

```ts
const oneMember = native(nativeWindow)
  .stack(65536 / BigInt64Array.BYTES_PER_ELEMENT)
  .specialize(site => site.kind !== 'stack' || site.members === 1)
```

A runtime region observer needs to see the original sequence of published operations. Attaching one before compilation suppresses the private stack optimization. An observer can perform arbitrary runtime work, so hiding intermediate transitions from it would alter the observable execution.

## Deriving a frame layout from the verified program

The unit of analysis is a named root function with fixed required parameters and no captured lexical environment. The planner skips the initializer and functions already served by a kernel or a loop. It examines the named function references in the root and resolves available definitions with compatible calling conventions. This bounded set handles direct recursion, some mutual recursion and calls through function values. It does not recursively follow every reference in the application.

The planner combines two forms of evidence. `walkBytecode` supplies the operand depth and nested control regions at each instruction. `nativeFlow` supplies active binding identifiers and the classification of an operation as directly executable or requiring service. For each reachable call the planner records the number of arguments, the index of the first consumed operand, a list of potential callee indices and a continuation number. A continuation number represents a particular return site within this generated graph.

The frame contains the following fields in word order.

```text
member index | instruction pc | caller continuation
required arguments
slots for lexical bindings and private control identities
operand packet 0   count | value 0 | ... | value k
operand packet 1   count | value 0 | ... | value k
...
padding to the common frame stride
```

A packet represents all the values produced by one expression. For example, `(values 2 7)` has count two. `(values)` has count zero and a primary-value position containing NIL. An ordinary single-value context takes the primary value. A multiple-value binding consults the count to distinguish an absent component from another word left in a reused frame.

The maximum number of packet slots and the largest supported packet are computed across the participating definitions. The frame stride rounds the required word count up to a power of two. Capacity rounds the number of complete frames fitting the budget down to a power of two. At least two frames must fit, since a caller and a callee must coexist. The planner also checks the complete width against the address range of the memory operations. Using equal-size frames wastes some space when the members have different requirements. It makes the offset of each field independent of the call history.

## Two independent checks on the frame address

The Run package checks the integer and memory operations that a native window may contain. Previously a constant address sufficed for each load or store. Recursion introduces a base address that depends on the current depth. The additional form accepted by the checker is a bitwise AND with a constant mask, with the alignment and extent of the resulting access established before emission.

Let `S` be the stride in bytes and `N` the capacity. The mask is `(N − 1) × S`. Since both quantities are powers of two, the mask has zeroes in the low bits associated with a byte position inside a frame. For any input `sp` the unsigned value of `sp AND mask` is at most `mask`. The compiler adds the fixed offset of the frame array and field as the memory operation's immediate offset.

```text
base         = sp AND ((N − 1) × S)
fieldOffset  = 8 × (firstFrameWord + fieldWord)
lastByte     = base + fieldOffset + 7

proof obligation
    mask + fieldOffset + 8 ≤ windowBytes
```

This establishes a bound on memory access. It does not establish that the selected frame is free. If the computation attempted to push past the last frame, masking could select the first live frame again. The generated call tests available space **before** increasing the offset and writing arguments. A separate limit on generated pushes uses the existing native work budget. If either limit is reached the machine receives the call with its operands still present. The normal machine can enter a new segment for the child. This arrangement bounds the storage borrowed by a single invocation without requiring every execution of a recursive definition to fit that bound.

Memory validation is in `packages/run/src/native/window-image.ts`. This is a general feature of the checked window. The meaning of a frame, the point at which to stop, and the choice of which Lisp operations to execute remain in the application.

## Entering, calling and returning

Generated code uses the actual Lisp function objects visible at entry. `packStack` checks the target definition for each member. It verifies the identity of the root program and the expected function objects of the peers. It also consults the current tracing and linkage policy. The code records relevant cell values and primitive permissions in the fixed lanes. If a definition has changed, the previously compiled calling assumptions may no longer hold. The ordinary transfer remains available.

There is a second check at the call itself. An operator such as `FUNCALL` can receive a function object stored before a redefinition. The selected value must match an admitted target. Its arity must fit the call site. An indirect call also checks the binding used to implement `FUNCALL`. The compiler cannot infer the selected object solely from a source name.

The generated graph is constructed with a work list of reachable instruction labels. Each label has a member, a bytecode program counter and a parameter for the current frame offset. The following pseudocode omits ordinary instruction lowering.

```text
at an admitted call:
    determine the actual callee and its argument range
    if a guard fails:
        publish the current frame at the call
    if there is no room or the push budget is spent:
        mark the segment full
        publish the current frame at the call
    save the call pc in the parent
    initialize the child member and continuation
    copy the evaluated arguments
    update call and depth counters
    branch to the selected member's first instruction

at a completed function:
    if this is the root:
        publish the completed root
    else:
        select a return site using the child's continuation
        copy its whole answer packet into the parent's destination
        branch to the parent's instruction following the call
```

The return switch is indexed by call site. Two calls of the same callee can resume at different instructions and leave different parts of the operand stack intact. The continuation distinguishes the two uses. One early version created return blocks for a function whose every reachable path stopped for a service. This made part of the generated graph unreachable and failed SSA verification. The implementation now creates the internal return path when it encounters a reachable completion. The test history records the failure in `r10693` and the correction in `r10697`.

## Publishing the whole chain before running a service

The expression `(car (cons 0 nil))` at the bottom of a recursive sum is a useful case. Allocation needs a runtime service. When the native code stops, the deepest frame contains the operands of the operation it has yet to perform. The parents have already executed the calls which reached this point. A correct resumption must preserve this distinction.

```text
private frames                   machine frames after adoption

parent A at call pc 12           A at pc 13, waiting for a packet
  destination and arguments        only operands preceding the call
parent B at call pc 8            B at pc 9, waiting for a packet
  destination and arguments        only operands preceding the call
child C at service pc 4          C at pc 4, ready to execute
  complete service operands        complete service operands
```

The numbers illustrate program positions. `publishStack` checks the reported top and peak against capacity, resolves every member and saved program point, and validates each child against the parent's allowed targets and continuation. It uses the verified map to read live arguments, bindings and result packets. For an older caller it reads only the operand prefix preceding the consumed function and arguments. It validates the packet counts and asks the heap to interpret every published Lisp word.

`Machine.adopt` proceeds in two passes.

1. It assigns the data for the root and builds actual machine frames for the remaining definitions. The parents advance one instruction. The youngest frame keeps its program counter. These frames are now visible to the runtime's root enumeration.
2. It rebuilds open scopes and blocks in order, using the recorded entry depths and local counts. A block receives its observable exit identity only once the frames are available to the collector.

The order is significant. Creating a runtime identity can allocate. A collection must already be able to discover the values which would otherwise exist only in the private array. A debugger can also evaluate new Lisp code, call the same definition and reuse its native scratch. The reconstructed frames must remain valid after that happens.

The debugger test in `apps/common-lisp/test/native-stack.test.ts` supplies an object `(:LIVE)` and recurses from four to zero. At the stop it checks five frames. For argument `N = i` it expects local `V = i + 10` and the original list as `X`. The debugger calls the same compiled definition with a different argument, collects and verifies the heap, then invokes a restart. The final answers are `(42)` and a cleanup count of one. Four private pushes and six published frames, including the reentrant activation, establish that the test actually passed through the intended control path.

Other cases cover a full segment, unknown function objects, changes to a function binding, a traced alias, promotion out of bounded arithmetic, block exits and zero or several returned values. The independent WebAssembly execution uses the baseline Mid plan. The native execution uses the production linker. This separates the question of which control transfers the frontend generated from the question of how the machine backend implemented them.

## Measuring what a segment saves

The comparison in `r10794` used uu's reserved x86-64 CPU 15. Node 24.18.0 executed the toolkit and SBCL 2.1.11 provided an independent compiled Lisp control. Four rotations placed each consumer in each order position. Each process loaded its own program. A separate profiling group kept instrumentation out of the ordinary measurements. The raw data contain 332 records from 27 workers.

The table gives the median calibrated wall time in microseconds per application call. The third column uses the existing native compiler with its helper optimizations. The fourth column enables private frames. The final column counts pushes inside the generated code for one application call.

| Computation | VM | Native | Native with stack | SBCL | Pushes |
|---|---:|---:|---:|---:|---:|
| Fibonacci 12 | 2467.67 | 2590.31 | 17.36 | 2.444 | 464 |
| Linear recursion 16 | 89.76 | 95.24 | 4.95 | 0.092 | 16 |
| Linear recursion 256 | 1424.59 | 1445.73 | 12.88 | 1.300 | 256 |
| Indirect calls 16 | 105.86 | 120.86 | 5.99 | 0.100 | 17 |
| Multiple values 16 | 121.34 | 124.11 | 5.86 | 0.122 | 17 |
| Allocation at depth 16 | 95.88 | 111.08 | 76.45 | 0.113 | 16 |

For the tree, the original native implementation transferred 4,646 input words and 2,322 output words. The private segment transferred six and three. The program still performed 464 child calls. Intermediate arguments and answers stayed inside the invocation. At depth 256 the linear recursion replaced 770 invocations with one. Its elapsed time grew from 4.95 to 12.88 microseconds as the number of child calls grew from 16 to 256. The fixed cost of entry and return makes up a larger fraction of the smaller computation.

The allocating case performed all sixteen child calls in the segment, then published seventeen live frames. The complete computation used nineteen invocations and transferred 104 output words, two more than the native control. The elapsed saving against that control was much smaller. An important part of the cost arises when a single operation needs state proportional to the number of still-live callers. Counting allocations without their position in the call tree would miss this effect.

The SBCL column places the remaining difference in context. For Fibonacci, the optimized time is about 7.1 times the SBCL median. For the allocation case the difference is considerably larger. The source programs and answers agree. No claim about the operations that SBCL actually retained follows from that agreement. A compiler can remove redundant source operations, and this experiment inspects the toolkit's private call counts only.

### Preparation cost changes the decision

Across the same workers, load took a median 10.03 ms for the VM, 468.34 ms with the original compiler and 847.70 ms with private frames. The two native policies opened eight libraries each and both reported 110,112 linked bytes. Equal file totals do not measure equal instruction counts. Peak resident memory increased from 196.2 to 258.8 MiB between the native medians. The calibrated tree batches, for example, had medians of 128 and 32,768 operations. The resident peaks therefore include substantially different amounts of repeated work.

For each pair, one can estimate the number of subsequent warm calls needed to cover the additional load time.

```text
extraLoad = stackLoadMilliseconds − controlLoadMilliseconds
saving    = controlMicroseconds − stackMicroseconds
if saving > 0:
    calls = ceiling(1000 × extraLoad / saving)
```

For the recursive tree the four paired estimates range from 107 to 182 calls against the ordinary native deployment. For the allocating case they range from 7,455 to 13,198. This simplified estimate excludes the first call and assumes the same work repeats throughout the process. A real service needs its own mix of input sizes, effect positions and lifetime. For a single command it may be faster to load the bytecode and execute it directly. No paired warm saving exists against SBCL in these cases.

The optimization remains explicit. This choice lets a deployment use private calls on repeatedly executed eligible code while keeping cold preparation and the behavior of runtime observers predictable. The measurement establishes that a call-intensive kernel can benefit. It leaves open how frequently a larger application executes such code.

## Reproducing the analysis

The production implementation is split between the private-frame planner and decoder in `apps/common-lisp/src/world/native-stack.ts`, the generated control graph in `native-stack-mid.ts`, and the receiver in `machine.ts`. The outer compiler in `native.ts` places the plan in the verified graph and combines it with existing specializations. The checked memory rule is in `packages/run/src/native/window-image.ts`.

The ticket contains the source, driver, saved records, state of the timing host and the offline analysis. Run the following at the repository root to verify the complete rotation.

```sh
ticket=ttmp/2026/12/16/CTK-CL-PERF-04--native-lisp-activation-records-and-runtime-services
python3 -B "$ticket/scripts/08-summary.py"
```

Read `scripts/07-calls.py` for the independent answers and the relation between generated pushes and full segments. Each call handed to the normal machine at a full segment accounts for exactly one missing private push. Read `sources/08-summary.tsv` for the per-order payback, first-call cost, CPU time, ranges and counters. Checkpoint `r10805` passed all 422 requested items, including the Run, Common Lisp and workbench suites. The broader integration study belongs to CTK-CL-PERF-07. It tests the interaction between these private frames, grouped installation, compact storage and restored executable products.
