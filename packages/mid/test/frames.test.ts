// The interpreter's stack objects across calls (facts.ts): a frame that has returned leaves its slots' memory to the
// next call, and `inbounds` must then be checked against the new slots only (CTK-015 phase 3 found a returned frame's
// slots still listed above the stack pointer, where a later, shallower call's slot overlapped them).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder } from '@go-go-golems/compiler-toolkit';
import { Mid, UBError, legalizeMid } from '@go-go-golems/ctk-mid';
import type { MidGlobal, MidRuntime } from '@go-go-golems/ctk-mid';

/** one page of memory, global 0 the stack pointer */
function runtime(): MidRuntime {
  const buf = new ArrayBuffer(65536);
  const u8 = new Uint8Array(buf),
    dv = new DataView(buf);
  const globals: MidGlobal[] = [{ value: 32768 }];
  const fail = () => {
    throw new Error('not in this test');
  };
  return {
    mem0: () => ({ u8, dv, size: buf.byteLength, pages: 1, grow: () => -1, fill: fail, copyWithin: fail }),
    strictBounds: false,
    globals,
    stackPointer: globals[0],
    tables: [],
    funcs: [],
    call: fail,
    callIndirect: fail,
    memoryInit: fail,
    dataDrop: fail,
    tableInit: fail,
    elemDrop: fail,
    tableCopy: fail,
  };
}

test("a returned frame's slots are gone when a later call's slot takes their memory", () => {
  const mod = Mid.module();
  // deep(): two 16-byte slots, written, given back
  const deep = mod.fn('deep', [], b0 => {
    const b = b0 as unknown as AnyBuilder;
    const fp = b['frame.enter']();
    for (const s of [b['stack.slot'](fp, { size: 16, align: 16 }), b['stack.slot'](fp, { size: 16, align: 16 })])
      b['i32.store'](s, b['i32.const'](1), { offset: 0, align: 2 });
    b['frame.leave'](fp);
    b.ret();
  });
  // big(k): a 64-byte slot; p = slot + 32, then p + k, both inbounds, and a load there
  const big = mod.fn('big', [null], (b0, k) => {
    const b = b0 as unknown as AnyBuilder;
    const fp = b['frame.enter']();
    const s = b['stack.slot'](fp, { size: 64, align: 16 });
    const p = b['ptr.add'](s, b['i32.const'](32), { inbounds: true });
    const q = b['ptr.add'](p, k, { inbounds: true });
    const v = b['i32.load'](q, { offset: 0, align: 2 });
    b['frame.leave'](fp);
    b.ret(v);
  });
  Object.assign(deep.meta, { index: 0, params: [], results: [] });
  Object.assign(big.meta, { index: 1, params: ['i32'], results: ['i32'] });
  Object.assign(mod.meta, {
    fnNames: ['deep', 'big'],
    funcTypes: [{ params: [], results: [] }, { params: ['i32'], results: ['i32'] }],
    types: [],
    imports: 0,
    globals: [{ type: 'i32', mutable: true }],
    tables: [],
    stackPointer: 0,
  });
  mod.apply(tk.std.verifySSA);
  const ctx = runtime();
  // deep() as if called from a frame 32 bytes down: its slots are [32720, 32736) and [32704, 32720)
  ctx.stackPointer!.value = 32768 - 32;
  mod.run('deep', [], ctx);
  ctx.stackPointer!.value = 32768;
  // big's slot is [32704, 32768): p = 32736, the end of deep's first slot; p + 8 is in big's slot
  assert.deepEqual(mod.run('big', [8], ctx), [0]);
  assert.throws(() => mod.run('big', [40], ctx), UBError, 'p + 40 is past the end of the 64-byte slot');
});

test("legalizeMid: an access at a slot reads the frame pointer with the slot's offset; other uses add it in their own block", () => {
  const mod = Mid.module();
  // f(c): slots a (8 bytes) and b (4 bytes); a[1] = 5, b = 7; if c: a[0] = &b, return *a[0]; else return a[1] + b
  const f = mod.fn('f', [null], (b0, c) => {
    const b = b0 as unknown as AnyBuilder;
    const t = b.block('t'), e = b.block('e');
    const fp = b['frame.enter']();
    const sa = b['stack.slot'](fp, { size: 8, align: 8 });
    const sb = b['stack.slot'](fp, { size: 4, align: 4 });
    b['i32.store'](sa, b['i32.const'](5), { offset: 4, align: 2 });
    b['i32.store'](sb, b['i32.const'](7), { offset: 0, align: 2 });
    b.br(c, t.to(), e.to()).at(t);
    b['i32.store'](sa, b['ptr.toint'](sb), { offset: 0, align: 2 });
    const d = b['i32.load'](b['ptr.fromint'](b['i32.load'](sa, { offset: 0, align: 2 })), { offset: 0, align: 2 });
    b['frame.leave'](fp);
    b.ret(d);
    b.at(e);
    const r = b['i32.add'](b['i32.load'](sa, { offset: 4, align: 2 }), b['i32.load'](sb, { offset: 0, align: 2 }));
    b['frame.leave'](fp);
    b.ret(r);
  });
  Object.assign(f.meta, { index: 0, params: ['i32'], results: ['i32'] });
  Object.assign(mod.meta, {
    fnNames: ['f'], funcTypes: [{ params: ['i32'], results: ['i32'] }], types: [], imports: 0,
    globals: [{ type: 'i32', mutable: true }], tables: [], stackPointer: 0,
  });
  mod.apply(tk.std.verifySSA);
  assert.deepEqual([0, 1].map(c => mod.run('f', [c], runtime())), [[12], [7]]);
  const opt = mod.clone();
  opt.apply(tk.seq(legalizeMid, tk.std.verifySSA));
  assert.deepEqual([0, 1].map(c => opt.run('f', [c], runtime())), [[12], [7]]);
  const g = opt.fn('f') as any;
  const blk = (n: string) => g.blocks.find((x: any) => x.name === n);
  const accesses = (n: string) => (blk(n).values() as any[]).filter(v => /^i32\.(load|store)$/.test(v.kind));
  // a is at offset 0 and b at 8 (falling alignment): every access to them reads the frame pointer itself
  const fp = accesses(g.entry.name)[0].args[0];
  assert.deepEqual(accesses(g.entry.name).map(v => [v.args[0] === fp, v.attrs.offset]), [[true, 4], [true, 8]]);
  assert.deepEqual(accesses('e').map(v => [v.args[0] === fp, v.attrs.offset]), [[true, 4], [true, 8]]);
  // b's address as a number: fp + 8, made in block t, where it is used, not in the entry
  const adds = (g.values() as any[]).filter(v => v.kind === 'i32.add' && v.args[0] === fp && v.args[1].attrs.value === 8);
  assert.deepEqual(adds.map(v => v.block.name), ['t']);
});

test("a block taken by moving the stack pointer down (C's alloca) is no returned frame's slot (CTK-018)", () => {
  // wasi-libc's printf left its frames' slots below main's; a later alloca's block lay on them, and musl's strlen,
  // stepping through the block with inbounds, crossed one of their ends: POISON. global.set of the stack pointer to a
  // lower value now drops what was below it.
  const mod = Mid.module();
  const deep = mod.fn('deep', [], b0 => {
    const b = b0 as unknown as AnyBuilder;
    const fp = b['frame.enter']();
    for (const s of [b['stack.slot'](fp, { size: 16, align: 16 }), b['stack.slot'](fp, { size: 16, align: 16 })])
      b['i32.store'](s, b['i32.const'](1), { offset: 0, align: 2 });
    b['frame.leave'](fp);
    b.ret();
  });
  // blk(k): sp = (sp - 64) & -16, p = sp + 16 (no fact), then p + k inbounds and a load there; the stack pointer back
  const blk = mod.fn('blk', [null], (b0, k) => {
    const b = b0 as unknown as AnyBuilder;
    const sp0 = b['global.get']({ global: 0, ty: 'i32' });
    const sp = b['i32.and'](b['i32.sub'](sp0, b['i32.const'](64)), b['i32.const'](-16));
    b['global.set'](sp, { global: 0 });
    const p = b['ptr.add'](b['ptr.fromint'](sp), b['i32.const'](16));
    const q = b['ptr.add'](p, k, { inbounds: true });
    const v = b['i32.load'](q, { offset: 0, align: 2 });
    b['global.set'](sp0, { global: 0 });
    b.ret(v);
  });
  Object.assign(deep.meta, { index: 0, params: [], results: [] });
  Object.assign(blk.meta, { index: 1, params: ['i32'], results: ['i32'] });
  Object.assign(mod.meta, {
    fnNames: ['deep', 'blk'],
    funcTypes: [{ params: [], results: [] }, { params: ['i32'], results: ['i32'] }],
    types: [],
    imports: 0,
    globals: [{ type: 'i32', mutable: true }],
    tables: [],
    stackPointer: 0,
  });
  mod.apply(tk.std.verifySSA);
  const ctx = runtime();
  // deep()'s slots [32720, 32736) and [32704, 32720), returned; the block is [32704, 32768), p = 32720
  ctx.stackPointer!.value = 32768 - 32;
  mod.run('deep', [], ctx);
  ctx.stackPointer!.value = 32768;
  // p + 20 = 32740: past the end of deep's first slot, inside the block
  assert.deepEqual(mod.run('blk', [20], ctx), [0]);
});
