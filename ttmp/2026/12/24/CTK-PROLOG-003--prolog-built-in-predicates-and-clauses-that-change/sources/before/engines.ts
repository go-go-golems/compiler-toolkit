import { mid } from '@go-go-golems/ctk-mid';
import type { MidPlan, MidProgram } from '@go-go-golems/ctk-mid';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { instantiate } from '@go-go-golems/ctk-run';
import { instantiateWeb } from '@go-go-golems/ctk-run/web';
import { nativeInstance } from '@go-go-golems/ctk-run/instance';
import type { Compiled } from './compile.ts';

/** A compiled program that can run. `start` and `redo` return 1 for an answer, 0 at the end, 2 for an uncaught error. */
export interface Engine {
  start(): number;
  redo(): number;
  /** the first answer n times over */
  bench(n: number): number;
  /** bytes of the heap in use */
  heap(): number;
  /** The memory of the run, in which an answer stands. Read the answer before the next `start` or `redo`: a view that is kept shows what comes later. */
  memory(): DataView;
  close(): void;
}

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
    return { start: () => call('start'), redo: () => call('redo'), bench: n => call('bench', n), heap: () => call('heap'), memory: () => paged(bytes, (offset, length) => vm.snapshot(offset, length)), close: () => vm.close() };
  },
};

const PAGE = 65536;
/** The memory of machine code. A page of it is copied when it is read for the first time: an answer needs two or three of a thousand. What the page holds then stays in the view. */
function paged(bytes: number, copy: (offset: number, length: number) => DataView): DataView {
  const view = new DataView(new ArrayBuffer(bytes)), here = new Set<number>();
  const need = (page: number) => {
    if (here.has(page) || page * PAGE >= bytes) return;
    here.add(page);
    new Uint8Array(view.buffer).set(new Uint8Array(copy(page * PAGE, PAGE).buffer), page * PAGE);
  };
  return new Proxy(view, { get(_, key) {
    const value = Reflect.get(view, key, view);
    return typeof value !== 'function' ? value : (at: number, ...rest: unknown[]) => { need(at >>> 16); need(at + 7 >>> 16); return value.call(view, at, ...rest); };
  } });
}
