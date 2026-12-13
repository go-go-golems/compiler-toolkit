// numbers-types.test.ts — the static number types of a whole program (CTK-JS-013 design-doc/01 §3.2, §3.4, property P4),
// on ign, with no lowering: each rule, the fixed point over loops, closed functions' parameters and results, and the
// functions the analysis must leave generic. Milliseconds per program; corpus/numbers.js runs the same code whole.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AnyValue } from '@go-go-golems/compiler-toolkit';
import { compileSource, importProgram, translate } from '../src/index.ts';
import { join, numberTypes, repOf } from '../src/numbers.ts';
import { fixture } from './corpus.ts';

type V = AnyValue;
const typesOf = (program: string) => {
  const f = fixture(program);
  const { module } = translate(importProgram(f.listing, f.source));
  return { module, T: numberTypes(module) };
};

test('negation preserves a possible BigInt and specializes a known Number', () => {
  const { program, refused } = compileSource('function negate(x) { return -x; } negate(BigInt(7)); negate(7);');
  assert.deepEqual(refused, []);
  const { module, skipped } = translate(program);
  assert.deepEqual(skipped, []);
  const T = numberTypes(module);
  const fn = module.fns.find(f => f.name === 'negate')!;
  const neg = (fn.values() as V[]).find(v => v.kind === 'neg')!;
  assert.equal(repOf(T.of(neg)), 'tagged');
  assert.equal(T.results.get('negate'), 'any');

  const numeric = compileSource('function negate(x) { return -x; } negate(7);');
  const known = numberTypes(translate(numeric.program).module);
  assert.equal(known.results.get('negate'), 'number');
});

test('the lattice: joins and representations', () => {
  assert.equal(join('none', 'int32'), 'int32');
  assert.equal(join('int32', 'number'), 'number');
  assert.equal(join('number', 'int32'), 'number');
  assert.equal(join('bool', 'int32'), 'any');
  assert.equal(join('bool', 'bool'), 'bool');
  assert.equal(join('any', 'none'), 'any');
  assert.deepEqual((['none', 'int32', 'number', 'bool', 'any'] as const).map(repOf), ['tagged', 'int32', 'float64', 'bit', 'tagged']);
});

test('numbers.js: closed functions get their call sites\' types, escaping ones stay generic', () => {
  const { T } = typesOf('numbers.js');
  for (const f of ['typed', 'fact', 'point', 'series', 'sub', 'big', 'low', 'down', 'optional']) assert.ok(T.closed.has(f), `${f} is closed`);
  // generic escapes through apply; twice is called directly and through apply
  for (const f of ['generic', 'twice']) assert.ok(!T.closed.has(f), `${f} is not closed`);
  assert.deepEqual(T.params.get('typed'), ['number', 'number']);
  assert.deepEqual(T.params.get('point'), ['number', 'number']);
  assert.deepEqual(T.params.get('generic'), ['any', 'any']);
  assert.deepEqual(T.params.get('twice'), ['any']);
  // optional is called once without its second argument: undefined, so any
  assert.deepEqual(T.params.get('optional'), ['number', 'any']);
  // sub(o, p): objects; the result is a Number whatever they are
  assert.deepEqual([T.params.get('sub'), T.results.get('sub')], [['any', 'any'], 'number']);
  // k, under `k < 50`, is an int32 loop counter
  assert.equal(T.results.get('point'), 'int32');
  assert.equal(T.results.get('fact'), 'number');
  assert.equal(T.results.get('big'), 'bool');
  assert.equal(T.results.get('low'), 'int32');
  assert.equal(T.results.get('twice'), 'any');
});

test('numbers.js: every arithmetic value of series and point is a Number; the loops\' counters are int32s, the rest doubles', () => {
  const { module, T } = typesOf('numbers.js');
  for (const name of ['series', 'point']) {
    const f = module.fn(name);
    for (const v of f.values() as V[]) {
      if (['add', 'sub', 'mul', 'div', 'inc', 'neg'].includes(v.kind)) assert.ok(['int32', 'number'].includes(T.of(v)), `${name}: ${v.kind} ${v.ref} is ${T.of(v)}`);
      if (['lt', 'le'].includes(v.kind)) assert.equal(T.of(v), 'bool');
    }
    // the first phi is the counter (`k < n`, `k < 50`), the others the doubles
    const phis = (f.blocks as { params: V[] }[]).flatMap(b => b.params).map(p => T.of(p));
    assert.deepEqual([phis[0], new Set(phis.slice(1))], ['int32', new Set(['number'])], `${name}: ${phis}`);
  }
});

test('numbers.js: int32s from the bitwise operators, `+` of an unknown operand stays generic', () => {
  const { module, T } = typesOf('numbers.js');
  const g = module.fn('generic');
  for (const v of g.values() as V[]) {
    if (['bitand', 'bitor', 'bitxor', 'shl', 'sar', 'bitnot'].includes(v.kind)) assert.equal(T.of(v), 'int32', v.kind);
    if (['sub', 'mul', 'div', 'mod', 'exp', 'shr'].includes(v.kind)) assert.equal(T.of(v), 'number', v.kind);
    if (v.kind === 'add' || v.kind === 'neg') assert.equal(T.of(v), 'any', v.kind);
  }
  // mixed: v meets an int32 and a double; k is an int32 (| 0)
  const phis = (module.fn('mixed').blocks as { params: V[] }[]).flatMap(b => b.params).map(p => T.of(p));
  assert.ok(phis.includes('number') && phis.includes('int32'), `${phis}`);
});

test('calls of known callees are direct; a call of a value is not', () => {
  const { module, T } = typesOf('numbers.js');
  const calls = (name: string) => (module.fn(name).values('call') as V[]).map(c => T.callees.get(c) ?? null);
  assert.deepEqual(calls('fact'), ['fact']);
  assert.deepEqual(calls('down'), ['down']);
  assert.deepEqual(calls('apply'), [null]);
  assert.ok(calls('main').includes('typed') && calls('main').includes('point'));
});
