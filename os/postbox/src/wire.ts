import type { Result } from './declaration.ts';

export type Value = number | bigint | Uint8Array;
const u32 = (v: unknown): v is number => typeof v === 'number' && (v >>> 0) === v;

// Validate all fields before allocating the frame. Unit and Closed consume no bytes.
function width(type: Result, value: unknown) {
  if (type === 'U32' && u32(value)) return 4;
  if (type === 'U64' && typeof value === 'bigint' && value >= 0n && value < 1n << 64n) return 8;
  if (type === 'Bytes' && value instanceof Uint8Array && u32(value.length)) return 4 + value.length;
  if ((type === 'Unit' || type === 'Closed') && value === undefined) return 0;
  throw Error('Expected ' + type);
}

export function encode(tag: number, types: Result[], values: unknown[]) {
  if (types.length !== values.length) throw Error('Expected ' + types.length + ' arguments');
  const size = types.reduce((n, type, i) => n + width(type, values[i]), 4);
  const bytes = new Uint8Array(size);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, tag, true);
  let offset = 4;
  for (const value of values) {
    if (typeof value === 'number') {
      view.setUint32(offset, value, true);
      offset += 4;
    } else if (typeof value === 'bigint') {
      view.setBigUint64(offset, value, true);
      offset += 8;
    } else if (value instanceof Uint8Array) {
      view.setUint32(offset, value.length, true);
      bytes.set(value, offset + 4);
      offset += 4 + value.length;
    }
  }
  return bytes;
}

export function reader(bytes: Uint8Array) {
  if (!(bytes instanceof Uint8Array)) throw Error('Expected byte frame');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 0;
  function consume(n: number) {
    if (n > view.byteLength - offset) throw Error('Truncated frame');
    const start = offset;
    offset += n;
    return start;
  }
  const word = () => view.getUint32(consume(4), true);
  function read(type: Result) {
    if (type === 'U32') return word();
    if (type === 'U64') return view.getBigUint64(consume(8), true);
    if (type === 'Bytes') {
      const length = word();
      const start = consume(length);
      return new Uint8Array(bytes.subarray(start, offset));
    }
  }
  return {
    tag: word(), read,
    finish() { if (offset !== view.byteLength) throw Error('Trailing bytes'); },
  };
}
