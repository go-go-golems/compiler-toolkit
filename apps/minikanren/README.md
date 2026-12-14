# CTK miniKanren

A query describes constraints on unknown values. The compiler expands nonrecursive rules and selects indexes for shared fact tables in a finite instruction graph. It uses the compiler toolkit's dataflow solver to decide where a unification can safely omit the occurs check, the traversal that prevents a variable from containing itself. Both plans use one executor.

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

## A three-week on-call rotation

A team of six engineers covers a rotating set of four services. Each engineer has a set of qualifications and a personal leave calendar. The team needs one qualified and available engineer per day. Each assignment requires two intervening days of rest before another assignment for that engineer. The horizon starts with no prior commitments. We ask for every feasible roster, without preferring one solution over another.

[The calendar](examples/on-call.json) uses one-based day numbers, unique engineer IDs, distinct skills per person and a repeating service week. [The query builder](examples/roster.ts) accepts that calendar and a horizon. From the repository root, run the measurement example with

```sh
node --conditions=ctk-source apps/minikanren/examples/schedule.ts
```

The builder uses three *extensional relations*, meaning named relations whose definitions are the actual ordered rows of facts. The compiler checks arity and atomic fields once per referenced table before specializing any scans. Each has `params` for column names and `rows` containing immutable tuples of the declared arity. A table field may be a symbol, BigInt or nil. The same `call` syntax accepts a table or a user-defined relation body. A successful lookup unifies all arguments with one tuple. Two identical rows produce two answers. The example shares its data across all day assignments.

```text
assign(day, service, engineer)
    qualified(service, engineer)
    available(day, engineer)
distinct(engineer, assignment two days earlier)
distinct(engineer, assignment one day earlier)
```

The first two days use only the existing history. Consider day one. The service is `api`. The first relation finds Ada, Ben and Cam. Ben is off, leaving two possible prefixes. Later constraints may remove either prefix. On the fifteenth day only Ada is available for the required service. The number of feasible prefixes falls from 12,864 at day fourteen to 2,976 at day fifteen.

### Choosing physical access paths

A table appears in the compiled plan as a `scan` instruction that refers to the original data. The checked plan examines every row. During specialization, the incoming dataflow set determines which argument columns must be ground. A nonempty ordered column set selects a shared [index](src/tables.ts) for this table and key pattern. Each component has its own map, preserving the identity of exact integers, symbols and nil. Matching rows are retained in declaration order. All remaining arguments still unify against the candidate row, including repeated variables. Each successful match grounds all its arguments.

```text
qualified[service]      -> possible staff IDs
available[day,person]   -> keep this branch if present
distinct[today,earlier] -> enforce rest on this branch
```

The two-argument probes become possible because qualification has already bound the current worker. Earlier days have also bound the previous workers. The 21-day plan uses 81 calls to these tables and a single accepting instruction. All calls reuse three indexes. When no argument is grounded, the specialized plan still scans the full table. [Table tests](test/tables.test.ts) exercise this case, duplicate rows, typed keys, key reuse, empty relations and repeated arguments.

| Days | Complete schedules | Full-scan candidate rows | Indexed candidate rows | Probes |
|---|---:|---:|---:|---:|
| 7 | 136 | 39,480 | 1,451 | 1,316 |
| 14 | 12,864 | 6,250,875 | 158,131 | 145,268 |
| 21 | 23,808 | 27,942,936 | 528,979 | 505,172 |

`work.rows` counts rows offered to unification, and `work.probes` counts index lookups including misses. At 21 days physical selection reduced candidate rows by a factor of 52.8. Both routes still attempted 199,809 bindings. Specialization removed all 199,809 cycle checks, but execution still examined 10,554,997 substitution records. The [measurements](../../ttmp/2026/12/13/CTK-MK-001--hosted-minikanren-optimization/sources/roster.csv) omit elapsed time and index construction costs. As the number of feasible schedules grows, collecting them all can dominate memory use.

### Independent verification

[The roster tests](test/roster.test.ts) compare every CTK answer in order between strategies, then compare a sorted SHA-256 digest and count with a [reference fixture](test/roster.json). To regenerate it from the repository root with Racket, Git and Python, use a new working directory for the pinned collections.

```sh
ticket=ttmp/2026/12/13/CTK-MK-001--hosted-minikanren-optimization
work=$(mktemp -d)
sh "$ticket/scripts/02-reference.sh" "$work"
python3 "$ticket/scripts/07-roster-reference.py" "$work"
```

[The generator](../../ttmp/2026/12/13/CTK-MK-001--hosted-minikanren-optimization/scripts/07-roster-reference.py) runs hosted miniKanren with native disequality between assignments. It also enumerates prefixes in Python by checking eligibility, leave and recent history directly. It compares both complete sorted sets of rows with duplicates retained before writing a fixture. Canonical rows use single spaces between ASCII IDs and one newline per assignment sequence. No production calendar data is required.

## Reference and validation

The [fixture generator](../../ttmp/2026/12/13/CTK-MK-001--hosted-minikanren-optimization/scripts/03-fixtures.rkt) ran on [hosted miniKanren at 867755c](https://github.com/michaelballantyne/hosted-minikanren/tree/867755c61acd064a07dfcfd0849b01a70f315bed) using Racket 8.10. To regenerate [the answers](test/answers.json) from the repository root, run the ticket's `scripts/02-reference.sh` with `sh`. It fetches exact revisions into a temporary folder and uses Racket's extra collection paths without installing user packages. Normal tests need no Racket or network access.

[The suite](test/queries.test.ts) compares all 14 answer multisets against Racket. Search order differs for nested choices, but multiplicity must agree. Both CTK policies must return exactly the same ordered tuples. Additional cases exercise shadowing, cycle prevention, branch isolation, call expansion, join proofs and shared display identities. Run the repository's Gate test event against the branch start. The workspace registers both check modes on x64 and arm64.

This experiment isolates a conservative specialization described in [the design guide](../../ttmp/2026/12/13/CTK-MK-001--hosted-minikanren-optimization/design-doc/01-compiling-relational-goals-with-safe-specialization.md). Recursive relations, suspended fair search, disequality constraints and arbitrary host-language extensions would require additional semantics.
