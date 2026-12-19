// opt/dead.ts — the functions nothing reaches after inlining, removed. main's ctk-c inlined on the tree before it decided
// which functions to emit, so a static function whose every call was inlined was not emitted; on mid the inliner runs
// after lowering, which has emitted it. Beyond the size, such a function moved the code after it: sieve's .s had
// `mix32` (inlined, unused) before the kernel, and the kernel's loop ran 1.45 times slower at that address than at
// main's (an experiment in CTK-015's various/mid4-experiments).
//
// The roots are what the module around the code names: its exported functions, the functions of its tables'
// segments and of constant expressions (`ref.func`), its start function. A function is live when a root or a live
// function calls it or takes its address (`call`, `tail.call`, `func.addr`, `ref.func`). Imports stay. Removing a function renumbers the ones
// after it: the module description (function section, exports, segments, names, start), the IR's meta (fnNames,
// funcTypes), each function's meta.index and every call and func.addr follow.

import type { ModuleOf } from '@go-go-golems/compiler-toolkit';
import type { MidIR, ModuleMeta } from '../ir.ts';
import type { WasmModule } from '../module.ts';
import { functionConstants, namesFunction, renumberFunctions } from '../functions.ts';
import type { AnyFn, V } from './util.ts';

/** remove the functions of ir that the module's roots do not reach; the number removed */
export function removeDeadFunctions(module: WasmModule, ir: ModuleOf<MidIR>): number {
  const meta = ir.meta as ModuleMeta;
  const n = meta.imports;
  const fns = new Map<number, AnyFn>();
  meta.fnNames.forEach((name, i) => i >= n && fns.set(i, ir.fn(name) as unknown as AnyFn));
  const work: number[] = [
    ...module.exports.filter(e => e.kind === 'func').map(e => e.index),
    ...functionConstants(module).map(i => i.x!),
    ...(module.start !== null ? [module.start] : []),
  ];
  const live = new Set<number>();
  while (work.length) {
    const i = work.pop()!;
    if (live.has(i)) continue;
    live.add(i);
    for (const v of (fns.get(i)?.values() ?? []) as Iterable<V>) if (namesFunction(v)) work.push(v.attrs.func);
  }
  const map = new Map<number, number>();
  for (let i = 0; i < meta.fnNames.length; i++) if (i < n || live.has(i)) map.set(i, map.size);
  const removed = meta.fnNames.length - map.size;
  if (!removed) return 0;
  for (const [i, f] of fns) if (!map.has(i)) ir.remove(f.name);
  renumberFunctions(module, ir, i => map.get(i));
  meta.fnNames = meta.fnNames.filter((_, i) => map.has(i));
  meta.funcTypes = meta.funcTypes.filter((_, i) => map.has(i));
  module.funcs = module.funcs.filter((_, k) => map.has(n + k));
  if (module.codes.length) module.codes = module.codes.filter((_, k) => map.has(n + k));
  return removed;
}

/**
 * Remove the function imports nothing names (no call, address, export, table or start function), for a pass that has
 * replaced their calls. The functions after them are renumbered as above. Returns the number removed.
 */
export function removeUnusedImports(module: WasmModule, ir: ModuleOf<MidIR>): number {
  const meta = ir.meta as ModuleMeta;
  const n = meta.imports;
  const named = new Set<number>([
    ...module.exports.filter(e => e.kind === 'func').map(e => e.index),
    ...functionConstants(module).map(i => i.x!),
    ...(module.start !== null ? [module.start] : []),
  ]);
  for (const fn of ir.fns) for (const v of fn.values() as Iterable<V>) if (namesFunction(v)) named.add(v.attrs.func);
  const map = new Map<number, number>();
  for (let i = 0; i < meta.fnNames.length; i++) if (i >= n || named.has(i)) map.set(i, map.size);
  const removed = meta.fnNames.length - map.size;
  if (!removed) return 0;
  renumberFunctions(module, ir, i => map.get(i));
  meta.fnNames = meta.fnNames.filter((_, i) => map.has(i));
  meta.funcTypes = meta.funcTypes.filter((_, i) => map.has(i));
  meta.imports = n - removed;
  let k = 0;
  module.imports = module.imports.filter(i => i.desc.kind !== 'func' || map.has(k++));
  return removed;
}
