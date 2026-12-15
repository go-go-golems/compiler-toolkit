import { arrayInfo, makeArray, rowMajorRef, rowMajorSet } from './arrays.ts';
import { fault, typeFault } from './faults.ts';
import type { Word } from './heap.ts';
import { list } from './list.ts';
import type { Registration } from './primitives.ts';
import type { World } from './world.ts';

/** Apply one row of the integer BOOLE table to every bit of the shape.
 * A displaced destination can overlap a later input in either direction. */
export function bitOperation(w: World, r: Registration, name: string, op: (a: bigint, b: bigint) => bigint) {
  const { heap: h, nil } = w;
  const inputs = name === 'NOT' ? 1 : 2;
  function bits(word: Word) {
    const info = arrayInfo(h, word);
    if (info?.element !== 'BIT')
      typeFault(w, word, list(h, [w.cl('ARRAY'), w.cl('BIT')]), 'expected a bit array');
    return info;
  }
  r.one('BIT-' + name, [inputs, inputs + 1], args => {
    const first = bits(args[0]), { dimensions, totalSize } = first;
    const supplied = args[inputs] ?? nil;
    const destination = supplied === w.t ? args[0] : supplied;
    let displaced = first.displacedTo !== undefined;
    for (const word of [inputs === 2 ? args[1] : undefined, destination === nil ? undefined : destination]) {
      if (word === undefined) continue;
      const info = bits(word);
      if (info.dimensions.length !== dimensions.length || dimensions.some((d, i) => d !== info.dimensions[i]))
        fault('bit arrays must have matching dimensions');
      displaced ||= info.displacedTo !== undefined;
    }
    // Private, undisplaced storage can only alias at the very same index.
    const output = destination === nil || displaced ? makeArray(w, dimensions, 'BIT') : destination;
    for (let i = 0; i < totalSize; i++) {
      const a = h.integerValue(rowMajorRef(h, args[0], i));
      const b = inputs === 2 ? h.integerValue(rowMajorRef(h, args[1], i)) : 0n;
      rowMajorSet(h, output, i, h.integer(op(a, b) & 1n));
    }
    if (destination === nil) return output;
    if (output !== destination)
      for (let i = 0; i < totalSize; i++) rowMajorSet(h, destination, i, rowMajorRef(h, output, i));
    return destination;
  });
}
