# Equality saturation for i32 expressions

A fixed set of algebraic identities can give different results when a greedy optimizer applies them in different orders. This experiment records all discovered alternatives, restores congruence after each batch, and then chooses a minimum-cost expression. It compares that result with four orders of existing toolkit passes and a pinned [egg](https://egraphs-good.github.io/egg/egg/tutorials/index.html) implementation.

Run the example from the repository root after installing the workspaces.

```sh
npm run -s demo -w apps/egraph
npm run -s demo -w apps/egraph -- '(add (twice x) (twice y))'
```

Use Node's `--conditions=ctk-source` when importing the private workspace. The source form is a finite prefix expression. Leaves are signed decimal i32 constants and named parameters. Parenthesized forms are `(add x y)`, `(mul x y)`, `(twice x)` and `(shift x)`. Shift means left by one. Operations wrap modulo 2 to the power 32 and produce signed words. Supply one signed i32 argument per parameter in first occurrence order.

```js
import { describe, experiment } from '@go-go-golems/ctk-egraph';

const graph = experiment('(add (twice x) (add (twice y) 0))');
const { output, cost } = graph.get('result');
output.run('f', [20, 1]);               // 42
cost;                                   // 4
describe(graph.get('factorFirst')).cost; // 5
describe(graph.get('joint')).cost;       // 4
graph.get('search').stats.matches;       // 17
```

## How the choices survive rewriting

The toolkit module built in [expr.ts](src/expr.ts) has a single function f. The original greedy controls clone this module and apply ordinary `tk.pass` rules. [rules.ts](src/rules.ts) supplies one typed right-hand recipe per equation. Those recipes accept value builders for greedy execution and class constructors for saturation. The original study uses three equations.

- Replace `twice(x)` with `shift(x)`.
- Factor `add(twice(x),twice(y))` into `twice(add(x,y))`.
- Replace `add(x,0)` with `x`.

Each e-node records an operator, payload and child class IDs. [classes.ts](src/classes.ts) interns these tuples. A union can make two existing parents identical. Rebuilding canonicalizes child IDs, merges duplicate parents, and repeats the scan if anything merged. The resulting classes are safe to query even when two levels of parents must be merged.

[saturate.ts](src/saturate.ts) matches the toolkit's parsed left-hand patterns against a clean snapshot. It builds every right-hand expression before applying any unions. A completed round with no node additions or unions establishes saturation. For a limited run, pass `{ maxMatches: n }` with a nonnegative integer to `experiment`. The allowance counts matches across rounds, including previously known equalities. A partial round is discarded before changing the graph. Under the default equations each match can allocate at most two nodes, since the longest recipe builds an addition under a doubling. This bounds new nodes by twice the supplied allowance, excluding the input. For a custom set, replace two in this bound by the maximum number of constructors in one recipe. Budget finite growth explicitly when the rules can generate successively larger expressions. The default equations run to saturation. The API is intended for trusted, in-memory research expressions.

[extract.ts](src/extract.ts) counts one unit for each occurrence in a tree, including leaves. It relaxes costs bottom-up until stable, resolving ties by structural key. A finite selected parent costs strictly more than each child. Following the choices therefore terminates even if adding the zero identity created a cycle. Emission shares repeated class references. `describe` counts materialized arithmetic operations separately from expanded tree cost.

## Inspect the experiment

`experiment(source, budget?)` returns a toolkit stage graph. Inspect `input` and the greedy alternatives `strengthFirst`, `factorFirst`, `cleanupFirst` and `joint`. The `search` stage reports `stats.stop` as `limited` or `saturated`, the final classes and node records, and a chronological list of successful merges. `sources` maps original toolkit value IDs to their initial node handles. Replay merge edges to follow a handle to its class, taking the minimum representative on each union. The `result` stage returns emitted `output`, minimum `cost`, chosen nodes and `classOf` mapping emitted value IDs to final representatives. The input remains available for comparison. Changing only `budget` invalidates search and extraction.

## Original comparison with egg

The [fixture table](test/egg.tsv) was generated with egg 0.9.5 and its AstSize extractor. The [reproduction ticket](../../ttmp/2026/12/13/CTK-EGRAPH-001--equality-saturation-and-extraction/index.md) contains the exact input, dependency lock, generator and structural measurements. Totals across 17 selected fixtures are below.

| Method | Total tree cost |
|---|---:|
| Input | 87 |
| Strength first, factor, zero | 75 |
| Factor first, strength, zero | 59 |
| Zero, factor, strength, zero | 58 |
| Joint zero and factor until stable, then strength | 57 |
| Equality saturation | 57 |
| Rust egg | 57 |

The joint greedy pass matched both e-graphs on every fixture. The experiment shows how phase ordering changes cost and how to recover alternatives. It provides no evidence for a speedup or an advantage over the strongest simple ordering on this language. Tree cost is distinct from instruction count or elapsed time.

The offline suite compares all four greedy orders, input, extracted program and Rust-selected expression against exact integer arithmetic reduced to signed i32. It checks zero, one, negative one, both signed extrema, and the Cartesian product for binary inputs. The workspace has its own Gate entries for tests and typechecking. Follow the repository's Gate workflow when making changes.

## Supply an equation and a cost model

An equation pairs a toolkit pattern with a typed recipe for producing the expression on its right. The matcher understands repeated variables, aliases, wildcards, operator-only subpatterns and literal or bound attributes. Use the first recipe argument to reference a matched subexpression and the third to read a bound numeric attribute. The second supplies constructors for addition, multiplication, doubling, single-bit shifts and constants. Keep the recipe pure and valid for all matched inputs. The compiler trusts the author to supply an identity in signed wrapping arithmetic.

```js
import { equation, extract, parse, saturate, simplify } from '@go-go-golems/ctk-egraph';

const factor = equation('row', 'add(mul(a, x), mul(a, y))',
  (v, b) => b.mul(v('a'), b.add(v('x'), v('y'))));
const input = parse('(add (mul a x) (mul a y))');
const greedy = simplify(input, [factor]);
const search = saturate(input, { equations: [factor] });
const { output, cost } = extract(input, search);
output.run('f', [2, 5, 8]);  // 26
```

A supplied equation array replaces the defaults. Pass only terminating directed rules to `simplify`. Use equality search for laws such as commutativity. `extract(input, search, weight)` and `describe(program, weight)` accept the same additive weight function. It receives the operation and its payload, a literal or parameter index for leaves. Weights must be positive integers and tree totals must fit exact integer arithmetic. Re-extracting from a clean graph changes the objective without matching again. A stage graph returned by `experiment` also accepts `set('weight', fn)`.

## Sparse bilinear optimization

[The second workload](examples/bilinear.ts) evaluates a bilinear form, the sum of selected products between distinct sets of row and column inputs. A binary matrix selects products. For example, a rectangle of four selected entries yields

```text
a*x + a*y + b*x + b*y
= a*(x+y) + b*(x+y)
= (a+b)*(x+y)
```

The new equations factor common row or column operands. Equality search additionally admits commutativity and reassociation of sums. The original expression has tree cost 15. Joint greedy factoring on the original left-associated order produces cost 13. Grouping all terms by row or all by column produces 11. Saturation finds 7, with three arithmetic operations.

The experiment enumerates all 126 ways to choose four positions in a three-by-three matrix. Four is the smallest number of products in a nontrivial two-sided rectangle. Three rows and columns permit both rectangles and disconnected terms. The independent checker considers every disjoint partition of the selected positions into full rectangles. Its recurrence tries one rectangle for a complete submatrix and every binary split otherwise. A rectangle with r rows and c columns costs `(w+1)r + 2c - 1` for row weight w. Each leaf appears once and the r+c leaves require r+c-1 internal nodes. Combining two subresults adds one addition. In this algebra all products stay bilinear and there is no cancellation. A product of two sums corresponds to a complete rectangle, so the partitions cover admissible factorizations.

| Unit cost control | Total cost | Cases improved by saturation |
|---|---:|---:|
| Original left-associated sums | 1,890 | 126 |
| Joint greedy factoring | 1,698 | 99 |
| Cheaper of full row or full column grouping | 1,476 | 18 |
| Saturation and exact partition solver | 1,422 | 0 |

If a row input has to be recomputed as a sum of two leaves, each occurrence costs three nodes. The original unit-weight choices then cost 2,172. Re-extracting with the new weights reduces the total to 2,124, improving 24 cases. Both objectives match the independent minimum for every matrix. These are expanded-tree costs. They say nothing about elapsed time or savings after machine-level sharing.

The [differential tests](test/bilinear.test.ts) use each pair of basis vectors to isolate the nine matrix coefficients, then rotate signed boundary values over the six inputs. The 126 forms and 14 assignments per form give 1,764 input cases for each of the source, greedy and two extracted programs. The expected answer comes from summing the selected products with exact BigInt arithmetic, then reducing to a signed 32-bit word. See the ticket's `scripts/05-bilinear.mjs` and `sources/bilinear.tsv` for the complete measurements.
