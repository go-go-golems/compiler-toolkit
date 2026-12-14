// Exercise the public declarations, recording producer calls separately from execution work.
import assert from 'node:assert/strict';
import { compiler, evaluate, projectFrom } from '@go-go-golems/ctk-typed/browser';
import { compile as image } from '@go-go-golems/ctk-halide/browser';
import { compile as logic, v, eq, either, run } from '@go-go-golems/ctk-minikanren';
import { compiler as query, execute } from '../../../../../../apps/query/src/index.ts';

function observe(graph) {
  const stages = graph.stages();
  const menu = stages.filter(s => s.label !== undefined).map(s => s.name);
  assert.ok(stages.every(s => s.help().summary && !s.runs));
  console.log(graph.name, 'outputs', menu.join(','));
  return (action, read, expected) => {
    const before = stages.map(s => s.runs);
    const result = read();
    const ran = stages.filter((s, i) => s.runs !== before[i]).map(s => s.name);
    console.log(action, JSON.stringify(result), 'ran', ran.join(',') || 'none');
    assert.deepEqual(result, expected);
    if (action === 'repeat') assert.deepEqual(ran, []);
  };
}

const source = factor => projectFrom('arith', {
  'main.typed': 'function add(x: i32): i32 { return x + 3 * ' + factor + '; }',
});
const typed = compiler(source(4), 'O1');
const inspectTyped = observe(typed);
const value = () => evaluate(typed.get('optimized').module, 'add', [1], new Uint8Array()).result;
inspectTyped('first', value, 13);
inspectTyped('repeat', value, 13);
typed.set('pipeline', { name: 'O1', disabled: ['4:fold'] });
inspectTyped('edit', value, 13);
typed.set('project', source(5));
inspectTyped('replace', value, 16);

const filter = image({ width: 1, height: 1 });
const inspectFilter = observe(filter);
const pixel = () => filter.get('direct')(Uint8Array.from([1,2,3,4,5,6,7,8,9])).output[0];
inspectFilter('first', pixel, 45);
inspectFilter('repeat', pixel, 45);
filter.set('schedule', { kind: 'rolling' });
inspectFilter('edit', pixel, 45);
filter.set('kernel', { horizontal: [-1,0,1], vertical: [1,2,1] });
inspectFilter('replace', pixel, 8);

const sql = min => 'CREATE TABLE t (a INT); STATS t ROWS 3; QUERY q AS SELECT a FROM t WHERE a > ' + min + ' ORDER BY a;';
const planner = query(sql(1));
const inspectQuery = observe(planner);
const rows = () => execute(planner.get('physical'), 'q', { t: [[2],[1],[3]] }).rows.map(r => r['t.a']);
inspectQuery('first', rows, [2,3]);
inspectQuery('repeat', rows, [2,3]);
planner.set('policy', { cost: 'work', choice: 'module' });
inspectQuery('edit', rows, [2,3]);
planner.set('source', sql(2));
inspectQuery('replace', rows, [3]);

const q = v('q');
const search = logic({ names: ['q'], body: either(eq(q, 'x'), eq(q, 'x')) });
const inspectSearch = observe(search);
const answers = (stage, limit) => run(search.get(stage), { limit }).answers;
inspectSearch('first', () => answers('checked', 1), [['x']]);
inspectSearch('repeat', () => answers('checked', 2), [['x'],['x']]);
inspectSearch('specialize', () => answers('specialized', 2), [['x'],['x']]);
search.set('query', { names: ['q'], body: eq(q, 'y') });
inspectSearch('replace', () => answers('specialized', 2), [['y']]);
