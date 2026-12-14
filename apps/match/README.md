# Ordered pattern matching

Compile typed clauses into a decision program, ask which rows can win and obtain a concrete input for any gap in unguarded coverage. This private workspace uses the [toolkit stage graph](../../packages/toolkit/docs/guide.md#15-the-stage-graph) to share pattern checking between coverage analysis and code generation.

Run `npm run -s example -w apps/match` from the installed repository root. To try the snippets below, save them as `classify.mjs` at the root and use `node --conditions=ctk-source classify.mjs`.

## The first matching row wins

```js
import { match } from '@go-go-golems/ctk-match';

const { bool, cases, compiler } = match;
const source = cases('classify')
  .inputs(bool, bool)
  .row('A', p => [p.true(), p.true()])
  .row('B', p => [p.any(), p.true()])
  .row('C', p => [p.any(), p.false()]);

const g = compiler(source);
const actions = { A: () => 'both', B: () => 'second only', C: () => 'second false' };
const covered = g.get('coverage').exhaustive;  // true
const result = g.get('decision').run([true, true], actions);
if (result.matched) console.log(result.clause, result.value); // A both
```

The [example](src/example.ts) tries both built-in policies on all four possible inputs. `leftmost` tests the first column, then the second. `discriminating` chooses the column with the most branches that immediately select an unconditional action, resolving ties left to right. It tests the second column first. If it sees false, it can select C immediately.

| Policy | Total switch tests | Tree nodes before sharing | Graph nodes after sharing |
| --- | ---: | ---: | ---: |
| Leftmost | 8 | 7 | 6 |
| Discriminating | 6 | 5 | 5 |

The duplicate C action is shared in the first program. These are structural counts on the four inputs. Neither policy saves a test when the second input is always true. Change strategy without recomputing coverage.

```js
const last = match.strategy('last', xs => xs[xs.length - 1])
  .doc({ summary: 'Test the rightmost eligible occurrence.' });
const variant = g.set('strategy', last).get('decision');
console.log(variant.run([false, false], actions).work);
console.log(g.runs('coverage')); // 1
```

A strategy runs at compile time and returns a supplied choice. Each choice exposes a column index, an occurrence `path` and a lazy `immediate` score. Reading a score computes that partition once in the current decision. Choosing a column never runs guards or actions.

## Extend the grammar and inspect the compiler

```js
const list = match.variant('List');
list.ctor('Cons', bool, list).ctor('Nil');
const rest = c => c
  .row('empty', p => [p.ctor('Nil')])
  .row('fallback', p => [p.bind('xs')]);

const heads = cases('heads').inputs(list)
  .row('head', p => [p.ctor('Cons', p.bind('x'), p.any())], 'keep')
  .use(rest)
  .doc(({ revision }) => ({ summary: 'List inspector, revision ' + (revision ?? 0) }));
const h = compiler(heads);
const outputs = h.stages().filter(s => s.label !== undefined);
console.log(outputs.describe(), heads.help({ revision: 3 }));
console.log(h.runs('matrix')); // 0

const nil = match.value('Nil');
const xs = match.value('Cons', true, nil);
const chosen = h.get('decision').run([xs], {
  head: b => b.x,
  empty: () => 'empty',
  fallback: () => 'rejected',
}, { keep: b => b.x === true });
console.log(chosen);
```

`.row` calls its builder immediately. `.use` applies a fragment in place. Compiler construction seals the clauses and their reachable type declarations. A fresh source can be supplied with `g.set('cases', next)` and is checked and sealed on demand. Keep definitions and cached outputs read-only. The graph has independent `coverage` and `decision` outputs depending on `matrix`. Only the latter depends on `strategy`. The program's `graph` contains serializable instructions, binder paths and callback names. Each execution owns its counters and bindings.

## Input and execution contract

Use trusted synchronous callbacks and finite immutable values of the declared types. A subject vector has at least one component. Constructor names are scoped to their declared type. Products compare structurally and variants by declaration identity.

| Subject type | Pattern | Subject value |
| --- | --- | --- |
| `match.bool` | `p.true()`, `p.false()` or `p.literal(true)` | Boolean |
| `match.i32` | `p.literal(-3)` | Signed 32-bit integer |
| `match.tuple(bool, bool)` | `p.tuple(p.true(), p.bind('x'))` | `match.value(null, true, false)` |
| `list` | `p.ctor('Cons', p.any(), p.bind('tail'))` | `match.value('Cons', true, nil)` |

Apply `p.any()` or `p.bind(name)` at any type. Within a row each successful path binds a name at most once. `p.or(first, second, ...more)` tries alternatives in order. Each arm supplies the same names at the same types. A failed guard advances to the next clause, even if another arm could also match. Guards and actions see a frozen record of captures. Each selected action runs once. The result has `matched` and `work`. A successful result also includes `clause`, `value` and `bindings`.

The coverage report includes `exhaustive`, `missing` and `redundant`. A missing vector is a concrete input with no unconditional matching row. A guard may accept it. A whole-row warning names the clause. An arm warning also includes a zero-based path from the subject through field or arm indices. Supply a source label as the fourth argument of `row` to preserve it in diagnostics.

## Implementation map

- [Declarations](src/types.ts) compute finite inhabitants for mutually recursive types. [Cases](src/cases.ts) check arity, types and binder consistency.
- [Matrix specialization](src/matrix.ts) expands the selected column and carries the path of each binding. [Usefulness](src/useful.ts) rebuilds witnesses using the same decomposition.
- [Decision compilation](src/decision.ts) emits children before parents and interns identical instructions. [Selection policies](src/strategy.ts) choose the next test. [Execution](src/run.ts) projects fields and dispatches callbacks.
- [Boolean coverage tests](test/match.test.ts) compare every ordered triple of two-column Boolean cubes with set difference. [Recursive tests](test/recursive.test.ts) compare guard traces and captures against direct matching on lists through length four.

The matcher uses a dedicated decision graph because its output dispatches host functions. A native backend would need a constructor layout and an action calling convention. Very deep pattern trees may reach the JavaScript call stack during compilation. Nested alternatives can generate many intermediate rows before identical suffixes are shared.
