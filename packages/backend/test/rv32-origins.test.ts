// RV32 legalization makes every function again. On request each new value names the value it was rebuilt from.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createMid } from '@go-go-golems/ctk-mid';
import { legalize } from '../src/rv32/legal/legalize.ts';
import { compileRv32Mid } from '../src/rv32/compile.ts';
import { printAs } from '@go-go-golems/rv32';

function program() {
  const ir = createMid().module() as any;
  const fn = ir.fn('sum', ['x'], (b: any, x: any) => {
    const d = b['f64.convert_i32_s'](x);
    b.ret(b['f64.add'](d, d));
  });
  Object.assign(fn.meta, { params: ['i32'], results: ['f64'] });
  return ir;
}

test('legalized values keep their origins only on request', () => {
  const ir = program();
  const plain = legalize(ir.clone(), { verify: false }) as any;
  assert.ok(plain.fn('sum').values().every((v: any) => !v.origin().length));
  const kept = legalize(ir, { verify: false, keepOrigins: true }) as any;
  assert.equal(String(kept.fn('sum')), String(plain.fn('sum')), 'the same code');
  const helper = kept.fn('sum').values().find((v: any) => v.kind === 'helper' && v.attrs.sym === '__adddf3');
  // through the f64 pass, then the i64 pass, to mid
  assert.equal(helper.origin()[0].origin()[0], ir.fn('sum').values('f64.add')[0]);
  assert.match(helper.trace().toString(), /f64\.add/);
});

test('recording what each line was emitted for leaves the code as it is', () => {
  const shell = { types: [{ params: ['i32'], results: ['f64'] }], imports: [], funcs: [{ type: 0 }], tables: [], mems: [], tags: [], globals: [], exports: [], elems: [], datas: [], start: null } as any;
  const compile = (keepOrigins: boolean) => {
    const ir = program();
    Object.assign(ir.fn('sum').meta, { index: 0 });
    Object.assign(ir.meta, { imports: 0, types: shell.types, funcTypes: [0], fnNames: ['sum'], globals: [], tables: [], mems: [] });
    return compileRv32Mid(shell, ir, { keepOrigins });
  };
  const plain = compile(false);
  const kept = compile(true);
  assert.equal(plain.made, undefined);
  assert.equal(printAs(kept.funcs), printAs(plain.funcs));
  const { code } = kept.funcs[0];
  const values = new Set(kept.mir.fns[0].values());
  for (const line of code) {
    const made = kept.made!.get(line)!;
    assert.ok(made, JSON.stringify(line));
    if (made.value) assert.ok(values.has(made.value));
    if ('op' in line) assert.ok(made.value || made.part, JSON.stringify(line));
  }
  const call = code.find(l => 'sym' in l && l.sym === '__adddf3')!;
  assert.match(kept.made!.get(call)!.value!.trace().toString(), /f64\.add/);
  assert.ok(code.some(l => kept.made!.get(l)!.part === 'prologue') && code.some(l => kept.made!.get(l)!.part === 'epilogue'));
});
