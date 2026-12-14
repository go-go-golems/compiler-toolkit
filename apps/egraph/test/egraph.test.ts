import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { EGraph } from '../src/classes.ts';
import { describe, experiment, parse } from '../src/index.ts';
import { result } from '../src/expr.ts';
import type { V } from '../src/expr.ts';

test('interning uses both the operation and payload', () => {
  const g = new EGraph();
  const param = (payload: number) => g.add({ op: 'param', payload, args: [] });
  const zero = g.add({ op: 'const', payload: 0, args: [] });
  assert.notEqual(zero, param(0));
  assert.notEqual(param(0), param(1));
  assert.equal(param(1), param(1));
});

test('a late parent merge rekeys earlier grandparents on the next rebuild scan', () => {
  const g = new EGraph();
  const op = (op: 'shift' | 'twice', id: number) => g.add({ op, args: [id] });
  const a = g.add({ op: 'param', payload: 0, args: [] });
  const b = g.add({ op: 'param', payload: 1, args: [] });
  // Insert the grandparent before its eventual child alternative to force a second scan.
  const p = g.add({ op: 'param', payload: 2, args: [] });
  const gp = op('shift', p);
  const q = op('twice', b), gq = op('shift', q);
  const t = op('twice', a);
  g.union(p, t, 'assumption');
  g.union(a, b, 'assumption');
  const clean = g.rebuild();
  assert.equal(g.find(q), g.find(p));
  assert.equal(g.find(gp), g.find(gq));
  assert.deepEqual(g.rebuild(), clean);
  assert.equal(g.merges.filter(m => m.reason === 'congruence').length, 2);
});

const common = '(add (twice x) (twice y))';
test('greedy phase order changes cost, and both alternatives survive saturation', () => {
  const g = experiment(common);
  assert.equal(describe(g.get('strengthFirst')).cost, 5);
  assert.equal(describe(g.get('factorFirst')).cost, 4);
  const s = g.get('search');
  assert.deepEqual(s.classes.get(s.root)!.map(n => n.op).sort(), ['add', 'shift', 'twice']);
  assert.equal(g.get('result').cost, 4);
  assert.equal(describe(g.get('input')).text, common);
  assert.equal(g.get('result').output.run('f', [20, 1]), 42);
  assert.equal(s.sources.get(result(g.get('input')).id!), s.root);
  assert.equal(g.get('result').classOf.get(result(g.get('result').output).id!), s.root);
});

test('a hidden factor beats both initial orders but early cleanup exposes it', () => {
  const g = experiment('(add (twice x) (add (twice y) 0))');
  for (const key of ['strengthFirst', 'factorFirst'] as const)
    assert.equal(describe(g.get(key)).cost, 5);
  assert.equal(g.get('result').cost, 4);
  assert.equal(describe(g.get('cleanupFirst')).cost, 4);
  assert.ok(g.get('search').merges.some(m => m.reason === 'zero'));
});

test('factoring can expose a new zero identity after initial cleanup', () => {
  const g = experiment('(add (add (twice (twice x)) (twice 0)) (twice (twice y)))');
  assert.equal(describe(g.get('cleanupFirst')).cost, 6);
  assert.equal(describe(g.get('joint')).cost, 5);
  assert.equal(g.get('result').cost, 5);
});

test('the zero identity creates a self-cycle, with a finite extraction', () => {
  const g = experiment('(add x 0)');
  const { classes, root } = g.get('search');
  assert.ok(classes.get(root)!.some(n => n.op === 'add' && n.args[0] === root));
  assert.deepEqual(describe(g.get('result').output), { cost: 1, text: 'x', operations: 0 });
});

test('an interrupted match round leaves a clean graph and reuses the source', () => {
  const g = experiment(common, { maxMatches: 1 });
  const { stats } = g.get('search');
  assert.equal(stats.stop, 'limited');
  assert.equal(stats.nodes, stats.initialNodes);
  assert.equal(stats.rounds, 0);
  assert.equal(g.get('result').cost, 5);
  g.set('budget', {});
  assert.equal(g.get('search').stats.stop, 'saturated');
  assert.equal(g.get('result').cost, 4);
  assert.equal(g.runs('input'), 1);
  assert.equal(g.runs('search'), 2);
});

test('expanded tree cost counts a shared expression once per edge', () => {
  const g = experiment('(add (shift x) (shift x))');
  assert.equal(g.get('result').cost, 5);
  assert.equal(describe(g.get('result').output).operations, 2);
});

test('minimum cost equals enumeration of every finite tree in the acyclic fixture', () => {
  const { classes, root } = experiment(common).get('search');
  function costs(id: number): number[] {
    return classes.get(id)!.flatMap(n =>
      n.args.reduce((sums, child) => sums.flatMap(s => costs(child).map(c => s + c)), [1]));
  }
  const alternatives = costs(root);
  assert.deepEqual(alternatives.sort(), [4, 4, 5, 5, 5, 5]);
  assert.equal(experiment(common).get('result').cost, Math.min(...alternatives));
});

function exact(v: V, args: number[]): bigint {
  if (v.kind === 'param') return BigInt(args[v.attrs.index]);
  if (v.kind === 'const') return BigInt(v.attrs.value);
  const x = exact(v.arg(0), args);
  return v.kind === 'add' ? x + exact(v.arg(1), args) : 2n * x;
}

test('egg 0.9.5 costs and exact modular arithmetic agree for the entire fixture set', () => {
  const fixtures = readFileSync(new URL('egg.tsv', import.meta.url), 'utf8').trim().split('\n');
  assert.equal(fixtures.length, 17); // One row per source in the pinned generator input.
  const boundaries = [0, 1, -1, -2147483648, 2147483647];
  for (const row of fixtures) {
    const [source, treeSize, best] = row.split('\t');
    const g = experiment(source);
    const input = g.get('input'), { output, cost } = g.get('result');
    assert.equal(g.get('search').stats.stop, 'saturated', source);
    assert.equal(cost, Number(treeSize), source);
    assert.equal(cost, describe(output).cost, source);
    const rust = parse(best);
    const programs = [input, g.get('factorFirst'), g.get('strengthFirst'), g.get('cleanupFirst'), g.get('joint'), output, rust];
    const arity = input.fn('f').params.length;
    const tuples = arity === 0 ? [[]] : arity === 1 ? boundaries.map(x => [x])
      : boundaries.flatMap(x => boundaries.map(y => [x, y]));
    for (const args of tuples) {
      const expected = Number(BigInt.asIntN(32, exact(result(input), args)));
      for (const m of programs) assert.equal(m.run('f', args), expected, source);
    }
  }
});
