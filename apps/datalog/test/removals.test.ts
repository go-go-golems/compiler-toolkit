// Removals in linear memory, by name. Random ones are in incremental.test.ts, beside those of the database.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { MidPlan } from '@go-go-golems/ctk-mid';
import { datalog } from '../src/index.ts';
import type { Batch } from '../src/index.ts';
import { open, withMid } from '../src/mid.ts';
import type { LinearDatabase, LinearOptions, LowerOptions } from '../src/mid.ts';
import { compile, message, text } from './directed.ts';
import { rememberedInMemory } from './heights.ts';
import { numbers } from './random.ts';
import { sorted } from './reference.ts';

const engines = ['mid', 'wasm'] as const;
const paths = 'path(X,Y) :- edge(X,Y). path(X,Z) :- path(X,Y), edge(Y,Z).', small = 'edge(a,c). edge(c,b). edge(b,c). edge(a,b). ' + paths;    // read from the last one, so path(a,b) is the lowest row
const from = (source: string, options: LowerOptions = { rows: 64, repairs: true }) => withMid(datalog.compiler(source), options);
const work = (db: LinearDatabase) => db.report.groups!.map(g => [String(g.predicates), g.mode, g.repair && [g.repair.matches, g.repair.searches, g.repair.out, g.repair.back]]);
const change = (db: LinearDatabase, name: string) => { const { added, removed } = db.changes(name); return [text(added), text(removed)]; };

test('two rows that hold each other: one comes back, then both go', () => {
  for (const engine of engines) {
    const g = from(small), db = open(g.get('mid'), { engine, repair: Infinity }), first = db.relation('path');
    assert.equal(text(first.rows()), 'ab ac bb bc cb cc');
    db.apply(b => b.remove('edge', 'a', 'b'));
    assert.deepEqual([change(db, 'edge'), change(db, 'path')], [['', 'ab'], ['', '']]);
    const [[, mode, [matches, , out, back]]] = work(db) as any;
    assert.deepEqual([mode, matches >= 1, out, back], ['repair', true, 1, 1]);
    const second = db.relation('path');
    db.apply(b => b.remove('edge', 'a', 'c'));
    assert.deepEqual(change(db, 'path'), ['', 'ab ac']);
    assert.deepEqual([first, second, db.relation('path')].map(s => [s.size, text(s.rows())]), [[6, 'ab ac bb bc cb cc'], [6, 'ab ac bb bc cb cc'], [4, 'bb bc cb cc']]);
    db.apply(b => b.insert('edge', 'a', 'b'));
    assert.deepEqual([change(db, 'path'), [...rememberedInMemory(db, g.get('program'))]], [['ab ac', ''], []]);
    db.apply(() => {});
    assert.deepEqual([work(db), change(db, 'path')], [[['path', 'none', undefined]], ['', '']]);
  }
});

test('a new row meets old ones that have come back in the same batch, and each match is found once', () => {
  for (const engine of engines) {
    // ab goes out and comes back behind the new path xy. Then the new f(v) has to find it among the old paths.
    const g = from(small + ' f(u). q(X,Y,Z) :- path(X,Y), f(Z).'), db = open(g.get('mid'), { engine, repair: Infinity });
    db.apply(b => b.remove('edge', 'a', 'b').insert('edge', 'x', 'y').insert('f', 'v'));
    assert.deepEqual([(work(db)[0][2] as number[]).slice(2), change(db, 'q')], [[1, 1], ['abv acv bbv bcv cbv ccv xyu xyv', '']]);
    assert.deepEqual([...rememberedInMemory(db, g.get('program'))], []);
    // p starts again, so that all its rows are copies. q has lost nothing and continues.
    const h = from('e(a,x). e(a,y). e(b,x). f(u). p(X) :- e(X,Y). q(X,Y) :- p(X), f(Y).'), again = open(h.get('mid'), { engine, repair: 0 });
    again.apply(b => b.remove('e', 'a', 'x').insert('e', 'd', 'x').insert('f', 'v'));
    assert.deepEqual([work(again).map(w => w[1]), change(again, 'q')], [['rebuild', 'insert'], ['av bv du dv', '']]);
    assert.deepEqual([...rememberedInMemory(again, h.get('program'))], []);
    // A new edge and an opened node give one match, wherever the negated goal stands.
    for (const body of ['not c(Y), w(X,Y,C)', 'w(X,Y,C), not c(Y)']) {
      const n = withMid(compile(`w(a,u,1). c(v). q(X,Y) :- ${body}.`), { rows: 16, repairs: true }), opened = open(n.get('mid'), { engine });
      opened.apply(b => b.remove('c', 'v').insert('w', 'a', 'v', 1n));
      assert.deepEqual([change(opened, 'q'), opened.past[0].matches, [...rememberedInMemory(opened, n.get('program'))]], [['av', ''], 2, []]);
    }
  }
});

test('the last edit of a fact counts, and facts that are not there can be removed', () => {
  for (const engine of engines) {
    const db = open(from(small).get('mid'), { engine });
    db.apply(b => b.remove('edge', 'a', 'b').insert('edge', 'a', 'b').insert('edge', 'x', 'y').remove('edge', 'x', 'y').remove('edge', 'never', 'there'));
    assert.deepEqual([change(db, 'edge'), change(db, 'path'), db.report.version, db.report.rows], [['', ''], ['', ''], 1, 10]);
    db.apply(b => b.insert('edge', 'c', 'd').remove('edge', 'b', 'c'));
    assert.deepEqual([change(db, 'edge'), change(db, 'path')], [['cd', 'bc'], ['ad cd', 'bb bc cc']]);
  }
});

test('better values without any loss: the rows that they replace have the fates of rows that go out', () => {
  const rules = 'm(X, min(C)) :- w(X, Y, C). p(X, C) :- m(X, C), f(X).';
  for (const engine of engines) {
    const g = withMid(compile('f(a). f(b). f(c). w(a, x, 5). w(b, x, 5). w(c, x, 5). ' + rules), { rows: 16, repairs: true }), db = open(g.get('mid'), { engine, repair: Infinity });
    db.apply(b => b.insert('w', 'a', 'y', 3n).insert('w', 'b', 'y', 3n));
    assert.deepEqual([change(db, 'm'), change(db, 'p')], [['a3 b3', 'a5 b5'], ['a3 b3', 'a5 b5']]);
    // The group is repaired, and nothing goes out: w(c, z, 5) still gives m(c, 5).
    db.apply(b => b.insert('w', 'c', 'z', 5n));
    db.apply(b => b.remove('w', 'c', 'x', 5n).insert('w', 'a', 'z', 1n).insert('w', 'b', 'z', 1n));
    assert.deepEqual([change(db, 'm'), change(db, 'p')], [['a1 b1', 'a3 b3'], ['a1 b1', 'a3 b3']]);
    assert.deepEqual([work(db)[0].slice(0, 2), [...rememberedInMemory(db, g.get('program'))]], [['m', 'repair'], []]);
    db.apply(b => b.remove('w', 'a', 'x', 5n));                      // a match is lost, but not one with the best value
    assert.deepEqual(work(db)[0], ['m', 'repair', [1, 0, 0, 0]]);
  }
});

test('a best value goes out, comes back with the same value, and is improved in the same batch', () => {
  const rules = 'm(X, min(C)) :- w(X, X, C). m(Y, min(C + W)) :- m(X, C), w(X, Y, W), f(Y). p(X, C) :- m(X, C).';
  const facts = 'f(t). f(u). f(v). f(x). f(y). f(z). w(s, s, 0). w(t, t, 10). w(s, u, 1). w(u, v, 1). w(v, t, 8). ';     // 10 again, from later rows
  for (const engine of engines) {
    const g = withMid(compile(facts + rules), { rows: 32, repairs: true }), db = open(g.get('mid'), { engine, repair: Infinity });
    db.apply(b => b.remove('w', 't', 't', 10n));
    assert.deepEqual([change(db, 'm'), work(db)[0][2]], [['', ''], [2, 2, 1, 1]]);
    db.apply(b => b.insert('w', 't', 't', 10n));                     // known: the row stays the one that came back
    const later = open(g.get('mid'), { engine, repair: Infinity });
    later.apply(b => b.remove('w', 't', 't', 10n).insert('w', 's', 'x', 1n).insert('w', 'x', 'y', 1n).insert('w', 'y', 'z', 1n).insert('w', 'z', 't', 2n));
    assert.deepEqual([change(later, 'm'), change(later, 'p')], [['t5 x1 y2 z3', 't10'], ['t5 x1 y2 z3', 't10']]);
    assert.deepEqual([...rememberedInMemory(later, g.get('program'))], []);
  }
});

test('a negated relation that gains or loses rows', () => {
  const rules = 'reach(X) :- edge(s, X), not shut(X). reach(Y) :- reach(X), edge(X, Y), not shut(Y). shut(X) :- closed(X). lonely(X) :- node(X), not reach(X).';
  const facts = 'node(a). node(b). node(c). edge(s, a). edge(a, b). edge(b, c). edge(c, b). edge(a, c). closed(z). ';
  for (const engine of engines) {
    const g = from(facts + rules), db = open(g.get('mid'), { engine, repair: Infinity });
    const step = (edit: (b: Batch) => void, reach: string[], lonely: string[]) => {
      db.apply(edit);
      assert.deepEqual([change(db, 'reach'), change(db, 'lonely'), [...rememberedInMemory(db, g.get('program'))]], [reach, lonely, []]);
    };
    step(b => b.insert('closed', 'b'), ['', 'b'], ['b', '']);
    step(b => b.insert('closed', 'c').remove('closed', 'b'), ['b', 'c'], ['c', 'b']);
    step(b => b.insert('closed', 'a'), ['', 'a b'], ['a b', '']);
    step(b => b.remove('closed', 'a').remove('closed', 'c'), ['a b c', ''], ['', 'a b c']);
    assert.deepEqual(work(db).map(w => w[1]), ['repair', 'insert', 'repair']);
    // An input that only loses rows takes nothing away from who negates it.
    const negating = open(from('node(a). node(b). closed(b). open(X) :- node(X), not closed(X).').get('mid'), { engine }).apply(b => b.remove('closed', 'b'));
    assert.deepEqual([change(negating, 'open'), work(negating)], [['b', ''], [['open', 'insert', undefined]]]);
  }
});

test('a repair gives up at the limit, and the result is the same', () => {
  const ring = Array.from({ length: 12 }, (_, i) => `edge(n${i}, n${(i + 1) % 12}).`).join(' ') + paths;
  for (const engine of engines) {
    const run = (options: LinearOptions) => { const db = open(from(ring, { rows: 256, repairs: true }).get('mid'), { engine, ...options }); db.apply(b => b.remove('edge', 'n3', 'n4')); return db; };
    const all = [run({ repair: Infinity }), run({}), run({ repair: 0 })];
    assert.deepEqual(all.map(db => work(db)[0][1]), ['repair', 'rebuild', 'rebuild']);
    assert.deepEqual(all.map(db => [db.relation('path').size, db.changes('path').removed.length, db.changes('path').added.length]), Array(3).fill([66, 78, 0]));
    const { searches, out, back } = all[1].report.groups![0].repair!;
    assert.deepEqual([searches > 5 && searches < 78, out, back, all[2].report.groups![0].repair], [true, 0, 0, undefined]);
  }
});

test('a repair can give up at any point, also while it puts rows back', () => {
  const next = numbers(5), node = () => 'n' + Math.floor(next() * 7), edges = Array.from({ length: 14 }, () => [node(), node()]), g = from(edges.map(e => `edge(${e}). `).join('') + paths);
  const run = (share: number) => {
    const db = open(g.get('mid'), { engine: 'mid', repair: share / 1024 }).apply(b => b.remove('edge', ...edges[2]).remove('edge', ...edges[5]).insert('edge', 'n1', 'n9'));
    assert.deepEqual([...rememberedInMemory(db, g.get('program'))], []);
    return { mode: work(db)[0][1], back: work(db)[0][2]![3], size: db.relation('path').size };
  };
  let low = 0, high = 4096;                                          // the smallest limit that is enough
  while (high - low > 1) { const share = (low + high) >> 1; if (run(share).mode === 'repair') high = share; else low = share; }
  const { back, size } = run(high);
  assert.ok(back);
  for (let share = low; share > low - 90; share -= 3) { const less = run(share); assert.deepEqual([less.mode, less.size], ['rebuild', size]); }
});

test('the first removal makes the larger module. A growth keeps it, and so does a failed batch', () => {
  let built = 0;
  const plan = { run() { built++; } } as unknown as MidPlan, source = 'w(a, b, 1). w(b, c, 1). w(a, c, 5). m(a, min(0)) :- f(a). m(Y, min(C + W)) :- m(X, C), w(X, Y, W). f(a).';
  const db = open(withMid(compile(source), { rows: 16 }).get('mid'), { engine: 'mid', plan });
  db.apply(b => b.insert('w', 'c', 'd', 1n));
  const { report } = db, old = db.relation('m');
  assert.deepEqual([built, report.groups, change(db, 'm')], [1, undefined, ['d3', '']]);
  // The first removal fails. The database is where it was, with the smaller module.
  const wrong = (b: Batch) => { b.remove('w', 'a', 'c', 5n).insert('w', 'a', 'e', 'x'); };
  assert.match(message(() => db.apply(wrong)), /needs integers/);
  assert.deepEqual([db.report === report, change(db, 'm'), text(db.relation('m').rows()), built], [true, ['d3', ''], 'a0 b1 c2 d3', 2]);
  db.apply(b => b.insert('w', 'd', 'e', 1n));
  assert.deepEqual([built, change(db, 'm'), db.report.groups], [2, ['e4', ''], undefined]);
  db.apply(b => b.remove('w', 'b', 'c', 1n));
  assert.deepEqual([built, change(db, 'm')], [3, ['c5 d6 e7', 'c2 d3 e4']]);
  assert.match(message(() => db.apply(wrong)), /needs integers/);
  assert.deepEqual([change(db, 'm'), built], [['c5 d6 e7', 'c2 d3 e4'], 3]);
  db.apply(b => b.insert('w', 'b', 'c', 1n));
  assert.deepEqual([built, change(db, 'm')], [3, ['c2 d3 e4', 'c5 d6 e7']]);
  db.apply(b => { for (let i = 0; i < 16; i++) b.insert('w', 'e', 'x' + i, 1n); });
  assert.deepEqual([built > 3, db.relation('m').size, !!db.report.groups, text(old.rows())], [true, 21, true, 'a0 b1 c2 d3']);
});

test('graphs with hundreds of rows in the queue', () => {
  const both = 'odd(X,Y) :- edge(X,Y). odd(X,Z) :- even(X,Y), edge(Y,Z). even(X,Z) :- odd(X,Y), edge(Y,Z).';
  let out = 0;
  for (const [k, rules] of [paths, 'path(X,Y) :- edge(X,Y). path(X,Z) :- path(X,Y), path(Y,Z).', both].entries()) {
    const next = numbers(k + 1), node = () => 'n' + Math.floor(next() * 24), edges = new Map(Array.from({ length: 40 }, () => [node(), node()] as const).map(e => [String(e), e]));
    const facts = () => [...edges.values()].map(e => `edge(${e}). `).join(''), names = k === 2 ? ['odd', 'even'] : ['path'];
    const g = from(facts() + rules, { rows: 4096, repairs: true }), db = open(g.get('mid'), { repair: Infinity });
    for (let i = 0; i < 12; i++) {
      const gone = [...edges.values()].filter(() => next() < .06), more = [node(), node()] as const;
      for (const e of gone) edges.delete(String(e));
      db.apply(b => { for (const e of gone) b.remove('edge', ...e); if (i % 2) b.insert('edge', ...more); });
      if (i % 2) edges.set(String(more), more);
      const fresh = datalog.open(from(facts() + rules).get('program'));
      for (const name of names) assert.deepEqual(sorted(db.relation(name).rows()), sorted(fresh.relation(name).rows()));
      out += db.report.groups![0].repair?.out ?? 0;
    }
    if (k !== 1) assert.deepEqual([...rememberedInMemory(db, g.get('program'))], []);
  }
  assert.ok(out > 1000, String(out));
});

test('an edge that comes and goes: dead rows are left behind, and the heights of two relations stay right', () => {
  const rules = 'odd(X,Y) :- edge(X,Y). odd(X,Z) :- even(X,Y), edge(Y,Z). even(X,Z) :- odd(X,Y), edge(Y,Z).', edges = 'edge(a,b). edge(b,c). edge(c,d). edge(d,a). edge(b,d). ';
  for (const engine of engines) {
    const g = from(edges + rules, { rows: 128, repairs: true }), db = open(g.get('mid'), { engine, repair: Infinity }), fresh = open(from('edge(a,b). edge(b,c). edge(c,d). edge(b,d). ' + rules).get('mid'), { engine });
    let restarts = 0;
    for (let i = 0; i < 30; i++) {
      db.apply(b => b.remove('edge', 'd', 'a'));
      assert.deepEqual([text(db.relation('odd').rows()), text(db.relation('even').rows())], [text(fresh.relation('odd').rows()), text(fresh.relation('even').rows())]);
      restarts += db.report.restarts;
      db.apply(b => b.insert('edge', 'd', 'a'));
      assert.deepEqual([db.relation('odd').size, db.relation('even').size, [...rememberedInMemory(db, g.get('program'))]], [16, 16, []]);
      restarts += db.report.restarts;
    }
    assert.ok(restarts >= 3 && db.report.relations.every(r => r.room === 128), `${restarts} restarts`);
  }
});

test('a repair counts each lost match once, also if two relations of a group have rows with the same numbers', () => {
  // A match of `s` and `p` was counted as lost twice, because the row of `p` had the number of the row of `s` that is gone.
  for (const [source, name, row, matches] of [
    ['e(d,d). up(a,c). up(c,d). q(Z) :- e(X,Z). s(Z) :- q(Z). s(Y) :- s(Z), p(Y,X). p(X,X) :- up(X,Y), s(Y).', 'up', ['a', 'c'], 4],
    ['e(c,b). e(c,c). e(b,c). f(a). g(a,c,a). g(b,a,a). n(Y,max(-2)) :- f(Z), g(Y,X,Z). q(X,Y) :- e(X,Y). q(Y,X) :- p(Y,I), q(X,Y). p(Z,I) :- n(Z,I). p(Y,0) :- q(X,Y).', 'e', ['c', 'b'], 11],
  ] as const) for (const engine of engines) {
    const g = from(source, { rows: 1024, repairs: true }), db = open(g.get('mid'), { engine, repair: Infinity });
    db.apply(b => b.remove(name, ...row));
    assert.deepEqual([db.past.at(-1)!.matches, [...rememberedInMemory(db, g.get('program'))]], [matches, []]);
  }
});
