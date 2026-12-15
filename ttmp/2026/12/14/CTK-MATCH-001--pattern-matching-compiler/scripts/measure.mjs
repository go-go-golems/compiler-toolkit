// Run through the ticket's Gate timing configuration on the reserved CPU.
import assert from 'node:assert/strict';
import { match } from '../../../../../../apps/match/src/index.ts';
import { summarize } from '../../../../../../tools/bench/stats.ts';

const column = [false, true, undefined];
const cubes = column.flatMap(x => column.map(y => [x, y]));
const inputs = cubes.filter(row => !row.includes(undefined));
const policies = Object.values(match.strategies);
const emit = row => console.log(JSON.stringify(row));
const ok = { 0: () => 0, 1: () => 1, 2: () => 2 };
const predicates = { second: b => b.second };
const list = [];
// The entire three-clause Boolean cube space. Wrapping each subject pair
// in a tuple also exercises projections. Guard the first candidate
// separately in the nested workload.
for (const a of cubes) for (const b of cubes) for (const c of cubes) list.push([a,b,c]);

for (const nested of [false,true]) {
  const graphs = list.map(rows => {
    const source = match.cases('matrix');
    if (nested) source.inputs(match.tuple(match.bool,match.bool), match.bool);
    else source.inputs(match.bool,match.bool);
    rows.forEach((row, i) => source.row(String(i), p => {
      const tests = row.map(x => x === undefined ? p.any() : p.literal(x));
      return nested ? [p.tuple(...tests), p.bind('second')] : tests;
    }, nested && i === 0 ? 'second' : undefined));
    const g = match.compiler(source);
    g.get('matrix');
    return g;
  });
  const subjects = nested ? inputs.map(pair => [match.value(null,...pair),pair[1]]) : inputs;
  function run(strategy) {
    const start = performance.now();
    const programs = graphs.map(g => g.set('strategy',strategy).get('decision'));
    const ms = performance.now() - start;
    let tests = 0, guards = 0, projections = 0, nodes = 0, tree = 0;
    programs.forEach((program,i) => {
      nodes += program.graph.nodes.length;
      tree += program.graph.treeSize;
      inputs.forEach((pair,j) => {
        const result = program.run(subjects[j],ok,predicates);
        const want = list[i].findIndex((row,k) => (!nested || k !== 0 || pair[1]) &&
          row.every((bit,n) => bit === undefined || pair[n] === bit));
        assert.equal(result.matched ? result.value : -1, want);
        tests += result.work.tests;
        guards += result.work.guards;
        projections += result.work.projections;
      });
    });
    return { ms, tests, guards, projections, nodes, tree };
  }
  policies.forEach(run);
  const samples = policies.map(() => []);
  // Each policy starts once per complete position rotation. Use one
  // rotation per input vector to expose sample spread across repeated builds.
  for (const vector of inputs) for (let first = 0; first < policies.length; first++) {
    for (let k = 0; k < policies.length; k++) {
      const index = (first + k) % policies.length;
      const result = run(policies[index]);
      samples[index].push(result.ms);
      emit({ nested, vector, first, strategy: policies[index].name, ...result });
    }
  }
  graphs.forEach(g => assert.equal(g.runs('matrix'),1));
  samples.forEach((data,i) => emit({ commit: process.argv[2], nested, strategy: policies[i].name,
    programs: graphs.length, compileMs: summarize(data) }));
}
