// The collector once more, as simply as it can be said, on a copy of the memory. `watched` is an engine that stops in each
// collection and compares.
import assert from 'node:assert/strict';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { instantiateWeb } from '@go-go-golems/ctk-run/web';
import type { Compiled, Engine } from '../src/index.ts';

const REF = 0, LIS = 2, IMM = 3;
/** the machine when a collection begins: the number of arguments, E, CP, B, TR and H */
interface State { n: number; e: number; cp: number; b: number; tr: number; h: number }

/** the cells that the run can still read, in order */
export function needed(c: Compiled, m: DataView, { n, e, cp, b, tr, h }: State): number[] {
  const { at } = c, word = (a: number) => m.getInt32(a, true), out = new Set<number>(), reset = new Set<number>();
  const cell = (a: number) => reset.has(a) ? a : word(a);
  const reach = (value: number) => {
    for (const todo = [value]; todo.length;) {
      const v = todo.pop()!, tag = v & 3, a = v - tag, count = tag === IMM ? 0 : tag === REF ? 1 : tag === LIS ? 2 : (cell(a) >>> 4 & 255) + 1;
      for (let x = a; x < a + 4 * count; x += 4) if (!out.has(x)) { out.add(x); todo.push(cell(x)); }
    }
  };
  /** the table of live words: how many bytes of arguments, and the distances of the words with cells */
  const record = (slot: number) => {
    const live: number[] = [], at0 = word(at.info + 4 * slot);
    for (let q = at0 + 4; word(q); q += 4) if (!(word(q) & 1)) live.push(word(q));
    return { size: word(at0), live };
  };
  const frames = (cp: number, e: number) => { for (; e !== at.env; cp = word(e + 4), e = word(e)) for (const o of record(cp).live) reach(word(e - o)); };
  for (let i = 0; i < c.query.length; i++) reach(at.heap + 4 * i);
  for (let k = 0; k < n; k++) reach(word(at.args + 4 * k));
  frames(cp, e);
  for (let x = b, end = tr; x !== at.choice;) {
    const { size, live } = record(word(x)), begin = word(x + 12), top = word(x + 16);
    for (; end > begin; end -= 4) { const r = word(end - 4); if (r < top && !out.has(r)) reset.add(r); }
    for (const o of live) reach(word(x - o));
    frames(word(x + 8), word(x + 4));
    x -= size + 24;
  }
  assert.ok([...out].every(a => a >= at.heap && a < h), 'no root leads out of the heap');
  return [...out].sort((x, y) => x - y);
}

/** what `watched` has compared: collections, cells in front of them, and cells that were needed */
export interface Seen { collections: number; cells: number; kept: number }
/** An engine for a program that was compiled with the option `watch`. */
export function watched(c: Compiled, seen: Seen = { collections: 0, cells: 0, kept: 0 }): Engine {
  const { at } = c;
  let want: number[] = [], top = 0;
  const watch = (phase: number, n: number, e: number, cp: number, b: number, tr: number) => {
    const m = new DataView(exports.memory.buffer), h = at.heap + exports.heap();
    if (phase === 0) { want = needed(c, m, { n, e, cp, b, tr, h }); top = h; seen.collections++; seen.cells += (h - at.heap) / 4; seen.kept += want.length; }
    if (phase === 1) {
      const marked: number[] = [];
      for (let a = at.heap, k = 0; a < top; a += 4, k++) if (m.getInt32(at.bits + 4 * (k >>> 5), true) >>> (k & 31) & 1) marked.push(a);
      assert.deepEqual(marked, want, 'the marked cells');
    }
    return 0;
  };
  const { exports } = instantiateWeb(wasmBinary(c.program), { prolog: { watch } }) as { exports: any };
  return { start: exports.start, redo: exports.redo, bench: exports.bench, heap: exports.heap, memory: () => new DataView(exports.memory.buffer), close() {} };
}
