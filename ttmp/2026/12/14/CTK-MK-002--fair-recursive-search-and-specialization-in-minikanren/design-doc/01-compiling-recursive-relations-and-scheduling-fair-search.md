---
Title: Compiling recursive relations and scheduling fair search
Ticket: CTK-MK-002
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles:
    - Path: repo://apps/minikanren/src/compile.ts
      Note: Goal lowering and definition scopes
    - Path: repo://apps/minikanren/src/execute.ts
      Note: Branch scheduling and answer production
    - Path: repo://apps/minikanren/src/ground.ts
      Note: Groundness transfer
    - Path: repo://packages/toolkit/src/std/dataflow.ts
      Note: Toolkit worklist semantics
ExternalSources: []
Summary: "Compile finite subprograms for recursive relations and preserve specialization with fair search."
LastUpdated: 2026-12-14T00:38:38.812823238-05:00
WhatFor: "Implement and review recursive calls, suspension and indexed execution."
WhenToUse: "Before editing the miniKanren compiler or interpreting bounded results."
---

# Compiling recursive relations and scheduling fair search

## 1. A query that cannot be expanded

Consider a network with four stations and five directed connections. For a fixed departure station, list the arrival station of every nonempty walk. A walk may revisit a station. Two different walks to the same destination give two answers. These rules make the output infinite, even though the input contains only five rows. A useful client can request the first few arrivals or run a bounded search for a particular connection.

```text
    A -> B -> D -> A
    A -> C -> D    (same A and D)
```

The programming language in `apps/minikanren` lets a user express this query as relations. A *term* is a symbol, exact integer, empty list, pair of terms or logic variable. A *goal* constrains the values those variables can take. A fact table stores ordered tuples. A rule instead describes a goal with formal parameters. The rule below succeeds if either the first connection ends at the requested station or another walk continues from that connection. The logic variable `z` is private to a single application of the rule.

```text
walk(x,y) =
    edge(x,y)
    OR fresh z. edge(x,z) AND walk(z,y)

query q. walk(A,q)

connections traversed     arrivals in branch order
1                         B  C
2                         D  D
3                         A  A
4                         B  C  B  C
```

The two occurrences of D matter. Counting derivations requires preserving both. A graph traversal that marks stations as visited would implement a different query. Recursion also admits finite tasks such as enumerating every split of a known list or checking every route of a fixed length. We want one relational program that can run in more than one direction.

At commit `2543d3b` run the following from the repository root after `npm install`. Substitute the ticket directory for `$ticket`. The program in `scripts/01-baseline.mjs` builds both a two-edge conjunction and the recursive query. The observations are in `sources/baseline.txt`.

```sh
node --conditions=ctk-source "$ticket/scripts/01-baseline.mjs"
```

| Two-edge experiment | Instructions | Candidate rows | Probes | Answers |
|---|---:|---:|---:|---|
| Checked | 3 | 15 | 0 | D, D |
| Specialized | 3 | 4 | 3 | D, D |

The compiler already uses successful table scans to infer that the second lookup starts from a known station. This optimization eliminates eleven candidate rows. Asking for the general walk fails during lowering with `recursive relation: walk`. Expanding the definition again would repeat the same problem at each depth. A fixed unrolling limit would arbitrarily discard valid derivations.

## 2. Follow the current compiler

Start in `apps/minikanren/src/index.ts`. Its exports let TypeScript programs construct an abstract syntax tree directly. An occurrence of `v('q')` names a variable. A string literal such as `'A'` denotes an atom. `pair` constructs one cell, `list` terminates a chain of cells with `null`. The goal constructors in `src/compile.ts` build descriptions. Constructing a call does not run its target.

```text
Query { names, body, relations }
             |
             v
   tk.graph('minikanren')
       query ----> checked ----> specialized
                      |             |
                      +------+------+
                             v
                      run(plan, options)
                             |
                   tuples + work + stop reason
```

`compile(query)` returns a lazy stage graph. The toolkit evaluates a stage when `get` requests it, retains its result and invalidates dependent stages after an input changes. Treat the input relations, table rows and plans as immutable. To compare strategies fairly, request both stages on one graph. The specialized plan can share instructions with the original plan because annotation creates replacement records.

The compiler assigns integer slots to lexical names and lowers a goal with a success continuation, the instruction to execute when that goal succeeds. Conjunction builds instructions backwards so a successful left goal enters the right goal. The arms of a choice share the same continuation. Empty conjunction succeeds. Empty disjunction fails. `fresh` extends a copied lexical scope, which allows an inner variable to shadow a name.

Three more modules define the semantics that every new call must preserve.

- `src/terms.ts` defines `Term<Id>` and its numbered form `Value`. `mapVars` substitutes variables structurally. Names in a caller and callee refer to distinct scopes.
- `src/unify.ts` holds immutable substitution chains. A successful binding adds one record to the front of a chain. Branches can share the previous tail. `walk` follows aliases. `unify` matches atoms or pairs and refuses to bind a variable to a term that contains it. This last traversal is the *occurs check*. `undefined` denotes failure. `null` denotes a successful empty substitution.
- `src/tables.ts` builds nested maps over atomic columns. A scan still unifies all columns of each selected row. This matters when a call repeats an argument or a table contains duplicates. `reify` in `src/unify.ts` assigns fresh display names to unresolved variables across one entire answer tuple.

## 3. Supported programs and execution contract

The compiler accepts finite query descriptions with the existing constructors, including directly and mutually recursive named relations. Each definition binds distinct parameters and closes over its own parameters and fresh variables. Actual arguments may be arbitrary finite terms, including repeated variables and open pairs. Fact tables are finite ordered sequences of the declared arity, containing symbols, BigInts and null. Source terms and primitive unifications must fit the host's memory and nesting limits. No functions or executable host callbacks occur in a goal. Each individual primitive terminates. The search as a whole may continue forever.

Here is the intended client program using `@go-go-golems/ctk-minikanren`. Import `call`, `compile`, `either`, `fresh`, `run` and `v` as values and `Relation` as a type. No textual parser or external database is involved.

```ts
const x = v('x'), y = v('y'), z = v('z');
const relations = new Map<string, Relation>([
  ['edge', {
    params: ['x', 'y'],
    rows: [['A','B'], ['A','C'], ['B','D'],
           ['C','D'], ['D','A']]
  }],
  ['walk', {
    params: ['x', 'y'],
    body: either(call('edge', x, y),
      fresh(['z'], call('edge', x, z),
        call('walk', z, y)))
  }]
]);
const graph = compile({
  names: ['q'], relations,
  body: call('walk', 'A', v('q'))
});
const result = run(graph.get('specialized'), { limit: 6 });
```

The six answers cover all walks through the first return to A. Each is a one-element tuple because only q appears in `names`. Search order is deterministic within this compiler. The reference implementation in Racket can interleave unrelated branches differently.

| Interface | Meaning |
|---|---|
| `compile(query).get('checked')` | Plan with full table scans and cycle guards |
| `.get('specialized')` | Same control flow with proven exemptions and indexes |
| `run(plan)` | Enumerate until no derivation remains |
| `run(plan, { limit })` | Stop after the requested number of answers |
| `run(plan, { maxSteps })` | Bound instruction dispatches, including unsuccessful work |
| `answers` | Ordered tuples with duplicate derivations preserved |
| `stopped` | `exhausted`, `limit` or `steps` |
| `work` | Counters for dispatches, calls, peak pending states and existing operations |

Options are independently optional nonnegative safe integers. A limit of zero requests no answers. A bound on answers alone cannot stop a query with no answers and an infinite search. Combine it with a step budget when productivity is uncertain. Step counts measure the interpreter's work units. Unification cost depends on term and substitution size, so a step count cannot predict elapsed time. A bounded result says nothing about whether unvisited branches contain additional answers.

## 4. Turning a cycle into finite code

A strongly connected component is a maximal set of vertices that reach one another. Build a graph of relation names with an edge for each call. Use `tk.view.graph` and `tk.std.scc` from `packages/toolkit/src/std/graph.ts`. The baseline probe returns singleton components for edge, walk and query. The self-edge on walk makes its singleton recursive. Every member of a component with multiple names also needs a runtime call boundary.

Keep expanding acyclic helpers. This retains call-site specialization for existing queries such as the on-call roster. A call to a cyclic definition becomes an instruction with arguments in the caller's scope, a reference to a subprogram and a continuation. The compiler constructs each needed recursive body once. Discovering a second call while the first body is being built must reuse that identity.

```text
query                      walk(x,y)
  call walk(A,q)             choice
  accept                     |-- scan edge(x,y) -> return
                             |-- scan edge(x,z)
                                   call walk(z,y)
                                   return
```

```text
classify reachable definitions by SCC
lower query with accept as its continuation
for each pending recursive definition:
    allocate formal slots and private local slots
    lower body with return as its continuation
    save its entry and slot range

when lowering a call:
    resolve actual terms in the current scope
    if table: emit scan
    if cyclic: register body once and emit call
    otherwise: inline body with only the formal bindings
```

A *slot* is a static position in a compiled body. An *activation* is one execution of that body. During the first call to walk, x stands for A, y for the caller's q and z for a new variable. In the second call, x stands for the previous z. The second z needs a different variable even though the instruction text is identical. Map formals directly to actual terms and reserve a distinct interval of runtime IDs for locals. This avoids inserting a chain of temporary equality goals at each call. A return restores the caller's frame and continuation while retaining the resulting substitution. A tail call whose only continuation is return can reuse the return target.

## 5. Scheduling suspended calls

The existing executor uses a last-in first-out stack. Consider `either(call('loop'), eq(q,'ready'))` where loop calls itself. An interpreter that immediately enters every callee would never execute the equality. Putting a fixed depth bound on loop would also cut off productive branches beyond that bound.

Use separate collections for immediate and suspended work. A state holds a program counter, a substitution, an activation and the return continuation. Execute finite fragments in their original order. On a recursive call, suspend the callee with its continuation. Resume suspended calls in first-in first-out order after the current finite fragment finishes. This orders work by the number of recursive boundaries crossed and avoids changing table order on finite queries.

```text
push initial state onto immediate stack
while immediate work or suspended calls exist:
    stop if requested budget has been consumed
    if immediate stack is empty:
        resume oldest suspended call
    dispatch one state
    choice: push alternatives in reverse source order
    scan: offer matching rows in declaration order
    unify: continue on success
    call: queue callee with fresh locals and return address
    return: restore caller and continue this branch
    accept: reify output tuple and check answer limit
    reject: discard branch
```

Fairness here means every finite successful derivation eventually produces its answer if execution continues without limits and resources suffice. Every cycle crosses a suspension point. Between suspensions, finite branching, acyclic instructions and a finite return chain allow only finitely many dispatches. Each suspended call has finitely many predecessors, and new calls join behind it. This covers conjunction as well as disjunction. If one solution of a left goal invokes a divergent right goal, the right goal yields at the recursive call and the remaining left alternatives can continue.

Breadth across recursive calls can retain a large frontier. Measure peak pending states alongside answers and cumulative dispatches. A simple depth-first stack needs less frontier storage on many trees but fails the divergent-branch example. A scheduler that interleaves every primitive would add scheduling overhead to every finite table query and change its established ordering.

## 6. Keeping the optimizer sound

The analysis in `src/ground.ts` uses `tk.std.dataflow` with `tk.lattice.sets`. A ground term contains no unresolved variables. Track slots that *might* still be open. Merge predecessor sets by union, since one open path is enough to invalidate a proof. On successful unification with one known-ground operand, both operands become ground. A successful table scan grounds its arguments because all fields are atomic. The optimizer can omit an occurs check on a proven side or select an index on known columns.

A call has two different abstract successors. The caller's continuation can safely retain existing groundness. This conservative summary learns no new facts from the callee. A separate edge into the callee translates caller facts to formal slots and marks every private local open. A synthetic analysis vertex applies this translation so the toolkit's node transfer function can express both edge effects.

```text
caller open set
     |-----------------------> continuation
     |
     +--> transfer arguments -> callee entry
                                  ^
        other calls and loops ----+
```

```text
calleeOpen = all private locals
for each actual term and corresponding formal:
    if an actual variable may be open:
        add the formal to calleeOpen
join these sets at the callee entry
solve until facts stop changing
annotate only reachable instructions
```

For walk, A is ground on the initial call. The recursive call passes z after a successful scan, so every call starts with x ground. An index on edge's first column is legal. A second query branch that passes an unbound departure station changes the fixed point. The generic body must then give up the index. A per-call-site clone could retain more indexes but would add code and require a new specialization policy. A single body with joined facts is the simplest sound first implementation.

An acyclic one-visit limit no longer suffices. With V static slots each output set can grow at most V times. Each growth can enqueue at most the outgoing edges from that node. Initial visits plus V times the number of edges therefore bound solver work. This argument applies to the union lattice and monotone transfers here. It is independent of the number of dynamic activations.

## 7. Implementation and validation sequence

1. Read `packages/toolkit/docs/guide.md` section 11 and `packages/toolkit/src/std/dataflow.ts`. Compare the existing acyclic lowering in `apps/minikanren/src/compile.ts` with the self-edge in the baseline. Introduce subprogram descriptors and calls there.
2. Extend `src/execute.ts` with suspended activations and bounded execution. Preserve `src/unify.ts` as the sole substitution implementation. Exercise a divergent first branch, mutual recursion, fresh scope, two non-tail calls and open arguments.
3. Introduce call edges in `src/ground.ts`. Inspect inferred indexes on both a known and an unknown departure. Compare checked and specialized ordered answers, including repeated rows. Exercise cycle attempts after returning from recursive calls.
4. Generate offline reference data with Racket and the pinned hosted-miniKanren source used by CTK-MK-001. Compare ordered prefixes where the derivation order is unique. For branching finite queries compare complete answer multisets. A difference in traversal order can legitimately change a finite prefix of an infinite branching search.
5. Run the network workload and record frontier size, calls, candidate rows and probes by strategy. Recheck `test/roster.test.ts`, including the independent digest for all 23,808 complete three-week rosters. The roster is the regression control for finite search.
6. From the repository root use the Gate test event with base `2543d3b` and suites `test/apps/minikanren,typecheck/apps/minikanren`. The coordinator checks both architectures. Run the ordinary workspace example separately to inspect the values and counters.

The first review question is whether runtime variables retain their identity across sibling choices, fresh invocations and returns. Next trace one open caller through the dataflow fixed point. Finally check that the step budget stops a wholly divergent program even if it has never reified a tuple.

## Later

- Tabling can share equivalent subqueries for finite closure problems. It requires a separate answer multiplicity policy for cyclic walks.
- More precise return summaries can accelerate a caller that consumes a newly grounded output. The present analysis already preserves every fact known before the call.
- Disequality and other delayed constraints require a constraint store with its own wakeup semantics.
- Iterative traversal of deeply nested terms would extend the host nesting limit independently of recursion in control flow.
