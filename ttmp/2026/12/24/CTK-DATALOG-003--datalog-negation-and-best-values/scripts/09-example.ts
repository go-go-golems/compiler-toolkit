// The example of the guide, with everything that it shows: plans, rounds, the rows in memory, marks, heirs, changes.
// From the repository root: node --conditions=ctk-source <this file>
import { instantiate } from '@go-go-golems/ctk-run';
import { Constants } from './prototype/constants.ts';
import { datalog } from './prototype/index.ts';
import type { Row, Value } from './prototype/index.ts';
import { open, withMid } from './prototype/mid.ts';

const text = `node(a). node(b). node(c). node(d). node(e).
edge(a,b,7). edge(a,c,1). edge(c,b,2). edge(b,d,1). source(a,0).
dist(X, min(C))     :- source(X, C).
dist(Y, min(C + W)) :- dist(X, C), edge(X, Y, W).
reach(X)            :- dist(X, C).
alone(X)            :- node(X), not reach(X).`;
const g = withMid(datalog.compiler(text), { rows: 16 }), program = g.get('program'), lowered = g.get('mid');
const show = (rows: readonly Row[]) => rows.map(r => r.join(' ')).join(' | ') || '-';
console.log('groups:'); for (const { component: c, variants } of program.plans) {
  console.log(`  ${c.predicates.map(p => p.name)}: reads ${c.dependencies.map(p => p.name)}${c.negated.length ? ', negates ' + c.negated.map(p => p.name) : ''}${c.recursive ? ', recursive' : ''}${c.improves ? ', improves' : ''}`);
  for (const v of variants) console.log(`    rule ${v.rule.id} ${v.phase.padEnd(6)} ${v.steps.map(s => `${s.view} ${s.atom.predicate.name}(${s.atom.args.map((a, i) => typeof a !== 'number' ? a : (s.writes[i] ? '' : '=') + v.rule.variables[a])})${s.absent.map(a => ' not ' + a.predicate.name)}`).join(', ')}${v.rule.sum ? `; sum ${v.rule.sum.of.map(x => typeof x === 'number' ? v.rule.variables[x] : x)}` : ''}${v.passes.length ? '; passes on ' + v.passes.map(a => a.predicate.name) : ''}`);
}
const db = datalog.open(program), linear = open(lowered), vm = instantiate(lowered.program), words = new Constants(lowered.constants), memory = vm.mem0().dv;
const own = lowered.program.module.globals.length;
const marks = (id: number) => ['start', 'lo', 'hi', 'n', 'base', 'was', 'replaced', 'lost'].map((n, k) => `${n} ${(vm as any).globals?.[8 * id + k]?.value ?? '?'}`).join('  ');
function run(what: string, edits: readonly [string, ...Value[]][], first = false) {
  console.log(`\n${what}`);
  if (!first) for (const d of [db, linear]) d.apply(b => { for (const [name, ...row] of edits) b.insert(name, ...row); });
  vm.invoke('begin', [first ? 1 : 0]);
  for (const [name, ...row] of first ? program.bound.facts.map(f => [f.predicate.name, ...f.row] as [string, ...Value[]]) : edits) vm.invoke('insert ' + name, row.map(v => words.word(v)));
  vm.invoke('update', [64]);
  for (const c of db.report.components) console.log(`  ${c.predicates.join()}: ${c.mode}, ${c.rounds} rounds, ${c.attempts} matches, ${c.novel} new`);
  for (const name of ['dist', 'reach', 'alone']) {
    const t = lowered.relations.find(r => r.name === name)!, n = vm.invoke('size of ' + name, [])[0] as number, w = (at: number) => memory.getInt32(at, true);
    console.log(`  ${name}: ${show(db.relation(name).rows())}; added ${show(db.changes(name).added)}; removed ${show(db.changes(name).removed)}`);
    console.log(`    memory: ${Array.from({ length: n }, (_, r) => `${r}:${Array.from({ length: t.arity }, (_, k) => words.value(w(t.rows + 4 * (r * t.arity + k)))).join(' ')}${w(t.heirs! + 4 * r) ? ' heir ' + (w(t.heirs! + 4 * r) - 1) : ''}`).join(' | ')}`);
    console.log(`    marks: ${marks(t.id)}`);
    const { added, removed } = linear.changes(name), sorted = (rows: readonly Row[]) => rows.map(String).sort().join(';');
    if (sorted(added) !== sorted(db.changes(name).added) || sorted(removed) !== sorted(db.changes(name).removed) || sorted(linear.relation(name).rows()) !== sorted(db.relation(name).rows())) throw Error('different: ' + name);
  }
  console.log(`  report of linear memory: ${linear.report.relations.map(r => `${r.name} ${r.rows}+${r.dead}`).join(', ')}`);
}
console.log(`globals: ${own}, constants ${lowered.constants.map((c, k) => `${c}=${2 * k}`).join(' ')}`);
run('version 0', [], true);
run('version 1: edge(a,d,1)', [['edge', 'a', 'd', 1n]]);
run('version 2: edge(d,e,3)', [['edge', 'd', 'e', 3n]]);
run('version 3: edge(a,b,2), edge(c,d,-1)', [['edge', 'a', 'b', 2n], ['edge', 'c', 'd', -1n]]);
