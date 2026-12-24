import { mid } from '@go-go-golems/ctk-mid';
import type { MidPlan, MidProgram } from '@go-go-golems/ctk-mid';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { instantiate } from '@go-go-golems/ctk-run';
import { instantiateWeb } from '@go-go-golems/ctk-run/web';
import { nativeInstance } from '@go-go-golems/ctk-run/instance';
import { compile } from './compile.ts';
import type { Term } from './cells.ts';

export { compile } from './compile.ts';
export type { Clause, Term, Var } from './cells.ts';
export type { Options } from './machine.ts';

type Compiled = ReturnType<typeof compile>;
export interface Engine { start(): number; redo(): number; bench(n: number): number; heap(): number; memory(): DataView; close(): void }

/** Optimize a program in place with one of Mid's plans. */
export function optimize({ program }: Compiled, plan: MidPlan = mid.standard as unknown as MidPlan) {
  (plan as any).run(program.ir, {});
  return program;
}
export const engines: Record<string, (p: MidProgram, bytes: number) => Engine> = {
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

/** Up to `limit` answers, each as the values of the query's variables. Nothing is searched behind the last of them. */
export function answers(c: Compiled, e: Engine, limit = 1000): Term[][] {
  const out: Term[][] = [];
  for (let more = limit > 0 && e.start(); more; more = out.length < limit && e.redo()) {
    const dv = e.memory();
    out.push(c.query.map((_, i) => c.symbols.read(dv, c.at.heap + 4 * i)));
  }
  return out;
}
