import assert from 'node:assert/strict';
import test from 'node:test';
import { Heap } from '../src/world/heap.ts';
import { World } from '../src/world/world.ts';
import { reader } from '../src/world/reader.ts';

const stress = () => new World(new Heap({ stress: true, verify: true }));

test('condition families preserve both paths through multiple inheritance', () => {
  const w = stress(), t = w.types;
  assert(t.derives(w.cl('READER-ERROR'), w.cl('PARSE-ERROR')));
  assert(t.derives(w.cl('READER-ERROR'), w.cl('STREAM-ERROR')));
  for (const ancestor of ['CONDITION', 'SERIOUS-CONDITION', 'SIMPLE-CONDITION', 'TYPE-ERROR', 'ERROR'])
    assert(t.derives(w.cl('SIMPLE-TYPE-ERROR'), w.cl(ancestor)), ancestor);
  assert(!t.derives(w.cl('SIMPLE-WARNING'), w.cl('ERROR')));
  assert(!t.derives(w.uninterned('ERROR'), w.cl('ERROR')));
  const [a, b, c, d, e] = ['A', 'B', 'C', 'D', 'E'].map(name => w.intern(name));
  t.define(a, [w.cl('ERROR')]);
  t.define(b, [w.cl('ERROR')]);
  t.define(c, [a, b]);
  t.define(d, [b, a]);
  assert.deepEqual(t.precedence(c), [c, a, b, w.cl('ERROR'), w.cl('SERIOUS-CONDITION'), w.cl('CONDITION')]);
  assert.throws(() => t.define(e, [c, d]), /inconsistent class precedence/);
  assert.throws(() => t.define(a, [c]), /cyclic type inheritance/);
});

test('TYPEP primitives recognize intersections, exact interval endpoints and typed literals', () => {
  const w = stress();
  for (const [source, expected] of [
    ['nil (and symbol boolean list atom null)', true],
    ['-129 (signed-byte 8)', false], ['-128 (signed-byte 8)', true],
    ['1/10 (real 0 (0.1d0))', true], ['1/10 (real 0 (1/10))', false],
    ['3 (and integer (not (member 0 2)) (or cons (eql 3)))', true],
    ['#C(2.0 3.0) (complex single-float)', true],
    ['(1 . :x) (cons (integer 0 2) keyword)', true],
    ['#*010 (simple-array bit (3))', true],
    ['"a🦉" (vector character 2)', true],
    ['#(1 2) (vector bit *)', false],
  ] as const) {
    const input = reader(w, '(' + source + ')');
    try {
      const [x, type] = input.read()!.children.map(form => form.value);
      assert(w.types.matches(x, w.types.of(x)), source);
      assert.equal(w.types.matches(x, type), expected, source);
    } finally { input.close(); }
  }
});
