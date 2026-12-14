import { describe, experiment } from '../src/index.ts';

const source = process.argv[2] ?? '(add (twice x) (add (twice y) 0))';
const g = experiment(source);
for (const stage of ['input', 'strengthFirst', 'factorFirst', 'cleanupFirst', 'joint'] as const) console.log(stage, describe(g.get(stage)));
console.log('extracted', describe(g.get('result').output));
console.log('search', g.get('search').stats);
console.table(g.get('search').merges);
