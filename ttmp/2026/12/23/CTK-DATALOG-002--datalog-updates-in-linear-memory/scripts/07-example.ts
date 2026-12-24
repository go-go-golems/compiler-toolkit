// The running example of the design guide: everything that it prints about edge, path and their two updates comes from here.
// From the repository root: node --conditions=ctk-source <this file>
import { datalog } from '@go-go-golems/ctk-datalog';
import { instantiate } from '@go-go-golems/ctk-run';
import { lower } from './prototype.ts';
import { LinearDatabase } from './prototype-open.ts';
import { strategies } from './workloads.ts';

const text = 'edge(a,b). edge(b,c). edge(c,a). edge(c,d).\npath(X,Y) :- edge(X,Y).\npath(X,Z) :- path(X,Y), edge(Y,Z).';
const graph = datalog.compiler(text).set('strategy', strategies['both, input on a tie']);
const heading = (s: string) => console.log(`\n== ${s}`);

heading('the variants, default strategy of today');
const plans = (g: typeof graph) => { for (const { variants } of g.get('plans')) for (const { rule, phase, steps } of variants) console.log(`${phase.padEnd(7)}rule ${rule.id}  ${steps.map(s => `${s.atom.predicate.name}(${s.atom.args}) ${s.view}${s.key.length ? ' key {' + s.key + '}' : ''}`).join(', then ')}`); };
plans(datalog.compiler(text));
heading('the variants, new default strategy');
plans(graph);

heading('the database: matches and rows visited');
for (const g of [datalog.compiler(text), graph]) {
  const db = datalog.open(g.get('program')), show = (what: string) => { const [c] = db.report.components; console.log(`${g.get('strategy').name.padEnd(12)} ${what.padEnd(18)} ${c.mode}: ${c.visited} visited, ${c.attempts} matches, ${c.novel} new rows, ${c.rounds} rounds`); };
  show('first'); db.apply(b => b.insert('edge', 'd', 'e')); show('insert edge(d,e)'); db.apply(b => b.insert('edge', 'e', 'a')); show('insert edge(e,a)');
}

heading('the module: layout and functions (room for 16 rows)');
const lowered = lower(graph.get('program'), { rows: 16 });
for (const t of lowered.tables) console.log(`${lowered.names[t.id]}: rows ${t.rows}, slots ${t.slots}${[...t.indexes].map(([k, x]) => `, index {${k}} heads ${x.heads} next ${x.next}`).join('')}`);
console.log('end', lowered.bytes, '| functions:', lowered.program.ir.fns.map(f => f.name).join(', '));

const vm = instantiate({ ...lowered.program, ir: lowered.program.ir.clone() }), dv = () => vm.mem0().dv, word = (at: number) => dv().getInt32(at, true);
const g = (id: number, k: number) => vm.globals[4 * id + k].value as number, marks = () => lowered.names.map((n, id) => `${n} start ${g(id, 0)} lo ${g(id, 1)} hi ${g(id, 2)} n ${g(id, 3)}`).join('   ');
const call = vm.call.bind(vm);
vm.call = (f, args) => { const name = lowered.program.ir.fns[f].name; if (!name.startsWith('rule')) return call(f, args); const before = marks(); const r = call(f, args); console.log(`  ${name.padEnd(16)} before  ${before}\n${''.padEnd(19)}after   ${marks()}`); return r; };
const batch = (facts: readonly (readonly [string, number[]])[]) => { vm.invoke('begin', []); console.log(`  begin${''.padEnd(22)}${marks()}`); for (const [n, row] of facts) vm.invoke('insert ' + n, row); console.log(`  the edges are in${''.padEnd(11)}${marks()}`); vm.invoke('update', []); console.log(`  the end${''.padEnd(20)}${marks()}`); };
heading('the marks: first evaluation');
batch(lowered.facts.map(f => [f.name, f.row]));
heading('the marks: edge(d,e)');
batch([['edge', ['d', 'e'].map(lowered.number)]]);

heading('memory after edge(d,e)');
console.log('constants:', lowered.values.map((v, k) => `${v} ${k}`).join(', '));
for (const t of lowered.tables) {
  const n = g(t.id, 3), at = (base: number, k: number) => word(base + 4 * k), name = lowered.names[t.id];
  console.log(`${name} rows: ${Array.from({ length: n }, (_, r) => `${r}:${lowered.values[at(t.rows, 2 * r)]}${lowered.values[at(t.rows, 2 * r + 1)]}`).join(' ')}`);
  console.log(`${name} rows as words: ${Array.from({ length: 2 * n }, (_, k) => at(t.rows, k)).join(' ')}`);
  console.log(`${name} slots: ${Array.from({ length: 2 * t.room }, (_, k) => at(t.slots, k)).join(' ')}`);
  for (const [key, x] of t.indexes) {
    console.log(`${name} index {${key}} heads: ${Array.from({ length: t.room }, (_, k) => at(x.heads, k)).join(' ')}`);
    console.log(`${name} index {${key}} next:  ${Array.from({ length: n }, (_, k) => at(x.next, k)).join(' ')}`);
    for (let h = 0; h < t.room; h++) if (at(x.heads, h)) { const chain = []; for (let r = at(x.heads, h); r; r = at(x.next, r - 1)) chain.push(`${r - 1}:${lowered.values[at(t.rows, 2 * (r - 1))]}${lowered.values[at(t.rows, 2 * (r - 1) + 1)]}`); console.log(`   heads[${h}] -> ${chain.join(' -> ')}`); }
  }
}

heading('the open database, with room for 16 rows: edge(d,e), then edge(e,a), which needs 25 paths');
const db = new LinearDatabase(lower(graph.get('program'), { rows: 16 })), pairs = (rows: readonly (readonly any[])[]) => rows.map(r => r.join('')).join(' ');
console.log('version 0:', db.size('edge'), 'edges', db.size('path'), 'paths:', pairs(db.rows('path')));
db.insert(['edge', 'd', 'e']); console.log('added', pairs(db.added('path')), '| paths', db.size('path'), '| room', db.room('path'));
const layout = () => db.layout().map(([n, room, rows]) => `${n}: room ${room}, rows at ${rows}`).join('; ');
console.log('layout', layout());
db.insert(['edge', 'e', 'a']); console.log('added', pairs(db.added('path')), '| paths', db.size('path'), '| room', db.room('path'), '| grown:', db.log.length);
const roomy = new LinearDatabase(lower(graph.get('program'), { rows: 64 })).insert(['edge', 'd', 'e']).insert(['edge', 'e', 'a']);
console.log('layout', layout());
console.log('the same rows in the same order as with room for 64:', pairs(roomy.rows('path')) === pairs(db.rows('path')), pairs(roomy.added('path')) === pairs(db.added('path')));

for (const name of ['insert path', 'advance path', 'rule 0 insert 0', 'begin']) { heading('the function `' + name + '`'); console.log(String(lowered.program.ir.fn(name))); }
heading('the function `rule 1 insert 1`');
console.log(String(lowered.program.ir.fn('rule 1 insert 1')));
heading('the function `update`');
console.log(String(lowered.program.ir.fn('update')));
