// classes.ts — what the host knows of rtq's classes (CTK-JS-003 design-doc/01 §5.1): the runtime's sources checked once,
// each class's instance type and layout, and the hash that strings carry. heap.ts's roots, the image (image.ts) and
// HeapView read objects through it, so that no field offset is written by hand twice.

import { check } from './check.ts';
import type { Checked } from './check.ts';
import { parse } from './syntax.ts';
import { runtimeSources } from './sources.ts';
import { layout } from './types.ts';
import type { ClassType, IndexedLayout } from './types.ts';
import type { ClassInfo, Tagging } from './heap.ts';
import { TAGGING } from './heap.ts';

let runtime: Checked | null = null;
/** the runtime's rtq sources (runtime/*.rtq), parsed and checked once */
export const checkedRuntime = (): Checked => (runtime ??= check(runtimeSources().map(f => parse(f.file, f.source))));

/** a class of the runtime by name */
export function runtimeClass(name: string): ClassType {
  const c = checkedRuntime().classes.get(name);
  if (!c) throw new Error(`the runtime has no class ${name}`);
  return c;
}

const layouts = new Map<string, { offsets: Map<string, number>; size: number; indexed: IndexedLayout | null }>();
/** a class's layout under the runtime's tagging */
export function classLayout(name: string, tagging: Tagging = TAGGING): { offsets: Map<string, number>; size: number; indexed: IndexedLayout | null } {
  const key = `${tagging.name}:${name}`;
  let l = layouts.get(key);
  if (!l) layouts.set(key, (l = layout(runtimeClass(name), tagging)));
  return l;
}

/** a field's offset in a class */
export function fieldOffset(cls: string, field: string, tagging: Tagging = TAGGING): number {
  const l = classLayout(cls, tagging);
  const at = l.offsets.get(field) ?? (l.indexed?.name === field ? l.indexed.offset : undefined);
  if (at === undefined) throw new Error(`class ${cls} has no field ${field}`);
  return at;
}

/** a concrete class's instance type */
export function instanceType(cls: string): number {
  const t = runtimeClass(cls).types.own;
  if (t === null) throw new Error(`class ${cls} is abstract: it has no instance type`);
  return t;
}

/** the concrete class of an instance type */
export function classOfInstanceType(t: number): string {
  for (const c of checkedRuntime().classes.values()) if (c.types.own === t) return c.name;
  throw new Error(`no class has instance type ${t}`);
}

export function classInfo(tagging: Tagging = TAGGING): ClassInfo {
  return {
    instanceType,
    instanceSize: cls => (classLayout(cls, tagging).indexed ? 0 : classLayout(cls, tagging).size),
    offset: (cls, field) => fieldOffset(cls, field, tagging),
  };
}

// ---------------------------------------------------------------- the hash of strings (design-doc/01 §5.2.3)
/** the seed of the one-at-a-time hash: fixed, so that a program's output never depends on a run */
export const STRING_HASH_SEED = 0x2545f491;
/** Bob Jenkins's one-at-a-time hash of code units, 32 bits */
export function oneAtATime(units: ArrayLike<number>): number {
  let h = STRING_HASH_SEED;
  for (let i = 0; i < units.length; i++) {
    h = (h + units[i]) >>> 0;
    h = (h + (h << 10)) >>> 0;
    h = (h ^ (h >>> 6)) >>> 0;
  }
  h = (h + (h << 3)) >>> 0;
  h = (h ^ (h >>> 11)) >>> 0;
  h = (h + (h << 15)) >>> 0;
  return h;
}
/** whether a string is a canonical array index: the decimal form of an integer from 0 to 2^32 - 2, no leading zero */
export const isArrayIndex = (s: string): boolean => /^(0|[1-9][0-9]{0,9})$/.test(s) && Number(s) <= 2 ** 32 - 2;
/** a string's hash field: bit 0 set, bit 1 the array-index bit, bits 2 to 31 the hash's low 30 bits (0 made 1) */
export function stringHashField(s: string): number {
  const units = Array.from({ length: s.length }, (_, i) => s.charCodeAt(i));
  const h = oneAtATime(units) & 0x3fffffff || 1;
  return ((h << 2) | (isArrayIndex(s) ? 2 : 0) | 1) >>> 0;
}
export const emptyStringHashField = (): number => stringHashField('');
