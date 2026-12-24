// lib/dynamic.js: kernels whose loops end at a size that is known only when a request comes. For Chapter 17.
const L = require('book:lib/lin'), N = require('book:lib/notation'), { nest, words, plain } = require('book:lib/loops'), E = require('book:lib/emit'), P = require('book:lib/printers'), { pointers } = require('book:lib/addresses');
// which indices of a kernel run up to T? The shapes carry their names along (shapes.y.dims)
function openIndices(d, shapes) { const open = {}, look = (index, dims) => index.forEach((x, i) => { const t = dims?.[i]; if (t === undefined || typeof t === 'number' || L.isConst(t)) return; const v = typeof x === 'string' ? x : Object.keys(x.t)[0]; if (typeof x !== 'string' && !(Object.keys(x.t).length === 1 && x.t[v] === 1 && x.k === 0)) return; open[v] = L.text(t); }); look(d.vars, shapes[d.out].dims); for (const e of [...(d.sum ? N.reads(d.sum.x) : []), ...N.reads(d.value)]) look(e.index, shapes[e.buf]?.dims); return open; }
//#region pieces
// A loop over tiles of 4 cannot end at T = 10. So the work is cut in
// two: whole tiles up to 8, and the rest one by one. With two such
// indices there are four pieces
function pieces(schedule, open, d) {
  let list = [{ items: words(schedule || plain(d), d), ends: {} }];
  for (const v of Object.keys(open)) {
    list = list.flatMap(({ items, ends }) => {
      const tile = items.find((q) => q.of === v && q.tile)?.tile;
      if (!tile) return [{ items, ends: { ...ends, [v]: { from: 0 } } }];
      const rest = items.filter((q) => !(q.of === v && !q.tile))
        .map((q) => (q.of === v ? { v, of: v } : q));
      return [
        { items, ends: { ...ends, [v]: { tile } } },
        { items: rest, ends: { ...ends, [v]: { from: tile } } }];
    });
  }
  return list;
}
//#endregion
const word = (q) => `${q.v}${q.tile ? `:${q.tile}` : q.mark ? `:${q.mark}` : ''}`;
//#region bounds
// generate for the largest size, then replace the ends of the loops
function bounds(body, ends, T) {
  const whole = (tile) =>                     // 4 · (T / 4)
    L.times(L.divide('div', T, tile, null), tile);
  return body.map((s) => {
    if (s.s !== 'for') return s;
    const inner = { ...s, body: bounds(s.body, ends, T) };
    // the loop over tiles of j is called jj, and belongs to j
    const v = s.v in ends ? s.v : s.v.slice(s.v.length / 2);
    const end = ends[v];
    if (!end) return inner;
    if (end.tile) return s.v === v ? inner
      : { ...inner, hi: [whole(end.tile)] };
    return { ...inner, hi: [T],
      lo: [end.from ? whole(end.from) : L.num(0)] };
  });
}
//#endregion
/** as nest(), for indices that end at T; the tile of such an index has to be a power of two */
function openNest(d, shapes, schedule, { literals } = {}) {
  const open = openIndices(d, shapes), T = L.name('T'); for (const q of words(schedule || plain(d), d)) if (open[q.of] && q.tile && (q.tile & (q.tile - 1))) throw new Error(`${q.v}: tiles of ${q.tile} are not possible for an open index; use 2, 4, 8 or 16`); const all = pieces(schedule, open, d), made = all.map(({ items, ends }) => { const n = nest(d, shapes, items.map(word).join(' '), { literals }); return { ...n, body: bounds(n.body, ends, T) }; });
  return { ...made[0], schedule: schedule || plain(d), body: made.flatMap((n) => n.body), open, pieces: all.length };
}
const wasm = (t, types = {}) => E.wasm(t, 'kernel', types, Object.keys(t.open).length ? ['T'] : []);
module.exports = { openIndices, pieces, bounds, openNest, wasm };
