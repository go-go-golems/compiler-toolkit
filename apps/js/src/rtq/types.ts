// types.ts — rtq's types (the rtq document §4): machine types, and tagged types as sets of atoms. An atom is Smi or a
// class; a tagged type is the union of its atoms, kept with no atom under another, so `Smi | HeapObject` (Object) and
// `Smi | HeapNumber` (Number) are both two atoms. Subtyping, the narrowing of a typeswitch case (`narrow`) and the type
// still to be matched after it (`minus`) are set operations on atoms and the class tree.
//
// Classes are heap layouts: `layout` gives each field its offset for a tagging, aligning each field to its size.

import type { MidType } from '@go-go-golems/ctk-mid';
import type { ClassDecl } from './ast.ts';
import type { Tagging } from './representation.ts';

export const MACHINE_NAMES = ['int32', 'uint32', 'int64', 'uint64', 'float64', 'bool', 'intptr', 'RawPtr', 'uint8', 'uint16', 'void', 'never'] as const;
/** the machine types that only a field can have (a character of a string, a byte): loading one gives an int32, storing
 * one stores the int32's low bits */
export const NARROW: ReadonlySet<string> = new Set(['uint8', 'uint16']);
export type MachineName = (typeof MACHINE_NAMES)[number];

export interface MachineType {
  kind: 'machine';
  name: MachineName;
}
export interface ClassType {
  readonly layouts: Map<Tagging, ClassLayout>;
  kind: 'class';
  name: string;
  parent: ClassType | null;
  decl: ClassDecl;
  /** its own fields, in order, with their types (set when the declarations have all been read) */
  fields: { name: string; type: Type }[];
  /** its indexed field (`chars[length]: uint8`), the last of the object, of which there is one at most in a lineage */
  indexed: { name: string; length: string; type: Type } | null;
  /** `@abstract`: no object is of this class itself (it has no map and no instance type of its own) */
  abstract: boolean;
  /** the instance types of the class and its subclasses, numbered so that they are contiguous: [first, last] (set by
   * the checker; `own` is the class's own instance type, or null for an abstract class) */
  types: { own: number | null; first: number; last: number };
}
export interface SmiAtom {
  kind: 'smi';
}
export type Atom = SmiAtom | ClassType;
export interface TaggedType {
  kind: 'tagged';
  atoms: Atom[];
  /** the name it was declared with (`type Number = …`), for messages */
  alias: string | null;
}
export type Type = MachineType | TaggedType;

export const SMI: SmiAtom = { kind: 'smi' };
const MACHINE = new Map(MACHINE_NAMES.map(n => [n, { kind: 'machine', name: n } as MachineType]));
export const machine = (name: MachineName): MachineType => MACHINE.get(name)!;

/** whether t is a machine type (of this name): a plain boolean, since a false answer for one name says nothing of the kind */
export const isMachine = (t: Type, name?: MachineName): boolean => t.kind === 'machine' && (name === undefined || t.name === name);
export const isTagged = (t: Type): t is TaggedType => t.kind === 'tagged';

const atomName = (a: Atom): string => (a.kind === 'smi' ? 'Smi' : a.name);
/** a type as messages name it */
export function show(t: Type): string {
  if (t.kind === 'machine') return t.name;
  return t.alias ?? (t.atoms.map(atomName).join(' | ') || 'nothing');
}

/** an atom under another: Smi under Smi, a class under itself and its ancestors */
export function atomLe(a: Atom, b: Atom): boolean {
  if (a.kind === 'smi' || b.kind === 'smi') return a.kind === b.kind;
  for (let c: ClassType | null = a; c; c = c.parent) if (c === b) return true;
  return false;
}

/** the union of atoms, with every atom under another dropped */
export function tagged(atoms: readonly Atom[], alias: string | null = null): TaggedType {
  // atoms are unique objects (SMI, one ClassType per class), so two distinct atoms are never under each other
  const out = atoms.filter((a, i) => atoms.indexOf(a) === i && !atoms.some(b => b !== a && atomLe(a, b)));
  return { kind: 'tagged', atoms: out, alias };
}

export function isSubtype(s: Type, t: Type): boolean {
  if (isMachine(s, 'never')) return true;
  if (s.kind === 'machine' || t.kind === 'machine') return s.kind === 'machine' && t.kind === 'machine' && s.name === t.name;
  return s.atoms.every(a => t.atoms.some(b => atomLe(a, b)));
}

/** what of `r` a case of type `c` matches: the atoms of r under c, and the atoms of c under an atom of r */
export function narrow(r: TaggedType, c: TaggedType): TaggedType {
  const atoms: Atom[] = [];
  for (const a of r.atoms) if (c.atoms.some(b => atomLe(a, b))) atoms.push(a);
  for (const b of c.atoms) if (!atoms.some(a => atomLe(b, a)) && r.atoms.some(a => atomLe(b, a))) atoms.push(b);
  const t = tagged(atoms);
  return isSubtype(t, c) && isSubtype(c, t) ? { ...t, alias: c.alias } : t;
}

/** what of `r` is left after a case of type `c`: the atoms of r not under c (a class whose subclass c names stays) */
export function minus(r: TaggedType, c: TaggedType): TaggedType {
  return tagged(r.atoms.filter(a => !c.atoms.some(b => atomLe(a, b))));
}

/** a class's ancestors and itself, the root first */
export function lineage(c: ClassType): ClassType[] {
  const out: ClassType[] = [];
  for (let k: ClassType | null = c; k; k = k.parent) out.unshift(k);
  return out;
}

/** a field of a class or of one of its ancestors */
export function findField(c: ClassType, name: string): { owner: ClassType; type: Type } | null {
  for (let k: ClassType | null = c; k; k = k.parent) {
    const f = k.fields.find(x => x.name === name);
    if (f) return { owner: k, type: f.type };
  }
  return null;
}

/** the mid type of a value of type t, under a tagging; null for void and never */
export function midType(t: Type, tagging: Tagging): MidType | null {
  if (t.kind === 'tagged') return tagging.type;
  switch (t.name) {
    case 'int64':
    case 'uint64':
      return 'i64';
    case 'float64':
      return 'f64';
    case 'void':
    case 'never':
      return null;
    default:
      return 'i32';
  }
}

/** the bytes a value of a narrow or machine type takes in memory */
const BYTES: Partial<Record<MachineName, number>> = { uint8: 1, uint16: 2 };

/** the bytes a field of type t takes (and its alignment) */
export function fieldSize(t: Type, tagging: Tagging): number {
  if (t.kind === 'machine' && BYTES[t.name]) return BYTES[t.name]!;
  const m = midType(t, tagging);
  if (m === null) throw new Error(`a field of type ${show(t)}`);
  return t.kind === 'tagged' ? tagging.fieldSize : m === 'i32' ? 4 : 8;
}

/** an object's indexed field: where its elements start, how many bytes each takes, the field holding their number */
export interface IndexedLayout {
  name: string;
  /** the byte offset of element 0 */
  offset: number;
  elementSize: number;
  /** the int32 field (or Smi field) that holds the number of elements */
  length: string;
  type: Type;
}

export interface ClassLayout {
  offsets: Map<string, number>;
  size: number;
  indexed: IndexedLayout | null;
}

/** each field's offset in an object of class c, the inherited ones first, each aligned to its size; and the size (for
 * a class with an indexed field, the size of the header: an object is `size + length × elementSize`, rounded up to 8) */
export function layout(c: ClassType, tagging: Tagging): ClassLayout {
  let result = c.layouts.get(tagging);
  if (!result) c.layouts.set(tagging, result = computeLayout(c, tagging));
  return result;
}

function computeLayout(c: ClassType, tagging: Tagging): ClassLayout {
  const offsets = new Map<string, number>();
  let at = 0;
  let indexed: { name: string; length: string; type: Type } | null = null;
  for (const k of lineage(c)) {
    for (const f of k.fields) {
      const size = fieldSize(f.type, tagging);
      at = Math.ceil(at / size) * size;
      offsets.set(f.name, at);
      at += size;
    }
    if (k.indexed) indexed = k.indexed;
  }
  const size = Math.ceil(at / tagging.fieldSize) * tagging.fieldSize;
  if (!indexed) return { offsets, size, indexed: null };
  const elementSize = fieldSize(indexed.type, tagging);
  const offset = Math.ceil(at / elementSize) * elementSize;
  return { offsets, size: offset, indexed: { name: indexed.name, offset, elementSize, length: indexed.length, type: indexed.type } };
}

/** the bytes an object of a class with `length` elements takes: 8-aligned */
export const objectSize = (l: { size: number; indexed: IndexedLayout | null }, length = 0): number =>
  Math.ceil((l.size + (l.indexed ? length * l.indexed.elementSize : 0)) / 8) * 8;

export function offsetOf(cls: ClassType, field: string, tagging: Tagging): number {
  const l = layout(cls, tagging);
  const at = l.offsets.get(field) ?? (l.indexed?.name === field ? l.indexed.offset : undefined);
  if (at === undefined) throw new Error(`class ${cls.name} has no field ${field}`);
  return at;
}
