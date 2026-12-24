// Tail calls through a table that never changes (ctk-backend's common/tables.ts), and by code address (tail.label and
// tail.goto, ctk-mid's goto.ts): on every engine they reach the same functions, trap for the same elements in the same
// words, and use no stack.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computedGoto, createMid, mid } from '@go-go-golems/ctk-mid';
import type { MidProgram } from '@go-go-golems/ctk-mid';
import { compileMid } from '@go-go-golems/ctk-backend';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { EmuRuntime, compileRv32Mid } from '@go-go-golems/ctk-backend/rv32';
import { instantiate } from '@go-go-golems/ctk-run';
import { nativeInstance } from '@go-go-golems/ctk-run/instance';
import { hostTarget } from '@go-go-golems/ctk-run/native';

const Mine = createMid().use(computedGoto);
const KINDS = ['through', 'byte', 'address'] as const;
const N = 5;

/**
 * A chain of tail calls: step k of N adds k + 1 to `sum` and calls the element that `next` says, n times. `through`: by
 * a tail.call_indirect; `byte`: the same with an index below 256, which needs no test; `address`: by tail.goto. The
 * table has the N steps, a function of another type, and an element that is null.
 */
function chain(kind: (typeof KINDS)[number]): MidProgram {
  const p = mid.program({ ir: Mine }), type = [['i32', 'i32', 'i32'], ['i32']] as ['i32'[], 'i32'[]], sig = p.typeIndex(...type);
  const steps = Array.from({ length: N }, (_, k) => (p.tableIndex(`step${k}`), p.declare(`step${k}`, ...type)));
  const other = p.declare('other', ['i32'], ['i32']), run = p.declare('run', ['i32', 'i32'], ['i32']);
  p.tableIndex('other');
  const go = (b: any, next: any, n: any, sum: any, element: any): void => {
    const to = { sig, table: 0 };
    if (kind === 'address') b['tail.goto'](next, n, sum, b['tail.label'](element, to), to);
    else b['tail.call_indirect'](next, n, sum, kind === 'byte' ? b['i32.and'](element, b['i32.const'](255)) : element, to);
    b.ret(b['i32.const'](0));
  };
  steps.forEach((f, k) =>
    p.define(f, (b, next, n, sum) => {
      const [more, done] = [b.block('more'), b.block('done')], one = b['i32.const'](1), all = b['i32.add'](sum, b['i32.const'](k + 1));
      b.br(n, more.to(), done.to());
      b.at(done).ret(all);
      b.at(more);
      // the last call goes to `next`, those before it around the steps
      const last = b['i32.eq'](n, one), around = b['i32.const']((k + 1) % N);
      go(b, next, b['i32.sub'](n, one), all, b.select(next, around, last));
    }),
  );
  p.define(other, (b, x) => b.ret(x));
  p.define(run, (b, next, n) => go(b, next, n, b['i32.const'](0), b['i32.const'](0)));
  p.exportFunction('run', run);
  const program = p.finish();
  program.module.tables[0].limits = { min: N + 2, max: N + 2 };
  return program;
}

type Run = (next: number, n: number) => number;
const engines: Record<string, (p: MidProgram) => { run: Run; close?: () => void }> = {
  interpreter: p => {
    const inst = instantiate(p) as any;
    return { run: (...xs) => inst.invoke('run', xs)[0] };
  },
  V8: p => {
    const W = (globalThis as any).WebAssembly;
    return { run: new W.Instance(new W.Module(wasmBinary(p))).exports.run };
  },
  RV32: p => {
    const rt = new EmuRuntime({ checks: true }), inst = rt.instantiate(compileRv32Mid(p.module, p.ir.clone(), { verify: true }).image, () => undefined);
    return { run: (...xs) => Number(BigInt.asIntN(32, rt.call((inst.exports.get('run') as any).value, xs.map(x => BigInt(x >>> 0)))[0]!)) };
  },
  ...(hostTarget() === 'x64' ? { 'x86-64': (p: MidProgram) => {
    const n = nativeInstance(p);
    return { run: (next: number, k: number) => (n.invoke('run', [next, k], { params: ['i32', 'i32'], results: ['i32'] }) as number[])[0], close: () => n.close() };
  } } : {}),
};
/** what trap it was, in every engine's words */
const trap = (e: any): string =>
  /signature|type mismatch/.test(e.message) ? 'type' : /uninitialized|null|undefined element \(func/.test(e.message) ? 'null' : /undefined|out of bounds/.test(e.message) ? 'range' : String(e);

for (const kind of KINDS) for (const [engine, make] of Object.entries(engines)) test(`tail calls ${kind === 'address' ? 'by address' : kind === 'byte' ? 'by a byte' : 'through a table'}: ${engine}`, () => {
  const { run, close } = make(chain(kind));
  try {
    const at = (next: number, n: number): number | string => { try { return run(next, n); } catch (e) { return trap(e); } };
    for (let k = 0; k < N; k++) assert.equal(at(k, 1), 1 + (k + 1));
    // 100,000 calls, in a stack that has no room for them
    assert.equal(at(3, 100_000), (100_000 / N) * 15 + 4);
    assert.equal(at(N, 1), 'type');
    if (engine !== 'V8') assert.equal(at(N + 1, 1), 'null'); // V8 says that a null element has no signature
    for (const k of [N + 2, 200, 255]) assert.equal(at(k, 1), 'range');
    if (kind !== 'byte') for (const k of [256, 0x7fffffff, -1]) assert.equal(at(k, 1), 'range');
    assert.equal(at(2, 1), 4);
  } finally {
    close?.();
  }
});

test('x86-64: what is left at a tail call', { skip: hostTarget() !== 'x64' }, () => {
  /** the instructions from the load or computation of the target on, in step0 */
  const step = (kind: (typeof KINDS)[number], edit?: (p: MidProgram) => void): string => {
    const p = chain(kind);
    edit?.(p);
    const asm = compileMid(p.module, p.ir.clone()).asm, at = asm.indexOf('__ctkw_f0:');
    return asm.slice(at, asm.indexOf('.size __ctkw_f0', at));
  };
  assert.match(step('through'), /cmp eax, 7\n  jae \S+\n  lea r11, \[rip \+ __ctkw_code_0_0\]\n  jmp QWORD PTR \[r11 \+ rax\*8\]/);
  assert.match(step('byte'), /\n  lea r11, \[rip \+ __ctkw_code_0_0\]\n  jmp QWORD PTR \[r11 \+ rax\*8\]/);
  assert.doesNotMatch(step('byte'), /cmp eax, 7/);
  assert.match(step('address'), /\n  lea r11, \[rip \+ __ctkw_text_start\]\n  add r11, rax\n  jmp r11/);
  // a table that another module can write has no code table
  for (const kind of KINDS) assert.doesNotMatch(step(kind, p => p.module.exports.push({ kind: 'table', index: 0, name: 't' })), /__ctkw_code/);
});

test('x86-64: a table that others can write is looked up and checked at each call', { skip: hostTarget() !== 'x64' }, () => {
  for (const kind of KINDS) {
    const p = chain(kind);
    p.module.exports.push({ kind: 'table', index: 0, name: 't' });
    const { run, close } = engines['x86-64'](p);
    try {
      assert.equal(run(3, 100_000), (100_000 / N) * 15 + 4, kind);
      for (const [element, what] of [[N, 'type'], [N + 1, 'null'], [N + 2, 'range'], [255, 'range']] as const) assert.throws(() => run(element, 1), e => trap(e) === what, `${kind} ${element}`);
    } finally {
      close?.();
    }
  }
});

test('RV32 refuses the tail calls it has no code for', () => {
  const shared = chain('through');
  shared.module.exports.push({ kind: 'table', index: 0, name: 't' });
  assert.throws(() => compileRv32Mid(shared.module, shared.ir.clone()), /goes through a table of the module's own functions that never changes/);
  const p = mid.program(), many = Array<'i32'>(9).fill('i32'), f = p.declare('f', many, ['i32']);
  p.define(f, (b, ...xs) => (b['tail.call'](...xs, { func: f }), b.ret(xs[0])));
  p.exportFunction('f', f);
  const q = p.finish();
  assert.throws(() => compileRv32Mid(q.module, q.ir.clone()), /passes its arguments in registers, and these do not fit/);
});

test('RV32 loads goto labels on both sides of the signed 12-bit displacement limit', () => {
  const p = mid.program({ ir: Mine }), run = p.declare('run', ['i32', 'i32'], ['i32']);
  const firstLarge = 2048 / 4;
  p.define(run, (b, large) => {
    const blocks = Array.from({ length: firstLarge + 1 }, (_, i) => b.block(`case${i}`));
    const label = (i: number) => b['goto.label']({ case: i });
    b.goto(b.select(label(firstLarge), label(firstLarge - 1), large), blocks.map((block, i) => [i, block.to()]));
    blocks.forEach((block, i) => {
      b.at(block);
      b.ret(b['i32.const'](i));
    });
  });
  p.exportFunction('run', run);
  const h = engines.RV32(p.finish());
  assert.equal(h.run(0, 0), firstLarge - 1);
  assert.equal(h.run(1, 0), firstLarge);
});
