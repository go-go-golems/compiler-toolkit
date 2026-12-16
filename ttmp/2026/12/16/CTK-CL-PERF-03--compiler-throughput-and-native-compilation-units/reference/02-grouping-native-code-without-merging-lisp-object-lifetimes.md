---
Title: Grouping native code without merging Lisp object lifetimes
Ticket: CTK-CL-PERF-03
Status: active
Topics:
    - frontend
    - backend
DocType: reference
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: Installation policies, compiler passes and the measured effects of sharing one native library across independent Lisp owners.
LastUpdated: 2026-12-16T12:14:21.377886713-05:00
WhatFor: Explain the implementation and interpret the measured evidence
WhenToUse: During review or before using these results in another workload
---

# Grouping native code without merging Lisp object lifetimes

A compiled Common Lisp function belongs to several collections at once. Its source file establishes where it was defined. Its closure identifies a particular set of captured values. Its code pool keeps the program's constants and executable information available. Its instructions may reside in a library that also contains the instructions for other programs. Choosing the same boundary for all four concerns would be convenient for the compiler. It can also impose substantial preparation and retention costs.

This chapter examines one specific change to the Common Lisp compiler and the Run package. On image restoration, several independent programs can be compiled into a common library while keeping their lexical state, activation layouts and release decisions separate. In a matched experiment on eight application definitions, that choice removed seven assembler invocations and reduced the size of the linked files from 118,400 to 56,104 bytes on x86-64. A second experiment retained a single old definition. The same grouping then kept 56,104 bytes of code in use where separate libraries required 13,776.

## Why the installation boundary matters

Start with a series of top-level forms.

```lisp
(defun prior (x) (+ 10 x))
(defparameter *saved* (prior 32))
(defun prior (x) (+ 20 x))
(values *saved* (prior 32))
```

The initializer of `*saved*` must call the first definition. The last expression must call the second. The resulting packet is `(42 52)`. Delaying publication of all definitions until the end of the file could change the first answer. A file can also contain macros that influence how following forms are compiled, so the same issue affects compilation as well as evaluation.

An image is a different input. The system has already evaluated the initializers and saved a reachable world. The saved value of `*saved*` is 42. An application may also have retained the original function in a variable. When the receiver reconstructs the image, the pool registry can be populated before machine code is generated for any member. The receiver should preserve the original values and bindings. Replaying initializers would duplicate effects and could change which objects are reachable.

This distinction determines where the compiler can collect work. `Machine.run` registers a single pool and publishes an initializer frame before calling a linker. `Machine.installPools` handles an already reconstructed image. It registers all pools and their verified bytecode, then applies the receiving policy. Making the complete registry visible first also lets the helper analysis described in [[Projects/2026/12/16/PROJECT REPORT - CTK-CL-PERF-02 - Compiling calls across live Common Lisp function bindings|CTK-CL-PERF-02]] resolve a live definition in another pool without invoking the definition.

## A deployment policy with three independent choices

The installer answers three questions. Which programs should be compiled? When should compilation occur? Which selected programs should share a library? A VM program remains a valid caller or callee of generated code. A policy can therefore compile only part of the image.

```ts
import { native, onInstall, onEntry, restore } from '@go-go-golems/ctk-common-lisp'
import { nativeWindow } from '@go-go-golems/ctk-run/window'

const selected = (span: { file: string }) => span.file === 'application.lisp'
const separate = onInstall(native(nativeWindow)).when(selected)
const grouped = onInstall(native(nativeWindow))
  .when(selected)
  .groupBy(span => span.file)

const deferred = onEntry(native(nativeWindow))
  .when(entry => entry.id !== 0 && selected(entry))

const settings = grouped.describe()
const explanation = grouped.help()
```

An `InstallPlan` operates on the initializer's source span. A predicate can inspect the file and positions and decide whether to admit a program. With no grouping function, the program's own pool supplies its key. With `groupBy`, programs can share a string or numeric key. The map is local to one installation. Using the same name in two independently restored sessions cannot join their code lifetimes.

An `EntryPlan` makes its decision when a program is entered. Its input includes the function index and the number of offers for this pool. Index zero is the initializer. The predicate above leaves initializers on the VM and can activate a definition when first called. An existing activation keeps the mode in which it entered. Its next call can activate a program that an earlier frame still runs as bytecode.

Inspection is passive. Describing a plan reports whether a filter or a grouping function is installed. It does not walk the image or call either predicate. The installer captures the current selector and grouping callback before it traverses a registry. A callback that edits the plan can influence a subsequent installation without replacing the selector midway through the current one. Tests in `apps/common-lisp/test/install.test.ts` exercise this timing.

For an image represented by `bytes` and an entry that accepts one integer, the application can use the plan directly.

```ts
const app = restore(bytes, session => session.use(grouped))
try {
  const atInstall = app.describe().native
  const values = app.start(app.world.heap.integer(256n))
  const afterCall = app.describe().native
} finally {
  app.close()
}
```

`restore` accepts a receiving-world configuration callback. This is the appropriate place to provide deployment resources. The saved image contains portable data. It does not ship an open native handle or a reference to a particular host's linker.

## A single executable image can have several owners

Each accepted program still enters the ordinary compilation graph. It has its own Core program, verified bytecode, instruction map, lexical bindings, literal pool, activation lanes and guarded dependencies. The grouping operation happens at the point where these program-specific decisions can be lowered into independent functions of a larger Mid module.

```text
Program A             Program B                Program C
A0 A1                 B0 B1 B2                 C0
  │                       │                      │
verified graph        verified graph       verified graph
  └───────────────────────┼──────────────────────┘
                          ▼
   exported function   A0   A1   B0   B1   B2   C0
   module index         0    1    2    3    4    5
   window owner        └──A──┘   └────B────┘    C
                          │
                one target image
                  owner count 3
```

If B invokes local function 1, its handle translates it to module index 3. If B supplies local index 3, blindly adding the base would select C's index 5. The absolute index would be legal for the module, yet the caller would have crossed an ownership boundary. The partition must check its local index against its own length **before** adding the base. The target also checks the supplied memory extent for the actual function selected. These checks answer independent questions.

The Lisp implementation calls `Native.compileGroup` with the ordered graphs. Each graph supplies its verified site maps. `lowerNative` assigns dense export indices and declares enough linear memory for the widest function. The group runs the selected Mid plan and links one module. At runtime each Lisp program still transfers only the prefix its current function needs. The backend keeps per-program transfer metadata and scratch with the corresponding receiver.

The language-independent Run operation is `linkWindows(link, program, groups)` in `packages/run/src/window.ts`. Each group of widths describes an owner's local functions in order. Their concatenation must describe all defined functions. The result is an ordered array of handles. A handle closes independently, while the underlying code image is released only after the last handle closes. A partition retains the receiver and a small amount of range and release state. Keeping the graph construction closure alive would also retain the unrelated compiler inputs of every other member.

```text
register the pools already present in the restored image
for each admitted pool:
    compute its grouping key once
    append it to that key in installation order

for each group:
    lower the member graphs into one module
    link the module with a concatenated width table
    partition the resulting receiver into local function ranges
    install one handle per pool
    count one physical image

when a pool becomes unreachable:
    release its partition
    if no partition remains:
        close the image and subtract the image bytes
```

There are two forms of accounting. Run controls the physical receiver lifetime. The Lisp machine reports the number of images linked and the bytes still live in a session. Each pool may report the size of the image it uses. Summing that size over pools would count one image many times. The implementation records a shared owner count for the reporting path and charges bytes once. The last-owner test deliberately retains one old closure across a complete redefinition to establish that the two accounts agree.

## A controlled experiment in compilation policy

Grouping changes more than the number of library files. The optimizer now sees a larger module. An application selector can change how many definitions are compiled, and compilation on entry can delay or avoid part of the work. To attribute a difference to grouping, the comparison must keep both selection and optimization fixed.

The fixture uses a saved application with eight arithmetic definitions, a separate unrelated function and the reachable library code. Each top-level definition contributes an initializer and a function body. The grouped module therefore contains sixteen Mid functions even though the application supplies eight definitions. The unrelated function must still return 42 on input 41. It provides a check that a VM-only pool can operate alongside the selected code.

| Variant | Installation | First use | Optimizer |
|---|---|---|---|
| VM | No native links | Bytecode | No native plan |
| Separate | Each application pool | Native | Standard Mid |
| Group | All application pools together | Native | Standard Mid |
| Entry | No native links | Activate on the first accepted call | Standard Mid |
| Lean | One group | Native | Edited Mid |

The source producer creates a world, compiles the file, encodes it, loads the resulting artifact, installs the unrelated function and saves the image. In the first rotation set, median application bootstrap within the producer took 212.4 ms. Compiling the scalar file took 16.3 ms, encoding it took 3.83 ms, decoding and loading it took 21.1 ms, and saving the image took 39.4 ms. The 24,576-byte file and the roughly 347,000-byte image have different contents. The image also carries the live environment needed for execution.

Each consumer restores the saved image for that order, calls the inline calculation, calls the remaining cases, runs the mixed batch and edits a provider. The fixed batch contains 32 calls to each of the inline and named calculations, matching the observed VM control count in the earlier study. Keeping the work fixed avoids giving a faster implementation many more opportunities to allocate. The worker retains an old callable during the edit and collects again after releasing it. Arithmetic answers, redefinition behavior, linked counts, remaining owners and final release are checked independently of the elapsed times.

Requests `r10652` and `r10661` measured this protocol on uu. Each request contained five producer processes, 25 ordinary consumers and five separate profiles. The five policies each occupied every order position in a rotation set. The two sets give ten matched observations of each policy. The revision label was `4622c43+`. The suffix records a working snapshot. All reported paired differences compare deployments in the same rotation.

### The source of a preparation saving

The compiler still has to lower every selected body. If most of the cost lies in instruction selection and register allocation, grouping alone may have little effect. If each small library pays a substantial external assembly and link cost, combining those operations can reduce the total.

| Instrumented operation, first profile | Separate visits | Separate self ms | Grouped visits | Grouped self ms |
|---|---:|---:|---:|---:|
| Allocate and emit | 8 | 229.06 | 1 | 215.34 |
| External assembly and link | 8 | 109.02 | 1 | 22.40 |
| Build process loader | 1 | 82.21 | 1 | 90.64 |
| Open checked image | 8 | 1.04 | 1 | 0.11 |

These are observations from an instrumented profile. Combining the eight external assembly and linking jobs removed most of that phase's cost. The allocation and emission work still needed over 200 ms. Building the process loader occurred once in either configuration. Opening a checked image accounted for little of the observed delay. A proposal to optimize only the final open operation would therefore have limited effect on this example.

The grouped profile also encountered 64 Mid verification visits and 96 SSA verification visits. The receiver reconstructed verified bytecode for library code as well as the selected user programs. Eliminating repeated external processes leaves verification and analysis as visible costs. Their presence is particularly important when estimating the potential benefit of a persistent code store.

### A controlled pass-removal experiment

Suppose a profile reports that a pass executes repeatedly without changing the IR. The first question is whether the pass is an optional transformation. Verifiers and analyses can produce useful results without changing a single instruction. The second question is whether omitting the transformation changes the behavior or cost of later passes. A comparison should cover the rest of the pipeline.

Five optional loop transforms reported zero changes across 17 visits each in the historical combined profile. The experiment disabled exactly those steps on a derived plan. The original plan remained available to the other workers.

```ts
import { mid } from '@go-go-golems/ctk-mid'

const selectedSteps = [
  'function/licm', 'function/idiom', 'function/promote',
  'function/unswitch', 'function/sr'
]
const reduced = mid.standard.derive('omit optional loop transforms')
for (const id of selectedSteps) reduced.steps().get(id).disable()
const schedule = reduced.steps().describe()
```

In a separate replay process the program starts from the Mid input before the ordinary schedule. The owner supplies the normal run and the run after the edit.

```ts
const owner = mid.replay(program.ir)
const normal = owner.run(mid.standard)
const edited = owner.run(reduced)
```

The diagnostic checks that the initial run reused nothing, the second reused one prefix, and the evidence for that prefix was shared. It checks for actual executions in the normal schedule and omitted executions in the edited schedule. It verifies both modules and links the edited result. The timing experiment uses independent cold processes. Reusing a prefix in a diagnostic session is useful for investigating an edit, but would bias a comparison of full installations.

This method generalizes beyond Mid. Select one optional transition in a program's compilation graph. Record its inputs, conditions, cost and output changes. Retain a controlled way to run the remaining graph under either choice. Compare checked behavior, construction, first use and repeated use for the modules of interest. A run with no observed changes identifies a candidate for further measurement. It supplies no independent proof that disabling that step benefits an application.

## Interpreting the paired measurements

| Median from ten ordinary workers per policy | VM | Separate | Group | Entry | Lean |
|---|---:|---:|---:|---:|---:|
| Restore, ms | 181.4 | 1260.6 | 1105.7 | 185.3 | 1142.0 |
| Restore through first response, ms | 212.9 | 1262.0 | 1107.5 | 481.6 | 1143.8 |
| Through first use of all operations, ms | 634.2 | 1318.3 | 1163.4 | 1406.9 | 1203.6 |
| Mixed batch, µs per call | 4595.4 | 32.70 | 33.25 | 63.31 | 33.34 |
| Full consumer process, ms | 1667.6 | 2090.0 | 1921.6 | 2172.4 | 1971.8 |
| Peak resident memory, MiB | 144.9 | 200.4 | 200.3 | 202.5 | 200.2 |

The restore difference for one pair is the grouped time minus the separate time in the same order. Its median across ten pairs was −104.0 ms. Grouping helped in nine pairs. Individual results ranged from a saving of 416.2 ms to a loss of 13.4 ms. Subtracting the two medians in the table gives another number because the middle worker in one column need not be the middle worker in the other. The first set had a median saving of 269.6 ms, compared with 93.8 ms in the repeat.

The mixed batch improved in five pairs and slowed in five. Peak residence changed by a paired median of −0.98 MiB, with differences between −5.30 and +2.33 MiB. The linked files were 52.6% smaller on x86-64, yet their difference of 62,296 bytes is small compared with the approximately 200 MiB working set of a consumer. A file size reduction does not estimate process memory consumption.

The on-entry policy reduced time through the first response by a median of 615.6 ms relative to grouping. Every pair favored entry for this interval. By the time the worker had used every operation, it had prepared eight separate libraries. The on-entry policy was then slower in nine pairs, by 211.6 ms at the median. A session that uses one function and stops has a different optimum from a session that activates every installed operation.

The reduced schedule did not produce a reliable improvement. It increased median paired restore cost by 22.4 ms with a range from −172.0 to +260.6 ms. Full process differences split evenly by sign. This is a negative result for a concrete proposal to specialize the plan from an earlier no-change profile. The default schedule remains appropriate for this particular workload. Another compiler or module could supply stronger evidence with the same protocol.

## When one closure survives

A program can keep an earlier function object alive after a new definition has replaced the binding in its package. For example, a caller may save `#'affine-norm` before editing a library. An optimizing compiler must uphold both obligations. A call through the name uses the new definition. Calling the saved object uses its old definition, even after a collection. A test that checks only the current answer could overlook an early release of executable memory.

Request `r10674` replaced all eight definitions and saved one old function. Calling the saved function at 1 and 2 returned 5. Calling its new binding returned 7. The test collected once with the old function reachable and again after removing its last reference. The table records bytes of linked libraries charged to the session at each point. This counter is independent of the host's resident set.

| Architecture and policy | All eight, bytes | One old closure, bytes | None |
|---|---:|---:|---:|
| x86-64 grouped | 56,104 | 56,104 | 0 |
| x86-64 separate | 118,400 | 13,776 | 0 |
| AArch64 grouped | 69,616 | 69,616 | 0 |
| AArch64 separate | 540,608 | 67,576 | 0 |

With all functions live, one grouped library is smaller on both architectures. With a single old function alive, grouping retains an additional 42,328 bytes on x86-64 and 2,040 bytes on AArch64. The absolute differences depend on the target's library layout. The release rule is the same. A library can disappear only after all the exported code in it becomes unreachable. Both policies reached zero.

The fault injection in request `r10575` tested the sensitivity of the release assertions. Deliberately breaking the release path caused a Common Lisp test to observe zero closes where it expected one. A Run test independently found one outstanding executable mapping where it expected zero. These checks observe two distinct boundaries. The language runtime can call close at the right time while a lower layer still holds the resource. The explicit count of live mappings detects that second error. After restoring the implementation, checkpoint `r10677` passed all 390 items, including 869 Common Lisp tests and 27 Run tests per architecture and checks setting.

## Choosing a policy for a new application

Start with a trace of initial installation, first use, repeated calls and an edit. Count how many of the installed definitions run between startup and the end of that trace. Repeat this count across users of the application. If the same subset recurs, it is a useful input to the admission predicate. For the admitted programs, identify which old definitions tend to remain live together. A group key should represent that observed lifetime, subject to the requirement that its members are available at the same installation boundary.

For a process which answers a single request, the time through that request usually determines the choice. For a long-running service, a simple accounting equation gives the first estimate for one workload.

```text
total time = restoration + preparation on first use
           + number of later calls × average later call time
           + time spent editing and collecting
```

Every term must refer to the same execution schedule. If deferred preparation is already included in measured first-use latency, adding a second linker cost counts it twice. A later call may switch to the VM after an edit. Record a separate interval in that case. Memory also needs a separate measurement at the point of maximum overlap between live old and new definitions.

The experiment supports explicit grouped restoration for applications that will use and retire the selected code together. It also supports entry selection for an application with a large saved image and a small working set. It gives no evidence that batching a library improves arithmetic throughput, or that dropping a pass solely because it left one workload unchanged is a reliable optimization. The ordinary VM remains the simplest starting policy when the lifetime of the process is unknown.

## Reading and reproducing the implementation

The following files describe the production path in call order.

- `apps/common-lisp/src/world/backend.ts` defines the installation and entry policies and the optional group compilation contract.
- `apps/common-lisp/src/world/machine.ts` installs verified pools and ties the linked handles to the lifetime of their language owners.
- `apps/common-lisp/src/world/native.ts` supplies the concrete compiler and prepares a group through `compileGroup`. `world/native-mid.ts` lowers the selected graphs to Mid.
- `packages/run/src/window.ts` partitions the exports, checks the selected local range and owns final release of the shared image.

The working material is under `ttmp/2026/12/16/CTK-CL-PERF-03--compiler-throughput-and-native-compilation-units`. Read `scripts/04-worker.mjs` alongside `scripts/04-drive.py` to distinguish the process under measurement from the driver reproducing the expected answers. Read `scripts/06-last.mjs` to see the saved object remain callable. The two complete raw rotations are stored in `sources/perf03-install.jsonl` and `sources/perf03-repeat.jsonl`. From the repository root, the following command validates the rows and reproduces the combined table without invoking a compiler.

```sh
ticket=ttmp/2026/12/16/CTK-CL-PERF-03--compiler-throughput-and-native-compilation-units
python3 -B "$ticket/scripts/07-combine.py"
```

The table includes the observed ranges and the signs of the paired differences. The raw records keep instrumented replay and profiling separate from ordinary time measurements. Keeping these records makes it possible to add a new grouping rule and ask which cost it actually changes.
