---
Title: Reviewing object layouts and library boundaries across compiler clients
Ticket: CTK-CL-RET4
Status: active
Topics:
    - frontend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/class-forms.ts
      Note: Shared grammar and declarations
    - Path: repo://apps/common-lisp/src/world/class-layouts.ts
      Note: Effective slots and historic layouts
    - Path: repo://apps/common-lisp/src/world/condition-classes.ts
      Note: Per-condition slots
    - Path: repo://apps/common-lisp/src/world/generic-cache.ts
      Note: Selection validity and tracing
    - Path: repo://apps/common-lisp/src/world/heap.ts
      Note: Stable handle and strong ranges
    - Path: repo://apps/common-lisp/src/world/nominal-types.ts
      Note: Class precedence and revision
    - Path: repo://apps/common-lisp/test/heap.test.ts
      Note: Reachability fixture
    - Path: repo://apps/js/src/maps.ts
      Note: Alias and invalidation counterexample
    - Path: repo://apps/scheme/src/heap.ts
      Note: Copying and forwarding
    - Path: repo://apps/scheme/test/heap.test.ts
      Note: Collector stress workloads
    - Path: repo://packages/mid/src/trace.ts
      Note: Existing shared trace range
    - Path: repo://ttmp/2026/12/15/CTK-CL-015--common-lisp-object-system-and-generic-dispatch/analysis/01-ctk-and-sbcl-compiler-and-program-benchmark-report.md
      Note: Execution cost evidence
ExternalSources: []
Summary: Compare record layout costs, identity across updates, dispatch dependencies and root retention in Common Lisp and Scheme.
LastUpdated: 2026-12-15T10:05:11.822504514-05:00
WhatFor: Prepare a reviewed design for the Common Lisp implementation roadmap.
WhenToUse: Before starting implementation, recheck the proposed interfaces against the preceding tickets.
---

# Reviewing object layouts and library boundaries across compiler clients

## What this review must decide

A Lisp condition can outlive the handler that received it. A method can still be executing after another call changes its generic function. An older instance can be reachable only through a displaced vector. Each case requires the runtime to answer two separate questions. Which object does this reference denote? Which description of the object's fields and behavior applies at this instant?

CTK-CL-RET4 follows the [class implementation](../../CTK-CL-015--common-lisp-object-system-and-generic-dispatch/design-doc/01-implementing-classes-generic-functions-and-method-combination.md). The review must deliver a tested answer to each question below.

- Can ordinary instances and condition objects use one description of effective slots, including the distinction between an unbound slot and a slot holding NIL?
- How much do the description and the dispatch plan cost to build, retain, update and use?
- Does the Scheme compiler require the same storage operation? What can both clients verify using the same evidence?
- Which implementations or caches can we remove?

This implementation guide uses `235f3ad`, the close of CL-015. It replaces the original estimates from `aa14f52`. The previous checkpoint exercised 632 tests per check mode on each architecture. The extended replay exercised 79 items. Start with [the object study](../../CTK-CL-015--common-lisp-object-system-and-generic-dispatch/analysis/01-ctk-and-sbcl-compiler-and-program-benchmark-report.md) and [the running conformance ledger](../../CTK-CL-015--common-lisp-object-system-and-generic-dispatch/sources/42-coverage.tsv). The three experiments below ask independent questions. A negative result in one does not prevent the others.

### Supported domain

Study reachable graphs of values constructed by the live Common Lisp session, including standard objects, conditions, DEFSTRUCT objects, arrays, hash tables, streams and closures supplied by CL-013 through CL-015. Include multiple worlds, aliasing within a world, collection during a callback, legal class changes and method replacement. For Scheme use its existing tagged pairs, vectors, closures, cells and weakly interned spellings. Match graph operations and observations where the two languages agree. Neither language has to accept the other's data format. Native stack publication belongs to RET5.

## How a reference survives collection

A root is a reference that can be read after collection even though it lives outside the collected objects. A strong field is a field whose target must survive whenever the enclosing object survives. Start with roots and repeatedly follow strong fields until no more identities are found. This determines liveness. Relocating live objects is a separate operation.

```text
Common Lisp, apps/common-lisp/src/world/heap.ts

 registered roots + fields of a pending allocation
            |
          Word ----> table entry ----> arena offset ----> fields
                         |                                  |
                  update offset on slide              mark each handle

Scheme, apps/scheme/src/heap.ts

 fixed cells + published caller roots
            |
        tagged address ----> header and payload ----> strong fields
             ^                                           |
             +----- store the forwarded addresses -------+
```

Common Lisp uses a stable Word for the lifetime of the object. `Heap.compact` updates offsets while sliding objects. A TypeScript map containing a Word does not register it with the heap. `heap.scope(keep => ...)` protects temporary words across allocation. `heap.roots(source)` registers longer lived values and returns the release function. Every live external table needs an owner and an end to its registration.

A minimal ownership test for one previously constructed value uses the existing host API. Ensure there are no other owners if testing reclamation.

```ts
const release = heap.roots(() => [value])
const held = heap.collect()
release()
const dropped = heap.collect()
```

Compare `held.objects` with `dropped.objects` and check identity while the root is registered. `heap.describe()` alone reads the counters without forcing a collection. When a scanner visits a strong field it still decodes the tag. An immediate integer in that field has no children.

Scheme emits the collector itself as Mid. `heapRuntime` copies an object once and installs a forwarding address before scanning its children. This ordering preserves cycles. `packages/mid/src/trace.ts` already implements `emitTraceRange` for aligned memory32 ranges, with a callback that emits forwarding and a store of the updated value. Calling this builder from a host-side mark loop would require changing the runtime architecture.

### First experiment, translate three layouts

I traced the existing allocation and scanning expressions by hand. The table gives offsets from the first payload word. Each implementation uses eight-byte words and one header word for these examples. Counts exclude host-side tables.

| Object with the stated payload | Common Lisp `layouts` and `compact` | Scheme `lower.ts`, `vectors.ts` and `heap.ts` |
|---|---|---|
| Pair | 3 words total, scan payload from word 0 | 24 bytes total, `FIELDS` starts at byte 0 |
| Closure with two captures | 4 words total, skip code at word 0 | 32 bytes total, `INDEXED` skips 8 bytes |
| Vector of two references | 3 words total, length in the table, scan both words | 32 bytes total, skip first payload word containing length |

The first two translate directly. The vector does not. A request to scan all three Scheme vector payload words as references would include metadata. A rule to skip word zero in both collectors would omit the first Lisp element. The negative cases differ further. A Lisp weak reference clears a dead target after marking. Scheme `TEXT` reconstructs an intern chain when a spelling survives. A single boolean indicating an untraced payload cannot describe both actions.

The simplest common description is a start index and field count for **strong edges**. Both runtimes already calculate these locally. The most useful first reuse experiment is a common set of graph observations. Avoid adding a general heap API merely to convert word indices to byte offsets.

## Experiment A. A shared reachability fixture

Start with `apps/common-lisp/test/heap.test.ts`, “all directed graphs on three vertices”. Three vertices are enough for a path through a distinct intermediate vertex. Each of nine possible directed edges is either present or absent. Each vertex can also be a root. This gives `2^9 × 2^3 = 4096` cases, including self-loops, no roots and disconnected cycles. A shortest path needs at most two edges.

```text
for each graph and root subset:
    expected = expand(expand(roots))     # expansion includes its input
    create three vectors with three initially empty elements
    for each edge i -> j:
        put the same object j at element j of vector i
    keep only the selected roots across collection
    traverse from retained roots, recording each vertex once
    compare reached vertices, repeated references and cycles
```

For example, choose index zero as the only root and edges `0 → 2`, `2 → 0` and `1 → 1`. With bit zero on the right, `001` expands to `101` and stays there. The first two vertices on the cycle must refer back to the same root, while the self-cycle at index one is unreachable.

Give vertices observable identities by their root or destination index. If two paths reach the same index, they must arrive at identical objects. If they reach distinct indices, the objects must be distinct. Use `EQ` and `eq?` within their own languages. The runner compares masks and equality results across clients. It never transports a pointer between heaps.

For Lisp retain the existing precise check of object counts after `Heap.collect()`. For Scheme compile a parameterized fixture once where practical. Use the caller suspension and bounded heap examples in `apps/scheme/test/heap.test.ts`. Construct the graph in a function that returns only the selected roots, leave that frame, then enter a helper that polls under stress. The existing test reads `__collections` after `main`. For this experiment record it immediately before and after the helper via ticket instrumentation. Require an increase within that interval. A previous collection during graph construction proves nothing about survival after the frame is gone. Distinguish observational reachability from reclamation. A traversal from the roots cannot detect leaked unreachable objects. Repeat an unreachable cycle workload under a heap budget below total allocation but above the measured live set and check `__reclaimed`. Report `__copied` as bytes copied at the last collection. An extra collection can change that number.

Keep the generator in the ticket's `scripts/` first. The simplest alternative is to copy the three lines of mask arithmetic into each suite. Promote a fixture into shared test support only if both clients actually consume the same evolving cases and expected observations. Keep stress controls and heap-specific assertions in the applications. Include the existing Scheme weak spelling test and the Lisp raw integer limb that resembles a handle as independent controls.

## Experiment B. Effective slots and the cost of sharing

An effective slot combines the declarations of one name along the class precedence order. Its description states where the value lives, which instance arguments supply it and which default expression and constraints apply. A local slot belongs to one instance. A shared slot belongs to a defining class. Reading a shared slot through two subclasses must observe the same cell when both inherit it unchanged.

`ConditionClasses.make` in `apps/common-lisp/src/world/condition-classes.ts` gathers inherited declarations, evaluates defaults through `Machine.call` and writes `[type, name, value, ...]` for local slots. `NominalTypes.define` and `NominalTypes.precedence` in `nominal-types.ts` maintain nominal relationships. Since CL-015, `Layouts.allocate` in `class-layouts.ts` creates a standard record containing a private tag, a class identity, a layout owner and a local vector. `Classes.ensure` walks the owner chain to bring an instance up to date. `object-protocol.ts` delegates condition and structure operations through `recordSlots`. `class-forms.ts` already owns both declaration syntaxes, the grouped fields and their lexical initializers.

For `n` local slots a condition has `2 + 2n` arena words, including its header. A standard record plus its vector costs `6 + n`. The crossover is four slots at ten words. Converting a one-slot condition to a standard instance would add three words and one allocation. A record with an inline type and values costs `2 + n`, or `3 + n` with its own descriptor identity. Include the lifetime of shared metadata when measuring either candidate. Conditions can be short lived. The common operation to test first is computation of effective fields, followed by independent measurement of the concrete storage they address.

```text
class identity ---> current description ----> name to local index or shared cell
     ^                       |
     |                  initializers and constraints
 instance ---> creation description
     |
     +-------> local vector, including explicit unbound entries
```

Prototype the smallest shared operation inside the Lisp runtime. Resolve a slot using an effective description and actual instance storage. Keep signaling, reporting, legal update rules and method invocation with their respective owners. The following notation describes the two alternatives for a location. The implementation should reuse the existing `Slot['shared']` cell, even when its value is absent.

```ts
type Location = { local: number } | { shared: NonNullable<Slot['shared']> }
function locate(layout: Layout, slot: Word): Location | undefined
function readSlot(instance: Word, slot: Word): Word
```

`locate` is passive. It can be used by a debugger to display an offset without running an initializer. An ordinary read must first obtain current storage. If updating an obsolete instance can invoke Lisp, root the instance and all required old values, apply the update protocol, then obtain the actual description again. Resolve the location after that callback. A missing location, a present unbound marker and NIL have different meanings. Use the actual slot protocol to process them. Test callback reentry and migration across more than one revision.

Compare two commits holding initialization behavior constant. First measure per-object names. Then try a shared immutable description with offsets and run the same cases. If tiny conditions regress, consider sharing effective declarations while leaving values inline. A structure declared with list or vector storage must still satisfy its [library representation](../../CTK-CL-014D--common-lisp-standard-library-and-bootstrap/design-doc/01-building-a-common-lisp-library-in-the-language-it-serves.md). A displaced string must still follow its base after adjustment. Neither needs ordinary object migration merely to participate in type tests.

## Experiment C. Dispatch while definitions change

A dispatch plan records the applicable methods and their order so a later call can skip searching. Removing a plan from the cache stops new calls from finding it. An active call can still need the old plan to invoke its next method.

Measure direct search against the CL-015 guarded plan on fresh sessions. Include a homogeneous receiver, alternating subclasses, repeated edits and an independent holdout combining a type change with a reentrant callback. Use an EQL specializer for `:RAW` and a fallback for other symbols. `:RAW` and `:OTHER` have the same class. Alternating them detects a cache that records only classes.

1. Install an around method which logs entry, calls the next method, and returns both values. Record the order of before, primary and after methods.
2. Warm the dispatch site, then replace a method between completed calls. Repeat with a superclass layout change and a still-live old instance. Compare all values, side effects and shared slot contents with direct search.
3. Hold an active plan live across collection during a callback. Check its captured arguments and lexical continuation. After completing the call and removing the last reference, measure whether the old plan and method captures are collectible.
4. Check a second world defining the same printed names. Record invalidations, direct method comparisons, cache hits, misses and retained entries by workload.

The current world generation is the baseline. A dependency index may help when unrelated edits invalidate hot sites. Require a trace demonstrating that loss before adding the index. Compare with `apps/js/src/maps.ts`, where field facts depend on object identity, offset and representation, and an unknown call can discard facts. That pass reasons about compiler paths and aliasing. Lisp dispatch guards evaluate current runtime identities, applicable EQL tests and definition revisions. The useful common question is which effect invalidates a previous observation. A shared cache implementation would require a second client with the same answer.

## Qualification and delivery

Write a row for each case with `revision, client, fixture, policy, phase, outcome, allocations, liveWords, copiedBytes, invalidations, elapsed`. Leave unavailable columns empty and state units. Lisp moved words and Scheme copied bytes describe different operations. Neither includes all host allocations. Treat semantic mismatches and stale roots as blockers. Where a cache improves warm calls and increases live memory, measure its footprint during repeated edits and after release. Prefer direct search if growth persists with a fixed set of live definitions or warm gains fall within run variation.

Use the [earlier storage study](../../../14/CTK-CL-RET1--review-lisp-runtime-and-compiler-boundaries/sources/after.txt) to calibrate expectations. A direct FLET eliminated one allocation while moved words remained zero. Escaping FLET eliminated one allocation and movement fell from eleven words to nine against [the baseline](../../../14/CTK-CL-RET1--review-lisp-runtime-and-compiler-boundaries/sources/before.txt). Neither observation measures elapsed time.

- Save each driver under `scripts/` and Gate definitions under `gate/`. Record commit, case, compiler path, heap policy, root owners, observed values and counters in `sources/`. Measure allocation deltas separately from retained object counts after explicit collection. Record release of temporary callbacks, open streams, package entries and dispatch plans at their actual ownership boundaries.
- Run `npm run gate -- test --base <start>` in tmux. Follow `tools/gate/docs/playbook-feature-tests.md` for the ticket suite. Recheck existing condition, class, library and Scheme heap tests, the pinned ANSI selection and applicable Scheme conformance suites. Compare specified Lisp outcomes with the preceding SBCL fixtures. No comparison depends on emitted byte identity.
- Use `tools/bench/uu.sh LABEL …` for timing. Pair before and after with equal startup and warmup treatment. Publish raw repetitions and spread, separating definition, first access, steady dispatch, invalidation and collection. Keep stress timing separate from ordinary runs.
- Delete losing implementations. If a truly shared operation emerges, put it in the existing owning package with both callers and tests. Review any public API against `packages/toolkit/docs/api-design.md` and update its manual. Run the reached checkpoint on both hosts. Publish a decision table giving the evidence, surviving owner and removed paths for each experiment. Amend the roadmap with unresolved costs.

## Integration plan after CL-015

A useful way to read the implementation is to follow an identity from its constructor into the collector and back into user code. In `apps/common-lisp/src/world` start with `Heap.allocate` and `Heap.attach`, then `Layouts.build`, `ConditionClasses.register`, `Generics.dispatch`, `Dispatch.references` and `MethodCalls.token`. The identity visible in Lisp and the JavaScript metadata that helps interpret it have distinct lifetimes. Calling `attach(owner, edges, retire)` makes strong edges visible only while the owner is reachable. Registering a closure with `roots` keeps its returned values live independently of any heap owner. The latter needs an explicit release. The host's own reachability rules cannot substitute for either operation.

### Baseline and decision points

| Starting observation at `235f3ad` | Reproduction | Question for this review |
|---|---|---|
| 3,117 live words in the initialized library session, 1,964 before CLOS | CL-015 `sources/cl15-startup.csv` | Which costs are paid per definition, per initialized session and per object? |
| 9,728 additional words after 4,864 class edits, zero additional words after access and collection | CL-015 `sources/cl15-three-policies.csv`, edits | Can any retained intermediate state be discarded without losing a required update? |
| 13,310 hits in 13,312 alternating calls, no hits during the edit workload | Same file, alternating and edits | Do completely unrelated edits also throw out a hot selection? |
| A one-entry cache loses on alternation. Two slots save repeated compilation of addition combinations | CL-015 `scripts/06-dispatch.mjs` | Can validity checks remain cheap on the common path? |
| 42 specified slot transitions, 41 agreements with local SBCL | CL-015 `scripts/11-records.tsv` | Does access still preserve unbound shared storage, removed values and callback order? |
| A direct or checked Scheme compilation can expose collector statistics on its executable instance | `apps/scheme/test/heap.test.ts` | Can both collectors preserve every small directed object graph and prove a collection happened at the selected boundary? |

Carry out the experiments on the same starting compiler revision. Keep the measured Lisp definitions stable between versions. If an experiment needs an instrumented compiler, limit that instrumentation to observation and include the script in this ticket. Do not use an instrumented variant to demonstrate an application speedup. Use Gate for assertions and the isolated timing queue for timing. Record source digest, compiler revision, iterations, order, CPU observations and engine. Use a calibration sample to choose work large enough that timing and protocol overhead are small compared with measured execution. Record the ratios per paired run. Where an effect changes sign, publish the range and retain the simpler implementation unless an independent benefit such as fewer retained edges is demonstrated.

### A. Two actual collectors, one set of observations

The existing CL test enumerates all graphs but validates only the CL heap. Start there. Each row in the fixture has three edge masks and a root mask. The expected closure is calculated independently by applying the adjacency relation twice. Include an independent test that changing an edge on the path to a third vertex changes the observation. A fixture which asserts only a population count cannot detect a collector that aliases two vertices.

A Scheme body should keep root selection distinct from construction. A helper constructs all three vectors, stores the directed edges and returns only its chosen roots. After the helper returns, force a transition through compiled code that performs a collection. Observe the number of collections at the boundaries. `compile` and `compileNanopass` in `apps/scheme/src/index.ts` both return an object with `instantiate`. `apps/scheme/src/host.ts` owns the observation callback. Check the simplest probe with one known cycle before scaling up. The callback's words and DataView describe references at that instant. Do not reuse an old address after relocation. If direct observation of a counter is missing within Scheme, expose the existing exported counter to the ticket fixture at two observation points. There is no need to add a production source-language primitive for profiling.

```ts
const app = compile(source, 'reachability.scm', undefined, { stress: true })
const vm = app.instantiate()
const result = vm.invoke('main', [])[0]
const count = vm.invoke('__collections', [])[0]
```

The example shows the minimal public operations. The experiment must additionally isolate collection between construction and observation. A successful invocation alone is insufficient. Report the number of tested graphs, the interval counts, repeated references, distinct reachable vertices and the independent reclamation test. On Scheme, run both direct and checked lowering if the generated fixture uses their shared source domain. On Lisp, independently inspect every outgoing edge after compaction. The fixture can remain in the ticket when only the experiment needs it. A framework-wide representation of a heap slot would conflate Scheme forwarding and CL stable handles.

### B. Build effective slot information once where legal

Two verified call paths now interpret the same declaration. `Layouts.build` computes effective declarations for a standard class once per revision. `ConditionClasses.make` groups direct declarations while constructing a condition. `ConditionClasses.read` searches the lineage for shared storage and then walks the record by pairs. `ConditionClasses.write` additionally checks each contributing type. `ConditionClasses.names` asks about the same set of names. A repeated type check, an additional inherited declaration or a callback during construction can expose mismatches between these paths.

Use a common pure operation that consumes ordered `Definition` values. The result needs a map from symbol identity to effective slot, a count of local slots and ordered defaults. Reuse the existing type of a direct slot and the existing definition grammar. A class declaration and a condition declaration supply the two real callers. Prefer a function to a builder for this computation since the inputs are already ordered and immutable for its duration. Keep the externally observable order of initializers. The class and condition protocols need separate entry methods because MAKE-INSTANCE is a generic call with specific initialization phases and MAKE-CONDITION can additionally check a compound type after initialization.

```text
derive(lineage):
    group declarations by name, visiting ancestors in precedence order
    for each first occurrence of a name:
        shared = cell on most specific declaration, if present
        location = shared or next unused inline index
        keys = ordered union of their :initarg declarations
        types = every declared type in precedence order
        init = first supplied initform
    for each :default-initargs pair:
        save the first supplied initializer for its key
    return fields, defaults and the number of local indices
```

Attach traced edges to their existing owner. A condition carrying only its type name must never be decoded with an offset from the wrong declaration. Include an old condition, an inherited field and a new definition with a changed local order. Determine at the recorded baseline which operations that condition supports. Preserve the observations within the supported domain. If the inline representation needs an immutable descriptor, measure the cost and root its name and initializer dependencies for exactly the needed lifetime. A lower-risk candidate is to retain name/value records, share the field calculation and cache only metadata whose validity is guaranteed. Compare these choices on one local slot, the four-slot crossover, a wider declaration and a zero-local condition. Include NIL, an unbound field, a lexical initializer with allocation, inherited shared state, writers, MAKE-INSTANCE on a condition class, ALLOCATE-INSTANCE, handler accessors, reports and release after the session closes. Retain a single production path per representation.

The existing use of `fields` and storage helpers should shrink. If the refactor only adds an extra translation layer, explain why the minimal local change is preferable and remove that layer. Preserve `Structures` and the standard class update protocol as owners of their distinct physical representations. Compare object counts before constructing the instances and after dropping every reference. Measure allocated and retained arena words separately. Shared descriptors can reduce arena traffic while increasing the size of host tables. Report entries and lifetimes where the runtime exposes them.

### C. Reconsider which class changes affect method selection

A hot generic can use a long combination that produces a new compiled lambda on each miss. The existing two-slot guard has a global revision. The edit test from CL-015 alternates parents of the actual receiver. This is a necessary invalidation. Add two controls, one changing only slot initializers of a class with unchanged direct ancestry and one changing ancestors of a class outside the receiver's order. Keep a control with no edits and preserve a change that reverses two parents inside the receiver's order. Also include creation, deletion and rebinding of names. Record comparisons, compiled-plan lifetimes and effects as well as wall time. The behavior of an obsolete slot and the applicability of a method are separate obligations.

```text
actual receiver R ----> ancestor A ----> superclass P
unrelated class U ----> ancestor B ----> superclass Q

replace P in A's direct order    reconsider the selection on R
replace Q in B's direct order    preserve R if its class facts remain valid
revise fields of R               still run the update protocol on access
replace a method on the generic  invalidate its method selection
```

First try using the existing tables in `NominalTypes`. A standard class holds an explicit vector of parent identities. If the same identity with the same binding is redefined, the previous and proposed direct edges can be compared at publication. The existing order cache can identify entries containing a changed ancestor. A new name binding or a change to nominal ancestry can affect classes that previously resolved through a missing name. In those cases the conservative invalidation remains useful. Avoid retaining obsolete heap handles by introducing a reverse index of every class or every method. If no relevant improvement is demonstrated, keep the old validity check and publish the counterexample.

A guarded selection must stay cheap to test on an uninterrupted sequence of calls. When a class revision changes, a cached, already computed precedence list can act as evidence for that receiver. Any comparison run from `Dispatch.references` must be passive and allocation-free with respect to the Lisp heap. It must never finalize a forward reference, call Lisp or recompute a precedence list while marking. `Dispatch.describe` must count only valid entries and must not change the lookup counters. An old key should never keep an unrelated object or class alive. Verify both removal and actual collection, including an old invocation saved across the edit.

The covered public API remains the one introduced at the close of CL-015. Dispatch editing is immediate. The callback passed to `doc` runs only when help is requested. Evidence returned by `describe` is detached from the counters. A user-defined method may reenter the same session while an outer invocation holds an older selection.

```ts
const session = new Session()
try {
  session.evaluate(source, 'measure.lisp')
  const policy = session.dispatch()
  policy.policy('two').doc(({ params }) => ({ summary: params.mode }))
  const inspection = { counts: policy.describe(), help: policy.help() }
  session.evaluate('(exercise)')
  const result = policy.describe()
} finally {
  session.close()
}
```

### Qualification record and handoff

Check the baseline with the small probes first. Compare the selected implementation against the recorded baseline on identical inputs. Run the class transition matrix and object protocols, the condition and restart campaigns, the named inventory and the entire prior historical union. Use Scheme's own checks for reclamation and suspended caller roots if its compiler was exercised. The final report should include one row per experiment with the observed effect, the retained code, the simpler alternative and the exact script path. A later reader should be able to reproduce the observation even after the losing implementation has been removed.

General CL execution still uses the stage graph in `apps/common-lisp/src/world/backend.ts`. The verified bytecode path has no separately scheduled optimizer. RET4 studies runtime ownership and selection validity. The native ticket should use this evidence when it exposes control and values to compilation passes. The cost of checking a class fact at runtime and the legality of moving that check across a call are separate questions.

## Later

- RET5 covers publication of live references at generated calls and return boundaries.
- CL-017 covers portable definitions and instance reconstruction across files.
- General metaobject extensions require a separate public protocol decision.
