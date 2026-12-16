---
Title: Compiling calls across live Common Lisp function bindings
Ticket: CTK-CL-PERF-02
Status: active
Topics:
    - frontend
    - backend
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Guarded arithmetic substitution, proof boundaries, code-generation alternatives and matched timings at a live Lisp call.
LastUpdated: 2026-12-16T11:51:09.467940114-05:00
WhatFor: Explain the implementation and interpret the measured evidence
WhenToUse: During review or before using these results in another workload
---

# Compiling calls across live Common Lisp function bindings

A named arithmetic function can cost more to call than to execute. In a loop with 256 iterations, the Common Lisp compiler already generated efficient instructions for the body of the function. A complete call to the enclosing loop still entered generated code 2,054 times. The change examined here lets the loop execute in one invocation when the current bindings make that legal. In a matched experiment, median elapsed time for the loop fell from 3,727.15 to 5.76 microseconds.

The difficult part of this transformation is deciding when a call can be eliminated in a live Lisp environment. A program can install a new definition while retaining a callable reference to the previous one. A user can also trace an alias, replace a primitive used by the helper, or arrange for compilation to occur when the helper is first invoked. Each operation can change what an invocation must do. This chapter traces how the compiler represents the static calculation, obtains permission to use it and transfers execution back to the ordinary machine if any assumption fails.

## A calculation with an independent answer

Consider the following function and caller. The code is part of the workload used in [[Projects/2026/12/16/PROJECT REPORT - CTK-CL-PERF-01 - Measuring the cost of compiling and running Common Lisp programs|CTK-CL-PERF-01]].

```lisp
(defun affine-norm (x y)
  (+ (* x x) (* y y)))

(defun numeric-batch (n)
  (let ((total 0))
    (dotimes (i n total)
      (incf total (affine-norm i (- n i))))))
```

For n = 3 the call sequence is `(0,3)`, `(1,2)` and `(2,1)`. The corresponding results are 9, 5 and 5, with sum 19. In general the sum of the squared first arguments runs from zero through n − 1. The squared second arguments run from n through one. Adding the two sums of squares gives `n(2n² + 1) / 3`. The result for 256 is 11,184,896. One implementation of the test oracle uses the formula. A separate reader enumerates each term, so an error in the closed form can be found by replaying the measurement file.

Changing a global definition after compilation provides a second oracle.

```lisp
(defparameter *saved-norm* #'affine-norm)
(defparameter *seen* nil)

(defun affine-norm (x y)
  (push (list x y) *seen*)
  7)

(values (numeric-batch 3)
        (reverse *seen*)
        (funcall *saved-norm* 0 3))
```

The three values should be 21, the ordered list `((0 3) (1 2) (2 1))` and 9. The first value tests whether the new binding is visible. The list tests call order and the number of effects. The third value tests the lifetime of the function object that used to occupy the cell. A compiler that updated a cached name without preserving the old object could fail the last observation while passing the first two.

## Represent the arithmetic independently of the binding

The compiler sees a verified Core program for a definition. Core gives each lexical binding an identity. This allows the arithmetic recognizer in `apps/common-lisp/src/world/kernel.ts` to distinguish a local reference from an unrelated use of the same printed symbol. The recognizer accepts a restricted family of definitions with fixed parameters and simple integer expressions. Its operations are constants, addition, subtraction and multiplication. Increment and decrement can use the constant one. A nonrecursive lexical binding may name a previously computed slot. A reader should check `kernel` for the precise eligibility rules.

For two arguments the first two slots contain the untagged operands. Later slots hold the results of operations. The data dependency graph of the norm can be written as

```text
slot 0   x ────────► multiply(0,0) ── slot 2 ──┐
                                               ├─ add(2,3) ── slot 4
slot 1   y ────────► multiply(1,1) ── slot 3 ──┘

result = 4
dependencies = symbols naming * and +
```

The descriptor preserves the evaluation of each initializer once. If a subsequent expression reads the same lexical variable twice it refers to its slot twice. The compiler does not duplicate an arbitrary expression at each read. It refuses the proof for effects outside this arithmetic domain. The general bytecode path still accepts the language's broader inputs.

### Prove the intermediate results as well as the answer

A Lisp immediate integer in this representation has one tag bit in a 64-bit word. The range of its signed numerical payload is −2⁶² through 2⁶² − 1. For the norm, if both arguments have magnitude at most b, the final addition is bounded above by 2b². The largest integral b satisfying `2b² ≤ 2⁶² − 1` is 1,518,500,249. This bound also protects the two products. A general expression can overflow partway through even if its final mathematical answer is small. For example, subtracting one large product from an identical large product yields zero.

The recognizer associates an interval with each slot. For addition it adds lower endpoints and upper endpoints. For subtraction it subtracts the second operand's upper endpoint from the first operand's lower endpoint, then performs the complementary operation for the upper bound. For multiplication it considers all four products of endpoints. The compiler uses unbounded host integer arithmetic during this analysis. The interval of every operation must be contained in the immediate integer range.

```text
fits(b):
    give every input slot the interval [-b, b]
    for op in the slots' evaluation order:
        range = evaluate_interval(op)
        if range lies outside the fixnum range:
            reject this bound
        append range
    accept this bound

find the largest b accepted by fits using binary search
decline the optimization if even zero has no proof
```

As b grows, the input intervals only widen. Interval evaluation by these rules respects containment, so the predicate is monotone. This justifies binary search. Treating correlated values as independent makes the test conservative. Some arguments outside the proven interval still have an exactly representable result. They use ordinary Lisp arithmetic.

The boundary tests include both signs of the largest proven integer and the adjacent magnitude. A late failure matters particularly. Several iterations can have updated the tentative accumulator before a later argument fails its interval check. No part of the tentative accumulator may become observable if the computation must start again.

## The machine is the authority for a live call

The code generator can prove that a formula computes a particular answer on an interval. It cannot use that proof to decide whether the formula is still the action associated with a live symbol. The machine owns the installed definitions, function cells, pending compilation state and call observation. The `Linkage` parameter of `Backend.compile` exposes two relevant operations.

| Operation | Time of use | Meaning |
|---|---|---|
| `resolve(name)` | While selecting a specialization | Borrow the installed Lisp closure identity, its code index and program for analysis |
| `matches(name, current)` | At runtime | Confirm permission to use the original primitive at that cell |
| `matches(name, current, expected)` | At runtime | Check that the selected Lisp target is current and that the invocation can be replaced |

A lookup during compilation captures the fact being proved about the current program. The compiler must still compare the observed word at execution. It retains a numeric identity for the expected closure without retaining the closure as a Lisp root. After a redefinition the old target may already have been collected. The machine compares identity before dereferencing a target. If the application kept `*saved-norm*` then that variable, through normal heap tracing, preserves the original object.

The helper's own dependencies also matter. A user can keep the binding of `AFFINE-NORM` unchanged while replacing multiplication. The arithmetic graph names its operator dependencies even when the original caller never mentions those symbols directly. They become extra input cells in the call plan. The caller supplies a word and permission for each dependency at the start of a region. This is why just testing the function's arity or printed name is insufficient.

### A failed guard has an exact continuation

The compiler already had a transformation for a private, restartable loop. It tracks how many values each packet contains, how local bindings are updated and where control transfers. Extending this proof to accept small named helpers is simpler than introducing a new general calling convention for this class of loop. The implementation leaves the existing machine path available at the original entry.

```text
compiler
    resolve named helper once for this compilation graph
    derive kernel from verified Core
    check identity, arity, dependency lanes and packet widths
    lower the successful path and the original service path

execution
    obtain current targets and permissions
    for each iteration of the private loop:
        evaluate operands in the established Lisp order
        require the chosen function object to match the expected target
        require permission for every operator used by the helper
        require immediate integers in the proven interval
        evaluate arithmetic and update private local values
    commit the result packet

on any unsuccessful guard
    discard tentative values
    use the original entry arguments and empty operand stack at PC 0
    continue through the ordinary implementation
```

This is possible because the successful prefix was private. A visible mutation, a user callback, or an unknown effect invalidates that argument. The machine must then execute the real operation, with its operands and continuation. The later stack work addresses that different form of handoff.

Two tests illustrate why a binding check must account for observation. Tracing a second symbol that refers to the same function can make entry and return visible. A debugger can also replace a definition after the current call has already selected its function object. With n = 3, if the original first call computes 9 and the replacement returns 7 twice, the result is 23. Substituting the replacement for all three calls would give 21. Ignoring the edit would give 19. The test in `apps/common-lisp/test/native-helpers.test.ts` checks both this mixed result and the behavior of the following invocation.

Delayed activation presents another case. A first call into a pending definition can invoke a user selection callback or link a program. During the measured on-entry execution the first positive helper case installed two programs, had one failed loop attempt and still invoked the real helper on each iteration. The next call used the proved path. Installation state is part of the semantics of the deployment.

### Controlling the transformation

The public selection callback sees a summary. It does not receive ownership of the proof or of a live target. A compiler user can keep all the existing local loop optimizations and disable just the cross-function case.

```ts
import { Session, native } from '@go-go-golems/ctk-common-lisp'
import { nativeWindow } from '@go-go-golems/ctk-run/window'

const production = native(nativeWindow)
const control = native(nativeWindow)
  .specialize(site => site.kind !== 'loop' || site.helpers === 0)

const selected: [number, number, number][] = []
const experiment = native(nativeWindow).specialize(site => {
  if (site.kind === 'loop') selected.push([site.id, site.helpers, site.calls])
  return true
})
const runtime = new Session().use(experiment)
const initial = runtime.describe().native
const help = experiment.help()
runtime.close()
```

The count of distinct helpers may be smaller than the number of calls. Repeated sites can share a guard dependency while each performs its own arithmetic. The verifier independently reconstructs the required lanes. A graph edit after selection cannot make an omitted permission cell valid by changing the summary. Reading documentation or counters does not offer another candidate to the selector.

## Would one private machine function reduce the generated code?

Substitution repeats instructions at multiple use sites. A direct machine call could put the same arithmetic in a separately compiled function and share that function among callers. It would also require arguments to be placed according to a calling convention and might cause live caller values to spill. A comparison must retain the same range and binding checks in both variants.

The alternative experiment used Mid to declare a leaf of type `(i64, i64) → i64`. The test used one site, two sites where sharing first becomes possible, and four sites to examine growth after doubling. The j-th site computes the norm with arguments i + j and n − i. Both variants disabled the ordinary Mid inlining step. Otherwise the compiler could turn a direct call back into substitution while the experiment was running.

The existing isolated native execution host supports typed private calls. The in-process window accepts a much smaller set of operations. Both variants in the comparison ran with the same isolation and memory transfer protocol. This let the experiment compare emitted instructions and allocator output without changing the trusted window. The figures below are static assembly counts. Slots count allocator spill locations for the caller.

| Target | Sites | Substituted instructions | Direct instructions | Substituted caller slots | Direct caller slots |
|---|---:|---:|---:|---:|---:|
| x86-64 | 1 | 694 | 710 | 4 | 8 |
| x86-64 | 2 | 977 | 1,019 | 9 | 16 |
| x86-64 | 4 | 1,520 | 1,623 | 9 | 26 |
| AArch64 | 1 | 688 | 717 | 0 | 4 |
| AArch64 | 2 | 951 | 967 | 0 | 10 |
| AArch64 | 4 | 1,471 | 1,539 | 0 | 18 |

The direct leaf increased both measures in this experiment. On AArch64 the caller with four substituted sites used no spill slots. The version using a private function required 18. The arithmetic is small enough that saving a few duplicate operations did not compensate for the call obligations. The result supports keeping the ordinary window call-free for this implementation. A larger body with different register pressure would need its own measurement.

During integration the grouped window checks rejected the experiment's inspection exports, `get` and `put`. They had been exposed in the same function list as the Lisp entry points. Revision `9fbb3ea` confines these operations to the private experimental linker. Request `r10739` reran the alternative successfully on both machines. The compiler continues to require every exported window to belong to a real owner.

## Timed results and the cost of installation

The production measurement used direct, in-process execution on uu. Request `r10573` ran at `de5728f`, with Node 24.18.0 and SBCL 2.1.11.debian. The experiment rotated six deployments through all six positions. The 52 workers also included fresh compiler processes and separate instrumented profiles. Each order used one CTK file across CTK consumers and an independently built SBCL file from the same source.

| Configuration | Load ms | First NUMERIC µs | Repeated NUMERIC µs | Repeated INLINE µs | Peak MiB |
|---|---:|---:|---:|---:|---:|
| VM | 13.78 | 4,984 | 3,718.81 | 3,274.64 | 147.44 |
| Local loops, no helper substitution | 978.11 | 17,638 | 3,727.15 | 4.93 | 222.43 |
| Substitution | 1,027.01 | 539 | 5.76 | 5.51 | 282.95 |
| Substitution on entry | 13.83 | 207,882 | 5.70 | 5.69 | 240.19 |
| Substitution with baseline Mid plan | 1,116.39 | 512 | 5.53 | 5.81 | 271.06 |
| SBCL | 0.29 | 24 | 2.65 | 2.11 | 43.68 |

The table gives medians. The first workload after load is always the inline calculation of size 1. The first NUMERIC column describes the first use of that operation **after** earlier work. The repeated NUMERIC and INLINE columns describe size 256. CTK enters its machine in a host loop. SBCL performs the repetition within Lisp. The measured difference includes the protocol costs of these two usages.

Each completed optimized call issued one entry, one generated invocation and one region. The earlier transfers of 4,615 input and 2,822 output words fell to seven and two. The elapsed ratios within the six paired orders were 690, 660, 607, 617, 825 and 958. The result is largely the elimination of repeated transitions throughout the loop. It gives little information about a program whose arithmetic already fits one region.

Both eager deployments produced nine links totaling 132,080 bytes. The additional preparation cost ranged from 30.73 to 147.75 milliseconds by order. Divide that extra cost by the steady saving in the same order, then round up to an integral number of invocations. The six load-only recovery counts were 12, 30, 37, 9, 9 and 24 when the alternative was ordinary native code with local loops. Against the VM the range was 258 to 325 calls. Selecting an alternative changes the denominator as well as the installation expense. These figures assume unchanged bindings and exclude the first-use premium.

### Why the peak in that table needs another experiment

The timed run shows a median increase of 60.52 MiB from the local-only to the substituted program. The two deployments performed very different amounts of work. The calibrated helper batches could grow from 32 repetitions to 262,144 after substitution. A process high-water mark also includes earlier calibration batches, allocations while loading, and the host allocator's decisions about returning pages.

An unclocked control supplied the two processes with the same artifact and the same request sequence. It exercised the nine cases at the original control counts, then a larger common sequence with 32 calls to the named case on each side. The latter test raised the work on the other cases without letting the unoptimized helper dominate the experiment. The order of the two processes was reversed for an independent second observation. The entries are paired cumulative peak measurements in MiB, control followed by candidate.

| Host | First program | After load, control and candidate | Fixed work | Larger equal work |
|---|---|---:|---:|---:|
| x64 | control | 192.80, 188.25 | 356.55, 206.00 | 396.36, 224.50 |
| x64 | candidate | 192.00, 188.47 | 355.25, 207.72 | 393.50, 225.97 |
| arm64 | control | 184.49, 195.82 | 202.62, 206.45 | 251.37, 257.85 |
| arm64 | candidate | 186.73, 193.58 | 197.98, 195.46 | 285.02, 265.77 |

The x86-64 control reached more than 355 MiB at the first fixed workload, compared with about 207 MiB for substitution. The ARM results were much closer and changed direction across observations. The live linked bytes and the Lisp arena capacities agreed between paired deployments. Used Lisp bytes after collection differed by at most 24. V8 capacity explained part of the x86-64 gap, with a remaining difference in process residence. There was no forced JavaScript collection or common allocator policy in this experiment. It would be incorrect to claim a general 60 MiB penalty, or a general memory improvement, from these observations.

## Reproducing the decision

The ticket is `ttmp/2026/12/16/CTK-CL-PERF-02--native-calls-and-guarded-specialization-across-lisp-functions/`. Its `reference/01-*` document records the original engineering decision. The key application files are under `apps/common-lisp/src/world/`.

| Question | Where to look |
|---|---|
| Which forms and intermediate values can be proved? | `kernel.ts`, particularly `kernel`, `magnitude` and `kernelLookup` |
| Is a call replaceable in this session? | `backend.ts` and the machine's `linkage` implementation in `machine.ts` |
| How are dependency cells and widths established? | `native-loop.ts`, `native-frame.ts` and `native-sites.ts` |
| Which operations run on the target? | `native-mid.ts` and `native-arithmetic.ts` |
| Can an observer, lazy deployment or edit change the result? | `apps/common-lisp/test/native-helpers.test.ts` and `test/linkage.test.ts` |

The offline commands below use the archived records. They do not start either Lisp implementation.

```sh
ticket=ttmp/2026/12/16/CTK-CL-PERF-02--native-calls-and-guarded-specialization-across-lisp-functions
python3 "$ticket/scripts/04-summary.py"
python3 "$ticket/scripts/08-memory-summary.py"
```

The original focused checkpoint `r10663` passed all 393 items, with 391 executed and two credited. The Common Lisp workspace reported 878 tests for each checks mode on each architecture at that revision. The additional private-leaf comparison and memory experiments establish properties of this specific change. They are separate from the integrated program's qualification.

The resulting policy is narrow. Permit arithmetic substitution within a verified private loop when the actual definitions, observer state, operation identities and integer bounds all permit it. Preserve the live function path for every other case. The compiler toolkit's existing Mid and isolated execution host were sufficient to evaluate the alternative. The binding and replay decisions remain in the Lisp implementation where their meaning is defined.
