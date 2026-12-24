// The interpreters made from the meanings (src/machine.ts): each way to decode and to find the next handler, on random
// programs of the test IR, against running the program with its ops' own evals. On Mid's interpreter, V8, the RV32
// emulator, and the host where that is x86-64. CTK_MACHINE_PROGRAMS sets how many programs (default 40).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileRv32Mid, EmuRuntime } from '@go-go-golems/ctk-backend/rv32';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { mid } from '@go-go-golems/ctk-mid';
import { tk } from '@go-go-golems/compiler-toolkit';
import { means } from '../src/means.ts';
import type { MidProgram } from '@go-go-golems/ctk-mid';
import { instantiate } from '@go-go-golems/ctk-run';
import { nativeInstance } from '@go-go-golems/ctk-run/instance';
import { hostTarget } from '@go-go-golems/ctk-run/native';
import { assemble, machineOf } from '../src/code.ts';
import type { Code, Machine } from '../src/code.ts';
import { random, sample } from '../src/compare.ts';
import { GotoMid, addressed, interpreter, withMemory } from '../src/machine.ts';
import type { InterpreterOptions } from '../src/machine.ts';
import { Dsp } from './dsp.ts';
import { randomDsp } from './programs.ts';

const N = Number(process.env['CTK_MACHINE_PROGRAMS'] ?? 40);
const AT = { code: 1024, map: 0x8000, wide: 0x10000, registers: 0x60000, labels: 0x70000 };
const STYLES: InterpreterOptions[] = [
  ...(['each', 'ahead'] as const).flatMap(decode => (['shared', 'own', 'tail'] as const).map(next => ({ decode, next }))),
  { decode: 'ahead', next: 'goto' }, { decode: 'ahead', next: 'tailgoto' },
];

/** the interpreter's functions, called with i32s, and a word of memory written */
interface Host {
  call(name: string, ...args: number[]): number;
  poke(at: number, x: number): void;
  close?(): void;
}
const HOSTS: Record<string, (p: MidProgram) => Host> = {
  interpreter(p) {
    const inst = instantiate(p) as any;
    return { call: (f, ...args) => inst.invoke(f, args)[0], poke: (at, x) => inst.mems[0].dv.setInt32(at, x, true) };
  },
  V8(p) {
    const W = (globalThis as any).WebAssembly, x = new W.Instance(new W.Module(wasmBinary(p))).exports, dv = new DataView(x.memory.buffer);
    return { call: (f, ...args) => x[f](...args), poke: (at, v) => dv.setInt32(at, v, true) };
  },
  RV32(p) {
    const rt = new EmuRuntime({ checks: true }), inst = rt.instantiate(compileRv32Mid(p.module, p.ir.clone()).image, () => undefined), u8 = inst.mem!.region.bytes;
    const dv = new DataView(u8.buffer, u8.byteOffset);
    return {
      call: (f, ...args) => Number(BigInt.asIntN(32, rt.call((inst.exports.get(f) as any).value, args.map(a => BigInt(a >>> 0)))[0] ?? 0n)),
      poke: (at, x) => dv.setInt32(at, x, true),
    };
  },
  ...(hostTarget() === 'x64' ? { 'x86-64'(p: MidProgram): Host {
    const n = nativeInstance(p), results: Record<string, number> = { run: 1 };
    const call = (f: string, ...args: number[]) => (n.invoke(f, args, { params: Array(args.length).fill('i32'), results: Array(results[f] ?? 0).fill('i32') } as any) as number[])[0];
    return { call, poke: (at, x) => void call('poke', at, x), close: () => n.close() };
  } } : {}),
};

/** the interpreter in a program that can write its memory */
function programOf(machine: Machine, style: InterpreterOptions, optimize: boolean): MidProgram {
  const p = withMemory(16, addressed(style.next) ? GotoMid : undefined), poke = p.declare('poke', ['i32', 'i32'], []);
  p.define(poke, (b, at, x) => (b['i32.store'](at, x, { offset: 0, align: 2 }), b.ret()));
  p.exportFunction('poke', poke);
  const program = interpreter(machine, { ...style, into: p });
  if (optimize) mid.standard.run(program.ir, {});
  return program;
}
function load(h: Host, style: InterpreterOptions, code: Code): void {
  const size = code.bytes.length, padded = new Uint8Array((size + 3) & ~3);
  padded.set(code.bytes);
  const dv = new DataView(padded.buffer);
  for (let k = 0; k < padded.length; k += 4) h.poke(AT.code + k, dv.getInt32(k, true));
  if (style.next === 'goto') h.call('run', 0, AT.labels);
  if (style.decode === 'ahead') h.call('decode', AT.code, size, AT.wide, AT.map, AT.labels);
}

for (const [host, start] of Object.entries(HOSTS)) for (const more of [false, true]) test(`${host}: every interpreter${more ? ' with constant operands and fused branches, optimized,' : ''} computes what the program does`, () => {
  const machine = machineOf(Dsp as any, more ? { immediates: true, branches: true } : {}), pick = random(more ? 5 : 3);
  const programs = Array.from({ length: N }, () => randomDsp(pick)).map(mod => {
    const inputs = Array.from({ length: 4 }, () => [sample('i32', pick), sample('i32', pick)] as number[]);
    const want = inputs.map(xs => { try { return mod.run('f', xs) as number; } catch { return 'trap'; } });
    return { mod, code: assemble(machine, mod.fn('f')), inputs, want };
  });
  for (const style of STYLES) {
    const h = start(programOf(machine, style, more));
    try {
      for (const { mod, code, inputs, want } of programs) {
        load(h, style, code);
        const got = inputs.map(xs => {
          code.params.forEach((r, k) => h.poke(AT.registers + machine.slot * r, xs[k]));
          try { return h.call('run', style.decode === 'ahead' ? AT.wide : AT.code, AT.registers); } catch { return 'trap'; }
        });
        assert.deepEqual(got, want, `${style.decode}/${style.next}\n${mod.fn('f')}\n${code.listing.join('\n')}`);
      }
    } finally {
      h.close?.();
    }
  }
});

test('code addresses need a word of their own in the code', () => {
  for (const next of ['goto', 'tailgoto'] as const) assert.throws(() => interpreter(machineOf(Dsp as any), { next }), /goes with decode: 'ahead'/);
});

test('generated handlers use primitive booleans for JavaScript choices', () => {
  const ir = tk.ir('comparison').use(tk.frag.edges)
    .op('compare', means({ args: 2, attrs: { signed: 'bool' } }, ({ i32 }, [x, y], { signed }) =>
      signed ? i32.lt_s(x, y) : i32.lt_u(x, y)));
  const machine = machineOf(ir as any);
  for (const style of STYLES) {
    const h = HOSTS.V8(programOf(machine, style, false));
    for (const signed of [false, true]) {
      const mod = ir.module();
      mod.fn('f', ['x', 'y'], (b, x, y) => b.ret(b.compare(x, y, { signed })));
      const code = assemble(machine, mod.fn('f'));
      load(h, style, code);
      const inputs = [-1, 1];
      code.params.forEach((r, i) => h.poke(AT.registers + machine.slot * r, inputs[i]));
      assert.equal(h.call('run', style.decode === 'ahead' ? AT.wide : AT.code, AT.registers), mod.run('f', inputs));
    }
  }
});

test('a numeric attribute cannot silently become a truthy object', () => {
  const ir = tk.ir('choice').op('pick', means({ args: 2, attrs: { mode: 'i32' } }, (_, [x, y], { mode }) => mode ? x : y));
  assert.throws(() => machineOf(ir as any), /pick needs wordAttrs/);
});

test('an absent optional flag cannot silently become false', () => {
  const ir = tk.ir('optional').op('flag', means({ attrs: { flag: 'bool?' } }, (_, __, { flag }) => flag === undefined ? -1 : Number(flag)));
  assert.throws(() => machineOf(ir as any), /flag has optional attributes/);
});
