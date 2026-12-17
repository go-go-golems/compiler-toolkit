---
Title: Keeping suspended Common Lisp calls in generated code
Ticket: CTK-CL-PERF-10
Status: active
Topics:
    - testing
    - tooling
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: A checked continuation protocol for independently linked functions and captured calls, its observation boundary and its measured costs.
LastUpdated: 2026-12-16T22:10:43.443183085-05:00
WhatFor: Explain the implementation and interpret the measured evidence
WhenToUse: During review or before using these results in another workload
---

# Keeping suspended Common Lisp calls in generated code

A Common Lisp function can be waiting for another function to return while the runtime performs a single read. In the first native implementation of our recursive benchmark, adding a `CAR` to the deepest call cost 79.17 µs with sixteen callers waiting and 273.81 µs with sixty-four. The list in both cases had one element. The dependent variable was the amount of caller state converted into ordinary Lisp machine frames.

This chapter examines a change to the calling convention in `apps/common-lisp`. A compiler can now keep many of those frames in generated code across a checked service, a call to a separately compiled definition or an invocation of a captured function. The new paired costs for the read were 2.22 µs and 2.46 µs. An ordinary operation outside the admitted set still exposed all sixty-five frames at the greatest depth.

The scope of this result matters. On a restored application that parses events and builds reports, the first version lost in every order. The final version won three of four comparisons with ordinary native execution and reduced median paired wall time by 0.244 ms per report. It required additional memory. Establishing why this difference is so small requires distinguishing three events in the runtime. A generated function can stop, another operation can run, and a Lisp activation can become visible to the interpreter. These events need only coincide when the semantics of the operation require it.

## 1. Define the suspended computation

Consider two definitions from `scripts/05-returns.lisp` in ticket `CTK-CL-PERF-10`.

```lisp
(defun descend-batch (n)
  (if (zerop n) 0 (+ n (descend-batch (1- n)))))

(defun inspect-batch (n)
  (if (zerop n) (car '(0)) (+ n (inspect-batch (1- n)))))
```

Each program returns the sum of the integers from one through `n`. Each recursive activation must still add its own `n` after the recursive call returns. This is a non-tail call. An implementation that discards the caller immediately must preserve the pending addition and its operands elsewhere. The benchmark deliberately holds this part of the computation constant.

For `(inspect-batch 2)`, the compiler has to represent the following states while executing the read. The exact set of live values comes from the verified program point in each function.

```text
function         argument    next work
inspect-batch        2       add 2 to returned primary value
inspect-batch        1       add 1 to returned primary value
inspect-batch        0       evaluate CAR and return its packet
```

A **continuation** specifies what to execute when a computation produces a result. Here it includes the return site and the live values required at that site. In Common Lisp it must also specify how to consume multiple return values. A call to `(values)` produces an empty packet. A call to `(values nil)` produces a one-element packet containing NIL. Both give NIL in an ordinary single-value context. A `MULTIPLE-VALUE-CALL` can distinguish them.

The toolkit represents the ordinary activation in `src/world/machine.ts` with the current program and instruction position, lexical state, operand packets and control information. This representation is suitable for nonlocal exits, condition handling and debugging. The representation used during a run of generated instructions can be more compact because a verified point already determines the shapes of many of these fields.

A private stack stores records of a known stride in a `BigInt64Array`. The stride is a count of storage words per activation. Each record has an agreed layout for function state, slots and packets. Each packet includes a count. Slots above that count can contain data from earlier activations. A reader must ignore them, even during a collection. The code that computes this layout and the code that enumerates live references have to agree precisely.

### A change of representation has a cost

The earlier strategy, described in [[Projects/2026/12/16/PROJECT REPORT - CTK-CL-PERF-07 - Where a compiled Common Lisp program spends its time|CTK-CL-PERF-07]], could push and return within generated code. A service at the deepest call ended that private execution. To expose all pending work, the runtime inspected every live record, checked its values, rebuilt each ordinary frame and restored the links between them. This operation is called **materialization**. Publication makes those frames visible to the ordinary runtime.

For a fixed function and a fixed number of live values per frame, publication takes work proportional to the depth. A more useful model for mixed programs is

```text
publication work =
    sum over live activations of
        frame construction + checking live slots + copying live packets
```

Optimizing individual copies leaves that sum dependent on depth. We changed the conditions under which the sum must be evaluated. A successful read can often return directly to the checked continuation. A debugger, an unexpected call or an error can still require ordinary frames.

## 2. Choose a representation at compilation time

The public policy is a property of the native backend. Here is a minimal use of the same API with a recursive definition.

```ts
import { Session, native } from '@go-go-golems/ctk-common-lisp'
import { nativeWindow } from '@go-go-golems/ctk-run/window'

const words = 65536 / BigInt64Array.BYTES_PER_ELEMENT
const session = new Session()
try {
  session.use(native(nativeWindow).stack(words))
    .evaluate("(defun f (n) (if (zerop n) (car '(0)) (+ n (f (1- n)))))")
  session.use()
  const before = session.describe().native
  const packet = session.evaluate('(f 16)')
  const after = session.describe().native
  // Compare after.stackRuns, stackServices and stackPublished with before.
} finally {
  session.close()
}
```

The 8,192-word budget repeats an experimental setting used in the preceding study, equivalent in size to a 64 KiB WebAssembly page. It is a bound on planned storage. It does not promise a particular Lisp call depth. The call to `session.use()` resets compilation policy for the driver form. The definition already installed remains eligible for native execution.

The planner in `native-stack.ts` starts with the ordinary lowering. It uses point information from `native-flow.ts` to identify supported instructions, eligible local calls, possible service stops and safe return sites. A local member has to admit a compatible initialization of its argument and capture slots. The planner determines a common stride for the records that can inhabit the same segment of storage. A segment that can push must have room for its caller and a child. A leaf can use a single record.

The emitter in `native-stack-mid.ts` uses the existing Mid representation to produce the bounded operations and branches. The compiler places a continuation identifier at a call site. Resuming the computation selects a continuation from the compiled plan. A returned word cannot select an arbitrary instruction address.

An important negative decision arose during integration. The ordinary path in [[Projects/2026/12/17/PROJECT REPORT - CTK-CL-PERF-09 - Guarded character operations in a native Common Lisp compiler|CTK-CL-PERF-09]] can project verified reads of particular character data into a native activation. The private stack does not reproduce the lifetime checks for every such projection. The planner therefore declines those roots. Preserving the ordinary read optimization and reducing the number of private plans improved the application result. Counting the number of generated plans alone would have encouraged the opposite decision.

## 3. Execute across compilation units

A single private array suffices while a caller and callee share a layout and their relationship has been proved. Two separately linked programs can have different arrays, strides, packet capacities and lifetimes. The compiler cannot assume that a function bearing the same symbol at a later instant still has the same implementation.

`native-continuation.ts` keeps a weak index from the exact `Executable` to its binding. A binding contains the loaded native window, its data array and its entry layouts. The Lisp machine determines whether the current function is a usable entry. It checks the evaluated closure and its live definition, pending installation state, substitutability and observation requirements. The index answers a separate question about the presence of a compatible compiled layout. Keeping the index weak allows the execution owner to retire a unit.

```text
current Lisp function value
    │
    ├─ machine linkage checks ── unavailable ── publish and continue in Lisp
    │
    ▼
live executable and function id
    │
    ├─ exact binding, layout and budget checks
    │
    ▼
parent segment waiting at a call
    │    remembers frame base and compiled continuation
    ▼
separately linked child segment
    │    returns a counted result packet
    └──► deliver to parent and resume its continuation
```

The parent records its waiting site before the child begins. The child receives a budget equal to the smaller of its own limit and the remaining parent budget after subtracting live records. The implementation also tracks which bindings are borrowed during this transfer. A cycle that would reenter a borrowed array through an independent binding lookup must leave the compact protocol. Overwriting a parent still waiting for its result would destroy the very continuation the protocol needs.

There is a distinct check at return. A valid child can produce a packet wider than the parent can hold. In that situation, execution stops with the child's `done` instruction pending. Ordinary return can then transfer the complete packet. Starting the child again would duplicate any effects it already performed. The same constraint governs the result of a runtime service.

### Function values and captures

A named call checks the current cell. `FUNCALL` has an additional distinction. The called `FUNCALL` operation must itself be the installed, unobserved operation. Its first argument can be a previously evaluated lexical closure. That closure may remain valid after a new definition has been installed under the same name.

A closure in this runtime carries a function index, a pool reference and words for its captures. A mutable captured variable can be represented by a reference to a shared cell. The callee must receive the reference. Copying the value currently in the cell would make subsequent changes invisible to another closure sharing that binding. The transfer retains the evaluated owner with the borrowed segment, including when the closure has no global name.

An analogous issue arises for special variables. A dynamically established binding takes precedence over the resident global value. A binding established without a value can shadow an otherwise valid global. The machine supplies the dynamic lookup, and a separate presence bit distinguishes an available machine word from a missing value. Deferring an initializer until it can run in an ordinary machine frame preserves its allocation and control behavior.

## 4. Resume a host operation safely

The private protocol handles only a small set of operations. The machine registers the checked implementations of `CAR`, `CDR` and `NTH` for reads, and `CONS` for allocation. The implementation in `structures.ts` also admits `CTK:STRUCTURE-REF` and treats it as potentially allocating, including its exceptional paths. The target has to identify the installed procedure. A newly defined function with the same name can execute arbitrary Lisp.

A nonallocating read can return a small packet to the compiled continuation without examining every suspended caller. An allocating operation introduces a further requirement. A collection inside the operation must protect the objects reachable from private frames. Publishing every caller just in case a collection occurs would make even an ordinary fast allocation proportional to depth.

The implementation uses the heap's existing root-provider interface. Registering a generator does not enumerate it. Only a scan invokes it. The generator walks the live fields of each borrowed segment using the same point information used for materialization. It also retains the actual callee owner where needed. Historical packet contents beyond the current count and dead temporaries have no authority to retain Lisp objects.

```text
if the evaluated procedure has an approved service
    if it may allocate
        register a provider of the live words in all private segments
    invoke the checked procedure exactly once
    remember its values or its fault
    release any temporary root provider

    if a fault occurred, a scan ran or the result is too wide
        publish the activations and the completed outcome
    otherwise
        transfer the counted packet and resume the current segment
```

A scan can run metadata callbacks. Continuing with previously inspected machine assumptions after such a scan would require more proofs. The conservative choice is to expose the frames after the operation. A crucial distinction is whether the operation has already run.

| State at the stop | Information passed to the machine | Remaining work |
|---|---|---|
| Guard declined | Original operands, pending instruction | Execute by ordinary dispatch |
| Service completed | Result packet, precise continuation | Accept the packet once |
| Service failed | Original failure, control and source state | Enter existing fault handling |
| Peer result too wide | Child stopped at return, full packet | Perform ordinary return |

`Machine.adopt` restores ordinary frames in two phases. It first constructs and attaches the live activations. It can then allocate observable block identities and finish control records. A completed result that has not yet reached an operand stack needs its own temporary protection during this step. A correct stack map that omits such a result still permits collection of a reachable value.

This design keeps debugger entry, cleanup execution and restart handling in the machine. It also explains why measuring the feature with an observer on every executable region is unsound. An observer is one of the conditions that can require visibility. For the timed workers we read passive counter differences before and after a block and used separate workers for attribution.

## 5. Measure the first service independently

Gate request `r11257` ran the seven functions from `05-returns.lisp` on uu with four recursion depths. The driver `05-paired.py` balanced engine order and included separate profiling workers. There are 1,036 records from 27 workers. Each cost below is a median per repeated answer in microseconds with the private stack enabled. Publication counts are per answer at depth sixteen.

| Work at the bottom of the recursion | Depth 16 | Depth 64 | Published frames at 16 |
|---|---:|---:|---:|
| Return zero | 4.79 | 6.25 | 1 |
| Read one list element | 7.06 | 8.68 | 1 |
| Select a list with NTH, then read | 9.32 | 11.15 | 1 |
| Allocate a cons, then read | 11.89 | 12.12 | 1.010 |
| Call a separate function returning two values | 12.17 | 13.83 | 1 |
| Invoke a captured reader through another function | 16.66 | 19.72 | 1 |
| Request ordinary LENGTH | 58.55 | 215.67 | 17 |

For each order we subtracted the constant-program time from the time for a single read at the same depth. The median of those differences is 2.22 µs at depth sixteen. Subtracting the two rounded medians in the table gives 2.27 µs. The paired calculation retains the association between observations made under the same order and process conditions.

The deepest read had a paired cost between 2.14 and 2.64 µs over the four orders. The earlier study had found an increase of 273.81 µs at that depth. Those campaigns ran on different revisions. The strongest evidence for a mechanism is the change in published frames together with the simultaneous control. `LENGTH` returned the same number in this program and required publication of sixty-five frames at depth sixty-four.

The allocation case demonstrates that a fractional frame count can be meaningful. Each answer allocated 24 Lisp bytes. At depth sixteen the four orders accumulated 135 collections and exactly 135 private-root scans. Most allocations returned directly, and some needed publication. The average is over both cases. The root provider is therefore relevant to correctness even though most requests never enumerate it.

### Include the cost of deployment

The toolkit's saved program in this experiment occupied 10,533 bytes and took a median 27.67 ms to produce. The SBCL artifact occupied 5,095 bytes and took 4.10 ms. The toolkit builds and links the selected native units when installing the program. The saved artifact alone excludes that work.

| Engine | Startup ms | Installation ms | Peak RSS MiB | First read µs | Repeated read µs |
|---|---:|---:|---:|---:|---:|
| Bytecode | 796.93 | 10.46 | 221.82 | 490.70 | 89.78 |
| Ordinary native | 798.18 | 579.42 | 228.81 | 429.83 | 101.55 |
| Native with private stack | 791.76 | 943.59 | 328.93 | 280.60 | 7.06 |
| SBCL 2.1.11 | 11.58 | 0.28 | 78.09 | 20.71 | 0.0931 |

The read columns use depth sixteen. The private stack execution took about 76 times the SBCL time on this particular constant-input example. The compilers can simplify that input differently. A ratio here describes the measured programs and gives no estimate for another Lisp application.

Both native installations linked twelve units totaling 165,216 image bytes. The peak resident sizes differ by about 100 MiB. These are process high-water marks, which include transient compilation and host allocations. The linked products alone cannot explain the difference. A retention claim requires a separate measurement of reachable memory after installation.

Suppose that a service has already paid the common startup costs and all subsequent requests exercise this same path. Let the extra installation cost be `I` microseconds and the measured savings per reply be `S` microseconds. If `S` is positive, the first integer request count covering that expense is `ceil(max(0, I) / S)`. Otherwise the repeated work cannot repay a positive installation cost. Applying this calculation to each observed order gives 2,811–4,242 calls compared with ordinary native and 9,137–11,732 compared with bytecode. None of the measured orders crosses SBCL. These estimates cover the entire file's installation and omit first-answer effects. A different mix of functions changes both quantities.

## 6. Diagnose the application regression

The restored event service reads the application and selected functions from CL-PPCRE. The selector includes two observed positions in `repetition-closures.lisp` and one in `convert.lisp`. The activation plan can include multiple functions from a selected program. Consequently, one request may encounter several compiled entry points that contribute little useful work.

In the first comparison, `r11207`, ordinary native took 13.582 ms per report and private execution took 14.898 ms. The paired increase was 1.456 ms. Counting what happened in two successful reports identified a problem with the selection of private runs.

| Configuration | Plans | Runs | Frames published | Host services | Peers | Resumptions |
|---|---:|---:|---:|---:|---:|---:|
| First implementation | 47 | 702 | 714 | 0 | 12 | 0 |
| With guarded reads | 33 | 132 | 144 | 0 | 12 | 0 |
| Revised eligibility and structure reads | 16 | 62 | 62 | 48 | 12 | 60 |

The first row contains twelve peer entries and no successful resumptions. A compiled caller reached a second compiled function that stopped at a structure read. The runtime then had to expose both frames. Most other entries stopped as soon as they needed unsupported operations. Compiling more entry points under those conditions increased setup and dispatch.

The revised plan leaves roots with ordinary read projections on their existing path. It also admits the specific checked structure operation. A report now includes about 31 private runs, 24 services, six peer entries and 30 resumptions. In these reports there were no private `FUNCALL` redirections. The closure case from the controlled benchmark established a capability that this application did not exercise during its measured interval.

Gate `r11259` repeated the deployment comparison in four orders with 1,000 checked reports and 1,000 cached replies per measured worker. Private minus ordinary differences in milliseconds per report were −0.286, −0.202, +0.125 and −0.487. The paired median was −0.244 ms. The two median block costs were 11.887 and 12.128 ms. The private version added 4,096 linked bytes. Its peak RSS ranged from 433.07 to 435.12 MiB, compared with 430.97 to 431.70 MiB.

Both policies still executed 10,904.45 bytecode instructions and allocated 209.07 Lisp objects per report on average. Physical entries into generated code declined from 2,083 to 2,069. Counted transfer words increased from 10,468 to 10,565. A continuation eliminates some frame conversions while the program still performs a large amount of other work. These counts explain why the much larger improvement in the recursive case does not predict application throughput.

## 7. Engineering consequences and reproduction

Use the private stack where measurements show that many waiting callers can resume after an admitted operation. Leave it opt-in. A region that stops immediately, a frequently observed program or a deployment with little reuse can do better with the simpler execution policy. For each new service, audit normal and exceptional allocation, callback visibility and the identity of the checked procedure. Treat a change in any one of these as a change to the continuation contract.

The implementation is in `apps/common-lisp/src/world/`. Read `native-stack.ts` for admission and record maps, `native-stack-mid.ts` for generated control flow, `native-continuation.ts` for inter-unit transfer and `machine.ts` for ordinary frame adoption. The detached session counters and the tests in `apps/common-lisp/test/native-stack.test.ts` provide a way to inspect application behavior without adding an observer to the measured path.

The PERF-10 ticket contains the controlled and application raw records, original unsuccessful timings, the separate probes and `scripts/07-report.py`. The focused checkpoint `r11269` passed all 407 items, including 966 Common Lisp tests in each checks mode on each architecture. The integrated release qualification is recorded separately under `CTK-CL-PERF-12`. One feature's checkpoint cannot establish the behavior of a distribution containing every later change.
