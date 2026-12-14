import type { System } from './objects.ts';
export type { System } from './objects.ts';
import { createInstance } from './host.ts';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { printFunction } from '@go-go-golems/ctk-workbench/trace';
import { expand } from './expand.ts';
import { read } from './reader.ts';
import type { HeapOptions } from './heap.ts';
export type { HeapOptions } from './heap.ts';
import { lower } from './lower.ts';
import type { Core } from './core.ts';
import type { Datum } from './reader.ts';
import { experiment } from './nanopass/pipeline.ts';
import { decode } from './values.ts';

export { read, expand, lower, decode, experiment };
export type { Atom, Datum, Form } from './reader.ts';
export type { Binding, Core, Expr, Procedure } from './core.ts';

/** Compile a closed source file. Every run receives a fresh linear memory. */
export function compile(source: string, file = '<input>', modules?: ReadonlyMap<string, string>, heap?: HeapOptions) {
  const forms = read(source, file);
  return emit(forms, expand(forms, modules), heap);
}

/** The optional checked route shares Mid lowering, host services and execution with compile. */
export function compileNanopass(source: string, file = '<input>', modules?: ReadonlyMap<string, string>, heap?: HeapOptions) {
  const stages = experiment(source, file, modules);
  return { ...emit(stages.get('forms'), stages.get('L3').core, heap), stages };
}

function emit(forms: Datum[], core: Core, heap?: HeapOptions) {
  const program = lower(core, heap);
  const create = (observe?: (word: bigint, memory: DataView, raised: boolean) => void, system?: System) =>
    createInstance(program, observe, system);
  return {
    forms, core, program, instantiate: create,
    snapshots: () => program.ir.fns.map(fn => printFunction(fn, 'mid')),
    wasm: () => wasmBinary(program),
    run: (system?: System) => {
      const instance = create(undefined, system);
      const result = instance.invoke('main', [])[0] as bigint;
      return decode(result, instance.mem0().dv);
    },
  };
}
