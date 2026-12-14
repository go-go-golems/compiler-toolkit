import { equation, extract, parse, saturate, simplify } from '../src/index.ts';
import type { Weight } from '../src/index.ts';

// A family of sparse bilinear forms u^T A v. Each selected entry of the binary matrix A
// contributes a product of an input from u and an input from v.
export type Product = readonly [string, string];

const factor = [
  equation('row', 'add(mul(a, x), mul(a, y))', (v, b) => b.mul(v('a'), b.add(v('x'), v('y')))),
  equation('column', 'add(mul(a, x), mul(b, x))', (v, b) => b.mul(b.add(v('a'), v('b')), v('x'))),
];
const reorder = [
  equation('swap', 'add(x, y)', (v, b) => b.add(v('y'), v('x'))),
  equation('associate', 'add(add(x, y), z)', (v, b) => b.add(v('x'), b.add(v('y'), v('z')))),
];

function sum(values: string[]) {
  return values.reduce((x, y) => `(add ${x} ${y})`);
}

export function optimize(products: readonly Product[]) {
  const source = sum(products.map(([a, x]) => `(mul ${a} ${x})`));
  const input = parse(source);
  const greedy = simplify(input, factor);
  // Each reduction saves a multiplication. Swaps and reassociation are deliberately reserved
  // for equality search because destructive commutativity would never reach a fixed point.
  const search = saturate(input, { equations: [...factor, ...reorder] });
  const unit = extract(input, search);
  const rowNames = new Set(products.map(([a]) => a));
  const params = input.fn('f').params.map(p => p.name!);
  // Rematerializing a row input from two cheaper inputs costs one add and two leaves.
  const rowWeight: Weight = n => n.op === 'param' && rowNames.has(params[n.payload!]) ? 3 : 1;
  const weighted = extract(input, search, rowWeight);
  return { source, input, params, rowWeight, greedy, search, unit, weighted };
}

// Exhaust the first supports that can contain a full 2x2 rectangle, competing row and column
// factorizations, or isolated products. Matrix and variable order are fixed across the corpus.
export const rows = ['a', 'b', 'c'], columns = ['x', 'y', 'z'];
export function* supports() {
  const entries = rows.flatMap(a => columns.map(x => [a, x] as const));
  for (let i = 0; i < entries.length; i++)
    for (let j = i + 1; j < entries.length; j++)
      for (let k = j + 1; k < entries.length; k++)
        for (let l = k + 1; l < entries.length; l++)
          yield [entries[i], entries[j], entries[k], entries[l]];
}

function distinct(terms: Product[], side: 0 | 1) {
  return new Set(terms.map(pair => pair[side])).size;
}

/** Independent minimum: partition products into disjoint rectangles. No CTK IR or rewrites. */
export function optimum(products: Product[], rowCost: number) {
  const memo = new Map<number, number>();
  function best(mask: number): number {
    const cached = memo.get(mask);
    if (cached !== undefined) return cached;
    const terms = products.filter((_, i) => mask & (1 << i));
    const r = distinct(terms, 0), c = distinct(terms, 1);
    // In a full rectangle, one product of two sums uses every variable exactly once.
    let cost = terms.length === r * c ? (rowCost + 1) * r + 2 * c - 1 : Infinity;
    for (let part = (mask - 1) & mask; part; part = (part - 1) & mask) {
      const rest = mask ^ part;
      if (part < rest) cost = Math.min(cost, best(part) + 1 + best(rest));
    }
    memo.set(mask, cost);
    return cost;
  }
  return best((1 << products.length) - 1);
}

/** Stronger hand-coded control: group all products by row or all by column and take the cheaper. */
export function grouped(products: Product[]) {
  // Each of k groups is a variable times a sum. The k groups themselves take k-1 additions.
  const groups = Math.min(distinct(products, 0), distinct(products, 1));
  return 2 * (products.length + groups) - 1;
}
