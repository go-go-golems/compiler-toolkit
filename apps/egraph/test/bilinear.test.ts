import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describe } from '../src/index.ts';
import { columns, grouped, optimize, optimum, rows, supports } from '../examples/bilinear.ts';

test('a rank-one rectangle exposes a factor absent from the two one-sided groupings', () => {
  const products = [['a', 'x'], ['a', 'y'], ['b', 'x'], ['b', 'y']] as const;
  const { unit, input } = optimize(products);
  assert.equal(describe(input).cost, 15);
  assert.equal(grouped([...products]), 11);
  assert.equal(unit.cost, 7);
  assert.equal(describe(unit.output).operations, 3);
});

test('every four-entry support agrees with independent rectangle partitions and modular arithmetic', () => {
  const names = [...rows, ...columns];
  // The nine pairs of unit vectors isolate each matrix coefficient. Rotate signed boundary
  // values across all inputs to exercise nontrivial sums, products and overflow.
  const inputs: Map<string, number>[] = rows.flatMap(a => columns.map(x => new Map([[a, 1], [x, 1]])));
  const words = [0, 1, -1, 2147483647, -2147483648];
  for (const offset of words.keys())
    inputs.push(new Map(names.map((name, i) => [name, words[(i + offset) % words.length]])));

  let cases = 0;
  for (const products of supports()) {
    cases++;
    const { params, rowWeight, source, input, greedy, search, unit, weighted } = optimize(products);
    assert.equal(search.stats.stop, 'saturated', source);
    assert.equal(unit.cost, optimum(products, 1), source);
    assert.equal(describe(unit.output).cost, unit.cost, source);
    assert.equal(weighted.cost, optimum(products, 3), source);
    assert.equal(describe(weighted.output, rowWeight).cost, weighted.cost, source);
    for (const assignment of inputs) {
      const arg = (name: string) => assignment.get(name) ?? 0;
      const value = products.reduce((n, [a, x]) => n + BigInt(arg(a)) * BigInt(arg(x)), 0n);
      const args = params.map(arg);
      for (const m of [input, greedy, unit.output, weighted.output])
        assert.equal(m.run('f', args), Number(BigInt.asIntN(32, value)), source);
    }
  }
  assert.equal(cases, (9 * 8 * 7 * 6) / (4 * 3 * 2)); // choose four of nine positions
});
