import assert from 'node:assert/strict';
import test from 'node:test';
import { mid, MidControl } from '@go-go-golems/ctk-mid';
import { compileJvmMid } from '../src/index.ts';
import { readClass } from '../src/classfile.ts';

test('emit public static exports and non-exported helpers with typed operands', () => {
  const m = mid.program();
  const f = m.declare('difference', ['i32', 'i32'], ['i32']);
  const g = m.declare('calc', ['i32'], ['i32']);
  m.exportFunction('score', g);
  m.define(g, (b, x) => b.ret(b.call(x, b['i32.const'](-100000), { func: f, ty: 'i32' })));
  m.define(f, (b, x, y) => b.ret(b['i32.sub'](x, y)));
  const cls = readClass(compileJvmMid(m.finish(), 'pkg/Calc'));
  const score = cls.methods.find(m => m.name === 'score')!;
  const helper = cls.methods.find(m => m.name === 'difference')!;
  assert.equal(score.isPublic, true);
  assert.equal(helper.isPublic, false);
  assert.equal(helper.descriptor, '(II)I');
  assert.ok(score.maxStack >= 2);
});

test('code generation preserves the Mid function and supports a join', () => {
  const m = mid.program();
  const f = m.declare('pick', ['i32'], ['i32']);
  m.define(f, (b, x) => {
    const ctl = new MidControl(b);
    const join = ctl.label('join', ['i32']);
    b.br(x, join.block.to(x), join.block.to(b['i32.const'](13)));
    const [value] = ctl.bind(join);
    b.ret(value);
  });
  const p = m.finish();
  compileJvmMid(p, 'Join');
  assert.deepEqual(p.ir.run('pick', [0], {}), [13]);
  assert.deepEqual(p.ir.run('pick', [-2], {}), [-2]);
});

test('unsupported trapping arithmetic is rejected', () => {
  const m = mid.program();
  const f = m.declare('div', ['i32'], ['i32']);
  m.define(f, (b, x) => b.ret(b['i32.div_s'](x, b['i32.const'](-1))));
  assert.throws(() => compileJvmMid(m.finish(), 'Div'), /i32.div_s/);
});

test('a backedge to entry resolves after the local initialization prologue', () => {
  const m = mid.program();
  const f = m.declare('retry', ['i32'], ['i32']);
  m.define(f, (b, x) => {
    const exit = b.block('exit');
    const zero = b['i32.sub'](x, x);
    b.br(zero, b.current.to(), exit.to());
    b.at(exit).ret(x);
  });
  const cls = readClass(compileJvmMid(m.finish(), 'Entry'));
  assert.equal(cls.methods.find(method => method.name === 'retry')!.maxLocals, 2);
});
