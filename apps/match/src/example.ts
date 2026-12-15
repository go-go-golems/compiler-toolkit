import { match } from './index.ts';
import type { Cases } from './index.ts';

const fallback = (c: Cases) => c.row('C', p => [p.any(), p.false()]);
export function classify() {
  return match.cases('classify')
    .inputs(match.bool, match.bool)
    .row('A', p => [p.true(), p.true()])
    .row('B', p => [p.any(), p.true()])
    .use(fallback)
    .doc({ summary: 'Classify two Boolean values.' });
}

export function compare() {
  const g = match.compiler(classify());
  const actions = { A: () => 'both', B: () => 'second only', C: () => 'second false' };
  const rows = [];
  for (const strategy of Object.values(match.strategies)) {
    const program = g.set('strategy', strategy).get('decision');
    const { treeSize, nodes } = program.graph;
    let tests = 0;
    const results = [];
    for (const x of [false, true]) for (const y of [false, true]) {
      const run = program.run([x, y], actions);
      tests += run.work.tests;
      if (run.matched) results.push(run.value);
    }
    rows.push({ strategy: strategy.name, tests, treeSize, nodes: nodes.length, results });
  }
  return rows;
}
