// All ways to split a list, by running append backwards: npm run -s example -w apps/prolog
import { prolog } from '../src/index.ts';

const program = prolog.open(`
  app([], L, L).
  app([H|T], L, [H|R]) :- app(T, L, R).
`), goal = 'app(X, Y, [1, 2])';

console.log(program.compile(goal).program.ir.fns.map(f => f.name).filter(name => name.startsWith('app')).join('\n'));
for (const answer of program.query(goal)) console.log(String(answer));
