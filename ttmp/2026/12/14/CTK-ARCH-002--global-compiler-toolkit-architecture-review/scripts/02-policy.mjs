// Run at repository root with node --conditions=ctk-source. No clocks or test runner.
import {compiler, strategy, sample} from '../../../../../../apps/query/src/compile.ts';
import {lower} from '../../../../../../apps/query/src/lower.ts';
import {execute} from '../../../../../../apps/query/src/physical.ts';
import {experiment, describe} from '../../../../../../apps/egraph/src/index.ts';

const source = [
  'CREATE TABLE t (id INT, k INT NOT NULL, PRIMARY KEY (id));',
  'STATS t ROWS 4 NDV (id 4, k 2) RANGE (id 1 4, k 1 2);',
  'QUERY counts AS SELECT k, COUNT(*) AS n FROM t GROUP BY k ORDER BY k;',
].join('\n');
const counts = g => Object.fromEntries(g.names.map(k => [k,g.runs(k)]));
const db = sample(compiler(source).get('logical')); // fixture, outside both graphs
const graph = compiler(source)
  .node('policy', () => ({cost:'estimate'}))
  .node('ranked', ['rewritten','logical','policy'],
        (m, origin, options) => m.clone().apply(strategy(origin,options)))
  .node('selected', ['ranked'], m => lower(m));
const query = [];
for (const cost of ['estimate', 'work', 'estimate', 'estimate']) {
  const fresh = compiler(source, {cost});
  const reference = execute(fresh.get('physical'), 'counts', db);
  if (query.length) graph.set('policy', {cost});
  const observed = execute(graph.get('selected'), 'counts', db);
  query.push({cost,reference,observed,fresh:counts(fresh),shared:counts(graph)});
}

const eg = experiment('(add (twice x) 0)');
const equality = [];
for (const [key, value] of [['initial'], ['weight', n=>n.op==='twice'?2:1],
                            ['budget',{maxMatches:0}], ['unchanged']]) {
  if (value) eg.set(key,value);
  equality.push({key, text: describe(eg.get('result').output).text, runs: counts(eg)});
}
console.log(JSON.stringify({source, query, equality},null,2));
