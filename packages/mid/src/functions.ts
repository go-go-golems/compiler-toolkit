// Shared function references. Direct calls and addresses carry a function
// index. An indirect call uses a signature and a table, in other index spaces.
import type { AnyValue, ModuleOf } from '@go-go-golems/compiler-toolkit';
import type { MidIR, ModuleMeta } from './ir.ts';
import type { FuncType, WasmModule } from './module.ts';

export const directCall = (v: AnyValue) => v.kind === 'call' || v.kind === 'tail.call';
export const indirectCall = (v: AnyValue) => v.kind === 'call_indirect' || v.kind === 'tail.call_indirect' || v.kind === 'tail.goto';
export const tailCall = (v: AnyValue) => v.kind === 'tail.call' || v.kind === 'tail.call_indirect' || v.kind === 'tail.goto';
export const namesFunction = (v: AnyValue) => directCall(v) || v.kind === 'func.addr' || v.kind === 'ref.func';

export function functionConstants(module: WasmModule) {
  const expressions = [...module.elems.flatMap(e => e.init), ...module.globals.map(g => g.init)];
  return expressions.flat().filter(i => i.op === 'ref.func');
}

/** The index of a signature in a finished module's types, added when it is new. */
export function internType(module: WasmModule, ir: ModuleOf<MidIR>, type: FuncType): number {
  const meta = ir.meta as ModuleMeta;
  const same = (t: FuncType) => t.params.join() === type.params.join() && t.results.join() === type.results.join();
  const known = module.types.findIndex(same);
  if (known >= 0) return known;
  if (meta.types !== module.types) meta.types.push(type);
  return module.types.push(type) - 1;
}

/** Rewrite references after insertion or removal. The caller manages the
 * function and type lists. Only unreferenced names can lose their index. */
export function renumberFunctions(module: WasmModule, ir: ModuleOf<MidIR>, move: (index: number) => number | undefined) {
  function to(index: number) {
    const next = move(index);
    if (next === undefined) throw Error('removed live function ' + index);
    return next;
  }
  for (const fn of ir.fns) {
    fn.meta.index = to(fn.meta.index as number);
    for (const v of fn.values() as AnyValue[]) if (namesFunction(v)) v.setAttr('func', to(v.attrs.func));
  }
  for (const e of module.exports) if (e.kind === 'func') e.index = to(e.index);
  for (const i of functionConstants(module)) i.x = to(i.x!);
  if (module.start !== null) module.start = to(module.start);
  const names = new Map<number, string>();
  for (const [i, name] of module.names) {
    const next = move(i);
    if (next !== undefined) names.set(next, name);
  }
  module.names = names;
}
