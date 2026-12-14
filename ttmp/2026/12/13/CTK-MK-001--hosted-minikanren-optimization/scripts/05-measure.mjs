// Structural work only. Each list cell adds one pair node and one atomic element.
// For each length compare a fully ground list with a list ending in an open variable.
import { compile, eq, fresh, list, pair, run, v } from '@go-go-golems/ctk-minikanren';

console.log('shape,length,policy,answers,attempts,checks,visits,lookups,analysisVisits');
for (const n of [0, 1, 2, 3]) {
  const items = Array.from({ length: n }, (_, i) => BigInt(i));
  for (const [shape, term] of [
    ['ground', list(...items)],
    ['open', items.reduceRight((tail, item) => pair(item, tail), v('tail'))],
  ]) {
    const graph = compile({ names: ['q'], body: fresh(['tail'], eq(v('q'), term)) });
    for (const policy of ['checked', 'specialized']) {
      const plan = graph.get(policy);
      const { answers, work } = run(plan);
      console.log([shape, n, policy, answers.length, work.attempts, work.checks, work.visits, work.lookups, plan.visits ?? 0].join(','));
    }
  }
}
