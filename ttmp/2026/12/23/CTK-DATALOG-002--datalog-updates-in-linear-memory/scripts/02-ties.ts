// D1: two goals with equally many known columns. Which one first?
// From the repository root: node --conditions=ctk-source <this file>
import { datalog } from '@go-go-golems/ctk-datalog';
import type { Candidate, Database } from '@go-go-golems/ctk-datalog';
import { random } from '../../../../../../apps/datalog/test/random.ts';
import { graph, median } from './workloads.ts';

const base = (c: Candidate) => c.view === 'delta' ? Infinity : c.key.length, input = (c: Candidate) => c.atom.predicate.input;
const strategies = {
  'source order on a tie': datalog.strategy('source order', base),
  'input on a tie': datalog.strategy('input', c => base(c) + (input(c) ? .5 : 0)),
  'input on a tie of known goals': datalog.strategy('input, known', c => base(c) + (input(c) && c.key.length ? .5 : 0)),
};
const visited = (db: Database) => db.report.components.reduce((n, c) => n + c.visited, 0);

// 1. Is the pair (X,Z) a path with a last edge? Both goals know one column once the pair is known. D5's checks look like this.
const { facts, later } = graph(400, 800, 15);
for (const body of ['ask(X,Z), path(X,Y), edge(Y,Z)', 'ask(X,Z), edge(Y,Z), path(X,Y)']) for (const [name, s] of Object.entries(strategies)) {
  const g = datalog.compiler(facts('path, linear') + `path(X,Y) :- edge(X,Y). path(X,Z) :- path(X,Y), edge(Y,Z). hit(X,Z) :- ${body}.`, s => s.input('ask', 2)).set('strategy', s);
  const db = datalog.open(g.get('program'));
  console.log(`hit(X,Z) :- ${body}. ${name}: ${median(later.map(e => visited(db.apply(b => b.insert('ask', ...e)))))} rows visited for one question (median of 15)`);
}
// 2. Small random programs, whose goals stand in any order: all rows visited, first evaluation and 4 batches each.
const total = Object.fromEntries(Object.keys(strategies).map(k => [k, [0, 0]])), different = new Map<string, number>();
const r = random(5);
for (let i = 0; i < 400; i++) {
  const { source, arity, constants } = r.program(), g = datalog.compiler(source);
  const batches = r.list(4, () => r.list(1 + r.int(2), () => { const n = r.pick(['e', 'f', 'g']); return [n, r.list(arity[n], () => r.pick([...constants, 'new']))] as const; }).filter(([n]) => new RegExp(`\\b${n}\\(`).test(source)));
  let first = '';
  for (const [name, s] of Object.entries(strategies)) {
    const program = g.set('strategy', s).get('program'), db = datalog.open(program), order = JSON.stringify(program.plans.flatMap(p => p.variants.map(v => v.steps.map(x => x.atom.occurrence))));
    if (!first) first = order; else if (order !== first) different.set(name, (different.get(name) ?? 0) + 1);
    total[name][0] += visited(db);
    for (const b of batches) total[name][1] += visited(db.apply(x => { for (const [n, row] of b) x.insert(n, ...row); }));
  }
}
for (const [name, [a, b]] of Object.entries(total)) console.log(`400 random programs, ${name}: ${a} rows visited at first, ${b} in 1600 batches; ${different.get(name) ?? 0} programs with other plans`);
