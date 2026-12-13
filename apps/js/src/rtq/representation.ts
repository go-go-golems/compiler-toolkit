// representation.ts — the object model the rtq prototype assumes, and a host view of it. Step 5 decides the real object model;
// this one is the smallest that lets a runtime operation allocate and read a boxed number, so that the library layer
// (lib.ts) has something real to build mid for.
//
//   tagged value   an i32 or an i64, by the Tagging (below). Low bit 0: a Smi. Low bit 1: a pointer to a heap object,
//                  its address + 1.
//                    i32: the Smi is the 31-bit integer value << 1
//                    i64: the Smi is the 32-bit integer value << 32: every int32 is a Smi
//   heap object    8-byte aligned; its first field is its map, a tagged pointer to a Map object.
//   Map            [map: the meta map][instance type: i32]
//   HeapNumber     [map: HEAP_NUMBER_MAP][4 bytes unused, i32 only][value: f64]   16 bytes either way
//   Oddball        [map: ODDBALL_MAP][padding][to_number: f64][kind: i32]          24 bytes; undefined, null, true
//                  and false, at fixed addresses (their ToNumber at the HeapNumber's value offset)
//
// Memory (one 64 KiB page): the fixed objects from 16 (three maps, the four Oddballs), host-made objects from 1024 (test
// inputs), and the runtime's allocation space from 4096 to the end, given out by a bump pointer in global 0 (`top`) up
// to global 1 (`limit`). The fixed objects are one table (fixedObjects), which the host's view and the runtime's
// InitHeap (lib.ts) both write.
//
// CTK-JS-003 (design-doc/01 §5.1) grows this to the heap of rtq's classes: the roots (ROOT_MAPS, the oddballs with the_hole
// and exception, the empty string and fixed array) at fixed addresses from 16, the host space from 4096 (2048 before
// CTK-JS-004 grew the Map), a program's
// image from 8192 (image.ts), then the root stack and the allocation space. What the roots hold is generated from the
// classes of runtime/*.rtq (classes.ts); the comments above describe the number world's three classes.
//
// Field offsets follow V8's convention: a field at byte offset k of an object at tagged pointer o is at o + k - 1, so
// a load can take the tagged pointer as its address and k - 1 as its constant offset.

/**
 * How wide a tagged value is (the rtq document's first open question, §11): what it costs is a field's size, and what
 * it buys is the Smi range. Everything that depends on it is here and in the tag helpers of lib.ts.
 */
export interface Tagging {
  readonly name: 'i32' | 'i64';
  /** the mid type of a tagged value */
  readonly type: 'i32' | 'i64';
  /** the bytes a tagged field takes */
  readonly fieldSize: 4 | 8;
  /** a Smi's tagged bits are its value shifted left by this much */
  readonly smiShift: 1 | 32;
  readonly smiMin: number;
  readonly smiMax: number;
}
export const I32_TAGGING: Tagging = { name: 'i32', type: 'i32', fieldSize: 4, smiShift: 1, smiMin: -(2 ** 30), smiMax: 2 ** 30 - 1 };
export const I64_TAGGING: Tagging = { name: 'i64', type: 'i64', fieldSize: 8, smiShift: 32, smiMin: -(2 ** 31), smiMax: 2 ** 31 - 1 };
export const TAGGINGS = { i32: I32_TAGGING, i64: I64_TAGGING } as const;
/**
 * The runtime's tagging: an i64 with 32-bit Smis, chosen by measurement (CTK-038, the ticket's scripts/04, on uu's
 * reserved CPU): on int32 pairs, the integer code tjs speculates on, it boxes 7.3 times fewer values than an i32 with
 * 31-bit Smis (498,935 against 3,622,552 in 2,000,000 additions) and takes 6.57 ns an addition against 10.51; on
 * Smi-only additions it is 2 % slower (3.08 ns against 3.02), on a sum past 2^31 the same. Its cost, a tagged field of
 * 8 bytes, comes with objects (step 6); I32_TAGGING stays as the measured alternative until then.
 */
export const TAGGING = I64_TAGGING;

export const SMI_MIN = TAGGING.smiMin;
export const SMI_MAX = TAGGING.smiMax;
export const HEAP_OBJECT_TAG = 1;

/** an Oddball's kind field (the_hole: a variable in its temporal dead zone and a deleted dictionary key; exception: the
 * sentinel a call returns when it threw, CTK-JS-003 design-doc/01 §5.7, never a value JavaScript sees) */
export const OddballKind = { undefined: 0, null: 1, true: 2, false: 3, the_hole: 4, exception: 5 } as const;
export type OddballName = keyof typeof OddballKind;
/** the oddballs a program can see as values */
export const VALUE_ODDBALLS = ['undefined', 'null', 'true', 'false'] as const;

/** byte offsets of fields, from the object's address, for a tagging (they agree with base.rtq's classes: a test) */
export const fieldsOf = (t: Tagging) =>
  ({
    map: 0,
    mapInstanceType: t.fieldSize,
    heapNumberValue: 8,
    oddballToNumber: 8,
    oddballKind: 16,
  }) as const;
export const FIELD = fieldsOf(TAGGING);

export const SIZE = { heapNumber: 16, oddball: 24 } as const;

/**
 * The roots: the objects at fixed addresses (CTK-JS-003 design-doc/01 §5.1). Each map of ROOT_MAPS takes a 32-byte slot
 * from 16 (a Map is 32 bytes with an i64 tagging), then each oddball a 32-byte slot, then the empty string and the empty
 * fixed array, 16 bytes each. What the objects hold (instance types, sizes) comes from rtq's classes (classes.ts); only
 * their addresses are fixed here, so that compiled code and the host can name them as constants.
 *
 * A map named after a class is the one map of that class; the others are maps of classes with several (JSFunction's
 * sloppy and strict maps, the dictionary maps of plain objects), with the bits and the prototype the image gives them.
 */
export interface RootMap {
  /** the class of the objects that have this map */
  cls: string;
  /** Map.bitField: 1 callable, 2 constructor, 4 dictionary map, 8 extensible */
  bits: number;
  /** the image object that is the prototype of objects with this map (null: none, or not a JSReceiver) */
  prototype: string | null;
}
export const MAP_BITS = { callable: 1, constructor: 2, dictionary: 4, extensible: 8, prototypeMap: 16, deprecated: 32 } as const;
/** Map.bitField2: the elements kind in bits 0 to 3 (CTK-JS-015 design-doc/01 §4.1: V8's six fast kinds, numbered as V8
 * numbers them, then dictionary), the in-object slots in bits 8 to 15 */
export const ELEMENTS_KIND = { packedSmi: 0, holeySmi: 1, packed: 2, holey: 3, packedDouble: 4, holeyDouble: 5, dictionary: 6 } as const;
export const bitField2 = (kind: number, inObject: number): number => kind | (inObject << 8);
const plain = (cls: string): RootMap => ({ cls, bits: 0, prototype: null });
export const ROOT_MAPS: Readonly<Record<string, RootMap>> = {
  Map: plain('Map'),
  HeapNumber: plain('HeapNumber'),
  Oddball: plain('Oddball'),
  SeqOneByteString: plain('SeqOneByteString'),
  InternalizedOneByteString: plain('InternalizedOneByteString'),
  ConsOneByteString: plain('ConsOneByteString'),
  SeqTwoByteString: plain('SeqTwoByteString'),
  InternalizedTwoByteString: plain('InternalizedTwoByteString'),
  ConsTwoByteString: plain('ConsTwoByteString'),
  FixedArray: plain('FixedArray'),
  ByteArray: plain('ByteArray'),
  FixedDoubleArray: plain('FixedDoubleArray'),
  Context: plain('Context'),
  DescriptorArray: plain('DescriptorArray'),
  TransitionArray: plain('TransitionArray'),
  PropertyArray: plain('PropertyArray'),
  SharedFunctionInfo: plain('SharedFunctionInfo'),
  AccessorPair: plain('AccessorPair'),
  AccessorInfo: plain('AccessorInfo'),
  PrototypeInfo: plain('PrototypeInfo'),
  // the maps of a class with several that never change at run time (CTK-JS-004 design-doc/01 §13.1: a map that may gain
  // a transition or a PrototypeInfo is an image object, never a root)
  JSGlobalObject: { cls: 'JSGlobalObject', bits: MAP_BITS.dictionary | MAP_BITS.extensible, prototype: 'ObjectPrototype' },
  BuiltinFunctionMap: { cls: 'JSFunction', bits: MAP_BITS.callable | MAP_BITS.dictionary | MAP_BITS.extensible, prototype: 'FunctionPrototype' },
  ObjectMap: { cls: 'JSObject', bits: MAP_BITS.dictionary | MAP_BITS.extensible, prototype: 'ObjectPrototype' },
  NullPrototypeObjectMap: { cls: 'JSObject', bits: MAP_BITS.dictionary | MAP_BITS.extensible, prototype: null },
  // the regular-expression engine (runtime/regexp-pattern.rtq, CTK-JS-006 design-doc/01 §5.1.1)
  RegExpData: plain('RegExpData'),
  RegExpCompiler: plain('RegExpCompiler'),
  // CTK-JS-011's: symbols (one map for every symbol), Map's and Set's tables
  Symbol: plain('Symbol'),
  OrderedHashTable: plain('OrderedHashTable'),
  EphemeronTable: plain('EphemeronTable'),
  BigInt: plain('BigInt'),
};
/** a root map's slot: a Map is 72 bytes with an i64 tagging */
const MAP_SLOT = 72;
const ODDBALL_SLOT = 32;
const rootMapNames = Object.keys(ROOT_MAPS);
const oddballBase = 16 + rootMapNames.length * MAP_SLOT;
const emptyBase = oddballBase + Object.keys(OddballKind).length * ODDBALL_SLOT;
/** the address (not the tagged pointer) of each root */
export const ROOT_ADDRESS: Readonly<Record<string, number>> = {
  ...Object.fromEntries(rootMapNames.map((n, i) => [n, 16 + i * MAP_SLOT])),
  ...Object.fromEntries(Object.keys(OddballKind).map((n, i) => [n, oddballBase + i * ODDBALL_SLOT])),
  empty_string: emptyBase,
  empty_fixed_array: emptyBase + 16,
};
/** the tagged pointer of a root */
export const root = (name: string): number => {
  const at = ROOT_ADDRESS[name];
  if (at === undefined) throw new Error(`no root ${name}`);
  return at + HEAP_OBJECT_TAG;
};

export const LAYOUT = {
  metaMap: ROOT_ADDRESS.Map,
  heapNumberMap: ROOT_ADDRESS.HeapNumber,
  oddballMap: ROOT_ADDRESS.Oddball,
  undefined: ROOT_ADDRESS.undefined,
  null: ROOT_ADDRESS.null,
  true: ROOT_ADDRESS.true,
  false: ROOT_ADDRESS.false,
  /** the end of the roots */
  rootsEnd: emptyBase + 32,
  hostSpace: 4096,
  allocationStart: 8192,
  allocationLimit: 65536,
} as const;
if (LAYOUT.rootsEnd > LAYOUT.hostSpace) throw new Error(`the roots (to ${LAYOUT.rootsEnd}) overlap the host space`);

export const META_MAP = root('Map');
export const HEAP_NUMBER_MAP = root('HeapNumber');
export const ODDBALL_MAP = root('Oddball');
/** the classes whose every object has one map, at a fixed address: a typeswitch tells them apart by comparing the map
 * (rtq's map tests; the rtq document §4). Other classes are told apart by their instance types. */
export const CLASS_MAPS: Readonly<Record<string, number>> = Object.fromEntries(rootMapNames.filter(n => ROOT_MAPS[n].cls === n).map(n => [n, root(n)]));
/** the tagged pointer of each Oddball */
export const ODDBALL: Readonly<Record<OddballName, number>> = Object.fromEntries(Object.keys(OddballKind).map(n => [n, root(n)])) as Record<OddballName, number>;
