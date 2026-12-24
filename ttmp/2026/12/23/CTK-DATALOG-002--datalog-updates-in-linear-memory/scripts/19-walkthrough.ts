// The running example of the project report, from the finished code: rounds, matches, marks, index chains, and a growth.
// From the repository root: node --conditions=ctk-source <this file>
import { datalog } from '@go-go-golems/ctk-datalog';
import { lower, open } from '@go-go-golems/ctk-datalog/mid';
import { instantiate } from '@go-go-golems/ctk-run';
import { graph, median, rules } from './workloads.ts';

const facts = 'edge(a,b). edge(b,c). edge(c,a). edge(c,d).\n', linear = facts + rules['path, linear'], double = facts + rules['path, two recursive goals'];
const heading = (s: string) => console.log(`\n== ${s}`), text = (rows: readonly (readonly unknown[])[]) => rows.map(r => r.join('')).join(' ');
const programOf = (source: string, strategy: 'indexed' | 'delta' = 'delta') => datalog.compiler(source).set('strategy', datalog.strategies[strategy]).get('program');
type Program = ReturnType<typeof programOf>;

heading('repeated evaluation: every round applies both rules to all known rows');
function repeated(edges: readonly string[][], show = false) {
  const from = new Map<string, string[]>(), path = new Map<string, [string, string]>();
  for (const [x, y] of edges) from.set(x, [...from.get(x) ?? [], y]);
  let matches = 0, rounds = 0;
  for (let more = true; more;) {
    const known = [...path.values()], found: string[] = []; let n = 0;
    const add = (x: string, z: string) => { n++; if (!path.has(x + ',' + z)) { path.set(x + ',' + z, [x, z]); found.push(x + z); } };
    for (const [x, y] of edges) add(x, y);
    for (const [x, y] of known) for (const z of from.get(y) ?? []) add(x, z);
    rounds++; matches += n; more = found.length > 0;
    if (show) console.log(`  round ${rounds}: ${n} matches, new: ${found.join(' ') || 'none'}`);
  }
  return { rounds, matches, rows: path.size };
}
console.log(repeated([['a', 'b'], ['b', 'c'], ['c', 'a'], ['c', 'd']], true));
for (const n of [400, 1000]) {
  const g = graph(n, 2 * n, 1), edges = g.facts('path, linear').trim().split('\n').map(l => l.slice(5, -2).split(','));
  const [c] = datalog.open(programOf(g.facts('path, linear') + rules['path, linear'])).report.components;
  console.log(`${n} nodes, ${2 * n} edges: repeated`, repeated(edges), `| with deltas: ${c.attempts} matches, ${c.novel} rows, ${c.rounds} rounds`);
}

heading('one more edge in random graphs: medians of 15 edges');
for (const [w, n] of [['path, linear', 400], ['path, two recursive goals', 200], ['same generation', 400]] as const) for (const s of ['indexed', 'delta'] as const) {
  const g = graph(n, 2 * n, 15), db = datalog.open(programOf(g.facts(w) + rules[w], s)), seen: Record<string, number[]> = { visited: [], attempts: [], novel: [] };
  for (const e of g.later) { db.apply(b => b.insert('edge', ...e)); for (const k in seen) seen[k].push((db.report.components[0] as any)[k]); }
  console.log(`  ${w}, ${n} nodes, ${s}: ${median(seen.visited)} visited, ${median(seen.attempts)} matches, ${median(seen.novel)} new rows`);
}

{ // the 30 insertions of 17-thirty.ts, one by one
  const g = graph(1000, 2000, 30), db = datalog.open(programOf(g.facts('path, linear') + rules['path, linear'])), each: { visited: number; attempts: number; novel: number }[] = [];
  for (const e of g.later) { db.apply(b => b.insert('edge', ...e)); each.push(db.report.components[0]); }
  const total = (k: 'visited' | 'attempts' | 'novel') => each.reduce((n, c) => n + c[k], 0), novel = each.map(c => c.novel).sort((a, b) => b - a);
  console.log(`  path, linear, 1000 nodes, delta, 30 edges together: ${total('visited')} visited, ${total('attempts')} matches, ${total('novel')} new rows; median ${median(each.map(c => c.attempts))} matches`);
  console.log(`  new rows by edge, sorted: ${novel.join(' ')}; edges without a new path: ${novel.filter(n => n === 0).length}`);
}

heading('the variants');
const showPlans = (p: Program) => { for (const { variants } of p.plans) for (const { rule, phase, steps } of variants) console.log(`  ${phase.padEnd(7)}rule ${rule.id}  ${steps.map(s => `${s.atom.predicate.name}(${s.atom.args}) ${s.view}${s.key.length ? ' key {' + s.key + '}' : ''}`).join(', then ')}`); };
for (const [name, source] of [['linear', linear], ['two recursive goals', double]]) for (const s of ['indexed', 'delta'] as const) { console.log(`${name}, ${s}`); showPlans(programOf(source, s)); }

heading('the database: rows visited, matches, new rows, rounds');
const work = (p: Program, label: string) => {
  const db = datalog.open(p), show = (what: string) => { const [c] = db.report.components; console.log(`  ${label.padEnd(34)}${what.padEnd(17)}${c.visited} visited, ${c.attempts} matches, ${c.novel} new, ${c.rounds} rounds, ${db.relation('path').size} paths`); };
  show('first'); for (const e of [['d', 'e'], ['e', 'a']]) { db.apply(b => b.insert('edge', ...e)); show(`edge(${e})`); }
};
const wrong = (p: Program): Program => ({ ...p, plans: p.plans.map(s => ({ ...s, variants: s.variants.map(v => ({ ...v, steps: v.steps.map(x => (x.view === 'old' ? { ...x, view: 'current' as const } : x)) })) })) });
for (const s of ['indexed', 'delta'] as const) work(programOf(linear, s), `linear, ${s}`);
for (const s of ['indexed', 'delta'] as const) work(programOf(double, s), `two goals, ${s}`);
work(wrong(programOf(double)), 'two goals, old reads current');

const lowered = lower(programOf(linear), { rows: 16 }), names = lowered.relations.map(r => r.name), constants = [...lowered.constants, ...['a', 'b', 'c', 'd', 'e'].filter(x => !lowered.constants.includes(x))];
heading('the module, with room for 16 rows');
console.log(lowered.relations.map(r => `${r.name}: id ${r.id}, room ${r.room}, rows at ${r.rows}`).join('; '), '| end', lowered.bytes);
console.log('functions:', lowered.program.ir.fns.map(f => f.name).join(', '));
console.log('words:', constants.map((v, k) => `${v} ${k}`).join(', '));

function machine(trace: boolean) {
  const vm = instantiate({ ...lowered.program, ir: lowered.program.ir.clone() }), dv = vm.mem0().dv, word = (at: number) => dv.getInt32(at, true);
  const g = (id: number, k: number) => vm.globals[4 * id + k].value as number, marks = () => names.map((n, id) => `${n} ${[0, 1, 2, 3].map(k => g(id, k)).join(' ')}`).join(' | ');
  const call = vm.call.bind(vm), counts = { matches: 0 };
  vm.call = (f, args) => {
    const { name } = lowered.program.ir.fns[f];
    if (name.startsWith('insert')) counts.matches++;
    const shown = trace && /^(rule|advance)/.test(name), r = call(f, args);
    if (shown) console.log(`  ${name.padEnd(18)}${marks()}`);
    return r;
  };
  const say = (what: string) => { if (trace) console.log(`  ${what.padEnd(18)}${marks()}`); };
  const batch = (rows: readonly string[][], spoil?: () => void) => {
    vm.invoke('begin', []); spoil?.(); say('(begin)');
    for (const r of rows) vm.invoke('insert edge', r.map(x => constants.indexOf(x)));
    say('(rows inserted)');
    counts.matches = 0; vm.invoke('update', []);
    return counts.matches;
  };
  return { vm, word, g, batch };
}
const first = [['a', 'b'], ['b', 'c'], ['c', 'a'], ['c', 'd']];
const m = machine(true);
heading('marks (start lo hi n) after each function: the first evaluation');
console.log('matches', m.batch(first));
heading('marks (start lo hi n) after each function: edge(d,e)');
console.log('matches', m.batch([['d', 'e']]));

// Matches and new rows of every call of a rule, counted in the generated code. Room for 64 rows, so that nothing grows.
function perCall(p: Program, batches: readonly (readonly string[][])[]) {
  const l = lower(p, { rows: 64 }), vm = instantiate({ ...l.program, ir: l.program.ir.clone() }), dv = vm.mem0().dv, path = l.relations.find(r => r.name === 'path')!;
  const words = [...l.constants, ...['a', 'b', 'c', 'd', 'e'].filter(x => !l.constants.includes(x))], size = () => vm.globals[4 * path.id + 3].value as number;
  const call = vm.call.bind(vm); let matches = 0;
  vm.call = (f, args) => {
    const { name } = l.program.ir.fns[f], before = matches, n = size();
    if (name.startsWith('insert')) matches++;
    const r = call(f, args);
    if (name.startsWith('rule')) console.log(`    ${name.padEnd(18)}${matches - before} matches, new: ${Array.from({ length: size() - n }, (_, k) => [0, 1].map(c => words[dv.getInt32(path.rows + 8 * (n + k) + 4 * c, true)]).join('')).join(' ') || 'none'}`);
    return r;
  };
  for (const rows of batches) {
    vm.invoke('begin', []);
    for (const row of rows) vm.invoke('insert edge', row.map(x => words.indexOf(x)));
    console.log(`  batch ${text(rows)}`); matches = 0; vm.invoke('update', []); console.log(`    all: ${matches} matches`);
  }
}
heading('matches of every call of a rule');
console.log('one recursive goal'); perCall(programOf(linear), [first, [['d', 'e']], [['e', 'a']]]);
console.log('two recursive goals'); perCall(programOf(double), [first]);
console.log('two recursive goals, old reads current'); perCall(wrong(programOf(double)), [first]);

heading('memory after edge(d,e)');
const [edge, path] = lowered.relations, W = 4, room = 16;
const slots = { edge: edge.rows + W * 2 * room, path: path.rows + W * 2 * room }, end = slots.path + W * 2 * room;
const indexes = [{ of: edge, column: 0, heads: end, next: end + W * room }, { of: path, column: 1, heads: end + 2 * W * room, next: end + 3 * W * room }];
for (const r of lowered.relations) {
  const n = m.g(r.id, 3);
  console.log(`${r.name} rows at ${r.rows}: ${Array.from({ length: n }, (_, k) => `${k}:${[0, 1].map(c => constants[m.word(r.rows + 8 * k + 4 * c)]).join('')}`).join(' ')}`);
  console.log(`${r.name} slots at ${slots[r.name as 'edge']}: ${Array.from({ length: 32 }, (_, k) => m.word(slots[r.name as 'edge'] + 4 * k)).join(' ')}`);
}
for (const { of, column, heads, next } of indexes) {
  console.log(`${of.name} index {${column}}: heads at ${heads}, next at ${next}`);
  for (let h = 0; h < room; h++) {
    const chain: string[] = [];
    for (let r = m.word(heads + 4 * h); r; r = m.word(next + 4 * (r - 1))) chain.push(`${r - 1}:${[0, 1].map(c => constants[m.word(of.rows + 8 * (r - 1) + 4 * c)]).join('')}`);
    if (chain.length) console.log(`   heads[${h}] = ${m.word(heads + 4 * h)} -> ${chain.join(' -> ')}`);
  }
}

heading('edge(d,e) again, but `begin` has not moved `start`');
const spoiled = machine(false);
spoiled.batch(first);
console.log('matches', spoiled.batch([['d', 'e']], () => { for (const id of [0, 1]) spoiled.vm.globals[4 * id].value = 0; }), '| paths', spoiled.g(1, 3));

heading('the open database, with room for 16 rows');
const db = open(lowered), show = () => console.log(`version ${db.report.version}: added ${text(db.changes('path').added)} | restarts ${db.report.restarts} | ${db.report.relations.map(r => `${r.name} ${r.rows} of ${r.room}`).join(', ')}`);
show();
const kept = db.relation('path');
for (const e of [['d', 'e'], ['e', 'a']]) { db.apply(b => b.insert('edge', ...e)); show(); }
console.log('the snapshot of version 0:', text(kept.rows()));
const roomy = open(lower(programOf(linear), { rows: 64 })).apply(b => b.insert('edge', 'd', 'e')).apply(b => b.insert('edge', 'e', 'a'));
console.log('the same rows in the same order as with room for 64:', text(roomy.relation('path').rows()) === text(db.relation('path').rows()));

heading('the function `rule 1 insert 1`');
console.log(String(lowered.program.ir.fn('rule 1 insert 1')));
