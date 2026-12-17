// Direct Mid control for 02-impact.lisp. No Lisp compiler or answer data.
import assert from 'node:assert/strict';
import { tk } from '@go-go-golems/compiler-toolkit';
import { mid, MidControl, verifyMid } from '@go-go-golems/ctk-mid';
import { nativeWindow } from '@go-go-golems/ctk-run/window';

const bytes = BigInt64Array.BYTES_PER_ELEMENT;
export const count = 0, begin = 1, end = 2, total = 3;

// The graph contents, current size, endpoints and sum are all live inputs.
// Only the capacity of each disjoint array is known to the emitter.
export function layout(vertices, edges) {
  let words = total + 1;
  function lanes(length) {
    const capacity = 2 ** Math.ceil(Math.log2(length)), base = words;
    words += capacity;
    return { base, capacity };
  }
  const rows = () => ({ starts: lanes(vertices + 1), targets: lanes(edges) });
  const imports = rows(), consumers = rows();
  const pending = lanes(vertices), forward = lanes(vertices), backward = lanes(vertices);
  return { words, imports, consumers, pending, forward, backward };
}

export function pack(l, data, graph) {
  const n = graph.names.length, edges = graph.edges;
  assert(n > 0 && n < l.imports.starts.capacity && n <= l.pending.capacity);
  assert(edges.length <= l.imports.targets.capacity && data.length === l.words);
  data.fill(0n);
  data[count] = BigInt(n);
  function encode(rows, direction) {
    const counts = new Uint32Array(n);
    for (const edge of edges) {
      const from = edge[direction];
      assert(Number.isInteger(from) && from >= 0 && from < n);
      counts[from]++;
    }
    let cursor = 0;
    for (let i = 0; i < n; i++) {
      cursor += counts[i];
      data[rows.starts.base + i + 1] = BigInt(cursor);
    }
    // CONS prepends in the Lisp indexer. Fill each physical row backwards.
    for (const edge of edges) {
      const from = edge[direction];
      const at = Number(data[rows.starts.base + from]) + --counts[from];
      data[rows.targets.base + at] = BigInt(edge[1 - direction]);
    }
  }
  encode(l.imports, 0);
  encode(l.consumers, 1);
}

function emitRange(b, l) {
  const c = new MidControl(b);
  const int = value => b['i32.const'](value);
  const i64 = value => b['i64.extend_i32_u'](value);
  const i32 = value => b['i32.wrap_i64'](value);
  const next = i => b['i32.add'](i, int(1));
  const plus = (x, y) => b['i64.add'](x, y);
  const times = (x, y) => b['i64.mul'](x, y);
  const reached = (i, limit) => b['i32.ge_u'](i, limit);
  const zero = b['i64.const'](0n), one = b['i64.const'](1n);
  const at = word => ({ align: 3, offset: bytes * word });
  const header = word => b['i64.load'](int(0), at(word));
  // Keep fixed offsets separate from the aligned variable base. Run proves
  // the maximum addressed extent before and after target preparation.
  const addr = (lanes, i) => b['i32.and'](b['i32.shl'](i, int(3)), int((lanes.capacity - 1) * bytes));
  const read = (lanes, i) => b['i64.load'](addr(lanes, i), at(lanes.base));
  const write = (lanes, i, value) => b['i64.store'](addr(lanes, i), value, at(lanes.base));
  const size = header(count), n = i32(size), limit = i32(header(end));
  const scale = plus(times(size, size), one);

  // This fragment runs once per direction at construction. The emitted
  // worklist visits rows in the order packed above, marking on insertion.
  function reach(rows, start, mask) {
    const clear = c.label('clear', ['i32']), seed = c.label('seed');
    const node = c.label('node', ['i32','i32']), edge = c.label('edge', ['i32','i32']);
    const complete = c.label('complete');
    c.goto(clear, int(0));
    const [i] = c.bind(clear);
    c.branchOut(reached(i, n), seed);
    write(mask, i, zero);
    c.goto(clear, next(i));

    c.bind(seed);
    write(mask, start, one);
    write(l.pending, int(0), i64(start));
    c.goto(node, int(0), int(1));

    const [head, tail] = c.bind(node);
    c.branchOut(reached(head, tail), complete);
    const u = i32(read(l.pending, head));
    const stop = i32(read(rows.starts, next(u)));
    c.goto(edge, i32(read(rows.starts, u)), tail);

    const [cursor, length] = c.bind(edge);
    c.branchOut(reached(cursor, stop), node, next(head), length);
    const neighbor = read(rows.targets, cursor), v = i32(neighbor);
    const advance = next(cursor);
    c.branchOut(b['i64.ne'](read(mask, v), zero), edge, advance, length);
    write(mask, v, one);
    write(l.pending, length, neighbor);
    c.goto(edge, advance, next(length));
    c.bind(complete);
  }

  const range = c.label('range', ['i32','i64']), done = c.label('done');
  c.goto(range, i32(header(begin)), header(total));
  const [source, sum] = c.bind(range);
  c.branchOut(reached(source, limit), done);
  reach(l.imports, source, l.forward);
  reach(l.consumers, source, l.backward);

  const reduce = c.label('reduce', ['i32','i64','i64']), publish = c.label('publish');
  c.goto(reduce, int(0), zero, zero);
  const [i, affected, component] = c.bind(reduce);
  c.branchOut(reached(i, n), publish);
  const affectedBit = read(l.backward, i);
  const member = b['i64.and'](read(l.forward, i), affectedBit);
  write(l.forward, i, member);
  const weight = i64(next(i));
  c.goto(reduce, next(i), plus(affected, times(weight, affectedBit)), plus(component, times(weight, member)));

  c.bind(publish);
  c.goto(range, next(source), plus(sum, plus(times(affected, scale), component)));

  c.bind(done);
  b['i64.store'](int(0), i64(source), at(begin));
  b['i64.store'](int(0), sum, at(total));
  c.ret();
}

export function compile(l, phase) {
  const unit = phase('lower', () => {
    const pages = Math.ceil(l.words * bytes / 65536);
    const p = mid.program({ mems: [{ limits: { min: pages, max: pages } }] });
    const entry = p.declare('range', [], []);
    p.exportFunction('range', entry);
    p.define(entry, b => emitRange(b, l));
    return p.finish();
  });
  phase('optimize', () => {
    unit.ir.apply(tk.std.verifySSA).apply(verifyMid);
    mid.standard.run(unit.ir);
    unit.ir.apply(tk.std.verifySSA).apply(verifyMid);
  });
  return phase('link', () => nativeWindow(unit, [l.words]));
}
