import assert from 'node:assert/strict';
import { test } from 'node:test';
import { datalog } from '../src/index.ts';
import type { Batch, Database, Row } from '../src/index.ts';
import { tupleKey } from '../src/relation.ts';
import { numbers, random } from './random.ts';

const linear = 'path(X,Y) :- edge(X,Y). path(X,Z) :- path(X,Y), edge(Y,Z).';
const nonlinear = 'path(X,Y) :- edge(X,Y). path(X,Z) :- path(X,Y), path(Y,Z).';
const chain = 'edge(a,b). edge(b,c). edge(c,d).';
const pairs = (rows: readonly Row[]) => rows.map(r => r.join('')).sort();
const paths = (db: Database) => pairs(db.relation('path').rows());

test('initial and terminal rounds probe each path once, then extend the completed fixed point', () => {
  const db = datalog.open(datalog.compiler(chain + linear).get('program'));
  assert.deepEqual(paths(db), ['ab', 'ac', 'ad', 'bc', 'bd', 'cd']);
  const [initial] = db.report.components;
  assert.equal(initial.probes, 6);
  assert.equal(initial.rounds, 3);
  assert.equal(initial.indexBuilds, 1);
  assert.equal(db.report.rows, 9);
  db.apply(b => b.insert('edge', 'd', 'e'));
  assert.deepEqual(pairs(db.changes('path').added), ['ae','be','ce','de']);
  assert.equal(db.report.components[0].mode, 'insert');
  assert.equal(db.report.components[0].novel, 4);
  assert.equal(db.report.rows, 14);
  db.apply(b => b.insert('edge', 'e', 'a'));
  assert.equal(db.relation('path').size, 25);
  db.apply(b => b.remove('edge', 'e', 'a').remove('edge', 'd', 'e'));
  assert.equal(db.changes('path').removed.length, 19);
  assert.equal(db.report.components[0].mode, 'rebuild');
  assert.equal(db.report.rows, 9);
  assert.equal(db.report.peakLiveRows, 34);
});

test('mixed changes preserve alternative witnesses and propagate only net differences', () => {
  const db = datalog.open(datalog.compiler(`
    edge(a,b). edge(a,c). edge(b,d). edge(c,d).
    two(X,Z) :- edge(X,Y), edge(Y,Z).
    three(X,Z) :- two(X,Y), edge(Y,Z).
    from(X) :- two(X,d).
    side(x). unrelated(A) :- side(A).
  `).get('program'));
  db.apply(b => b.remove('edge','a','b'));
  assert.deepEqual(db.changes('two'), { added: [], removed: [] });
  assert.deepEqual(db.report.components.map(c => c.predicates[0]), ['two','three']);
  db.apply(b => b.remove('edge','a','c').insert('edge','f','c'));
  assert.deepEqual(db.changes('two'), { added: [['f','d']], removed: [['a','d']] });
  assert.deepEqual(db.changes('from'), { added: [['f']], removed: [['a']] });
  assert.ok(db.report.components.every(c => c.mode === 'rebuild'));
});

test('a mutually recursive component loses all support together', () => {
  const db = datalog.open(datalog.compiler(`
    a(X) :- start(X). a(X) :- b(X). b(X) :- a(X). b(X) :- other(X).
    both(X) :- b(X), a(X).
  `).get('program'));
  db.apply(b => b.insert('start','red').insert('other','blue'));
  assert.equal(db.relation('both').size, 2);
  db.apply(b => b.remove('start','red'));
  assert.deepEqual(db.changes('both').removed, [['red']]);
  db.apply(b => b.remove('other','blue'));
  assert.equal(db.report.rows, 0);
});

test('external occurrences partition simultaneous inserts within a self join', () => {
  const g = datalog.compiler('two(X,Z) :- edge(X,Y),edge(Y,Z).');
  const db = datalog.open(g.get('program'));
  db.apply(b => b.insert('edge','a','b').insert('edge','b','c').insert('edge','c','d'));
  assert.equal(db.report.components[0].attempts, 2);
  db.apply(b => b.insert('edge','d','a'));
  assert.equal(db.report.components[0].attempts, 2);
  assert.deepEqual(pairs(db.changes('two').added), ['ca','db']);
});

test('cross-component propagation respects both inserted and removed external rows', () => {
  const source = 'path(X,Y) :- edge(X,Y). path(X,Z) :- path(X,Y), link(Y,Z). link(X,Y) :- next(X,Y).';
  const db = datalog.open(datalog.compiler(source).get('program'));
  db.apply(b => b.insert('edge','a','b').insert('next','b','c').insert('next','c','d'));
  assert.deepEqual(paths(db), ['ab','ac','ad']);
  db.apply(b => b.insert('next','d','e'));
  assert.deepEqual(pairs(db.changes('path').added), ['ae']);
  db.apply(b => b.remove('next','b','c').insert('edge','f','c'));
  assert.deepEqual(paths(db), ['ab','fc','fd','fe']);
});

test('batches normalize writes in order, keep snapshots and reject invalid transactions', () => {
  const program = datalog.compiler(chain + linear).get('program');
  const db = datalog.open(program), sibling = datalog.open(program);
  const old = db.relation('path');
  let escaped!: Batch;
  db.apply(b => {
    escaped = b;
    b.insert('edge','a','b').insert('edge','x','y').remove('edge','x','y')
      .remove('edge','a','b').insert('edge','a','b');
    assert.equal(db.report.version, 0);
  });
  assert.deepEqual(db.report.components, []);
  assert.deepEqual(db.changes('edge'), { added: [], removed: [] });
  assert.throws(() => escaped.insert('edge','a','b'), /closed/);
  assert.throws(() => db.apply(b => b.remove('edge','a','b').insert('path','x','y')), /derived/);
  assert.throws(() => db.apply(b => b.insert('edge','a')), /arity/);
  assert.throws(() => db.apply(() => db.apply(() => {})), /nested/);
  assert.equal(db.report.version, 1);
  assert.deepEqual(paths(db), paths(sibling));
  db.apply(b => b.use(batch => batch.insert('edge','d','a')));
  assert.equal(db.relation('path').size, 16);
  assert.equal(sibling.relation('path').size, 6);
  assert.equal(old.size, 6);
  assert.ok(Object.isFrozen(old.rows()[0]));
});

// An independent queue search starts at the first edge, so a self pair
// requires a nonempty path. Enumerate every subset of all nine directed edges.
function reachable(nodes: string[], edges: Set<string>) {
  const result: string[] = [];
  for (const x of nodes) {
    const seen = new Set(nodes.filter(y => edges.has(x + y)));
    for (const y of seen) for (const z of nodes) if (edges.has(y + z)) seen.add(z);
    for (const y of seen) result.push(x + y);
  }
  return result.sort();
}
for (const [name, rules] of [['linear',linear], ['nonlinear',nonlinear]]) {
  test(name + ' recursion agrees with BFS and fresh databases for every three-vertex graph', () => {
    const nodes = ['a','b','c'], pairs = nodes.flatMap(x => nodes.map(y => x + y));
    const g = datalog.compiler(rules);
    const programs = [g.get('program'), g.set('strategy',
      datalog.strategy('reverse', c => c.atom.occurrence)).get('program')];
    const databases = programs.map(datalog.open);
    let previous = new Set<string>();
    for (let i = 0; i < 2 ** pairs.length; i++) {
      const edges = new Set(pairs.filter((_, bit) => i & (1 << bit)));
      const expected = reachable(nodes, edges);
      for (const db of databases) {
        db.apply(b => {
          for (const [x,y] of previous) if (!edges.has(x+y)) b.remove('edge',x,y);
          for (const [x,y] of edges) if (!previous.has(x+y)) b.insert('edge',x,y);
        });
        assert.deepEqual(paths(db), expected);
      }
      const fresh = datalog.open(programs[0]).apply(b => {
        for (const [x,y] of edges) b.insert('edge',x,y);
      });
      assert.deepEqual(paths(fresh), expected);
      previous = edges;
    }
  });
}

test('one edge more in a graph with 105,376 paths visits a few hundred rows', () => {
  const next = numbers(1), node = () => 'n' + Math.floor(next() * 400), edges = new Set<string>();
  while (edges.size < 815) { const a = node(), b = node(); if (a !== b) edges.add(a + ',' + b); }
  const [facts, later] = [[...edges].slice(0, 800), [...edges].slice(800)];
  const db = datalog.open(datalog.compiler(facts.map(e => `edge(${e}).`).join('\n') + linear).get('program'));
  assert.equal(db.relation('path').size, 105376);
  const visited = later.map(e => db.apply(b => b.insert('edge', ...e.split(','))).report.components[0].visited).sort((a, b) => a - b);
  assert.ok(visited[7] <= 500, `median of ${visited}`);
});

test('random programs and batches: every strategy maintains the rows and changes of new databases', () => {
  const r = random(23), sorted = (rows: readonly Row[]) => rows.map(tupleKey).sort();
  for (let i = 0; i < 150; i++) {
    const { source, constants } = r.program(), g = datalog.compiler(source, s => s.input('e', 2).input('f', 1).input('g', 3));
    const names = g.get('bound').predicates.map(p => p.name), facts = g.get('bound').facts;
    const open = Object.values(datalog.strategies).map(s => datalog.open(g.set('strategy', s).get('program')));
    const rules = datalog.compiler(source.split('\n').filter(l => l.includes(':-')).join('\n'), s => s.input('e', 2).input('f', 1).input('g', 3)).get('program');
    const now = new Map(facts.map(f => [f.predicate.name + tupleKey(f.row), { name: f.predicate.name, row: f.row }]));
    let before = new Map(names.map(n => [n, sorted(open[0].relation(n).rows())]));
    for (let k = 0; k < 4; k++) {
      const known = [...now.values()], edits = [
        ...r.batch(constants).map(e => ({ ...e, present: true })),
        ...(k % 2 && known.length ? r.list(r.int(3), () => ({ ...r.pick(known), present: false })) : []),
      ];
      for (const { name, row, present } of edits) if (present) now.set(name + tupleKey(row), { name, row }); else now.delete(name + tupleKey(row));
      const fresh = datalog.open(rules).apply(b => { for (const { name, row } of now.values()) b.insert(name, ...row); });
      const after = new Map(names.map(n => [n, sorted(fresh.relation(n).rows())]));
      for (const db of open) {
        db.apply(b => { for (const { name, row, present } of edits) b[present ? 'insert' : 'remove'](name, ...row); });
        for (const n of names) {
          const [old, rows] = [before.get(n)!, after.get(n)!], { added, removed } = db.changes(n);
          assert.deepEqual([sorted(db.relation(n).rows()), sorted(added), sorted(removed)],
            [rows, rows.filter(x => !old.includes(x)), old.filter(x => !rows.includes(x))], n + '\n' + source);
        }
      }
      before = after;
    }
  }
});
