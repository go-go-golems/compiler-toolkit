# Q1: a SQL subset, compiled with the compiler toolkit

[Run a query](#running-it) · [Language](#the-language) · [Query pipeline](#how-the-compiler-works) · [Stage graph](#the-stage-graph) · [Source map](#source-layout)

Q1 is a subset of SQL: tables with keys and statistics, and named `SELECT` queries with joins, grouping, `DISTINCT`,
ordering and limits, under SQL's bag semantics and three-valued logic. This package compiles a Q1 file the way a
database's query compiler does. It binds each query to a logical plan, rewrites the plan, orders the joins by
estimated cost, chooses an algorithm for every operator, and executes the resulting physical plan. Every stage is
built on [`@go-go-golems/compiler-toolkit`](../../packages/toolkit). The plans are toolkit IRs, the optimizer consists
of toolkit rules, passes and analyses, the operator choice is a toolkit lowering, and the executor is the `eval`
function of the physical IR's ops.

Here is a query from the corpus over a star schema: sales, with products and their categories, and buyers.

<!-- code: corpus/star.sql "QUERY member_categories AS" 4 -->
```sql
QUERY member_categories AS
SELECT c.label, COUNT(*) AS n FROM sales f JOIN products p ON f.product = p.id
JOIN categories c ON p.category = c.id JOIN buyers b ON f.buyer = b.id
WHERE b.segment = 'member' GROUP BY c.label ORDER BY n DESC, c.label;
```

The command below compiles the file and prints, for this one query, the physical plan with the estimated rows and
cost of every operator, the strategy the compiler chose, and the first rows of the result. Here the result is
computed on a generated database that has the row counts declared in the file's `STATS` statements.

<!-- q1: corpus/star.sql --query member_categories --stage physical,strategy,results --db sample --rows 5 -->
```text
Physical (rows and cost per operator)

query member_categories (ordered)  output: label ← c.label, n ← n9.n
n10  sort n DESC, label ASC, label ASC, n ASC  [rows 24, cost 120]
n9   └ hashagg group c.label; n = count(*)  [rows 24, cost 1250]
n7     └ hashjoin build right; keys f.product = p.id  [rows 1250, cost 4900]
n5       ├ hashjoin build right; keys f.buyer = b.id  [rows 1250, cost 26850]
n1       │ ├ seqscan sales AS f (product, buyer)  [rows 25000, cost 25000]
n8       │ └ filter b.segment = 'member'  [rows 300, cost 6000]
n6       │   └ seqscan buyers AS b (id, segment)  [rows 6000, cost 6000]
n3       └ hashjoin build right; keys p.category = c.id  [rows 1200, cost 2448]
n2         ├ seqscan products AS p (id, category)  [rows 1200, cost 1200]
n4         └ seqscan categories AS c (id, label)  [rows 24, cost 24]
estimated work 73792

Strategy

per query, by estimated cost
member_categories: optimizer · optimizer 73792, syntactic 168892, naive 38153344

Results

member_categories (17 rows, 74117 work)
["label","n"]
["value 15",254]
["value 4",117]
["value 5",110]
["value 16",102]
["value 9",98]
… 12 more
```

The plan joins `sales` with the filtered `buyers` first and joins `products` with `categories` separately; it is a
bushy tree, not the left-deep order in which the query names its tables. The strategy line says why: of the three
plans the compiler built, the optimizer's costs 73 792 rows touched against 168 892 for the binder's join order and 38
million for nested loops. The executor counted 74 117 rows touched; the cost model estimated 73 792. The sample
database is synthetic: its strings are generated (`value 15`), except the constants the queries compare with
(`'member'`), so that predicates select rows. The rest of this README explains how each of these lines comes about.

## The language

A Q1 file is a sequence of statements, each ended by `;`. Keywords are case-insensitive, and `--` starts a comment.
The tour below is `examples/tour.sql`; its data is `examples/tour.json`.

**Tables and statistics.** `CREATE TABLE` declares columns of four types, `INT`, `FLOAT`, `STRING` and `BOOL`. A
column is nullable unless it is declared `NOT NULL`, and a key column is never NULL. `STATS` gives the planner the
row count of a table and, per column, the number of distinct values (`NDV`), the fraction of NULLs (`NULLS`) and the
range of values (`RANGE`). Statistics affect only cost estimates, never results. A table without them is estimated
at one row, with every value distinct and no NULLs.

<!-- code: examples/tour.sql "CREATE TABLE people" 4 -->
```sql
CREATE TABLE people (id INT NOT NULL, name STRING NOT NULL, city STRING, age INT, PRIMARY KEY (id));
CREATE TABLE visits (person INT NOT NULL, place STRING NOT NULL, spent FLOAT, PRIMARY KEY (person, place));
STATS people ROWS 1000 NDV (city 20) NULLS (city 0.1, age 0.05) RANGE (age 0 100);
STATS visits ROWS 5000 NDV (person 900, place 50);
```

**Queries.** A query is `QUERY name AS SELECT …`. It has the usual clauses: a list of output expressions with
optional `AS` aliases, `FROM` with tables joined by commas or by `[INNER] JOIN … ON`, `WHERE`, `GROUP BY` and
`HAVING`, `ORDER BY` with `ASC` or `DESC`, and `LIMIT`. Expressions are column references (`c` or `t.c`), literals,
`+ - *`, unary minus, the six comparisons, `AND`, `OR`, `NOT`, `IS [NOT] NULL`, and the aggregates `COUNT(*)`,
`COUNT(e)`, `SUM`, `AVG`, `MIN` and `MAX`.

<!-- code: examples/tour.sql "-- NOT (NULL = 'Oslo')" 25 -->
```sql
-- NOT (NULL = 'Oslo') is unknown, not true: a person without a city is in neither query.
QUERY in_oslo AS SELECT name FROM people WHERE city = 'Oslo' ORDER BY name;
QUERY not_in_oslo AS SELECT name FROM people WHERE NOT (city = 'Oslo') ORDER BY name;
QUERY no_city AS SELECT name FROM people WHERE city IS NULL;

-- NULL is a group of its own and sorts first; COUNT(age) skips NULLs, COUNT(*) does not.
QUERY by_city AS
SELECT city, COUNT(*) AS n, COUNT(age) AS aged, AVG(age) AS mean_age
FROM people GROUP BY city ORDER BY city;

QUERY top_spenders AS
SELECT p.name, SUM(v.spent) AS total
FROM people p JOIN visits v ON v.person = p.id
GROUP BY p.name HAVING COUNT(*) > 1
ORDER BY total DESC LIMIT 2;

QUERY places AS SELECT DISTINCT place FROM visits ORDER BY place;

-- INT is the safe integers of a double: a product outside them is an error, on every plan.
QUERY too_big AS SELECT id * 9007199254740991 AS big FROM people;

```

The meaning of these queries is SQL's, with every corner case decided:

- **NULL is three-valued.** A comparison with NULL is *unknown*. `AND`, `OR` and `NOT` follow Kleene's logic, so
  `NOT unknown` is unknown. `WHERE`, `HAVING` and `ON` keep only the rows on which the condition is true. Chen has no
  city, so `city = 'Oslo'` and `NOT (city = 'Oslo')` are both unknown for Chen, and he appears in neither `in_oslo`
  nor `not_in_oslo`.
- **Aggregates skip NULLs.** `COUNT(*)` counts rows, `COUNT(age)` counts non-NULL ages, and `SUM`, `AVG`, `MIN` and
  `MAX` of only NULLs are NULL. NULL forms a group of its own.
- **Results are bags; `ORDER BY` makes them lists.** NULL sorts first. Rows that tie on every key are ordered by the
  output columns, so an ordered result is fully determined. This is why every sort in the plans below carries the
  output columns as extra keys.
- **`LIMIT` requires `ORDER BY`**, for the same reason.
- **`INT` is the safe integers of a binary64 double**, and `FLOAT` is binary64. An `INT` result outside the safe
  integers raises an overflow error, and so does a `FLOAT` result that is not finite. Errors are strict: every
  operator evaluates its expressions on every row it is defined on, so whether a query raises does not depend on the
  plan.
- **`SUM` and `AVG` are exact.** The reference evaluator rounds them exactly (Shewchuk's summation). A hash aggregate
  adds `FLOAT`s in the order the rows arrive, and its result stays within a proven error bound of the exact one. When
  that running sum overflows although the exact one does not, the hash aggregate adds the group again exactly. When
  an operator above decides something with the sum (a `HAVING` that reads it, or an `ORDER BY` that compares on it),
  the planner uses the exact sort aggregate instead.

Running the tour on its data:

<!-- q1: examples/tour.sql --data examples/tour.json --stage results -->
```text
Results

in_oslo (2 rows, 12 work)
["name"]
["Ada"]
["Dana"]

not_in_oslo (2 rows, 12 work)
["name"]
["Brian"]
["Emil"]

no_city (1 rows, 10 work)
["name"]
["Chen"]

by_city (3 rows, 16 work)
["city","n","aged","mean_age"]
[null,1,1,41]
["Bergen",2,1,52]
["Oslo",2,2,32.5]

top_spenders (2 rows, 65 work)
["name","total"]
["Chen",30]
["Ada",16.5]

places (3 rows, 24 work)
["place"]
["harbour"]
["library"]
["museum"]

too_big (error overflow) 2 * 9007199254740991 overflows
```

**Errors.** A parse or binding error names the file, line and column of what is wrong, and the compiler stops. The
binder resolves names (tables, aliases, columns, output aliases in `ORDER BY`) and types every expression. It also
checks grouping: every column outside an aggregate must be grouped.

<!-- code: examples/error.sql "QUERY by_city AS" 3 -->
```sql
QUERY by_city AS
SELECT city, name, COUNT(*) AS n
FROM people GROUP BY city;
```

<!-- q1: examples/error.sql -->
```text
examples/error.sql:4:14: ungrouped column people.name
```

**Grammar.** The parser is a hand-written recursive descent. In the summary below, `{ }` means repetition and `[ ]`
means an optional part.

```text
file       = { statement ";" }
statement  = "CREATE" "TABLE" name "(" element { "," element } ")"
           | "STATS" name "ROWS" int { ("NDV" | "NULLS" | "RANGE") "(" entry { "," entry } ")" }
           | "QUERY" name "AS" select
element    = name ("INT" | "FLOAT" | "STRING" | "BOOL") [ "NOT" "NULL" | "NULL" ]
           | "PRIMARY" "KEY" "(" name { "," name } ")"
entry      = name number [ number ]                     NDV: a count; NULLS: a fraction; RANGE: low high
select     = "SELECT" [ "DISTINCT" ] item { "," item } "FROM" from { "," from }
             [ "WHERE" expr ] [ "GROUP" "BY" column { "," column } ] [ "HAVING" expr ]
             [ "ORDER" "BY" expr [ "ASC" | "DESC" ] { "," … } ] [ "LIMIT" int ]
item       = "*" | expr [ "AS" name ]
from       = table [ [ "AS" ] name ] { [ "INNER" ] "JOIN" table [ [ "AS" ] name ] "ON" expr }
expr       = expr "OR" expr | expr "AND" expr | "NOT" expr
           | sum [ ("=" | "<>" | "<" | "<=" | ">" | ">=") sum | "IS" [ "NOT" ] "NULL" ]
sum        = product { ("+" | "-") product }            product = unary { "*" unary }
unary      = "-" unary | atom
atom       = column | number | string | "TRUE" | "FALSE" | "NULL" | "(" expr ")"
           | ("COUNT" | "SUM" | "AVG" | "MIN" | "MAX") "(" expr ")" | "COUNT" "(" "*" ")"
column     = name [ "." name ]
```

`OR` binds weaker than `AND`, and `AND` weaker than `NOT`. Comparisons do not chain.

## How the compiler works

The compiler is a sequence of stages. Each stage reads the previous one's value and produces a new one.

```mermaid
flowchart LR
  S[source text] -->|parseQuery| T[syntax tree]
  T -->|bindQuery| L["logical plan<br/>(q1.logical IR)"]
  L -->|"rewrites<br/>(tk.rules passes)"| R[rewritten plan]
  R -->|"strategy (tk.choose per query)"| C["chosen plan<br/>+ operator per join, aggregate"]
  C -->|"lower (tk.lower)"| P["physical plan<br/>(q1.physical IR)"]
  P -->|"execute (eval)"| X[rows, work]
  R -.->|optimizer| J["join order (DPccp)"] -.-> C
```

A *logical plan* says what a query computes, as a tree of relational operators: scan (`scan`), selection (`σ`), join
(`⋈`), aggregation (`γ`), projection (`π`), duplicate elimination (`δ`), sort (`τ`) and limit (`λ`). A *physical plan*
says how it is computed. It contains an algorithm for every operator, such as a hash join or a nested-loop join, a
hash aggregate or a sort aggregate. In the toolkit, each kind of plan is an IR. A query is a function with one
block: each operator is a value in that block, its inputs are the value's arguments, and the root is the value the
block returns. Each value is named by its plan id (`n1`, `n7`, …). These ids survive every stage, so the same id
can be followed from the binder to the executor.

The rest of this section follows `member_categories` through every stage.

### Binding: the logical plan

The binder resolves names and types, checks grouping, and builds the plan that SQL's definition describes: the joins
in `FROM` order, `WHERE` as a selection over them, the aggregate, and then the sort.

<!-- q1: corpus/star.sql --query member_categories --stage logical -->
```text
Logical (the binder)

query member_categories (ordered)  output: label ← c.label, n ← n9.n
n10  τ n DESC, label ASC, label ASC, n ASC  [rows 24]
n9   └ γ group c.label; n = count(*)  [rows 24]
n8     └ σ b.segment = 'member'  [rows 1250]
n7       └ ⋈ f.buyer = b.id  [rows 25000]
n5         ├ ⋈ p.category = c.id  [rows 25000]
n3         │ ├ ⋈ f.product = p.id  [rows 25000]
n1         │ │ ├ scan sales AS f (id, product, shop, buyer, day, units)  [rows 25000]
n2         │ │ └ scan products AS p (id, category, brand)  [rows 1200]
n4         │ └ scan categories AS c (id, label)  [rows 24]
n6         └ scan buyers AS b (id, segment)  [rows 6000]
```

Every operator is annotated with its estimated row count. The estimates are discussed below.

The logical IR is defined with `tk.ir`. Each op declares its arity and its attributes, an `eval` that computes its
result, and a `format` for the toolkit's listings. Scalar expressions (predicates, join conditions) are plain
immutable data stored in attributes of type `any`; why they are not toolkit values is explained in "Where the
toolkit did not fit".

<!-- code: src/logical.ts "export const Logical = tk" 29 -->
```ts
export const Logical = tk
  .ir('q1.logical')
  .use(tk.frag.cfg)
  .op('scan', {
    attrs: { table: 'str', alias: 'str', columns: 'any' },
    eval: (_, { table, alias, columns }, ctx: EvalContext): Relation => ({
      ...scanRows(ctx.catalog, ctx.db, table, alias, columns),
      bounded: new Set(),
    }),
    format: v => `scan ${v.attrs.table} AS ${v.attrs.alias} (${list(v.attrs.columns)})`,
  })
  .op('select', {
    args: 1,
    attrs: { pred: 'any' },
    eval: (args, { pred }, ctx) => select(args, pred, ctx),
    format: v => `select ${ref(v)} where ${showExpr(v.attrs.pred)}`,
  })
  .op('project', {
    args: 1,
    attrs: { exprs: 'any' },
    eval: (args, { exprs }, ctx) => project(args, exprs, ctx),
    format: v => `project ${ref(v)}: ${list(v.attrs.exprs.map((x: { id: string; expr: Expr }) => `${x.id} ← ${showExpr(x.expr)}`))}`,
  })
  .op('join', {
    args: 2,
    attrs: { cond: 'any' },
    eval: (args, { cond }, ctx) => join(args, cond, ctx),
    format: v => `join ${ref(v)} on ${showExpr(v.attrs.cond)}`,
  })
```

The ops' `eval` lambdas are the *reference evaluator*. It computes a query's meaning as directly as possible: a join
is a nested loop, a grouping partitions the rows by their grouping values, and a sum is exact. It is too slow to use
as an executor, but it is easy to check against SQL's definition. Every test uses it as the oracle. Running it is
`module.run(query, [], ctx)`.

The binder builds the plan with the IR's builder, one method per op. Before each operator, it records the source
line the operator comes from with `b.loc`, so every later stage can report where an operator came from:

<!-- code: src/bind.ts "    const fn = mod.fn(name, [], b => {" 6 -->
```ts
    const fn = mod.fn(name, [], b => {
      const located = (p: Position) => b.loc(`${file}:${p.line}:${p.column}`, (lines[p.line - 1] ?? '').trim());
      const { root, ...rest } = bindSelect(query, catalog, b, located);
      meta = rest;
      b.loc(null).ret(root);
    });
```

### Rewriting: pushing selections down

The rewrite passes apply algebraic identities until none applies. *Normalize* folds constant predicates and splits
each conjunction into a stack of selections (R7, R1). *Push-selections* moves each selection below a join, an
aggregate, a projection or a sort, or into a join condition (R2–R6). *Prune-columns* drops scan columns that nothing
above reads (R8). *Remove-distinct* deletes a `DISTINCT` above a grouping, which is already duplicate-free (R9).

<!-- q1: corpus/star.sql --query member_categories --stage rewritten -->
```text
Rewritten (normalize, push-selections, prune-columns, remove-distinct)

query member_categories (ordered)  output: label ← c.label, n ← n9.n
n10  τ n DESC, label ASC, label ASC, n ASC  [rows 24]
n9   └ γ group c.label; n = count(*)  [rows 24]
n7     └ ⋈ f.buyer = b.id  [rows 1250]
n5       ├ ⋈ p.category = c.id  [rows 25000]
n3       │ ├ ⋈ f.product = p.id  [rows 25000]
n1       │ │ ├ scan sales AS f (product, buyer)  [rows 25000]
n2       │ │ └ scan products AS p (id, category)  [rows 1200]
n4       │ └ scan categories AS c (id, label)  [rows 24]
n8       └ σ b.segment = 'member'  [rows 300]
n6         └ scan buyers AS b (id, segment)  [rows 6000]
```

The selection `b.segment = 'member'` reads only `buyers`, so it moved below the join, onto the scan of `buyers`. The
join's estimated output dropped from 25 000 rows to 1 250, because the join now receives 300 buyers instead of 6
000. The scans lost the columns no operator reads.

Each identity is a toolkit rule: a pattern over operators, a guard, and a replacement. The pattern
`s@select(j@join(E, F))` uses *as-patterns*. It binds the selection to `s`, the join below it to `j`, and the join's
inputs to `E` and `F`, so the guard and the replacement can read all four. The guard enforces Q1's semantics: a
predicate may move only if it is *safe*, meaning it contains no arithmetic, because only arithmetic can raise an
error, and moving an expression changes the rows it is evaluated on.

<!-- code: src/rules.ts "  // R2: σ_p(E ⋈_c F)" 8 -->
```ts
  // R2: σ_p(E ⋈_c F) → σ_p(E) ⋈_c F when p reads only E's columns; p and c safe
  .rule('push-selection-join-left')
  .match('s@select(j@join(E, F))')
  .when(({ s, j, E }) => subset(reads(s.pred), columnsOf(E)) && safe(s.pred) && safe(j.cond))
  .to(({ s, j, E, F }, b) => {
    const pushed = b.origin(s).select(E, { pred: s.pred }).named(name(s));
    return b.origin(j).join(pushed, F, { cond: j.cond }).named(name(j));
  })
```

The replacement keeps the ids of the operators it moves (`named(name(s))`), and `b.origin(j)` records which operator
each new value stands for. A set of rules is a pass (`tk.pass(name).rules(set)`). The toolkit's driver applies the
rules until none fires, and `tk.std.dce` then removes the operators that nothing uses any more.

### Estimating: an analysis

The cost-based stages need an estimated row count for every operator. These estimates are System R's (Selinger et
al., 1979). A scan has its table's row count. A selection multiplies its input's rows by the selectivity of its
predicate, which is 1/NDV for an equality with a constant and a fraction of the declared range for a range
predicate. A join multiplies its inputs' row counts by the selectivity of its condition, which is
1/max(NDV, NDV) for a key equality. The model assumes the predicates are independent of one another. The
estimates are a toolkit *analysis*, a function of a query function that the toolkit caches until the function
changes:

<!-- code: src/cost.ts "export const cardinality = tk.analysis" 1 -->
```ts
export const cardinality = tk.analysis('cardinality', fn => estimatePlan(root<PlanNode>(fn), catalogOfFn(fn)));
```

`fn.get(cardinality)` returns the estimates. They are what the plans above print in brackets, and what the join
planner, the operator planner and the cost function read.

### Ordering the joins: DPccp

A maximal tree of selections and joins is a *block*. As a bag, a block equals the product of its leaves filtered by
all of its conjuncts, so any join tree over the same leaves that applies the same conjuncts computes the same rows.
The planner searches these trees for the cheapest one. For blocks of up to ten tables it uses DPccp (Moerkotte and
Neumann, VLDB 2006). DPccp is a dynamic program over the *join graph*, which has a vertex for each leaf and an edge
for each conjunct that relates two leaves. It enumerates every pair of a connected set of leaves and a connected
complement adjacent to it, exactly once, so it never builds a cross product the graph does not require. For larger
blocks the planner switches to a greedy ordering, and it does not reorder blocks of more than 30 tables, the width
of its leaf sets.

<!-- q1: corpus/star.sql --query member_categories --stage joins -->
```text
Join order (each block of selections and joins, as the optimizer alternative plans it)

query member_categories
block n7, 4 tables, planned by dpccp
  as bound  ((f ⋈ p) ⋈ c) ⋈ b  [cost 167522]
  chosen    (f ⋈ b) ⋈ (p ⋈ c)  [cost 72422, rows 1250]
```

The block of `member_categories` has four leaves and three edges: `f–p`, `p–c` and `f–b`. The binder's tree costs
167 522 rows touched. The cheapest tree joins `sales` with the 300 member buyers, joins `products` with
`categories`, and joins the two results, for 72 422. The dynamic program's inner loop combines the best plans of
the two sides of each pair and keeps the cheaper plan for their union:

<!-- code: src/planner.ts "    const table = new Map<number, Item>(leaves.map(x => [x.mask, x]));" 10 -->
```ts
    const table = new Map<number, Item>(leaves.map(x => [x.mask, x]));
    const pairs = csgCmpPairs(renumbered)
      .map(([a, b]) => [back(a), back(b)] as const)
      .sort((x, y) => bits(x[0] | x[1]) - bits(y[0] | y[1]));
    for (const [a, b] of pairs) {
      const item = join(table.get(a)!, table.get(b)!);
      const known = table.get(item.mask);
      if (!known || item.cost < known.cost) table.set(item.mask, item);
    }
    best = table.get(all)!;
```

A block is not reordered when that could change the result. One case is a conjunct that can raise an error, which
means one with arithmetic: in another tree it would be evaluated on other rows, and could raise where the bound tree
does not, or the other way round. The other case is a block whose row order reaches the output, because the query is
ordered or limited and no sort between the block and the output orders by every output column. The planner then
prints the reason instead of a tree, for example
`block n5, 3 tables: not reordered, a conjunct can raise (arithmetic): a reordering evaluates it on other rows`
for a join `ON a.v + 1 = b.id`. No corpus query is refused; `test/language.test.ts` checks the refusal on a small
query.

The pass that applies the chosen tree is an ordinary toolkit pass. It rebuilds the block's operators with a builder
placed before the block's root, then replaces the root with the new tree:

<!-- code: src/planner.ts "export const joinOrder = (options" 8 -->
```ts
export const joinOrder = (options: { readonly dpLimit?: number } = {}) =>
  tk
    .pass('join-order')
    .doc({ summary: 'reorder the joins of each select-join block by DPccp and the cost table' })
    .run(fn => {
      const f = fn as LogicalFn;
      if (rebuild(f, planJoins(f, options)).length) tk.std.dce.applyTo(f);
    });
```

After the pass, the plan has the new shape. The block's root keeps its id, `n7`, and a selection keeps the id of the
operator its predicate came from, `n8`. A rebuilt join that covers the same tables as an old join keeps that join's
id. Here neither inner join does, so they take the remaining old ids: `n5` now names `sales ⋈ buyers` and `n3` names
`products ⋈ categories`. An id is a name; what an operator stands for is recorded in its origin (see Provenance).
The rebuild follows the workbench's id rules exactly, so the plans can be compared with the workbench's line by line.

<!-- q1: corpus/star.sql --query member_categories --stage chosen -->
```text
Chosen (per query, the plan of the cheapest alternative)

query member_categories (ordered)  output: label ← c.label, n ← n9.n
n10  τ n DESC, label ASC, label ASC, n ASC  [rows 24]
n9   └ γ group c.label; n = count(*)  [rows 24]
n7     └ ⋈ f.product = p.id  [rows 1250]
n5       ├ ⋈ f.buyer = b.id  [rows 1250]
n1       │ ├ scan sales AS f (product, buyer)  [rows 25000]
n8       │ └ σ b.segment = 'member'  [rows 300]
n6       │   └ scan buyers AS b (id, segment)  [rows 6000]
n3       └ ⋈ p.category = c.id  [rows 1200]
n2         ├ scan products AS p (id, category)  [rows 1200]
n4         └ scan categories AS c (id, label)  [rows 24]
```

### Choosing a strategy: `tk.choose` per query

The compiler does not trust its join planner blindly. For each query, it builds three complete alternatives and keeps
the cheapest:

- **optimizer**: the planned join order, then the cheapest operator for each join and aggregate by the cost table.
- **syntactic**: the binder's join order, with operators chosen by the cost table.
- **naive**: nested loops and sort aggregation everywhere.

Each alternative is a pass over a clone of the module. `tk.choose` with `per: 'fn'` evaluates the cost of each
alternative for each function separately and keeps the winner for each. The first alternative wins a tie.

<!-- code: src/compile.ts "export const alternatives = () => [" 12 -->
```ts
export const alternatives = () => [
  tk
    .pass('optimizer')
    .doc({ summary: 'the planned join order, then the cost planner' })
    .run(fn => {
      joinOrder().applyTo(fn);
      sequence.applyTo(fn);
      plan('cost').applyTo(fn);
    }),
  tk.pass('syntactic').doc({ summary: "the binder's join order, the cost planner" }).run(fn => void plan('cost').applyTo(fn)),
  tk.pass('naive').doc({ summary: 'nested loops and sort aggregation' }).run(fn => void plan('naive').applyTo(fn)),
];
```

<!-- code: src/compile.ts "export function strategy(" 6 -->
```ts
export function strategy(origin: LogicalModule, policy: QueryPolicy = {}) {
  const cost = queryCost(policyParams.cost.read(policy.cost), origin);
  if (policyParams.choice.read(policy.choice) === 'module')
    return tk.choose(alternatives(), m => m.fns.reduce((total, f) => total + cost(m, f.name), 0));
  return tk.choose(alternatives(), (f: Fn<any>) => cost(f.module!, f.name), { per: 'fn' });
}
```

A cost is the estimated cost of the alternative's physical plan, so the cost function lowers each clone and adds up
the plan's operator costs. With `--cost work` it instead executes each plan on a sample database and counts the work.

<!-- q1: corpus/star.sql --query member_categories --stage strategy -->
```text
Strategy

per query, by estimated cost
member_categories: optimizer · optimizer 73792, syntactic 168892, naive 38153344
```

The operator planners record their decisions in a toolkit *side table* (`tk.attr`), which maps each logical join or
aggregate to its physical operator. The decisions stay outside the IR, and `module.clone()` copies them together with
the plan.

### Lowering: the physical plan

`tk.lower(Logical, Physical)` maps each logical op to physical values. `scan` becomes `seqscan`, `select` becomes
`filter`, and `distinct` becomes `hashdistinct`. A join becomes the operator the planner decided on. For a hash join
or a merge join, the lowering splits the join condition into equality keys and a residual predicate:

<!-- code: src/lower.ts "    .op('join', (v, b, [l, r]) => {" 13 -->
```ts
    .op('join', (v, b, [l, r]) => {
      const c = decided(v);
      if (c.op === 'nljoin') return b.nljoin(l, r, { cond: v.attrs.cond });
      const s = v.fn.get(logicalShapes);
      const { keys, residual } = splitJoin(v.attrs.cond, s.get(v.args[0])!.types, s.get(v.args[1])!.types);
      if (!keys.length) throw new Error(`lower: ${v.fn.name}/${idOf(v)} has no equality key for a ${c.op}`);
      const terms = { keys, ...(residual ? { residual } : {}) };
      if (c.op === 'hashjoin') return b.hashjoin(l, r, { ...terms, build: c.build });
      if (c.op !== 'mergejoin') throw new Error(`lower: ${c.op} does not implement a join`);
      const left = enforce(b, v, l, keys.map(k => k[0]), taken);
      const right = enforce(b, v, r, keys.map(k => k[1]), taken);
      return b.mergejoin(left, right, terms);
    })
```

<!-- q1: corpus/star.sql --query member_categories --stage physical -->
```text
Physical (rows and cost per operator)

query member_categories (ordered)  output: label ← c.label, n ← n9.n
n10  sort n DESC, label ASC, label ASC, n ASC  [rows 24, cost 120]
n9   └ hashagg group c.label; n = count(*)  [rows 24, cost 1250]
n7     └ hashjoin build right; keys f.product = p.id  [rows 1250, cost 4900]
n5       ├ hashjoin build right; keys f.buyer = b.id  [rows 1250, cost 26850]
n1       │ ├ seqscan sales AS f (product, buyer)  [rows 25000, cost 25000]
n8       │ └ filter b.segment = 'member'  [rows 300, cost 6000]
n6       │   └ seqscan buyers AS b (id, segment)  [rows 6000, cost 6000]
n3       └ hashjoin build right; keys p.category = c.id  [rows 1200, cost 2448]
n2         ├ seqscan products AS p (id, category)  [rows 1200, cost 1200]
n4         └ seqscan categories AS c (id, label)  [rows 24, cost 24]
estimated work 73792
```

The cost of each operator is its row in the cost table, counted in rows touched. A sequential scan costs its rows. A
hash join costs twice its build side (building the hash table), plus its probe side and its output. A nested loop
costs |L|·|R|. A sort of n rows costs n·⌈log₂ n⌉. For `n5`, building the hash table on the 300 buyers and probing it
with 25 000 sales rows costs 2·300 + 25 000 + 1 250 = 26 850.

Some operators need their input in a particular order. A merge join needs both inputs sorted on its keys, and a sort
aggregate needs its input sorted on the grouping columns. When the input lacks that order, the lowering inserts an
*enforcer* sort below the operator:

<!-- code: src/lower.ts "function enforce(" 7 -->
```ts
function enforce(b: any, consumer: LogicalValue, input: PhysicalValue, keys: readonly Expr[], taken: Set<string>): PhysicalValue {
  if (hasOrder(input, keys)) return input;
  let id = `${idOf(consumer)}.sort.${input.name}`;
  while (taken.has(id)) id += '.';
  taken.add(id);
  return b.sort(input, { keys: keys.map(expr => ({ expr, desc: false })), enforcer: true }).named(id);
}
```

`endpoint_weights` in `corpus/graph.sql` shows an enforcer. Its `HAVING` reads a `FLOAT` sum, and a hash
aggregate's running sum could fall on the other side of `-1.25` than the exact sum. So the planner chooses the exact
sort aggregate even though it needs a sort costing 1.7 million:

<!-- q1: corpus/graph.sql --query endpoint_weights --stage physical -->
```text
Physical (rows and cost per operator)

query endpoint_weights (ordered)  output: src ← edges.src, heaviest ← n3.heaviest, total ← n3.total
n5   sort heaviest DESC, src ASC, src ASC, heaviest ASC, total ASC  [rows 33333.33333333333, cost 533333.3333333333]
n4   └ filter n3.total > -1.25  [rows 33333.33333333333, cost 100000]
n3     └ sortagg group edges.src; heaviest = max(edges.weight), total = sum(edges.weight)  [rows 100000, cost 100000]
n3.sort.n2     └ sort (enforcer) src ASC  [rows 100000, cost 1700000]
n2         └ filter edges.weight IS NOT NULL  [rows 100000, cost 100000]
n1           └ seqscan edges AS edges (src, weight)  [rows 100000, cost 100000]
estimated work 2633333.333333333
```

A sort decides with a sum in the same way when it compares on it. `top_spenders` in the tour orders by
`SUM(v.spent)` and keeps two rows; a running sum could rank another person second. So it, too, gets the sort
aggregate. The binder appends every output column to an `ORDER BY` as a tie-breaker, so most sorts over a sum have
a key that reads it. Such a key only matters when the rows tie on the keys before it. Rows above an aggregate are
unique on its grouping columns, so a sort that orders by all of them first (`ORDER BY g` over `GROUP BY g`) never
compares the sum, and keeps the hash aggregate. The workbench never counts a sort as a decision; the one plan of the
corpus where the port differs from it is `shop/paid_summary`.

### Executing: counted work

The physical ops' `eval` lambdas are the executor. As it runs, the executor counts its work in the same units as the
cost table. With every operator's true row count, the estimated cost of a plan equals its counted work exactly, so
any difference between the two measures the estimator's error. On the sample database, `member_categories` touched
74 117 rows against an estimate of 73 792, as shown in the first example.

The toolkit evaluates a block's values in block order, so the enforcer sort of a merge join would run before the join
could check its inputs. The workbench's executor sorts a merge join's inputs only when both are non-empty. To match
it, an enforcer's `eval` returns its input with the order still pending, and the consumer sorts it with `force`:

<!-- code: src/physical.ts "/** A relation with its pending order established. */" 4 -->
```ts
/** A relation with its pending order established. */
function force(r: Rel, ctx: ExecContext): Rel {
  return r.pending ? { types: r.types, rows: sortRows(r, r.pending, ctx) } : r;
}
```

Every operator forces its inputs except the merge join, which leaves that to the shared join code:

<!-- code: src/physical.ts "  .op('hashjoin', {" 12 -->
```ts
  .op('hashjoin', {
    args: 2,
    attrs: { keys: 'any', residual: 'any?', build: 'str' },
    eval: (args, attrs, ctx: ExecContext) => keyJoin('hashjoin', args.map(a => force(a, ctx)), attrs as any, ctx),
    format: v => `hashjoin ${ref(v)} build ${v.attrs.build} keys ${showKeys(v.attrs.keys)}${residualText(v.attrs.residual)}`,
  })
  .op('mergejoin', {
    args: 2,
    attrs: { keys: 'any', residual: 'any?' },
    eval: (args, attrs, ctx: ExecContext) => keyJoin('mergejoin', args, attrs as any, ctx),
    format: v => `mergejoin ${ref(v)} keys ${showKeys(v.attrs.keys)}${residualText(v.attrs.residual)}`,
  })
```

A merge join forces its inputs only when neither is empty, so that it does not sort when it cannot produce a row:

<!-- code: src/physical.ts "  if (kind === 'mergejoin' && l.rows.length" 4 -->
```ts
  if (kind === 'mergejoin' && l.rows.length && r.rows.length) {
    l = force(l, ctx);
    r = force(r, ctx);
  }
```

### The stage graph

The stages form a toolkit stage graph. Each node is computed once from its dependencies when it is first read, and
recomputed only when one of its dependencies changes. The CLI reads the stages it prints from this graph:

<!-- code: src/compile.ts "export function compiler(" 29 -->
```ts
export function compiler(source: string, options: CompileOptions = {}) {
  const { file, cost, choice } = options;
  const graph = tk
    .graph('q1')
    .doc({ summary: 'Bind SQL queries, compare strategy costs and lower the winning plans.' })
    .node('source', () => source)
    .node('file', () => file)
    .node('policy', (): QueryPolicy => ({ cost, choice }))
    .node('syntax', ['source'], src => parseQuery(src))
    .node('logical', ['syntax', 'source', 'file'], bindQuery)
    .node('rewritten', ['logical'], m => m.clone().apply(rewrites))
    .node('chosen', ['rewritten', 'logical', 'policy'], (m, origin, p) => m.clone().apply(strategy(origin, p)))
    .node('physical', ['chosen'], m => lower(m));

  graph.stages().get('source').doc({ summary: 'Read a Q1 catalog, statistics and queries as one source text.' });
  graph.stages().get('file').doc({ summary: 'Name the source file when binding operator positions.' });
  graph.stages().get('policy').doc(() => ({
    summary: policyParams.cost.help().summary + ' ' + policyParams.choice.help().summary,
    examples: ["{ cost: 'work', choice: 'module' }"],
  }));
  graph.stages().get('syntax').doc({ summary: 'Parse the declarations and SQL expressions.' });
  graph.stages().get('logical').output('Logical plans').doc({ summary: 'Bind names and types against the catalog.' });
  graph.stages().get('rewritten').output('Rewritten plans').doc({ summary: 'Normalize, push filters and prune unused columns.' });
  graph.stages().get('chosen').output('Winning strategies').doc({
    summary: 'Rank optimizer, syntactic and naive plans in that order, using the first in a tie.',
  });
  graph.stages().get('physical').output('Physical plans').doc({ summary: 'Lower chosen operators and insert required sorts.' });
  return graph;
}
```

Use `compiler(source, options)` to edit a graph or `compile(source, options)` for a single request of the four outputs.
Enumerate `graph.stages()` and inspect each handle's `dependencies`, `label` and `help()` before evaluating the graph.
Editing `file` affects binding and downstream provenance. Editing `policy` preserves the parsed, bound and rewritten forms.
The CLI and `strategy` use the same `policyParams.cost` and `policyParams.choice` parameters. Call `control()` on either
parameter to obtain its choices and default. A policy supplied through `set` replaces the previous one.

```ts
const graph = compiler(source, { file: 'example.sql' });
const estimated = graph.get('physical');
graph.set('policy', { cost: 'work', choice: 'module' });
const sampled = graph.get('physical');
```

### Provenance

Every value keeps its history: who created it, which rule replaced it, which pass moved it. It also keeps its
*origin*, the values it was made from. `v.trace()` follows the origins back to the source position recorded by
`b.loc`. Here is the hash join `n5` of `member_categories`:

<!-- q1: corpus/star.sql --trace member_categories/n5 -->
```text
q1.physical %n5 = hashjoin %n1, %n8 build right keys f.buyer = b.id                  lower
q1.logical %n5 = join %n1, %n8 on f.buyer = b.id                                    join-order; sequence: moved to entry
q1.logical %n7 = join %n5, %n8 on f.buyer = b.id                                    push-selections: push-selection-join-right
q1.logical %n7 = join %n5, %n6 on f.buyer = b.id
source  JOIN categories c ON p.category = c.id JOIN buyers b ON f.buyer = b.id   star.sql:37:40
```

Read from the top, the trace says the following. The lowering made the hash join from the logical join `n5`. The
join-order pass built that join to apply the condition `f.buyer = b.id`, and the `sequence` pass then moved it into
post-order. The pass took the condition from the join that the push-selection rule had rebuilt when it moved the
selection on `buyers` below it. That join was the binder's `n7`, written at line 37, column 40: the second `JOIN` of
that line, `JOIN buyers b ON f.buyer = b.id`. Each pass and rule names the old operators each new one stands for
(`b.origin`), so the chain does not break at a rewrite.

## The toolkit in this compiler

| Toolkit feature | Where the compiler uses it |
|---|---|
| `tk.ir(…).use(tk.frag.cfg).op(…)`: an IR with ops, attributes, `eval`, `format` | `src/logical.ts` `Logical`, `src/physical.ts` `Physical` |
| Builders, `b.loc(where, text)` | `src/bind.ts` `bindQuery`: every operator with its SQL line |
| `fn.meta`, `module.meta` | `src/bind.ts`: each query's output columns and order; the catalog |
| `module.run(fn, args, ctx)` | `src/logical.ts` `evaluate` (the reference evaluator), `src/physical.ts` `execute` |
| `tk.rules(…).rule().match().when().to()`, as-patterns | `src/rules.ts` `normalizeRules`, `pushRules`, `distinctRules` |
| `tk.pass(…).rules(…)`, `.run(…)`, `tk.seq` | `src/rules.ts` `rewrites`, `pruneColumns`, `sequence`; `src/planner.ts` `joinOrder`; `src/lower.ts` `plan` |
| `tk.std.dce` | `src/rules.ts` `rewrite`, `src/planner.ts` `joinOrder` |
| `tk.analysis` | `src/cost.ts` `cardinality`, `src/lower.ts` `logicalShapes`, `src/normal-form.ts` `normalForm` |
| `v.setAttr`, `v.moveTo`, `v.replaceWith`, `fn.builder`, `b.origin` | `src/rules.ts` (pruning, post-order), `src/planner.ts` `rebuild` |
| `tk.attr` side tables | `src/lower.ts` `operator`: the physical operator of each join and aggregate |
| `module.clone()` | `src/compile.ts`: each stage works on a copy of the previous one |
| `tk.choose(…, { per: 'fn' })`, `module.choices` | `src/compile.ts` `strategy` |
| `tk.lower(from, to)` | `src/lower.ts` `lower` |
| `tk.graph` | `src/compile.ts` `compiler` |
| `v.trace()`, `module.print()` | `src/cli.ts` `--trace`, `--listing` |
| Checks mode (`TK_CHECKS=1`) | `test/checks.test.ts`: every pass, rule application and lowering verifies the IR it leaves |

Three toolkit features were added because this compiler needed them: as-patterns in rules, `tk.choose` per function,
and `b.origin(...values)` for passes that rebuild values with a builder.

### Where the toolkit did not fit

- **The parser is hand-written.** The toolkit has no parser generator, and a recursive-descent parser that records
  positions is about 300 lines.
- **Scalar expressions are data, not toolkit values.** A toolkit expression graph is mutable and belongs to one
  builder. Combining conjuncts from two predicates would require copying them, and a graph shared by a module and its
  clone (clones copy attributes shallowly) would change in both whenever a pass edited it. Immutable objects in
  `any` attributes avoid both problems. The price is that rules cannot match inside expressions; folding and
  substitution are plain functions in `src/expr.ts`.
- **`eval` receives arguments and attributes, but not the value.** The evaluator needs each column's static type:
  `INT` and `FLOAT` values are both JavaScript numbers, and arithmetic checks overflow by its static type (an `INT`
  result must be a safe integer, a `FLOAT` result finite). So the relations passed between operators carry their
  column types.
- **Evaluation order is block order.** `module.run` evaluates a block's values in order, dead ones included. Rewrites
  leave new operators wherever the rules inserted them, so a `sequence` pass puts each query back in post-order.
  The order decides which error a failing query reports, and how much work it has counted when it fails.
- **Enforcer sorts must not run eagerly**, for the same reason; the pending-order relation described above handles
  this.
- **The lowering does not carry `meta`.** `lower()` copies the catalog and each query's output columns into the
  physical module itself.

## Running it

```sh
npm install                       # once, at the repository root
cd apps/query
npm run q1 -- corpus/shop.sql     # every stage of every query, the strategy, the results
npm test                          # type-check, then every test; `npm test` at the root runs it too
```

| Option | Meaning |
|---|---|
| `--stage s,…` | The sections to print, in this order: `logical`, `rewritten`, `joins`, `chosen`, `physical`, `strategy`, `results` (default: all). |
| `--query name` | Only this query. |
| `--cost estimate\|work` | What the strategy ranks by: the cost model (default), or the work counted when executing each alternative on the sample database. |
| `--choice query\|module` | One strategy per query (default) or one for the whole file. |
| `--db random\|sample` | The database to run on. `random` (default) is a small generated database with 0 to 6 rows per table. `sample` has the row counts of the `STATS` statements. |
| `--data file.json` | Run on this database: `{ "table": [[value, …], …] }`, values in column order, checked against the declarations. |
| `--rows n` | Print at most `n` rows of each result. |
| `--trace query/id` | The history of a physical operator, back to its SQL text. |
| `--listing` | The toolkit's own listing of the physical module. |

`--cost work` executes every alternative of every query. On the full-size `corpus/graph.sql`, with 100 000 edges,
the naive alternative of a six-way path query is a nested loop over 100 000⁶ combinations and does not finish. The
tests divide the `ROWS` of every `STATS` statement by 200 before ranking by work.

The tests:

- `test/reference.test.ts` checks every stage against the compiler-workbench, for all 40 corpus queries. It compares
  the binder's plans and estimates, the rewritten plans, the join orders, the strategy's choice and costs (by
  estimate and by work), the physical plans with their costs, and the reference evaluator's results on 40
  generated databases. For `shop/paid_summary` it expects the port's own plan, strategy and work, which it lists as a
  deliberate divergence.
- `test/differential.test.ts` checks every physical plan against the reference evaluator. This includes each
  alternative, the rule planner, the unoptimized plan, and the compiler's choice under both costs. They run on 100
  random databases per schema and, for each query with at most 20 000 of them, on every database with at most one
  row per table over small value pools. They must produce the same rows (as a bag, or as a list under `ORDER BY`;
  FLOAT sums within their bound) or the same error.
- `test/normal-form.test.ts` checks that join ordering keeps every query's SPJ normal form: each block keeps the same
  leaves and conjuncts.
- `test/language.test.ts` covers source errors and their positions, three-valued logic, exact sums and overflow,
  provenance traces, the join planner's refusal and its greedy fallback, JSON databases, and the CLI.
- `test/checks.test.ts` runs the whole compiler with the toolkit's checks on.
- `test/readme.test.ts` checks that every output block and code excerpt in this README is what the code currently
  prints and contains. `scripts/readme-blocks.mjs --write` regenerates them.

## Source layout

| File | Contents |
|---|---|
| `src/model.ts` | The catalog, values, scalar expressions, errors |
| `src/parser.ts` | Tokenizer and recursive-descent parser, with positions |
| `src/bind.ts` | Names, types and grouping; builds the logical plan of each query |
| `src/expr.ts`, `src/scalar.ts`, `src/values.ts`, `src/numerics.ts` | Expression typing, folding and evaluation; three-valued logic; exact sums and their bounds |
| `src/logical.ts` | The logical IR and the reference evaluator |
| `src/rules.ts` | Rewrite rules R1–R9 and the rewrite passes |
| `src/plan.ts` | Walking a plan; the static shape (column types) of every operator |
| `src/cost.ts` | Cardinality estimates (an analysis) and the cost table |
| `src/planning.ts` | Join keys, blocks, running sums |
| `src/dpccp.ts`, `src/planner.ts` | DPccp; join order and operator choice |
| `src/lower.ts` | Operator planners as passes, the lowering, enforcer sorts |
| `src/physical.ts` | The physical IR and the executor |
| `src/normal-form.ts` | The SPJ normal form (an analysis) |
| `src/compile.ts` | The stage graph and the strategy |
| `src/generate.ts`, `src/database.ts`, `src/compare.ts` | Generated and JSON databases, result comparison |
| `src/print.ts`, `src/cli.ts` | Plan printing, the command line |
| `corpus/*.sql` | Four schemas with ten queries each, from the workbench |
| `examples/` | The language tour and its data, and an error example |

## Relation to the compiler-workbench

Q1 was first built in the compiler-workbench, a framework for *checked* compilation. There, every optimization step
carries a certificate: evidence that the step preserves the query's result, from structural checks, from comparison
of SPJ normal forms, or from differential runs, together with contracts, observation stores and replay. This port
keeps the compiler and drops the checking machinery: certificates, evidence, contracts, per-step checks,
observation stores, replay, and the measured-time cost. The port exists to show the compiler built on the toolkit;
the checks were the workbench's subject. Correctness here is established by tests instead.

Everything else is ported: the language, the binder with its node ids, the rewrite rules and their side conditions,
the estimator and the cost table, DPccp with its tie-breaking, the operator planners, the strategy, the reference
evaluator, the executor and its work counts, and the database generator. The SPJ normal form remains as an analysis
and a test oracle. The fixtures in `test/reference/` come from the workbench (commit 49c5da5) through the ticket
script `scripts/02-reference-outputs.mjs`, and `test/reference.test.ts` requires the port to reproduce them. Three
differences remain:

- Strategy costs agree to a relative 1e-12 rather than bit for bit. The workbench adds a plan's operator costs in
  the order of their ids, and the port in post-order.
- The ids of minted operators match, but the port's traces go further. The workbench recorded which rule produced a
  node; here every operator's history leads back to its SQL text.
- The port keeps a `FLOAT` sum exact when a sort compares on it, because the order of a running sum can differ from
  the exact order. The workbench uses a hash aggregate there. In the corpus this changes one plan, `shop/paid_summary`.
