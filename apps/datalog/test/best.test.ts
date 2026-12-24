import assert from 'node:assert/strict';
import { test } from 'node:test';
import { datalog } from '../src/index.ts';
import type { Database, Value } from '../src/index.ts';
import { Constants, LEAST, MOST } from '../src/constants.ts';
import { open, withMid } from '../src/mid.ts';
import type { LinearDatabase } from '../src/mid.ts';
import { compile, databases, message, text } from './directed.ts';
import { endless, lines, origins, shortest } from './endless.ts';
import { random } from './random.ts';
import { attempts, matches } from './updates.ts';

test('min and max keep the last column of a head, and take integers', () => {
  const p = 'p(X, min(C)) :- w(X, Y, C). ', refused: [string, string][] = [
    ['p(min(C), X) :- w(X, Y, C).', 'min(…) must be the last column at offset 10'],
    ['p(X) :- w(X, Y, min(C)).', 'min(…) belongs in the head of a rule at offset 19'],
    ['p(a, max(1)).', 'a fact has no max(…) at offset 12'],
    [p + 'p(X, C) :- w(X, Y, C).', 'the rules of p disagree about its last column: min(…) and a plain column'],
    [p + 'p(X, max(C)) :- w(X, Y, C).', 'the rules of p disagree about its last column: min(…) and max(…)'],
    [p + 'q(X) :- p(X).', 'inconsistent arity for p'],
    ['p(X, min(none)) :- f(X).', 'p: min needs integers, and none is none'],
    ['p(X, max(C + "1")) :- w(X, Y, C).', 'p: max needs integers, and "1" is none'],
    ['p(X, min(C + D)) :- w(X, Y, C).', 'unbound head variable D'],
  ];
  for (const [source, message] of refused) assert.throws(() => compile(source).get('program'), { message }, source);
  const sum = (head: string) => { const { sum, variables } = compile(`p(X, ${head}) :- w(X, Y, C).`).get('bound').rules[0]; return sum!.of.map(x => typeof x === 'number' ? variables[x] : x); };
  assert.deepEqual([sum('min(C)'), sum('max(C + C)'), sum('min(C+1)'), sum('min(C + -1)'), sum('min(-1 + C + 2)'), sum('min(7)')], [['C'], ['C', 'C'], ['C', 1n], ['C', -1n], [-1n, 'C', 2n], [7n]]);
  // `min` and `max` are words of the language only before a parenthesis in a head
  assert.deepEqual(compile('min(a). max(min) :- min(X).').get('bound').predicates.map(p => [p.name, p.aggregate]), [['c', undefined], ['f', undefined], ['w', undefined], ['min', undefined], ['max', undefined]]);
  assert.deepEqual(compile('p(max(C)) :- w(X, Y, C).').get('bound').predicates.at(-1), { id: 3, name: 'p', arity: 1, input: false, aggregate: 'max' });
});

test('while a best value can still change, a rule may only add to it, for the same kind of best value', () => {
  const p = 'p(X, min(C)) :- w(X, Y, C). ', refused: [string, string][] = [
    [p + 'p(X, min(C)) :- p(X, 3), w(X, Y, C).', 'a rule of p asks for one exact value, while the min of p can still change'],
    [p + 'p(Y, min(C)) :- p(X, C), w(X, Y, C).', 'a rule of p uses the value to find other rows, while the min of p can still change'],
    [p + 'p(X, min(D)) :- p(C, C), w(X, Y, D).', 'a rule of p uses the value to find other rows, while the min of p can still change'],
    [p + 'q(C) :- p(X, C). p(X, min(C)) :- q(X), w(X, Y, C).', 'a rule of q keeps the value, while the min of p can still change'],
    [p + 'p(X, min(C)) :- q(X, C). q(X, max(C)) :- p(X, C).', 'a rule of p takes the min of the value, while the max of q can still change'],
    ['p(X, min(D)) :- w(X, Y, D), not p(X, D).', 'p depends on its own negation, through not p'],
  ];
  for (const [source, message] of refused) assert.throws(() => compile(source).get('program'), { message }, source);
  const improves = (source: string) => compile(source).get('components').find(c => c.predicates.some(q => q.name === 'p'))!.improves;
  const accepted: [string, boolean][] = [
    [p, false],
    ['p(X, min(C + 1)) :- w(X, Y, C).', false],                      // adds, but not to its own group
    [p + 'p(Y, min(D)) :- p(X, D), w(X, Y, C).', false],             // the smallest that can be reached
    [p + 'p(Y, min(D + C)) :- p(X, D), w(X, Y, C).', true],
    [p + 'p(Y, min(C + 1)) :- p(X, D), w(X, Y, C).', false],         // whatever the value is
    [p + 'p(X, min(D + 1)) :- q(X, D). q(X, min(D)) :- p(X, D).', true],
    // when p is finished, everything is allowed
    [p + 'a(X) :- p(X, 3). b(Y) :- p(X, C), w(C, Y, C). d(C) :- p(X, C). e(X, max(C)) :- p(X, C). g(X) :- w(X, Y, C), not p(X, C).', false],
  ];
  for (const [source, want] of accepted) assert.equal(improves(source), want, source);
});

test('a plan names the goals whose value goes into the best value of the same group', () => {
  const [{ variants }] = compile('p(X, min(C)) :- w(X, Y, C). p(X, min(C + D)) :- p(X, C), p(Y, D), p(Y, E), w(X, Y, 1).').get('plans');
  assert.deepEqual(variants.map(v => [v.phase, v.pivot?.occurrence, v.passes.map(a => a.occurrence)]), [
    ['seed', undefined, []], ['insert', 0, []],
    ['round', 0, [0]], ['round', 1, [1]], ['round', 2, [0, 1]], ['insert', 3, []],
  ]);
});

test('words: odd ones for the integers that fit, in their order, and even ones for everything else', () => {
  const values = [LEAST, -2n, -1n, 0n, 1n, MOST], constants = new Constants(), words = values.map(v => constants.word(v));
  assert.deepEqual(words, [-(2 ** 31) + 1, -3, -1, 1, 3, 2 ** 31 - 1]);
  assert.deepEqual(constants.values(), []);
  const others = [LEAST - 1n, MOST + 1n, 'a', { text: 'a' }, { text: '1' }, 2n ** 64n], more = others.map(v => constants.word(v));
  assert.deepEqual([more, constants.values()], [[0, 2, 4, 6, 8, 10], others]);
  assert.deepEqual([...words, ...more].map(w => constants.value(w)), [...values, ...others]);
  assert.deepEqual(others.map(v => new Constants(constants.values()).word(v)), more);
});

const distances = `f(a). f(b). f(c). f(d). f(e). w(a,b,7). w(a,c,1). w(c,b,2). w(b,d,1).
dist(a, min(0)) :- f(a). dist(Y, min(C + W)) :- dist(X, C), w(X, Y, W). reach(X) :- dist(X, C). alone(X) :- f(X), not reach(X).`;
type W = readonly [Value, Value, Value];
const insert = (db: Database | LinearDatabase, ...rows: W[]) => db.apply(b => { for (const row of rows) b.insert('w', ...row); });
const said = (db: Database | LinearDatabase) => ['dist', 'reach', 'alone'].map(n => { const { added, removed } = db.changes(n); return `${text(added)}-${text(removed)}`; });

test('distances: a better one takes the place of another, and what does not depend on it stays', () => {
  const batches: [W[], string[], string[]][] = [
    [[['a', 'd', 1n]], ['d1-d4', '-', '-'], ['dist insert 1/1', 'reach repair 1/0']],
    [[['d', 'e', 3n]], ['e4-', 'e-', '-e'], ['dist insert 1/1', 'reach insert 1/1', 'alone rebuild 0/0']],
    [[['a', 'b', 2n], ['c', 'd', -1n]], ['b2 d0 e3-b3 d1 e4', '-', '-'], ['dist insert 4/3', 'reach rebuild 5/5']],
  ];
  const all = databases(distances), [db] = all, versions = ['a0 b3 c1 d4', 'a0 b3 c1 d1', 'a0 b3 c1 d1 e4', 'a0 b2 c1 d0 e3'];
  const old = all.map(d => [d.relation('dist')]), work = () => db.report.components.map(c => `${c.predicates} ${c.mode} ${c.attempts}/${c.novel}`);
  assert.deepEqual(work(), ['dist initial 6/6', 'reach initial 4/4', 'alone initial 1/1']);
  // b 7 and d 8 were found, and replaced in the same version. Nobody hears of them.
  for (const d of all) assert.deepEqual(said(d), ['a0 b3 c1 d4-', 'a b c d-', 'e-']);
  for (const [rows, changes, components] of batches) {
    all.forEach((d, k) => { insert(d, ...rows); assert.deepEqual(said(d), changes); old[k].push(d.relation('dist')); });
    assert.deepEqual(work(), components);
  }
  for (const snapshots of old) assert.deepEqual(snapshots.map(s => [s.size, text(s.rows())]), versions.map(v => [v.split(' ').length, v]));
  const g = withMid(compile(distances), { rows: 16 }), count = matches(g.get('mid')), edit = (row: W) => ({ name: 'w', row });
  assert.deepEqual([g.get('bound').facts.map(f => ({ name: f.predicate.name, row: f.row })), ...batches.map(b => b[0].map(edit))].map(count), [11, 5, 2, 9]);
});

test('a better value of a key that is new, one that is not, and one of a relation that starts again', () => {
  // `low` starts again when `c` grows. Its best value gets worse, better, or stays.
  for (const db of databases('low(X, min(V)) :- w(X, Y, V), not c(Y). high(X, max(V)) :- low(X, V). sum(max(V + W)) :- low(X, V), low(Y, W).')) {
    const state = () => ['low', 'high', 'sum'].map(n => { const { added, removed } = db.changes(n); return `${text(db.relation(n).rows())}|${text(added)}|${text(removed)}`; });
    insert(db, ['a', 'x', 3n], ['a', 'y', 5n], ['b', 'x', 4n]);
    assert.deepEqual(state(), ['a3 b4|a3 b4|', 'a3 b4|a3 b4|', '8|8|']);
    db.apply(b => b.insert('c', 'z').insert('w', 'b', 'y', 4n));      // the same value once more, and `low` starts again
    assert.deepEqual(state(), ['a3 b4||', 'a3 b4||', '8||']);
    db.apply(b => b.insert('c', 'x').insert('w', 'c', 'y', 9n));      // worse, the same from another row, and a new key
    assert.deepEqual(state(), ['a5 b4 c9|a5 c9|a3', 'a5 b4 c9|a5 c9|a3', '18|18|8']);
    insert(db, ['a', 'u', 1n]);
    assert.deepEqual(state(), ['a1 b4 c9|a1|a5', 'a1 b4 c9|a1|a5', '18||']);
    db.apply(b => b.insert('c', 'y'));
    assert.deepEqual(state(), ['a1||b4 c9', 'a1||b4 c9', '2|2|18']);
  }
});

test('one best value of all, without a key: a better one, a new start, more rows than there is room', () => {
  for (const db of databases('least(min(V)) :- w(X, Y, V), not c(X). half(min(V + W)) :- least(V), w(X, X, W). half(min(V + 1)) :- half(V), c(q). same(X) :- w(X, Y, V), not least(V).', 1)) {
    const state = () => ['least', 'half', 'same'].map(n => text(db.relation(n).rows()));
    assert.deepEqual(state(), ['', '', '']);
    insert(db, ['a', 'b', 5n], ['b', 'b', 7n]);
    assert.deepEqual(state(), ['5', '12', 'b']);
    insert(db, ['b', 'b', 3n], ['d', 'd', 4n]);
    assert.deepEqual([state(), text(db.changes('least').removed)], [['3', '6', 'a b d'], '5']);
    db.apply(b => b.insert('c', 'b'));
    assert.deepEqual([state(), text(db.changes('least').added), text(db.changes('least').removed)], [['4', '7', 'a b'], '4', '3']);
  }
  const rules = 'p(min(C)) :- w(X, Y, C). p(min(C + -1)) :- p(C), f(X).';
  for (const db of databases(rules)) {
    insert(db, ['a', 'b', 5n]);
    assert.equal(message(() => db.apply(b => b.insert('f', 'a'))), 'the min improves without end, each time around p -> p');
    assert.deepEqual([db.report.version, text(db.relation('p').rows())], [1, '5']);
  }
});

test('a negated goal on a best relation asks for exactly the row', () => {
  for (const db of databases('best(X, min(V)) :- w(X, Y, V). other(X, V) :- w(X, Y, V), not best(X, V). none(X) :- f(X), not best(X, 3).')) {
    db.apply(b => b.insert('w', 'b', 'c', 3n).insert('w', 'b', 'd', 5n).insert('w', 'a', 'd', 2n).insert('f', 'a').insert('f', 'b'));
    assert.deepEqual([text(db.relation('other').rows()), text(db.relation('none').rows())], ['b5', 'a']);
    insert(db, ['b', 'a', 2n]);
    assert.deepEqual([text(db.relation('other').rows()), text(db.relation('none').rows())], ['b3 b5', 'a b']);
  }
});

test('a batch in which a rule fails changes nothing, and the next one is right', () => {
  const M = MOST, word = 'too large for linear memory, which computes with integers from -1073741824 to 1073741823';
  const cases: [W[], string, string?][] = [
    [[['b', 'c', 'x']], 'dist: min needs integers, and x is none'],
    [[['b', 'c', { text: 'x' }]], 'dist: min needs integers, and "x" is none'],
    [[['b', 'c', 1n], ['c', 'b', -2n]], 'the min improves without end, each time around dist(c) -> dist(b) -> dist(c)', 'the min improves without end, each time around dist(b) -> dist(c) -> dist(b)'],
    [[['b', 'c', M + 1n]], 'accepted', `dist: 1073741824 is ${word}`],
    [[['b', 'c', M]], 'accepted', `dist: a sum is ${word}`],
  ];
  const names = ['dist', 'reach', 'alone', 'w'];
  // `alone` starts again in each of these batches, after the failure or before it.
  for (const source of [distances.replace(/w\(\w,\w,\d\)\. ?/g, ''), 'alone(X) :- f(X), not c(X). dist(a, min(0)) :- alone(a). dist(Y, min(C + W)) :- dist(X, C), w(X, Y, W), alone(X). reach(X) :- dist(X, C). f(a). f(b). f(c). f(d).'])
    for (const [rows, ...expected] of cases) databases(source, 8).forEach((db, k) => {
      insert(db, ['a', 'b', 1n]);
      const state = () => names.map(n => [db.relation(n).rows(), db.changes(n).added, db.changes(n).removed].map(text)), before = state(), old = names.map(n => db.relation(n));
      const why = message(() => db.apply(b => { b.insert('c', 'd'); for (const row of rows) b.insert('w', ...row); })), want = expected[k ? 1 : 0] ?? expected[0];
      if (/around/.test(want)) assert.ok(expected.includes(why), why); else assert.equal(why, want);
      if (why === 'accepted') return;
      assert.deepEqual([db.report.version, state()], [1, before]);
      db.apply(b => b.insert('c', 'd').insert('w', 'b', 'c', 4n));
      assert.deepEqual([db.report.version, text(db.relation('dist').rows()), text(db.changes('dist').added)], [2, 'a0 b1 c5', 'c5']);
      assert.deepEqual(old.map((s, i) => text(s.rows()) === before[i][0]), names.map(() => true));
    });
});

test('a sum is computed when all goals hold, so a value that a negated goal excludes may be anything', () => {
  for (const db of databases('p(X, min(C + 1)) :- not c(Y), w(X, Y, C). w(a,b,none). w(a,d,1). c(b).')) {
    assert.equal(text(db.relation('p').rows()), 'a2');
    assert.equal(message(() => db.apply(b => b.insert('w', 'a', 'a', 'none'))), 'p: min needs integers, and none is none');
  }
});

test('two goals on a best relation of the same group: a row that a better one has just replaced is not matched again', () => {
  const r = random(3), facts = r.list(24, () => ({ name: 'w', row: [r.int(8), r.int(8), r.int(20)].map(BigInt) }));
  for (const strategy of Object.values(datalog.strategies)) {
    const g = withMid(compile('m(X, Y, min(C)) :- w(X, Y, C). m(X, Z, min(C + D)) :- m(X, Y, C), m(Y, Z, D).'), { rows: 512 }).set('strategy', strategy);
    const db = datalog.open(g.get('program')), count = matches(g.get('mid'));
    count([]);
    db.apply(b => { for (const { name, row } of facts) b.insert(name, ...row); });
    assert.equal(count(facts), attempts(db), strategy.name);
  }
});

test('sums in linear memory: from the least to the greatest integer, and no further. Others are names', () => {
  const L = LEAST, M = MOST;
  for (const [k, db] of databases('p(X, min(C + D)) :- w(X, C, D). q(X, max(C + D + 0)) :- w(X, C, D).').entries()) {
    insert(db, ['a', M, 0n], ['b', -M, -1n], ['c', M, L], ['d', L, M]);
    for (const p of ['p', 'q']) assert.equal(text(db.relation(p).rows()), `a${M} b${L} c-1 d-1`);
    for (const row of [[M, 1n], [L, -1n], [M, M], [L, L], [M + 1n, 0n], [L - 1n, 0n], [M + 1n, -1n]] as const)
      assert.match(message(() => insert(db, ['e', ...row])), k ? /too large/ : /accepted/);
  }
  for (const db of databases('id(5000000000). id(5000000001). other(5000000000) :- id(5000000000). p(X) :- id(X), not other(X).')) assert.equal(text(db.relation('p').rows()), '5000000001');
  assert.equal(message(() => withMid(compile('p(X, min(C + 5000000000)) :- w(X, Y, C).')).get('mid')), 'p: 5000000000 is too large for linear memory, which computes with integers from -1073741824 to 1073741823');
});

test('values that improve without end are an error, with the circle, and long lines are not', () => {
  const start = 's(a,0). m(X, min(C)) :- s(X, C). n(X, min(C)) :- s(X, C). ', letters = 'abcdefghij';
  const cases: [string, RegExp][] = [
    ['m(X, max(C)) :- w(X, Y, C). m(Y, max(C + W)) :- m(X, C), w(X, Y, W). w(a,b,1). w(b,a,0).', /^the max improves without end, each time around m\([ab]\) -> m\([ab]\) -> m\([ab]\)$/],
    // Each has a goal whose value is ignored. Then the other goal passes its value on, new or not.
    [start + 'm(X, min(V + -1)) :- m(X, W), n(X, V). n(X, min(V + -1)) :- n(X, W), m(X, V).', /each time around [mn]\(a\) -> [mn]\(a\) -> [mn]\(a\)$/],
    [start + 'k(X, min(C)) :- s(X, C). k(X, min(5)) :- m(X, C). m(X, min(S + V + -1)) :- m(X, W), k(X, S), n(X, V). n(X, min(S + V + -1)) :- n(X, W), k(X, S), m(X, V).', /without end/],
    ['m("a b", max(1)) :- f(a). f(a). m(X, max(C + 1)) :- m(X, C).', /around m\("a b"\) -> m\("a b"\)$/],
    // a long circle is shortened
    [`m(a, min(0)) :- f(a). f(a). m(Y, min(C + W)) :- m(X, C), w(X, Y, W). ${[...letters].map((x, i) => `w(${x},${letters[(i + 1) % 10]},-1).`).join(' ')}`, /around (m\(.\) -> ){7}… 3 more -> m\(.\)$/],
  ];
  for (const [source, want] of cases) {
    const g = withMid(compile(source), { rows: 4096 });
    for (const make of [() => datalog.open(g.get('program')), () => open(g.get('mid')), () => open(g.get('mid'), { engine: 'mid' })]) assert.match(message(make), want, `${make} ${source}`);
  }
  // 1,000 rounds and more, each with a better value
  const line = Array.from({ length: 1000 }, (_, i) => `w(${i},${i + 1},-1).`).join(' ');
  for (const db of databases(`m(0, min(0)) :- f(a). f(a). m(Y, min(C + W)) :- m(X, C), w(X, Y, W). ${line}`, 1024)) assert.ok(db.relation('m').rows().some(r => r[0] === 1000n && r[1] === -1000n));
});

test('an update with many rounds: linear memory pauses in the group that improves, and goes on where it stopped', () => {
  // `ok` starts again in the same batch, and finds the same row. It must not do so after each pause.
  const line = Array.from({ length: 200 }, (_, i) => `w(${i},${i + 1},-1).`).join(' ');
  for (const db of databases(`f(0). ok(X) :- f(X), not c(X). m(X, min(0)) :- ok(X), c(yes). m(Y, min(C + W)) :- m(X, C), w(X, Y, W). last(C) :- m(200, C). ${line}`, 1024)) {
    assert.equal(db.relation('m').size, 0);
    db.apply(b => b.insert('c', 'yes'));
    assert.deepEqual([db.changes('m').added.length, text(db.changes('last').added), db.changes('ok')], [201, '-200', { added: [], removed: [] }]);
    if ('bytes' in db.report) assert.equal(db.report.relations.find(r => r.name === 'ok')!.dead, 1);
  }
});

test('a value that is improved in the same step has the origin of the better one, so no circle is seen where none is', () => {
  // k 10 gives n 11, and o 1 gives n 2 in the same round. Then n gives k 3. The line of k is n, o, and not n, k.
  const g = withMid(compile('m(a, min(0)) :- f(a). m(Y, min(C + W)) :- m(X, C), w(X, Y, W).'), { rows: 256 });
  for (let length = 56; length < 72; length++) for (const last of [['o', 1n], ['k', 10n]] as const) {
    // The check comes after 64 rounds. One of these lines is as long as it has to be.
    const nodes = ['a', ...Array.from({ length }, (_, i) => 'l' + i)], [first] = [['o', 1n], ['k', 10n]].filter(x => x[0] !== last[0]) as [string, bigint][];
    const edges: W[] = [...nodes.slice(1).map((y, i): W => [nodes[i], y, 0n]), [nodes[length], ...first], [nodes[length], ...last], ['k', 'n', 1n], ['o', 'n', 1n], ['n', 'k', 1n]];
    for (const db of [datalog.open(g.get('program')), open(g.get('mid'), { engine: 'mid' })]) {
      db.apply(b => { b.insert('f', 'a'); for (const e of edges) b.insert('w', ...e); });
      assert.equal(text(db.relation('m').rows().filter(r => r[1] !== 0n)), 'k3 n2 o1');
    }
  }
});

test('random groups with weights of any sign: the error comes exactly when there is no end', () => {
  const { programs, endless: count, rows } = endless(41, 120);
  assert.ok(programs === 120 && count > 20 && rows > 1000);
});

test('random graphs: each value is the sum of the value it comes from and a weight', () => {
  const { rows, 'with an origin': found } = origins(43, 60);
  assert.ok(found > 500 && rows > found, `${found} of ${rows}`);
});

test('random graphs, all distances: those of three loops, through batches that add and remove edges', () => {
  const done = shortest(47, 60);
  assert.ok(done['negative weights'] > 200 && done.better > 200 && done.removed > 200, JSON.stringify(done));
});

test('random graphs that improve for hundreds of rounds in relations that take turns: the values of Bellman and Ford', () => {
  const done = lines(53, 12);
  assert.ok(done['over 64 rounds'] > 5 && done['over 128'] > 2 && done.endless > 1, JSON.stringify(done));
});
