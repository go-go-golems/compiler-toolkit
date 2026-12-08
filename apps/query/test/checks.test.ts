// checks.test.ts — the whole compiler under the toolkit's checks mode (TK_CHECKS=1: every pass, rule application and
// lowering verifies the IR it leaves), on every corpus schema, with the strategy ranked both ways; and the physical
// plans executed against the reference evaluator on a few databases. `npm test` runs this file with TK_CHECKS=1.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { databases, evaluate, metaOf, QueryError, seededRandom } from '../src/index.ts';
import { compareResult } from '../src/compare.ts';
import { compile } from '../src/compile.ts';
import { execute } from '../src/physical.ts';
import { SCHEMAS, corpus } from './helpers.ts';

for (const schema of SCHEMAS)
  test(`${schema}: compiles under the toolkit's checks${process.env.TK_CHECKS ? ' (on)' : ' (off: run with TK_CHECKS=1)'}`, () => {
    const source = corpus(schema);
    const scaled = source.replace(/\bROWS (\d+)/g, (_, rows) => `ROWS ${Math.ceil(Number(rows) / 200)}`);
    for (const { logical, physical } of [compile(source), compile(scaled, { cost: 'work', choice: 'module' })])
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
