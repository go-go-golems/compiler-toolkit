import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import { Tjs } from '../../../../../../apps/js/src/tjs.ts';
import { RuntimeModule } from '../../../../../../apps/js/src/rtq/lib.ts';
import { emitDispatch } from '../../../../../../apps/js/src/ssr-dispatch.ts';

// Deliberately assign image identities in a different order from the cases.
const addresses = new Map([['p', 51], ['a', 11], ['b', 91], ['c', 31], ['d', 71]]);
const image = {string: key => addresses.get(key)};
const f = Tjs.module().fn('chain', ['x','state'], (b,x,state) => {
  const checked = b.check_internalized_string(x,state);
  for (const s of addresses.keys()) {
    const hit = b.block(s), miss = b.block('miss');
    b.br(b.string_identity(checked,b.string_constant(s)), hit.to(), miss.to());
    b.at(hit).ret(x);
    b.at(miss);
  }
  b.ret(x);
});
const m = new RuntimeModule();
m.define('choose', ['i64'], ['i32'], (rt, x) => {
  const b = rt.b;
  const targets = new Map();
  const edge = e => {
    if (!targets.has(e.block)) targets.set(e.block,b.block(e.block.name));
    return targets.get(e.block).to();
  };
  assert.equal(emitDispatch(f.entry.terminator, rt, image, () => x, edge, new Set()), true);
  for (const [src, dst] of targets) b.at(dst).ret(rt.int32(addresses.get(src.name) ?? -1));
});
m.ir.apply(tk.std.verifySSA);
for (const n of [...addresses.values(), 1, 61, 101]) {
  assert.deepEqual(m.ir.run('choose',[BigInt(n)],{}), [n % 20 === 11 ? n : -1]);
}
console.log('five unsorted hits and three misses preserved');
