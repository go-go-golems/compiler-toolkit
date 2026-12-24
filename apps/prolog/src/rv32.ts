// RISC-V code on the emulator. A module of its own: loading the backend and the emulator takes longer than most queries.
import { compileRv32Mid, EmuRuntime, P4_LAYOUT } from '@go-go-golems/ctk-backend/rv32';
import type { EmuLayout } from '@go-go-golems/ctk-backend/rv32';
import { CycleModel, P4_V1 } from '@go-go-golems/rv32';
import type { MidProgram } from '@go-go-golems/ctk-mid';
import type { Engine, EngineFactory } from './engines.ts';

/** The board's memory map: 16 MB for code and 48 MB for the areas of the program. */
const BOARD: EmuLayout = { ...P4_LAYOUT, code: [0x4b000000, 0x4c000000], mems: [0x48000000, 0x4b000000] };

export interface TimedEngine extends Engine {
  /** cycles of the ESP32-P4 since the engine was made */
  cycles(): number;
  readonly codeBytes: number;
}

function load(program: MidProgram, rt: EmuRuntime): Engine & { codeBytes: number } {
  const { image, assembled } = compileRv32Mid(program.module, program.ir.clone());      // it changes the functions it gets
  const { exports, mem } = rt.instantiate(image, () => undefined);
  const call = (name: string, ...xs: number[]) => {
    const f = exports.get(name);
    if (f?.kind !== 'func') throw Error(`the program has no function ${name}`);
    return Number(BigInt.asIntN(32, rt.call(f.value, xs.map(x => BigInt(x >>> 0)))[0]!));
  };
  return {
    start: () => call('start'), redo: () => call('redo'), resume: () => call('resume'), bench: n => call('bench', n), heap: () => call('heap'), close() {},
    memory: () => { const { buffer, byteOffset, byteLength } = mem!.region.bytes; return new DataView(buffer, byteOffset, byteLength); },
    codeBytes: assembled.bytes.length,
  };
}

/** The emulator, which tests the calling convention at every call and return. */
export const rv32: EngineFactory = program => load(program, new EmuRuntime({ checks: true }));

/** The same code on the model of the ESP32-P4's processor. The areas of the program must fit into 48 MB. */
export function rv32Model(program: MidProgram): TimedEngine {
  const rt = new EmuRuntime({ checks: false, layout: BOARD }), model = new CycleModel(rt.m, P4_V1);
  rt.exec = limit => model.run(limit);
  return { ...load(program, rt), cycles: () => model.counters().cycles };
}
