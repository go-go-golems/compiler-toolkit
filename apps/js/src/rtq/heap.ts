// heap.ts — the object model the rtq prototype assumes, and a host view of it. Step 5 decides the real object model;
// this one is the smallest that lets a runtime operation allocate and read a boxed number, so that the library layer
// (lib.ts) has something real to build mid for.
//
//   tagged value   an i32. Low bit 0: a Smi, the 31-bit integer value << 1. Low bit 1: a pointer to a heap object,
//                  its address + 1.
//   heap object    8-byte aligned; its first word is its map, a tagged pointer to a Map object.
//   Map            [map: the meta map][instance type: i32]
//   HeapNumber     [map: HEAP_NUMBER_MAP][4 bytes unused][value: f64]   16 bytes
//
// Memory (one 64 KiB page): two fixed maps at 16 and 32, host-made objects from 1024 (test inputs), and the runtime's
// allocation space from 4096 to the end, given out by a bump pointer in global 0 (`top`) up to global 1 (`limit`).
//
// Field offsets follow V8's convention: a field at byte offset k of an object at tagged pointer o is at o + k - 1, so
// a load can take the tagged pointer as its address and k - 1 as its constant offset.

export const SMI_MIN = -(2 ** 30);
export const SMI_MAX = 2 ** 30 - 1;
export const HEAP_OBJECT_TAG = 1;

export const InstanceType = { Map: 1, HeapNumber: 2 } as const;

/** byte offsets of fields, from the object's address */
export const FIELD = {
  map: 0,
  mapInstanceType: 4,
  heapNumberValue: 8,
} as const;

export const SIZE = { heapNumber: 16 } as const;

export const LAYOUT = {
  metaMap: 16,
  heapNumberMap: 32,
  hostSpace: 1024,
  allocationStart: 4096,
  allocationLimit: 65536,
} as const;

export const META_MAP = LAYOUT.metaMap + HEAP_OBJECT_TAG;
export const HEAP_NUMBER_MAP = LAYOUT.heapNumberMap + HEAP_OBJECT_TAG;

/** the host's side of the heap: writes the fixed maps, makes tagged values from numbers, reads them back */
export class HeapView {
  private hostTop: number = LAYOUT.hostSpace;
  readonly dv: DataView;
  constructor(dv: DataView) {
    this.dv = dv;
  }

  /** write the two fixed maps */
  init(): this {
    for (const [at, type] of [
      [LAYOUT.metaMap, InstanceType.Map],
      [LAYOUT.heapNumberMap, InstanceType.HeapNumber],
    ] as const) {
      this.dv.setInt32(at + FIELD.map, META_MAP, true);
      this.dv.setInt32(at + FIELD.mapInstanceType, type, true);
    }
    return this;
  }

  /** x as a tagged value: a Smi when it is an integer in the Smi range and not -0, else a new HeapNumber */
  number(x: number): number {
    if (Number.isInteger(x) && x >= SMI_MIN && x <= SMI_MAX && !Object.is(x, -0)) return x * 2;
    const at = this.hostTop;
    if (at + SIZE.heapNumber > LAYOUT.allocationStart) throw new Error('host space is full');
    this.hostTop += SIZE.heapNumber;
    this.dv.setInt32(at + FIELD.map, HEAP_NUMBER_MAP, true);
    this.dv.setFloat64(at + FIELD.heapNumberValue, x, true);
    return at + HEAP_OBJECT_TAG;
  }

  isSmi(t: number): boolean {
    return (t & 1) === 0;
  }

  /** the number a tagged Number holds */
  read(t: number): number {
    if (this.isSmi(t)) return t >> 1;
    const at = t - HEAP_OBJECT_TAG;
    const map = this.dv.getInt32(at + FIELD.map, true);
    if (map !== HEAP_NUMBER_MAP) throw new Error(`${t} is not a Number: its map is ${map}`);
    return this.dv.getFloat64(at + FIELD.heapNumberValue, true);
  }

  /** how a tagged value is held, for tests and listings */
  describe(t: number): string {
    return this.isSmi(t) ? `Smi ${t >> 1}` : `HeapNumber ${this.read(t)} at ${t - HEAP_OBJECT_TAG}`;
  }
}
