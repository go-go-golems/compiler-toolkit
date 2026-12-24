// Attribute predicates and the side tables shared by replacement, cloning and lowering.

/** Attribute types: a name and a predicate. */
export const ATTR_TYPES: Record<string, (v: unknown) => boolean> = {
  i32: v => Number.isInteger(v) && (v as number) >= -0x80000000 && (v as number) <= 0xffffffff,
  i12: v => Number.isInteger(v) && (v as number) >= -2048 && (v as number) < 2048,
  i8: v => Number.isInteger(v) && (v as number) >= -128 && (v as number) < 128,
  u8: v => Number.isInteger(v) && (v as number) >= 0 && (v as number) < 256,
  u5: v => Number.isInteger(v) && (v as number) >= 0 && (v as number) < 32,
  u16: v => Number.isInteger(v) && (v as number) >= 0 && (v as number) < 65536,
  int: v => Number.isInteger(v),
  num: v => typeof v === 'number',
  str: v => typeof v === 'string',
  bool: v => typeof v === 'boolean',
  any: () => true,
};

export const baseType = (t: string): string => (t.endsWith('?') ? t.slice(0, -1) : t);
export const typeOk = (t: string, v: unknown): boolean => (v === undefined ? t.endsWith('?') : ATTR_TYPES[baseType(t)](v));

/** A side table (tk.attr). */
export interface SideTable<T = any> {
  readonly name: string;
  set(v: object, x: T): SideTable<T>;
  get(v: object): T | undefined;
  has(v: object): boolean;
  delete(v: object): boolean;
}
/** Side tables (tk.attr) whose entries follow a value to its replacement, and all side tables (copied by clones and,
 * for blocks, by lowerings). */
export const FOLLOWING: Set<SideTable> = new Set();
export const ALL_ATTRS: Set<SideTable> = new Set();
/** `to` stands for `from` in a copy: it gets the entries that `from` has in any side table */
export function copyEntries(from: object, to: object): void {
  for (const a of ALL_ATTRS) if (a.has(from)) a.set(to, a.get(from));
}

export const isPlain = (x: unknown): x is Record<string, unknown> =>
  x !== null && typeof x === 'object' && Object.getPrototypeOf(x) === Object.prototype;
