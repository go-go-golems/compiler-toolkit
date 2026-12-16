import { congruent, type Generic, type Method, type Signature, type Specializer } from './generic-dispatch.ts';
import type { Word } from './heap.ts';
import { flag, id, list, optional, row, value, type Read, type Ref } from './wire.ts';
import type { World } from './world.ts';

type SavedMethod = Omit<Method, 'body' | 'owner' | 'specializers'> & {
  body?: Word; specializers: { exact: boolean; target: Word }[];
};
type SavedGeneric = Omit<Generic, 'methods'> & { methods: Word[] };
const signature = row<Signature>({
  required: id, optional: id, rest: flag, keys: optional(list(value)), allowOtherKeys: flag,
});
const state = row({
  functions: list(row<SavedGeneric>({
    fn: value, name: value, signature: optional(signature), parameters: optional(list(value)), order: list(id),
    revision: id, combination: list(value), methods: list(value),
  })),
  methods: list(row<SavedMethod>({
    object: value, signature, qualifiers: list(value), body: optional(value),
    specializers: list(row({ exact: flag, target: value })),
    direct: optional(flag), inline: optional(flag), initargs: optional(flag),
  })),
});

export function writeGenerics(functions: Iterable<Generic>, methods: Iterable<Method>, ref: Ref) {
  return state.write({
    functions: Array.from(functions, g => ({ ...g, methods: g.methods.map(m => m.object) })),
    methods: Array.from(methods, m => ({
      ...m, body: typeof m.body === 'bigint' ? m.body : undefined,
      specializers: m.specializers.map(s => 'cls' in s
        ? { exact: false, target: s.cls } : { exact: true, target: s.eql }),
    })),
  }, ref);
}

// Restore object identities first. Link ownership in a second pass so an
// uninstalled METHOD retained by FIND-METHOD remains a valid detached object.
export function readGenerics(w: World, data: unknown, read: Read, kernel: ReadonlyMap<Word, Method>) {
  const stateData = state.read(data, read), h = w.heap, byObject = new Map<Word, Method>();
  for (const m of stateData.methods) {
    const old = kernel.get(m.object);
    const body = m.body ?? old?.body;
    if (body === undefined || (old !== undefined) !== (m.body === undefined) ||
        (typeof body === 'bigint' && h.kind(body) !== 'closure'))
      throw Error('missing method body in image');
    if (byObject.has(m.object) || m.signature.required !== m.specializers.length ||
        h.kind(m.object) !== 'record' || h.get(m.object, 0) !== w.cl('STANDARD-METHOD'))
      throw Error('invalid method record in image');
    const specializers = m.specializers.map(({ exact, target }): Specializer => {
      if (exact) return { eql: target };
      if (!w.types.isClass(target)) throw Error('invalid class specializer in image');
      return { cls: target };
    });
    const method: Method = { ...m, body, specializers, owner: undefined };
    byObject.set(m.object, old ? Object.assign(old, method) : method);
  }
  const functions = stateData.functions.map(item => {
    const { fn, order, signature } = item;
    if (h.kind(fn) !== 'closure' || h.get(fn, 1) !== fn || order.length !== (signature?.required ?? 0) ||
        order.some(i => i >= order.length) || new Set(order).size !== order.length)
      throw Error('invalid generic function in image');
    const g: Generic = { ...item, methods: [] };
    for (const id of item.methods) {
      const method = byObject.get(id);
      if (!method || !signature || method.owner) throw Error('invalid method ownership in image');
      congruent(signature, method.signature);
      method.owner = g;
      g.methods.push(method);
    }
    return g;
  });
  return { functions, methods: byObject.values() };
}
