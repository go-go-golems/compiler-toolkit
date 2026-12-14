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

test('bisect finds a shortest script even when duplicate lines straddle the frontier', () => {
  // Exhaust the small binary strings containing both repeated and alternating
  // pairs on each side. An independent LCS recurrence gives the optimal length.
  const strings = [''];
  for (let n = 0; n < 4; n++) for (const s of strings.filter(s => s.length === n)) strings.push(s + 'a', s + 'b');
  for (const a of strings) for (const b of strings) {
    const row = Array(b.length + 1).fill(0);
    for (const x of a) {
      let prev = 0;
      for (let i = 0; i < b.length; i++) {
        const old = row[i + 1];
        row[i + 1] = x === b[i] ? prev + 1 : Math.max(old, row[i]);
        prev = old;
      }
    }
    const d = diffLines([...a], [...b]);
    assert.deepEqual(sides(d), [[...a], [...b]]);
    assert.equal(diffStats(d).kept, row[b.length], a + ' vs ' + b);
  }
});
