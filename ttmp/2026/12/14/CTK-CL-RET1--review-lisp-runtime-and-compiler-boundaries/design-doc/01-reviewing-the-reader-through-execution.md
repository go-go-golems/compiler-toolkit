---
Title: Reviewing the reader through execution
Ticket: CTK-CL-RET1
Status: active
Topics:
    - frontend
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/common-lisp/src/world/bytecode.ts
      Note: Explicit reservations and packet verifier
    - Path: repo://apps/common-lisp/src/world/machine.ts
      Note: Slot storage and counters
    - Path: repo://apps/common-lisp/test/session.test.ts
      Note: Persistent workload
ExternalSources: []
Summary: Reviewing the reader through execution
LastUpdated: 2026-12-14T23:20:27.49844675-05:00
WhatFor: Reviewing the reader through execution
WhenToUse: Read before planning or changing this subsystem.
---

# Reviewing the reader through execution

## The question to answer

Does a local function require a heap cell? For a variable captured by multiple writing closures, the answer is often yes. For the function binding in `(flet ((f (x) (1+ x))) (f 4))`, the caller can place the function value directly in its frame. The name becomes visible after the function is constructed and no assignment can replace its lexical function binding. A local recursive function can refer to itself before construction finishes. Those two cases are distinguishable in the compiler. This review tests whether the runtime still pays the same allocation cost for both.

The scope is the synchronous live path of CTK-CL-007 through 011, with the closed compiler retained as a source of differential cases. The review's outcome is a tested simplification with measurements and a decision record for follow-up work. The system being reviewed is in `apps/common-lisp/src/world/`. Read `test/session.test.ts` first and replay the [SBCL workload](../../CTK-CL-011--common-lisp-execution-and-interactive-evaluation/scripts/01-session.lisp). The output sequences 11, (16 5), (2 9), (1 2) and 2 cover redefinition, capture and cleanup.

## Understand the path before proposing a change

A reader occurrence ties an object to its source range. The resolver replaces each lexical reference with an integer binding identity. Binding IDs are unique in one compilation and may refer to different runtime locations in different invocations. The analyzer determines which IDs cross a function boundary and which are assigned. The bytecode compiler turns Core expressions into instructions and lays out captures. The machine creates frames containing slots for local binding instances. The heap owns objects with lifetimes that can exceed those frames.

```text
source      read       resolve        analyze         lower        execute
(flet ...) ──► syntax ──► binding i ──► captures ──► bind i ──► frame slot
                                                        │
(labels ...) ─────────────────────────────────────► reserve i
                                                    closure i ──► cell
                                                    bind i ─────► fill
```

A heap closure stores a code identity and captured variables. A function cell, when present, is an additional object containing that closure. Removing this extra object still leaves a callable heap closure. The important operation in the lower row is RESERVE. LABELS creates a scope in which all local definitions are visible while their closures are built. If the initial closure captures its own function binding, the binding needs an identity before its final value is available. Allocating a cell, capturing the cell and then filling it correctly constructs this cycle. FLET resolves the defining functions in the incoming function environment. A closure returned by the body may capture the function directly, even if that closure escapes.

Read these locations in order.

| File | Relevant API or invariant |
|---|---|
| `resolve.ts` | `local` selects parallel, sequential or recursive visibility and gives each function its own ID. |
| `analyze.ts` | `analyze` rebuilds capture and assignment facts. `verifyCore` recomputes them after a transformation. |
| `bytecode.ts` | `compileBytecode` lowers one verified program. `verifyBytecode` checks packet depth, target addresses, control records and saved cleanup results. |
| `machine.ts` | `boxed` currently selects all local functions. `bind` distinguishes reserved locations from newly created slots. `roots` publishes slot words. |
| `session.ts` | `Session.evaluate` processes one occurrence at a time. `describe()` reports cumulative instruction, call, cell and heap counters. |
| `heap.ts` | `collect` recovers unreachable objects. `alive` distinguishes allocated pool keys from already reclaimed ones. |

The sparse capture comparison in 010 reduced three candidate fields to one. In the dense case the layout retained all three. The experiment measured fields, independently of how those fields are represented. The heap study in 008 measured 768, 8,690 and 163,200 words moved while converting the same set of 256 cells to a list under three different collection schedules. A smaller number of allocated objects is useful evidence. It does not by itself imply a runtime improvement.

## Correctness cases and measurements

Use `new Session(new World(new Heap({stress: true, verify: true})))` for adversarial lifetime checks. Create another fresh machine under the ordinary allocation policy to check that the optimization does not require stress collection. A single call to `describe()` includes primitive installation, so subtract the snapshot before submitting each form. After dropping results from a self-contained form that installs no global function or captured object, a final collection should leave zero compiled program entries. Definitions left in the world can keep their own programs. Use the same source on both revisions. Always record exact input and the chosen collector policy with the observations.

```lisp
(flet ((next (x) (1+ x))) (next 4))
(flet ((next (x) (1+ x))) (funcall (lambda () (next 4))))
(labels ((walk (n) (if (= n 0) 0 (1+ (walk (1- n)))))) (walk 4))
(let ((x 1)) (funcall (lambda () (incf x))) x)
```

The examples separate direct use, capture by a child, recursion and a captured mutable variable. Include a pair of mutually recursive functions and a pair of separate factory calls. Return an escaped local function, collect and call it through FUNCALL. Include a pending transfer whose cleanup allocates a fresh list. A direct local function must remain reachable through the operand stack while argument expressions allocate.

```text
for each workload:
    create a fresh world
    record counters
    evaluate source, keeping all values in order
    collect and verify
    compare the observed values with the reference
    record changes in allocated cells, object count and moved words
    release the last result and collect again
    inspect remaining programs and global roots
```

The most direct implementation uses immutable local function values for FLET and an explicit set of reserved bindings for LABELS. Determine this once during bytecode construction, not on every read. A second candidate infers the need for indirection from `captured` alone. It would still box an escaping FLET function even though its identity is already available at construction. Another candidate inspects heap object kinds at every read. That conflates the implementation of a location with the type of a Lisp value. Prefer a statically computed storage decision shared by the emitter and runtime. Verify that any reserved binding actually has the representation required by RESERVE. Keep this fact out of source-level binding analysis if it depends solely on a backend choice.

## Inspect the interfaces as well as the generated program

Review each place where a stage observes mutable state. `reader.read()` advances input and may intern symbols. `bytecodeCompiler(world, occurrence)` constructs a graph with a single source occurrence. `graph.get('bytecode')` should not install a function. `Session.evaluate` can change the next form's environment. Reusing a graph across a special declaration would require reporting that dependency to the graph. Keep the simple per-occurrence scope unless a measured interactive workload justifies longer caching.

```ts
const input = reader(world, '(defun twice (x) (+ x x))')
try {
  const graph = bytecodeCompiler(world, input.read()!)
  const names = graph.stages().describe()
  const code = graph.get('bytecode')
  verifyBytecode(code)
  const installed = world.symbol(world.intern('TWICE')).function.bound
} finally {
  input.close()
}
```

With a fresh world the final boolean is false. The literal handles in `code` are borrowed from the read form until materialized. A debugger storing the object for later use must own roots. An alternative is to store detached descriptions without live word references. Test that inspection remains passive and that previously returned descriptions stay detached when the world changes.

Review the following sharing decisions against their actual consumers.

- Toolkit `Collection` serves IR operations, rules and world package membership. It already provides the shared structure without acquiring Lisp package semantics.
- Ordinary function calls and host text operations use the same leftmost keyword rule through `keywords.ts`. This rule is language-specific and belongs in the application.
- The VM and the existing compiler both implement nonlocal transfer. The closed lowering uses a result layout while the VM has explicit records. Compare their behavior first. A shared object representation would impose the cost of one backend's choices on the other.
- Scope cleanup, operand roots and program metadata must agree on ownership. A repeated compilation must allow an old unit's vector and metadata to disappear after the last closure is released. An uninterned symbol still has world lifetime. Record that remaining problem separately.

## Review protocol and completion

1. Save the measured baseline under `sources/` with the same script under `scripts/` used for the final measurement. Keep experiments inside Gate. Use `npm run -s gate -- test --here --base 6c90fb0 --no-supersede --suites test/apps/common-lisp,typecheck/apps/common-lisp` for local regressions.
2. Change only storage selection and its verification first. Compare semantic results, cell counts and heap activity with the original. Preserve both the successful and unchanged cases in the report.
3. Read the pinned original-case ledger in 011. Recheck variable updates, dynamic cleanup, lexical exits, keyword argument order and source strings when revising the representation. Use the same denominators. Do not count reader-only round trips as executions.
4. Commit the refactor with tests. Reconcile the public README, ticket index and roadmap. Run a cross-host checkpoint, record what was actually covered and publish the findings as a separate project report.

## Later

- A finer recursive layout could use a dependency analysis to identify functions in genuine cycles. Measure ordinary LABELS usage before implementing it.
- Reclamation of generated symbols requires tracing symbol metadata and references from executable code. Study that separately from local cell allocation.
- Native specialization, code versions and cross-language pass reuse are subjects of RET2.

## Review decision and observed costs

Commit `7f6ca5a` encodes `indirect` on each bytecode binding. Shared assigned variables start true. Emitting RESERVE sets the same flag for recursive local functions. Before execution, the verifier compares the flags to binding facts and the set of actual reservations. The VM reads through a cell only where the flag requires it.

| Workload | Managed allocations before → after | Cell count before → after |
|---|---:|---:|
| Direct FLET | 16 → 15 | 1 → 0 |
| Captured FLET | 22 → 21 | 1 → 0 |
| Escaped FLET | 27 → 26 | 1 → 0 |
| Recursive / mutual | 27 / 48 unchanged | 1 / 2 unchanged |
| Mutation / pending / counter | 18 / 24 / 64 unchanged | 1 / 0 / 2 unchanged |

See [the original run](../sources/before.txt) and [the new run](../sources/after.txt). The changed cases have the same instruction counts. Escaped FLET moved nine words instead of eleven. Both collector schedules gave the same differences. Keep the simpler path for FLET. Leave LABELS analysis conservative. Preserve the graph, heap and plan boundaries. The measured application needed no new generic pass framework. Retain the toolkit's ordered registry view and Lisp-local keyword parser. Revisit ownership of native resources during the next review.

[The oracle rerun](../sources/ret1-replay.txt) guarded all 766 matches. [Checkpoint r6840](../sources/ret1-hosts.txt) covered x64 and Arm64 with 215 application tests per mode, toolkit tests on x64 and both type checks.
