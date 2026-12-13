// RV32 legalization makes every function again. On request each new value names the value it was rebuilt from.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createMid } from '@go-go-golems/ctk-mid';
import { legalize } from '../src/rv32/legal/legalize.ts';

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
