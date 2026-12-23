// Random rules, tables and queries, and the comparisons that every one of them has to pass. A seed gives the same ones
// again. fuzz.ts runs as many as asked, the suites a few hundred.
import type { BuilderOfIR } from '@go-go-golems/compiler-toolkit';
import { datalog } from '@go-go-golems/ctk-datalog';
import type { Value as Term } from '@go-go-golems/ctk-datalog';
import {
  assemble,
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
  vdbe,
} from '../src/index.ts';
import type { Cursor, Database, Program, Row, Statement, Value } from '../src/index.ts';

export class Random {
  #state: number;
  constructor(seed: number) {
    this.#state = seed;
  }
  below(n: number): number {
    this.#state = (Math.imul(this.#state, 1103515245) + 12345) & 0x7fffffff;
    return (this.#state >> 8) % n;
  }
  pick<T>(list: readonly T[]): T {
    return list[this.below(list.length)];
  }
  times<T>(n: number, make: (i: number) => T): T[] {
    return Array.from({ length: n }, (_, i) => make(i));
  }
  shuffle<T>(list: readonly T[]): T[] {
    const rest = [...list];
    return list.map(() => rest.splice(this.below(rest.length), 1)[0]);
  }
}

export type Counts = Record<string, number>;
const count = (counts: Counts, what: string, n = 1) => {
  counts[what] = (counts[what] ?? 0) + n;
};
const one = (v: Value) => (v === null ? 'null' : v instanceof Uint8Array ? 'blob ' + v.join('.') : typeof v + ' ' + v);
const sorted = (rows: readonly (readonly Value[])[]) =>
  rows
    .map(r => r.map(one).join(', '))
    .sort()
    .join('\n');
/** All rows of a statement that is run twice, to see that it starts afresh. */
function twice(statement: Statement): string {
  try {
    const first = sorted(statement.rows());
    const again = sorted(statement.rows());
    if (first !== again) throw Error('the second run gives\n' + again + '\nand the first gave\n' + first);
    return first;
  } finally {
    statement.finalize();
  }
}

/** A program written by hand: open the cursors, then `body`. */
export function program(
  columns: string[],
  cursors: readonly Cursor[],
  body: (b: BuilderOfIR<typeof vdbe>) => void,
): Program {
  const m = vdbe.module();
  m.fn('main', [], b => {
    for (const on of cursors) b.open({ on });
    body(b);
    b.ret();
  });
  metaOf(mainOf(m)).columns = columns;
  return m;
}
/** Once for each row of a cursor. */
export function loop(b: BuilderOfIR<typeof vdbe>, on: Cursor, body: () => void): void {
  const inside = b.block('inside');
  const after = b.block('after');
  b.branch('rewind', [], [inside.to(), after.to()], { on }).at(inside);
  body();
  b.branch('next', [], [inside.to(), after.to()], { on }).at(after);
}

// ---------------------------------------------------------------- rules

/**
 * Three derived relations over four or five tables, with constants, repeated variables, and every kind of recursion.
 */
export function randomRules(r: Random) {
  const values: Term[] = r.times(3 + r.below(5), i => (r.below(2) ? 'k' + i : BigInt(i)));
  const tables: [string, number][] = [
    ['e', 2],
    ['f', 2],
    ['g', 1],
    ['h', 3],
    ['i', 2],
  ];
  const derived: [string, number][] = [
    ['p', 2],
    ['q', 1 + r.below(3)],
    ['r', 1 + r.below(2)],
  ];
  const names = ['X', 'Y', 'Z', 'W'];
  const term = () => (r.below(9) ? r.pick(names) : String(r.pick(values)));
  const lines = derived.flatMap(([head, arity]) =>
    r.times(1 + r.below(3), i => {
      const body = r.times(1 + r.below(3), j => {
        const [name, n] = r.pick(!i && !j ? tables : [...tables, ...derived, ...derived]);
        return { name, terms: r.times(n, term) };
      });
      const seen = [...new Set(body.flatMap(a => a.terms).filter(t => names.includes(t)))];
      const terms = r.times(arity, () => (seen.length && r.below(8) ? r.pick(seen) : String(r.pick(values))));
      return (
        head + '(' + terms.join(',') + ') :- ' + body.map(a => a.name + '(' + a.terms.join(',') + ')').join(', ') + '.'
      );
    }),
  );
  const facts = Object.fromEntries(
    tables.map(([name, arity]) => {
      const rows = r.times(r.below(14), i =>
        r.times(arity, column => (name === 'i' && !column ? BigInt(i) : r.pick(values))),
      ); // i's first column is a key
      return [name, [...new Map(rows.map(row => [row.join(), row])).values()]];
    }),
  );
  return { source: lines.join('\n'), tables, derived: derived.map(([name]) => name), facts };
}
type Rules = ReturnType<typeof randomRules>;

const sql = (x: Term) => (typeof x === 'bigint' ? String(x) : "'" + (typeof x === 'string' ? x : x.text) + "'");
/** The facts as tables, each in one of the ways that a table can be stored and indexed. */
export function randomTables(r: Random, { tables, facts }: Rules): string {
  return tables
    .map(([name, arity]) => {
      const columns = r.times(arity, i => 'c' + i);
      const rows = facts[name];
      const insert = (row: readonly Term[]) => 'INSERT INTO ' + name + ' VALUES (' + row.map(sql).join(',') + ');';
      const index = (what: string) => 'CREATE INDEX ' + name + '_' + r.below(1e6) + ' ON ' + name + what + ';';
      let text = 'DROP TABLE IF EXISTS ' + name + ';';
      // INTEGER PRIMARY KEY is the rowid, and with DESC it is not
      if (name === 'i' && r.below(2))
        text += 'CREATE TABLE i(c0 INTEGER PRIMARY KEY' + r.pick(['', ' DESC']) + ', c1);' + rows.map(insert).join('');
      else if (!r.below(6))
        text += 'CREATE TABLE ' + name + '(' + columns.map(c => c + ' ANY') + ') STRICT;' + rows.map(insert).join('');
      else if (!r.below(4) && arity > 1 && rows.length) {
        // the last column came later: the rows of that time have its default
        const late = rows[0].at(-1)!;
        const early = rows.filter(row => row.at(-1) === late);
        text +=
          'CREATE TABLE ' +
          name +
          '(' +
          columns.slice(0, -1) +
          ');' +
          early.map(row => insert(row.slice(0, -1))).join('') +
          'ALTER TABLE ' +
          name +
          ' ADD COLUMN ' +
          columns.at(-1) +
          ' DEFAULT ' +
          sql(late) +
          ';' +
          rows
            .filter(row => row.at(-1) !== late)
            .map(insert)
            .join('');
      } else if (r.below(2))
        text +=
          'CREATE TABLE ' +
          name +
          '(' +
          columns +
          ', PRIMARY KEY(' +
          r.shuffle(columns) +
          ')) WITHOUT ROWID;' +
          rows.map(insert).join('');
      else
        text +=
          'CREATE TABLE ' +
          name +
          '(' +
          r
            .shuffle(r.below(3) ? [] : ['PRIMARY KEY(' + r.shuffle(columns) + ')'])
            .reduce((x, y) => x + ', ' + y, columns.join()) +
          ');' +
          rows.map(insert).join('');
      if (!r.below(3)) text += index('(' + r.shuffle(columns) + ')');
      if (!r.below(4))
        text += index(
          '(c0 DESC' +
            columns
              .slice(1)
              .map(c => ',' + c)
              .join('') +
            ')',
        );
      // Indexes that a program must not use: they lack rows, or find other ones.
      if (!r.below(5)) text += index('(' + columns + ') WHERE c0 > 2');
      if (!r.below(5)) text += index('(' + columns.map(c => c + ' COLLATE NOCASE') + ')');
      if (!r.below(5)) text += index('(length(c0), ' + columns + ')');
      return text;
    })
    .join('');
}

/** Every derived relation, computed by apps/datalog, by the IR in JavaScript, as bytecode, compiled, and as SQL. */
export function checkRules(db: Database, r: Random, counts: Counts): void {
  const made = randomRules(r);
  const { source, tables, derived, facts } = made;
  const graph = rules(db, source, schema => {
    for (const [name, arity] of tables) schema.input(name, arity);
  });
  const setup = randomTables(r, made);
  db.exec(setup);
  const reference = datalog.open(graph.get('program'));
  reference.apply(b => {
    for (const [name, rows] of Object.entries(facts)) for (const row of rows) b.insert(name, ...row);
  });
  const inJs = Object.fromEntries(Object.entries(facts)) as Record<string, Row[]>;
  const plain = (rows: readonly (readonly Term[])[]) => sorted(rows as Value[][]);
  count(counts, 'programs');
  if (graph.get('plans').some(p => p.component.predicates.length > 1)) count(counts, 'programs with mutual recursion');
  else if (graph.get('plans').some(p => p.component.recursive)) count(counts, 'programs with recursion');
  for (const goal of derived) {
    graph.set('goal', goal);
    const want = plain(reference.relation(goal).rows());
    let way = '';
    const same = (got: string) => {
      count(counts, way);
      if (got !== want) throw Error('gives\n' + got + '\nand not\n' + want);
    };
    try {
      way = 'in JavaScript';
      const { access } = db;
      graph.set('access', (table, _, arity) => ({ table, order: r.times(arity, i => i), sorted: false }));
      same(plain(run(graph.get('vdbe'), inJs) as Term[][]));
      same(plain(run(graph.get('kept'), inJs) as Term[][]));
      way = 'as bytecode';
      graph.set('access', access);
      same(twice(db.prepare(graph.get('bytecode'))));
      way = 'compiled';
      const passes = r.below(2) ? null : undefined;
      const bits = r.below(3) ? undefined : 0;
      same(
        twice(
          prepareCompiled(db, graph.get('kept'), {
            passes,
            bits,
            onCompile: c => {
              for (const s of c.choice.storage.values())
                if (s.kind !== 'list' && s.members)
                  count(counts, 'sets as ' + (s.members.by === 'bits' ? 'bits' : 'hash tables'));
            },
          }),
        ),
      );
      // With the database's indexes.
      if (!r.below(4)) same(twice(prepareCompiled(db, graph.get('vdbe'), { passes, bits })));
      way = 'as SQL';
      let text: string | null = null;
      try {
        text = toSql(graph.get('program'), { goal, columns: t => db.columnsOf(t) });
      } catch (e) {
        if (!(e instanceof NotSql)) throw e;
        count(counts, 'not one SQL statement');
      }
      if (text) same(sorted(db.all(text)));
    } catch (e) {
      throw Error(goal + ' ' + way + ': ' + (e as Error).message + '\n' + source + '\n' + setup, { cause: e });
    }
  }
}

// ---------------------------------------------------------------- values

const TYPES = ['', '', ' TEXT', ' INTEGER', ' REAL', ' ANY', ' BLOB', ' TEXT COLLATE NOCASE'];
const VALUES = "NULL 'k1' 'K1' '3' '' 'é€' 3 4 -1 3.5 9007199254740993 x'33' x'6b31'".split(' ');
/** apps/datalog has whole numbers and names. Any other value gets a name that is made from it. 3.0 is 3 to SQLite. */
function named(v: Value): Term {
  if (typeof v === 'bigint' || (typeof v === 'string' && /^[a-z]\w*$/.test(v))) return v;
  if (typeof v === 'number' && Number.isInteger(v)) return BigInt(v);
  const [kind, bytes] = v instanceof Uint8Array ? ['blob', v] : [v === null ? 'null' : typeof v, String(v)];
  return kind + '_' + Buffer.from(bytes).toString('hex');
}

/**
 * Rules over tables with column types and collations, and with values that SQL treats in its own way when it compares
 * them: NULL, blobs, and texts that look like numbers. In rules, equal means the same value.
 */
export function checkValues(db: Database, r: Random, counts: Counts): void {
  const { source, tables, derived } = randomRules(r);
  const pool = r.times(5, () => r.pick(VALUES));
  const setup = tables.map(([name, arity]) => {
    const columns = r.times(arity, i => 'c' + i);
    const key = r.below(3) ? '' : ', PRIMARY KEY(' + r.shuffle(columns) + ')';
    return (
      `DROP TABLE IF EXISTS ${name}; CREATE TABLE ${name}(${columns.map(c => c + r.pick(TYPES))}${key});` +
      (r.below(2) ? `CREATE INDEX ${name}_i ON ${name}(${r.shuffle(columns)});` : '')
    );
  });
  const rows = tables.flatMap(([name, arity]) =>
    r.times(r.below(12), () => `INSERT OR IGNORE INTO ${name} VALUES (${r.times(arity, () => r.pick(pool))});`),
  );
  db.exec(setup.join('\n'));
  for (const row of rows)
    try {
      db.exec(row);
    } catch (e) {
      if (!/datatype mismatch/.test((e as Error).message)) throw e; // the only column is the rowid, and this a text
    }
  const graph = rules(db, source, schema => {
    for (const [name, arity] of tables) schema.input(name, arity);
  });
  const reference = datalog.open(graph.get('program'));
  reference.apply(b => {
    for (const [name] of tables) for (const row of db.all('SELECT * FROM ' + name)) b.insert(name, ...row.map(named));
  });
  count(counts, 'programs');
  for (const goal of derived) {
    graph.set('goal', goal);
    const plain = (rows: readonly (readonly Value[])[]) => sorted(rows.map(row => row.map(named)) as Value[][]);
    const want = sorted(reference.relation(goal).rows() as Value[][]);
    const ways: Record<string, () => Statement> = {
      'as bytecode': () => db.prepare(graph.get('bytecode')),
      compiled: () => prepareCompiled(db, graph.get('kept')),
      'compiled with indexes': () => prepareCompiled(db, graph.get('vdbe')),
      'as SQL': () => db.prepare(toSql(graph.get('program'), { goal, columns: t => db.columnsOf(t) })),
    };
    for (const [way, prepare] of Object.entries(ways)) {
      let got: string;
      try {
        const statement = prepare();
        try {
          got = plain(statement.rows());
        } finally {
          statement.finalize();
        }
      } catch (e) {
        const known =
          e instanceof NotSql ? 'not one SQL statement' : /cannot tell/.exec((e as Error).message) && 'both 3 and 3.0';
        if (!known) throw e;
        count(counts, known);
        continue;
      }
      count(counts, way);
      if (got !== want) throw Error([goal, way, 'gives', got, 'and not', want, source, ...setup, ...rows].join('\n'));
    }
  }
}

// ---------------------------------------------------------------- SQL

/**
 * Tables with keys, indexes, NULLs, and columns that compare in their own ways: REAL, NOCASE, ANY and no type at all.
 */
export function randomData(r: Random): string {
  const v = () => r.below(6);
  const orNull = () => (r.below(6) ? v() : 'NULL');
  const word = () => "'" + r.pick(['p', 'q', 'r', 's']) + "'";
  const mixed = r.below(2)
    ? () => r.pick([v() + '.0', v(), v() + '.5', word(), 'NULL', "'" + v() + "'", r.pick(BLOBS)])
    : () => r.pick([v(), v() + '.5', word(), r.pick(BLOBS)]);
  return `${['c', 'd', 'f', 'g', 'm', 'k', 's'].map(t => 'DROP TABLE IF EXISTS ' + t + ';').join(' ')}
    CREATE TABLE c(a INTEGER, b INTEGER, PRIMARY KEY(a, b)) WITHOUT ROWID;
    CREATE TABLE d(a INTEGER, b INTEGER); CREATE INDEX d_a ON d(a);
    CREATE TABLE f(id INTEGER PRIMARY KEY, name TEXT, k INTEGER);
    CREATE TABLE g(x INTEGER, y INTEGER, z TEXT); CREATE INDEX g_xy ON g(${r.pick(['x, y', 'y, x', 'x DESC, y'])}); CREATE INDEX g_z ON g(z);
    CREATE TABLE m(r REAL, s TEXT COLLATE NOCASE, u); CREATE INDEX m_${r.pick(['r', 's', 'u'])} ON m(${r.pick(['r', 's', 'u'])});
    CREATE TABLE k(id INTEGER PRIMARY KEY DESC, v INTEGER);
    CREATE TABLE s(a ANY, b INTEGER, c TEXT) STRICT; ${r.below(2) ? 'CREATE INDEX s_a ON s(a);' : ''}
    ${r
      .times(
        12,
        () => `INSERT OR IGNORE INTO c VALUES (${v()}, ${v()}); INSERT INTO d VALUES (${orNull()}, ${orNull()});
      INSERT OR IGNORE INTO f VALUES (${v()}, ${word()}, ${orNull()}); INSERT INTO g VALUES (${orNull()}, ${orNull()}, ${word()});
      INSERT INTO m VALUES (${orNull()}, ${r.pick([word(), word().toUpperCase()])}, ${mixed()});
      INSERT OR IGNORE INTO k VALUES (${orNull()}, ${v()}); INSERT INTO s VALUES (${mixed()}, ${orNull()}, ${word()});`,
      )
      .join('')}
    ALTER TABLE d ADD COLUMN e INTEGER DEFAULT 3; INSERT INTO d VALUES (${v()}, ${v()}, ${orNull()}); ${r.below(2) ? 'ANALYZE;' : ''}`;
}
/** The bytes of p and of 3, to be told from the texts, and no bytes at all. */
const BLOBS = ["x'70'", "x'33'", "x''"];
const NUMBERS: Record<string, string[]> = {
  c: ['a', 'b'],
  d: ['a', 'b', 'e'],
  f: ['id', 'k'],
  g: ['x', 'y'],
  r: ['a', 'b'],
  m: ['r', 'u'],
  k: ['id', 'v'],
  s: ['a', 'b'],
};
const TEXTS: Record<string, string[]> = { f: ['name'], g: ['z'], m: ['s', 'u'], s: ['a', 'c'] };

/** A join of one to three tables, one of them perhaps recursive, with conditions, DISTINCT, IN and count(*). */
export function randomQuery(r: Random): string {
  const recursive = r.below(3)
    ? ''
    : r.pick([
        'WITH RECURSIVE r(a, b) AS (SELECT a, b FROM c UNION SELECT r.a, c.b FROM r JOIN c ON c.a = r.b) ',
        `WITH RECURSIVE r(a, b) AS (SELECT id, k FROM f WHERE k = ${r.below(6)} UNION SELECT d.a, r.b FROM r JOIN d ON d.b = r.a) `,
        `WITH RECURSIVE r(a, b) AS (SELECT ${r.below(6)}, ${r.below(6)} UNION SELECT b, a FROM r UNION SELECT c.b, r.b FROM r JOIN c ON c.a = r.a) `,
      ]);
  const from = r.times(1 + r.below(3), i => ({
    table: recursive && !i ? 'r' : r.pick(['c', 'd', 'f', 'g', 'm', 'k', 's']),
    as: 't' + i,
  }));
  const all = (kind: Record<string, string[]>) =>
    from.flatMap(({ table, as }) => (kind[table] ?? []).map(c => as + '.' + c));
  const numbers = all(NUMBERS);
  const texts = all(TEXTS);
  const where: string[] = [];
  for (const { table, as } of from.slice(1)) where.push(as + '.' + r.pick(NUMBERS[table]) + ' = ' + r.pick(numbers));
  if (!r.below(3)) where.push(r.pick(numbers) + ' = ' + r.below(6));
  if (!r.below(4)) where.push(r.pick(numbers) + ' <> ' + r.pick(numbers));
  if (!r.below(6)) where.push(r.pick(numbers) + r.pick([' IS NULL', ' IS NOT NULL', ' IS ' + r.pick(numbers)]));
  if (texts.length && !r.below(3))
    where.push(r.pick(texts) + ' = ' + (r.below(2) ? r.pick(texts) : r.pick(["'p'", "'q'", "'3'"])));
  if (!r.below(40)) where.push(r.pick([...numbers, ...texts]) + ' = ' + r.pick(BLOBS));
  if (texts.length && !r.below(12)) where.push(r.pick(numbers) + ' = ' + r.pick(texts));
  if (!r.below(8))
    where.push(r.pick(numbers) + ' IN (SELECT b FROM c' + (r.below(2) ? ' WHERE a = ' + r.below(6) : '') + ')');
  const item = () => (r.below(20) ? r.pick([...numbers, ...texts]) : r.pick([...BLOBS, "'p'", 'NULL', '-7']));
  const what = r.below(3) ? (r.below(3) ? '' : 'DISTINCT ') + r.times(1 + r.below(3), item) : 'count(*)';
  return (
    recursive +
    'SELECT ' +
    what +
    ' FROM ' +
    from.map(f => f.table + ' ' + f.as).join(', ') +
    (where.length ? ' WHERE ' + where.join(' AND ') : '')
  );
}

/** SQLite's own answer, its plan after a trip through the IR, the improved plan, and that plan compiled. */
export function checkQuery(db: Database, r: Random, counts: Counts): void {
  const text = randomQuery(r);
  const want = twice(db.prepare(text));
  const graph = query(db, text);
  const reason = (e: Error) => e.message.replace(/operation \d+/, 'operation').replace(/%\d+/g, '%');
  let way = '';
  const same = (got: string) => {
    count(counts, way);
    if (got !== want) throw Error('gives\n' + got + '\nand not\n' + want);
  };
  count(counts, 'queries');
  count(counts, 'rows', want ? want.split('\n').length : 0);
  try {
    let lifted: Program;
    try {
      lifted = graph.get('lifted');
    } catch (e) {
      if (!(e instanceof Unread)) throw e;
      count(counts, 'not read: ' + reason(e));
      return;
    }
    way = 'sent back';
    same(twice(db.prepare(assemble(lifted))));
    way = 'sent back improved';
    same(twice(db.prepare(graph.get('bytecode'))));
    way = 'compiled';
    try {
      same(twice(prepareCompiled(db, graph.get('vdbe'), { bits: r.below(2) ? 0 : undefined })));
    } catch (e) {
      if (!(e instanceof NotCompiled) && !/cannot tell/.test((e as Error).message)) throw e;
      count(counts, 'not compiled: ' + (e instanceof NotCompiled ? reason(e) : 'an integer and an equal real'));
    }
  } catch (e) {
    throw Error(way + ': ' + (e as Error).message + '\n' + text, { cause: e });
  }
}
