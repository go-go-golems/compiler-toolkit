// checks.test.ts — the whole compiler under the toolkit's checks mode (TK_CHECKS=1: every pass, rule application and
// lowering verifies the IR it leaves), on every corpus schema, with the strategy ranked both ways; and the physical
// plans executed against the reference evaluator on a few databases. `npm test` runs this file with TK_CHECKS=1.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { databases, evaluate, metaOf, QueryError, seededRandom } from '../src/index.ts';
import { compareResult } from '../src/compare.ts';
import type { Database, PhysicalModule } from '../src/index.ts';
import { compile, compiler, policyParams, sample } from '../src/compile.ts';
import { execute } from '../src/physical.ts';
import { SCHEMAS, scaled, corpus, rowTexts } from './helpers.ts';

for (const schema of SCHEMAS)
  test(`${schema}: compiles under the toolkit's checks${process.env.TK_CHECKS ? ' (on)' : ' (off: run with TK_CHECKS=1)'}`, () => {
    const source = corpus(schema);
    for (const { logical, physical } of [compile(source), compile(scaled(source), { cost: 'work', choice: 'module' })])
      for (const db of databases(logical, seededRandom(7), 10))
        for (const fn of logical.fns) {
          let expected;
          try {
            expected = evaluate(logical, fn.name, db);
          } catch (e) {
            if (!(e instanceof QueryError)) throw e;
            assert.throws(() => execute(physical, fn.name, db), { code: e.code });
            continue;
          }
          const verdict = compareResult(metaOf(fn), expected, execute(physical, fn.name, db).rows);
          assert.notEqual(verdict.ok, false, `${fn.name}: ${JSON.stringify(verdict)}`);
        }
  });

test('editing sampled cost and strategy scope retains binding and changes the winning join plan', () => {
  // The same scaled statistics as the pinned workbench comparison in reference.test.ts.
  const source = scaled(corpus('uni'));
  const db: Database = {
    students: [[1, 'Ann', true], [2, 'Bert', false], [3, 'Cleo', true]],
    courses: [[1, 'Logic', 3], [2, 'Music', 4]],
    enrollment: [[1, 1, 3], [2, 1, null], [3, 2, 4]],
    departments: [[1, 'Math'], [2, 'Arts']],
    offerings: [[1, 1, 2025], [1, 1, 2026], [2, 2, 2026]],
  };
  const graph = compiler(source, { file: 'uni.sql' });
  const stages = graph.stages();
  assert.deepEqual(stages.filter(s => s.label !== undefined).map(s => s.name), ['logical', 'rewritten', 'chosen', 'physical']);
  assert.ok(stages.every(s => s.help().summary && s.runs === 0));
  assert.equal(policyParams.choice.control().value, 'query');
  assert.equal(policyParams.cost.control().value, 'estimate');
  const rewritten = graph.get('rewritten');
  assert.equal(graph.runs('chosen'), 0);
  assert.equal(graph.runs('physical'), 0);
  const rows = (physical: PhysicalModule, query: string) =>
    rowTexts(metaOf(graph.get('logical').fn(query)), execute(physical, query, db).rows);
  const names = 'names_by_course';
  const load = 'department_load';
  const first = graph.get('physical');
  assert.equal(first, graph.get('physical'));
  const sampled = { cost: 'work', choice: 'query' } as const;
  const byQuery = graph.set('policy', sampled).get('chosen');
  assert.equal(graph.runs('physical'), 1);
  assert.equal(byQuery.choices.find(c => c.fn === names)!.picked, 'optimizer');
  assert.equal(byQuery.choices.find(c => c.fn === load)!.picked, 'syntactic');
  const separate = graph.get('physical');
  const shared = { cost: 'work', choice: 'module' } as const;
  const together = graph.set('policy', shared).get('physical');
  assert.deepEqual(graph.get('chosen').choices.map(c => c.picked), ['syntactic']);
  assert.deepEqual(graph.get('chosen').choices, compile(source, shared).chosen.choices);
  const sampleDB = sample(graph.get('logical'));
  assert.ok(execute(separate, names, sampleDB).work < execute(together, names, sampleDB).work);
  assert.equal(graph.get('rewritten'), rewritten);
  for (const name of ['source', 'file', 'syntax', 'logical', 'rewritten'] as const) assert.equal(graph.runs(name), 1);
  assert.equal(graph.runs('chosen'), 3);
  assert.equal(graph.runs('physical'), 3);
  for (const plan of [first, separate, together, compile(source, sampled).physical, compile(source, shared).physical]) {
    assert.deepEqual(rows(plan, names), ['["Bert","Logic"]', '["Ann","Logic"]', '["Cleo","Music"]']);
    assert.deepEqual(rows(plan, load), ['["Math",2]', '["Arts",1]']);
    for (const query of [names, load]) {
      const logical = graph.get('logical');
      const expected = evaluate(logical, query, db);
      assert.deepEqual(rows(plan, query), rowTexts(metaOf(logical.fn(query)), expected.rows));
    }
  }

  const renamed = graph.set('file', 'renamed.sql').get('logical');
  const scan = renamed.fn(names).values().find(v => v.kind === 'scan')!;
  assert.match(String(scan.trace()), /renamed\.sql/);
  assert.equal(graph.runs('syntax'), 1);
  assert.equal(graph.runs('logical'), 2);
  assert.equal(graph.runs('rewritten'), 1);
  const replacement = source.replace('o.year >= 2025', 'o.year > 2026');
  const edited = graph.set('source', replacement).get('physical');
  assert.deepEqual(rows(edited, load), []);
  assert.deepEqual(rows(edited, names), rows(compile(replacement, shared).physical, names));
  assert.equal(graph.runs('syntax'), 2);
  assert.equal(graph.runs('logical'), 3);
  assert.equal(graph.runs('rewritten'), 2);
});
