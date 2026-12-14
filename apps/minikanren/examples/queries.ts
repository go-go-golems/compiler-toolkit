import { both, compile, either, eq, fresh, list, run, show, v } from '../src/index.ts';

const q = v('q'), x = v('x');
const query = compile({
  names: ['q'],
  body: fresh(['x'],
    either(eq(x, 'red'), eq(x, 'blue')),
    eq(q, list(x)),
    eq(x, 'red')),
});
for (const stage of ['checked', 'specialized'] as const) {
  const plan = query.get(stage);
  console.log(stage);
  for (const n of plan.nodes)
    if (n.kind === 'unify') console.log(n.source, n.proof ? 'ground ' + n.proof : 'check');
  const { answers, work } = run(plan);
  console.log(answers.map(tuple => tuple.map(show)), work);
}

// A branch which leaves x open invalidates the proof at the join.
const mixed = compile({ names: ['x'], body: both(either(eq(x, 'red'), both()), eq(x, list(x))) });
console.log('cyclic query', run(mixed.get('specialized')));
