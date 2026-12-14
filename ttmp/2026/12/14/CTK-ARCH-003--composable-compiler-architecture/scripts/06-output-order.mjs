import assert from 'node:assert/strict';
import { compile, nativeSession, withAssembly } from '@go-go-golems/ctk-halide';

// With one output cell and a radius-one all-ones kernel, the entire input
// (including the halo) is the reference sum. Both targets prepare private IR.
const input = Uint8Array.from([1,2,3,4,5,6,7,8,9]);
const expected = [input.reduce((a, b) => a + b)];
for (const [a, b] of [['x64', 'a64'], ['a64', 'x64']]) {
  const g = withAssembly(compile({ width: 1, height: 1 }));
  const m = g.get('mid');
  const revision = m.ir.revision;
  const functions = m.ir.fns.map(f => [f.name, f.revision]);
  assert.ok(g.get(a).length);
  assert.equal(g.runs(b), 0);
  assert.ok(g.get(b).length);
  assert.equal(g.runs('direct'), 0);
  assert.equal(g.runs('mid'), 1);
  assert.equal(m.ir.revision, revision);
  assert.deepEqual(m.ir.fns.map(f => [f.name, f.revision]), functions);
  const pixels = Array.from(g.get('direct')(input).output);
  assert.deepEqual(pixels, expected);
  const native = nativeSession(g.get('plan'), m);
  try {
    const result = Array.from(native.run(input));
    assert.deepEqual(result, expected);
    console.log({ order: [a,b], mid: g.runs('mid'), serial: pixels, native: result });
  } finally { native.close(); }
}
