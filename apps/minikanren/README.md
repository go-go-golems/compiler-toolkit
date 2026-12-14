# CTK miniKanren

A query describes constraints on unknown values. The compiler expands nonrecursive relations into a finite instruction graph. It uses the compiler toolkit's dataflow solver to decide where a unification can safely omit the occurs check, the traversal that prevents a variable from containing itself. Both plans use one executor.

Run `npm run -s example -w apps/minikanren` at the repository root after installing the npm workspaces. The example also demonstrates a branch where the compiler must retain a check.

## A complete query

```ts
import { compile, eq, either, fresh, list, run, show, v } from '@go-go-golems/ctk-minikanren';

const q = v('q'), x = v('x');
const graph = compile({
  names: ['q'],
  body: fresh(['x'],
    either(eq(x, 'red'), eq(x, 'blue')),
    eq(q, list(x)),
    eq(x, 'red')),
});
const { answers, work } = run(graph.get('specialized'));
console.log(answers.map(tuple => tuple.map(show))); // [ [ '(red)' ] ]
```

Both choices bind x to a concrete symbol. The subsequent equality makes q a one-element list. The final test discards the blue solution. Even though x can have two different values at the join, every path provides a fully determined value. This weaker property is sufficient to skip checking whether x contains q.

## Source language and plans

The public entry point is [src/index.ts](src/index.ts). Queries are trusted, closed constructor trees. Each query has distinct output names, a body and an optional map of named relations. Relation parameters are distinct and a relation body may refer to its parameters and its own fresh binders. The call graph must be acyclic. Inputs are finite trees that fit the host's stack and memory, including expansion of the relation calls and the complete answer set.

- A `Term` is a symbol (a string), an exact integer (a BigInt), the empty list (`null`), a logic variable `v(name)` or a `pair(head, tail)`. `list(...items)` constructs a proper list. A `Value` has numeric variable IDs. Reification starts their numbering anew in each output tuple. `show` prints simple symbols and fixture terms using Racket notation. Use the structured values to distinguish arbitrary symbol spellings from printed variable names.
- `eq(a,b)` unifies terms. `both(...goals)` runs goals in sequence. `either(...goals)` enumerates ordered alternatives. The empty cases are `succeed` and `fail`. `fresh(names,...goals)` introduces new, possibly shadowing binders. `call(name,...terms)` instantiates a relation with a new scope for each invocation.
- [compile(query)](src/compile.ts) returns a lazy `tk.graph`. `get('checked')` resolves names and lowers the goals. `get('specialized')` labels individual unifications using [ground.ts](src/ground.ts). Each annotation identifies the operand proved ground and the original goal path. The specialized plan also exposes `visits`, the solver's instruction visits. Treat queries and cached plans as immutable. Use `set('query', replacement)` to change the graph input.
- [run(plan)](src/execute.ts) executes a compiler-produced plan and returns all answers in depth-first order, retaining duplicates. `answers` is an array of tuples in query-name order. Each call starts a new substitution. Plans are internal executable objects, unsuitable for untrusted input.

## Dataflow and proof validation

Each node has an integer instruction index. Both arms of a choice continue into the same suffix, so the continuation is a join. The analysis tracks a set of *possibly open* variables. Start with every variable in the set, take a union at joins and remove all variables of an equality when either side is known ground. If unification fails there is no successor. On success the other side denotes that same ground value. This transfer is monotone and permits direct use of `tk.lattice.sets`. Acyclic expansion makes one reverse-postorder traversal sufficient. The compiler marks checks using incoming facts only.

The mixed example leaves x open on one arm. At the join, unifying x with a list containing x must fail even on that arm. [unify.ts](src/unify.ts) dereferences aliases before descending into terms, preserving the finite-tree invariant. In toolkit checks mode the executor additionally reifies every claimed ground operand in its current substitution and verifies that no variable remains. This extra observation has separate counters.

## Measured work

`work.attempts` counts candidate bindings, including rejected cycles. `checks` counts occurrences of the cycle guard. `visits` counts term nodes inspected by those checks. `lookups` counts inspected substitution records including answer reification. The example produced the following deterministic counts.

| Red query policy | Attempts | Checks | Visits | Lookups |
|---|---:|---:|---:|---:|
| Checked | 4 | 4 | 8 | 11 |
| Specialized | 4 | 0 | 0 | 9 |

[The work study](../../ttmp/2026/12/13/CTK-MK-001--hosted-minikanren-optimization/sources/work.csv) varies list length and whether the tail variable is open. The checked guard visits two nodes per list element plus the final tail. Proving the entire list ground removes that traversal. For an open tail both plans pay the same guard cost and the specialized compiler still visits two instructions. This is an example of an analysis with no dynamic benefit. These are structural counts, not measured elapsed times.

## Reference and validation

The [fixture generator](../../ttmp/2026/12/13/CTK-MK-001--hosted-minikanren-optimization/scripts/03-fixtures.rkt) ran on [hosted miniKanren at 867755c](https://github.com/michaelballantyne/hosted-minikanren/tree/867755c61acd064a07dfcfd0849b01a70f315bed) using Racket 8.10. To regenerate [the answers](test/answers.json) from the repository root, run the ticket's `scripts/02-reference.sh` with `sh`. It fetches exact revisions into a temporary folder and uses Racket's extra collection paths without installing user packages. Normal tests need no Racket or network access.

[The suite](test/queries.test.ts) compares all 14 answer multisets against Racket. Search order differs for nested choices, but multiplicity must agree. Both CTK policies must return exactly the same ordered tuples. Additional cases exercise shadowing, cycle prevention, branch isolation, call expansion, join proofs and shared display identities. Run the repository's Gate test event against the branch start. The workspace registers both check modes on x64 and arm64.

This experiment isolates a conservative specialization described in [the design guide](../../ttmp/2026/12/13/CTK-MK-001--hosted-minikanren-optimization/design-doc/01-compiling-relational-goals-with-safe-specialization.md). Recursive relations, suspended fair search, disequality constraints and arbitrary host-language extensions would require additional semantics.
