import { Documented } from '@go-go-golems/compiler-toolkit';

// A tag identifies a constructor within the expected type at an occurrence.
// Null is the product constructor. Primitive values are their own tags.
export type Tag = string | null | boolean | number;
export type Value = boolean | number | { readonly tag: string | null; readonly fields: readonly Value[] };
export type Type = 'bool' | 'i32' | Product | Variant;
interface Product {
  readonly fields: readonly Type[];
}
export interface Head {
  readonly tag: Tag;
  readonly fields: readonly Type[];
}

export function tuple(...fields: Type[]): Product {
  return Object.freeze({ fields: Object.freeze(fields) });
}

export function value(tag: string | null, ...fields: Value[]): Value {
  return Object.freeze({ tag, fields: Object.freeze(fields) });
}

export function construct(tag: Tag, fields: Value[]): Value {
  return tag === null || typeof tag === 'string' ? value(tag, ...fields) : tag;
}

export class Variant extends Documented {
  readonly name: string;
  #heads: Head[] = [];

  constructor(name: string) {
    super();
    this.name = name;
  }

  ctor(tag: string, ...fields: Type[]): this {
    if (this.#heads.some(h => h.tag === tag)) throw Error('duplicate constructor ' + tag);
    this.#heads.push(Object.freeze({ tag, fields: Object.freeze(fields) }));
    return this;
  }

  constructors(): readonly Head[] { return this.#heads; }
  seal(): this { Object.freeze(this.#heads); return this; }
}

export function sameType(a: Type, b: Type): boolean {
  if (a === b) return true;
  if (typeof a === 'string' || typeof b === 'string' || a instanceof Variant || b instanceof Variant) return false;
  return a.fields.length === b.fields.length && a.fields.every((f, i) => sameType(f, b.fields[i]));
}

function heads(type: Type): readonly Head[] {
  if (type === 'bool') return [{ tag: false, fields: [] }, { tag: true, fields: [] }];
  if (type === 'i32') return [];
  return type instanceof Variant ? type.constructors() : [{ tag: null, fields: type.fields }];
}

export function resolve(type: Type, tag: Tag): Head {
  if (type === 'i32' && typeof tag === 'number' && (tag | 0) === tag) return { tag, fields: [] };
  const head = heads(type).find(h => h.tag === tag);
  if (!head) throw Error('unknown constructor or literal ' + tag);
  return head;
}

export function declarations(inputs: readonly Type[]): Set<Type> {
  const result = new Set(inputs);
  // Set iteration includes newly discovered field types, closing recursive references.
  for (const t of result) for (const head of heads(t)) for (const f of head.fields) result.add(f);
  return result;
}

/** Only a constructor with inhabited fields contributes to a witness. Seeding
 * bottom-up ensures recursive types always get a finite example, even if a
 * recursive constructor comes first or two declarations refer to each other. */
export class Domain {
  #examples = new Map<Type, Value>([['bool', false], ['i32', 0]]);

  constructor(inputs: readonly Type[]) {
    const types = declarations(inputs);
    let size;
    do {
      size = this.#examples.size;
      for (const type of types) {
        if (this.#examples.has(type)) continue;
        const first = heads(type).find(h => this.possible(h));
        if (first) this.#examples.set(type, this.example(first));
      }
    } while (size !== this.#examples.size);
    if (inputs.some(t => !this.#examples.has(t))) throw Error('uninhabited subject type');
  }

  possible(h: Head): boolean { return h.fields.every(t => this.#examples.has(t)); }
  example(h: Head): Value { return construct(h.tag, h.fields.map(t => this.#examples.get(t)!)); }

  missing(type: Type, used: ReadonlySet<Tag>): Head | undefined {
    if (type !== 'i32') return heads(type).find(h => this.possible(h) && !used.has(h.tag));
    let tag = -2147483648;
    while (used.has(tag)) tag++;
    return tag <= 2147483647 ? { tag, fields: [] } : undefined;
  }
}
