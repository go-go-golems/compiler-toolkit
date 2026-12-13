import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createMid } from '@go-go-golems/ctk-mid';
import type { FuncType, WasmModule } from '@go-go-golems/ctk-mid';
import { compileMid } from '../src/compile.ts';

test('native selectors accept standard operations from a private Mid definition', () => {
  const sig: FuncType = { params: [], results: ['i32'] };
  const m: WasmModule = {
    types: [sig], funcs: [0], names: new Map([[0, 'answer']]), exports: [{ name: 'answer', kind: 'func', index: 0 }],
    imports: [], tables: [], mems: [], globals: [], tags: [], start: null, elems: [], dataCount: null, codes: [], datas: [], customs: [],
  };
  for (const target of ['x64', 'a64'] as const) {
    const ir = createMid().module();
    Object.assign(ir.meta, { types: m.types, fnNames: ['answer'], funcTypes: [sig], imports: 0, globals: [], tables: [] });
    const f = ir.fn('answer', [], b => b.ret(b['i32.const'](42)));
    Object.assign(f.meta, { ...sig, index: 0, locals: [] });
    assert.ok(compileMid(m, ir, { target, verify: true }).asm.length);
  }
});
