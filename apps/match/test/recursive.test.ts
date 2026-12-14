import assert from 'node:assert/strict';
import { test } from 'node:test';
import { match } from '../src/index.ts';
import type { Bindings, Cases, Pattern, Value } from '../src/index.ts';

const { value, bool } = match;
const list = match.variant('list');
list.ctor('Cons', bool, list).ctor('Nil');
const nil = value('Nil');
const cons = (x: boolean, xs: Value) => value('Cons', x, xs);

function lists(depth: number): Value[] {
  if (!depth) return [nil];
  return [nil, ...lists(depth - 1).flatMap(xs => [cons(false, xs), cons(true, xs)])];
}

// Direct source-order oracle. No matrix, path indexing, specialization or
// compiled instructions. Each recursive call either matches or returns null.
function source(p: Pattern, v: Value): Bindings | null {
  if (p.kind === 'any') return p.name === undefined ? {} : { [p.name]: v };
  if (p.kind === 'or') {
    for (const a of p.arms) {
      const b = source(a, v);
      if (b) return b;
    }
    return null;
  }
  const tag = typeof v === 'object' ? v.tag : v;
  if (tag !== p.tag) return null;
  if (typeof v !== 'object') return {};
  const bindings = {};
  for (const [i, field] of p.fields.entries()) {
    const b = source(field, v.fields[i]);
    if (!b) return null;
    Object.assign(bindings, b);
  }
  return bindings;
}

function scan(c: Cases, input: readonly Value[], guard: (name: string, b: Bindings) => boolean) {
  for (const row of c.rows) {
    const fields = row.patterns.map((p, i) => source(p, input[i]));
    if (fields.includes(null)) continue;
    const bindings = Object.assign({}, ...fields);
    if (row.guard === undefined || guard(row.guard, bindings)) return { clause: row.id, bindings };
  }
  return undefined;
}

test('recursive fields, overlapping alternatives, guarded fallthrough and binding traces agree with direct matching', () => {
  const c = match.cases('list match').inputs(list, bool)
    .row('take', p => [
      p.or(p.ctor('Cons', p.true(), p.bind('rest')),
        p.ctor('Cons', p.any(), p.ctor('Cons', p.true(), p.bind('rest')))),
      p.bind('flag'),
    ], 'allowed')
    .row('singleton', p => [p.ctor('Cons', p.bind('item'), p.ctor('Nil')), p.false()])
    .row('guarded', p => [p.bind('all'), p.true()], 'nonempty')
    .row('third', p => [p.ctor('Cons', p.any(), p.ctor('Cons', p.any(),
      p.ctor('Cons', p.bind('third'), p.any()))), p.any()])
    .row('empty', p => [p.ctor('Nil'), p.any()]);
  const g = match.compiler(c);
  const report = g.get('coverage');
  assert(!report.exhaustive);
  assert.equal(scan(c, report.missing!, () => false), undefined);
  assert.equal(report.redundant.length, 0);
  // The deepest structural split reaches the third Cons. Include longer
  // lists to check that uninspected tails survive as values.
  const subjects = lists(4);
  assert.equal(subjects.length, 31);
  for (const strategy of [...Object.values(match.strategies), match.strategy('last', cs => cs[cs.length - 1])]) {
    const program = g.set('strategy', strategy).get('decision');
    for (const xs of subjects) for (const flag of [false, true]) for (const permit of [false, true]) {
      const trace: unknown[] = [];
      function guard(id: string, b: Bindings) {
        trace.push([id, b]);
        if (id === 'allowed') return permit && b.flag === true;
        return b.all !== nil && !permit;
      }
      const expected = scan(c, [xs, flag], guard);
      const expectedTrace = trace.splice(0);
      let calls = 0;
      const actions = Object.fromEntries(c.rows.map(row => [row.id, (bindings: Bindings) => {
        calls++;
        return { clause: row.id, bindings };
      }]));
      const observed = program.run([xs, flag], actions, {
        allowed: b => guard('allowed', b),
        nonempty: b => guard('nonempty', b),
      });
      assert.deepEqual(observed.matched ? observed.value : undefined, expected);
      assert.equal(calls, expected ? 1 : 0);
      assert.deepEqual(trace, expectedTrace);
      assert.equal(observed.work.guards, trace.length);
    }
  }
});

test('list constructors exhaust the recursive type and protect projections', () => {
  const c = match.cases('head').inputs(list)
    .row('true', p => [p.ctor('Cons', p.true(), p.any())])
    .row('false', p => [p.ctor('Cons', p.false(), p.any())])
    .row('nil', p => [p.ctor('Nil')])
    .row('covered', p => [p.any()]);
  const g = match.compiler(c);
  const p = g.get('decision');
  assert(g.get('coverage').exhaustive);
  assert.deepEqual(g.get('coverage').redundant.map(d => d.clause), ['covered']);
  assert.equal(p.run([nil], { nil: () => 0 }).work.projections, 0);
  assert.equal(p.run([cons(false, nil)], { false: () => 1 }).work.projections, 1);
});

test('a guard on an irrefutable earlier alternative cannot route into a later identical action', () => {
  const g = match.compiler(match.cases('priority').inputs(list)
    .row('one', p => [p.or(p.bind('v'), p.ctor('Cons', p.any(), p.bind('v')))], 'test')
    .row('next', p => [p.any()]));
  assert.deepEqual(g.get('coverage').redundant.map(d => d.arm), [[0, 1]]);
  const x = cons(false, nil);
  const result = g.get('decision').run([x], { next: () => 'next' }, { test: b => b.v !== x });
  assert.equal(result.work.guards, 1);
  assert(result.matched && result.value === 'next');
});

test('a nested alternative cannot mask siblings when a surrounding constructor fails', () => {
  const t = match.tuple(list, bool);
  const c = match.cases('nested').inputs(t)
    .row('nested', p => [p.or(
      p.tuple(p.ctor('Nil'), p.false()),
      p.tuple(p.or(p.ctor('Nil'), p.ctor('Cons', p.any(), p.any())), p.true()),
    )]);
  const g = match.compiler(c);
  assert.deepEqual(g.get('coverage').redundant, []);
  const missing = g.get('coverage').missing!;
  assert.equal(scan(c, missing, () => true), undefined);
  assert.equal(g.get('decision').run(missing, {}).matched, false);
});
