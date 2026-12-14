// From the repository root with node --conditions=ctk-source.
import { compile, run, show } from '@go-go-golems/ctk-minikanren';
import { walks, network, circuitAnswers } from '../../../../../../apps/minikanren/examples/network.ts';
const graph = compile(walks(network, 'Central'));
for (const name of ['checked', 'specialized']) {
  const plan = graph.get(name);
  const { answers, stopped, work } = run(plan, { limit: circuitAnswers });
  const indexes = new Set(plan.nodes.flatMap(n=>n.kind === 'scan' && n.index ? [n.index] : []));
  console.log(JSON.stringify({name, edges:network.length, answers:answers.length, stopped,
    first:answers[0].map(show), last:answers[answers.length-1].map(show),
    instructions:plan.nodes.length, indexes:indexes.size, solverVisits:plan.visits, work}, null, 2));
}
