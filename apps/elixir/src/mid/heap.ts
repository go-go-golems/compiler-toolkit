import { mid } from '@go-go-golems/ctk-mid';
import type { ProgramBuilder } from '@go-go-golems/ctk-mid';
import { define } from './emit.ts';
import { CLOSURE, G, initial, NEG, PAGE, POS, WORD } from './layout.ts';

export interface HeapOptions {
  /** Usable bytes in each semispace. Inputs and the largest live set must fit. */
  space?: number;
  /** Move live terms before every allocation and overwrite the discarded space. */
  stress?: boolean;
}

export function heap({ space = PAGE, stress = false }: HeapOptions = {}) {
  // The root stack occupies the first page. A header has 28 length bits,
  // enough for 2^28 - 1 payload words plus a header in a 2^30-byte space.
  if (!Number.isInteger(space) || space < WORD || space % WORD || space > 2 ** 30)
    throw Error('expected a word-aligned Elixir semispace fitting linear memory');
  const pages = Math.ceil((PAGE + 2 * space) / PAGE);
  const p = mid.program({
    mems: [{ limits: { min: pages, max: pages } }],
    globals: initial.map(value => ({ type: { type: 'i32', mutable: true }, init: [{ op: 'i32.const', value }] })),
  });
  collector(p, space, stress);
  return p;
}

function collector(p: ProgramBuilder, space: number, stress: boolean) {
  // On entry to the collector base/top already refer to the empty destination.
  // The only possible references are into the occupied source semispace.
  define(p, '$forward', 1, (c, x) => {
    const b = c.b;
    c.returnIf(b['i32.ne'](c.tag(x), c.i(1)), x);
    const src = c.ptr(x), h = c.load(src);
    c.returnIf(b['i32.and'](h, c.i(1)), h);
    const bytes = c.bytes(c.add(c.length(h), 1)), dest = c.get(G.top);
    b['memory.copy'](dest, src, bytes);
    c.set(G.top, b['i32.add'](dest, bytes));
    c.set(G.moves, c.add(c.get(G.moves), 1));
    const ref = c.add(dest, 1);
    c.store(src, ref);
    c.ret(ref);
  });

  define(p, '$collect', 0, c => {
    const b = c.b, old = c.get(G.base);
    const base = b.select(c.i(PAGE + space), c.i(PAGE), b['i32.eq'](old, c.i(PAGE)));
    c.set(G.base, base);
    c.set(G.top, base);
    c.set(G.collections, c.add(c.get(G.collections), 1));
    const roots = c.label('roots', ['i32']), scan = c.label('scan', ['i32']);
    const fields = c.label('fields', ['i32', 'i32']), done = c.label('done');
    c.goto(roots, c.i(0));
    const [slot] = c.bind(roots);
    c.branchOut(b['i32.ge_u'](slot, c.get(G.sp)), scan, base);
    c.store(slot, c.call('$forward', c.load(slot)));
    // Mid reserves a full eight-byte root slot even for i32.
    c.goto(roots, c.add(slot, 8));

    // Copying a field can extend the scan queue. Reload top at each object.
    const [addr] = c.bind(scan);
    c.branchOut(b['i32.ge_u'](addr, c.get(G.top)), done);
    const h = c.load(addr), kind = c.kind(h);
    const end = b['i32.add'](addr, c.bytes(c.add(c.length(h), 1)));
    c.branchOut(b['i32.or'](b['i32.eq'](kind, c.i(POS)), b['i32.eq'](kind, c.i(NEG))), scan, end);
    // A closure starts with a raw code id followed by captured terms.
    const first = b.select(c.add(addr, 2 * WORD), c.add(addr, WORD), b['i32.eq'](kind, c.i(CLOSURE)));
    c.goto(fields, first, end);
    const [field, limit] = c.bind(fields);
    c.branchOut(b['i32.ge_u'](field, limit), scan, limit);
    c.store(field, c.call('$forward', c.load(field)));
    c.goto(fields, c.add(field, WORD), limit);

    c.bind(done);
    const live = b['i32.sub'](c.get(G.top), base), peak = c.get(G.livePeak);
    c.set(G.livePeak, b.select(live, peak, b['i32.gt_u'](live, peak)));
    if (stress) b['memory.fill'](old, c.i(0xff), c.i(space));
    c.ret(c.get(G.top));
  });

  define(p, '$alloc', 1, (c, bytes) => {
    const b = c.b;
    const fail = c.label('heap_full'), reserve = c.label('reserve');
    c.branchOut(b['i32.gt_u'](bytes, c.i(space)), fail);
    const available = () => b['i32.sub'](c.add(c.get(G.base), space), c.get(G.top));
    if (!stress) c.branchOut(b['i32.le_u'](bytes, available()), reserve);
    c.call('$collect');
    c.branch(b['i32.le_u'](bytes, available()), reserve, fail);
    c.bind(fail);
    b.unreachable();
    c.bind(reserve);
    const top = c.get(G.top), next = b['i32.add'](top, bytes);
    c.set(G.top, next);
    c.set(G.allocations, c.add(c.get(G.allocations), 1));
    const used = b['i32.sub'](next, c.get(G.base)), peak = c.get(G.peak);
    c.set(G.peak, b.select(used, peak, b['i32.gt_u'](used, peak)));
    c.ret(top);
  });

  // Host inputs are serialized as a graph before the first call. Loading the
  // graph cannot collect because its references point at the initial base.
  p.exportFunction('$reset', define(p, '$reset', 0, c => {
    initial.forEach((value, index) => c.set(index, c.i(value)));
    return c.ret(c.i(PAGE));
  }));
  p.exportFunction('$push', define(p, '$push', 1, (c, value) => {
    const pos = c.get(G.top), fail = c.label('input_full');
    c.branchOut(c.b['i32.ge_u'](pos, c.i(PAGE + space)), fail);
    c.store(pos, value);
    c.set(G.top, c.add(pos, WORD));
    c.ret(pos);
    c.bind(fail);
    c.b.unreachable();
  }));
  p.exportFunction('$read', define(p, '$read', 1, (c, addr) => c.ret(c.load(addr))));
  for (const [key, index] of Object.entries(G))
    p.exportFunction('$' + key, define(p, '$' + key, 0, c => c.ret(c.get(index))));
}
