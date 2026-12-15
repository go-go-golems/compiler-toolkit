---
Title: Reviewing native call boundaries across Common Lisp and Scheme
Ticket: CTK-CL-RET5
Status: active
Topics:
    - frontend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/numeric.ts
      Note: Current guard boundary
    - Path: repo://apps/scheme/src/lower.ts
      Note: Scheme call and tail transfer lowering
    - Path: repo://apps/scheme/test/engines.test.ts
      Note: Native reentry and result memory use
    - Path: repo://packages/mid/src/opt/gcroots.ts
      Note: Precise roots and slot assignment
    - Path: repo://packages/mid/test/gcroots-precise.test.ts
      Note: Reload and control-flow tests
    - Path: repo://packages/run/src/native/instance.ts
      Note: Native scalar transport
    - Path: repo://packages/toolkit/src/std/liveness.ts
      Note: Live values at and across instructions
    - Path: repo://packages/toolkit/test/blocks.test.ts
      Note: Edge and loop examples
ExternalSources: []
Summary: Compare native liveness, publication, transport, transfers and guard costs on real Scheme and Common Lisp workloads.
LastUpdated: 2026-12-15T10:05:33.386895191-05:00
WhatFor: Prepare a reviewed design for the Common Lisp implementation roadmap.
WhenToUse: Before starting implementation, recheck the proposed interfaces against the preceding tickets.
---

# Reviewing native call boundaries across Common Lisp and Scheme

## Start with an observable call

A caller holds the only reference to a mutable cell. Its callee allocates, triggers collection and returns. The caller reads the cell again. Which compiler operation kept that reference alive, and which value does the caller read after the collection?

This question connects [CL-016's native implementation](../../CTK-CL-016--general-common-lisp-native-compilation/design-doc/01-compiling-live-common-lisp-functions-through-mid-and-native-code.md) with the Scheme compiler. Both clients emit Mid, the toolkit's scalar intermediate representation. Both need accurate knowledge of what can be used after a call. Only one currently runs its collector in generated code. This retrospective must demonstrate the smallest useful common mechanism and identify any duplicated implementations to remove.

### Domain and prerequisites

The review covers synchronous execution of supported Common Lisp units and closed Scheme programs on the repository's Linux x86-64 and AArch64 native targets. Include calls between generated and host code, normal and nonlocal returns supported by each client, nested calls, collection and re-entry in the same process or native host. Hold target and compiler revision fixed within each comparison. Use both Scheme front ends where they share lowering. Use bytecode and reviewed Lisp observations as the Common Lisp control.

The initial source baseline is `aa14f52`. General Lisp native execution, activation maps and bulk exchange are CL-016 proposals at this revision. Before implementation, pin the finished CL-016 revision, attach its actual site representation, transport and guard vocabulary, and reproduce its native coverage. Read the [runtime comparison](../../CTK-CL-RET4--review-lisp-runtime-representations-and-object-protocols/design-doc/01-reviewing-object-layouts-and-library-boundaries-across-compiler-clients.md) for decisions on stable references and class invalidation. Replace any assumptions below that no longer hold.

## Trace the three existing interfaces

An application binary interface (ABI) defines the representation of arguments, results, control transfers and owned storage at a boundary. There are three separate boundaries here. Treating all three as a single native call would make the cost of one conversion indistinguishable from the work of running the program.

```text
compiler host
  Scheme compiler(source).get('direct')       Lisp verified Core
                  |                          /                \
              Scheme Mid                 bytecode       numeric Mid today
                  |                                          |
                  +------- native module and host -----------+
                                       |
                               exported scalar entry
                                       |
                        Scheme calls and polls, or pure Lisp kernel
```

| Boundary | Source entry at the baseline | Contract |
|---|---|---|
| Host to module | `packages/run/src/native/instance.ts`, `nativeInstance` and `NativeInstance.invoke` | Validate exported signature and pass scalar bit patterns through the native host. `close()` releases the instance. |
| Scheme procedure call | `apps/scheme/src/calls.ts`, `planCalls` and `lower.ts`, `invoke` | A known lifted procedure receives captures and arguments directly. A closure call can use a packed convention and an indirect table entry. The procedure returns one tagged i64. |
| Lisp backend selection | `apps/common-lisp/src/world/backend.ts` and `numeric.ts` | `Executable.invoke(id, args)` may decline before effects. An empty result array returns zero values. `Numeric.compile` checks dependencies, fixnum tags and a proven interval. `run` receives untagged i64 parameters and returns an untagged i64. |

The scalar transport can be reused because it does not interpret a word as a Lisp value. For example, a Scheme immediate integer 7 is `28n`, as decoded by `apps/scheme/src/values.ts`. A Lisp fixnum 7 is `14n`, and the numeric kernel receives `7n`. Every representation fits the signature `i64`. Treating all i64 values as tagged references at a suspension would be unsound.

The following proposed integration combines existing calls for passive inspection and execution. Verify it on the pinned revision against Scheme's lower-level native host test. The Scheme example deliberately returns an immediate value so the decoder needs no memory. Use the workspace exports for each package as in `apps/scheme/test/engines.test.ts` and [RET2's native caller](../../../14/CTK-CL-RET2--review-lisp-optimization-and-toolkit-reuse/scripts/02-grid.mjs).

```ts
const graph = compiler('(let ((x 6)) (+ x 1))')
const stages = graph.stages().describe()
const app = graph.get('direct')
const vm = nativeInstance(app.program)
try {
  const [bits] = vm.invoke('main', [], { params: [], results: ['i64'] })
  const value = decode(bits)
} finally {
  vm.close()
}
```

Describing the stages should neither compile the program nor launch the native host. Requesting `checked` instead of `direct` uses the checked intermediate languages. In Lisp, `numeric(link).plan(plan).extend(formGraph, world)` composes a plan with an existing compiler graph before calling the linker. CL-016 should provide similarly inspectable site maps. Exercise the real graph at review time and verify that inspection leaves compilation and link counters unchanged.

## Experiment A. Find what spans a suspension

Single static assignment (SSA) gives every definition a distinct identity. A block parameter is defined on entry. The predecessor supplies a value on its outgoing edge. A value is live at an instruction if some continuation can still read that definition before replacing it. A site map associates a compiler operation with its live storage and the continuation that can resume there. A suspension occurs where generated execution yields to a service and later resumes. A root is a live tagged reference made visible to the collector.

The toolkit already has an appropriate analysis. See `packages/toolkit/src/std/liveness.ts` and `packages/toolkit/test/blocks.test.ts`. The latter checks edge arguments, disconnected blocks and a loop requiring more than one traversal. Mid uses it in `packages/mid/src/opt/gcroots.ts`, `liveAcross`.

```ts
const facts = tk.std.liveness(fn, { coverage: 'all' })
const spanning = facts.across(sites)
const beforeSite = facts.before(block, operationIndex)
```

`operationIndex` excludes the block parameters. `across` walks backward, removes the current result, records the remaining live values and then adds the current operands. A last-use operand is absent from `across`. This is correct for a caller saving what it needs after an ordinary call. It matters when describing a host service that has yet to read its arguments.

### A worked negative result

I applied the source transfer rule to a simplified version of CL-016's NOTIFY example. The following pseudocode is a proposed test case. `first` is the tagged first result saved before NOTIFY, `arg` is its separately evaluated argument, and `cell` is retained for cleanup.

```text
entry(cell, first, notify, arg):
    result = invoke notify(arg)       # service can collect or transfer
    route result to normal or cleanup
normal:
    returnAfterCleanup(first, result, cell)
cleanup:
    noteFinish(cell)
    resumePendingTransfer()
```

The ordinary source instruction has two spanning inputs, `first` and `cell`. It also has two request inputs, `notify` and `arg`. If none alias and there are no other references, publishing only the two spanning inputs omits half the required tagged positions. The result does not yet exist. Replace `normal` with an ordinary return that does not use the cell and retain its use on an exceptional edge alone. Omitting that edge loses the cell as well. These are hand-derived counts for this graph, excluding the pool, debugger state and dynamic chain. They are not a measured frame size.

Now put the service on a block terminator and pass the saved values as edge operands to distinct continuation parameters. Those operands are consumed by the terminator, so `across` can be empty. Use `before` to check the values required to execute it. Derive resume storage from the actual successor operands and the values live into the successors. Supply service results on resumption. Include metadata uses explicitly via the IR's operands or the existing `uses` option. The smallest change is to make missing cleanup edges visible in the client IR. A second backward solver would have to reproduce the toolkit's fixed point.

### Compare publication protocols

```text
Scheme                                    Common Lisp as proposed by CL-016
caller saves tagged roots                 enter with rooted closure and arguments
    |                                         |
generated callee polls                    generated interval, no host collection
    |                                         |
collector rewrites slots                  return site plus live and request slots
    |                                         |
reload changed words                      validate and publish to host roots
    |                                         |
continue with updated references          run service, publish result, resume
```

Scheme calls `keepGcRoots(program.ir, { mode: 'precise', collectors: ['collect'], rootStack, isRoot: v => v.type === 'i64' })` in `apps/scheme/src/lower.ts`. Its invariant allows this predicate at collecting procedure boundaries. Payload addresses are confined to primitive operations. `apps/scheme/src/heap.ts` polls on procedure entry and rewrites roots. `packages/mid/src/trace.ts` defines eight-byte root slots. The precise pass reserves and clears a frame, stores roots when needed, reloads updated references and releases the frame on exit. Test both sides of a control-flow merge where only one path collects.

The Lisp heap updates its handle table while keeping object identities stable. Publication means registering tagged words in host-owned activations before the first service allocation. A native spill in another process cannot register a handle. A service may trigger a nested call, so copy required values out of reusable exchange memory before re-entry. Keep the pending transfer and any partial results live through cleanup. Publish the returned packet in its destination before dropping the outgoing roots. A raw arena offset must be recomputed after collection even when its handle is unchanged.

Compare the two protocols at the level of site observations. Each client should expose the operation identity, live values, outgoing operands, saved tagged locations, resume inputs and exit paths to a ticket driver. Record raw values separately. Follow the source origin of each store and reload through optimization. Verify coverage by comparing valid slot contents on every incoming path and host registrations against the site description. A previous store may still be valid. Validate negative fixtures by omitting one last-use request operand, one cleanup-only value and one reload after a moving collection. Keep intentionally incorrect maps in verifier tests. Never time them.

### Candidate for extraction, assignment of stable slots

The private `homeWords` in `packages/mid/src/opt/gcroots.ts` assigns each saved value a fixed slot. Two values that must be saved simultaneously require distinct slots. The simplest Lisp alternative is to give each value its own slot for the entire activation. That avoids a conflict analysis, but it can enlarge every suspension record.

I applied `homeWords` by hand to two sets of coexistence constraints in the order shown.

| Required sets | One slot per value | Greedy stable assignment |
|---|---|---|
| `{a,b}`, `{b,c}` | 3 | 2, since a and c never coexist |
| `{a,b}`, `{b,c}`, `{a,c}` | 3 | 3, because every pair conflicts |

The largest single set has two members in both cases. Reserving only that many stable slots fails on the second graph. Measure the actual number of slots, bytes copied and analysis time on the recorded sites of both compilers. Count simultaneous values across normal and cleanup uses. Include any request fields sharing this storage. Keep fixed ABI fields and raw scalars outside the trial.

If both implementations need the same assignment, factor the existing algorithm at the lowest shared layer taking ordered sets of values and producing a value-to-slot map. The function has no reason to see a Lisp class or a Scheme address. Its tests must prove non-overlap at every site, including repeated values across disjoint branches. If Lisp packs a fresh variable-length record per site, assigning permanent slots may add holes and provide no transport benefit. In that case leave `homeWords` in Mid. A remapping on every resume is a different contract and needs independent justification.

## Experiment B. Calls, transfers and guards

Use real language fixtures and keep a count of entered native functions and service exits. A passing result produced entirely by the fallback path gives no native coverage.

| Workload | Controlled change | Observation |
|---|---|---|
| Scheme suspended caller and cyclic vector from `apps/scheme/test/heap.test.ts` | Force collection at the nested call. Compare known and indirectly selected procedures. | Two increments through aliases make the captured 40 become 42. Inspect forwarded references after return. |
| Scheme tail-recursive allocation and captured procedures | Compare self-loop lowering, a known tail transfer and an indirect tail transfer. | Root-stack use stays bounded with recursion depth. Older suspended callers retain their roots. |
| CL-016 counter with NOTIFY and UNWIND-PROTECT | Normal callback, then throw two values during the next callback. Collect at service entry. | First packet `(41 42)`, second packet `(42 :STOP)`, cleanup log `(42 41)`. |
| Lisp definition mutation | Change a called function inside a callback after a visible store. Invoke the current global and an earlier retained closure. | The global uses the new definition, the closure keeps its original pool, and the store happens once. |
| Arithmetic and generic dispatch | Alternate proven inputs with interval misses and class or method revision changes. | Count successful guards, misses by reason, slow calls and all resulting effects. |

Inspect the actual call forms. `lower.ts` can replace self-tail recursion by a loop and other tail positions by `tail.call` or `tail.call_indirect`. An apparent higher-order example can become direct through `planCalls`. Confirm which form survives optimization before assigning it to a measurement group. Reuse the moved-object, merge, repeated-call and overflow controls in `packages/mid/test/gcroots-precise.test.ts`.

For Lisp compare a general lowering and guarded lowering from the same compiled unit relocated into separate fresh worlds. Compile each world's verified Core with the selected policy. Use recorded inputs, definitions and callbacks, with no repeated macro expansion during comparison. At an entry guard a pure call can decline. After an effect, follow a local slow successor with the evaluated operands. Replaying the counter from entry would increment it twice. Include zero results, NIL, multiple results, recursive callback entry and a cleanup that replaces a pending transfer. Record which continuation actually resumed. Keep the unwinder and language-specific guard semantics in Lisp.

## Experiment C. Is the transport genuinely shared?

Scheme's existing native test invokes `main` through `buildHost` and `compileNative` and inspects the scalar reply. Its rational arithmetic test obtains a memory view on WebAssembly and uses `decode` to read a result list. Reuse that very list as the candidate second client for bounded native memory reads.

```scheme
(list (/ 2 6) (expt 2 -70) (+ 1 3/2))
```

The expected decoded result is `(1/3 1/1180591620717411303424 5/2)`. Reading one raw i64 cannot recover the list. First try the CL-016 checked memory operation to obtain a bounded snapshot of the relevant linear memory before the next invocation resets it. Preserve absolute offsets for the existing decoder, for example by copying a prefix beginning at zero. Compare its byte cost with a result region produced by generated Scheme code for the same values. A full copy of ever-growing memory is a poor default for small replies.

At the transport boundary validate module identity, export signature, capacity, in-bounds offsets and reply lengths. Check ranges as `offset <= size` and `length <= size - offset` after validating nonnegative integers. Reacquire memory after a call that can grow it. A scratch buffer belonging to one activation must not be overwritten by another before publication. Exercise malformed lengths and stale module references in Run tests. Test repeated load, redefine, collect and close cycles with retained old closures and record the peak live modules.

If both clients need checked range access, keep that operation in Run. Scheme decoding and Lisp activation encoding remain local. If Scheme needs only a read and Lisp alone needs transactional exchange, share only the range checks and ownership operations actually exercised. Reuse `nativeInstance` for common scalar invocation before considering a second protocol. Keep a single implementation of each retained operation.

## Measurement and decision record

Collect cold lowering, linking and instantiation separately from warm execution. For timed runs on uu pair the same input sequence across variants. Use both hosts for functional qualification. Measure a scalar echo, a generated loop performing the same work inside one entry, repeated host crossings, and the actual workload. Vary packet widths using the observed service-size distribution. An echo estimates the fixed cost of the transport. It cannot predict the total time saved by deleting a service that also performs allocation.

Interleave variants to limit drift. Where variation obscures the difference, report an inconclusive result and keep the simpler implementation.

Save revision, target, entry kind, optimized call form, plan, warmup, order, repetitions and checksums. Count publications, service bytes, guard outcomes, collections, resume events, high-water root depth and released modules. `GcRootsStats.stores` and `reloads` count generated instructions. Collect dynamic counts separately. Report timings with spread and separate instrumented from uninstrumented runs. Preserve contradictory observations.

The [RET2 ablation](../../../14/CTK-CL-RET2--review-lisp-optimization-and-toolkit-reuse/sources/ablation-summary.txt) found that two reduced plans and the standard plan all produced 1,302 aggregate WebAssembly bytes on the selection set. On held-out inputs the two-pass plan produced 181 bytes and the standard plan 173. Use the arithmetic and counter cases to select candidates. Hold back a recursive visitor with class changes and a Scheme list of shared pairs returned after forced collection to test transfer. Check the sharing in Scheme before decoding the list. Repeat on fresh inputs. Neither code size nor the number of changed passes establishes speed.

1. Keep drivers in `scripts/`, suites in `gate/` and raw traces and summaries in `sources/`. Use the project Gate playbook. Submit `npm run gate -- test --base <start>` in tmux. Use the timing family through `tools/bench/uu.sh LABEL …` on uu for measurements.
2. For each proposed extraction, show two actual call sites, the invariant both require, the simplest local option and the measured effect. Keep `tk.std.liveness` if it already answers both queries. Require evidence before changing its API. Remove superseded code and temporary selection flags.
3. Run the reached checkpoint on both hosts, including the relevant toolkit, Mid, Run, backend, Lisp and Scheme suites. Include the conformance counts and per-case observations. Review additional public API against `packages/toolkit/docs/api-design.md` and update the owning guide and tests. Publish the review with the retained owners, rejected experiments and open costs.

## Later

- CL-017 covers portable artifact loading and foreign calls across independent runtimes.
- CL-018 covers sustained complete-system qualification.
- Concurrent entry and cross-thread collection require an explicit synchronization model.
