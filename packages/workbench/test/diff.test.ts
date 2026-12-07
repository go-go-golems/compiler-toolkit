// the IR view's line diff: an edit script that rebuilds both sides, and is short
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diffLines, diffStats } from '../src/diff.ts';

const sides = (d: ReturnType<typeof diffLines>) => [d.filter(o => o.op !== '+').map(o => o.text), d.filter(o => o.op !== '-').map(o => o.text)];

test('the diff rebuilds both sides, with their indices', () => {
  let seed = 7;
  const rnd = (n: number) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n);
  for (let t = 0; t < 500; t++) {
    const a = Array.from({ length: rnd(15) }, () => 'abcd'[rnd(4)]);
    const b = Array.from({ length: rnd(15) }, () => 'abcd'[rnd(4)]);
    const d = diffLines(a, b);
    assert.deepEqual(sides(d), [a, b]);
    for (const o of d) {
      if (o.a !== undefined) assert.equal(a[o.a], o.text);
      if (o.b !== undefined) assert.equal(b[o.b], o.text);
    }
  }
});

test('the diff is minimal on known cases', () => {
  assert.equal(diffStats(diffLines([...'ABCABBA'], [...'CBABAC'])).kept, 4);
  const a = Array.from({ length: 5000 }, (_, i) => `line ${i}`);
  const b = [...a.slice(0, 2500), 'new', ...a.slice(2501)];
  const s = diffStats(diffLines(a, b));
  assert.deepEqual(s, { added: 1, removed: 1, kept: 4999 });
  assert.deepEqual(diffStats(diffLines([], ['x'])), { added: 1, removed: 0, kept: 0 });
});
