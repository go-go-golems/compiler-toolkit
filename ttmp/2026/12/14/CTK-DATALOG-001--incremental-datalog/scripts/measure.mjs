// Run only on the reserved timing host through this ticket's Gate script.
import assert from 'node:assert/strict';
import { datalog } from '../../../../../../apps/datalog/src/index.ts';
import { summarize } from '../../../../../../tools/bench/stats.ts';

const policies = [
  datalog.strategies.source,
  datalog.strategies.indexed,
  datalog.strategy('delta', c => c.view === 'delta' ? Infinity : c.key.length),
];
const emit = row => console.log(JSON.stringify(row));
const rule = 'path(X,Y) :- edge(X,Y). path(X,Z) :- path(X,Y),edge(Y,Z).';
const example = ['a','b','c','d'];
// Scale from the ticket example to one node per subset of its vertices.
const n = 2 ** example.length;
for (const shape of ['chain','dense']) {
  const edges = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++)
    if (shape === 'chain' ? i + 1 === j : i !== j) edges.push('edge(' + i + ',' + j + ').');
  const graph = datalog.compiler(edges.join('') + rule);
  const programs = policies.map(p => graph.set('strategy', p).get('program'));
  const before = shape === 'chain' ? n * (n - 1) / 2 : n * n;
  function run(program) {
    const start = performance.now();
    const db = datalog.open(program);
    const opened = performance.now();
    const initial = db.report;
    assert.equal(db.relation('path').size, before);
    const insert = performance.now();
    db.apply(b => b.insert('edge', BigInt(n - 1), BigInt(n)));
    const inserted = performance.now();
    const added = db.report;
    assert.equal(db.relation('path').size, before + n);
    const remove = performance.now();
    db.apply(b => b.remove('edge', BigInt(n - 1), BigInt(n)));
    const removed = performance.now();
    assert.equal(db.relation('path').size, before);
    return { work: [initial, added, db.report], ms: [opened-start, inserted-insert, removed-remove] };
  }
  programs.forEach(run);
  const samples = programs.map(() => [[],[],[]]);
  for (let first = 0; first < policies.length; first++) {
    for (let k = 0; k < policies.length; k++) {
      const index = (first + k) % policies.length;
      const { work, ms } = run(programs[index]);
      ms.forEach((t,i) => samples[index][i].push(t));
      emit({ first, shape, strategy: policies[index].name, n, work, ms });
    }
  }
  samples.forEach((data,i) => emit({ commit: process.argv[2], shape, strategy: policies[i].name,
    phases: ['initial', 'insert', 'delete'], ms: data.map(summarize) }));
}
