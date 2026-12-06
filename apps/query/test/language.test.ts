// language.test.ts — the input language and its meaning: source errors with their positions (the same messages and
// positions as the workbench), three-valued logic and strict errors in the reference evaluator, the provenance of a
// compiled operator back to its SQL, and the CLI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { bindQuery, compile, evaluate, execute, parseQuery, QueryError, SourceError } from '../src/index.ts';

const T = 'CREATE TABLE t (a INT, b STRING NULL, f FLOAT, PRIMARY KEY (a));\nCREATE TABLE u (a INT, c BOOL);\n';
const ERRORS: [string, string][] = [
  ['QUERY q AS SELECT a FROM t', '3:27: expected ;'],
  ['QUERY q AS SELECT a FROM t;\nQUERY q AS SELECT a FROM t;', '4:7: duplicate query q'],
  ['QUERY q AS SELECT x FROM t;', '3:19: unknown column x'],
  ['QUERY q AS SELECT a FROM t, u;', '3:19: ambiguous column a'],
  ['QUERY q AS SELECT t.a FROM t JOIN u ON t.a = u.a WHERE b + 1 > 2;', '3:58: expected numeric operands'],
  ['QUERY q AS SELECT a, COUNT(*) FROM t;', '3:19: ungrouped column t.a'],
  ['QUERY q AS SELECT a FROM t LIMIT 3;', '3:28: LIMIT requires ORDER BY'],
  ['QUERY q AS SELECT SUM(b) FROM t;', '3:23: SUM requires a numeric argument'],
  ['QUERY q AS SELECT a FROM v;', '3:26: unknown table v'],
  ["QUERY q AS SELECT a FROM t WHERE a = 'x';", '3:36: incompatible comparison types'],
  ['QUERY q AS SELECT a FROM t WHERE SUM(a) > 1;', '3:34: aggregate in WHERE'],
  ['QUERY q AS SELECT DISTINCT a FROM t ORDER BY f;', '3:46: ORDER BY with DISTINCT must be determined by the SELECT outputs'],
  ['STATS t ROWS 10 NDV (z 3);\nQUERY q AS SELECT a FROM t;', '3:22: unknown statistics column z'],
  ['QUERY q AS SELECT a FROM t WHERE a > ;', '3:38: expected identifier'],
  ['QUERY q AS SELECT a FROM t WHERE a;', '3:34: expected a boolean expression'],
];

test('parse and binding errors carry the line and column of what is wrong', () => {
  for (const [query, message] of ERRORS) {
    const source = T + query;
    assert.throws(() => bindQuery(parseQuery(source), source), (e: unknown) => {
      assert.ok(e instanceof SourceError, query);
      assert.equal(e.message, message, query);
      assert.deepEqual([e.line, e.column], message.split(':').slice(0, 2).map(Number));
      return true;
    });
  }
});

test('the reference evaluator: three-valued logic, NULLs first, exact sums, strict overflow', () => {
  const source = `${T}
QUERY unknown AS SELECT a FROM t WHERE NOT (b = 'x');
QUERY either AS SELECT a FROM t WHERE b = 'x' OR a > 1;
QUERY ordered AS SELECT b FROM t ORDER BY b;
QUERY total AS SELECT SUM(f) AS s FROM t;
QUERY big AS SELECT a * 9007199254740991 AS m FROM t;`;
  const m = bindQuery(parseQuery(source), source);
  const db = {
    t: [
      [1, null, 1e16],
      [2, 'x', 1],
      [3, 'y', -1e16],
    ],
    u: [],
  };
  const rows = (q: string, col: string) => evaluate(m, q, db).rows.map(r => r[col]);
  // NOT (NULL = 'x') is unknown: row 1 is not selected
  assert.deepEqual(rows('unknown', 't.a'), [3]);
  assert.deepEqual(rows('either', 't.a'), [2, 3]);
  assert.deepEqual(rows('ordered', 't.b'), [null, 'x', 'y']);
  // 1e16 + 1 - 1e16 in arrival order is 0; the exact sum is 1
  assert.deepEqual(rows('total', 'n2.s'), [1]);
  assert.throws(() => evaluate(m, 'big', db), (e: unknown) => e instanceof QueryError && e.code === 'overflow');
  // the compiled plan raises the same error, and its sum (exact in a sort aggregate, in arrival order in a hash
  // aggregate) is within the bound of the exact one
  const { physical } = compile(source);
  assert.throws(() => execute(physical, 'big', db), (e: unknown) => e instanceof QueryError && e.code === 'overflow');
  const reference = evaluate(m, 'total', db);
  const s = execute(physical, 'total', db).rows[0]['n2.s'] as number;
  assert.ok(Math.abs(s - 1) <= reference.bound(reference.rows[0])!['n2.s'], `${s} within the bound of 1`);
});

test("a compiled operator's history leads back to the SQL text it came from", () => {
  const source = `${T}QUERY j AS SELECT t.a FROM t, u WHERE t.a = u.a AND u.c;`;
  const fn = compile(source, { file: 'j.sql' }).physical.fn('j');
  const join = fn.values().find(v => v.kind === 'hashjoin' || v.kind === 'nljoin')!;
  const text = String(join.trace());
  assert.match(text, /lower/);
  assert.match(text, /QUERY j AS SELECT t\.a FROM t, u WHERE t\.a = u\.a AND u\.c;\s+j\.sql:3:\d+/);
});

const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
const corpusFile = (s: string) => fileURLToPath(new URL(`../corpus/${s}.sql`, import.meta.url));
const run = (...args: string[]) => execFileSync(process.execPath, ['--conditions=ctk-source', cli, ...args], { encoding: 'utf8' });

test('the CLI prints the stages, the strategy and the results, as the workbench computes them', () => {
  const out = run(corpusFile('shop'), '--query', 'revenue', '--rows', '2');
  assert.match(out, /^Logical \(the binder\)/);
  assert.match(out, /revenue: optimizer · optimizer [\d.]+, syntactic [\d.]+, naive [\d.]+/);
  // the workbench's CLI prints the same result on the same database (tools/query.mjs, seed 138)
  assert.match(out, /Result revenue \(\d+ rows, \d+ work\)\n\["city","n","revenue"\]/);
  assert.match(run(corpusFile('shop'), '--trace', 'revenue/n3'), /source .* shop\.sql:\d+:\d+/);
  const bad = spawnSync(process.execPath, ['--conditions=ctk-source', cli, corpusFile('shop'), '--query', 'nope'], { encoding: 'utf8' });
  assert.equal(bad.status, 1);
  assert.equal(bad.stderr.trim(), 'unknown query nope');
});
