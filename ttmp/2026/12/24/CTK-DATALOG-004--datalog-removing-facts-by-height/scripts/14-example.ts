// The example of the report, printed by the app: rows, heights and what each batch did.
// From the repository root: node --conditions=ctk-source <this file>
import { datalog } from '../../../../../../apps/datalog/src/index.ts';
import type { Database, Program, Row } from '../../../../../../apps/datalog/src/index.ts';
import { rank } from '../../../../../../apps/datalog/src/repair.ts';

const compile = (text: string, schema = (s: any) => s) => datalog.compiler(text, schema).get('program') as Program;
const show = (rows: readonly Row[]) => rows.map(r => `(${r.join(',')})`).join(' ') || '-';
function heights(db: Database, program: Program, name: string) {
  const i = program.plans.findIndex(p => p.component.predicates.some(q => q.name === name)), { heights, order } = db.past[i];
  const map = heights ?? rank(program.plans[i], program.bound.predicates.map(p => db.relation(p.name)) as any, order!).heights!;
  return db.relation(name).rows().map(r => `${map.get(r)}:(${r.join(',')})`).join('  ') + (heights ? '' : '   (nothing stored, read from the order of the rows)');
}
function run(title: string, program: Program, name: string, batches: [string, Parameters<Database['apply']>[0]][], options = {}) {
  console.log(`\n${title}`);
  const db = datalog.open(program, options);
  console.log(`  at first        ${name}  ${heights(db, program, name)}`);
  for (const [what, edit] of batches) {
    db.apply(edit);
    const c = db.report.components.find(c => c.predicates.includes(name)), { added, removed } = db.changes(name);
    console.log(`  ${what.padEnd(15)} ${name}  ${heights(db, program, name)}\n${' '.repeat(18)}mode ${c?.mode ?? '-'}${c?.repair ? ' ' + JSON.stringify(c.repair) : ''}, added ${show(added)}, removed ${show(removed)}`);
  }
}
const graph = 'edge(a,b). edge(b,c). edge(c,b). edge(a,c). path(X,Y) :- edge(X,Y). path(X,Z) :- path(X,Y), edge(Y,Z).';
run('paths, without a limit', compile(graph), 'path', [
  ['- edge(a,b)', b => b.remove('edge', 'a', 'b')],
  ['- edge(a,c)', b => b.remove('edge', 'a', 'c')],
], { repair: Infinity });
run('paths, with the limit of 0.6', compile(graph), 'path', [
  ['- edge(a,b)', b => b.remove('edge', 'a', 'b')],
  ['- edge(a,c)', b => b.remove('edge', 'a', 'c')],
]);
run('distances', compile('edge(a,b,7). edge(a,c,1). edge(c,b,2). edge(b,d,1). source(a,0). dist(X, min(C)) :- source(X, C). dist(Y, min(C + W)) :- dist(X, C), edge(X, Y, W).'), 'dist', [
  ['- edge(c,b,2)', b => b.remove('edge', 'c', 'b', 2n)],
  ['+ edge(c,b,2)', b => b.insert('edge', 'c', 'b', 2n)],
], { repair: Infinity });
run('a closed node', compile('start(a). edge(a,b). edge(b,c). edge(a,d). reach(X) :- start(X). reach(Y) :- reach(X), edge(X,Y), not closed(Y).', s => s.input('closed', 1)), 'reach', [
  ['+ closed(b)', b => b.insert('closed', 'b')],
  ['- closed(b)', b => b.remove('closed', 'b')],
], { repair: Infinity });
