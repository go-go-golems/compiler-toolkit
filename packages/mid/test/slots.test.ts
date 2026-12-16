import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assignSlots } from '@go-go-golems/ctk-mid';

test('one stable slot per identity, including a later collision and a reusable hole', () => {
  const a = { id: 1 }, b = { id: 1 }, c = { id: 1 }, d = { id: 1 };
  const keep = [[a, b], [b, c]] as const;
  const first = assignSlots(keep);
  assert.equal(first.get(a), first.get(c));
  assert.notEqual(first.get(a), first.get(b));
  // The later edge forbids assigning c to a's slot. d interferes with c
  // only, so the low slot is still free in d's group.
  const extended = assignSlots(new Set([...keep, [a, c], [c, d]]));
  assert.equal(new Set([a, b, c].map(x => extended.get(x))).size, 3);
  assert.equal(extended.get(d), 0);
  assert.equal(first.size, 3);
  assert.equal(assignSlots([[], []]).size, 0);
  // @ts-expect-error Actual identities are objects, not their numeric fields.
  first.get(1);
});

test('first free slot on every undirected conflict graph of five ordered identities', () => {
  // Five is the smallest order with a triangle and an independent edge,
  // and with a chordless odd cycle beyond a triangle.
  const ids = [0, 1, 2, 3, 4];
  const edges = ids.flatMap(x => ids.filter(y => x < y).map(y => [x, y]));
  for (let mask = 0; mask < (1 << edges.length); mask++) {
    const active = edges.filter((_, i) => mask & (1 << i));
    const groups = [...ids.map(x => [x]), ...active];
    const slots = assignSlots(groups.values());
    assert.equal(slots.size, ids.length);
    for (const x of ids) {
      const taken = new Set(active.filter(([, y]) => y === x).map(([z]) => slots.get(z)!));
      const k = slots.get(x)!;
      assert.ok(Number.isSafeInteger(k) && k >= 0 && !taken.has(k));
      for (let i = 0; i < k; i++) assert.ok(taken.has(i));
    }
  }
});
