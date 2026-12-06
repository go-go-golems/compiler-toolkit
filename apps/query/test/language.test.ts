// language.test.ts — the input language and its meaning: source errors with their positions (the same messages and
// positions as the workbench), three-valued logic and strict errors in the reference evaluator, the provenance of a
// compiled operator back to its SQL, and the CLI.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { bindQuery, compile, evaluate, execute, metaOf, parseQuery, QueryError, SourceError } from '../src/index.ts';
import { readDatabase } from '../src/database.ts';
import { describeBlocks } from '../src/planner.ts';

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

// A hash aggregate adds FLOATs in arrival order (PR #3 review); the statistics make it the cheaper aggregate.
const FLOATS = 'CREATE TABLE t (id INT, g INT, v FLOAT, PRIMARY KEY (id));\nSTATS t ROWS 1000 NDV (g 10);\n';
const aggregates = (physical: ReturnType<typeof compile>['physical'], query: string) =>
  physical
    .fn(query)
    .values()
    .map(v => v.kind)
    .filter(kind => kind.endsWith('agg'));
const outputs = (m: ReturnType<typeof bindQuery>, query: string, rows: readonly Record<string, unknown>[]) =>
  rows.map(r => metaOf(m.fn(query)).output.map(c => r[c.id]));

test('a sort that reads a FLOAT sum before the group columns decide the order keeps the sum exact', () => {
  const source = `${FLOATS}QUERY top AS SELECT g, SUM(v) AS s FROM t GROUP BY g ORDER BY s DESC LIMIT 1;
QUERY last AS SELECT g, SUM(v) AS s FROM t GROUP BY g ORDER BY g DESC LIMIT 1;`;
  const m = bindQuery(parseQuery(source), source);
  const { physical } = compile(source);
  // group 1 sums to 1 exactly, and to 0 in arrival order: below group 2's 0.5
  const db = { t: [[1, 1, 1e16], [2, 1, 1], [3, 1, -1e16], [4, 2, 0.5]] };
  for (const query of ['top', 'last'])
    assert.deepEqual(outputs(m, query, execute(physical, query, db).rows), outputs(m, query, evaluate(m, query, db).rows), query);
  assert.deepEqual(outputs(m, 'top', execute(physical, 'top', db).rows), [[1, 1]]);
  assert.deepEqual(aggregates(physical, 'top'), ['sortagg']);
  // ordered by the group column first, the rows never tie on it: the sum's own sort key (a tie-breaker) decides nothing
  assert.deepEqual(aggregates(physical, 'last'), ['hashagg']);
});

test("a hash aggregate's running sum that overflows falls back to the exact sum", () => {
  const source = `${FLOATS}QUERY total AS SELECT g, SUM(v) AS s, AVG(v) AS a FROM t GROUP BY g;`;
  const m = bindQuery(parseQuery(source), source);
  const { physical } = compile(source);
  assert.deepEqual(aggregates(physical, 'total'), ['hashagg']);
  // the magnitudes sum to Number.MAX_VALUE, but in arrival order the running sum passes it
  const u = 2 ** 971;
  const db = { t: [Number.MAX_VALUE - 3 * u, 0.75 * u, 0.75 * u, 0.75 * u, 0.75 * u].map((v, i) => [i + 1, 1, v]) };
  const expected = outputs(m, 'total', evaluate(m, 'total', db).rows);
  assert.deepEqual(expected, [[1, Number.MAX_VALUE, Number.MAX_VALUE / 5]]);
  assert.deepEqual(outputs(m, 'total', execute(physical, 'total', db).rows), expected);
});

test("a compiled operator's history leads back to the SQL text it came from", () => {
  const source = `${T}QUERY j AS SELECT t.a FROM t, u WHERE t.a = u.a AND u.c;`;
  const fn = compile(source, { file: 'j.sql' }).physical.fn('j');
  const join = fn.values().find(v => v.kind === 'hashjoin' || v.kind === 'nljoin')!;
  const text = String(join.trace());
  assert.match(text, /lower/);
  assert.match(text, /QUERY j AS SELECT t\.a FROM t, u WHERE t\.a = u\.a AND u\.c;\s+j\.sql:3:\d+/);
  // a join the join-order pass rebuilt leads, through the rule that moved it, to the JOIN … ON it applies
  const star = corpusSource('star');
  const reordered = compile(star, { file: 'star.sql' }).physical.fn('member_categories');
  const rows = reordered.values().find(v => v.name === 'n5')!.trace().rows;
  assert.deepEqual(
    rows.map(r => r.how),
    ['lower', 'join-order; sequence: moved to entry', 'push-selections: push-selection-join-right', '', 'star.sql:37:40'],
  );
  assert.match(rows.at(-1)!.text, /JOIN buyers b ON f\.buyer = b\.id/);
});

function corpusSource(schema: string) {
  return readFileSync(new URL(`../corpus/${schema}.sql`, import.meta.url), 'utf8');
}

const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
const corpusFile = (s: string) => fileURLToPath(new URL(`../corpus/${s}.sql`, import.meta.url));
const run = (...args: string[]) => execFileSync(process.execPath, ['--conditions=ctk-source', cli, ...args], { encoding: 'utf8' });

test('the CLI prints the stages, the strategy and the results, as the workbench computes them', () => {
  const out = run(corpusFile('shop'), '--query', 'revenue', '--rows', '2');
  assert.match(out, /^Logical \(the binder\)/);
  assert.match(out, /revenue: optimizer · optimizer [\d.]+, syntactic [\d.]+, naive [\d.]+/);
  // the workbench's CLI prints the same rows and work on the same database (tools/query.mjs, seed 138)
  assert.match(out, /\nResults\n\nrevenue \(\d+ rows, \d+ work\)\n\["city","n","revenue"\]/);
  // sections on request, in their fixed order
  const sections = run(corpusFile('star'), '--query', 'member_categories', '--stage', 'strategy,joins');
  assert.deepEqual(sections.match(/^(Join order|Strategy)\b/gm), ['Join order', 'Strategy']);
  assert.match(sections, /block n7, 4 tables, planned by dpccp\n  as bound  \(\(f ⋈ p\) ⋈ c\) ⋈ b/);
  assert.match(run(corpusFile('shop'), '--trace', 'revenue/n3'), /source .* shop\.sql:\d+:\d+/);
  const bad = spawnSync(process.execPath, ['--conditions=ctk-source', cli, corpusFile('shop'), '--query', 'nope'], { encoding: 'utf8' });
  assert.equal(bad.status, 1);
  assert.equal(bad.stderr.trim(), 'unknown query nope');
});

test('the CLI runs the queries on a database given as JSON, and reports a source error with its file', () => {
  const tour = fileURLToPath(new URL('../examples/tour.sql', import.meta.url));
  const data = fileURLToPath(new URL('../examples/tour.json', import.meta.url));
  const out = run(tour, '--data', data, '--stage', 'results', '--query', 'by_city');
  assert.equal(out, 'Results\n\nby_city (3 rows, 16 work)\n["city","n","aged","mean_age"]\n[null,1,1,41]\n["Bergen",2,1,52]\n["Oslo",2,2,32.5]\n');
  const error = fileURLToPath(new URL('../examples/error.sql', import.meta.url));
  const bad = spawnSync(process.execPath, ['--conditions=ctk-source', cli, '--stage', 'logical', error], { encoding: 'utf8' });
  assert.equal(bad.status, 1);
  assert.equal(bad.stderr.trim(), `${error}:4:14: ungrouped column people.name`);
});

test('a JSON database is checked against the catalog', () => {
  const source = `${T}QUERY q AS SELECT a FROM t;`;
  const catalog = bindQuery(parseQuery(source), source).meta.catalog;
  const cases: [unknown, string][] = [
    [[], 'data: expected an object of tables'],
    [{ v: [] }, 'data: unknown table v'],
    [{ t: {} }, 'data: table t: expected an array of rows'],
    [{ t: [[1, 'x']] }, 'data: table t, row 1: expected an array of 3 values (a, b, f)'],
    [{ t: [[1.5, 'x', 0]] }, 'data: table t, row 1: column a is INT NOT NULL, got 1.5'],
    // a key column is never NULL
    [{ t: [[1, null, 0], [null, 'x', null]] }, 'data: table t, row 2: column a is INT NOT NULL, got null'],
    [{ t: [[1, null, 0], [1, 'x', 2]] }, 'data: table t, row 2: duplicate key [1]'],
  ];
  for (const [data, message] of cases) assert.throws(() => readDatabase(catalog, data), { message });
  assert.deepEqual(readDatabase(catalog, { t: [[1, null, 0.5]] }), { t: [[1, null, 0.5]], u: [] });
});

test('the join planner leaves a block whose conjunct can raise as bound, and plans greedily above its limit', () => {
  const tables = ['a', 'b', 'c'].map((t, i) => `CREATE TABLE ${t} (id INT NOT NULL, v INT, PRIMARY KEY (id));\nSTATS ${t} ROWS ${10 ** (i + 1)};`);
  const source = `${tables.join('\n')}
QUERY shifted AS SELECT a.id, c.v FROM a JOIN b ON a.v + 1 = b.id JOIN c ON b.v = c.id;
QUERY plain AS SELECT a.id, c.v FROM c JOIN b ON c.v = b.id JOIN a ON b.v = a.id;`;
  const { rewritten, chosen } = compile(source);
  assert.deepEqual(describeBlocks(rewritten.fn('shifted')), [
    'block n5, 3 tables: not reordered, a conjunct can raise (arithmetic): a reordering evaluates it on other rows',
  ]);
  const shape = (fn: any) => fn.values('join').map((j: any) => j.args.map((a: any) => a.name).join(' ⋈ '));
  assert.deepEqual(shape(chosen.fn('shifted')), shape(rewritten.fn('shifted')));
  const dp = describeBlocks(rewritten.fn('plain'));
  const greedy = describeBlocks(rewritten.fn('plain'), { dpLimit: 2 });
  assert.match(dp[0], /^block n5, 3 tables, planned by dpccp\n/);
  assert.match(greedy[0], /^block n5, 3 tables, planned by greedy\n/);
  assert.equal(greedy[0].split('\n').slice(1).join('\n'), dp[0].split('\n').slice(1).join('\n'));
  assert.match(dp[0], /\n  as bound  \(c ⋈ b\) ⋈ a  \[cost 2540\]\n  chosen    c ⋈ \(b ⋈ a\)  \[cost 2270, rows 10\]$/);
});
