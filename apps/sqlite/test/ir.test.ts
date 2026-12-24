// The IR by itself: rules lowered to it, run in JavaScript, checked, and written as bytecode. SQLite is not needed.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import type { BuilderOfIR } from '@go-go-golems/compiler-toolkit';
import { datalog } from '@go-go-golems/ctk-datalog';
import { anyKey, assemble, lines, listing, mainOf, metaOf, NotSql, rules, run, toSql, verify } from '../src/index.ts';
import type { vdbe } from '../src/index.ts';
import type { Access, Cursor, ListCursor, Row, SetCursor, TableCursor } from '../src/index.ts';
import { identity } from '../src/lower.ts';
import { loop, program, Random, randomRules } from './random.ts';

const REACH = 'reach(X, Y) :- link(X, Y). reach(X, Z) :- reach(X, Y), link(Y, Z).';
const LINK: Row[] = [
  ['a', 'b'],
  ['b', 'c'],
  ['c', 'a'],
  ['c', 'd'],
];
/** A table sorted by its columns, as WITHOUT ROWID with a primary key over all of them makes it. */
const clustered: Access = (table, _, arity) => ({ table, order: identity(arity), sorted: true });
const pairs = (rows: readonly Row[]) =>
  rows
    .map(r => r.map(String).join(''))
    .sort()
    .join(' ');
const TWELVE = 'aa ab ac ad ba bb bc bd ca cb cc cd';

test('the rules become three loops: over the table, over the agenda with a lookup, over the answer', () => {
  const g = rules({ access: clustered }, REACH);
  const f = mainOf(g.get('vdbe'));
  assert.deepEqual(
    lines(f)
      .map(l => l.text)
      .filter(l => /^  (rewind|seek|has|next)/.test(l))
      .map(l => l.trim().split(' ?')[0]),
    [
      'rewind link',
      'has reach[%0, %1]',
      'next link',
      'rewind agenda',
      'seek link[%4]',
      'has reach[%3, %5]',
      'next link',
      'next agenda',
      'rewind reach',
      'next reach',
    ],
  );
  assert.equal(pairs(run(g.get('vdbe'), { link: LINK })), TWELVE);
  assert.equal(pairs(run(g.get('kept'), { link: LINK })), TWELVE);
  assert.deepEqual(metaOf(f).columns, ['X', 'Y']);
  assert.ok(
    lines(f)
      .filter(l => l.text.includes('link'))
      .every(l => l.from === null || /^r[01]\./.test(l.from)),
  );
});

test('registers and addresses: the listings that the handout goes through line by line', () => {
  const program = rules({ access: clustered }, REACH).get('vdbe');
  const bytecode = listing(assemble(program));
  assert.equal(
    bytecode,
    `
   1  OpenEphemeral    0    2    0  key 2          reach
   2  OpenEphemeral    1    2    0                 agenda
   3  OpenDup          2    1    0                 agenda
   4  OpenRead         3    0    0  table link     link
   5  OpenRead         4    0    0  table link     link
   6  Rewind           3   11    0                 link
   7  Column           3    0    4                 link.0
   8  Column           3    1    5                 link.1
   9  NotFound         0   31    4  2              reach
  10  Next             3    7    0                 link
  11  Rewind           1   20    0                 agenda
  12  Column           1    0    1                 agenda.0
  13  Column           1    1    3                 agenda.1
  14  SeekGE           4   19    3  1              link
  15  IdxGT            4   19    3  1              link
  16  Column           4    1    2                 link.1
  17  NotFound         0   26    1  2              reach
  18  Next             4   15    0                 link
  19  Next             1   12    0                 agenda
  20  Rewind           0   25    0                 reach
  21  Column           0    0    6                 reach.0
  22  Column           0    1    7                 reach.1
  23  ResultRow        6    2    0
  24  Next             0   21    0                 reach
  25  Halt             0    0    0
  26  MakeRecord       1    2    8
  27  IdxInsert        0    8    1  2              reach
  28  NewRowid         2    9    0
  29  Insert           2    8    9                 agenda
  30  Goto             0   18    0
  31  MakeRecord       4    2   10
  32  IdxInsert        0   10    4  2              reach
  33  NewRowid         2   11    0
  34  Insert           2   10   11                 agenda
  35  Goto             0   10    0`.slice(1),
  );
  const handout = readFileSync(new URL('../docs/handout.md', import.meta.url), 'utf8');
  const loops = lines(mainOf(program))
    .map(l => l.text)
    .join('\n');
  for (const text of [bytecode, loops]) assert.ok(handout.includes('```\n' + text + '\n```'), text);
});

test('inspecting the stages runs nothing; another policy reuses what it does not change', () => {
  let asked = 0;
  const g = rules(
    {
      access: (...x) => {
        asked++;
        return clustered(...x);
      },
    },
    REACH,
  );
  assert.deepEqual(
    g
      .stages()
      .get('bytecode')
      .dependencies()
      .map(d => d.name),
    ['vdbe'],
  );
  assert.ok(g.stages().get('vdbe').help().summary);
  assert.ok(
    g
      .stages()
      .describe()
      .every(s => s.runs === 0),
  );
  g.get('bytecode');
  assert.ok(asked > 0);
  g.set('access', anyKey);
  assert.equal(pairs(run(g.get('vdbe'), { link: LINK })), TWELVE);
  assert.equal(g.runs('plans'), 1);
  assert.equal(g.runs('vdbe'), 2);
  if (false) {
    // @ts-expect-error a goal is named, not numbered
    g.set('goal', 1);
    // @ts-expect-error the IR of a function is not a program
    assemble(mainOf(g.get('vdbe')));
  }
});

test('random rules: the loops give what apps/datalog gives, by any way into the tables', () => {
  const r = new Random(11);
  for (let i = 0; i < 150; i++) {
    const { source, tables, derived, facts } = randomRules(r);
    const g = rules({ access: clustered }, source, s => {
      for (const [name, arity] of tables) s.input(name, arity);
    });
    const db = datalog.open(g.get('program'));
    db.apply(b => {
      for (const [name, rows] of Object.entries(facts)) for (const row of rows) b.insert(name, ...row);
    });
    for (const goal of derived) {
      const want = pairs(db.relation(goal).rows() as Row[]);
      g.set('goal', goal);
      for (const program of [g.get('vdbe'), g.get('kept')])
        assert.equal(pairs(run(program, facts as Record<string, Row[]>)), want, goal + ' of\n' + source);
    }
  }
});

test('negated goals and best values are refused, as bytecode and as SQL', () => {
  const only = 'apps/sqlite compiles positive rules only, and ';
  const refused = [
    ['p(X) :- link(X, Y), not closed(Y).', 'a rule for p negates closed'],
    ['p(X, min(C)) :- link(X, C).', 'p has the min of its last column'],
    // also where the answer itself is an ordinary relation
    ['p(X, max(C)) :- link(X, C). q(X) :- p(X, C).', 'p has the max of its last column'],
    ['p(X, sum(C)) :- link(X, C).', 'p has the sum of its last column'],
    ['p(X, count(C)) :- link(X, C).', 'p has the sum of its last column'],
  ] as const;
  for (const [source, why] of refused) {
    const g = rules({ access: clustered }, source);
    const goal = g.get('program').bound.rules.at(-1)!.head.predicate.name;
    assert.throws(() => g.get('vdbe'), { message: only + why });
    assert.throws(
      () => toSql(g.get('program'), { goal, columns: () => [] }),
      (e: Error) => e instanceof NotSql && e.message === only + why,
    );
  }
});

test('rules that this compiler has no answer for are refused with a reason', () => {
  const access = clustered;
  const fails = (source: string, why: RegExp, goal?: string) =>
    assert.throws(() => {
      const g = rules({ access }, source);
      if (goal) g.set('goal', goal);
      g.get('bytecode');
    }, why);
  fails('link(a, b). reach(X, Y) :- link(X, Y).', /facts belong in the database/);
  fails(REACH, /no rule for link/, 'link');
  fails('big(X) :- link(X, 9007199254740993).', /does not fit into 32 bits: 9007199254740993/);
  const g = rules({ access }, REACH).set('strategy', datalog.strategies.source);
  g.set(
    'strategy',
    datalog.strategy('delta last', c => (c.view === 'delta' ? -1 : 0)),
  );
  assert.throws(() => g.get('vdbe'), /use the strategy agendaFirst/);
});

type B = BuilderOfIR<typeof vdbe>;
const table: TableCursor = { id: 0, name: 't', kind: 'table', table: 't', order: [0, 1], sorted: true };
const set: SetCursor = { id: 1, name: 's', kind: 'set', order: [0, 1] };
const list: ListCursor = { id: 2, name: 'l', kind: 'list', order: [] };

test('the checker refuses programs that would make SQLite read what is not there', () => {
  function refuses(why: RegExp | null, body: (b: B) => void, open: readonly Cursor[] = [table, set, list]) {
    const m = program(['x'], open, body);
    if (why) assert.throws(() => verify(m), why);
    else verify(m);
  }
  refuses(null, b =>
    loop(b, table, () => {
      b.row(b.column({ on: table, at: 1 }));
    }),
  );
  refuses(/the cursor is on no row/, b => {
    b.row(b.column({ on: table, at: 0 }));
  });
  refuses(/the cursor is on no row/, b => {
    loop(b, table, () => {});
    b.row(b.column({ on: table, at: 0 }));
  });
  refuses(/the cursor is on no row/, b =>
    loop(b, list, () => {
      b.insert(b.record(), { on: list });
      b.row(b.column({ on: list, at: 0 }));
    }),
  );
  refuses(/the cursor is not open/, b => loop(b, table, () => {}), []);
  refuses(/the storage is not there yet/, () => {}, [{ ...list, id: 3, shares: list }, list]);
  refuses(/the row has 2 columns/, b =>
    loop(b, table, () => {
      b.row(b.column({ on: table, at: 2 }));
    }),
  );
  refuses(/a row of this set has 2 columns/, b => {
    b.insert(b.record(b.const({ value: 1n })), { on: set });
  });
  refuses(/only a record can be inserted/, b => {
    b.insert(b.const({ value: 1n }), { on: set });
  });
  refuses(/a table has no insert/, b => {
    b.insert(b.record(), { on: table });
  });
  refuses(/a result row needs 1 columns/, b => {
    b.row();
  });
  refuses(/two cursors have the same number/, () => {}, [table, { ...set, id: 0 }]);
  for (const [n, why] of [
    [0, /the key is empty/],
    [3, /the key is longer than the row/],
  ] as const)
    refuses(why, b => {
      const yes = b.block('yes');
      const key = identity(n).map(() => b.const({ value: 1n }));
      b.branch('has', key, [yes.to(), yes.to()], { on: set }).at(yes);
    });
  // SQLite only looks whether a row comes after the key, so a row before it would count as a match
  for (const [asked, why] of [
    [1n, null],
    [2n, /it asks for another key than the one the cursor was sent to/],
  ] as const)
    refuses(why, b => {
      const key = b.const({ value: 1n });
      const [some, found, end] = ['some', 'found', 'end'].map(name => b.block(name));
      b.branch('seek', [key], [some.to(), end.to()], { on: table }).at(some);
      b.branch('match', [asked === 1n ? key : b.const({ value: asked })], [found.to(), end.to()], { on: table });
      b.at(found).jump(end.to()).at(end);
    });
});

test('an insert goes where a failed search left the cursor, if that search is the only way to it', () => {
  // two questions, and the second one's `no` leads to the insert. With `other`, the first one's does too.
  const flags = (other: boolean) =>
    assemble(
      program([], [set], b => {
        const [one, two] = [1n, 2n].map(value => b.const({ value }));
        const second = b.block('second');
        const add = b.block('add');
        const end = b.block('end');
        b.branch('has', [two, two], [second.to(), (other ? add : second).to()], { on: set }).at(second);
        b.branch('has', [one, two], [end.to(), add.to()], { on: set }).at(add);
        b.insert(b.record(one, two), { on: set });
        b.jump(end.to()).at(end);
      }),
    )
      .ops.filter(o => o.op === 'IdxInsert')
      .map(o => o.p5);
  assert.deepEqual(flags(false), [0x10]); // OPFLAG_USESEEKRESULT
  assert.deepEqual(flags(true), [0]);
});
