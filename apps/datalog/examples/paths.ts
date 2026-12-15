import { datalog } from '../src/index.ts';

const graph = datalog.compiler(`
  edge(a,b). edge(b,c). edge(c,d).
  path(X,Y) :- edge(X,Y).
  path(X,Z) :- path(X,Y), edge(Y,Z).
`);
console.table(graph.stages().describe());
for (const { variants } of graph.get('plans')) for (const { phase, steps } of variants) {
  console.log(phase, steps.map(({ view, atom, key }) =>
    view + '(' + atom.predicate.name + ') ' + (key.length ? 'probe ' + key.join(',') : 'scan')));
}

const db = datalog.open(graph.get('program'));
function report() {
  console.log('version', db.report.version, 'paths', db.relation('path').size);
  console.log(db.changes('path'));
  console.table(db.report.components);
}
report();
db.apply(b => b.insert('edge','d','a'));
report();
db.apply(b => b.remove('edge','d','a'));
report();
