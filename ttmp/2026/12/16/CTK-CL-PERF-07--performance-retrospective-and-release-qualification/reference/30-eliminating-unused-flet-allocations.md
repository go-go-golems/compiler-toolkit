---
Title: Eliminating unused FLET allocations
Ticket: CTK-CL-PERF-07
Status: active
Topics:
    - testing
    - tooling
DocType: reference
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/bytecode.ts
      Note: Packet lowering and verification
    - Path: repo://apps/common-lisp/src/world/machine.ts
      Note: Runtime closure, root and debugger semantics
    - Path: repo://apps/common-lisp/src/world/method-syntax.ts
      Note: Two nonrecursive helper closures per method
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/30-elide.mjs
      Note: Experimental rewrite
    - Path: repo://ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/31-study.mjs
      Note: Allocation and execution evidence
ExternalSources: []
Summary: A verified post-expansion experiment with closure creation, live method replacement and debug observability.
LastUpdated: 2026-12-16T11:55:21.779969978-05:00
WhatFor: Decide whether unused lexical functions should generate closures.
WhenToUse: During review of the packed heap workload and future Lisp lowering passes.
---

# Eliminating unused FLET allocations

## The question and the unit of evidence

The packed heap changes the cost of representing an object. The compiler can sometimes avoid the object altogether. In [CL-016's visitor](../../../15/CTK-CL-016--general-common-lisp-native-compilation/scripts/40-program.lisp), each iteration walks a binary tree with three conses and four integers. Every node invokes the around method and then one primary method. [methodBody](../../../../../../apps/common-lisp/src/world/method-syntax.ts) introduces two nonrecursive function bindings per method. Both close over the current invocation token. Only the around method refers to `call-next-method`. Neither primary method uses either local.

```text
256 iterations × 7 nodes × 2 methods × 2 closures = 7,168 proposed baseline
256 iterations × 7 nodes × 1 required local       = 1,792 proposed remainder
                                         difference 5,376
```

This is an allocation prediction. A reduction in closure creation need not change retained object counts, elapsed time or library size. The visitor also allocates source conses, invocation state and control data. Test those outcomes independently. Use revision `c4d4e2a` and the ordinary packed collector. The Lisp VM and native application backend execute the same prepared input. No Gate interpreter or emulator engines are required.

## Input domain and program point

Only compiler-emitted, verified bytecode obtained from trusted compiled Lisp source through the current file codec is in scope. Consider nonrecursive lexical function definitions lowered to a contiguous `scope, closure…, bind(ids)` prefix. Every binding must have kind `function`. Each closure is an allocation with no evaluation of the function body. Keep recursive `labels`, lexical variable initializers and all unfamiliar forms unchanged. The existing [resolver](../../../../../../apps/common-lisp/src/world/resolve.ts) expands macros, assigns distinct numeric identities to shadowed bindings, and resolves function calls and function references before this analysis. The [Core analyzer](../../../../../../apps/common-lisp/src/world/analyze.ts) computes captures and validates scope. [Bytecode lowering](../../../../../../apps/common-lisp/src/world/bytecode.ts) emits the packet stack operations.

The simplest alternative is testing the printed method body for the two names. A macro expansion may introduce a use, a nested binding may shadow a name, and `#'call-next-method` may escape. Changing method expansion could also change which bindings are visible to macro expansion. Work below lexical resolution instead. A complete Core rewrite would require compacting the binding and lambda tables, recalculating captures and independently addressing debug identities. This experiment isolates runtime allocation by retaining Core and code tables. It makes no claim of dead-code removal or image-size reduction.

```text
source -> session.compile -> encode -> CompiledFile.decode
  -> instantiate, reconstruct checked bytecode
       control   -> inspect and return the same program
       candidate -> omit proved dead creates and matching bind positions
                 -> remap explicit PC and tagbody targets
                 -> verifyBytecode, install same graph's new bytecode value
  -> session.load -> Machine.run
       VM     -> dispatch operations
       native -> derive flow, sites and transfers anew, compile, resume VM services
```

Use a single disposable file instance to observe `instantiate`'s graph callback before it reaches the machine. The control takes the same installation path. Production classes, source files and package exports stay unchanged. This checkout precedes some later integration work. Recheck a candidate against the integrated compiler before adoption.

## Proof obligations

For each verified program, collect every numeric binding read, assignment, reservation and child capture. The local ID is the unit of identity. Shadowed names must not affect it. Analyze all functions, including default arguments, cleanup code and nested lambdas. A use in an otherwise unreachable function conservatively keeps the binding.

```text
for each exact nonrecursive prefix:
    if any explicit destination enters the middle of the prefix, skip it
    for each closure and corresponding function binding:
        retain if read, assigned, indirect, captured or reserved
        otherwise mark closure and this binding position for removal
    emit a shorter bind, or omit it if no binding remains
    preserve scope and leave
construct an old-to-new instruction boundary map
remap instruction.pc and tagbody.targets
verify all bytecode before publishing
```

A removed local cannot contribute a Lisp value through the supported operations. Each removed closure pushes one packet and its binding consumes exactly that packet. Retaining scope and leaving function numbering unchanged preserve the neighboring control shape. The proof does not authorize deleting a call, evaluating an initializer fewer times, bypassing lexical guards or rewriting the portable artifact. Captures of dead child bodies may still force cells or root old values through unchanged capture tables.

## Controls and decision criteria

1. Compare both modes on CL-016's warmed 256-iteration visitor. Validate the independent sum `sum(i+16)`, allocation counts by kind, closure words including headers, per-call native service counts, program count and link bytes. Verify actual native invocation. Keep separate setup, warm, measured and post-collection observations. Collect after the batch and count surviving handles without registering them as roots. Verify the heap and final native release.
2. Include a fully unused ordinary `flet`, a partially used group, macros introducing references, a nested escape with shared mutable state, an ordinary initializer with effects, a recursive definition, lexical shadowing, explicit branches and nonlocal control. Hold a returned callable through collection, redefine its producer, then invoke the old and new functions separately. Exercise both method helpers when introduced by macro expansion and check changed method behavior.
3. Force a collection during live lexical calls. At a debugger stop inspect the reachable locals. [Machine.framesAtStop](../../../../../../apps/common-lisp/src/world/machine.ts) shows function slots. Removing a never-read function is observable there. Native service observations and instruction positions also change. Record this limitation before deciding whether to generalize.
4. Keep the experiment unclocked. Instrumented heap allocation, explicit collection and debugger inspection would contaminate a latency trial. A later timing decision needs separate uninstrumented, paired workers. Generated instruction counts and code lengths are descriptive evidence. Gate correctness depends on values and valid execution.

A positive result warrants consideration of a Lisp-local optimization at verified lowering. The reusable idea is a proof of no binding consumers after resolution. The packet stack, debugger slots and lexical invocation protocol belong to this application. A toolkit pass requires another concrete consumer with compatible semantics.

## Later

- Rebuilding Core or deleting code entries requires a checked remapping of every lexical and function identity.
- Debugger materialization and event visibility need an explicit policy before any default changes.
- A latency trial belongs in a separate uninstrumented run after choosing a supported implementation.

## Implementation and first observed results

The [minimal probe](../scripts/30-probe.mjs) loaded a file through the actual instantiation callback on both hosts. It observed `block scope closure bind literal leave leave done` in the function body. Replacing the verified bytecode graph node before installation returned 42. Passing the deliberate fault argument to this probe made the harness check for 41 instead. [Both jobs rejected that fault](../sources/30-negative.txt).

The [postpass](../scripts/30-elide.mjs) uses a newly decoded file on each trial. The ticket installs a visitor on that instance alone. Its callback receives a graph with a verified `bytecode` node. The replacement enters through `graph.set('bytecode', candidate)` before native flow is requested. The native compiler therefore builds site selections and transfer maps from the rewritten instructions, and the VM sees those same instructions. The original `core` supplies kernel information. The existing binding and lambda tables, names, captured fields, pool literals and source spans remain in place. No dead lambda is deleted. The file adapter is experimental instrumentation. A production lowering would use the existing compiler graph directly.

The [study](../scripts/31-study.mjs) subclasses the packed `Heap` to observe individual closures. Each sampled handle is a number-sized Lisp word, never registered as a root. The VM's `closure` operation allocates the code index, the pool and the child captures. [Heap.make](../../../../../../apps/common-lisp/src/world/heap.ts) adds the object's header word. Each visited method helper has one capture, making four eight-byte words per allocation. Measure the actual field count, since another closure may capture a different number of values.

The original application contains 22 programs and 53 functions. Rewriting the application removed two `CALL-NEXT-METHOD` allocations and three `NEXT-METHOD-P` allocations **statically**. In each primary method both binds disappear together, removing one complete `bind` instruction per method. The remaining around method binds just the one required function. The aggregate packet instruction count changed from 1,381 to 1,374 across all functions. This small static difference affects every dispatched node.

[The first request](../sources/31-study.txt) passed on [uu](../sources/31-study-x64.txt) and [bling](../sources/31-study-arm64.txt). Each mode ran a baseline session and then a second session with the candidate. Only the visitor performed the 16-iteration warmup and 256-iteration recorded call. The compiler loaded the entire CL-016 file. This isolates the visitor from the preceding workloads in PERF-05.

| Quantity per recorded visitor call | Baseline | Candidate | Difference |
|---|---:|---:|---:|
| Independent answer | 36,736 | 36,736 | 0 |
| Allocations of all kinds | 11,520 | 6,144 | −5,376 |
| Allocated closures | 7,168 | 1,792 | −5,376 |
| Closure arena words including headers | 28,672 | 7,168 | −21,504 |
| Automatic collections | 10 | 5 | −5 |
| Sampled closures alive after collection | 0 | 0 | 0 |
| VM packet instructions | 109,350 | 102,182 | −7,168 |
| Native closure service requests | 7,168 | 1,792 | −5,376 |
| Native resume regions | 47,632 | 42,256 | −5,376 |
| Generated entry invocations | 25,352 | 23,560 | −1,792 |
| Native direct steps | 61,718 | 59,926 | −1,792 |

The three removed closure creations per node account for 75% of visitor closures and 46.7% of all visitor allocations. Each of the 1,792 primary-method activations also avoids one simultaneous bind instruction. That explains the 7,168 fewer VM instructions. The native runtime can service some requests without entering the generated function, so the drop in closure requests exceeds the drop in actual generated invocations. These counts provide independent evidence that the program executed through both engines. The allocator avoided writing 172,032 bytes of closure payload and headers over the call, equivalent to 168 KiB of cumulative arena traffic. The arena is repeatedly reused. This quantity is not a reduction in resident bytes.

### Which behaviors did the pilot preserve?

[The companion controls](../scripts/31-controls.lisp) are compiled and loaded as a second file. Each variant then exercises the following operations.

- An expansion introduces a call to the middle definition of a three-entry group. The local still executes while either adjacent definition can disappear. The two control-flow paths return 42 and 43 through a tagbody and unwind cleanup. A shadowed outer binding can disappear without changing the inner function result.
- An ordinary lexical initializer increments a counter even if its result has no use. A recursive `labels` function counts down to zero. An omitted optional argument refers to a lexical function via a nested code body. The pass preserves those calls and effects.
- A lexical closure escapes through a second lambda and retains a mutable captured variable. Collection and replacement of the producer leave the old result sequence 41, 42. A new closure returns 50.
- A macro introduces both `#'next-method-p` and `#'call-next-method`. A separate around method exports the next-method callable. The old continuation returns 42 after the integer primary method is redefined. A new continuation returns 44. The test exercises both collection and named redefinition.
- The debugger enters an error handler while a local definition is in scope. It collects and verifies the heap, then invokes a restart. Both calls return 42. Nevertheless the baseline stop shows `ONLY-DEBUG` at PC 6 and the rewritten stop has no local function at PC 4. Debugging is a real observation boundary. The bodies are distinguishable even though all tested Lisp answers match.
- Closing a native session releases all 48 links acquired over the visitor, controls and edit. At the visitor sample there were 26 linked images. Their aggregate file lengths remained 265,600 bytes on x86-64 and 1,218,240 bytes on AArch64 on the initial run. An allocation optimization alone need not remove a code owner.

## Adoption decision

**Keep this as a successful allocation experiment. Do not enable this rewrite by default.** The retained implementation is confined to the ticket. Every tested method and ordinary Lisp result survives. The debugger demonstrates an observable difference under the current API. In addition, stopping after a site, recording a native event or counting instructions can expose changed boundaries. The native service counter is especially useful here. A removed `closure` is itself a service event. An observer that ran an action for that event would now have no chance to do so. A count reduction by itself cannot justify changing callback behavior.

Three decisions belong to a production proposal.

1. **Preserve proof obligations near the lowering.** Add a local use set to the traversal in [analyze.ts](../../../../../../apps/common-lisp/src/world/analyze.ts) or derive it from the resolved expression tree. Include uses from lambda-list initializers, nested functions and captures. Avoid projecting that set into a second permanent artifact. A compiler can use a transient verified fact in the `let` case of [bytecode.ts](../../../../../../apps/common-lisp/src/world/bytecode.ts), skipping only the proved closure and its matching binding position. Generating the right instructions initially lets the existing emitter compute branch destinations, eliminating the experimental PC repair. Keep `labels` and cells unchanged. Rebuild metadata if later work also removes captured values or code bodies.
2. **Define supported observations.** The simplest safe policy is to preserve the current lowering when full debugger and tracing visibility are required. That must cover hooks attached *after* compilation and inherited from a restored session. Testing only whether a callback was present during compilation is insufficient. Alternatives include an explicit deployment policy for optimized-away locals, or reconstructing debug-only values from a verified description. Reconstruction may require retaining otherwise dead objects and handling allocation pressure. Establish a supported contract before choosing either approach. Native observation events still require a separate decision.
3. **Separate allocation, collection and latency.** Keep the allocation experiment to explain the mechanism. An eventual latency trial should remove census instrumentation, match source, dispatch mix, GC policy and actual listener use, and rotate fresh processes through the same requests. Include compilation, code retention, pressure during an escaping call and a non-method workload where opportunity is low. A higher-level transformation could also remove unused captures, which changes rooting, mutated-cell lifetime and possibly weak-reference behavior. This experiment leaves that problem open.

There is no need for a new generic toolkit abstraction on this evidence. The toolkit already supplies graph replacement and dependent stages. Lisp supplies lexical identities, separate function and variable namespaces, packet stack semantics, invocation tokens, liveness and debug obligations. A compiler for a different language may also remove a proved unused closure. A shared pass requires a concrete second IR with comparable allocation effects, identity rules and observer semantics. An optimizer that merely deletes all unused lambda-valued initializers would be too broad.

### Scope of the result

Each trial starts from compiled trusted source through the ordinary file codec. A restored image would regenerate ordinary bytecode from unchanged Core without this ticket's visitor. No image policy, release behavior, public API or host default changed. This study ran on the packed-heap branch before the final performance integration. It does not qualify the full release. Correct answers, collection safety and cleanup are required in the experiment. Generated instruction counts, link lengths, service totals and memory quantities are evidence at this revision.

## Fresh-process cross-check

[Checkpoint r10882](../sources/31-checkpoint.txt) executed the ticket suite on both [x86-64](../sources/31-final-x64.txt) and [AArch64](../sources/31-final-arm64.txt). The [16-row matrix](../sources/31-summary.tsv) contains a fresh process for each architecture, VM or native deployment, toolkit check setting and transformation choice. Every pair matched the allocation, collection and invocation results above. Every session released its links. Toolkit verification did not change the observed result. The earlier two-session control had shown a one-object difference between some before-call samples. The fixed order in one Node process made it important to isolate that observation.

The detailed census records calls made through `Heap.allocate`, a mutable object constructor. After the recorded call and forced collection, **all 16 processes** retained 891 closures, 177 records, 34 pairs and 49 vectors observed through that constructor over the whole session. Zero closures created in the 256-iteration batch survived. The full heap count includes additional kinds. It was 1,179 or 1,180 objects occupying 3,511, 3,513 or 3,514 words. Each individual session's total before the batch matched its total after collection exactly. Neither the allocation samples nor the mutable census roots any object in the Lisp heap.

One possible source of cross-session variation is [the per-session random counter](../../../../../../apps/common-lisp/lib/random.lisp). [The session](../../../../../../apps/common-lisp/src/world/session.ts) produces a fresh unsigned 64-bit seed. `Heap.integer` encodes a value below 2⁶² directly. Values in [2⁶², 2⁶³) need a header and one signed limb, while larger 64-bit unsigned values need a header and two limbs. Those storage classes match the three observed sizes. The study did not read or control the seed, so this is a possible explanation, not a measured cause. The within-session comparison and the explicit closure census establish the useful conclusion without that attribution. The pass avoided transient allocation. It supplied no evidence of a smaller retained closure set.

The final Gate verdict covers this isolated ticket suite. Its elapsed 10 minutes and 37 seconds included queued work on both machines. That interval is not an application timing. The harness contains no performance clocks.

## Reproduction

The branch began at `c4d4e2a`. The [initial worker](../scripts/31-study.mjs) at `d49fb49` ran both sessions in one process per execution mode. The current worker starts fresh for each policy and runs with toolkit checks both off and on. The [Gate configuration](../gate/30-closures.ts) supplies the actual input paths and host tools. It is intentionally worktree-local. The following commands show the checkpoint and reduction for this experiment. On a new run use the new request ID when retrieving its logs.

```sh
npm run -s gate -- link ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/gate/30-closures.ts
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate checkpoint --base c4d4e2a --suites cl/closures
ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r10882 cl/closures@x64 --tail 95 > ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/31-final-x64.txt && ttmp/2026/12/14/CTK-CL-ROADMAP--common-lisp-implementation-roadmap/scripts/04-tailnet/gate log r10882 cl/closures@arm64 --tail 95 > ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/31-final-arm64.txt
npm run -s gate -- unlink 30-closures.local.ts
python3 ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/scripts/31-summary.py > ttmp/2026/12/16/CTK-CL-PERF-07--performance-retrospective-and-release-qualification/sources/31-summary.tsv
```

The [offline reducer](../scripts/31-summary.py) requires both variants, both Lisp execution modes, both toolkit check settings, one matched input per pair, correct answers and released links. It reports counts without requiring a fixed generated program shape. The same reducer can process the preserved receipts without executing a program.
