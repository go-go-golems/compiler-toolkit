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
RelatedFiles: []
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
