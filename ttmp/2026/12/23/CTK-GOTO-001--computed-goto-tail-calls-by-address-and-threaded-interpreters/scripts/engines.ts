// engines.ts: the interpreters of packages/meaning on three engines. load(code) puts a program into the interpreter's
// memory and decodes it, run(inputs) runs it. On `p4`, cycles() reads the counters of the ESP32-P4 cycle model.
import { nativeInstance } from '@go-go-golems/ctk-run/instance';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { EmuRuntime, P4_LAYOUT, compileRv32Mid } from '@go-go-golems/ctk-backend/rv32';
import { CycleModel, P4_V1 } from '@go-go-golems/rv32';
import type { Code, Machine } from '../../../../../../packages/meaning/src/code.ts';
import { GotoMid, addressed, interpreter, withMemory } from '../../../../../../packages/meaning/src/machine.ts';

export const AT = { code: 1024, map: 0x8000, wide: 0x10000, registers: 0x60000, labels: 0x70000 };
export interface Engine {
  name: string;
  load(code: Code): void;
  run(inputs: number[], code: Code): number;
  close?(): void;
  cycles?(): number;
}
export const STYLES = [
  { decode: 'each', next: 'shared' }, { decode: 'each', next: 'own' }, { decode: 'each', next: 'tail' },
  { decode: 'ahead', next: 'shared' }, { decode: 'ahead', next: 'own' }, { decode: 'ahead', next: 'tail' }, { decode: 'ahead', next: 'goto' }, { decode: 'ahead', next: 'tailgoto' },
] as const;
export type Style = (typeof STYLES)[number];
export const titled = (s: Style) => `${s.decode}/${s.next}`;

export function programOf(machine: Machine, style: Style) {
  const p = withMemory(16, addressed(style.next) ? GotoMid : undefined), poke = p.declare('poke', ['i32', 'i32'], []);
  p.define(poke, (b, at, x) => { b['i32.store'](at, x, { offset: 0, align: 2 }); b.ret(); });
  p.exportFunction('poke', poke);
  return interpreter(machine, { ...style, into: p });
}
const padded = (bytes: Uint8Array) => { const b = new Uint8Array((bytes.length + 3) & ~3); b.set(bytes); return b; };

export function engine(kind: 'wasm' | 'x64' | 'p4', machine: Machine, style: Style): Engine {
  const program = programOf(machine, style);
  const start = style.decode === 'ahead' ? AT.wide : AT.code;
  const inMemory = (name: string, mem: () => Uint8Array, call: (f: string, ...args: number[]) => number): Engine => ({
    name,
    load(code) {
      mem().set(code.bytes, AT.code);
      if (style.next === 'goto') call('run', 0, AT.labels);
      if (style.decode === 'ahead') call('decode', AT.code, code.bytes.length, AT.wide, AT.map, AT.labels);
    },
    run(inputs, code) {
      const u8 = mem(), dv = new DataView(u8.buffer, u8.byteOffset);
      code.params.forEach((r, k) => dv.setInt32(AT.registers + machine.slot * r, inputs[k], true));
      return call('run', start, AT.registers);
    },
  });
  if (kind === 'wasm') {
    const W = (globalThis as any).WebAssembly, inst = new W.Instance(new W.Module(wasmBinary(program))).exports;
    return inMemory(kind, () => new Uint8Array(inst.memory.buffer), (f, ...args) => inst[f](...args));
  }
  if (kind === 'x64') {
    const n = nativeInstance(program), sig = (k: number, r: number) => ({ params: Array(k).fill('i32'), results: Array(r).fill('i32') }) as any;
    const poke = (at: number, x: number) => void n.invoke('poke', [at, x], sig(2, 0));
    return {
      name: kind,
      load(code) {
        const dv = new DataView(padded(code.bytes).buffer);
        for (let k = 0; k < dv.byteLength; k += 4) poke(AT.code + k, dv.getInt32(k, true));
        if (style.next === 'goto') n.invoke('run', [0, AT.labels], sig(2, 1));
        if (style.decode === 'ahead') n.invoke('decode', [AT.code, code.bytes.length, AT.wide, AT.map, AT.labels], sig(5, 0));
      },
      run(inputs, code) {
        code.params.forEach((r, k) => poke(AT.registers + machine.slot * r, inputs[k]));
        return (n.invoke('run', [start, AT.registers], sig(2, 1)) as number[])[0];
      },
      close: () => n.close(),
    };
  }
  const out = compileRv32Mid(program.module, program.ir.clone()), rt = new EmuRuntime({ checks: false, layout: P4_LAYOUT }), cm = new CycleModel(rt.m, P4_V1);
  rt.exec = l => cm.run(l);
  const inst = rt.instantiate(out.image, () => undefined), call = (f: string, ...args: number[]) => Number(BigInt.asIntN(32, rt.call((inst.exports.get(f) as any).value, args.map(x => BigInt(x >>> 0)))[0] ?? 0n));
  return { ...inMemory(kind, () => inst.mem!.region.bytes, call), cycles: () => cm.counters().cycles };
}
