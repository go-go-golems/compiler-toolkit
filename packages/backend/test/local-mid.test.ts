import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createMid, mid } from '@go-go-golems/ctk-mid';
import type { FuncType, WasmModule } from '@go-go-golems/ctk-mid';
import { compileMid, nativePreparation } from '../src/compile.ts';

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

test('native preparation preserves legalization and checked memory for either target order', () => {
  const m = mid.program({ mems: [{ limits: { min: 1 } }] });
  const read = m.declare('read', ['i32'], ['i32']);
  m.define(read, (b, x) => b.ret(b['i32.load'](b['ptr.fromint'](x), { offset: 4, align: 2 })));
  m.exportFunction('read', read);
  const { ir, module } = m.finish();
  const owner = mid.replay(ir);
  for (const strategy of [mid.baseline, mid.standard.derive('edited').use(p => p.steps().get('function/licm').disable())] as const) {
    const source = owner.run(strategy).module;
    for (const target of ['x64', 'a64', 'a64', 'x64'] as const) {
      const privateIR = source.clone();
      const opts = { target, opt: strategy !== mid.baseline, checked: true, verify: true };
      const phases = nativePreparation(opts).steps().map(p => p.name);
      if (!opts.opt) assert.deepEqual(phases, ['legalize', 'bounds']);
      else {
        assert.equal(phases.includes('retdup'), target === 'x64');
        assert.ok(phases.includes('optimize-checks'));
      }
      const result = compileMid(module, privateIR, opts);
      assert.ok('checks' in result.times && 'legalize' in result.times);
      assert.equal(privateIR.fn('read').values('ptr.fromint').length, 0);
      assert.equal(privateIR.fn('read').values('mem.check').length, 1);
      assert.equal(source.meta.boundsChecked, undefined);
    }
  }
  const split = nativePreparation({ opt: false, splitBranches: true });
  assert.deepEqual(split.steps().map(p => p.name), ['legalize', 'branches']);
  assert.equal(ir.fn('read').values('ptr.fromint').length, 1);
  assert.equal(ir.fn('read').values('mem.check').length, 0);
});
