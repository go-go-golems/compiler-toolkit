// Run only through tools/bench/uu.sh with 92-identity-timing linked.
import assert from 'node:assert/strict';
import { World } from '@go-go-golems/ctk-common-lisp';
import { Machine } from '../../../../../../apps/common-lisp/src/world/machine.ts';
import { standardNames } from '../../../../../../apps/common-lisp/src/world/names.ts';
import { tableStats } from '../../../../../../apps/common-lisp/src/world/hash-tables.ts';

// Reuse identical symbols in both policies. A new world changes word identities
// and hence EQ / EQL bucket placement. Root all keys before creating any tables.
const commit = process.argv[2], w = new World(), machine = new Machine(w), h = w.heap;
const n = standardNames.length, symbols = standardNames.map(name => w.cl(name));
const roots = [], release = h.roots(() => roots);
const strings = names => names.map(name => {
  const x = h.string(name);
  roots.push(x);
  return x;
});
const keys = strings(standardNames);
const probes = { EQ: symbols, EQL: symbols, EQUAL: strings(standardNames),
  EQUALP: strings(standardNames.map(name => name.toLowerCase())) };
const values = Array.from({ length: 2 * n }, (_, i) => h.integer(BigInt(i)));
const make = w.cl('MAKE-HASH-TABLE'), count = w.cl('HASH-TABLE-COUNT'), size = w.cl('HASH-TABLE-SIZE');
const get = w.cl('GETHASH'), put = w.setter(get), remove = w.cl('REMHASH');
const cases = [];
for (const test of Object.keys(probes)) {
  for (const hint of [false, true]) {
    const args = [w.keyword('TEST'), w.cl(test)];
    if (hint) args.push(w.keyword('SIZE'), h.integer(BigInt(n)));
    cases.push({ test, hint, args, input: probes[test] === symbols ? symbols : keys, probe: probes[test] });
  }
}

// Every sample allocates and drains one new table. Only the warm-up traces
// inspect sizes and bucket chains. Both paths check each VM result packet.
function run(c, inspect) {
  h.collect();
  const before = h.describe();
  let sum = 0, resizes = 0, capacity, stats;
  return h.scope(keep => {
    const start = performance.now();
    const t = keep(machine.call(make, c.args)[0]);
    if (inspect) capacity = machine.call(size, [t])[0];
    for (let i = 0; i < n; i++) {
      assert.equal(machine.call(put, [values[i], c.input[i], t])[0], values[i]);
      if (inspect) {
        const next = machine.call(size, [t])[0];
        if (next !== capacity) resizes++;
        capacity = next;
      }
    }
    assert.equal(h.integerValue(machine.call(count, [t])[0]), BigInt(n));
    if (inspect) stats = { ...tableStats(w, t), resizes };
    for (let i = 0; i < n; i++) {
      const [x, present] = machine.call(get, [c.probe[i], t]);
      assert.equal(present, w.t);
      assert.equal(x, values[i]);
      sum += Number(h.integerValue(x));
    }
    for (let i = 0; i < n; i++)
      assert.equal(machine.call(put, [values[i + n], c.probe[i], t])[0], values[i + n]);
    assert.equal(h.integerValue(machine.call(count, [t])[0]), BigInt(n));
    for (let i = 0; i < n; i++) {
      const [x, present] = machine.call(get, [c.input[i], t]);
      assert.equal(present, w.t);
      assert.equal(x, values[i + n]);
      sum += Number(h.integerValue(x));
    }
    for (const key of c.probe) assert.equal(machine.call(remove, [key, t])[0], w.t);
    for (const key of c.input) {
      const [x, present] = machine.call(get, [key, t, w.t]);
      assert.equal(x, w.t);
      assert.equal(present, w.nil);
    }
    assert.equal(h.integerValue(machine.call(count, [t])[0]), 0n);
    const ms = performance.now() - start;
    assert.equal(sum, n * (2 * n - 1));
    const after = h.describe();
    return { stats, ms, sum, allocations: after.allocations - before.allocations,
      collections: after.collections - before.collections };
  });
}

const reverse = cases.slice().reverse();
for (const c of cases) c.stats = run(c, true).stats;
for (const c of reverse) run(c, false);
// Two forward/reverse pairs follow the CL-014A timing protocol. These
// measurements are descriptive. No elapsed-time threshold is a verdict.
for (const [round, order] of [cases, reverse, cases, reverse].entries()) {
  for (const c of order) {
    const { ms, sum, allocations, collections } = run(c, false);
    console.log(JSON.stringify({ commit, round, test: c.test, hint: c.hint,
      ...c.stats, sum, allocations, collections, ms }));
  }
}
release();
