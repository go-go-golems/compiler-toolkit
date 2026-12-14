import { instantiate } from '@go-go-golems/ctk-run';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { printFunction } from '@go-go-golems/ctk-workbench/trace';
import { expand } from './expand.ts';
import { read } from './reader.ts';
import { lower } from './lower.ts';
import { resolve } from './math.ts';
import { decode } from './values.ts';

export { read, expand, lower, decode };
export type { Atom, Datum, Form } from './reader.ts';
export type { Binding, Core, Expr, Procedure } from './core.ts';

/** Compile a closed source file. Every run receives a fresh linear memory. */
export function compile(source: string, file = '<input>') {
  const forms = read(source, file);
  const core = expand(forms);
  const program = lower(core);
  const create = () => instantiate(program, resolve);
  return {
    forms, core, program, instantiate: create,
    snapshots: () => program.ir.fns.map(fn => printFunction(fn, 'mid')),
    wasm: () => wasmBinary(program),
    run: () => {
      const instance = create();
      const result = instance.invoke('main', [])[0] as bigint;
      return decode(result, instance.mem0().dv);
    },
  };
}
