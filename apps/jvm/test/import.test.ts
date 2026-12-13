import assert from 'node:assert/strict';
import test from 'node:test';
import { mid } from '@go-go-golems/ctk-mid';
import { compileJvmMid } from '@go-go-golems/ctk-jvm';
import { ConstantWriter, Writer, writeClass } from '@go-go-golems/ctk-jvm/classfile';
import { importJvm } from '../src/index.ts';

// Hand-specified bytecode for the scalar importer. These unit fixtures omit
// stack maps. The JDK suite uses complete javac and CTK-generated classes.
function fixture(code: number[], maxStack = 2, maxLocals = 1) {
  return importJvm(writeClass('Input', new ConstantWriter(), [{
    name: 'score', isPublic: true, descriptor: '(I)I', code: new Uint8Array(code),
    maxStack, maxLocals, stackMaps: new Writer().u2(0),
  }]));
}

test('a nonempty operand stack joins on the selected arithmetic result', () => {
  const p = fixture([0x1a, 0x9c, 0, 9, 0x1a, 6, 0x64, 0xa7, 0, 6, 0x1a, 8, 0x60, 5, 0x68, 0xac]);
  for (const x of [-2147483648, -1, 0, 1073741819, 2147483647])
    assert.deepEqual(p.ir.run('score', [x], {}), [Math.imul(x < 0 ? x - 3 : x + 5, 2)]);
});

test('iinc and two carried locals in a loop with an empty operand stack', () => {
  const p = fixture([3, 0x3c, 0x1a, 0x9e, 0, 13, 0x1b, 0x1a, 0x60, 0x3c, 0x84, 0, 255, 0xa7, 255, 245, 0x1b, 0xac], 2, 2);
  const q = importJvm(compileJvmMid(p, 'Sum'));
  for (const n of [-1, 0, 1, 9]) {
    const expected = n < 0 ? 0 : n * (n + 1) / 2;
    assert.deepEqual(p.ir.run('score', [n], {}), [expected]);
    assert.deepEqual(q.ir.run('score', [n], {}), [expected]);
  }
});

test('bytecode PC zero can be a backedge destination', () => {
  const p = fixture([0x1a, 0x9c, 0, 9, 0x84, 0, 1, 0xa7, 255, 249, 0x1a, 0xac]);
  assert.deepEqual(p.ir.run('score', [-5], {}), [0]);
  assert.deepEqual(p.ir.run('score', [5], {}), [5]);
});

test('independent Mid with select, shifts and negative constants survives import', () => {
  const m = mid.program(), i = m.declare('bits', ['i32', 'i32'], ['i32']);
  m.exportFunction('bits', i);
  m.define(i, (b, x, y) => {
    const arithmetic = b['i32.shr_s'](x, y), logical = b['i32.shr_u'](x, y);
    const choice = b.select(arithmetic, logical, b['i32.lt_s'](y, b['i32.const'](0)));
    b.ret(b['i32.xor'](choice, b['i32.const'](-70000)));
  });
  const p = importJvm(compileJvmMid(m.finish(), 'Bits'));
  for (const y of [-33, -1, 0, 1, 32, 33])
    assert.deepEqual(p.ir.run('bits', [-7, y], {}), [(y < 0 ? -7 >> y : -7 >>> y) ^ -70000]);
});

test('reject invalid boundaries, bad local initialization, stack errors and idiv', () => {
  assert.throws(() => fixture([0xa7, 0, 1]), /destination/);
  assert.throws(() => fixture([0x1b, 0xac], 1, 2), /uninitialized/);
  assert.throws(() => fixture([0x1b, 0xac]), /invalid JVM local/);
  assert.throws(() => fixture([0x1a, 0xac], 0), /max_stack/);
  assert.throws(() => fixture([0x60, 0xac]), /underflow/);
  assert.throws(() => fixture([0x1a, 0x9a, 0, 4, 0x1a, 0x1a, 0xac]), /height mismatch/);
  assert.throws(() => fixture([0x1a, 2, 0x6c, 0xac]), /opcode 0x6c/);
});
