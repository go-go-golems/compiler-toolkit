# Equality saturation for i32 expressions

The same set of three algebraic identities can give different results when a greedy optimizer applies them in different orders. This experiment records all discovered alternatives, restores congruence after each batch, and then chooses a minimum-cost expression. It compares that result with four orders of existing toolkit passes and a pinned [egg](https://egraphs-good.github.io/egg/egg/tutorials/index.html) implementation.

Run the example from the repository root after installing the workspaces.

```sh
npm run -s demo -w apps/egraph
npm run -s demo -w apps/egraph -- '(add (twice x) (twice y))'
```

Use Node's `--conditions=ctk-source` when importing the private workspace. The source form is a finite prefix expression. Leaves are signed decimal i32 constants and named parameters. Parenthesized forms are `(add x y)`, `(twice x)` and `(shift x)`. Shift means left by one. Operations wrap modulo 2 to the power 32 and produce signed words. Supply one signed i32 argument per parameter in first occurrence order.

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

The toolkit module built in [expr.ts](src/expr.ts) has a single function f. The original greedy controls clone this module and apply ordinary `tk.pass` rules. [rules.ts](src/rules.ts) supplies one typed right-hand recipe per equation. Those recipes accept value builders for greedy execution and class constructors for saturation. Only the patterns in these equations are supported.

- Replace `twice(x)` with `shift(x)`.
- Factor `add(twice(x),twice(y))` into `twice(add(x,y))`.
- Replace `add(x,0)` with `x`.

Each e-node records an operator, payload and child class IDs. [classes.ts](src/classes.ts) interns these tuples. A union can make two existing parents identical. Rebuilding canonicalizes child IDs, merges duplicate parents, and repeats the scan if anything merged. The resulting classes are safe to query even when two levels of parents must be merged.

[saturate.ts](src/saturate.ts) matches the toolkit's parsed left-hand patterns against a clean snapshot. It builds every right-hand expression before applying any unions. A completed round with no node additions or unions establishes saturation. For a limited run, pass `{ maxMatches: n }` with a nonnegative integer to `experiment`. The allowance counts matches across rounds, including previously known equalities. A partial round is discarded before changing the graph. Each match can allocate at most two nodes, since the longest recipe builds an addition under a doubling. This bounds new nodes by twice the supplied allowance, excluding the input. The default runs to saturation on this fixed language and rules. The API is intended for trusted, in-memory research expressions.

[extract.ts](src/extract.ts) counts one unit for each occurrence in a tree, including leaves. It relaxes costs bottom-up until stable, resolving ties by structural key. A finite selected parent costs strictly more than each child. Following the choices therefore terminates even if adding the zero identity created a cycle. Emission shares repeated class references. `describe` counts materialized arithmetic operations separately from expanded tree cost.

## Inspect the experiment

`experiment(source, budget?)` returns a toolkit stage graph. Inspect `input` and the greedy alternatives `strengthFirst`, `factorFirst`, `cleanupFirst` and `joint`. The `search` stage reports `stats.stop` as `limited` or `saturated`, the final classes and node records, and a chronological list of successful merges. `sources` maps original toolkit value IDs to their initial node handles. Replay merge edges to follow a handle to its class, taking the minimum representative on each union. The `result` stage returns emitted `output`, minimum `cost`, chosen nodes and `classOf` mapping emitted value IDs to final representatives. The input remains available for comparison. Changing only `budget` invalidates search and extraction.

## Measurements and limits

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
