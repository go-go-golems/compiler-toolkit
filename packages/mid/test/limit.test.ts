// limit.test.ts — instrument/limit.ts: every block uses up exactly one step, a call without steps left traps, and
// the counter is where the caller puts it or in a page of its own. apps/c/test/limit.test.ts runs compiled programs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder, AnyValue } from '@go-go-golems/compiler-toolkit';
import { Mid, Trap, boundsChecks, limitMid, typedParams, verifyMid } from '@go-go-golems/ctk-mid';
import type { MidGlobal, MidRuntime, ModuleMeta, WasmModule } from '@go-go-golems/ctk-mid';

/** f(n) = 0 + 1 + ... + n - 1 for n > 0: it runs its entry, `head` n times and `exit`, which are n + 2 blocks */
function program() {
  const mod = Mid.module();
  const f = mod.fn('f', [null], (b0, n0) => {
    const b = b0 as unknown as AnyBuilder;
    const n = n0 as unknown as AnyValue;
    const head = b.block('head'), exit = b.block('exit');
    const [i, s] = typedParams(b, head, ['i32', 'i32']);
    const [r] = typedParams(b, exit, ['i32']);
    const z = b['i32.const'](0);
    b.br(b['i32.lt_s'](z, n), head.to(z, z), exit.to(z)).at(head);
    const i1 = b['i32.add'](i, b['i32.const'](1));
    const s1 = b['i32.add'](s, i);
    b.br(b['i32.lt_s'](i1, n), head.to(i1, s1), exit.to(s1)).at(exit);
    b.ret(r);
  });
  Object.assign(f.meta, { index: 0, params: ['i32'], results: ['i32'] });
  const type = { params: ['i32' as const], results: ['i32' as const] };
  const meta: ModuleMeta = { fnNames: ['f'], funcTypes: [type], types: [], imports: 0, globals: [], tables: [] };
  Object.assign(mod.meta, meta);
  const desc: WasmModule = {
    tags: [], types: [], imports: [], funcs: [0], tables: [], mems: [{ limits: { min: 1, max: 1 } }], globals: [],
    exports: [{ name: 'f', kind: 'func', index: 0 }], start: null, elems: [], dataCount: null, codes: [], datas: [],
    names: new Map([[0, 'f']]), customs: [],
  };
  return { mod, desc };
}

/** f(n) with `steps` in the counter at `address`: its result, or null after a trap, and the steps that are left */
function run({ mod, desc }: ReturnType<typeof program>, address: number, steps: bigint, n: number, strictBounds = false) {
  const buf = new ArrayBuffer(desc.mems[0]!.limits.min * 65536);
  const u8 = new Uint8Array(buf), dv = new DataView(buf);
  const fail = () => {
    throw new Error('not in this test');
  };
  const ctx: MidRuntime = {
    mem0: () => ({ u8, dv, size: buf.byteLength, pages: buf.byteLength / 65536, grow: () => -1, fill: fail, copyWithin: fail }),
    strictBounds, globals: [], stackPointer: undefined as unknown as MidGlobal, tables: [], funcs: [],
    call: fail, callIndirect: fail, memoryInit: fail, dataDrop: fail, tableInit: fail, elemDrop: fail, tableCopy: fail,
  };
  dv.setBigInt64(address, steps, true);
  let value: unknown = null;
  try {
    [value] = mod.run('f', [n], ctx) as unknown[];
  } catch (e) {
    assert(e instanceof Trap, String(e));
  }
  return { value, left: dv.getBigInt64(address, true) };
}

for (const place of [undefined, 4096])
  test(`limit: one step a block, the counter ${place === undefined ? 'in a page of its own' : `at ${place}`}`, () => {
    const p = program();
    const { address } = limitMid(p.mod, p.desc, place);
    p.mod.apply(tk.seq(tk.std.verifySSA, verifyMid));
    assert.equal(address, place ?? 65536);
    assert.deepEqual(p.desc.mems[0]!.limits, place === undefined ? { min: 2, max: 2 } : { min: 1, max: 1 });
    assert.deepEqual(run(p, address, 100n, 10), { value: 45, left: 88n });
    assert.deepEqual(run(p, address, 12n, 10), { value: 45, left: 0n }); // exactly enough
    assert.deepEqual(run(p, address, 11n, 10), { value: null, left: 0n });
    assert.deepEqual(run(p, address, 0n, 1), { value: null, left: 0n });
    // a target without a guard region checks the bounds before every access: there the check of the store traps
    p.mod.apply(boundsChecks);
    assert.deepEqual(run(p, address, 12n, 10, true), { value: 45, left: 0n });
    assert.deepEqual(run(p, address, 11n, 10, true), { value: null, left: 0n });
  });

test('limit: a place that is not free or a program without its own memory is refused', () => {
  const { mod, desc } = program();
  for (const place of [-8, 4, 65536]) assert.throws(() => limitMid(mod, desc, place), /no counter fits/);
  desc.mems = [];
  assert.throws(() => limitMid(mod, desc), /memory 0/);
});
