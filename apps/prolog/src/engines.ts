import { mid } from '@go-go-golems/ctk-mid';
import type { MidPlan, MidProgram } from '@go-go-golems/ctk-mid';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { instantiate } from '@go-go-golems/ctk-run';
import { instantiateWeb } from '@go-go-golems/ctk-run/web';
import { nativeInstance } from '@go-go-golems/ctk-run/instance';
import type { Compiled } from './compile.ts';

/** A compiled program that can run. `start` and `redo` return 1 for an answer, 0 at the end, 2 for an uncaught error. */
export interface Engine { start(): number; redo(): number; bench(n: number): number; heap(): number; memory(): DataView; close(): void }

/** Make a program runnable. `bytes`: the size of its memory, `at.end` of the compiled program. */
export type EngineFactory = (program: MidProgram, bytes: number) => Engine;

/** Optimize a program in place with one of Mid's plans. */
export function optimize({ program }: Compiled, plan: MidPlan = mid.standard as unknown as MidPlan) {
  (plan as any).run(program.ir, {});
  return program;
}
/** The engines that need nothing else. The emulator for RISC-V code is in rv32.ts. */
export const engines: Record<string, EngineFactory> = {
  mid(program) {
    const vm = instantiate(program), call = (name: string, ...xs: number[]) => vm.invoke(name, xs)[0] as number;
    return { start: () => call('start'), redo: () => call('redo'), bench: n => call('bench', n), heap: () => call('heap'), memory: () => vm.mem0().dv, close() {} };
  },
  wasm(program) {
    const { exports } = instantiateWeb(wasmBinary(program)) as { exports: any };
    return { start: exports.start, redo: exports.redo, bench: exports.bench, heap: exports.heap, memory: () => new DataView(exports.memory.buffer), close() {} };
  },
  native(program, bytes) {
    const vm = nativeInstance(program), call = (name: string, ...xs: number[]) => vm.invoke(name, xs, { params: xs.map(() => 'i32' as const), results: ['i32'] } as any)[0] as number;
    return { start: () => call('start'), redo: () => call('redo'), bench: n => call('bench', n), heap: () => call('heap'), memory: () => vm.snapshot(0, bytes), close: () => vm.close() };
  },
};
