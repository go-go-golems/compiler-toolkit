---
Title: Choosing and measuring the native preparation unit
Ticket: CTK-CL-PERF-03
Status: active
Topics:
    - frontend
    - backend
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/backend.ts
      Note: Installation policy and selector evaluation
    - Path: repo://packages/run/src/window.ts
      Note: Window partition and shared resource lifetime
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-03--compiler-throughput-and-native-compilation-units/scripts/04-drive.py
      Note: Independent checks and rotation
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-03--compiler-throughput-and-native-compilation-units/scripts/04-worker.mjs
      Note: Producer and consuming process
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-03--compiler-throughput-and-native-compilation-units/scripts/05-summary.py
      Note: Paired interpretation
ExternalSources: []
Summary: Comparing grouped restoration with separate, deferred and VM deployment on one verified application.
LastUpdated: 2026-12-16T11:17:54.708141883-05:00
WhatFor: Explain the measured resource and lifetime tradeoff.
WhenToUse: Before choosing how to prepare native code for a saved application.
---

# Choosing and measuring the native preparation unit

A saved Common Lisp application stores checked definitions, closures and literal pools. An individual pool is a useful lifetime boundary. When an old definition has no surviving closures its code may be released. Compiling one library per pool, however, pays to assemble, link and open each library separately. We can ask a precise experimental question. Given exactly the same definitions in a receiving world, what changes when the receiving compiler prepares one library for a set of pools?

The workload in this experiment uses the [same arithmetic source](../../CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/scripts/03-workload.lisp) as the previous release study. Eight arithmetic functions share an application file. The image also contains the standard library and an unrelated function from another file. An explicit policy accepts only the application. This leaves other definitions available to the bytecode machine. Older ASDF experiments motivate this choice. A saved system can use only a small part of its installed code on the first request. Those earlier numbers describe a different system and are not inputs to the paired differences here.

## Which part of a program can be grouped?

Consider two independent source files, one of which computes an initial value using a function in the other.

```lisp
(defun prior (x) (+ 10 x))
(defparameter *saved* (prior 32))
(defun prior (x) (+ 20 x))
(values *saved* (prior 32))
```

The correct result is the packet `(42 52)`. Delaying the first definition's publication until a batch of source forms finishes changes the initial value. An image whose startup protocol reconstructed the three definitions already contains the correct value of `*saved*`. Recompiling code for its live functions requires no initializer replay.

The compiler consequently uses a boundary at which the pool registry is complete. `Machine.installPools` registers the verified image data and reconstructs the receiving world's closure lookup before any grouped links. For ordinary source and compiled-file loading, `Machine.run` still installs a form and runs its initializer in order.

```ts
import { native, onEntry, onInstall, restore } from '@go-go-golems/ctk-common-lisp'
import { nativeWindow } from '@go-go-golems/ctk-run/window'

const application = unit => unit.file === 'application.lisp'
const separate = onInstall(native(nativeWindow)).when(application)
const together = onInstall(native(nativeWindow))
  .when(application)
  .groupBy(unit => unit.file)
const deferred = onEntry(native(nativeWindow))
  .when(entry => entry.id !== 0 && application(entry))

const choices = together.describe()
const app = restore(bytes, s => s.use(together))
try {
  const result = app.start(app.world.heap.integer(256n))
} finally {
  app.close()
}
```

`describe()` reads the policy settings without invoking either selector. Each installation captures the selected predicate and grouping key. The group ordering follows the first accepted member. A later plan edit by a callback cannot change the decision procedure in progress. The input for selection is a copy of the initializer span. A group spans only a single image and a single deployment. An ordinary source initializer never has to wait for members of another file.

## One module and several lifetime owners

Grouping should not turn the whole program into one Lisp activation. Each checked pool has its own constants, function indices, program counter table, capture descriptors and register-to-Lisp transfer maps. For each pool the native compiler derives the existing proof graph through `verified`, where site maps and guarded loop dependencies are checked. The common lowering then declares the group's functions in one dense export space.

```text
       A0 A1           B0 B1 B2             C0
         |                 |                 |
       verified         verified          verified
          \                |                /
           export A0 A1 B0 B1 B2 C0 in one module
                   0  1  2  3  4  5
                          |
             Mid plan and target verification
                          |
                     one library
             /            |              \
       A ids 0,1      B ids 0,1,2        C id 0
       base 0         base 2             base 5
```

The entry at local id 1 of program B runs global export 3. A request to invoke id 3 in program B must stop before translation. Without a local bound check, base 2 plus index 3 would select export 5, a valid member of C. The hardware memory check on the resulting call would only know C's frame width. Therefore the partition wrapper checks its own index before invoking the existing trusted receiver. The native bridge independently checks the actual backing array's shape and byte length on every call.

The grouped emitter preserves lexical and arithmetic guard identities within each program. An entry that guards a named helper still resolves the receiving binding and checks the complete operator dependencies. Every program keeps its own scratch allocation. A program whose code has been replaced may survive in a closure. The tests retain that closure while changing its named callee and observe the new callee through the old caller.

```text
publish a group of k executable ranges
    charge one library and its full size
    create k spans referring to its shared receiver
on collection of one member
    close the corresponding span once
    release accounting for the library when its last owner leaves
on invocation of another member
    require the member's handle to be open
    check its local id and translate by the assigned base
    invoke the checked image with the member's private storage
```

Run owns the shared handle. The machine owns the counters reported by `Session.describe().native`. The handle's methods avoid closing over compilation inputs so that a surviving member does not retain sibling graphs. The constructor releases completed groups if a later group raises while preparing its target. Explicit release semantics also allow a test to distinguish dropping references from closing the mapped image.

## Experimental design

The [controller](../scripts/04-drive.py) creates a fresh source producer for each rotation. It runs the Lisp reader and compiler, serializes a compiled file, decodes and installs it, adds the unrelated definition and saves the world. Each consumer is a fresh Node process reading that same image. The controller checks SHA-256 before and after each process. Matching the digest within a rotation avoids dependence on implementation-specific bytes across rotations.

| Variant | Installation | First use | Optimizer |
|---|---|---|---|
| VM | No native links | Bytecode | No native plan |
| Separate | Each application pool | Native | Standard Mid |
| Group | All application pools together | Native | Standard Mid |
| Entry | No native links | Activate on the first accepted call | Standard Mid |
| Lean | One group | Native | Edited Mid |

Each variant occupies each order position exactly once. The paired contrast is computed within an order before taking medians. `group − separate` isolates grouping with selection held constant. `lean − group` isolates the optional schedule edit. `entry − group` also changes when preparation is paid. A VM variant provides an end-to-end control.

1. The [consumer](../scripts/04-worker.mjs) calls INLINE-BATCH first, exercises the remaining loops and confirms the unrelated definition still works. SIMPLEX is nested, STORE has a visible effect, and PROMOTE leaves the fixnum interval. The controller verifies every answer by direct enumeration.
2. It executes a fixed 32 calls of each of INLINE-BATCH and NUMERIC-BATCH at n = 256. Both previous VM calibration batches used 32 calls. This keeps work constant across deployments. Small native batch times should be interpreted as costs for this short mixed trace, with startup and early optimization effects remaining visible.
3. It explicitly retains AFFINE-NORM, replaces the name with a constant function, and forces collection. The named numeric caller must now yield 21 at n = 3, while the old function on arguments 1 and 2 yields 5.
4. It releases the saved function, collects again and accounts for the library at partial release. Replacing the remaining definitions and collecting must return live library bytes to zero.
5. Every worker closes its session and checks release accounting. A separate profile process collects pass observations, preserving ordinary timings for comparison.

The edited plan disables five optional loop transforms whose 17 visits apiece in the historical combined profile reported zero changes. These are LICM, idiom detection, scalar promotion, unswitching and strength reduction. In a separate replay worker the backend supplies pre-pass Mid. `mid.replay(program.ir)` runs the normal plan and then the edited suffix over the same prefix. The worker checks that the prefix was reused exactly once and every disabled step was skipped. Both outputs undergo SSA and Mid verification. The actual replayed edited module executes through the same native linker and receives the same complete application checks. A separate cold process independently measures the edited schedule without reusing work.

The [offline reducer](../scripts/05-summary.py) checks order, source digest, image pairing, tool identity and answers before calculating differences. It keeps exclusive time separate from nested totals. A speed claim must use the ordinary process rows. Profile stages help assign a mechanism but alter the measured execution.

## Reproduction

Start with the exact implementation, compiler flags and workload from the tested revision. New equivalent source code can produce a different registration order and different queue costs. Retain new receipts under a distinct label. All paths in this procedure are relative to the repository root. The commands use the standard Gate client on its configured network. The [private network route](../../../14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/01-usage.md) supplies the same client over the approved private network.

```sh
ticket=ttmp/2026/12/16/CTK-CL-PERF-03--compiler-throughput-and-native-compilation-units
npm run -s gate -- link "$ticket/gate"
npm run -s gate -- test --base 9b64a50 --suites cl/install-policies,cl/installation-trace
OUT="$ticket/sources" tools/bench/uu.sh perf03-repeat
python3 "$ticket/scripts/05-summary.py" "$ticket/sources/perf03-repeat.jsonl"
npm run -s gate -- unlink 51-measure.local.ts
npm run -s gate -- unlink 50-policy.local.ts
```

Use a clean configuration free of another timing override. The ticket contains [the suite declaration](../gate/50-policy.ts) and [the timing input declaration](../gate/51-measure.ts). The route included in the diary uses the same timing request and result transfer.

The verifier and caller obligations can be challenged independently. Request [r10575](../sources/01-planted-detail.txt) forced the last owner to skip closing. It left one executable mapping instead of zero, and the failed-installation cleanup observed zero closes instead of one. After restoring the predicate, [r10613](../sources/03-focused.txt) passed 392 items across the two architectures, including the Common Lisp and Run workspaces and their typechecks. [r10649](../sources/04-trace.txt) then exercised the fresh-process path with the complete answer checks on x86-64 and AArch64. Both [uu](../sources/04-x64.txt) and [bling](../sources/04-arm64.txt) verified the replayed program and each recorded sixteen ordinary visits with no changes for each of the five edited slots. The selected group has sixteen Mid functions because a Lisp DEFUN carries an initializer and a function body.

## The cost of preparing the source

[The first rotation set](../sources/perf03-summary.tsv) describes a workload with an arithmetic helper and an unrelated VM function. A fresh Session's bootstrap inside the producer took 212.4 ms at the median. The scalar source compiled in 16.3 ms. Encoding the 24,576-byte compiled file cost another 3.83 ms. Decoding and loading took 21.1 ms, and saving the roughly 347,000-byte image took 39.4 ms. The image carries substantially more state than the file. In particular, a save includes the reachable library and application definitions and the world needed by host bindings.

The separate profile of bootstrap observed 37 reader visits, 39 resolution stages and 39 bytecode verifications. Reading accounted for 53.1 ms of exclusive time and resolution another 31.8 ms. During compilation of the scalar file, resolution used 9.63 ms over nine visits. The receiving program still reconstructs and verifies bytecode for the saved graph. In this case it visited the bytecode verifier forty times at restore, including the library. These profile events describe the particular compiler architecture. The fresh-process wall cost also contains Node startup and module import, which precede creation of the Session and are outside the measured bootstrap interval.

## Which work grouping removes

The individual and grouped compilers selected exactly the same eight programs. The linked image files occupied 118,400 bytes under separate compilation and 56,104 bytes as a group. That removes 62,296 bytes, or about 52.6 percent of the individual library bytes. These are file sizes. They do not imply a similar reduction in process memory.

| Instrumented operation, first profile | Separate visits | Separate self ms | Grouped visits | Grouped self ms |
|---|---:|---:|---:|---:|
| Allocate and emit | 8 | 229.06 | 1 | 215.34 |
| External assembly and link | 8 | 109.02 | 1 | 22.40 |
| Build process loader | 1 | 82.21 | 1 | 90.64 |
| Open checked image | 8 | 1.04 | 1 | 0.11 |

Each function still needs selection, register allocation and instructions. Grouping removes repeated assembler and linker invocations. The first loader build remains an independent fixed cost. The grouped profile also recorded 64 Mid and 96 SSA verifier visits, 61.35 and 52.71 ms of self time respectively. A verifier reporting zero changes is useful information about the meaning of that event. It supplies no reason to remove the verification obligations.

The appropriate place for a persistent product in PERF-06 is after the checked group has been constructed, with a stable ordering of members and their local frame widths. A receiver must validate identities and reconstruct the correspondence between program-local ids and export ranges. A digest over an unordered set of member names loses exactly the association that protects one pool from invoking a neighbor's function. A product with a live word embedded in the generated code also needs explicit relocation or a fresh compilation. A stored library cannot restore a machine's live substitution checks by itself.

## Timed results

Requests [r10652](../sources/05-time.txt) and [r10661](../sources/06-time.txt) used Node v24.18.0 on uu's x86-64 CPU 11 at revision label `4622c43+`. Each request included five producer processes, twenty-five consumers and five separate profile processes. Read the [first measurements](../sources/perf03-install.jsonl), [repeat](../sources/perf03-repeat.jsonl) and [combined comparison](../sources/perf03-combined.tsv). The analyzer [07-combine.py](../scripts/07-combine.py) audits both complete rotations before pairing by order within each run.

[First host state](../sources/perf03-install.state.txt) reports 7–19.8 percent activity on other processors in the selected cache group despite the scheduler reservation. The [second state](../sources/perf03-repeat.state.txt) reports 1.2–7.3 percent. The clocks at the boundaries were 3796 to 3764 MHz and 3795 to 3794 MHz. Variation between trial sets is substantial, so use the within-order differences and report both sets. The first trial used 69 seconds inside the timing harness, the second 60 seconds.

| Median from ten ordinary workers per policy | VM | Separate | Group | Entry | Lean |
|---|---:|---:|---:|---:|---:|
| Restore, ms | 181.4 | 1260.6 | 1105.7 | 185.3 | 1142.0 |
| Restore through first response, ms | 212.9 | 1262.0 | 1107.5 | 481.6 | 1143.8 |
| Through first use of all operations, ms | 634.2 | 1318.3 | 1163.4 | 1406.9 | 1203.6 |
| Mixed batch, µs per call | 4595.4 | 32.70 | 33.25 | 63.31 | 33.34 |
| Full consumer process, ms | 1667.6 | 2090.0 | 1921.6 | 2172.4 | 1971.8 |
| Peak resident memory, MiB | 144.9 | 200.4 | 200.3 | 202.5 | 200.2 |

For the same selected programs, grouped restore saved 104.0 ms at the median of the ten paired differences. Nine pairs improved, ranging from 416.2 ms saved to 13.4 ms lost. The first trial's median gain was 269.6 ms, the [repeat's](../sources/perf03-repeat-summary.tsv) 93.8 ms. The difference of two column medians need not equal the median of the individual differences. In both profiles, grouping replaced eight assembler jobs with one. Batch throughput improved in five pairs and fell in five. Peak resident memory changed by a paired median of −0.98 MiB, with differences spanning −5.30 to +2.33 MiB. There is no basis here to attribute a material whole-process memory reduction to grouping.

Entry selection improved time through the first response over grouping by 615.6 ms at the paired median, with gains in all ten pairs. By first use of all operations it had to prepare eight libraries. At this point the deferred policy took 211.6 ms longer in the median pair and lost in nine pairs. Entry selection changes when the process compiles, and may avoid that cost for an unused definition. The payment pattern of this trace differs from the ASDF case where the application never enters most installed pools.

The five omitted transforms made no changes in the replayed module. Their removal did not establish a cold compilation benefit. Lean restore was slower in six pairs, with a paired median increase of 22.4 ms and differences spanning −172.0 to +260.6 ms. Full process differences split evenly by sign. This is a useful negative result. Keep the standard schedule unless a different workload supplies stronger evidence. Verifier and mandatory target preparation remained unchanged.

The grouped program was faster than the VM on the short mixed batch in every pair. Both helpers and inline functions used one native invocation per batch operation. The trace includes bootstrap, first use and editing, so the complete consumer nevertheless favored the VM in nine pairs. Grouped peak resident memory exceeded the VM in every pair, by 55.7 MiB at the median. This leaves a separate case for reducing host startup and native preparation.

## When one closure survives

After replacing the helper and releasing the saved old function, separate compilation retained 104,624 library bytes on x86-64 while the group still retained its initial 56,104. The answer changes if the application releases seven programs while retaining one. The [last-owner study](../scripts/06-last.mjs) redefined all eight functions, kept only the old AFFINE-NORM, collected, called it and checked the current named binding independently. The old closure returned 5 for arguments 1 and 2. The new function returned 7. Final release returned the live linked byte count to zero. [Both jobs passed](../sources/07-final-owner.txt).

| Architecture and policy | All eight, bytes | One old closure, bytes | None |
|---|---:|---:|---:|
| [x86-64](../sources/07-x64.txt) grouped | 56,104 | 56,104 | 0 |
| x86-64 separate | 118,400 | 13,776 | 0 |
| [AArch64](../sources/07-arm64.txt) grouped | 69,616 | 69,616 | 0 |
| AArch64 separate | 540,608 | 67,576 | 0 |

The result is an ownership tradeoff. Use grouped installation for restored modules that are likely to execute and retire together. Use individual preparation when an application holds isolated old definitions. Retain the VM for short deployments without measured payback. A long-running deployment can favor native execution if the selected operations spend enough time in the generated path. This experiment adds an explicit deployment choice and leaves the existing default unchanged.
