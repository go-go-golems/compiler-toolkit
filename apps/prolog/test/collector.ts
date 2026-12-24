// The collector once more, as simply as it can be said, on a copy of the memory. `watched` is an engine that stops in each
// collection and compares every address and every cell.
import assert from 'node:assert/strict';
import { wasmBinary } from '@go-go-golems/ctk-backend/wasm';
import { instantiateWeb } from '@go-go-golems/ctk-run/web';
import type { Compiled, Engine } from '../src/index.ts';

const REF = 0, LIS = 2, IMM = 3;
/** the machine when a collection begins: the number of arguments, E, CP, B, TR and H */
interface State { n: number; e: number; cp: number; b: number; tr: number; h: number }

/** what a collection has to find, and what the memory has to be behind it */
export function collected(c: Compiled, m: DataView, { n, e, cp, b, tr, h }: State) {
  const { at } = c, word = (a: number) => m.getInt32(a, true), needed = new Set<number>(), reset = new Set<number>(), outside: number[] = [];
  const cell = (a: number) => reset.has(a) ? a : word(a);
  const reach = (value: number) => {
    for (const todo = [value]; todo.length;) {
      const v = todo.pop()!, tag = v & 3, a = v - tag, count = tag === IMM ? 0 : tag === REF ? 1 : tag === LIS ? 2 : (cell(a) >>> 4 & 255) + 1;
      for (let x = a; x < a + 4 * count; x += 4) if (!needed.has(x)) { needed.add(x); todo.push(cell(x)); }
    }
  };
  const root = (a: number) => { outside.push(a); reach(word(a)); };
  /** the table of live words: how many bytes of arguments, and the distances of the words with cells */
  const record = (slot: number) => {
    const live: number[] = [], at0 = word(at.info + 4 * slot);
    for (let q = at0 + 4; word(q); q += 4) if (!(word(q) & 1)) live.push(word(q));
    return { size: word(at0), live };
  };
  const frames = (cp: number, e: number) => { for (; e !== at.env; cp = word(e + 4), e = word(e)) for (const o of record(cp).live) root(e - o); };
  for (let i = 0; i < c.query.length; i++) reach(at.heap + 4 * i);
  for (let k = 0; k < n; k++) root(at.args + 4 * k);
  frames(cp, e);
  /** the entries of the trail that stay, the youngest first, and the choice points with the number of them behind each */
  const kept: number[] = [], choices: { b: number; top: number; behind: number }[] = [];
  for (let x = b, end = tr; x !== at.choice;) {
    const { size, live } = record(word(x)), begin = word(x + 12), top = word(x + 16);
    for (; end > begin; end -= 4) {
      const r = word(end - 4);
      if (r < top) if (needed.has(r)) kept.push(r); else reset.add(r);
    }
    choices.push({ b: x, top, behind: kept.length });
    for (const o of live) root(x - o);
    frames(word(x + 8), word(x + 4));
    x -= size + 24;
  }
  const marked = [...needed].sort((x, y) => x - y), to = new Map(marked.map((a, i) => [a, at.heap + 4 * i]));
  assert.ok(marked.every(a => a >= at.heap && a < h), 'no root leads out of the heap');
  const moved = (v: number) => (v & 3) === IMM ? v : to.get(v & -4)! + (v & 3);
  return {
    marked, heap: marked.map(a => moved(cell(a))), outside: new Map(outside.map(a => [a, moved(word(a))])), trail: kept.reverse().map(r => to.get(r)!),
    choices: choices.map(({ b, top, behind }) => ({ b, h: at.heap + 4 * marked.filter(a => a < top).length, tr: at.trail + 4 * (kept.length - behind) })),
  };
}

/** what `watched` has compared: collections, cells in front of them, and cells that were needed */
export interface Seen { collections: number; cells: number; kept: number }
/** An engine for a program that was compiled with the option `watch`. */
export function watched(c: Compiled, seen: Seen = { collections: 0, cells: 0, kept: 0 }): Engine {
  const { at } = c;
  let want: ReturnType<typeof collected>, before = 0;
  const watch = (phase: number, n: number, e: number, cp: number, b: number, tr: number, hb: number) => {
    const m = new DataView(exports.memory.buffer), h = at.heap + exports.heap(), word = (a: number) => m.getInt32(a, true);
    const area = (from: number, to: number) => Array.from({ length: (to - from) / 4 }, (_, i) => word(from + 4 * i));
    if (phase === 0) {
      want = collected(c, m, { n, e, cp, b, tr, h });
      before = h;
      seen.collections++; seen.cells += (h - at.heap) / 4; seen.kept += want.marked.length;
    } else if (phase === 1) {
      const marked: number[] = [];
      for (let a = at.heap, k = 0; a < before; a += 4, k++) if (word(at.bits + 4 * (k >>> 5)) >>> (k & 31) & 1) marked.push(a);
      assert.deepEqual(marked, want.marked, 'the marked cells');
    } else {
      assert.deepEqual(area(at.heap, h), want.heap, 'the heap');
      for (const [a, v] of want.outside) assert.equal(word(a), v, `the word at ${a}`);
      assert.deepEqual(area(at.trail, tr), want.trail, 'the trail');
      for (const x of want.choices) assert.deepEqual({ b: x.b, h: word(x.b + 16), tr: word(x.b + 12) }, x, 'a choice point');
      assert.equal(hb, word(b + 16), 'HB');
    }
    return 0;
  };
  const { exports } = instantiateWeb(wasmBinary(c.program), { prolog: { watch } }) as { exports: any };
  return { start: exports.start, redo: exports.redo, resume: exports.resume, bench: exports.bench, heap: exports.heap, memory: () => new DataView(exports.memory.buffer), close() {} };
}
