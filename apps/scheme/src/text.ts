import type { AnyBuilder, AnyValue as V } from '@go-go-golems/compiler-toolkit';
import { MidControl } from '@go-go-golems/ctk-mid';
import { TEXT } from './heap.ts';
import { WORD } from './values.ts';

// Each spelling has one address, whether loaded as a literal or assembled
// by string-append. Its header holds the previous record and byte length.
const link = { offset: 0, align: 2 }, length = { offset: 4, align: 2 };
const byte = { offset: WORD, align: 0 };
export function textImage(texts: string[]) {
  const encoder = new TextEncoder();
  const bytes = texts.map(text => encoder.encode(text));
  let head = 0;
  // Addresses 0 and 8, when tagged, would collide with #f, #t or ().
  let end = 2 * WORD;
  const addresses = bytes.map(s => {
    const address = end;
    end += WORD * (1 + Math.ceil(s.byteLength / WORD));
    return address;
  });
  const data = new Uint8Array(end);
  const view = new DataView(data.buffer);
  bytes.forEach((s, j) => {
    const at = addresses[j];
    view.setUint32(at, head, true);
    view.setUint32(at + length.offset, s.byteLength, true);
    data.set(s, at + WORD);
    head = at;
  });
  return { bytes: data, addresses, head, end };
}

// The records are immutable. Find a prior spelling by length and bytes.
// A match releases the candidate immediately. Its allocation was the last.
export function concatenate(b: AnyBuilder, alloc: number, x: V, y: V) {
  const c = new MidControl(b);
  const i = (n: number) => b['i32.const'](n);
  const add = (a: V, d: V) => b['i32.add'](a, d);
  const n = b['i32.load'](x, length), m = b['i32.load'](y, length);
  const size = add(n, m), aligned = add(size, i(2 * WORD - 1));
  const fail = c.label('tooLarge');
  c.branchOut(b['i32.lt_u'](size, n), fail);
  c.branchOut(b['i32.lt_u'](aligned, size), fail);
  const dest = b.call(b['i32.and'](aligned, i(-WORD)), i(TEXT), { func: alloc, ty: 'i32' });
  const payload = add(dest, i(WORD));
  b['memory.copy'](payload, add(x, i(WORD)), n);
  b['memory.copy'](add(payload, n), add(y, i(WORD)), m);
  const head = b['global.get']({ global: 1, ty: 'i32' });
  const lookup = c.label('lookup', ['i32']), compare = c.label('compare', ['i32']);
  const found = c.label('found'), insert = c.label('insert');
  c.goto(lookup, head);
  const [entry] = c.bind(lookup);
  c.branchOut(b['i32.eqz'](entry), insert);
  const next = b['i32.load'](entry, link);
  c.branchOut(b['i32.ne'](b['i32.load'](entry, length), size), lookup, next);
  c.goto(compare, i(0));
  const [j] = c.bind(compare);
  c.branchOut(b['i32.eq'](j, size), found);
  const a = b['i32.load8_u'](add(entry, j), byte);
  const d = b['i32.load8_u'](add(dest, j), byte);
  c.branchOut(b['i32.ne'](a, d), lookup, next);
  c.goto(compare, add(j, i(1)));
  c.bind(found);
  b['global.set'](b['i32.sub'](dest, i(WORD)), { global: 0 });
  c.ret(entry);
  c.bind(insert);
  b['i32.store'](dest, head, link);
  b['i32.store'](dest, size, length);
  b['global.set'](dest, { global: 1 });
  c.ret(dest);
  c.bind(fail);
  b.unreachable();
}
