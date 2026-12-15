---
Title: Check coverage and compile ordered pattern matrices
Ticket: CTK-MATCH-001
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Check coverage and compile ordered pattern matrices."
LastUpdated: 2026-12-14T18:04:09.351338596-05:00
WhatFor: "Guide implementation, experiments and code review."
WhenToUse: "Before changing the compiler or its verification workflow."
---

# Check coverage and compile ordered pattern matrices

## The observable result

A match inspects a value and invokes the first clause whose pattern accepts it and whose guard succeeds. Its result includes the values bound by that clause. The compiler can change the order of structural tests. It must preserve source priority, bindings and guard behavior.

Consider a pair of Boolean inputs, written as two columns.

```text
match x, y with
  true, true  -> A
  _,    true  -> B
  _,    false -> C
```

When both values are true, both of the first two patterns accept. Only A may run. When y is false the answer is always C. Testing y first can save an inspection. This small example exposes the essential separation between source order and test order.

Read [Maranget on pattern warnings](https://pauillac.inria.fr/~maranget/papers/ml05e-maranget.pdf) for the usefulness problem and [the Rust compiler's usefulness documentation](https://doc.rust-lang.org/nightly/nightly-rustc/rustc_pattern_analysis/usefulness/index.html) for the relationship between missing cases and redundant clauses. In this repository inspect `apps/elixir/src/compiler.ts`, particularly `pattern` and the checks before list projections. The proposed workspace is `apps/match`.

## Input and output contract

Accept a typed match over a finite nonempty vector of subjects. The initial frontend is a TypeScript builder. It describes closed algebraic data types, tuples, Booleans and signed i32 literals. Include recursive types such as a list with Nil and Cons. Values are finite, immutable constructor trees. Compute whether each declared type has a finite inhabitant by propagating from nullary constructors and primitive types through constructors whose fields are inhabited. Skip impossible branches. Require a productive subject type.

A pattern is a wildcard, a fresh binder, a literal, a tuple, a constructor with subpatterns or an alternative. Each binder occurs once on a successful path. Alternatives bind the same names at the same types. Distinct alternatives may locate a binder in different fields. Resolve constructor identities against the expected type and qualify them by declaration. The checker reports “wrong constructor arity” at the constructor and “alternative bindings disagree” at a mismatched alternative.

A guard is a named, synchronous Boolean predicate over the successful bindings. Actions are named host functions invoked with those bindings. Use trusted callbacks. Structural compilation and coverage analysis never invoke them. Evaluate the subjects once before matching. Within a clause use the first structurally successful alternative. If its guard fails, resume at the next source clause. The match result may be absent for a non-exhaustive program. A reachable failure node returns the public no-match result. Expose diagnostics and a concrete missing witness whenever unconditional coverage is incomplete.

### Proposed public grammar

```ts
const cases = match.cases('classify')
  .inputs(bool, bool)
  .use(c => {
    c.row('A', p => [p.true(), p.true()])
    c.row('B', p => [p.any(), p.true()])
    c.row('C', p => [p.any(), p.false()])
  })
  .doc({ summary: 'Classify two Boolean values' })

const g = match.compiler(cases)
const report = g.get('coverage')
g.set('strategy', match.strategies.discriminating)
const program = g.get('decision')
const result = program.run([false, true], actions)
```

The methods above are proposed. Implement the case builder using named rows, reusable fragments and callbacks that finish at construction. Use the existing `Documented` export for static and dynamic help. Keep executable guards and actions in the invocation context. A serializable decision graph contains their IDs. A Workbench display should be able to inspect a tree without executing a user's program.

## The common representation

A pattern matrix contains one row per candidate and one column per subject occurrence. An occurrence is a path such as argument zero, Cons tail, Cons head. This path names a value. A binder maps a source name to a path. Each row also retains clause identity, alternative order, guard identity, action identity and source span.

```text
typed declarations + ordered rows
                 |
            checked matrix
             /          \
    usefulness          decision compiler <- strategy
       |                       |
 witnesses + warnings      decision program
                                |
                     subject values + actions
                                |
                     selected action + bindings
```

Read `packages/toolkit/src/stages.ts` for lazy dependency declarations. A strategy edit invalidates the decision program only. Row or type edits invalidate both branches. Keep the matrix immutable. The branches share specialization functions, so an in-place column permutation could corrupt a later warning.

Start with `src/types.ts` and `src/cases.ts`, then `src/matrix.ts`. Represent a path by an interned root and field sequence. Pattern matching extends the path only after a successful tag test. For a tuple the static type already proves the single possible constructor. Field access must be dominated by the evidence making that projection valid.

### The specialization operation

Choose one column and a constructor K with arity n. For each row in its original order perform the following transformation.

- A pattern K(p1,...,pn) replaces its column with n subpatterns. Replace the corresponding occurrence with the n field paths.
- An incompatible constructor drops the row. A wildcard supplies n wildcard fields. A binder first records the original path, then behaves like a wildcard.
- For an alternative, visit compatible arms in source order and retain their original clause identity. Expand only the selected column. Eagerly distributing every nested alternative can produce the Cartesian product before any test has ruled out a row.
- A nullary constructor removes a column. All other columns keep their relative order.

The default matrix retains rows admitting a value outside the enumerated heads. For a wildcard or binder, remove the column after recording any binding. Integer columns partition into the mentioned literals and an unmentioned class if one exists. A missing integer witness can be found by scanning the ordered represented values for the first gap in the i32 interval. Enumerating all integers is unnecessary.

## Usefulness is an existence question

A candidate vector q is useful against earlier rows M if some typed input matches q and no row in M. An unreachable clause has no such input. The whole match covers the input domain when the all-wildcard vector is useless against its unconditional rows.

```text
witness(M, q, types):
    if no columns remain:
        return empty vector if M is empty else none
    if M is empty:
        return a finite inhabitant matching q
    split an alternative in q in source order
    if q starts with constructor K:
        specialize M and q for K
        recurse and rebuild K from returned fields
    otherwise:
        find represented constructors in column zero
        if all possible constructors appear:
            for each inhabited constructor K:
                recurse on the K specialization
                if successful, rebuild and return witness
        else:
            recurse on default(M) and tail(q)
            if successful, prepend a missing constructor
    return none
```

Treat a candidate binder as a wildcard. For a constructor candidate, return the recursive result directly after reconstruction. For a wildcard covering a missing constructor, use the previously computed finite inhabitants for its fields. An all-wildcard row covering the candidate lets the search stop immediately. These details avoid infinite expansion of recursive lists. In the complete case at least one explicit constructor is consumed. In the default case the number of columns falls.

Walk rows in order. Query usefulness before adding a row to the unconditional matrix. An unknown guard can fail. Check a guarded clause against earlier unconditional rows, but never let its guard establish coverage for later rows. A missing witness means “no unguarded row covers this input”. A guard may still accept it at execution. For each alternative, separately check whether earlier arms in that same clause have already accepted all its values.

### Worked diagnostics

```text
None          -> empty
Some(true)    -> enabled
Some(true)    -> repeated
```

The third row specializes under Some and then true. A prior row remains at zero columns, so the candidate is redundant. The wildcard query finds both Option constructors represented. Under Some only true appears. The default matrix is empty and reconstruction yields Some(false). Add `Some(_)` to close the gap. Moving it before `Some(true)` makes the specific row redundant.

## Compile the decision program

Use four instruction forms. `Switch(path, arms, default)` tests a discriminant. `Guard(id, bindings, yes, no)` invokes a predicate. `Accept(id, bindings)` invokes its action. `Fail` represents no match. Use an array of nodes with child indices so the same suffix can have multiple predecessors. Build an unshared tree first to isolate correctness from sharing.

```text
compile(M):
    if no rows: return Fail
    r = first row
    if r has only binders and wildcards:
        bind remaining paths for r
        yes = Accept(r.action, r.bindings)
        if no guard: return yes
        rest = M excluding every arm of r.clause
        return Guard(r.guard, r.bindings, yes, compile(rest))
    c = strategy.choose(eligible columns)
    for each represented head K in c:
        arm[K] = compile(specialize(M,c,K))
    return Switch(path[c], arm, compile(default(M,c)))
```

Normalize alternatives before deciding that the first row is irrefutable. A binder-only arm wins before a later specific arm. Eligible columns have an explicit test and a currently valid projection. Never move a guard ahead of an earlier candidate. A failed guard cannot fall through into another alternative of its own clause. Propagate the binding environment of the surviving row only.

### Compare two strategies

Leftmost chooses the first eligible column. It has minimal planning cost and deterministic structure. A second strategy scores each possible switch by the number of branches that immediately yield an unguarded first row, breaking ties by source column. This is a local estimate. It makes no claim of global optimality.

```text
leftmost                     discriminating
  x                            y
  + true  -> y                 + true -> x
  |          true  A           |         true  A
  |          false C           |         false B
  + false -> y                 + false -> C
             true  B
             false C
```

The opening matrix gives x no immediately terminal branch. For y=false the last row wins immediately. `scripts/probe.mjs` exhausts the four input pairs. Testing x first performs eight structural tests across the domain, while testing y first performs six. The selected rows agree. A workload concentrated on y=true saves no tests. Include such a distribution in the measurements.

A later interning pass can share identical suffixes. Its key must include occurrence paths, bindings, guard identity, alternatives and continuation. A key containing only remaining constructor names can incorrectly send two values to the same action with different bindings. Use source references on incoming edges when distinct origins share generated code.

## Validation and integration

Implement `src/useful.ts` and `src/decision.ts` against the same matrix operations. Add `src/strategy.ts`, `src/run.ts` and `src/index.ts`. A direct decision executor is sufficient because the output dispatches host callbacks. A Mid route would first need a concrete representation for constructor values. Compare the existing Elixir pattern compiler before proposing a shared matcher. It has its own term representation and guards.

- Enumerate complete products of small closed types. Compare selected row, bound values and guard trace with direct source-order matching in a test fixture. Compare usefulness with set difference on the same domain.
- For recursive types, generate trees by constructor depth. Label these results bounded. Replay every reported missing witness against unconditional source rows.
- Use a guarded first row that always fails, overlapping alternatives that bind from different fields and a later fallback. Count guard calls. Include an action that records whether it was invoked twice.
- Exercise Nil versus Cons and nested constructors with identical field positions. No failing branch should evaluate an invalid projection.
- Change strategy on a live graph and confirm `g.runs('coverage')` stays fixed. Compare node count, projections, tested discriminants, guard calls and compile time independently.

Keep the two strategies as values consumed by one compiler. If DAG interning provides no measurable reduction, retain the simpler tree and publish that result. The deliverable is a correct matching compiler with inspectable coverage and comparative evidence.

## Later

- Open constructor sets need a separate policy for unknown future variants.
- Reasoning about arbitrary guard satisfiability would require a restricted predicate language.
- Native lowering needs a caller with an agreed data layout and action ABI.
