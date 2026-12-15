import assert from 'node:assert/strict';
import { test } from 'node:test';
import { match } from '../src/index.ts';
import type { Bindings, Cases, Pattern, Patterns, Value } from '../src/index.ts';
import { classify, compare } from '../src/example.ts';

const { bool, i32, value, compiler } = match;
const strategies = Object.values(match.strategies);
const pair = (a: Value, b: Value) => value(null, a, b);
const hit = (b: Bindings) => b;

test('same classification with different work, and a shared C suffix', () => {
  const [x, y] = compare();
  assert.deepEqual(x.results, ['second false', 'second only', 'second false', 'both']);
  assert.deepEqual(x.results, y.results);
  assert.deepEqual([x.tests, y.tests], [8, 6]);
  assert(x.nodes < x.treeSize);
});

test('inspection is passive and editing strategy and clauses invalidates the relevant outputs', () => {
  let callbacks = 0;
  const choose = match.strategy('rightmost', choices => {
    callbacks++;
    return choices[choices.length - 1];
  }).doc(({ revision }) => ({ summary: 'revision ' + revision }));
  const c = classify();
  const g = compiler(c, choose);
  assert.equal(choose.help({ revision: 1 }).summary, 'revision 1');
  assert.equal(c.help().summary, 'Classify two Boolean values.');
  const outputs = g.stages().filter(s => s.label !== undefined);
  assert.deepEqual(outputs.describe().map(s => s.name), ['coverage', 'decision']);
  assert.equal(outputs.get('decision').help().summary.includes('subject'), true);
  assert(g.stages().every(s => s.runs === 0));
  const report = g.get('coverage');
  assert(report.exhaustive);
  assert.equal(callbacks, 0);
  const first = g.get('decision');
  assert(callbacks > 0);
  assert.deepEqual(g.get('decision'), first);
  const left = g.set('strategy', match.strategies.leftmost).get('decision');
  assert.equal(g.get('coverage'), report);
  assert.equal(g.runs('matrix'), 1);
  assert.equal(g.runs('coverage'), 1);
  assert.notEqual(left, first);
  const restored = g.set('strategy', choose).get('decision');
  assert.deepEqual(restored.graph, first.graph);
  g.set('cases', match.cases('empty').inputs(bool));
  assert(!g.get('coverage').exhaustive);
  assert.equal(g.runs('matrix'), 2);
  assert(!g.get('decision').run([true], {}).matched);
  assert.throws(() => c.row('late', p => [p.any(), p.any()]));
  if (false) {
    // @ts-expect-error A policy is a Strategy value, not a string selector.
    g.set('strategy', 'leftmost');
  }
});

test('constructor and binder checks retain source locations', () => {
  const option = match.variant('option').ctor('some', bool).ctor('none');
  const bad = (pattern: (p: Patterns) => Pattern) =>
    compiler(match.cases('bad').inputs(option).row('row', p => [pattern(p)], undefined, 'x.fun:8')).get('matrix');
  assert.throws(() => bad(p => p.ctor('some')), /x.fun:8: wrong constructor arity/);
  assert.throws(() => bad(p => p.ctor('other')), /unknown constructor/);
  assert.throws(() => bad(p => p.ctor('some', p.literal(1))), /unknown constructor/);
  assert.throws(() => bad(p => p.or(p.ctor('some', p.bind('x')), p.any())), /alternative bindings disagree/);
  assert.throws(() => bad(p => p.or(p.ctor('some', p.bind('x')), p.bind('x'))), /alternative bindings disagree/);
  const duplicate = match.cases('bad').inputs(bool, bool).row('dupe', p => [p.bind('x'), p.bind('x')]);
  assert.throws(() => compiler(duplicate).get('coverage'), /duplicate binder x/);
  const interval = match.cases('bad').inputs(i32).row('large', p => [p.literal(2147483648)]);
  assert.throws(() => compiler(interval).get('coverage'), /unknown constructor or literal/);
  const wrong = match.cases('bad').inputs(bool).row('width', () => []);
  assert.throws(() => compiler(wrong).get('coverage'), /wrong subject count/);
});

test('two declarations with the same name retain separate constructor identities', () => {
  const a = match.variant('A').ctor('same');
  const b = match.variant('A').ctor('same');
  const c = match.cases('nominal').inputs(match.tuple(a, b))
    .row('capture', p => [p.or(p.tuple(p.bind('x'), p.any()), p.tuple(p.any(), p.bind('x')))]);
  assert.throws(() => compiler(c).get('matrix'), /alternative bindings disagree/);
});

test('recursive declarations propagate finite inhabitants and omit impossible constructors', () => {
  const empty = match.variant('empty');
  empty.ctor('loop', empty);
  const a = match.variant('A'), b = match.variant('B');
  a.ctor('next', b).ctor('impossible', empty);
  b.ctor('again', a).ctor('end');
  const c = match.cases('indirect').inputs(a)
    .row('impossible', p => [p.ctor('impossible', p.any())]);
  const g = compiler(c);
  const { missing, redundant } = g.get('coverage');
  assert.deepEqual(missing, [value('next', value('end'))]);
  assert.deepEqual(redundant.map(r => r.clause), ['impossible']);
  assert(!g.get('decision').run(missing!, {}).matched);
  assert.throws(() => compiler(match.cases('bad').inputs(empty)).get('coverage'), /uninhabited/);
  const total = match.cases('indirect').inputs(a).row('next', p => [p.ctor('next', p.any())]);
  assert(compiler(total).get('coverage').exhaustive);
});

test('redundancy uses the whole vector and reconstructs a missing constructor', () => {
  const option = match.variant('option').ctor('some', bool).ctor('none');
  const c = match.cases('diagnose').inputs(option, bool)
    .row('none', p => [p.ctor('none'), p.any()])
    .row('enabled', p => [p.ctor('some', p.true()), p.any()])
    .row('repeated', p => [p.ctor('some', p.true()), p.false()])
    .row('alternatives', p => [p.ctor('some', p.or(p.true(), p.false(), p.false())), p.true()]);
  const g = compiler(c);
  const { missing, redundant } = g.get('coverage');
  assert.deepEqual(missing, [value('some', false), false]);
  assert.deepEqual(redundant.map(r => [r.clause, r.arm]), [
    ['repeated', undefined], ['alternatives', [0, 0, 0]], ['alternatives', [0, 0, 2]],
  ]);
  assert(!g.get('decision').run(missing!, {}).matched);
});

test('guards never close a coverage gap, even when the pattern covers every subject', () => {
  const g = compiler(match.cases('guard').inputs(bool)
    .row('yes', p => [p.bind('x')], 'test'));
  const missing = g.get('coverage').missing!;
  const pr = g.get('decision');
  assert(!pr.run(missing, {}, { test: () => false }).matched);
  assert(pr.run(missing, { yes: hit }, { test: () => true }).matched);
  assert.throws(() => pr.run(missing, {}), /missing callback test/);
});

test('overlapping alternatives try a guard once and retain the selected binding after a column permutation', () => {
  const c = match.cases('guard').inputs(match.tuple(bool, bool), bool)
    .row('choose', p => [p.or(p.tuple(p.true(), p.bind('x')), p.tuple(p.bind('x'), p.false())), p.true()], 'check')
    .row('fallback', p => [p.bind('pair'), p.any()]);
  const g = compiler(c);
  for (const s of [...strategies, match.strategy('right', cs => cs[cs.length - 1])]) {
    const pr = g.set('strategy', s).get('decision');
    const trace: unknown[] = [];
    const result = pr.run([pair(true, false), true], {
      choose: () => assert.fail('guard should reject'),
      fallback: b => trace.push(['fallback', b.pair]),
    }, { check: b => trace.push(['check', b.x]) < 0 });
    assert.deepEqual(trace, [['check', false], ['fallback', pair(true, false)]]);
    assert.equal(result.work.guards, 1);
    let bindings: Bindings | undefined;
    const yes = pr.run([pair(true, false), true], { choose: hit }, { check: b => { bindings = b; return true; } });
    assert(yes.matched && yes.value === bindings);
    assert.deepEqual(bindings, { x: false });
  }
});

test('different binding paths survive suffix interning', () => {
  const t = match.variant('side').ctor('L', bool, bool).ctor('R', bool, bool);
  const c = match.cases('paths').inputs(t).row('take', p =>
    [p.or(p.ctor('L', p.bind('x'), p.any()), p.ctor('R', p.any(), p.bind('x')))]);
  const g = compiler(c);
  assert(g.get('coverage').exhaustive);
  for (const s of strategies) {
    const pr = g.set('strategy', s).get('decision');
    for (const [tag, x] of [['L', false], ['R', true]] as const) {
      const r = pr.run([value(tag, false, true)], { take: hit });
      assert(r.matched);
      assert.equal(r.value.x, x);
    }
  }
});

test('integer gaps, sparse literals and safe callback names', () => {
  const c = match.cases('numbers').inputs(i32)
    .row('end', p => [p.or(p.literal(-2147483648), p.literal(-2147483647), p.literal(2147483647))])
    .row('zero', p => [p.literal(-0)]);
  const graph = compiler(c);
  assert.deepEqual(graph.get('coverage').missing, [-2147483646]);
  const p = graph.get('decision');
  for (const x of [0, 2147483647, -2147483648, -2147483647])
    assert(p.run([x], { zero: hit, end: hit }).matched);
  assert(!p.run([1], {}).matched);
  const names = compiler(match.cases('names').inputs(bool).row('toString', p => [p.bind('__proto__')])).get('decision');
  assert.throws(() => names.run([false], {}), /missing callback/);
  const selected = names.run([true], { toString: hit });
  assert(selected.matched);
  assert.equal(selected.value['__proto__'], true);
  assert.deepEqual(JSON.parse(JSON.stringify(names.graph)), { ...names.graph, nodes: names.graph.nodes.map(n =>
    Object.fromEntries(Object.entries(n).filter(([, v]) => v !== undefined))) });
});

test('product of Boolean cubes agrees with first-match search and set difference', () => {
  const column = [false, true, undefined];
  const cubes = column.flatMap(x => column.map(y => [x, y]));
  const inputs = cubes.filter(c => !c.includes(undefined)) as boolean[][];
  const make = (id: string, cube: (boolean | undefined)[]) =>
    (c: Cases) => c.row(id, p => cube.map(v => v === undefined ? p.any() : p.literal(v)));
  // Every three-clause sequence over the two inputs. Duplicates are intentional.
  for (const a of cubes) for (const b of cubes) for (const c of cubes) {
    const g = compiler(match.cases('cubes').inputs(bool, bool).use(make('a', a)).use(make('b', b)).use(make('c', c)));
    const expected = inputs.map(values => {
      const i = [a, b, c].findIndex(row => row.every((p, i) => p === undefined || p === values[i]));
      return i < 0 ? undefined : ['a', 'b', 'c'][i];
    });
    const report = g.get('coverage');
    assert.deepEqual(report.redundant.map(r => r.clause), ['a', 'b', 'c'].filter(id => !expected.includes(id)));
    assert.equal(report.exhaustive, !expected.includes(undefined));
    if (report.missing) {
      const i = inputs.findIndex(input => input.every((v, j) => v === report.missing![j]));
      assert(i >= 0 && expected[i] === undefined);
    }
    for (const s of strategies) {
      const program = g.set('strategy', s).get('decision');
      inputs.forEach((input, i) => {
        const r = program.run(input, { a: hit, b: hit, c: hit });
        assert.equal(r.matched ? r.clause : undefined, expected[i]);
      });
    }
  }
});
