import assert from 'node:assert/strict';
import { test } from 'node:test';
import { datalog } from '../src/index.ts';
import type { Schema, Value } from '../src/index.ts';

test('passive graph inspection, synchronous input fragments, deferred planning', () => {
  let builds = 0, scores = 0;
  const declarations = (s: Schema) => { builds++; s.input('edge', 2); };
  const g = datalog.compiler('copy(X,Y) :- edge(X,Y).', s => s.use(declarations));
  const strategy = datalog.strategy('late', c => { scores++; return c.atom.occurrence; })
    .doc({ summary: 'Last occurrence first.' });
  g.set('strategy', strategy);
  assert.equal(builds, 1);
  const plans = g.stages().get('plans');
  assert.deepEqual(plans.dependencies().map(d => d.name), ['components', 'strategy']);
  assert.equal(plans.help({ revision: 7 }).detail, 'Planning revision 7');
  assert.equal(plans.help().detail, undefined);
  assert.equal(g.stages().describe().every(s => s.runs === 0), true);
  const bound = g.get('bound');
  assert.equal(scores, 0);
  const first = g.get('program');
  assert.ok(scores > 0);
  assert.equal(first, g.get('program'));
  g.set('strategy', datalog.strategies.indexed);
  assert.notEqual(first, g.get('program'));
  assert.equal(g.get('bound'), bound);
  assert.equal(g.runs('components'), 1);
  assert.equal(g.runs('plans'), 2);
  if (false) {
    // @ts-expect-error strategy selection requires a strategy object
    g.set('strategy', 'source');
    // @ts-expect-error a predicate name is not a stage
    g.get('edge');
    // @ts-expect-error integers preserve precision
    const wrong: Value = 123;
    void wrong;
  }
});

test('scope variables per rule, keep occurrence spans and dependencies', () => {
  const text = 'out(X) :- even(X). odd(Y) :- even(Y). even(A) :- odd(A). even(Y) :- init(Y).';
  const g = datalog.compiler(text, s => s.input('unrelated', 1));
  const bound = g.get('bound');
  const atom = bound.rules[0].body[0];
  assert.equal(text.slice(atom.start, atom.end), 'even(X)');
  assert.deepEqual(bound.rules.map(r => r.variables), [['X'], ['Y'], ['A'], ['Y']]);
  const comps = g.get('components');
  assert.equal(comps.length, 4);
  const names = comps.map(c => c.predicates.map(p => p.name).sort().join(','));
  assert.ok(names.includes('unrelated'));
  assert.ok(names.indexOf('init') < names.indexOf('even,odd'));
  assert.ok(names.indexOf('even,odd') < names.indexOf('out'));
  assert.deepEqual(comps.filter(c => c.recursive).length, 1);
});

test('malformed syntax, non-ground facts and unsafe rules are diagnosed before planning', () => {
  const failures: [string, RegExp][] = [
    ['a(X).', /ground fact/], ['a(X) :- b(Y).', /unbound head variable X/],
    ['a(v). a(v,t).', /inconsistent arity for a/],
    ['a(v). a(X) :- b(X).', /derived predicate/], ['a().', /expected term/],
    ['a(a)', /expected ./], ['a(X) :- !b(X).', /invalid token/],
    ['a("\\o").', /invalid quoted string/],
  ];
  for (const [source, err] of failures)
    assert.throws(() => datalog.compiler(source).get('program'), err);
  assert.throws(() => datalog.compiler('a(X):-b(X).', s => s.input('a', 1)).get('bound'), /derived predicate/);
});

test('typed keys and repeated fields distinguish quoted strings, symbols and exact integers', () => {
  const db = datalog.open(datalog.compiler(`
    % quoted text can contain delimiters
    pair(a,a). pair(a,"a"). pair("a","a"). pair(-1,-1).
    pair(9007199254740993,+9007199254740993).
    pair("a|b","c"). pair("a","b|c"). pair(a,a).
    same(X) :- pair(X,X).
    marked("found", X) :- same(X), pair("a", X).
  `).get('program'));
  assert.equal(db.relation('pair').size, 7);
  assert.deepEqual(db.relation('same').rows(), [['a'], [{ text: 'a' }], [-1n], [9007199254740993n]]);
  assert.deepEqual(db.relation('marked').rows(), [[{ text: 'found' }, { text: 'a' }]]);
  db.apply(b => b.remove('pair', datalog.string('a'), datalog.string('a'))
    .insert('pair', datalog.integer('-1'), -1n));
  assert.equal(db.relation('marked').size, 0);
  assert.equal(db.relation('same').size, 3);
});

test('reordering uses constants and prior bindings, preserving first-new occurrence identity', () => {
  const g = datalog.compiler('p(X,Z) :- p(X,Y), p(Y,Z), label(Z,blue).');
  const plans = g.get('plans')[0].variants;
  const first = plans.find(p => p.pivot?.occurrence === 1)!;
  assert.deepEqual(first.steps.map(s => [s.atom.occurrence,s.key,s.view]), [
    [2,[1],'current'], [1,[1],'delta'], [0,[1],'old'],
  ]);
  g.set('strategy', datalog.strategies.source);
  const second = g.get('plans')[0].variants.find(p => p.pivot?.occurrence === 1)!;
  assert.deepEqual(second.steps.map(s => [s.atom.occurrence,s.key,s.view]), [
    [0,[],'old'], [1,[0],'delta'], [2,[0,1],'current'],
  ]);
  assert.equal(datalog.open(g.get('program')).relation('p').size, 0);
});

test('index planning saves work over source order without changing results', () => {
  const data = 'edge(a,b). edge(b,c). edge(c,d). edge(d,d). color(b,blue).';
  const g = datalog.compiler(data + ' chosen(X) :- edge(X,Y), color(Y,blue).');
  const indexed = datalog.open(g.get('program'));
  const source = datalog.open(g.set('strategy', datalog.strategies.source).get('program'));
  assert.deepEqual(indexed.relation('chosen').rows(), [['a']]);
  assert.deepEqual(source.relation('chosen').rows(), indexed.relation('chosen').rows());
  assert.ok(indexed.report.components[0].visited < source.report.components[0].visited);
});

test('disconnected bodies produce cross products and project distinct rows', () => {
  const db = datalog.open(datalog.compiler(`
    a(w). a(x). b(y). b(z). product(X,Y) :- a(X), b(Y).
    one(X) :- product(X,Y).
  `).get('program'));
  assert.equal(db.relation('product').size, 4);
  assert.equal(db.relation('one').size, 2);
  assert.equal(db.report.components[1].attempts, 4);
  assert.equal(db.report.components[1].novel, 2);
});
