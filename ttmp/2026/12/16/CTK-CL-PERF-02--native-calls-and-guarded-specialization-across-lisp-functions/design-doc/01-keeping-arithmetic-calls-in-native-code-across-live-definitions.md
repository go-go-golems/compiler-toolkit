---
Title: Keeping arithmetic calls in native code across live definitions
Ticket: CTK-CL-PERF-02
Status: active
Topics:
    - frontend
    - backend
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/kernel.ts
      Note: Integer proof
    - Path: repo://apps/common-lisp/src/world/machine.ts
      Note: Live bindings
    - Path: repo://apps/common-lisp/src/world/native-loop.ts
      Note: Speculation and backedges
    - Path: repo://apps/common-lisp/src/world/native-sites.ts
      Note: Site validation
    - Path: repo://apps/common-lisp/test/native-loop.test.ts
      Note: Differential controls
    - Path: repo://packages/run/src/native/window-image.ts
      Note: Host entry restrictions
ExternalSources: []
Summary: Remove repeated host transitions for arithmetic helpers whose live definitions can be proved and guarded.
LastUpdated: 2026-12-16T10:25:03.874668277-05:00
WhatFor: Keeping arithmetic calls in native code across live definitions
WhenToUse: Start with observed interprocedural calls and stop at the first unsupported effect.
---

# Keeping arithmetic calls in native code across live definitions

**CTK-CL-PERF-02** · Milestone B • execution · [Performance roadmap](../../CTK-CL-PERF-ROADMAP--common-lisp-performance-roadmap/design-doc/01-making-common-lisp-programs-fast-to-build-start-and-run.md)

## The observed cost of a named call

Start with [the two sums](../../../../../../ttmp/2026/12/16/CTK-CL-022--compile-guarded-scalar-control-flow-for-native-common-lisp/scripts/03-workload.lisp) and [the measured path](../../../../../../ttmp/2026/12/16/CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/sources/r10529.tsv). The combined compiler executes the inline loop in about 8 µs at n = 256. The same computation calling AFFINE-NORM takes about 6,826 µs. A successful arithmetic kernel alone cannot solve this. The caller enters generated code 2,054 times across the whole request, transfers 4,615 input and 2,822 output words, and asks the machine to dispatch each helper. The inline path transfers six in and two out.

This ticket asks whether the compiler can prove a named function's computation once and execute it within the caller's private loop. The input domain for the first transformation is verified world-local Core and bytecode for existing eligible loops with a statically named, fixed-arity helper accepted by `kernel`. Retain the ordinary Lisp call for all other programs. Preserve existing fallback for promoted numbers, captured variables, mutation, dynamic dispatch, nonlocal control and tracing. The first implementation can be useful without implementing general call frames. [PERF-04](../../CTK-CL-PERF-04--native-lisp-activation-records-and-runtime-services/design-doc/01-calling-lisp-functions-and-resuming-the-runtime-from-native-frames.md) supplies those.

### A diagnostic example with an observable answer

```lisp
(defun affine-norm (x y) (+ (* x x) (* y y)))
(defun batch (n)
  (let ((s 0))
    (dotimes (i n s)
      (incf s (affine-norm i (- n i))))))
(batch 3)                         ; 9 + 5 + 5 = 19
(defparameter *old* #'affine-norm)
(defun affine-norm (x y) 7)
(batch 3)                         ; 21
(funcall *old* 1 2)               ; 5
```

A named call uses the current function binding. An earlier function object retains its own code. These facts rule out caching a target by printed name. They also rule out invalidating every old closure's executable when a symbol changes.

## Read the existing compiler in this order

1. [kernel.ts](../../../../../../apps/common-lisp/src/world/kernel.ts) recognizes a top-level DEFUN. A `Kernel` records a lambda id, arity, original operator dependencies, input bound, ordered operations and result index. Arguments occupy initial slots. Each operation defines a new slot. This is a small arithmetic IR with a range proof.
2. [native-loop.ts](../../../../../../apps/common-lisp/src/world/native-loop.ts) plans successful packet widths and private control flow. `emitLoop` expresses local state in static single assignment form. Only a successful computation exports its result. The existing bounded backedge counter prevents indefinite speculative execution.
3. [native-sites.ts](../../../../../../apps/common-lisp/src/world/native-sites.ts) derives frame layouts and selects specializations. `verifySites` reconstructs the loop plan before lowering. [native-frame.ts](../../../../../../apps/common-lisp/src/world/native-frame.ts) supplies checked data to the target. Metadata supplied by a selector cannot be accepted as a proof.
4. [backend.ts](../../../../../../apps/common-lisp/src/world/backend.ts) defines `Linkage` for primitive identity and live definitions. At the starting revision the primitive callback was called `Original(name, current)`. [machine.ts](../../../../../../apps/common-lisp/src/world/machine.ts) owns program pools, closures and active frames. [native.ts](../../../../../../apps/common-lisp/src/world/native.ts) has the stage graph. A primitive identity check cannot by itself prove which arbitrary Lisp closure a name currently denotes.

```text
checked callee Core -> kernel formula + primitive dependencies
            |                          |
installed pool + lambda id             |
            |                          v
live function word ---------> call proof for caller site
                                       |
caller bytecode -> flow -> sites -> verify -> private loop -> Mid
                              |                    |
                          frame inputs       successful result
                              |
                   current binding + operator guards
                              |
                        miss -> ordinary call
```

## Design a proof with a lifetime

First examine the unmerged CTK-CL-024 work if available, including the staged registration experiment. Compare its assumptions to the current machine and image restore order. Do not base a build on files found only in a parked worktree. Reproduce the smallest failing call from the merged tree in this ticket.

**Implemented interface.** The machine supplies a lookup for a current, verified closure and its defining Core. The same context provides a primitive identity test when the expected closure is absent. This reuses the existing pool index. Each caller graph privately memoizes the first proof per name. At entry compare those facts with the live world.

```text
# The backend receives this linkage from the machine during compilation.
linkage.matches(name, current, expected?) -> boolean
linkage.resolve(name) -> optional { target, id, core }

prove(site):
    definition = linkage.resolve(site.name)
    require a direct named call and a verified definition
    k = kernel(world, definition.core)
    require k.id == definition.id and site.arity == k.arity
    require each argument is available once in evaluation order
    record site program point, definition.target and formula
    include every k.dependency in caller guard inputs
    return proof for this installation
```

An absent definition at compilation is ordinary. Skip that edge or revisit the caller on a later installation. For source load preserve the order in which top-level forms become visible. For restored images register the checked pools and restore the graph of function bindings before eager linking asks for a target. Test a caller restored earlier than its callee. Do not run an initializer twice to manufacture visibility.

Use a non-owning identity check or explicit traced ownership for every saved Lisp word. A numeric handle outside the heap's roots cannot confer liveness. Prefer copying the small formula and using a non-owning identity guard with the current checked binding. A disappeared or changed target then misses. Retaining a whole compiler graph to keep the proof alive would also retain all its installed data. Image save transports definitions. Reconstruct proofs and dependencies after relocation.

### Range and effect obligations

For `x*x + y*y` each operand with absolute value at most 1,518,500,249 satisfies `2*b*b <= 2^62 - 1`. This is the largest symmetric bound for that inequality. The tagged signed fixnum range is −2^62 through 2^62−1. Use the existing interval computation for the actual sequence, including every intermediate. A final small answer cannot justify an overflowing multiply.

The caller uses subtraction and addition. The body also uses multiplication. Redefining only multiplication must defeat the composed optimization. Verify that these transitive dependencies are present in the frame layout and checked at runtime. A proof can be shared within a synchronous region with no callbacks or writes to bindings. Recheck after each opportunity for reentry. Disable fusion when tracing or a debugger needs a visible call. Preserve the existing observation sequence for emitted region requests.

```text
at a verified private-loop entry:
    capture the original resumable state
    pack current cells and permission flags for helpers and operators
    on each eligible call in the loop:
        check the evaluated callee, its permission and all dependency flags
        read already evaluated arguments in source order
        check tags and proven interval
        emitKernel on untagged values
        check surrounding arithmetic and backedge budget
    on success publish one checked result packet
    on a failed guard resume the unchanged ordinary entry
```

This replay is valid only if all speculative work is private. A counter increment, storage mutation, allocation with visible identity or signal performed before failure cannot be replayed under this rule. Keep the store control on its normal path. Never evaluate source forms again to obtain arguments.

## Two lowering experiments with the same proof

**A. Substitute the operations.** Reuse `emitKernel` in [native-mid.ts](../../../../../../apps/common-lisp/src/world/native-mid.ts) and the loop emitter. Keep the current checked exchange buffer and target interface. This is the simplest implementation. Repeated call sites may enlarge the body and increase register spills or build time. Measure those costs across a shared helper with multiple static callers.

**B. Emit a private typed callee.** Lower a single raw-integer helper in the same Mid module and emit direct calls from proven sites. Require a closed, acyclic graph of nontrapping arithmetic leaves with verified argument and return signatures, no memory access in leaves and no imports. Keep exported entry signatures unchanged. Check post-optimization IR so a compiler that inlined the helper is credited to substitution. Inspect actual generated code on both hosts.

[Run's window verifier](../../../../../../packages/run/src/native/window-image.ts) currently requires one word count per function, exported window entry signatures and a restricted operation set. It cannot accept arbitrary calls. The [isolated comparison](../scripts/05-private.mjs) runs through the existing general native host. If direct calls later warrant in-process execution, add explicit separation of exported entry indices and internal functions, verify closed direct destinations, types and finite depth, audit the call convention and stack use in [the backend](../../../../../../packages/backend/src/) and update [the loader](../../../../../../packages/run/src/native/window.c) for the export mapping if needed. Keep general indirect host calls outside this interface. Reject a design that simply adds call opcodes to the allowed set. Changing the trusted loader would make sense only if A exposes measurable duplication or B can be shared with the next ticket.

## Implementation and review sequence

- Read the [helper tests](../../../../../../apps/common-lisp/test/native-helpers.test.ts) and [binding tests](../../../../../../apps/common-lisp/test/linkage.test.ts) alongside [kernel tests](../../../../../../apps/common-lisp/test/kernel.test.ts), [loop tests](../../../../../../apps/common-lisp/test/native-loop.test.ts) and [site tests](../../../../../../apps/common-lisp/test/native-sites.test.ts). Start with the three answers above. Add reordered definition loads, a second world, saved-image relocation, function replacement inside a callback and a traced helper.
- Implement discovery and a verifier that recomputes target eligibility, interval, argument order, result width, dependencies and source point. Corrupt one fact at a time in verifier tests. Check that an unrecognized call remains executable.
- Compare A and B in the same isolated harness. Time A against the ordinary native control separately, since the isolated host changes transport costs. Use the existing `native(nativeWindow).specialize(select)` control and `observe(event)` for diagnostics. Add a documented specialization to the existing grammar if needed. Keep the decision at build time. No runtime compiler callbacks inside a generated loop.
- Exercise the exact bound, the next integer, the negative bound, an arithmetic promotion late in the loop, no iterations, an observable store and budget exhaustion. Record instruction shape, invocation count, guard reasons, words transferred, code size, load time, first and steady time. Recheck answers independently of the former `kernelHits == n` expectation.
- Run the matched protocol from [PERF-01](../../CTK-CL-PERF-01--common-lisp-performance-measurement-and-workload-attribution/design-doc/01-measuring-compiler-cost-execution-and-memory-on-matched-common-lisp-workloads.md). A win requires visible reduction in full request cost and matching results on live changes. Report a pure speedup that loses on repeated installation separately. Preserve a negative result if direct calls add unnecessary complexity.

At the RET8 review write down which facts are language-specific, which checks belong to Run and whether the evidence justifies extending the shared interface. Give [PERF-03](../../CTK-CL-PERF-03--compiler-throughput-and-native-compilation-units/design-doc/01-choosing-when-and-how-much-common-lisp-code-to-compile.md) measured build costs and [PERF-04](../../CTK-CL-PERF-04--native-lisp-activation-records-and-runtime-services/design-doc/01-calling-lisp-functions-and-resuming-the-runtime-from-native-frames.md) the live-identity and fallback contracts.

## Later

- Recursive and capturing callees need the explicit continuation and root protocol of PERF-04.
- Cross-process proof reuse requires PERF-06 to rebind all world-local identities.

## Implementation revision after examining the control branch

The starting revision is `9b64a50`. Two application commits on the parked branch, `c453b95` and `7f79572`, provide a testable prototype. A comparison of `ee47129` with our starting point shows changes confined to generic dispatch and its tests under `apps/common-lisp`. Port only the application edits. The old harness and old test receipts remain historical evidence. Check their predictions on this branch.

### Facts we can use now

The machine already indexes units by a traced vector. Resolve the function cell to a closure, then follow its literal pool and lambda index to the checked Core. Expose `Linkage.resolve(name)` and `Linkage.matches(name, current, expected?)`. Keeping the lookup on the machine avoids an extra registry and a second invalidation protocol. A guard with no expected closure means the original installed primitive. Never reinterpret an overwritten primitive as a new helper at that site. Guard a named helper by its exact current closure and decline if the name is traced through an alias, the activation policy has an outstanding offer or the executable cannot be bypassed. Treat executable observation as a runtime effect. Selectors may replace a name while compilation is running, so privately memoize the first proof per name within one graph and compare live words again at invocation.

An image already contains its checked literal pools, closures and bindings. Register them all before the first eager compilation. Source and file loads install one pool at a time and preserve top-level effects. An unresolved forward call in an eager load remains ordinary until a fresh installation. A deferred call may still be recognized when its selector accepts.

| Program path | Expected first positive call | Expected repeated call |
|---|---|---|
| Eager, visible helper or restored image | Successful private loop | Successful private loop |
| Eager, forward source or file | Ordinary call | Ordinary call |
| Deferred, helper offer still pending | Miss, invoke and activate helper | Successful private loop after acceptance |
| Traced or observed helper | Ordinary call with events | Recheck observability |

Test these paths with the affine norm example above and a zero-iteration call that does not consume a pending offer. Also check a changed multiply binding hidden in a helper, integer interval edges, transfer of multiple values, old closure reclamation and an edit from the specialization policy itself. Reconstruct the loop from verified bytecode before emitting it. Derive the final result-packet capacity from the proof because a local exit can move a wide packet to a shallower position.

### Experiment design

Keep the original `r10529` receipts readable with the original validator. Record matched cases on uu using the same source, builders, order controls and program worker. Compare the ordinary helper path with the substituted one, leaving other loop optimizations enabled, then check a shared callee alternative. A private typed leaf may be compared via existing Mid calls in a standalone compiler experiment without changing the trusted fixed-window loader. Inspect final target emission to establish whether calls survived and what sharing saved. Only add a new Run contract after the evidence demonstrates a real need. Verify both ordinary and exceptional execution paths on uu and bling through Gate.

## Implemented decision

Use guarded substitution for restartable loops that call an eligible arithmetic helper. A named call is eligible only when its verified Core defines the exact closure, the arguments fit the arithmetic proof, the operator bindings match, and invocation can skip the executable without suppressing tracing, observation or an entry offer. The implementation defaults to this optimization. To retain all local optimizations while disabling this one, select `site => site.kind !== 'loop' || site.helpers === 0` through `native(...).specialize(...)`.

The [RET8 report](../reference/01-ret8-review-of-arithmetic-helper-boundaries-costs-and-qualification.md) gives the complete comparison and the [engineering diary](../log/02-guarded-call-implementation-diary.md) records the implementation steps. At n = 256 the named loop needed one generated invocation, down from 2,054. The median on uu fell from 3,727.15 µs to 5.76 µs. This is one guarded workload. A general-purpose direct call still has to handle effects and roots. In the controlled experiment a typed private leaf consumed more instructions and more caller spill slots at every measured site count on both targets. Retain the existing in-process verifier. PERF-04 should design for effectful calls where a whole-loop restart would duplicate visible operations.
