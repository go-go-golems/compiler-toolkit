// heap.ts — the object model the rtq prototype assumes, and a host view of it. Step 5 decides the real object model;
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

export const InstanceType = { Map: 1, HeapNumber: 2, Oddball: 3 } as const;
/** an Oddball's kind field */
export const OddballKind = { undefined: 0, null: 1, true: 2, false: 3 } as const;
export type OddballName = keyof typeof OddballKind;

/** byte offsets of fields, from the object's address, for a tagging */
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

export const LAYOUT = {
  metaMap: 16,
  heapNumberMap: 32,
  oddballMap: 48,
  undefined: 64,
  null: 96,
  true: 128,
  false: 160,
  hostSpace: 1024,
  allocationStart: 4096,
  allocationLimit: 65536,
} as const;

export const META_MAP = LAYOUT.metaMap + HEAP_OBJECT_TAG;
export const HEAP_NUMBER_MAP = LAYOUT.heapNumberMap + HEAP_OBJECT_TAG;
export const ODDBALL_MAP = LAYOUT.oddballMap + HEAP_OBJECT_TAG;
/** the classes whose every object has one map, at a fixed address: a typeswitch tells them apart by comparing the map
 * (rtq's map tests; the rtq document §4). The other classes get maps with phase 3's generated heap constants. */
export const CLASS_MAPS: Readonly<Record<string, number>> = { Map: META_MAP, HeapNumber: HEAP_NUMBER_MAP, Oddball: ODDBALL_MAP };
/** the tagged pointer of each Oddball */
export const ODDBALL: Readonly<Record<OddballName, number>> = {
  undefined: LAYOUT.undefined + HEAP_OBJECT_TAG,
  null: LAYOUT.null + HEAP_OBJECT_TAG,
  true: LAYOUT.true + HEAP_OBJECT_TAG,
  false: LAYOUT.false + HEAP_OBJECT_TAG,
};
const ODDBALL_TO_NUMBER: Readonly<Record<OddballName, number>> = { undefined: NaN, null: 0, true: 1, false: 0 };
const ODDBALL_VALUE: Readonly<Record<OddballName, unknown>> = { undefined: undefined, null: null, true: true, false: false };

/** a field of a fixed object: its byte offset, how it is stored, its value (a tagged field holds a tagged pointer) */
export type FixedField = [offset: number, kind: 'tagged' | 'i32' | 'f64', value: number];
/** the objects at fixed addresses, field by field: the maps and the Oddballs */
export function fixedObjects(t: Tagging): { at: number; fields: FixedField[] }[] {
  const f = fieldsOf(t);
  const map = (at: number, type: number) => ({ at, fields: [[f.map, 'tagged', META_MAP], [f.mapInstanceType, 'i32', type]] as FixedField[] });
  return [
    map(LAYOUT.metaMap, InstanceType.Map),
    map(LAYOUT.heapNumberMap, InstanceType.HeapNumber),
    map(LAYOUT.oddballMap, InstanceType.Oddball),
    ...(Object.keys(OddballKind) as OddballName[]).map(name => ({
      at: LAYOUT[name],
      fields: [
        [f.map, 'tagged', ODDBALL_MAP],
        [f.oddballToNumber, 'f64', ODDBALL_TO_NUMBER[name]],
        [f.oddballKind, 'i32', OddballKind[name]],
      ] as FixedField[],
    })),
  ];
}

/** a tagged value on the host: a number for an i32 tagging, a BigInt for an i64 one (as mid and WebAssembly hold them) */
export type Tagged = number | bigint;

/** whether a number is held as a Smi under a tagging: an integer in its range, and not -0 */
export const isSmiNumber = (x: number, t: Tagging = TAGGING): boolean => Number.isInteger(x) && x >= t.smiMin && x <= t.smiMax && !Object.is(x, -0);

/** the host's side of the heap: writes the fixed maps, makes tagged values from numbers, reads them back */
export class HeapView {
  private hostTop: number = LAYOUT.hostSpace;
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

  /** write the fixed objects: the maps and the Oddballs */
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
    if (at + SIZE.heapNumber > LAYOUT.allocationStart) throw new Error('host space is full');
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
