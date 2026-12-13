// The Output view reads functions, branches and register writers from a listing's text.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { OutputResult } from '../src/adapter.ts';
import { functionRange, jumpsOf, kindOf, lanesOf, parseRow, shortLabels, writerOf } from '../src/page/listing.ts';

const output = (text: string, index: Record<string, number>): OutputResult => ({ target: 'x64', text, index, trace: { stages: [], functions: {} }, ms: 0 });

test('a function ends at its .size, or before the next one and its directives', () => {
  const o = output(['f1:', '  ret', '  .size f1, .-f1', '  .globl f2', 'f2:', '  nop', '  .p2align 4', 'f3:', '  ret'].join('\n'), { a: 0, b: 4, c: 7 });
  assert.deepEqual(functionRange(o, 'a'), { start: 0, end: 2 });
  assert.deepEqual(functionRange(o, 'b'), { start: 4, end: 6 });
  assert.deepEqual(functionRange(o, 'c'), { start: 7, end: 9 });
  assert.equal(functionRange(o, 'toString'), null);
});

test('operations, operands and labels of each listing', () => {
  assert.deepEqual(parseRow('\taddi\tt6, s10, -31', 'rv32'), { kind: 'code', op: 'addi', args: 't6, s10, -31' });
  assert.deepEqual(parseRow('  cvtsi2sd xmm0, ecx', 'x64'), { kind: 'code', op: 'cvtsi2sd', args: 'xmm0, ecx' });
  assert.equal(parseRow('.Lf309.b0:', 'rv32').kind, 'label');
  assert.equal(parseRow('  .p2align 4', 'x64').kind, 'text');
  assert.deepEqual(parseRow('  8  JumpIfFalse [25]', 'bytecode'), { kind: 'code', at: '8', op: 'JumpIfFalse', args: '[25]' });
  assert.equal(shortLabels('a0, .Lf309.b8'), 'a0, b8');
  assert.equal(shortLabels('.L__ctkw_f309_2'), 'L2');
  const kinds = (target: string, ...lines: string[]) => lines.map(l => kindOf(parseRow(l, target)));
  assert.deepEqual(kinds('rv32', '\tlw\ta0, 0(sp)', '\tbltu\ta0, a1, x', '\tcall\tf', '\tli\ta0, 1', '\tsub\ta0, a0, a1', '\tsll\ta0, a0, a1'), ['memory', 'control', 'call', 'constant', 'value', 'value']);
  assert.deepEqual(kinds('x64', '  mov rax, [r15]', '  lea rax, [rax + 1]', '  jne .L1', '  bsf eax, ecx'), ['memory', 'value', 'control', 'value']);
  assert.deepEqual(kinds('a64', '  ldr x0, [x1]', '  b.ne .L1', '  bl f'), ['memory', 'control', 'call']);
});

test('branches and their columns: a loop next to the code, spans that overlap apart', () => {
  const rows = ['f:', '.b1:', '  beqz a0, .b3', '  beqz a1, .b2', '  nop', '.b2:', '  j .b1', '.b3:', '  ret'].map(l => parseRow(l, 'rv32'));
  const jumps = jumpsOf(rows, undefined, 0);
  assert.deepEqual(jumps, [{ from: 2, to: 7 }, { from: 3, to: 5 }, { from: 6, to: 1 }]);
  assert.deepEqual(lanesOf(jumps, 6).map(l => [l.to, l.lane]), [[1, 0], [5, 1], [7, 2]]);
  assert.deepEqual(lanesOf(jumps, 1).map(l => l.to), [1]);
});

test('the writer of a register: in the block, and a call for its results only', () => {
  const rows = ['.b0:', '  li s0, 1', '  li t0, 2', '  call f', '  mv a2, a0', '.b1:', '  mv a3, a2'].map(l => parseRow(l, 'rv32'));
  const code = { 1: { writes: ['s0'] }, 2: { writes: ['t0'] }, 3: {}, 4: { writes: ['a2'] }, 6: { writes: ['a3'] } };
  const of = (at: number, reg: string) => writerOf(rows, code, 0, at, reg);
  assert.deepEqual([of(4, 'a0'), of(4, 's0'), of(4, 't0'), of(6, 'a2')], [3, 1, null, null]);
});
