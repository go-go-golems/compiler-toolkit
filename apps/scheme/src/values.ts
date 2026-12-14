// Integers use two low bits. Heap references can use three because the
// allocator advances by whole 8-byte words. Remaining immediates end in 10.
export const FALSE = 2n, TRUE = 6n, EMPTY = 10n;
export const SYMBOL = 2n, STRING = 5n;
export const CLOSURE = 1n, PAIR = 3n, REAL = 7n;
export const WORD = 8;
export const word = (index: number) => ({ offset: index * WORD, align: 3 });

/** Decode a result before the next invocation resets the arena. Pairs and
 * interned data use Scheme write syntax, including dotted tails. */
export function decode(value: bigint, memory?: DataView): number | boolean | string {
  const seen = new Set<bigint>();
  function read(x: bigint): number | boolean | string {
    if (x === FALSE || x === TRUE) return x === TRUE;
    if ((x & 3n) === 0n) return Number(x >> 2n);
    if (x === EMPTY) return '()';
    if ((x & 7n) === CLOSURE) return '#<procedure>';
    if (!memory) throw Error('expected result memory');
    const tag = x & 7n;
    if (tag === SYMBOL || tag === STRING) {
      const address = Number(x - tag);
      const n = memory.getUint32(address + 4, true);
      const text = new TextDecoder().decode(new Uint8Array(memory.buffer, memory.byteOffset + address + WORD, n));
      return tag === SYMBOL ? text : JSON.stringify(text);
    }
    if ((x & 7n) === REAL) return memory.getFloat64(Number(x - REAL), true);
    if ((x & 7n) !== PAIR) throw Error('invalid Scheme result');
    const items: string[] = [], path: bigint[] = [];
    while ((x & 7n) === PAIR) {
      if (seen.has(x)) throw Error('cannot print a cyclic pair');
      seen.add(x);
      path.push(x);
      const base = Number(x - PAIR);
      items.push(show(read(memory.getBigInt64(base, true))));
      x = memory.getBigInt64(base + WORD, true);
    }
    if (x !== EMPTY) items.push('.', show(read(x)));
    for (const cell of path) seen.delete(cell);
    return '(' + items.join(' ') + ')';
  }
  return read(value);
}

export function show(value: number | string | boolean) {
  return typeof value === 'boolean' ? value ? '#t' : '#f' : String(value);
}
