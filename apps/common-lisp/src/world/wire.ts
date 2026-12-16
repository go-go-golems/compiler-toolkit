/** Positional payloads for the Common Lisp file and image encoders.
 * Each field describes its external grammar and its use of Lisp words.
 * A Map here is host metadata. Lisp hash tables live in the arena. */
import type { Word } from './heap.ts';

// Each octet is a value in its own right. Never follow it as a reference
// to another literal or arena object.
export function octets(value: unknown) {
  const items = vector(value);
  if (!items.every((n): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0 && n <= 255))
    throw Error('invalid octet');
  return items;
}

export type Ref = (word: Word) => number;
export type Read = (index: number, symbol: boolean) => Word;
export type Move = (word: Word) => Word;
export type Field<T> = {
  write(value: T, ref: Ref): unknown;
  read(value: unknown, word: Read): T;
  map(value: T, move: Move): T;
};
export type Fields<T> = { [K in keyof T]-?: Field<T[K]> };

// A codec for each field both documents its wire type and specifies whether
// a detached in-memory copy relocates that field. Optional fields use null.
export function row<T>(fields: Fields<T>): Field<T> {
  const keys = Object.keys(fields) as (keyof T)[];
  return {
    write: (v, ref) => keys.map(k => fields[k].write(v[k], ref)),
    read(v, word) {
      if (!Array.isArray(v) || v.length !== keys.length) throw Error('invalid wire record');
      const result = {} as T;
      for (const [i,k] of keys.entries()) result[k] = fields[k].read(v[i], word);
      return result;
    },
    map(v, move) {
      const result = {} as T;
      for (const k of keys) if (Object.hasOwn(v as object, k)) result[k] = fields[k].map(v[k], move);
      return result;
    },
  };
}

export function list<T>(field: Field<T>): Field<T[]> {
  return {
    write: (v, ref) => v.map(x => field.write(x, ref)),
    read(v, word) {
      if (!Array.isArray(v)) throw Error('invalid wire list');
      return v.map(x => field.read(x, word));
    },
    map: (v, move) => v.map(x => field.map(x, move)),
  };
}
export function optional<T>(field: Field<T>): Field<T | undefined> {
  return {
    write: (v, ref) => v === undefined ? null : field.write(v, ref),
    read: (v, word) => v === null ? undefined : field.read(v, word),
    map: (v, move) => v === undefined ? undefined : field.map(v, move),
  };
}
export function scalar<T>(read: (v: unknown) => T): Field<T> {
  return { write: v => v, read, map: v => v };
}
export function oneOf<const T extends string>(...values: T[]) {
  return scalar<T>(v => {
    const match = values.find(x => x === v);
    if (match === undefined) throw Error('invalid wire field, expected ' + values.join(' or '));
    return match;
  });
}
export const flag = scalar(v => {
  if (typeof v !== 'boolean') throw Error('invalid wire flag');
  return v;
});
export const text = scalar(v => {
  if (typeof v !== 'string') throw Error('invalid wire string');
  return v;
});
export function index(v: unknown): number {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0) throw Error('invalid wire index');
  return v;
}
export const id = scalar(index);
export function reference(symbol: boolean): Field<Word> {
  return { write: (v, ref) => ref(v), read: (v, word) => word(index(v), symbol), map: (v, move) => move(v) };
}
export const value = reference(false);
export const integer = scalar(v => {
  if (typeof v !== 'number' || !Number.isSafeInteger(v)) throw Error('invalid wire integer');
  return v;
});

export function vector(value: unknown, size?: number): unknown[] {
  if (!Array.isArray(value) || (size !== undefined && value.length !== size))
    throw Error('invalid wire record');
  return value;
}

export function entries<K, V>(key: Field<K>, value: Field<V>): Field<Map<K, V>> {
  return {
    map: (xs, move) => new Map(Array.from(xs, ([k, v]) => [key.map(k, move), value.map(v, move)])),
    write: (map, ref) => Array.from(map, ([k, v]) => [key.write(k, ref), value.write(v, ref)]),
    read(xs, word) {
      const map = new Map<K, V>();
      for (const pair of vector(xs)) {
        const [k, v] = vector(pair, 2);
        const id = key.read(k, word);
        if (map.has(id)) throw Error('duplicate key in image');
        map.set(id, value.read(v, word));
      }
      return map;
    },
  };
}

export function unique<T>(item: Field<T>): Field<Set<T>> {
  const items = list(item);
  return {
    map: (xs, move) => new Set(items.map([...xs], move)),
    write: (xs, ref) => items.write([...xs], ref),
    read(xs, word) {
      const result = new Set(items.read(xs, word));
      if (result.size !== vector(xs).length) throw Error('duplicate set member in image');
      return result;
    },
  };
}

export function replace<K, V>(target: Map<K, V>, source: Map<K, V>) {
  target.clear();
  for (const [key, value] of source) target.set(key, value);
}
