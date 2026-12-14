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

export interface CompilerOptions {
  file?: string;
  modules?: ReadonlyMap<string, string>;
  heap?: HeapOptions;
}

/** One owner for both routes, with the same binding identities up to expansion. */
export function compiler(source: string, { file, modules, heap }: CompilerOptions = {}) {
  const g = experiment(source, file, modules)
    .node('heap', () => heap)
    .node('direct', ['forms', 'expanded', 'heap'], emit)
    .node('checked', ['forms', 'L3', 'heap'], (forms, l3, options) => emit(forms, l3.core, options));
  g.stages().get('heap').doc({ summary: 'Active heap and root capacity in bytes, plus collection stress policy.' });
  g.stages().get('direct').output('Direct Mid').doc({ summary: 'Lower expanded Core directly to a runnable Scheme program.' });
  g.stages().get('checked').output('Checked Mid').doc({ summary: 'Lower checked L3 Core with the same host and heap contract.' });
  return g;
}

/** Compile a closed source file. Every run receives a fresh linear memory. */
export function compile(source: string, file = '<input>', modules?: ReadonlyMap<string, string>, heap?: HeapOptions) {
  return compiler(source, { file, modules, heap }).get('direct');
}

/** Keep the checked intermediate languages available for inspection. */
export function compileNanopass(source: string, file = '<input>', modules?: ReadonlyMap<string, string>, heap?: HeapOptions) {
  const stages = compiler(source, { file, modules, heap });
  return { ...stages.get('checked'), stages };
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
