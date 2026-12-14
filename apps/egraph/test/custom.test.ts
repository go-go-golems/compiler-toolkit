import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describe, equation, experiment, extract, parse, saturate, simplify } from '../src/index.ts';

test('one recipe folds numeric attributes under either driver and preserves signed wraparound', () => {
  const fold = equation('fold', 'mul(const a, const b)', (_, b, literal) =>
    b.const(Math.imul(literal('a'), literal('b'))));
  const input = parse('(mul 2147483647 2147483647)');
  const s = saturate(input, { equations: [fold] });
  for (const output of [simplify(input, [fold]), extract(input, s).output])
    assert.deepEqual(describe(output), { text: '1', cost: 1, operations: 0 });
});

test('pattern aliases and partial subpatterns match once per distinct substitution', () => {
  const double = equation('double', 'add(a@mul(_, _), a)', (get, b) => b.twice(get('a')));
  const input = parse('(add (mul x y) (mul x y))');
  const s = saturate(input, { equations: [double] });
  assert.equal(s.stats.matches, 2); // one productive round and one stable round
  assert.equal(extract(input, s).cost, 4);
  assert.equal(saturate(parse('(add (mul x y) (mul y x))'), { equations: [double] }).stats.matches, 0);
});

test('cost changes invalidate only extraction and never favor a self-cycle', () => {
  const g = experiment('(add (twice x) 0)');
  g.set('weight', n => n.op === 'shift' ? 2 : 1);
  assert.equal(describe(g.get('result').output).text, '(twice x)');
  g.set('weight', n => n.op === 'twice' ? 2 : 1);
  assert.equal(describe(g.get('result').output).text, '(shift x)');
  assert.equal(g.runs('search'), 1);
  assert.equal(g.runs('result'), 2);
  g.set('weight', () => 0);
  assert.throws(() => g.get('result'), /positive integer node weight/);
});

test('a growing caller rule cannot publish a partially admitted round', () => {
  const expand = equation('expand', 'a@add', (get, b) => b.add(get('a'), b.const(0)));
  const input = parse('(add x (add y z))');
  const s = saturate(input, { equations: [expand], maxMatches: 1 });
  assert.equal(s.stats.stop, 'limited');
  assert.equal(s.stats.nodes, s.stats.initialNodes);
  assert.equal(s.stats.merges, 0);
});
