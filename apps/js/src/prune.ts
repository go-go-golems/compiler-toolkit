// prune.ts — the built-in functions a whole program cannot reach, left out of its module (CTK-JS-014).
//
// Every whole program carried the whole runtime: the function table holds every built-in function of the image (each
// image JSFunction's code is its table index), so mid's removeDeadFunctions, whose roots are the module's exports and
// table segments, kept them all and everything they call. A program reaches a built-in function only:
//
//   - by a property's key: `Math.max`, `s.charCodeAt`, `new Array`, a getter (`size`), the runtime's own lookups
//     (`toString` in ToPrimitive, `next` in iteration, `@@iterator` in GetIterator, `@@replace` in
//     String.prototype.replace). A key is a constant of the code that reads it, so the keys a program can use are the
//     image strings and the well-known symbols its reachable code (its own and the runtime's) names (CTK-JS-011);
//   - by the image object itself, a constant of reachable code (`rt.imageObject('ErrorConstructor')`);
//   - by enumerating properties: only enumerable ones (keys, for-in, entries, values, assign, spread). The image's
//     built-in methods are not enumerable; one that is stays;
//   - by a key the program computes (`o[k]` with a k that may be a string) or by reflection that hands out the values
//     of non-enumerable properties (getOwnPropertyDescriptor(s)): then every built-in stays.
//
// The rest are unreachable. Their table slots point at PrunedBuiltin, which aborts (a wrong analysis stops loudly rather
// than computing something else), and removeDeadFunctions then removes them and whatever only they called.

import type { ModuleOf } from '@go-go-golems/compiler-toolkit';
import type { MidIR, ModuleMeta, WasmModule } from '@go-go-golems/ctk-mid';
import { builtinFunctionNames, builtinsByKey } from './builtins.ts';
import type { Image } from './image.ts';

/** the builtins that hand out the values of non-enumerable properties: with one reachable, every built-in stays */
const REFLECTIVE = new Set(['ObjectGetOwnPropertyDescriptor', 'ObjectGetOwnPropertyDescriptors']);
/** what a pruned table slot runs (runtime/builtins.rtq) */
export const PRUNED_STUB = 'PrunedBuiltin';

export interface PruneResult {
  /** the built-in functions kept, and the number of those whose table slots now run PRUNED_STUB */
  kept: string[];
  pruned: number;
  /** why every built-in stayed, when it did */
  keptAll: string | null;
}

/**
 * Point the table slots of the built-in functions the program cannot reach at PRUNED_STUB (see the file's header).
 * `dynamicKeys` says why the program may read a property by a computed key (speculateWhole), or null.
 */
export function pruneBuiltins(shell: WasmModule, ir: ModuleOf<MidIR>, image: Image, dynamicKeys: string | null): PruneResult {
  const meta = ir.meta as ModuleMeta;
  const indexOf = new Map(meta.fnNames.map((n, i) => [n, i]));
  const builtins = new Set(builtinFunctionNames());
  const table = shell.elems.flatMap(e => e.init.map(x => x.find(i => i.op === 'ref.func')?.x));
  const inTable = new Set(table.filter((i): i is number => i !== undefined).map(i => meta.fnNames[i]!).filter(n => builtins.has(n)));
  const all = (why: string): PruneResult => ({ kept: [...inTable], pruned: 0, keptAll: why });
  if (dynamicKeys !== null) return all(dynamicKeys);
  const stub = indexOf.get(PRUNED_STUB);
  if (stub === undefined) return all(`the module has no ${PRUNED_STUB}`);

  const byKey = new Map<string, string[]>();
  const live = new Set<string>();
  for (const { key, builtin, enumerable } of builtinsByKey()) {
    if (enumerable) live.add(builtin);
    let l = byKey.get(key);
    if (!l) byKey.set(key, (l = []));
    l.push(builtin);
  }
  // the roots: the exports, the start function, every table slot that is not a built-in function (the program's
  // functions, the stubs), and the enumerable built-ins
  const work: number[] = [
    ...shell.exports.filter(e => e.kind === 'func').map(e => e.index),
    ...(shell.start !== null ? [shell.start] : []),
    ...table.filter((i): i is number => i !== undefined && !inTable.has(meta.fnNames[i]!)),
  ];
  const keys = new Set<string>();
  const reached = new Set<number>();
  const want = (b: string): void => {
    live.add(b);
    const i = indexOf.get(b);
    if (i !== undefined) work.push(i);
  };
  for (const b of live) want(b);
  while (work.length) {
    const i = work.pop()!;
    if (reached.has(i)) continue;
    reached.add(i);
    const name = meta.fnNames[i]!;
    if (REFLECTIVE.has(name)) return all(`${name} is reachable`);
    if (i < meta.imports) continue;
    for (const v of ir.fn(name).values() as Iterable<{ kind: string; attrs: { func?: number; value?: bigint } }>) {
      if (v.kind === 'call' || v.kind === 'func.addr') work.push(v.attrs.func!);
      else if (v.kind === 'i64.const') {
        const t = Number(v.attrs.value);
        const fn = image.builtinFunctions.get(t);
        if (fn !== undefined) want(fn);
        const s = image.stringAt(t) ?? image.symbolKeyAt(t);
        if (s !== undefined && !keys.has(s)) {
          keys.add(s);
          for (const b of byKey.get(s) ?? []) want(b);
        }
      }
    }
  }
  let pruned = 0;
  for (const e of shell.elems)
    for (const x of e.init)
      for (const op of x)
        if (op.op === 'ref.func' && inTable.has(meta.fnNames[op.x!]!) && !live.has(meta.fnNames[op.x!]!)) {
          op.x = stub;
          pruned++;
        }
  return { kept: [...inTable].filter(b => live.has(b)), pruned, keptAll: null };
}
