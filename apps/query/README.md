# Q1: a SQL subset on the compiler toolkit

`@go-go-golems/ctk-query` compiles Q1, a subset of SQL, to physical query plans and executes them. It is a port of
the query compiler of the compiler-workbench, built on [`@go-go-golems/compiler-toolkit`](../../packages/toolkit):
the plans are toolkit IRs, the optimizer is toolkit rules and passes, the operator choice is a toolkit lowering,
and the reference evaluator and the executor are the `eval` lambdas of the two IRs. For all 40 queries of the
corpus, every stage produces what the workbench produces: the same plans (operator by operator, with the same ids),
the same estimates, join orders, strategy choices and costs, and the same results.

The workbench also checks each optimization step at run time: certificates, evidence, contracts, observation stores,
replay. The port leaves that machinery out. Correctness is established by the tests instead (see Testing).

## Running it

```sh
npm install                                   # once, at the repository root
cd apps/query
npm run q1 -- corpus/shop.sql                 # every stage's plans, the strategy, and the results
npm run q1 -- corpus/shop.sql --query revenue --rows 5
npm run q1 -- corpus/graph.sql --stage physical
npm run q1 -- corpus/star.sql --cost work     # rank the strategies by counted work on a sample database
npm run q1 -- corpus/shop.sql --trace local_orders/n3   # a physical operator's history, back to the SQL
npm test                                      # type-check, then every test (also run by `npm test` at the root)
```

| Option | Meaning |
|---|---|
| `--cost estimate\|work` | What the strategy ranks by: the cost model (default), or the work the executor counts on a sample database with the catalog's row counts. |
| `--choice query\|module` | One strategy per query (default), or one for the whole module. |
| `--query <name>` | Print and run only this query. |
| `--rows <n>` | Print at most `n` rows of each result. |
| `--stage logical\|rewritten\|chosen\|physical` | Print only this stage. |
| `--trace <query>/<id>` | The history of one physical operator: the lowering, each rewrite that touched it, the binder's operator, the SQL line. |
| `--listing` | The toolkit's own listing of the physical module. |

The results are computed on a generated database: the third of `databases(origin, seededRandom(138), 3)` (the first
two are the empty and the one-row database). The workbench's `tools/query.mjs` uses the same database and prints
the same rows and the same work for every corpus query.

`--cost work` executes every alternative of every query on a database of the catalog's row counts. The naive
alternative is a nested loop over all tables: on `graph.sql` (100 000 edges) that does not finish in reasonable time.
Divide the `ROWS` of the `STATS` statements first (the tests divide them by 200).

## The language

A source file is a sequence of statements, each ending in `;`. Keywords are case-insensitive; `--` starts a comment.

```sql
CREATE TABLE orders (id INT NOT NULL, customer INT NOT NULL, amount INT NOT NULL, day INT NOT NULL,
                     PRIMARY KEY (id));
STATS orders ROWS 200000 NDV (customer 4800, day 365) RANGE (day 1 365) NULLS (customer 0);

QUERY revenue AS
SELECT c.city, COUNT(*) AS n, SUM(o.amount) AS revenue
FROM customers c JOIN orders o ON o.customer = c.id
WHERE o.day >= 3 AND c.city <> 'Oslo'
GROUP BY c.city
ORDER BY revenue DESC;
```

- **Tables.** `CREATE TABLE name (column TYPE [NOT NULL | NULL], …, [PRIMARY KEY (column, …)])`. The types are
  `INT` (the safe integers of a double), `FLOAT` (binary64), `STRING` and `BOOL`. Columns are nullable unless declared
  `NOT NULL`; a key column is never NULL.
- **Statistics.** `STATS table ROWS n [NDV (column n, …)] [NULLS (column fraction, …)] [RANGE (column low high, …)]`.
  They feed the cost model only. Without them a table has one row, every value distinct and no NULLs.
- **Queries.** `QUERY name AS SELECT [DISTINCT] items FROM from [WHERE e] [GROUP BY columns] [HAVING e]
  [ORDER BY e [ASC|DESC], …] [LIMIT n]`.
  - `items`: `*`, or expressions with optional `AS alias`.
  - `from`: tables with optional aliases (`orders o`, `orders AS o`), separated by commas or joined with
    `[INNER] JOIN … ON e`.
  - Expressions: column references (`c` or `t.c`), literals (integers, decimals, `'strings'`, `TRUE`, `FALSE`,
    `NULL`), `+ - *`, unary `-`, the comparisons `= <> < <= > >=`, `AND`, `OR`, `NOT`, `IS [NOT] NULL`, and the
    aggregates `COUNT(*)`, `COUNT(e)`, `SUM`, `AVG`, `MIN`, `MAX`.
  - `ORDER BY` may name output columns by their alias. `LIMIT` requires `ORDER BY`.

The meaning is SQL's, with every corner decided:

- **NULL** is three-valued: a comparison with NULL is unknown, `AND`/`OR`/`NOT` follow Kleene's logic, and `WHERE`,
  `HAVING`, `ON` keep only rows on which the condition is true. `ORDER BY` puts NULL first.
- **Results** are bags; a query with `ORDER BY` returns a list, ties broken by the output columns.
- **Errors are strict**: every operator evaluates its expressions on every row (or pair) it is defined on, and both
  arguments of `AND` and `OR`. Whether a query raises does not depend on the plan. The only runtime error is
  overflow: an `INT` result outside the safe integers, or a `FLOAT` that is not finite.
- **`SUM` and `AVG`** are exactly rounded in the reference evaluator (Shewchuk's exact summation). A hash aggregate
  adds `FLOAT`s in arrival order; its result is within a forward-error bound (Higham, *Accuracy and Stability of
  Numerical Algorithms*, 4.4) of the exact one, and the tests compare it within that bound.

Every parse or binding error carries the line and column of what is wrong: `shop.sql:2:19: unknown column b`.

## The pipeline

```text
source ─ syntax ─ logical ─ rewritten ─ chosen ─ physical ─ rows
```

`compile.ts` builds it as a toolkit stage graph (`tk.graph('q1')`): each stage is a node computed from its
dependencies once, and again only when one of them changes.

| Stage | Source | What it does | Toolkit features |
|---|---|---|---|
| syntax | `parser.ts` | Tokens, then recursive descent; positions on every node. | none: plain code (see below) |
| logical | `bind.ts`, `logical.ts` | Resolves names and types, checks grouping, builds each query as a function of the logical IR (`scan`, `select`, `project`, `join`, `aggregate`, `distinct`, `sort`, `limit`). Operator names are the plan's ids (`n1`, `n2`, …). | `tk.ir` with `tk.frag.cfg`, builders, `b.loc` (each operator records its SQL line), `fn.meta` (output columns, order), `module.meta` (the catalog), `eval` (the reference evaluator), `format` |
| rewritten | `rules.ts` | R7 fold predicates, drop `TRUE` selections, R1 split conjunctions; R2–R6 push selections below joins, aggregates, projections and sorts, or into joins; R8 prune scan columns; R9 remove `DISTINCT` over a grouping. Then every query block in post-order. | `tk.rules` with patterns, as-patterns (`s@select(j@join(E, F))`), guards and replacements; rule sets as passes (`tk.pass(…).rules`); `tk.pass(…).run` for R8 and the ordering; `tk.std.dce`; `tk.seq`; `v.setAttr`, `v.moveTo` |
| chosen | `cost.ts`, `planning.ts`, `dpccp.ts`, `planner.ts`, `lower.ts`, `compile.ts` | Per query, the cheapest of three alternatives: *optimizer* (join order by DPccp up to ten tables, greedy above, then operators by the cost table), *syntactic* (the binder's join order, operators by the cost table), *naive* (nested loops, sort aggregation). | `tk.analysis` (cardinality estimates, operator shapes; cached per revision), `tk.pass(…).run` (join order: `fn.builder`, `replaceWith`), `tk.attr` (the decided operator of each join and aggregate, a side table that clones copy), `tk.choose(…, { per: 'fn' })` |
| physical | `lower.ts`, `physical.ts` | Each logical operator becomes a physical one: `seqscan`, `filter`, `project`, `nljoin`, `hashjoin`, `mergejoin`, `hashagg`, `sortagg`, `hashdistinct`, `sort`, `limit`; enforcer sorts where an operator needs an order its input lacks. | `tk.lower(Logical, Physical)`: one case per op, names and origins carried over |
| rows | `physical.ts` | The executor: the physical ops' `eval`, counting work in rows touched. | `module.run(query, [], ctx)` |

`normal-form.ts` renders a query in its SPJ normal form: each maximal block of scans, selections and joins as its
leaves and its set of conjuncts (a block is, as a bag, the product of its leaves filtered by its conjuncts). Join
ordering rebuilds blocks over the same leaves and conjuncts, so it keeps the normal form; the workbench checked
every step with it at run time, the port keeps it as an analysis (`normalForm`) and a test oracle.

`cost.ts` is System R's estimator (Selinger et al., 1979) with the independence assumption, and a cost table in rows
touched: the executor counts exactly the quantities the table estimates, so with the true row counts the estimated
cost of a plan is its counted work.

Every value keeps its history. `--trace` prints it: for a hash join of `local_orders`, the lowering, the rule that
moved a selection into the join, the conjunction the normalizer split, and the `WHERE` line of the source.

### Where the toolkit did not fit

- **The parser** is hand-written. The toolkit has no parser generator, and a recursive-descent parser with positions
  is short.
- **Scalar expressions** (predicates, projections, keys) are immutable data in `any` attributes, not toolkit values.
  A toolkit expression graph is mutable and belongs to one builder: conjuncts taken from two predicates would need
  copies, and a graph shared by a module and its clone (attributes are copied shallowly) would change in both.
- **`eval` gets arguments and attributes, not the value.** The evaluator needs the static column types (an `INT`
  overflow raises, a `FLOAT` one does not), so the relations that flow between operators carry their types.
- **Evaluation order is block order.** `module.run` evaluates a block's values in order, dead ones included. The
  rewrites leave operators where the rules insert them, so a `sequence` pass puts each query in post-order, which
  is the order of the workbench's recursive executor and decides which error, and how much counted work, a failing
  query reports.
- **A merge join's enforcer sorts run only when both inputs have rows.** Under block-order evaluation the sort
  would run first; an enforcer's `eval` therefore returns its input with the order still pending, and its consumer
  sorts it. A merge join sorts only when neither side is empty.
- **The lowering does not carry `meta`.** `lower()` copies the catalog and each query's output columns.

Two toolkit features were added for this application: as-patterns in rules, and `tk.choose` per function.

## Testing

`npm test` type-checks, runs every test, then runs `test/checks.test.ts` again with the toolkit's checks on
(`TK_CHECKS=1`: every pass, rule application and lowering verifies the IR it leaves).

- `test/reference.test.ts` compares every stage with the workbench, for every corpus query: the binder's plan and
  estimates, the rewritten plan, the planner's join orders, the strategy's choice and costs (by estimate and by
  counted work), the physical plan with per-operator costs, and the reference evaluator's results on 40 generated
  databases. The fixtures in `test/reference/` come from the workbench (commit 49c5da5) through the ticket script
  `ttmp/2026/12/05/CTK-003--*/scripts/02-reference-outputs.mjs`.
- `test/differential.test.ts` executes the plans of every alternative, of the rule planner, of the unoptimized
  plan and of the compiler (ranked both ways) on 100 random databases per schema and on every database with at most
  one row per table (36 of the 40 queries; the other four have too many such databases), against the reference
  evaluator: the same rows, or the same error.
- `test/normal-form.test.ts`: the join-order pass keeps every query's normal form (it reorders 11 of the 40), and
  the normal form changes when a conjunct is dropped.
- `test/language.test.ts`: source errors and their positions, three-valued logic, exact sums and overflow, a
  provenance trace, and the CLI.

## Files

| File | Contents |
|---|---|
| `src/model.ts` | Types: catalog, expressions, values, errors |
| `src/parser.ts`, `src/bind.ts` | Source to logical module |
| `src/expr.ts`, `src/scalar.ts`, `src/values.ts`, `src/numerics.ts` | Expressions: typing, folding, evaluation, three-valued logic, exact sums and bounds |
| `src/logical.ts` | The logical IR and the reference evaluator |
| `src/rules.ts` | Rewrite rules and passes |
| `src/normal-form.ts` | The SPJ normal form |
| `src/plan.ts`, `src/cost.ts` | Plan walks, operator shapes, estimates, the cost table |
| `src/planning.ts`, `src/dpccp.ts`, `src/planner.ts` | Blocks, DPccp, join order, operator choice |
| `src/lower.ts`, `src/physical.ts` | Lowering, the physical IR and the executor |
| `src/compile.ts` | The stage graph and the strategy |
| `src/generate.ts`, `src/compare.ts` | Test databases, result comparison |
| `src/print.ts`, `src/cli.ts` | Plan printing, the command line |
| `corpus/*.sql` | Four schemas, ten queries each (from the workbench) |
