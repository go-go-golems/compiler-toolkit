// Computed goto (ctk-mid's goto.ts) on random CFGs: a goto for every switch, so the gotos of a function share their
// targets, pass them different arguments, and lead into blocks that jumps and branches enter too. What Mid's
// interpreter computes for them, the program must compute with a switch instead (legalizeMid), after the optimizer, as
// Wasm on V8, as RV32 code on the emulator, and as x86-64 code where the host runs it. CTK_RANDOM_CFGS sets how many
// graphs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import { computedGoto, createMid, legalizeMid, mid, verifyMid } from '@go-go-golems/ctk-mid';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { compileMid } from '@go-go-golems/ctk-backend';
import { EmuRuntime, compileRv32Mid } from '@go-go-golems/ctk-backend/rv32';
import { nativeInstance } from '@go-go-golems/ctk-run/instance';
import { hostTarget } from '@go-go-golems/ctk-run/native';
import { INPUTS, randomFunction } from './random-cfg.ts';

const COUNT = Number(process.env['CTK_RANDOM_CFGS'] ?? 300);
const type = { params: ['i32', 'i32', 'i32'], results: ['i32'] } as const;

/** the random functions that have a goto, in one program */
const p = mid.program({ ir: createMid().use(computedGoto) }), names: string[] = [];
for (let seed = 1; names.length < COUNT; seed++) {
  const name = `f${seed}`, probe = createMid().use(computedGoto).module() as unknown as typeof p.ir;
  randomFunction(seed, { mod: probe, name, index: 0 });
  if (!probe.fn(name).values().some(v => (v.kind as string) === 'goto')) continue;
  const index = p.declare(name, [...type.params], [...type.results]);
  randomFunction(seed, { mod: p.ir, name, index });
  p.exportFunction(name, index);
  names.push(name);
}
const program = p.finish();
const verified = (ir: typeof program.ir) => (ir.apply(tk.std.verifySSA), ir.apply(verifyMid), ir);
const results = (call: (name: string, args: [number, number, number]) => number) => names.map(n => INPUTS.map(args => call(n, args)));
const interpreted = (ir: typeof program.ir) => results((n, args) => (ir.run(n, args, { fuel: 1_000_000 }) as number[])[0]);
const want = interpreted(verified(program.ir));

test(`computed goto in ${COUNT} random CFGs: as a switch`, () => {
  const ir = program.ir.clone();
  ir.apply(legalizeMid);
  assert.ok(verified(ir).fns.every(f => f.values().every(v => !v.kind.startsWith('goto'))));
  assert.deepEqual(interpreted(ir), want);
});

test('computed goto in random CFGs: after the optimizer', () => {
  const ir = program.ir.clone();
  mid.standard.run(ir, {});
  assert.deepEqual(interpreted(verified(ir)), want);
});

test('computed goto in random CFGs: Wasm on V8', () => {
  const W = (globalThis as any).WebAssembly, inst = new W.Instance(new W.Module(wasmBinary(program))).exports;
  assert.deepEqual(results((n, args) => inst[n](...args)), want);
});

test('computed goto in random CFGs: RV32', () => {
  const out = compileRv32Mid(program.module, program.ir.clone(), { verify: true });
  // a goto that has one target is a jump
  assert.ok(out.funcs.filter(f => f.code.some(l => 'op' in l && l.op === 'jr')).length > COUNT / 2);
  const rt = new EmuRuntime({ checks: true }), inst = rt.instantiate(out.image, () => undefined);
  const call = (n: string, args: number[]) => Number(BigInt.asIntN(32, rt.call((inst.exports.get(n) as any).value, args.map(x => BigInt(x >>> 0)))[0]!));
  assert.deepEqual(results(call), want);
});

test('computed goto in random CFGs: x86-64', { skip: hostTarget() !== 'x64' }, () => {
  const n = nativeInstance(program);
  try {
    assert.deepEqual(results((f, args) => (n.invoke(f, args, type as any) as number[])[0]), want);
  } finally {
    n.close();
  }
});

test('computed goto in random CFGs: both native backends keep SSA form at every step', () => {
  assert.match(compileMid(program.module, program.ir.clone(), { target: 'x64', verify: true, checked: true }).asm, /jmp r11/);
  assert.doesNotMatch(compileMid(program.module, program.ir.clone(), { target: 'a64', verify: true }).asm, /jmp r11/); // a switch
});
