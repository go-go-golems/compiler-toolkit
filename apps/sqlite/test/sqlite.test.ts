// Programs inside SQLite, the one that ctk-c builds (src/build.ts: half a minute, unless it is cached).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { openDatabase } from '../src/build.ts';
import {
  assemble,
  lines,
  mainOf,
  metaOf,
  NotCompiled,
  NotSql,
  prepareCompiled,
  query,
  rules,
  run,
  toSql,
  Unread,
} from '../src/index.ts';
import type { Database, ListCursor, Program, Row, SetCursor, TableCursor, Value } from '../src/index.ts';
import { checkQuery, checkRules, checkValues, loop, program, Random, randomData } from './random.ts';
import type { Counts } from './random.ts';

const REACH = 'reach(X, Y) :- link(X, Y). reach(X, Z) :- reach(X, Y), link(Y, Z).';
const TWELVE = 'aa ab ac ad ba bb bc bd ca cb cc cd';
const LINK = `CREATE TABLE link(a, b, PRIMARY KEY(a, b)) WITHOUT ROWID;
  INSERT INTO link VALUES ('a', 'b'), ('b', 'c'), ('c', 'a'), ('c', 'd');`;
const example = () => openDatabase().exec(LINK);
const text = (rows: readonly (readonly Value[])[]) =>
  rows.map(r => r.map(x => (typeof x === 'number' && Number.isInteger(x) ? x + '.0' : String(x))).join('|')).sort();
function rowsOf(db: Database, source: Parameters<Database['prepare']>[0]): Value[][] {
  const statement = db.prepare(source);
  try {
    return statement.rows();
  } finally {
    statement.finalize();
  }
}
function compiledRows(db: Database, program: Program): Value[][] {
  const statement = prepareCompiled(db, program);
  try {
    return statement.rows();
  } finally {
    statement.finalize();
  }
}

test('one question, four ways: SQL, bytecode, compiled, and SQL compiled', () => {
  const db = example();
  const g = rules(db, REACH);
  const statement = db.prepare(g.get('bytecode'));
  assert.deepEqual(statement.columns, ['X', 'Y']);
  assert.equal(
    statement
      .rows()
      .map(r => r.join(''))
      .join(' '),
    TWELVE,
  ); // the set is sorted
  const sql = db.prepare(toSql(g.get('program'), { goal: 'reach', columns: t => db.columnsOf(t) }));
  assert.deepEqual(statement.drain(), sql.drain());
  let compilations = 0;
  const compiled = prepareCompiled(db, g.get('kept'), {
    onCompile: ({ distinct }) => {
      compilations++;
      assert.equal(distinct, 4);
    },
  });
  assert.deepEqual(compiled.drain(), statement.drain());
  assert.deepEqual(text(compiled.rows()), text(statement.rows()));
  assert.equal(compilations, 1);
  const count = prepareCompiled(db, g.get('kept'), { count: true });
  assert.deepEqual(count.rows(), [[12n]]);
  db.exec("INSERT INTO link VALUES ('d', 'e')"); // a statement sees the rows that are there when it runs
  for (const s of [statement, sql, compiled]) assert.equal(s.drain().rows, 16);
  assert.deepEqual(count.rows(), [[16n]]);
  for (const s of [statement, sql, compiled, count]) s.finalize();
  db.close();
});

test('code made for a few values gives its place back to the compiler when there are more', () => {
  const db = example();
  const g = rules(db, REACH);
  const sets: string[] = [];
  const reference = db.prepare(g.get('bytecode'));
  const compiled = prepareCompiled(db, g.get('kept'), {
    bits: 64,
    onCompile: ({ choice }) => {
      for (const s of choice.storage.values()) if (s.kind === 'set') sets.push(s.members!.by);
    },
  });
  const grow = (n: number) => {
    db.exec('INSERT OR IGNORE INTO link VALUES ' + Array.from({ length: n }, (_, i) => `(${i}, ${i + 1})`).join());
    assert.deepEqual(compiled.drain(), reference.drain());
  };
  grow(4); // 9 values: one more than 64 bits have room for in pairs
  assert.deepEqual(sets, ['hash']);
  db.exec("DELETE FROM link WHERE typeof(a) = 'integer'");
  assert.deepEqual(compiled.drain(), reference.drain());
  assert.deepEqual(sets, ['hash']); // still right for fewer
  compiled.finalize();
  const again = prepareCompiled(db, g.get('kept'), {
    bits: 64,
    onCompile: ({ choice }) => {
      for (const s of choice.storage.values()) if (s.kind === 'set') sets.push(s.members!.by);
    },
  });
  assert.deepEqual(again.drain(), reference.drain());
  db.exec('INSERT INTO link VALUES ' + Array.from({ length: 30 }, (_, i) => `(${i}, ${i + 1})`).join());
  assert.deepEqual(again.drain(), reference.drain());
  assert.deepEqual(sets, ['hash', 'bits', 'hash']);
  again.finalize();
  reference.finalize();
  db.close();
});

test('rules that no single SQL statement can say: a pointer analysis', () => {
  const db = openDatabase().exec(`
    CREATE TABLE alloc(v, s); CREATE TABLE copy(d, v); CREATE TABLE store(x, f, y); CREATE TABLE load(d, x, f);
    INSERT INTO alloc VALUES ('p', 'object'), ('q', 'value'); INSERT INTO copy VALUES ('alias', 'p');
    INSERT INTO store VALUES ('alias', 'next', 'q'); INSERT INTO load VALUES ('r', 'p', 'next');`);
  const g = rules(
    db,
    `
    points(V, S) :- alloc(V, S).
    points(D, S) :- copy(D, V), points(V, S).
    field(A, F, B) :- store(X, F, Y), points(X, A), points(Y, B).
    points(D, B) :- load(D, X, F), points(X, A), field(A, F, B).`,
  );
  assert.throws(() => toSql(g.get('program'), { goal: 'points', columns: t => db.columnsOf(t) }), NotSql);
  const want = ['alias|object', 'p|object', 'q|value', 'r|value'];
  assert.deepEqual(text(rowsOf(db, g.get('bytecode'))), want);
  assert.deepEqual(text(compiledRows(db, g.get('kept'))), want);
  db.close();
});

test('tables as SQLite keeps them: defaults, reals, collations, and indexes that lack rows', () => {
  const db = openDatabase().exec(`
    CREATE TABLE late(a); INSERT INTO late VALUES (1), (2); ALTER TABLE late ADD COLUMN b DEFAULT 'old'; INSERT INTO late VALUES (3, 'new');
    CREATE TABLE measured(a, r REAL); INSERT INTO measured VALUES ('x', 1), ('y', 1.5);
    CREATE TABLE word(w TEXT COLLATE NOCASE PRIMARY KEY, n) WITHOUT ROWID; INSERT INTO word VALUES ('A', 1), ('b', 2);
    CREATE TABLE part(a, b); CREATE INDEX part_a ON part(a, b) WHERE b > 1; INSERT INTO part VALUES ('k', 1), ('k', 2);
    CREATE TABLE key(a); INSERT INTO key VALUES ('k'), ('a'), ('b');
    CREATE TABLE bytes(a, b BLOB); INSERT INTO bytes VALUES (1, x'0001ff');`);
  const both = (source: string) => {
    const g = rules(db, source);
    const rows = rowsOf(db, g.get('bytecode'));
    assert.deepEqual(text(compiledRows(db, g.get('kept'))), text(rows));
    return text(rows);
  };
  // The first two rows have no second column.
  assert.deepEqual(both('out(X, Y) :- late(X, Y).'), ['1|old', '2|old', '3|new']);
  assert.deepEqual(both('out(X, Y) :- measured(X, Y).'), ['x|1.0', 'y|1.5']); // stored as 1 and 1.5
  assert.deepEqual(both('out(X, Y) :- key(X), word(X, Y).'), ['b|2']); // a and A are different values here
  assert.deepEqual(both('out(X, Y) :- key(X), part(X, Y).'), ['k|1', 'k|2']); // the index has one of the two
  assert.deepEqual(both('out(X, Y) :- bytes(X, Y).'), ['1|0,1,255']);
  // SQL compares w as its column says, and is left to SQLite where the IR would not.
  assert.throws(() => query(db, 'SELECT n FROM key, word WHERE a = w').get('lifted'), Unread);
  db.close();
});

test('what cannot be read or prepared says why, and the database stays usable', () => {
  const db = example().exec(
    `CREATE VIEW v AS SELECT a, b FROM link; CREATE TABLE g(a, b AS (a + 1)); CREATE TEMP TABLE t(a, b);`,
  );
  const bytecode = (source: string) => rules(db, source).get('bytecode');
  assert.throws(() => bytecode('p(X) :- missing(X).'), /no such table: missing/);
  for (const name of ['v', 'g', 't']) assert.throws(() => bytecode('p(X) :- ' + name + '(X, Y).'), /no such table/);
  assert.throws(() => bytecode('p(X) :- link(X, Y, Z).'), /link has 2 columns, and the rules use 3/);
  assert.throws(() => db.prepare('SELECT a FROM missing'), /no such table: missing/);
  assert.throws(() => query(db, 'SELECT a FROM link ORDER BY b').get('lifted'), Unread);
  assert.throws(() => query(db, "INSERT INTO link VALUES ('x', 'y')").get('lifted'), Unread);
  assert.throws(
    () => prepareCompiled(db, query(db, 'SELECT x.a FROM link x, link y WHERE x.a = y.b + 0').get('vdbe')),
    Error,
  );

  // An index that is gone, and a schema that is no longer the one the program was made for.
  db.exec('CREATE TABLE h(a, b); CREATE INDEX h_b ON h(b, a);');
  const early = bytecode('p(X, Y) :- link(X, Y), h(X, Y). q(X, Z) :- link(X, Y), h(Z, Y).');
  const statement = db.prepare(early);
  assert.equal(statement.drain().rows, 0);
  db.exec('DROP INDEX h_b');
  assert.throws(() => statement.rows(), /schema has changed/);
  statement.finalize();
  assert.throws(() => db.prepare(early), /no such index: h_b/);

  // What a function throws ends the statement and comes out of `rows`.
  const slot = db.native(() => {
    throw RangeError('mine');
  });
  const op = (name: string, code?: number) => ({
    op: name,
    p1: 0,
    p2: 0,
    p3: 0,
    p4: code === undefined ? null : { code },
    p5: 0,
    note: '',
    from: null,
  });
  const failing = db.prepare({ ops: [op('Native', slot), op('Halt')], registers: 1, cursors: 0, columns: [] });
  assert.throws(() => failing.rows(), RangeError);
  assert.throws(() => failing.drain(), RangeError);
  failing.finalize();
  db.release(slot);
  assert.equal(
    db.native(() => 0),
    slot,
  );
  assert.equal(rowsOf(db, bytecode(REACH)).length, 12);
  db.close();
});

test("SQLite's plan read back: coroutines are gone, tables are opened once, the queue is read in place", () => {
  const db = example();
  const g = query(
    db,
    `WITH RECURSIVE r(x, y) AS (SELECT a, b FROM link UNION SELECT x, b FROM r JOIN link ON a = y)
    SELECT count(*) FROM r`,
  );
  const kinds = (program: Program) => lines(mainOf(program)).map(l => /^  (?:%\d+ = )?(\w+)/.exec(l.text)?.[1]);
  const before = kinds(g.get('lifted'));
  const after = kinds(g.get('vdbe'));
  const count = (list: typeof before, kind: string) => list.filter(k => k === kind).length;
  assert.equal(count(before, 'drop'), 1);
  assert.equal(count(after, 'drop'), 0);
  assert.equal(count(after, 'take'), 1);
  assert.ok(after.length < before.length);
  assert.deepEqual(rowsOf(db, g.get('bytecode')), [[12n]]);
  assert.deepEqual(compiledRows(db, g.get('vdbe')), [[12n]]);
  assert.throws(
    () =>
      prepareCompiled(
        db,
        query(db, 'SELECT DISTINCT count(*) FROM link x WHERE x.a IN (SELECT b FROM link y WHERE y.a = x.a)').get(
          'vdbe',
        ),
      ),
    NotCompiled,
  );
  db.close();
});

test('a blob in a query, a key that is not the rowid, and a column that keeps its values', () => {
  const db = example();
  // A Bloom filter starts with a Blob too, and that one can be left out.
  for (const sql of ["SELECT x'0102'", "SELECT a FROM link WHERE b = x'62'"])
    assert.throws(() => query(db, sql).get('lifted'), /Blob, is not read yet/);

  db.exec(`CREATE TABLE k(id INTEGER PRIMARY KEY DESC, v); INSERT INTO k VALUES (42, 'x'), (7, 'y'), (NULL, 'z');
    CREATE TABLE s(a ANY, b INTEGER) STRICT; INSERT INTO s VALUES ('12', 12), (12, 12), ('x', 3);`);
  for (const sql of [
    'SELECT rowid, id, v FROM k',
    'SELECT p.v FROM k p JOIN k q ON p.id = q.id',
    'SELECT a FROM s WHERE a = b',
  ])
    assert.deepEqual(rowsOf(db, query(db, sql).get('bytecode')), db.all(sql), sql);
  const g = rules(db, 'p(X, Y) :- k(X, Y).');
  for (const rows of [rowsOf(db, g.get('bytecode')), compiledRows(db, g.get('kept'))])
    assert.deepEqual(text(rows), text(db.all('SELECT id, v FROM k')));
  db.close();
});

test('SQL made from rules finds NULL, converts nothing and does not fold case', () => {
  const db = example().exec(`CREATE TABLE m(t TEXT COLLATE NOCASE, n INTEGER, r REAL);
    INSERT INTO m VALUES ('3', 3, NULL), ('k', 4, NULL), ('K', 9007199254740993, 2.5);`);
  const g = rules(
    db,
    'p(X) :- m(X, X, Y). p(X) :- m(Y, X, Z), m(V, W, Z), link(A, V). q(X) :- m(X, Y, Z). q(X) :- m(Y, Z, X).',
  );
  const columns = (table: string) => db.columnsOf(table);
  assert.equal(
    toSql(g.get('program'), { goal: 'p', columns }),
    `WITH RECURSIVE "p"("c0") AS (
  SELECT t0."t" COLLATE BINARY FROM "m" AS t0 WHERE +t0."n" IS +t0."t" COLLATE BINARY
  UNION SELECT t0."n" FROM "m" AS t0, "m" AS t1, "link" AS t2 WHERE t1."r" IS t0."r" AND +t2."b" = +t1."t" COLLATE BINARY),
"q"("c0") AS (
  SELECT t0."t" COLLATE BINARY FROM "m" AS t0
  UNION SELECT +t0."r" FROM "m" AS t0)
SELECT "c0" FROM "p"`,
  );
  for (const [goal, rows] of [
    ['p', []],
    ['q', ['2.5', '3', 'K', 'k', 'null']],
  ] as const) {
    g.set('goal', goal);
    assert.deepEqual(text(rowsOf(db, g.get('bytecode'))), rows);
    assert.deepEqual(text(db.all(toSql(g.get('program'), { goal, columns }))), rows);
  }
  db.close();
});

test('compiled code does not guess which of two equal numbers was meant', () => {
  const db = openDatabase().exec('CREATE TABLE n(a); INSERT INTO n VALUES (1), (1.0), (2.0), (3);');
  const g = query(db, 'SELECT a FROM n WHERE a = a');
  assert.deepEqual(text(rowsOf(db, g.get('bytecode'))), ['1', '1.0', '2.0', '3']);
  const statement = prepareCompiled(db, g.get('vdbe'));
  assert.throws(() => statement.rows(), /cannot tell 1 from 1\.0/);
  db.exec('DELETE FROM n WHERE a = 1');
  assert.deepEqual(text(statement.rows()), ['2.0', '3']);
  statement.finalize();
  db.close();
});

test('programs written by hand: values that change places, a set filled without asking, a text as a rowid', () => {
  const db = example();
  const link: TableCursor = { id: 0, name: 'link', kind: 'table', table: 'link', order: [0, 1], sorted: true };
  const set: SetCursor = { id: 1, name: 'seen', kind: 'set', order: [0] };
  const everyWay = (m: Program, want: string[]) => {
    assert.deepEqual(text(run(m, { link: db.all('SELECT * FROM link') as Row[] }) as Value[][]), want, 'in JavaScript');
    if (metaOf(mainOf(m)).answer === undefined) assert.deepEqual(text(rowsOf(db, assemble(m))), want, 'as bytecode');
    assert.deepEqual(text(compiledRows(db, m)), want, 'compiled');
  };
  everyWay(
    program(['p', 'q'], [link], b => {
      const [p, q] = [1n, 2n].map(value => b.const({ value }));
      const round = b.block('round');
      const end = b.block('end');
      const [x, y] = b.params(round, 2);
      b.branch('rewind', [], [round.to(p, q), end.to()], { on: link }).at(round);
      b.row(x, y);
      b.branch('next', [], [round.to(y, x), end.to()], { on: link }).at(end);
    }),
    ['1|2', '1|2', '2|1', '2|1'],
  );
  const callers = program(['a'], [link, set], b =>
    loop(b, link, () => {
      b.insert(b.record(b.column({ on: link, at: 0 })), { on: set });
    }),
  );
  Object.assign(metaOf(mainOf(callers)), { answer: set.id, anyOrder: true });
  everyWay(callers, ['a', 'b', 'c']); // c stands there twice
  const list: ListCursor = { id: 2, name: 'all', kind: 'list', order: [] };
  const beside = (more: boolean) => {
    // the set and a list get the same rows, and with `more` the list gets another
    const m = program(['a'], [link, set, list], b => {
      loop(b, link, () => {
        const row = b.record(b.column({ on: link, at: 1 }));
        b.insert(row, { on: set, once: true });
        b.insert(row, { on: list });
      });
      if (more) b.insert(b.record(b.const({ value: 'more' })), { on: list });
    });
    return (Object.assign(metaOf(mainOf(m)), { answer: set.id, anyOrder: true }), m);
  };
  everyWay(beside(false), ['a', 'b', 'c', 'd']);
  everyWay(beside(true), ['a', 'b', 'c', 'd']);
  const inOrder = program(['a'], [link, set], b => {
    loop(b, link, () => {
      b.insert(b.record(b.column({ on: link, at: 1 })), { on: set });
    });
    loop(b, set, () => {
      b.row(b.column({ on: set, at: 0 }));
    });
  });
  assert.deepEqual(rowsOf(db, assemble(inOrder)), [['a'], ['b'], ['c'], ['d']]);
  assert.throws(() => prepareCompiled(db, inOrder), /read in order/); // nothing says that the order does not matter
  // From a key to the end of the table, past the rows that begin with it. Compiled code has nothing after those.
  const onwards = program(['a', 'b'], [link], b => {
    const [row, end] = ['row', 'end'].map(name => b.block(name));
    b.branch('seek', [b.const({ value: 'b' })], [row.to(), end.to()], { on: link }).at(row);
    b.row(b.column({ on: link, at: 0 }), b.column({ on: link, at: 1 }));
    b.branch('next', [], [row.to(), end.to()], { on: link }).at(end);
  });
  assert.deepEqual(rowsOf(db, assemble(onwards)).map(String), ['b,c', 'c,a', 'c,d']);
  assert.throws(() => prepareCompiled(db, onwards), /a range of keys/);

  db.exec(
    "CREATE TABLE f(id INTEGER PRIMARY KEY); INSERT INTO f VALUES (3), (4); CREATE TABLE m(u); INSERT INTO m VALUES ('3'), (4.0), ('x')",
  );
  const g = query(db, 'SELECT f.id FROM m CROSS JOIN f WHERE f.id = m.u');
  assert.deepEqual(text(rowsOf(db, g.get('bytecode'))), ['3', '4']);
  assert.throws(() => prepareCompiled(db, g.get('vdbe')), NotCompiled); // '3' has to become 3 on the way
  db.close();
});

test('the command line reads files from where npm was started, and runs them every way that works', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ctk-sqlite-'));
  try {
    writeFileSync(join(dir, 'reach.dl'), REACH.replace('link(Y, Z)', 'reach(Y, Z)'));
    writeFileSync(join(dir, 'link.sql'), LINK);
    const cli = fileURLToPath(new URL('../src/cli.ts', import.meta.url));
    const { status, stdout, stderr } = spawnSync(
      process.execPath,
      ['--conditions=ctk-source', '--stack-size=4000', cli, 'run', 'reach.dl', '--data', 'link.sql'],
      { encoding: 'utf8', env: { ...process.env, INIT_CWD: dir } },
    );
    assert.equal(status, 0, stderr);
    assert.match(stdout, /as SQL +not this way: a rule for reach uses the recursion twice\n/);
    assert.match(stdout, /bytecode .* 12 rows\ncompiled .* 12 rows\n\nX\tY\n/);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test('random rules agree with apps/datalog: as bytecode, compiled, and as SQL', t => {
  const db = openDatabase();
  const r = new Random(3);
  const counts: Counts = {};
  for (let i = 0; i < 40; i++) checkRules(db, r, counts);
  t.diagnostic(JSON.stringify(counts));
  for (const what of [
    'as bytecode',
    'compiled',
    'as SQL',
    'not one SQL statement',
    'sets as bits',
    'sets as hash tables',
    'programs with mutual recursion',
  ])
    assert.ok(counts[what] > 10, what);
  db.close();
});

test('random rules over columns of every type, with NULL, blobs and texts that look like numbers', t => {
  const db = openDatabase();
  const r = new Random(7);
  const counts: Counts = {};
  for (let i = 0; i < 60; i++) checkValues(db, r, counts);
  t.diagnostic(JSON.stringify(counts));
  for (const what of ['as bytecode', 'compiled', 'compiled with indexes', 'as SQL', 'both 3 and 3.0'])
    assert.ok(counts[what] > 10, what);
  db.close();
});

test('random SQL gives the same rows after a trip through the IR, and compiled', t => {
  const db = openDatabase();
  const r = new Random(5);
  const counts: Counts = {};
  for (let i = 0; i < 500; i++) {
    if (i % 25 === 0) db.exec(randomData(r));
    checkQuery(db, r, counts);
  }
  t.diagnostic(JSON.stringify(counts));
  for (const what of ['sent back', 'compiled']) assert.ok(counts[what] > 200, what);
  db.close();
});
