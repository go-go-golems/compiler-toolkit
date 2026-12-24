// D1: the other users of apps/datalog. Does the default strategy reach them, and what does it do to their work?
// apps/sqlite: a digest of all bytecode and IR for random rules, to compare before and after the change.
// apps/hm: the rows that the slot allocator's three rules visit, with each strategy, for one batch into an empty database.
// From the repository root: node --conditions=ctk-source --stack-size=4000 <this file>
import { createHash } from 'node:crypto';
import { datalog } from '@go-go-golems/ctk-datalog';
import { hm } from '@go-go-golems/ctk-hm';
import { keyFirst } from '../../../../../../apps/sqlite/src/lower.ts';
import { lines, listing, mainOf, rules } from '../../../../../../apps/sqlite/src/index.ts';
import { Random, randomRules } from '../../../../../../apps/sqlite/test/random.ts';
import { withSlots } from '../../../../../../apps/hm/examples/allocate.ts';
import { assemble, plan } from '../../../../../../apps/datalog/src/plan.ts';
import { components } from '../../../../../../apps/datalog/src/components.ts';
import { strategies } from './workloads.ts';

console.log('the default of datalog.compiler:', datalog.compiler('p(X) :- q(X).').get('strategy').name);

const r = new Random(11), digest = createHash('sha256'), used = new Set<string>();
let programs = 0;
for (let i = 0; i < 150; i++) {
  const { source, tables, derived } = randomRules(r);
  const g = rules({ access: (table, key, arity) => ({ table, order: keyFirst(key, arity), sorted: true }) }, source, s => { for (const [name, arity] of tables) s.input(name, arity); });
  used.add(g.get('strategy').name);
  for (const goal of derived) {
    g.set('goal', goal);
    digest.update(listing(g.get('bytecode'))).update(lines(mainOf(g.get('kept'))).map(l => l.text).join('\n'));
    programs++;
  }
}
console.log(`apps/sqlite: strategy ${[...used]}, ${programs} programs, sha256 of their bytecode and IR ${digest.digest('hex').slice(0, 16)}`);

const lets = (n: number) => Array.from({ length: n }, (_, i) => `let x${i} = ${i ? `x${i - 1} + ` : ''}${i} in`).join(' ') + ` x${n - 1} + x0`;
const sources: Record<string, string> = {
  'examples/slots.ts': 'let rec sum = fun n -> let a = n + -1 in let b = a + 1 in if b == 0 then 0 else b + sum a in let x = sum 5 in let y = x + 1 in let z = y + 1 in (x,z)',
  '30 nested lets': lets(30), '120 nested lets': lets(120),
};
const open = datalog.open, now = () => performance.now();
for (const [name, source] of Object.entries(sources)) for (const [strategy, s] of Object.entries({ 'the default': undefined, 'most known columns': strategies['most known columns (today)'], 'delta first, input on a tie': strategies['both, input on a tie'] })) {
  const opened: ReturnType<typeof open>[] = [];
  datalog.open = program => { const db = open(s ? assemble(program.bound, plan(components(program.bound), s)) : program); opened.push(db); return db; };
  const g = withSlots(hm.compiler(source)); g.get('closures');
  const t = now(), { frames } = g.get('allocation'), ms = now() - t;
  const sum = (f: (c: ReturnType<typeof open>['report']['components'][number]) => number) => opened.flatMap(db => db.report.components).reduce((n, c) => n + f(c), 0);
  console.log(`apps/hm, ${name}, ${strategy}: ${sum(c => c.visited)} visited, ${sum(c => c.attempts)} matches, ${ms.toFixed(1)} ms, slots ${frames.map(f => f.before + '->' + f.after)}`);
}
