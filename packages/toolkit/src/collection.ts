import { didYouMean } from './diag.ts';

/** Ordered, read-only membership. Items are the owner's live handles.
 * An explicit traversal order can include the same input more than once. */
export class Collection<K extends string, T extends { describe(): unknown }> implements Iterable<T> {
  declare protected readonly missing: string;
  declare private readonly index: ReadonlyMap<K, T>;
  declare private readonly order?: readonly T[];

  declare private readonly key: (item: T) => K;
  constructor(missing: string, source: Map<K, T> | readonly T[], key: (item: T) => K) {
    this.missing = missing;
    this.key = key;
    if (source instanceof Map) {
      this.index = source;
    } else {
      this.order = source;
      const index = new Map<K, T>();
      for (const item of source) {
        const id = key(item);
        if (!index.has(id)) index.set(id, item);
      }
      this.index = index;
    }
  }
  [Symbol.iterator]() {
    return this.order ? this.order[Symbol.iterator]() : this.index.values();
  }
  get(key: K): T {
    const item = this.index.get(key);
    if (!item) throw new TypeError(`${this.missing} '${key}'${didYouMean(key, [...this.index.keys()])}`);
    return item;
  }
  has(key: string): boolean { return this.index.has(key as K); }
  map<R>(f: (item: T, index: number) => R): R[] { return Array.from(this, f); }
  every(test: (item: T) => unknown): boolean {
    for (const item of this) if (!test(item)) return false;
    return true;
  }
  filter(test: (item: T) => unknown): Collection<K, T> {
    return new Collection(this.missing, [...this].filter(test), this.key);
  }
  describe(): ReturnType<T['describe']>[] {
    return this.map(item => item.describe() as ReturnType<T['describe']>);
  }
}
