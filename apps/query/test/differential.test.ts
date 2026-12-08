// differential.test.ts — every corpus query, compiled by every strategy alternative and by the full compiler,
// executed on generated databases, against the reference evaluator: the same rows (as a bag, or as a list for an
// ordered query; FLOAT sums within the evaluator's bound), or the same error.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bindQuery, parseQuery, evaluate, databases, exhaustiveDatabases, seededRandom, metaOf, QueryError } from '../src/index.ts';
import type { Database, LogicalModule } from '../src/index.ts';
import { compareResult } from '../src/compare.ts';
import { compile, alternatives } from '../src/compile.ts';
import { lower, plan } from '../src/lower.ts';
import { execute } from '../src/physical.ts';
import type { PhysicalModule } from '../src/physical.ts';
import { rewrites } from '../src/rules.ts';
import { SCHEMAS, corpus } from './helpers.ts';


/** Run a query on a database: the reference evaluation against the execution. Returns a problem, or nothing. */
function check(origin: LogicalModule, physical: PhysicalModule, query: string, db: Database): string | undefined {
  let expected;
  try {
    expected = evaluate(origin, query, db);
  } catch (e) {
    if (!(e instanceof QueryError)) throw e;
    try {
      execute(physical, query, db);
      return `the reference raises ${e.code}, the execution does not`;
    } catch (f) {
      if (!(f instanceof QueryError)) throw f;
      return f.code === e.code ? undefined : `raises ${f.code}, the reference ${e.code}`;
    }
  }
  let actual;
  try {
    actual = execute(physical, query, db);
  } catch (f) {
    if (!(f instanceof QueryError)) throw f;
    return `raises ${f.code}; the reference does not`;
  }
  const verdict = compareResult(metaOf(origin.fn(query)), expected, actual.rows);
  return verdict.ok === false ? verdict.reason : undefined;
}

const RANDOM = 100;
/** The catalog's row counts / 200: the work cost executes every alternative on a database of those sizes. */
const scaled = (source: string) => source.replace(/\bROWS (\d+)/g, (_, rows) => `ROWS ${Math.ceil(Number(rows) / 200)}`);
const EXHAUSTIVE_LIMIT = 20_000;

for (const schema of SCHEMAS) {
  const source = corpus(schema);
  const origin = bindQuery(parseQuery(source), source, `${schema}.sql`);
  const random = databases(origin, seededRandom(138), RANDOM);
  const rewritten = origin.clone().apply(rewrites);
  const physicals: [string, PhysicalModule][] = [
    ...alternatives().map(p => [p.name, lower(rewritten.clone().apply(p))] as [string, PhysicalModule]),
    ['rule', lower(rewritten.clone().apply(plan('rule')))],
    ['origin naive', lower(origin.clone().apply(plan('naive')))],
    ['compiled', compile(source).physical],
    ['compiled by work', compile(scaled(source), { cost: 'work' }).physical],
  ];
  test(`${schema}: every query's physical plans give the reference results on ${RANDOM} random databases`, () => {
    const problems: string[] = [];
    for (const fn of origin.fns)
      for (const [name, physical] of physicals)
        for (const [i, db] of random.entries()) {
          const problem = check(origin, physical, fn.name, db);
          if (problem) problems.push(`${fn.name} (${name}) on database ${i}: ${problem}`);
        }
    assert.deepEqual(problems.slice(0, 10), []);
  });
  test(`${schema}: every query agrees on every database with at most one row per table (up to ${EXHAUSTIVE_LIMIT})`, t => {
    const problems: string[] = [];
    const covered: string[] = [];
    for (const fn of origin.fns) {
      let dbs: Database[];
      try {
        dbs = exhaustiveDatabases(origin, fn.name, EXHAUSTIVE_LIMIT);
      } catch {
        continue;
      }
      covered.push(`${fn.name} (${dbs.length})`);
      for (const [name, physical] of physicals)
        for (const [i, db] of dbs.entries()) {
          const problem = check(origin, physical, fn.name, db);
          if (problem) problems.push(`${fn.name} (${name}) on exhaustive database ${i}: ${problem}`);
        }
    }
    t.diagnostic(`exhaustive: ${covered.join(', ') || 'no query within the limit'}`);
    assert.deepEqual(problems.slice(0, 10), []);
  });
}
