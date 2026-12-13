// image.ts — the startup heap image of a whole program (CTK-JS-003 design-doc/01 §4 principle 2, §5.1): everything the
// program needs before its first instruction, built here in TypeScript and emitted as data segments at fixed addresses.
// Compiled code and the rtq runtime refer to image objects by address, as constants.
//
//   roots          the objects of heap.ts ROOT_ADDRESS, from 16: maps (their prototypes are image objects), oddballs,
//                  the empty string and fixed array
//   image          from 4096: the program's strings (internalized: the string table holds them), HeapNumber constants,
//                  shared function infos, the native context, the built-in objects and functions (builtins.ts), the
//                  global object, and the runtime's state (the string table's cell)
//
// Every object is laid out by its rtq class (classes.ts): the image writes fields by class and name, never by offset.
// Objects are made when first asked for, so the rtq lowering can add a string constant while a builtin is lowered;
// `finish` writes the string table last, when every string is known.

import { classLayout, fieldOffset, instanceType, runtimeClass, stringHashField } from './rtq/classes.ts';
import { ELEMENTS_KIND, HEAP_OBJECT_TAG, LAYOUT, MAP_BITS, ROOT_ADDRESS, ROOT_MAPS, TAGGING, bitField2, fixedObjects, isSmiNumber, root } from './rtq/heap.ts';
import { WELL_KNOWN_SYMBOLS, wellKnownSymbolName } from './rtq/symbols.ts';
import { lineage } from './rtq/types.ts';
import type { ImageRefs } from './rtq/lib.ts';

/** a dictionary property's attributes (design-doc/01 §5.5): 1 read-only, 2 not enumerable, 4 not configurable */
export const ATTR = { readOnly: 1, dontEnum: 2, dontDelete: 4 } as const;
/** the slots of a NameDictionary's header */
export const DICT = { count: 0, deleted: 1, capacity: 2, nextIndex: 3, hash: 4, header: 5, entry: 3 } as const;
/** the slots of the runtime's state object (a FixedArray): the string table, the hash counter, the prototype epoch (CTK-JS-007: runtime/ics.rtq) */
/** RuntimeState's slots: the string table, the hash counter, the prototype epoch (CTK-JS-007), the program's feedback
 * vector (CTK-JS-015: a Double field's generalization clears its entries; undefined without one) */
export const STATE = { stringTable: 0, hashCounter: 1, protoEpoch: 2, feedbackVector: 3, mapCells: 4, timerTail: 5, length: 6 } as const;
/** a string table: a FixedArray whose slot 0 is the number of strings (a Smi), slots 1… the entries (undefined: empty) */
export const STRING_TABLE = { count: 0, first: 1 } as const;

const smi = (n: number): number => n * 2 ** 32;
const tag = (at: number): number => at + HEAP_OBJECT_TAG;
const oneByte = (s: string): boolean => {
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) > 0xff) return false;
  return true;
};
/** V8's ComputeUnseededHash of a uint32 (objects.rtq's KeyHash of a Smi): its low 30 bits */
export function integerHash(n: number): number {
  let h = n >>> 0;
  h = (~h + (h << 15)) >>> 0;
  h = (h ^ (h >>> 12)) >>> 0;
  h = (h + (h << 2)) >>> 0;
  h = (h ^ (h >>> 4)) >>> 0;
  h = Math.imul(h, 2057) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return h & 0x3fffffff;
}
/** the hash field of the n-th symbol or identity hash (runtime/symbols.rtq NextHashField): the integer hash of n,
 * never 0, above the computed bit (array-index bit clear) */
export const symbolHashField = (n: number): number => (((integerHash(n) || 1) << 2) | 1) >>> 0;
/** a property key of the built-in table: a string, or `@@<name>` for a well-known symbol */
export const isSymbolKey = (key: string): boolean => key.startsWith('@@');
/** the name a function defined under a key gets (SetFunctionName): `[Symbol.iterator]` for a symbol */
export const functionNameOfKey = (key: string): string => (isSymbolKey(key) ? `[Symbol.${key.slice(2)}]` : key);

/** the smallest power of two at least n */
const pow2 = (n: number): number => 2 ** Math.ceil(Math.log2(Math.max(n, 1)));

/** a property for a dictionary: its key (a string), its value (a tagged value), its attributes (and the kind bit 8:
 * an accessor, whose value is an AccessorPair or an AccessorInfo) */
export interface Property {
  key: string;
  value: number;
  attrs?: number;
}

/** a descriptor of a fast map (CTK-JS-004 design-doc/01 §5.2): a native accessor (its AccessorInfo id) or a field */
export type Descriptor = { key: string; attrs: number } & ({ accessor: number } | { field: number });
/** descriptor details: attributes bits 0-2, kind bit 3, location bit 4, field index bits 8-23 */
export const detailsOf = (d: Descriptor): number => ('accessor' in d ? d.attrs | 8 | 16 : d.attrs | (d.field << 8));
/** the native accessors (runtime/objects.rtq NativeAccessorGet) */
export const ACCESSOR = { functionName: 0, functionLength: 1, functionPrototype: 2, arrayLength: 3, stringWrapperLength: 4 } as const;

/** a map of the image: its class, prototype, bits, elements kind, in-object slots and descriptors */
export interface MapSpec {
  bits?: number;
  kind?: number;
  inObject?: number;
  descriptors?: Descriptor[];
}

/** the image objects made on demand, by name: the first `object(name)` of an image makes it (tables of the runtime,
 * such as Ryu's, register here) */
const PROVIDERS = new Map<string, (image: Image) => number>();
export function registerImageObject(name: string, make: (image: Image) => number): void {
  PROVIDERS.set(name, make);
}
// the well-known symbols: flag bit 1 (symbols.rtq)
for (const n of WELL_KNOWN_SYMBOLS) registerImageObject(wellKnownSymbolName(n), image => image.symbol(`Symbol.${n}`, 2));

export class Image implements ImageRefs {
  stdin = false;
  private buf = new ArrayBuffer(1 << 16);
  private dv = new DataView(this.buf);
  /** the next free address of the image space */
  private top: number = LAYOUT.allocationStart;
  private readonly strings = new Map<string, number>();
  private readonly named = new Map<string, number>();
  private readonly numbers = new Map<string, number>();
  private finished = false;
  /** the symbols and identity hashes made so far: the runtime's counter starts after them */
  private hashes = 0;
  /** the built-in functions of the image (installBuiltins): each one's tagged pointer and its builtin (whole.ts's
   * pruning of the builtins a program cannot reach) */
  readonly builtinFunctions = new Map<number, string>();
  /** the function table's index of a builtin (the program's module gives it: RuntimeModule.tableIndex); the image's
   * built-in functions hold it as their code */
  tableIndex: (builtin: string) => number = name => {
    throw new Error(`the image has no function table: ${name}`);
  };

  constructor() {
    // the roots, with null prototypes until the image's objects are known
    for (const { at, fields } of fixedObjects(TAGGING))
      for (const [offset, kind, value] of fields)
        if (kind === 'tagged') this.dv.setBigInt64(at + offset, BigInt(value), true);
        else if (kind === 'i32') this.dv.setInt32(at + offset, value, true);
        else this.dv.setFloat64(at + offset, value, true);
    this.named.set('RuntimeState', this.fixedArray(new Array(STATE.length).fill(root('undefined'))));
  }

  // ---------------------------------------------------------------- memory
  private ensure(end: number): void {
    if (end <= this.buf.byteLength) return;
    let size = this.buf.byteLength;
    while (size < end) size *= 2;
    const next = new ArrayBuffer(size);
    new Uint8Array(next).set(new Uint8Array(this.buf));
    this.buf = next;
    this.dv = new DataView(next);
  }
  /** where each object of the image space starts, in order (the collector's card table needs them: rtq/gc.ts) */
  readonly objects: number[] = [];
  /** `size` bytes of the image space (8-aligned): their address */
  private alloc(size: number): number {
    if (this.finished) throw new Error('the image is finished');
    const at = this.top;
    this.objects.push(at);
    this.top += Math.ceil(size / 8) * 8;
    this.ensure(this.top);
    return at;
  }
  /** the end of the image: where the root stack and the heap may start */
  get end(): number {
    return this.top;
  }

  /** write a field of the object at address `at` of class `cls`: a tagged value, or an int32 */
  set(at: number, cls: string, field: string, value: number): void {
    const t = fieldType(cls, field);
    const offset = fieldOffset(cls, field);
    if (t === 'tagged') this.dv.setBigInt64(at + offset, BigInt(value), true);
    else this.dv.setInt32(at + offset, value, true);
  }
  setTagged(at: number, offset: number, value: number): void {
    this.dv.setBigInt64(at + offset, BigInt(value), true);
  }
  getTagged(at: number, offset: number): number {
    return Number(this.dv.getBigInt64(at + offset, true));
  }

  /** a new object of a class with a fixed size, its map given or the class's root map: its address */
  private make(cls: string, map: number = root(cls)): number {
    const at = this.alloc(classLayout(cls).size);
    this.setTagged(at, 0, map);
    return at;
  }

  // ---------------------------------------------------------------- values
  /** the internalized string s (one in the image for each content): its tagged pointer */
  string(s: string): number {
    if (s === '') return root('empty_string');
    let t = this.strings.get(s);
    if (t !== undefined) return t;
    const one = oneByte(s);
    const cls = one ? 'InternalizedOneByteString' : 'InternalizedTwoByteString';
    const chars = fieldOffset(cls, 'chars');
    const at = this.alloc(chars + s.length * (one ? 1 : 2));
    this.setTagged(at, 0, root(cls));
    this.dv.setUint32(at + fieldOffset(cls, 'hashField'), stringHashField(s), true);
    this.dv.setInt32(at + fieldOffset(cls, 'length'), s.length, true);
    for (let i = 0; i < s.length; i++)
      if (one) this.dv.setUint8(at + chars + i, s.charCodeAt(i));
      else this.dv.setUint16(at + chars + 2 * i, s.charCodeAt(i), true);
    this.strings.set(s, (t = tag(at)));
    return t;
  }

  /** the content of the image's internalized string at tagged pointer t (undefined when t is none) */
  stringAt(t: number): string | undefined {
    if (this.stringsByPointer?.size !== this.strings.size) this.stringsByPointer = new Map([...this.strings].map(([s, p]) => [p, s]));
    return this.stringsByPointer.get(t);
  }
  private stringsByPointer: Map<number, string> | null = null;

  /** the property key `@@<name>` when t is a well-known symbol of the image (prune.ts: a symbol reachable code names is
   * a key it can use, as a string is), else undefined */
  symbolKeyAt(t: number): string | undefined {
    for (const n of WELL_KNOWN_SYMBOLS) if (this.named.get(wellKnownSymbolName(n)) === t) return `@@${n}`;
    return undefined;
  }

  /** a Number: a Smi, or a HeapNumber of the image (one for each value) */
  number(x: number): number {
    if (isSmiNumber(x)) return smi(x);
    const key = Object.is(x, -0) ? '-0' : String(x);
    let t = this.numbers.get(key);
    if (t === undefined) {
      const at = this.make('HeapNumber');
      this.dv.setFloat64(at + fieldOffset('HeapNumber', 'value'), x, true);
      this.numbers.set(key, (t = tag(at)));
    }
    return t;
  }

  /** a new symbol: its tagged pointer (its hash field the next of the image's counter) */
  symbol(description: string | undefined, flags: number): number {
    const at = this.make('Symbol');
    this.dv.setUint32(at + fieldOffset('Symbol', 'hashField'), symbolHashField(++this.hashes), true);
    this.set(at, 'Symbol', 'flags', flags);
    this.set(at, 'Symbol', 'description', description === undefined ? root('undefined') : this.string(description));
    return tag(at);
  }
  /** a property key: an internalized string, or `@@<name>` the well-known symbol; its tagged pointer and its hash */
  key(k: string): { value: number; hash: number } {
    if (!isSymbolKey(k)) return { value: this.string(k), hash: stringHashField(k) >>> 2 };
    const value = this.object(wellKnownSymbolName(k.slice(2)));
    return { value, hash: this.dv.getUint32(value - HEAP_OBJECT_TAG + fieldOffset('Symbol', 'hashField'), true) >>> 2 };
  }

  /** a FixedArray holding these tagged values: its tagged pointer */
  fixedArray(values: number[], map: number = root('FixedArray')): number {
    const at = this.alloc(fieldOffset('FixedArray', 'objects') + 8 * values.length);
    this.setTagged(at, 0, map);
    this.dv.setInt32(at + fieldOffset('FixedArray', 'length'), values.length, true);
    values.forEach((v, i) => this.setTagged(at, fieldOffset('FixedArray', 'objects') + 8 * i, v));
    return tag(at);
  }

  /** a ByteArray holding these bytes */
  byteArray(bytes: Uint8Array): number {
    const at = this.alloc(fieldOffset('ByteArray', 'bytes') + bytes.length);
    this.setTagged(at, 0, root('ByteArray'));
    this.dv.setInt32(at + fieldOffset('ByteArray', 'length'), bytes.length, true);
    new Uint8Array(this.buf, at + fieldOffset('ByteArray', 'bytes'), bytes.length).set(bytes);
    return tag(at);
  }

  /** a NameDictionary (design-doc/01 §5.5) holding these properties in this order, with room to grow */
  dictionary(props: Property[]): number {
    // the smallest power of two that keeps the table at most 2/3 full, and at least 4
    const capacity = Math.max(4, pow2(Math.ceil((props.length * 3) / 2) + 1));
    const slots = new Array(DICT.header + DICT.entry * capacity).fill(root('undefined'));
    slots[DICT.count] = smi(props.length);
    slots[DICT.deleted] = smi(0);
    slots[DICT.capacity] = smi(capacity);
    slots[DICT.nextIndex] = smi(props.length + 1);
    slots[DICT.hash] = smi(0);
    props.forEach((p, i) => {
      const { value: key, hash: h } = this.key(p.key);
      for (let k = 0; ; k++) {
        const e = (h + (k * (k + 1)) / 2) & (capacity - 1);
        const at = DICT.header + DICT.entry * e;
        if (slots[at] !== root('undefined')) continue;
        slots[at] = key;
        slots[at + 1] = p.value;
        slots[at + 2] = smi(((i + 1) << 8) | (p.attrs ?? 0));
        break;
      }
    });
    return this.fixedArray(slots);
  }

  /** a map of a class with several maps (JSObject's, JSFunction's), with its prototype and bits: a dictionary map by
   * default; a fast map with in-object slots and descriptors when the spec gives them */
  map(cls: string, prototype: number, bits: number = MAP_BITS.dictionary | MAP_BITS.extensible, spec: MapSpec = {}): number {
    const at = this.make('Map', root('Map'));
    const inObject = spec.inObject ?? 0;
    const ds = spec.descriptors ?? [];
    this.set(at, 'Map', 'instanceType', instanceType(cls));
    this.set(at, 'Map', 'instanceSize', classLayout(cls).size + inObject * TAGGING.fieldSize);
    this.set(at, 'Map', 'bitField', bits);
    this.set(at, 'Map', 'bitField2', bitField2(spec.kind ?? ELEMENTS_KIND.holey, inObject));
    this.set(at, 'Map', 'prototype', prototype);
    this.set(at, 'Map', 'ownDescriptors', ds.length);
    this.set(at, 'Map', 'numberOfFields', ds.filter(d => 'field' in d).length);
    this.set(at, 'Map', 'descriptors', ds.length ? this.descriptorArray(ds) : root('empty_fixed_array'));
    this.set(at, 'Map', 'transitions', root('undefined'));
    this.set(at, 'Map', 'backPointer', root('undefined'));
    this.set(at, 'Map', 'prototypeInfo', root('undefined'));
    return tag(at);
  }
  /** a DescriptorArray: the number of descriptors, then (key, details, value) triples (an accessor's value its
   * AccessorInfo, a field's the_hole) */
  descriptorArray(ds: Descriptor[]): number {
    const slots = [smi(ds.length)];
    for (const d of ds) slots.push(this.key(d.key).value, smi(detailsOf(d)), 'accessor' in d ? this.accessorInfo(d.accessor) : root('the_hole'));
    return this.fixedArray(slots, root('DescriptorArray'));
  }
  /** the AccessorInfo of a native accessor (one per id) */
  accessorInfo(id: number): number {
    return this.named_(`AccessorInfo${id}`, () => {
      const at = this.make('AccessorInfo');
      this.set(at, 'AccessorInfo', 'id', smi(id));
      return tag(at);
    });
  }
  /** record a transition of an image map (a TransitionArray of (key, details, target) triples): the elements-kind
   * transitions between the image's array maps */
  transitions(map: number, entries: [key: number, details: number, target: number][]): void {
    this.set(map - HEAP_OBJECT_TAG, 'Map', 'transitions', this.fixedArray(entries.flatMap(([k, d, t]) => [k, smi(d), t]), root('TransitionArray')));
  }
  /** set a map's back pointer */
  backPointer(map: number, back: number): void {
    this.set(map - HEAP_OBJECT_TAG, 'Map', 'backPointer', back);
  }

  /** a JSObject (or subclass) in dictionary mode with these properties: its tagged pointer. Its dictionary may be given
   * later (`setProperties`), so that objects that point to each other can be made. */
  jsObject(cls: 'JSObject' | 'JSGlobalObject' | 'JSArray', map: number, props: Property[] = []): number {
    const at = this.make(cls, map);
    this.set(at, cls, 'properties', this.dictionary(props));
    this.set(at, cls, 'elements', root('empty_fixed_array'));
    return tag(at);
  }
  /** give an image object another map */
  setMap(o: number, map: number): void {
    this.setTagged(o - HEAP_OBJECT_TAG, 0, map);
  }
  setProperties(o: number, cls: string, props: Property[]): void {
    this.set(o - HEAP_OBJECT_TAG, cls, 'properties', this.dictionary(props));
  }

  /** an AccessorPair (a getter and a setter, each a function or undefined) */
  accessorPair(getter: number, setter: number): number {
    const at = this.make('AccessorPair');
    this.set(at, 'AccessorPair', 'getter', getter);
    this.set(at, 'AccessorPair', 'setter', setter);
    return tag(at);
  }

  /** a shared function info (expected: the distinct `this.x =` stores of its code) */
  sharedFunctionInfo(name: string, length: number, flags: number, code: number, expected = 0): number {
    const at = this.make('SharedFunctionInfo');
    this.set(at, 'SharedFunctionInfo', 'name', this.string(name));
    this.set(at, 'SharedFunctionInfo', 'formalParameterCount', smi(length));
    this.set(at, 'SharedFunctionInfo', 'flags', flags);
    this.set(at, 'SharedFunctionInfo', 'code', code);
    this.set(at, 'SharedFunctionInfo', 'expectedProperties', expected);
    return tag(at);
  }

  /** a function object of the image (a built-in function, or a closure the image makes) */
  jsFunction(map: number, sfi: number, context: number, code: number, props: Property[] = []): number {
    const at = this.make('JSFunction', map);
    this.set(at, 'JSFunction', 'properties', props.length ? this.dictionary(props) : root('empty_fixed_array'));
    this.set(at, 'JSFunction', 'elements', root('empty_fixed_array'));
    this.set(at, 'JSFunction', 'shared', sfi);
    this.set(at, 'JSFunction', 'context', context);
    this.set(at, 'JSFunction', 'code', code);
    this.set(at, 'JSFunction', 'prototypeOrInitialMap', root('the_hole'));
    return tag(at);
  }

  /** a Context of the image (the native context: no enclosing context) */
  context(slots: number[], previous: number = root('undefined')): number {
    return this.fixedArray([root('undefined'), previous, ...slots], root('Context'));
  }

  // ---------------------------------------------------------------- named objects
  /** a named image object, made by `make` the first time */
  named_(name: string, make: () => number): number {
    let t = this.named.get(name);
    if (t === undefined) this.named.set(name, (t = make()));
    return t;
  }
  /** a named image object (ImageRefs): it must exist */
  object(name: string): number {
    let t = this.named.get(name);
    if (t === undefined) {
      const make = PROVIDERS.get(name);
      if (!make) throw new Error(`the image has no object ${name}`);
      this.named.set(name, (t = make(this)));
    }
    return t;
  }
  /** name an image object */
  name(name: string, t: number): number {
    if (this.named.has(name) && this.named.get(name) !== t) throw new Error(`the image already has an object ${name}`);
    this.named.set(name, t);
    return t;
  }
  has(name: string): boolean {
    return this.named.has(name);
  }

  // ---------------------------------------------------------------- the end
  /** write the string table (every internalized string, at load factor at most 1/2), the maps' prototypes, and give
   * the data segments */
  finish(): { datas: { at: number; bytes: Uint8Array }[]; end: number } {
    const all = [root('empty_string'), ...this.strings.values()];
    const capacity = Math.max(16, pow2(all.length * 2));
    const slots = new Array(STRING_TABLE.first + capacity).fill(root('undefined'));
    slots[STRING_TABLE.count] = smi(all.length);
    const keys = ['', ...this.strings.keys()];
    keys.forEach((k, i) => {
      const h = stringHashField(k) >>> 2;
      for (let n = 0; ; n++) {
        const e = (h + (n * (n + 1)) / 2) & (capacity - 1);
        if (slots[STRING_TABLE.first + e] !== root('undefined')) continue;
        slots[STRING_TABLE.first + e] = all[i];
        break;
      }
    });
    const table = this.fixedArray(slots);
    const state = this.named.get('RuntimeState')! - HEAP_OBJECT_TAG;
    this.setTagged(state, fieldOffset('FixedArray', 'objects') + 8 * STATE.stringTable, table);
    this.setTagged(state, fieldOffset('FixedArray', 'objects') + 8 * STATE.hashCounter, smi(this.hashes));
    // the prototype epoch starts at 1: an inline cache's entry made at epoch 0 is never valid (runtime/ics.rtq)
    this.setTagged(state, fieldOffset('FixedArray', 'objects') + 8 * STATE.protoEpoch, smi(1));
    // the root maps' prototypes
    for (const [name, m] of Object.entries(ROOT_MAPS_PROTOTYPES()))
      if (m && this.named.has(m)) this.set(ROOT_ADDRESS[name], 'Map', 'prototype', this.named.get(m)!);
    this.finished = true;
    const u8 = new Uint8Array(this.buf);
    return {
      datas: [
        { at: 16, bytes: u8.slice(16, LAYOUT.rootsEnd) },
        { at: LAYOUT.allocationStart, bytes: u8.slice(LAYOUT.allocationStart, this.top) },
      ],
      end: this.top,
    };
  }
}

const ROOT_MAPS_PROTOTYPES = (): Record<string, string | null> => Object.fromEntries(Object.entries(ROOT_MAPS).map(([n, m]) => [n, m.prototype]));

const taggedCache = new Map<string, Set<string>>();
/** whether a field of a class is tagged */
function fieldType(cls: string, field: string): 'tagged' | 'raw' {
  let s = taggedCache.get(cls);
  if (!s) {
    s = new Set();
    for (const k of lineage(runtimeClass(cls))) for (const f of k.fields) if (f.type.kind === 'tagged') s.add(f.name);
    taggedCache.set(cls, s);
  }
  return s.has(field) ? 'tagged' : 'raw';
}
