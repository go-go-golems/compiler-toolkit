import { compile, run } from '../src/index.ts';
import { calendar, roster } from './roster.ts';

console.log('days,policy,answers,instructions,sharedIndexes,probes,candidateRows,attempts,checks,lookups');
for (let weeks = 1; weeks <= calendar.weeks; ++weeks) {
  const days = weeks * calendar.week.length;
  const graph = compile(roster(calendar, days));
  for (const policy of ['checked', 'specialized'] as const) {
    const plan = graph.get(policy);
    const indexes = new Set(plan.nodes.flatMap(n => n.kind === 'scan' && n.index ? [n.index] : []));
    const { answers, work } = run(plan);
    console.log([days, policy, answers.length, plan.nodes.length, indexes.size,
      work.probes, work.rows, work.attempts, work.checks, work.lookups].join(','));
  }
}
