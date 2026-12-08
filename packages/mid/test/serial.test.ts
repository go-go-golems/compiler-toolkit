// A module in mid as text and back (serial.ts): the copy prints and runs as the original, block parameters, a switch,
// i64 and v128 constants and the module's description included, also when a block comes before the block that
// defines its operands.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import type { AnyBuilder } from '@go-go-golems/compiler-toolkit';
import { Mid, SsaBuilder, V128_ZERO, readMid, writeMid } from '@go-go-golems/ctk-mid';
import type { WasmModule } from '@go-go-golems/ctk-mid';

test('a module survives writeMid and readMid', () => {
  const mod = Mid.module();
  // f(n): s = 0; for (i = 0; i < n; i++) switch (i & 3) { case 0: s += 1; break; case 1: s += 10n; … } return s
  // (variables: 0 n, 1 i, 2 s: i64)
  const fn = mod.fn('f', [null], (b0, n) => {
    const b = b0 as unknown as AnyBuilder;
    const ssa = new SsaBuilder(b, ['i32', 'i32', 'i64']);
    ssa.writeVar(0, ssa.entry, n);
    // `step` is created before `head` and `body`: in the function's block order it precedes the blocks that define
    // what it reads, so reading the text back in that order would use values before their definitions
    const step = ssa.newBlock('step'),
      head = ssa.newBlock('head'),
      body = ssa.newBlock('body'),
      exit = ssa.newBlock('exit');
    const arms = [ssa.newBlock('a0'), ssa.newBlock('a1'), ssa.newBlock('a2')];
    b.jump(head.to());
    ssa.edgesOut();
    b.at(head);
    b.br(b['i32.lt_s'](ssa.readVar(1, head), ssa.readVar(0, head)), body.to(), exit.to());
    ssa.edgesOut();
    ssa.seal(body);
    ssa.seal(exit);
    b.at(body);
    const k = b['i32.and'](ssa.readVar(1, body), b['i32.const'](3));
    b.switch(k, arms.slice(0, 2).map((a, j) => [j, a.to()]), arms[2].to());
    ssa.edgesOut();
    arms.forEach((a, j) => {
      ssa.seal(a);
      b.at(a);
      ssa.writeVar(2, a, b['i64.add'](ssa.readVar(2, a), b['i64.const']([1n, 10n, 0x1_0000_0000n][j])));
      b.jump(step.to());
      ssa.edgesOut();
    });
    ssa.seal(step);
    b.at(step);
    ssa.writeVar(1, step, b['i32.add'](ssa.readVar(1, step), b['i32.const'](1)));
    b.jump(head.to());
    ssa.edgesOut();
    ssa.seal(head);
    b.at(exit);
    b.ret(ssa.readVar(2, exit));
  });
  Object.assign(fn.meta, { index: 0, params: ['i32'], results: ['i64'], locals: [] });
  mod.fn('v', [], b => b.ret(b['v128.const'](V128_ZERO)));
  Object.assign(mod.meta, { fnNames: ['f', 'v'] });
  fn.apply(tk.std.verifySSA);
  const module = { types: [], imports: [], funcs: [0, 0], tables: [], mems: [], tags: [], globals: [], exports: [], elems: [], datas: [{ mode: 'active', offset: 1024, bytes: new Uint8Array([1, 2, 255]) }], codes: [], names: new Map([[0, 'f']]) } as unknown as WasmModule;

  const text = writeMid(module, mod);
  const back = readMid(text);
  back.ir.fn('f').apply(tk.std.verifySSA);
  assert.equal(String(back.ir.fn('f')).replace(/%\d+/g, '%'), String(fn).replace(/%\d+/g, '%'));
  for (const n of [0, 1, 5, 12]) assert.deepEqual(back.ir.run('f', [n]), mod.run('f', [n]), `f(${n})`);
  assert.deepEqual(back.ir.run('v', []), [V128_ZERO]);
  assert.deepEqual(back.ir.fn('f').meta, fn.meta);
  assert.deepEqual(back.ir.meta, mod.meta);
  assert.deepEqual(back.module, module);
  assert.equal(writeMid(back.module, back.ir), text);
});

test('readMid refuses text in another format', () => {
  assert.throws(() => readMid('{"format":"wasm"}'), /not ctk-mid\/1/);
});
