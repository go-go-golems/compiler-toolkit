---
Title: Compile recursive rules and maintain their results
Ticket: CTK-DATALOG-001
Status: active
Topics:
    - tooling
    - testing
DocType: design-doc
Intent: long-term
Owners: []
RelatedFiles: []
ExternalSources: []
Summary: "Compile recursive rules and maintain their results."
LastUpdated: 2026-12-14T18:04:03.018303662-05:00
WhatFor: "Guide implementation, experiments and code review."
WhenToUse: "Before changing the compiler or its verification workflow."
---

# Compile recursive rules and maintain their results

## Start with a relation that depends on itself

A directed edge states one fact. Reachability is the smallest set of pairs containing every edge and closed under path extension. Datalog expresses that definition as rules. The compiler decides how to find the pairs, when to stop and which work remains valid after the input changes.

```text
edge(a,b).
edge(b,c).
edge(c,d).

path(X,Y) :- edge(X,Y).
path(X,Z) :- path(X,Y), edge(Y,Z).
```

The first rule seeds the relation. The second extends a known path by an edge. The six answers are ab, bc, cd, ac, bd and ad, writing ab for the pair (a,b). After inserting da, every vertex reaches every vertex, including itself. There are sixteen pairs. Removing da must restore exactly six. A cycle is a critical test for both termination and deletion.

Read [Berkeley's Datalog notes](https://inst.eecs.berkeley.edu/~cs294-260/sp24/2024-02-05-datalog) for fixed points and [the Soufflé tutorial](https://souffle-lang.github.io/tutorial) for relations and declarative rules. The syntax here is a local language. Record any translation when comparing with another engine.

## Language and semantics

The proposed `apps/datalog` workspace accepts finite positive, function-free Datalog with set semantics. It supports direct recursion, mutual recursion and multiple recursive atoms in one rule. A program contains ground input facts and rules. An optional input schema declares empty input relations and their arities. An input predicate has no rules defining it. Derived predicates can have multiple rules. A requested output names a relation.

```text
fact   = groundAtom "."
rule   = atom ":-" atom { "," atom } "."
atom   = predicate "(" term { "," term } ")"
term   = Variable | symbol | integer | quotedString
```

Use uppercase identifiers for variables and lowercase identifiers for predicates and symbols. Variables are local to one rule. All head variables must appear in the body. The binder reports “unbound head variable X” at an unsafe head and “inconsistent arity for p” at a mismatched atom. Treat symbols, strings and exact signed integers as distinct tagged values. Repeated variables impose equality even within one atom. Constants in the head can construct a result tuple. Facts and rule conclusions are sets, so repeated derivations contribute one result.

There are no constructors that manufacture new domain elements during recursion. For a finite active domain D and a predicate of arity k there are at most |D|^k different tuples. Every productive round adds a tuple. That gives a termination argument without an arbitrary iteration limit.

## Separate the compiler from the running database

```text
rules + schemas -> bound program -> dependency graph
                                         |
                                 ordered components
                                         |
planning policy ------------------> join plans
                                         |
                                   executable plan
                                   /             \
                         database A            database B
                          facts, indexes, deltas per instance
```

An immutable plan can serve two databases. A database owns its base facts, derived relations, indexes and version. Parsing initial facts should separate them from the compiled rules so later edits avoid parsing. Changing the plan policy can rebuild join orders. Changing one fact should only touch an instance.

Read `apps/query/src/compile.ts` for an explicit policy dependency and `apps/query/src/planner.ts` for planning over bindings. Q1 models bags, nulls and statistics. Applying those semantics directly to a recursive set would count several witnesses for one tuple and could prevent convergence. The reusable concepts are variable binding, the toolkit graph and explicit cost inputs. Start with a Datalog relation store.

### Proposed API

```ts
const g = datalog.compiler(source)
const components = g.get('components')
const plans = g.stages().get('plans')
const db = datalog.open(g.get('program'))
db.apply(batch => batch.insert('edge', 'd', 'a'))
const paths = db.relation('path').rows()
const changes = db.changes('path')
db.apply(batch => batch.remove('edge', 'd', 'a'))
```

The sketch uses symbols for bare string arguments. Provide explicit constructors for quoted strings and integer literals. The batch callback records edits immediately, then the instance applies them together. Resolve repeated edits to the same fact in callback order. Expose net additions and removals relative to the previous completed batch. An existing fact inserted twice has no second effect. Copy returned rows or expose immutable snapshots.

## Bind dependencies before ordering joins

In `src/resolve.ts` intern predicates and scope variables by rule. A bound atom keeps predicate ID, ordered term vector, source span and body occurrence ID. Two references to `path` can use different indexes and different delta versions. A predicate ID alone cannot distinguish them.

In `src/components.ts` draw an edge from each head to every body predicate. Use `tk.view.graph` and `tk.std.scc` in `packages/toolkit/src/std/graph.ts`. Include disconnected predicates by enumerating all nodes. Verify the order with a base, an intermediate relation and a consumer. Dependencies must be complete before a consumer begins. Compute reverse edges for update propagation.

- A singleton without a self-reference runs once after its inputs stabilize.
- A self-reference or a multi-relation component needs a simultaneous fixed point.
- A rule with no body atom in its own component supplies initial rows. An empty seed for the entire component yields no rows.

The simplest alternative is to evaluate every rule until the whole program stops changing. That works for positive rules but repeats independent groups and hides which input invalidated which result. Components make the update boundary explicit.

## Plan one rule

The logical IR is a head projection over a conjunction of atoms. The physical IR is a sequence of scans, keyed probes, local equality tests and a distinct insert. Store the source occurrence on each step. Choose an order once per variant with a deterministic tie break. Begin with the atom exposing the most bound columns, then prefer shared variables. Use original position for ties. Compare with source order on actual data before adding cardinality estimates.

```text
path(X,Z) :- path(X,Y), edge(Y,Z)

scan delta(path) as (X,Y)
    probe edge index on column 0 with Y
        bind Z from edge column 1
        emit (X,Z) into next(path)
```

Inspect `apps/minikanren/src/tables.ts` for `buildIndex` and `probe`. Its tables are immutable and probes depend on logical substitutions. This runtime needs changing relations and already-bound fields. Use nested maps keyed by typed values or interned IDs for tuple membership and index prefixes. Avoid delimiter concatenation, which can conflate strings and tuple boundaries. Build only the indexes that selected plans use. Keep the canonical row set as the source of truth.

For `edge(X,X)`, checking previously bound columns alone misses the equality inside a row. Bind the first X and compare the second before continuing. For a disconnected body, a cross product can be necessary. Preserve it and expose its work in the plan.

## Semi-naive recursion

Let old mean all rows before the last additions, delta the last additions, and current their union. Within a round the three views are immutable. For each recursive rule, choose each recursive body occurrence in turn as the first occurrence that consumes a new row.

```text
for each component in dependency order:
    old = empty relations
    delta = distinct seed results
    while any delta is nonempty:
        current = union(old, delta)
        next = empty sets
        for each recursive rule:
            for each recursive occurrence i:
                occurrences before i read old
                occurrence i reads delta
                later occurrences read current
                evaluate plan into next[head]
        delta = next minus current per predicate
        old = current
    publish old
```

“Before” means logical body order, independent of the physical order selected for the join. Atoms outside the component read their completed relations. For `path(X,Z) :- path(X,Y), path(Y,Z)` the two variants use delta × current and old × delta. A pair of new rows appears in only the first variant. Evaluating only delta × delta would lose paths that join new and old rows. Distinct projection is still necessary because different witnesses can yield the same head.

### What the probe measured

The ticket script counts one indexed edge lookup per path used as the left operand, including the terminal round. For the three-edge chain the cumulative sizes are 3, 5 and 6. Rescanning the full relation costs 14 lookups. The frontiers contain 3, 2 and 1 rows, giving six. With four edges the comparison is 30 versus ten. This arithmetic assumes an indexed linear recursion. It excludes index construction, output deduplication and elapsed time. Record those separately in the implementation.

## Incremental updates

Insertions into external relations require more than resuming the last internal frontier, which is empty at convergence. Inserting `edge(d,e)` must extend the old paths ending at d even though no path was pending. Save the before and after views of the external relations.

1. Apply net changes to base sets. Mark their dependent components in the reverse graph. Visit them in dependency order.
2. For an insertion-only update, use the first-new-occurrence partition on changed external atoms. Other external inputs read their stable views. Internal atoms initially read the previously completed component. Subtract previously known heads to form a seed.
3. Start the ordinary recursive loop with the prior materialization as old and the seed as delta. External atoms read their new completed versions. Propagate net output differences to dependent components.
4. When an input loses rows, recompute the affected component from empty using the new external inputs, then compare its result with the old materialization. Process mixed batches by this same deletion route whenever a relevant removal survives normalization.

Simple reference counting cannot remove a cycle whose last external support has disappeared. Recomputing only affected components keeps deletion correct and lets independent components survive. Report rows rederived during deletion so the cost is explicit. A more complex deletion algorithm needs evidence that this cost dominates.

## Implementation and review

Build `src/parser.ts`, `resolve.ts` and `components.ts` before `plan.ts`. Add `relation.ts` and `execute.ts` for the mutable state and physical operators, then `incremental.ts` for batch propagation and `index.ts` for the graph. Keep static explanations on `stage.doc(...)` and actual scan counts on a per-run report. Avoid putting mutable facts into a graph input and then changing their contents behind the cache.

Use the same executor for fresh and maintained results. After each batch, independently open a fresh database over the final base set and compare every relation. This tests maintenance but shares the planner. Supplement it with manually enumerated fixtures and a BFS oracle for graph reachability.

- Test duplicate paths in a diamond and deletion of only one witness. Verify a cycle with no remaining seed disappears.
- Test two mutually recursive predicates and a rule with two recursive atoms. Reverse either physical join order and compare the sets.
- Test insertion at the end of the chain, repeated inserts, mixed edits and changes to an unrelated predicate. Inspect component invocations and index probes.
- Measure time to first materialization and time per batch independently. Report tuple attempts, novel rows, index builds and peak live rows. Include dense graphs where planning overhead may outweigh saved work.

## Later

- Stratified negation needs negative dependencies and invalidation of previously absent tuples.
- Aggregates require a defined update algebra.
- Fine-grained deletion maintenance should follow measured recomputation costs.
