// Host access to the JS heap and fixed image.
import { classInfo, classOfInstanceType, emptyStringHashField, fieldOffset } from './classes.ts';

import type { Tagging, OddballName } from './representation.ts';
import { TAGGING, HEAP_OBJECT_TAG, OddballKind, fieldsOf, SIZE, MAP_BITS, ELEMENTS_KIND, bitField2, ROOT_MAPS, ROOT_ADDRESS, root, LAYOUT, META_MAP, HEAP_NUMBER_MAP, ODDBALL_MAP, ODDBALL } from './representation.ts';

const ODDBALL_TO_NUMBER: Readonly<Record<OddballName, number>> = { undefined: NaN, null: 0, true: 1, false: 0, the_hole: NaN, exception: NaN };
const ODDBALL_VALUE: Readonly<Record<OddballName, unknown>> = { undefined: undefined, null: null, true: true, false: false, the_hole: Symbol.for('the_hole'), exception: Symbol.for('exception') };

/** what the roots' contents need from rtq's classes: each class's instance type and layout (classes.ts gives it) */
export interface ClassInfo {
  instanceType(cls: string): number;
  /** a class's fixed size in bytes, 0 for a class with an indexed field */
  instanceSize(cls: string): number;
  /** a field's offset */
  offset(cls: string, field: string): number;
}

/** a field of a fixed object: its byte offset, how it is stored, its value (a tagged field holds a tagged pointer) */
export type FixedField = [offset: number, kind: 'tagged' | 'i32' | 'f64', value: number];
/** the objects at fixed addresses, field by field: the maps, the Oddballs, the empty string and fixed array. A map's
 * prototype is null here; the image of a program writes the real one (image.ts). */
export function fixedObjects(t: Tagging, info: ClassInfo = classInfo()): { at: number; fields: FixedField[] }[] {
  const f = fieldsOf(t);
  const nul = root('null');
  const map = (name: string) => {
    const m = ROOT_MAPS[name];
    return {
      at: ROOT_ADDRESS[name],
      fields: [
        [f.map, 'tagged', META_MAP],
        [info.offset('Map', 'instanceType'), 'i32', info.instanceType(m.cls)],
        [info.offset('Map', 'instanceSize'), 'i32', info.instanceSize(m.cls)],
        [info.offset('Map', 'bitField'), 'i32', m.bits],
        [info.offset('Map', 'bitField2'), 'i32', m.bits & MAP_BITS.dictionary ? ELEMENTS_KIND.holey : 0],
        [info.offset('Map', 'prototype'), 'tagged', nul],
        [info.offset('Map', 'ownDescriptors'), 'i32', 0],
        [info.offset('Map', 'numberOfFields'), 'i32', 0],
        [info.offset('Map', 'descriptors'), 'tagged', root('empty_fixed_array')],
        [info.offset('Map', 'transitions'), 'tagged', root('undefined')],
        [info.offset('Map', 'backPointer'), 'tagged', root('undefined')],
        [info.offset('Map', 'prototypeInfo'), 'tagged', root('undefined')],
      ] as FixedField[],
    };
  };
  return [
    ...Object.keys(ROOT_MAPS).map(map),
    ...(Object.keys(OddballKind) as OddballName[]).map(name => ({
      at: ROOT_ADDRESS[name],
      fields: [
        [f.map, 'tagged', ODDBALL_MAP],
        [f.oddballToNumber, 'f64', ODDBALL_TO_NUMBER[name]],
        [f.oddballKind, 'i32', OddballKind[name]],
      ] as FixedField[],
    })),
    // the empty string: internalized, one-byte, its hash computed (the hash of no code units: classes.ts STRING_HASH)
    {
      at: ROOT_ADDRESS.empty_string,
      fields: [
        [f.map, 'tagged', root('InternalizedOneByteString')],
        [info.offset('Name', 'hashField'), 'i32', emptyStringHashField()],
        [info.offset('String', 'length'), 'i32', 0],
      ] as FixedField[],
    },
    { at: ROOT_ADDRESS.empty_fixed_array, fields: [[f.map, 'tagged', root('FixedArray')], [info.offset('FixedArrayBase', 'length'), 'i32', 0]] as FixedField[] },
  ];
}

/** a tagged value on the host: a number for an i32 tagging, a BigInt for an i64 one (as mid and WebAssembly hold them) */
export type Tagged = number | bigint;

/** whether a number is held as a Smi under a tagging: an integer in its range, and not -0 */
export const isSmiNumber = (x: number, t: Tagging = TAGGING): boolean => Number.isInteger(x) && x >= t.smiMin && x <= t.smiMax && !Object.is(x, -0);

/** the host's side of the heap: writes the fixed maps, makes tagged values from numbers, reads them back */
export class HeapView {
  private hostTop: number = LAYOUT.hostSpace;
  private hostEnd: number = LAYOUT.allocationStart;
  /** make host objects in [from, to) instead of the host space (a test placing inputs in a module's heap) */
  useSpace(from: number, to: number): this {
    this.hostTop = from;
    this.hostEnd = to;
    return this;
  }
  /** where the next host object goes */
  get next(): number {
    return this.hostTop;
  }
  readonly dv: DataView;
  readonly tagging: Tagging;
  constructor(dv: DataView, tagging: Tagging = TAGGING) {
    this.dv = dv;
    this.tagging = tagging;
  }

  /** a tagged field's value at a byte address */
  private field(at: number): number {
    return this.tagging.type === 'i32' ? this.dv.getInt32(at, true) : Number(this.dv.getBigInt64(at, true));
  }
  private setField(at: number, v: number): void {
    if (this.tagging.type === 'i32') this.dv.setInt32(at, v, true);
    else this.dv.setBigInt64(at, BigInt(v), true);
  }
  /** an address + the heap object tag, as a tagged value */
  private pointer(at: number): Tagged {
    return this.tagging.type === 'i32' ? at + HEAP_OBJECT_TAG : BigInt(at + HEAP_OBJECT_TAG);
  }

  /** write the fixed objects: the maps, the Oddballs, the empty string and fixed array */
  init(): this {
    for (const { at, fields } of fixedObjects(this.tagging))
      for (const [offset, kind, value] of fields)
        if (kind === 'tagged') this.setField(at + offset, value);
        else if (kind === 'i32') this.dv.setInt32(at + offset, value, true);
        else this.dv.setFloat64(at + offset, value, true);
    return this;
  }

  /** an Oddball as a tagged value */
  oddball(name: OddballName): Tagged {
    return this.tagging.type === 'i32' ? ODDBALL[name] : BigInt(ODDBALL[name]);
  }

  /** the JavaScript value a tagged Number or Oddball holds */
  value(t: Tagged): unknown {
    if (this.isSmi(t)) return this.read(t);
    const at = this.address(t);
    const f = fieldsOf(this.tagging);
    if (this.field(at + f.map) !== ODDBALL_MAP) return this.read(t);
    const kind = this.dv.getInt32(at + f.oddballKind, true);
    const name = (Object.keys(OddballKind) as OddballName[]).find(n => OddballKind[n] === kind);
    if (!name) throw new Error(`${t} is an Oddball of no kind (${kind})`);
    return ODDBALL_VALUE[name];
  }

  /** x as a tagged value: a Smi when it is an integer in the Smi range and not -0, else a new HeapNumber */
  number(x: number): Tagged {
    if (isSmiNumber(x, this.tagging)) return this.tagging.type === 'i32' ? x * 2 : BigInt(x) << 32n;
    const at = this.hostTop;
    if (at + SIZE.heapNumber > this.hostEnd) throw new Error('host space is full');
    this.hostTop += SIZE.heapNumber;
    const f = fieldsOf(this.tagging);
    this.setField(at + f.map, HEAP_NUMBER_MAP);
    this.dv.setFloat64(at + f.heapNumberValue, x, true);
    return this.pointer(at);
  }

  isSmi(t: Tagged): boolean {
    return typeof t === 'bigint' ? (t & 1n) === 0n : (t & 1) === 0;
  }

  /** the address of the heap object a tagged pointer points to */
  address(t: Tagged): number {
    return Number(t) - HEAP_OBJECT_TAG;
  }

  // ---------------------------------------------------------------- strings (CTK-JS-003; the i64 tagging only)
  /** s as a new sequential string in the host space: one-byte when every code unit is at most 0xFF (design-doc/01
   * §5.2.1, invariant 1), its hash field not computed */
  string(s: string): Tagged {
    const oneByte = [...s].every((_, i) => s.charCodeAt(i) <= 0xff);
    const cls = oneByte ? 'SeqOneByteString' : 'SeqTwoByteString';
    const size = Math.ceil((fieldOffset(cls, 'chars') + s.length * (oneByte ? 1 : 2)) / 8) * 8;
    const at = this.hostTop;
    if (at + size > this.hostEnd) throw new Error('host space is full');
    this.hostTop += size;
    this.setField(at, root(cls));
    this.dv.setUint32(at + fieldOffset(cls, 'hashField'), 0, true);
    this.dv.setInt32(at + fieldOffset(cls, 'length'), s.length, true);
    for (let i = 0; i < s.length; i++)
      if (oneByte) this.dv.setUint8(at + fieldOffset(cls, 'chars') + i, s.charCodeAt(i));
      else this.dv.setUint16(at + fieldOffset(cls, 'chars') + 2 * i, s.charCodeAt(i), true);
    return this.pointer(at);
  }

  /** the class of the heap object a tagged pointer points to, by its map's instance type */
  classOf(t: Tagged): string {
    const map = this.field(this.address(t));
    return classOfInstanceType(this.dv.getInt32(map - HEAP_OBJECT_TAG + fieldOffset('Map', 'instanceType'), true));
  }

  /** the code units of a string, whatever its representation (a cons string is read through both halves) */
  readString(t: Tagged): string {
    const at = this.address(t);
    const cls = this.classOf(t);
    const length = this.dv.getInt32(at + fieldOffset('String', 'length'), true);
    if (cls === 'ConsOneByteString' || cls === 'ConsTwoByteString') {
      const first = this.field(at + fieldOffset(cls, 'first'));
      const second = this.field(at + fieldOffset(cls, 'second'));
      const s = this.readString(first) + this.readString(second);
      if (s.length !== length) throw new Error(`a cons string of length ${length} holds ${s.length} code units`);
      return s;
    }
    const twoByte = cls === 'SeqTwoByteString' || cls === 'InternalizedTwoByteString';
    if (!twoByte && cls !== 'SeqOneByteString' && cls !== 'InternalizedOneByteString') throw new Error(`${t} is a ${cls}, not a string`);
    const chars = at + fieldOffset(cls, 'chars');
    let s = '';
    for (let i = 0; i < length; i++) s += String.fromCharCode(twoByte ? this.dv.getUint16(chars + 2 * i, true) : this.dv.getUint8(chars + i));
    return s;
  }

  /** the number a tagged Number holds */
  read(t: Tagged): number {
    if (this.isSmi(t)) return typeof t === 'bigint' ? Number(t >> 32n) : t >> 1;
    const at = this.address(t);
    const f = fieldsOf(this.tagging);
    const map = this.field(at + f.map);
    if (map !== HEAP_NUMBER_MAP) throw new Error(`${t} is not a Number: its map is ${map}`);
    return this.dv.getFloat64(at + f.heapNumberValue, true);
  }

  /** how a tagged value is held, for tests and listings */
  describe(t: Tagged): string {
    return this.isSmi(t) ? `Smi ${this.read(t)}` : `HeapNumber ${this.read(t)} at ${this.address(t)}`;
  }
}
