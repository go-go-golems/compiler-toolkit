import type { AnyValue, Block as TkBlock, Fn } from '@go-go-golems/compiler-toolkit';
import { Image } from '../image.ts';
import type { LiteralValue } from '../program.ts';
import { ELEMENTS_KIND, root } from '../rtq/representation.ts';
import { isSmiNumber } from '../rtq/heap.ts';

type V = AnyValue;
type Block = TkBlock<any>;
type AnyFn = Fn<any>;

export function literalKind(elements: LiteralValue[]): number {
  // the elements kind from the elements (CTK-JS-015 design-doc/01 §4.2): tagged with an element that is not a
  // number constant (a computed one included: its stores then never transition, so they never allocate), double
  // with a number that is not a Smi, else Smi; holey with a hole
  const holey = elements.some(e => e.kind === 'hole') ? 1 : 0;
  const constants = elements.filter(e => e.kind !== 'hole');
  const tagged = constants.some(e => e.kind !== 'value' || typeof e.value !== 'number');
  const double = constants.some(e => e.kind === 'value' && typeof e.value === 'number' && !isSmiNumber(e.value));
  return (tagged ? ELEMENTS_KIND.packed : double ? ELEMENTS_KIND.packedDouble : ELEMENTS_KIND.packedSmi) + holey;
}

export function staticElement(e: LiteralValue): boolean {
  return e.kind === 'hole' || (e.kind === 'value' && typeof e.value !== 'bigint') ||
    (e.kind === 'array' && e.elements.every(staticElement));
}

/** Each FixedArray contains the elements kind followed by its values. A nested
 * FixedArray denotes another recipe. No source primitive is a FixedArray. */
export function arrayRecipe(image: Image, elements: LiteralValue[]): number {
  const values = elements.map(e => {
    if (e.kind === 'hole') return root('the_hole');
    if (e.kind === 'computed') return root('undefined');
    if (e.kind === 'array') return arrayRecipe(image, e.elements);
    if (e.kind !== 'value' || typeof e.value === 'bigint') throw new Error('invalid array recipe');
    const x = e.value;
    return typeof x === 'number' ? image.number(x) : typeof x === 'string' ? image.string(x) : root(String(x));
  });
  return image.fixedArray([image.number(literalKind(elements)), ...values]);
}

/** A packed literal of computed values starts with every slot already filled with undefined
 * (AllocateJSArray). Its own definitions can use the literal store while the array is private.
 * A named read may run JS or collect, but has no access to the array. Keep it in place. */
export function packedInitializers(f: AnyFn): { allocations: Set<V>; stores: Map<V, number> } {
  const allocations = new Set<V>(), stores = new Map<V, number>();
  for (const block of f.blocks as Block[]) {
    const ops = block.values() as V[];
    for (let i = 0; i < ops.length; i++) {
      const array = ops[i];
      if (array.kind !== 'array_literal') continue;
      const elements = array.attrs.elements as LiteralValue[];
      if (!elements.length || !elements.every(e => e.kind === 'computed')) continue;
      const writes: V[] = [];
      for (let j = i + 1; j < ops.length && writes.length < elements.length; j++) {
        const v = ops[j];
        const [receiver, key, value] = v.args as V[];
        if (v.kind === 'smi' || (v.kind === 'get_named' && receiver !== array)) continue;
        if (v.kind !== 'define_own_keyed' || v.attrs.set_name || receiver !== array || value === array ||
            key.kind !== 'smi' || key.attrs.value !== writes.length) break;
        writes.push(v);
      }
      if (writes.length !== elements.length) continue;
      allocations.add(array);
      writes.forEach((v, index) => stores.set(v, index));
    }
  }
  return { allocations, stores };
}
