import type { AnyBuilder, AnyValue as V } from '@go-go-golems/compiler-toolkit';
import { ATOMIC, INDEXED } from './heap.ts';
import { BYTES, FALSE, TRUE, VECTOR, WORD } from './values.ts';

const length = { offset: 0, align: 2 };
const payload = { offset: WORD, align: 0 };

// A length header occupies one word, then packed bytes or Scheme words.
// Reject oversized counts while still in i64, before scaling or narrowing.
export function vectorPrimitive(b: AnyBuilder, alloc: number, require: (ok: V) => void,
                                name: string, [x, index, value]: V[]): V {
  const bytes = name.includes('bytevector'), kind = bytes ? BYTES : VECTOR;
  const i = (n: number) => b['i32.const'](n), w = (n: bigint) => b['i64.const'](n);
  const ptr = (v: V) => b['i32.wrap_i64'](v);
  const exact = (v: V) => b['i64.eqz'](b['i64.and'](v, w(3n)));
  const untag = (v: V) => b['i64.shr_u'](v, w(2n));
  const scale = (n: V) => bytes ? n : b['i32.shl'](n, i(3));
  if (name.startsWith('%')) {
    require(exact(x));
    const count = untag(x);
    const max = Math.floor((0xffffffff - WORD - (WORD - 1)) / (bytes ? 1 : WORD));
    require(b['i64.le_u'](count, w(BigInt(max))));
    const n = ptr(count);
    const size = b['i32.and'](b['i32.add'](scale(n), i(2 * WORD - 1)), i(-WORD));
    const address = b.call(size, i(bytes ? ATOMIC : INDEXED), { func: alloc, ty: 'i32' });
    // Reused words may contain references from a previous collection.
    b['memory.fill'](address, i(0), size);
    b['i32.store'](address, n, length);
    return b['i64.or'](b['i64.extend_i32_u'](address), w(kind | TRUE));
  }
  const correct = b['i64.eq'](b['i64.and'](x, w(~0xfffffff8n)), w(kind | TRUE));
  if (name.endsWith('?')) return b.select(w(TRUE), w(FALSE), correct);
  require(correct);
  const base = b['i32.sub'](ptr(x), i(Number(TRUE)));
  const n = b['i64.extend_i32_u'](b['i32.load'](base, length));
  if (name.endsWith('-length')) return b['i64.shl'](n, w(2n));
  require(exact(index));
  const offset = untag(index);
  require(b['i64.lt_u'](offset, n));
  const address = b['i32.add'](base, scale(ptr(offset)));
  if (name.endsWith('-ref')) return bytes
    ? b['i64.shl'](b['i64.load8_u'](address, payload), w(2n))
    : b['i64.load'](address, payload);
  if (bytes) {
    require(exact(value));
    require(b['i64.le_u'](untag(value), w(255n)));
    b['i64.store8'](address, untag(value), payload);
  } else b['i64.store'](address, value, payload);
  return w(FALSE);
}
