import { structureStart } from './structures.ts';
import { numberKey, numeric } from './arithmetic.ts';
import { arrayInfo, isStringElement, rowMajorRef } from './arrays.ts';
import type { Heap, Word } from './heap.ts';
import { upcase } from './characters.ts';
import { isPathname, pathnameKey } from './pathnames.ts';
import { COUNT, isTable, tableTest, type TableTest } from './table-storage.ts';
import type { World } from './world.ts';

// FNV-1a's unsigned 64-bit recurrence on ordered words or UTF-16 units.
// Finish with MurmurHash3 fmix64 to disperse high bits into small bucket
// indices. The low 62 bits of a nonnegative fixnum are available for SXHASH.
function mix(seed: bigint, x: bigint) {
  return BigInt.asUintN(64, (seed ^ x) * 0x100000001b3n);
}
function text(s: string) {
  let seed = 0xcbf29ce484222325n;
  for (let i = 0; i < s.length; i++) seed = mix(seed, BigInt(s.charCodeAt(i)));
  return seed;
}
function finish(x: bigint) {
  x = BigInt.asUintN(64, (x ^ (x >> 33n)) * 0xff51afd7ed558ccdn);
  x = BigInt.asUintN(64, (x ^ (x >> 33n)) * 0xc4ceb9fe1a85ec53n);
  return BigInt.asUintN(62, x ^ (x >> 33n));
}

function typedNumber(h: Heap, x: Word): bigint {
  switch (h.kind(x)) {
    // Similar numbers share a hash across images, including signed zeros.
    // String(-0) is '0'. EQL still compares the original keys in the bucket.
    case 'float': return text(h.floatFormat(x) + String(h.floatValue(x)));
    case 'complex': case 'ratio':
      return mix(mix(text(h.kind(x)), typedNumber(h, h.get(x, 0))), typedNumber(h, h.get(x, 1)));
    default: return text('integer' + h.integerValue(x));
  }
}

type Frame = { x: Word; direct: boolean; limit: number; index: number; hash: bigint };
type Test = TableTest | 'SXHASH';

function node(w: World, test: Test, x: Word): bigint | Frame {
  const h = w.heap, kind = h.kind(x);
  if (numeric(kind)) return test === 'EQUALP' ? text(numberKey(h, x)) : typedNumber(h, x);
  if (test === 'EQL') return BigInt.asUintN(64, x);
  if (kind === 'record' && isPathname(w, x)) return text(pathnameKey(w, x, test === 'EQUALP'));
  if (test === 'EQUALP' && kind === 'record') {
    const d = w.structures.of(x);
    if (d) return { x, direct: true, limit: h.length(x), index: structureStart, hash: text(w.symbol(d.name).name) };
  }
  if (kind === 'character') return test === 'EQUALP' ? h.character(upcase(h.characterValue(x))) : x;
  if (kind === 'symbol') return mix(text('symbol'), text(w.symbol(x).name));
  if (kind === 'pair') return { x, direct: true, limit: 2, index: 0, hash: text('pair') };
  const a = arrayInfo(h, x);
  if (a) {
    const vector = a.dimensions.length === 1, limit = a.fillPointer ?? a.totalSize;
    if (test === 'EQUALP' || vector && (a.element === 'BIT' || isStringElement(a.element))) {
      let hash = text(test === 'EQUALP' ? 'array' : a.element === 'BIT' ? 'BIT' : 'CHARACTER');
      hash = mix(hash, BigInt(a.dimensions.length));
      if (!vector) for (const d of a.dimensions) hash = mix(hash, BigInt(d));
      return { x, direct: false, limit, index: 0, hash: mix(hash, BigInt(limit)) };
    }
  }
  // Table keys compare by their own test, and values can be cyclic. Only
  // count and test are guaranteed independent of bucket order.
  if (test === 'EQUALP' && isTable(w, x)) return mix(text(tableTest(w, x)), h.get(x, COUNT));
  // Opaque SXHASH inputs cannot include a session-local handle. Mutation of
  // an array that EQUAL treats by identity must not affect its SXHASH.
  return test === 'SXHASH' ? text(kind) : BigInt.asUintN(64, x);
}

/** Hash the ordered unfolding, so sharing a subtree or copying it gives the
 * same result. An active edge makes the whole traversal cyclic. EQUAL can
 * equate cycles of different periods, so traversal depth cannot enter it. */
export function hashCode(w: World, test: Test, root: Word): bigint {
  if (test === 'EQ') return finish(BigInt.asUintN(64, root));
  const stack: Frame[] = [], memo = new Map<Word, bigint | null>();
  let x = root;
  for (;;) {
    const cached = memo.get(x);
    if (cached === null) return finish(text('cyclic'));
    let part = cached ?? node(w, test, x);
    if (typeof part !== 'bigint') {
      stack.push(part);
      memo.set(x, null);
    }
    for (;;) {
      if (typeof part === 'bigint') {
        if (!stack.length) return finish(part);
        const parent = stack[stack.length - 1];
        parent.hash = mix(parent.hash, part);
      }
      const frame = stack[stack.length - 1];
      if (frame.index < frame.limit) {
        const i = frame.index++;
        x = frame.direct ? w.heap.get(frame.x, i) : rowMajorRef(w.heap, frame.x, i);
        break;
      }
      stack.pop();
      part = frame.hash;
      memo.set(frame.x, part);
    }
  }
}
