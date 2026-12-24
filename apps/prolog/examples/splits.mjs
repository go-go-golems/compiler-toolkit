// All ways to split a list, by running append backwards: npm run -s example -w apps/prolog
import { createRequire } from 'node:module';
import { answers, compile, engines, optimize } from '../src/index.ts';

createRequire(import.meta.url)('@go-go-golems/ctk-logic-textbook/engines')(9);       // the textbook reads the text
const { clauses, goals, vars } = Index.load(`
  app([], L, L).
  app([H|T], L, [H|R]) :- app(T, L, R).
`, 'app(X, Y, [1, 2])');

const compiled = compile(clauses, goals);
optimize(compiled);
console.log(compiled.program.ir.fns.map(f => f.name).filter(name => name.startsWith('app')).join('\n'));

const run = engines.wasm(compiled.program, compiled.at.end);
for (const values of answers(compiled, run)) console.log(values.map((v, i) => `${vars[i].name} = ${Prolog.writeq(v)}`).join(', '));
run.close();
