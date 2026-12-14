import type { AnyBuilder, AnyValue as V } from '@go-go-golems/compiler-toolkit';
import { MidControl } from '@go-go-golems/ctk-mid';
import { CHARACTER, FALSE, TRUE } from './values.ts';
import { expansions, ranges } from './unicode-data.ts';

interface Table { address: number; count: number }

// Only load tables needed by the module. Entries contain inclusive endpoints
// and a signed delta from the input scalar to the simple mapping or digit.
export function characterImage(used: Set<string>, start: number) {
  const tables = new Map<string, Table>();
  const data: number[] = [];
  for (const [name, entries] of Object.entries(ranges)) {
    if (!used.has(name)) continue;
    tables.set(name, { address: start + 4 * data.length, count: entries.length / 3 });
    data.push(...entries);
  }
  for (const [name, mappings] of Object.entries(expansions)) {
    const key = '%full-' + name;
    if (!used.has(key)) continue;
    const entries = Object.entries(mappings);
    tables.set(key, { address: start + 4 * data.length, count: entries.length });
    for (const [input, mapped] of entries) {
      if (mapped.length > 3) throw Error('Unicode expansion exceeds the generated record');
      data.push(Number(input), mapped[0], mapped[1], mapped[2] ?? -1);
    }
  }
  if (data.length % 2) data.push(0);
  const bytes = new Uint8Array(data.length * 4), view = new DataView(bytes.buffer);
  data.forEach((n, j) => view.setInt32(j * 4, n, true));
  return { tables, bytes, end: start + bytes.length };
}

export function characterPrimitive(b: AnyBuilder, require: (ok: V) => void, name: string,
                                   x: V, table?: Table, part?: V): V {
  const i = (n: number) => b['i32.const'](n), w = (n: bigint) => b['i64.const'](n);
  const bool = (test: V) => b.select(w(TRUE), w(FALSE), test);
  const character = (code: V) => b['i64.or'](w(CHARACTER | TRUE), b['i64.shl'](b['i64.extend_i32_u'](code), w(3n)));
  if (name === 'integer->char') {
    require(b['i64.eqz'](b['i64.and'](x, w(3n))));
    require(b['i64.le_u'](x, w(0x10ffffn << 2n)));
    const code = b['i32.shr_u'](b['i32.wrap_i64'](x), i(2));
    require(b['i32.gt_u'](b['i32.sub'](code, i(0xd800)), i(0x7ff)));
    return character(code);
  }
  const valid = b['i64.eq'](b['i64.and'](x, w(~0xfffffff8n)), w(CHARACTER | TRUE));
  if (name === 'char?') return bool(valid);
  require(valid);
  const code = b['i32.shr_u'](b['i32.wrap_i64'](x), i(3));
  const integer = (z: V) => b['i64.shl'](b['i64.extend_i32_u'](z), w(2n));
  if (name === 'char->integer') return integer(code);
  if (!table) throw Error('missing character data for ' + name);
  const c = new MidControl(b);
  const loop = c.label('unicode', ['i32', 'i32']), done = c.label('mapped', ['i64']);
  c.goto(loop, i(0), i(table.count));
  const [lo, hi] = c.bind(loop);
  const full = name.startsWith('%full-');
  const transform = !full && name.endsWith('case');
  c.branchOut(b['i32.ge_u'](lo, hi), done, transform ? x : w(FALSE));
  const mid = b['i32.shr_u'](b['i32.add'](lo, hi), i(1));
  const entry = b['i32.add'](i(table.address), b['i32.mul'](mid, i(full ? 16 : 12)));
  const field = (offset: number) => b['i32.load'](entry, { offset, align: 2 });
  c.branchOut(b['i32.lt_u'](code, field(0)), loop, lo, mid);
  c.branchOut(b['i32.gt_u'](code, field(full ? 0 : 4)), loop, b['i32.add'](mid, i(1)), hi);
  if (full) {
    // part is an exact integer shifted left by two, already a byte offset.
    require(b['i64.le_u'](part!, w(8n)));
    const address = b['i32.add'](entry, b['i32.wrap_i64'](part!));
    const scalar = b['i32.load'](address, { offset: 4, align: 2 });
    c.goto(done, b.select(w(FALSE), character(scalar), b['i32.eq'](scalar, i(-1))));
  } else {
    const mapped = b['i32.add'](code, field(8));
    c.goto(done, transform ? character(mapped) : name === 'digit-value' ? integer(mapped) : w(TRUE));
  }
  return c.bind(done)[0];
}
