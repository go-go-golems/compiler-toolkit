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
    const recorded = new Map<number, string>();
    const result = compileMid(m, ir, { target, verify: true, onInstruction(line, v) {
      assert.equal(v.fn.name, 'answer');
      recorded.set(line, v.kind);
    } });
    const lines = result.asm.split('\n');
    assert.ok(recorded.size);
    for (const line of recorded.keys()) assert.match(lines[line], /^  [a-z]/);
    assert.ok([...recorded.keys()].some(line => /\b(42|0x2a)\b/i.test(lines[line])));
  }
});
