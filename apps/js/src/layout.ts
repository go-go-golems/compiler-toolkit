// layout.ts — where our runtime puts an object's fields, from a profile's map paths (CTK-JS-018 design-doc/01 §4.3): the
// model behind R1's constant offsets. A field's place is decided by the runtime (runtime/maps.rtq): field index f (the
// order its key was added, data properties only), the map's in-object slots n (fixed when its root map is made), and the
// representation (Double when the field's first value is a number, until a non-number is stored). The model predicts
// them from how the objects were made (MapPath.made) and what the profile saw stored and loaded:
//
//   in-object slots   `new:F` clamp(expectedProperties(F), 4, 32) (InitialMap's rule); `literal:m` max(4, m), at most 32
//                     (JSAllocateObjectLiteral, `{}`); `create` 4 (ObjectCreateMap); unknown: 4, and only fields 0-3 are
//                     placed
//   place             f < n: in-object at header + 8f; else slot f - n + 1 of the properties store (slot 0 is the hash)
//   representation    Double when every value the profile saw stored into the key, and loaded from it, on maps of the
//                     same runtime root (`{}` and literals of up to four properties share one) was a number
//
// A wrong prediction costs a failed validation (FillMapCell, runtime/ics.rtq) and a bailout, never a wrong value. The
// expected properties (with R1d: the `this.x =` stores of functions a constructor calls as `G.call(this, …)` or
// `G.apply(this, …)`, transitively) also make the runtime's in-object slots (the image's shared function infos), so the
// model and the runtime agree on them by construction.

import type { AnyValue, Fn, ModuleOf } from '@go-go-golems/compiler-toolkit';
import type { IgnIR } from './ir.ts';
import type { Kind, MapPath, Profile } from './profile.ts';
import { fieldOffset } from './rtq/classes.ts';

type V = AnyValue;
type AnyFn = Fn<any>;

/** a field's place: in the object (`object`) or its properties store (`properties`), its byte offset there (as
 * LoadTaggedField takes it), its representation; `handler` is FieldHandler's word for it (runtime/ics.rtq) */
export interface Place {
  space: 'object' | 'properties';
  offset: number;
  double: boolean;
  handler: number;
}

const WORD = 8;
/** the JSObject header: map, properties, elements (lowerEmptyObject's) */
export const HEADER = (): number => fieldOffset('JSObject', 'elements') + WORD;
const HANDLER = { properties: 1, double: 32 } as const;

/** a function's own `this.x = …` keys, and (R1d) those of the functions it calls with its receiver as `G.call(this, …)` or
 * `G.apply(this, …)`, G a closure op's function or a global naming one function of the program: the in-object slots of
 * the objects `new` makes with it (V8's parser estimates the first; its slack tracking gets the rest) */
export function expectedProperties(module: ModuleOf<IgnIR>): (f: AnyFn) => number {
  // Index the module once so constructing each function descriptor does not
  // require another full scan of every function and every context write.
  const byId = new Map(module.fns.map(g => [g.name, g]));
  const byName = new Map<string, AnyFn[]>();
  for (const g of module.fns as AnyFn[]) {
    const n = g.meta.name as string | undefined;
    if (n) byName.set(n, [...(byName.get(n) ?? []), g]);
  }
  const resolve = (x: V): AnyFn | null => {
    if (x.kind === 'closure') return byId.get(x.attrs.target as string) ?? null;
    if (x.kind === 'global_get') {
      const gs = byName.get(x.attrs.key as string) ?? [];
      return gs.length === 1 ? gs[0]! : null;
    }
    // a context slot every store to which (of that slot number, anywhere) is a closure of one function
    if (x.kind === 'ctx_get') {
      const targets = new Set(ctxSets.filter(s => s.attrs.slot === x.attrs.slot).map(s => ((s.args[1] as V).kind === 'closure' ? ((s.args[1] as V).attrs.target as string) : '')));
      const [t] = targets;
      return targets.size === 1 && t ? (byId.get(t) ?? null) : null;
    }
    return null;
  };
  const ctxSets = (module.fns as AnyFn[]).flatMap(g => (g.values() as V[]).filter(v => v.kind === 'ctx_set'));
  /** the same function value: one value, or two loads of one context slot */
  const same = (a: V, b: V): boolean => a === b || (a.kind === 'ctx_get' && b.kind === 'ctx_get' && a.attrs.slot === b.attrs.slot && a.attrs.depth === b.attrs.depth && a.args[0] === b.args[0]);
  return f => {
    const keys = new Set<string>();
    const seen = new Set<AnyFn>();
    const visit = (g: AnyFn): void => {
      if (seen.has(g)) return;
      seen.add(g);
      const receiver = (g.params as V[])[1];
      for (const v of g.values() as V[]) {
        if (v.kind === 'set_named' && v.args[0] === receiver) keys.add(v.attrs.key as string);
        if (v.kind !== 'call' || v.args.length < 3) continue;
        const [callee, thisFn, thisArg] = v.args as V[];
        if (callee!.kind !== 'get_named' || (callee!.attrs.key !== 'call' && callee!.attrs.key !== 'apply') || !same(callee!.args[0] as V, thisFn!) || thisArg !== receiver) continue;
        const target = resolve(thisFn!);
        if (target) visit(target);
      }
    };
    visit(f);
    return keys.size;
  };
}

const NUMBERS = new Set<Kind>(['smi', 'heapnumber']);

/** the model for one program and profile */
export class Layout {
  declare maps: Record<string, MapPath>;
  /** the program's functions by profile key */
  declare byKey: Map<string, AnyFn>;
  declare expected: (f: AnyFn) => number;
  declare slots: Map<string, number>;
  /** per (runtime root, keys up to and including a key): whether every value seen there was a number */
  declare numbers: Map<string, boolean>;

  constructor(module: ModuleOf<IgnIR>, profile: Profile) {
    this.expected = expectedProperties(module);
    this.maps = profile.maps;
    this.byKey = new Map((module.fns as AnyFn[]).map(f => [String(f.meta.key ?? f.name), f]));
    this.slots = new Map();
    this.numbers = new Map();
    for (const fp of Object.values(profile.functions))
      for (const s of Object.values(fp.slots)) {
        if (s.key === undefined || !s.receivers || (s.kind !== 'load' && s.kind !== 'store' && s.kind !== 'define')) continue;
        const kinds = (s.kind === 'load' ? s.results : s.operands) ?? [];
        const numbers = kinds.length > 0 && kinds.every(k => NUMBERS.has(k));
        for (const r of s.receivers) {
          const m = r.map === undefined ? undefined : this.maps[r.map];
          if (!m || (s.kind === 'load' && r.holder !== undefined && r.holder !== 'own')) continue;
          const at = m.transitions.findIndex(([k]) => k === s.key);
          // a load or store of a key the map has, or a store that adds it
          if (at < 0 && s.kind === 'load') continue;
          const id = this.fieldId(m, at < 0 ? [...m.transitions.map(([k]) => k), s.key] : m.transitions.slice(0, at + 1).map(([k]) => k));
          this.numbers.set(id, (this.numbers.get(id) ?? true) && numbers);
        }
      }
    // a literal's computed property: the training run's literal holds a placeholder there until its definition (the
    // path's key with attributes 8), and the runtime's literal defines it `undefined` first (whole/build.ts `literal`), so the
    // field's first value is not a number and the runtime makes it Tagged whatever the definitions store
    for (const m of Object.values(this.maps))
      if (/^literal:/.test(m.made ?? ''))
        m.transitions.forEach(([, a], i) => {
          if ((a as number) & 8) this.numbers.set(this.fieldId(m, m.transitions.slice(0, i + 1).map(([k]) => k)), false);
        });
  }

  /** the runtime's root map of a path, as far as the model knows it: `{}` and literals of up to four properties share one */
  rootOf(m: MapPath): string {
    const made = m.made ?? '';
    const lit = /^literal:(\d+)$/.exec(made);
    return `${m.root}|${lit ? `literal:${Math.min(32, Math.max(4, Number(lit[1])))}` : made}`;
  }
  fieldId(m: MapPath, keys: string[]): string {
    return `${this.rootOf(m)}|${keys.join(',')}`;
  }

  /** the in-object slots of objects of this path, or null when the model does not know them */
  inObject(m: MapPath): number | null {
    const made = m.made;
    if (made === undefined) return null;
    if (made === 'create') return 4;
    const lit = /^literal:(\d+)$/.exec(made);
    if (lit) return Math.min(32, Math.max(4, Number(lit[1])));
    if (made.startsWith('new:')) {
      const f = this.byKey.get(made.slice(4));
      if (!f) return null;
      let n = this.slots.get(f.name);
      if (n === undefined) this.slots.set(f.name, (n = this.expected(f)));
      return Math.min(32, Math.max(4, n));
    }
    return null;
  }

  /** whether the model can say anything of objects of this path: plain objects of fast mode whose properties are plain
   * writable, enumerable, configurable data properties */
  placeable(id: string): MapPath | null {
    const m = this.maps[id];
    if (!m || !m.root.startsWith('object:') || m.transitions.some(([, a]) => a !== 0) || m.transitions.length > 32 * 4) return null;
    return m;
  }

  private placeAt(m: MapPath, f: number, keys: string[]): Place | null {
    const n = this.inObject(m);
    if (n === null && f >= 4) return null;
    const slots = n ?? 4;
    const double = this.numbers.get(this.fieldId(m, keys)) ?? false;
    if (f < slots) {
      const offset = HEADER() + WORD * f;
      return { space: 'object', offset, double, handler: (offset << 8) | (double ? HANDLER.double : 0) };
    }
    const offset = fieldOffset('FixedArray', 'objects') + WORD * (f - slots + 1);
    return { space: 'properties', offset, double, handler: (offset << 8) | HANDLER.properties | (double ? HANDLER.double : 0) };
  }

  /** the place of an own field `key` of objects of path `id`, or null */
  place(id: string, key: string): Place | null {
    const m = this.placeable(id);
    if (!m) return null;
    const f = m.transitions.findIndex(([k]) => k === key);
    if (f < 0) return null;
    return this.placeAt(m, f, m.transitions.slice(0, f + 1).map(([k]) => k));
  }

  /** the place of the field an addition of `key` to an object of path `id` makes, when it is in-object; or null */
  addition(id: string, key: string): Place | null {
    const m = this.placeable(id);
    if (!m || m.extensible === false || m.transitions.some(([k]) => k === key)) return null;
    const p = this.placeAt(m, m.transitions.length, [...m.transitions.map(([k]) => k), key]);
    return p && p.space === 'object' ? p : null;
  }

  /** the apps/js name of the function of the program a profile key names */
  functionOf(key: string): string | null {
    return this.byKey.get(key)?.name ?? null;
  }
}
