// Runs only as a timing request. The collector and compiler are included
// only in the final workload, which loads a precompiled expression per sample.
import assert from 'node:assert/strict';
import { Session } from '@go-go-golems/ctk-common-lisp';
import { binary, formats } from '../../../../../../apps/common-lisp/src/world/real.ts';

const commit = process.argv[2];
const fail = kind => { throw new Error(kind); };
const ops = ['+', '-', '*', '/'];
function operands(format) {
  const { min, max, digits } = formats[format];
  const pairs = [];
  // One changing fraction bit per precision position, across all exponents
  // except endpoint binades. Scaling by 1.5 cannot then leave the normal range.
  for (let e = min + 1; e < max; e++) for (let k = 1; k < digits; k++) {
    const x = (1 + 2 ** -k) * 2 ** e;
    pairs.push([{ value: x, format }, { value: 1.5, format }]);
  }
  return pairs;
}
const pairs = { single: operands('single'), double: operands('double') };
function pure(name) {
  const batch = pairs[name], begin = performance.now();
  let sum = 0, count = 0;
  for (const [x,y] of batch) for (const op of ops) {
    const f = binary(op, x, y, fail);
    // Bound large values so the accumulator remains finite.
    sum += f.value / (1 + Math.abs(f.value));
    count++;
  }
  const ms = performance.now() - begin;
  assert(Number.isFinite(sum));
  assert.equal(count, ops.length * batch.length);
  return { count, sum, ms };
}
function compiled() {
  const s = new Session(), h = s.world.heap;
  const file = s.compile('(/ (* (+ 1.25d0 3.5d0) 2d0) (- 4d0 2d0))');
  const count = formats.double.max - formats.double.min + 1;
  let sum = 0;
  s.load(file);
  h.collect();
  const begin = performance.now();
  for (let i = 0; i < count; i++) sum += h.floatValue(s.load(file)[0]);
  const ms = performance.now() - begin;
  s.close();
  assert.equal(sum, count * 4.75);
  return { count, sum, ms };
}
const run = name => name === 'load' ? compiled() : pure(name);
// Repeat the RET3 measurement protocol, one warm-up and two forward/reverse pairs.
const order = ['single', 'double', 'load'], reverse = order.slice().reverse();
for (const name of order) run(name);
for (const keys of [order, reverse, order, reverse])
  for (const name of keys) console.log(JSON.stringify({ commit, name, ...run(name) }));
