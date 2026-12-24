// lib/openengine.js: an engine for all lengths up to a largest one. For Chapter 17.
//   build(fn, { profiles: [{ upTo, choose }] }) → { profiles: [{ upTo, program }], … }      runner(engine) → run(rows, T)
const F = require('book:lib/fuse'), N = require('book:lib/notation'), Y = require('book:lib/dynamic'), D = require('book:lib/dims'), P = require('book:lib/printers'), E = require('book:lib/emit'), M = require('book:lib/memory'), E7 = require('book:lib/engine7'), { KernelCache, memoryFor, keyOf } = require('book:lib/engine6'), { size } = require('book:lib/tensor'), L = require('book:lib/lin');
const round = (n) => Math.ceil(n / 64) * 64, named = (shape, dims) => Object.defineProperty([...shape], 'dims', { value: dims });
//#region tactics
// ways to compute a kernel of the text network. R rows and C columns
// of results at once; an index that is open wants R to be 1, 2, 4 or 8
const SIZES = [{ R: 1, C: 16 }, { R: 1, C: 8 }, { R: 2, C: 16 },
  { R: 2, C: 8 }, { R: 4, C: 8 }];
function candidates(k) {
  const { d } = k, [row, col] = d.vars.slice(-2), out = d.vars.slice(0, -2);
  const join = (...w) => w.flat().join(' ');
  if (!d.sum) return [8, 4].map((C) => ({ name: `walk C=${C}`,
    schedule: join(out, row, `${col}${col}:${C}`, `${col}:vector`) }));
  const over = d.sum.over[0];
  if (k.shapes.y.at(-1) === 1) return [1, 2, 4].map((R) => ({
    name: `sums R=${R}`, schedule: R === 1 ? join(out, row, col, over)
      : join(out, `${row}${row}:${R}`, col, over, `${row}:unroll`) }));
  return SIZES.flatMap(({ R, C }) => {
    const schedule = join(out, R > 1 ? `${row}${row}:${R}` : row,
      `${col}${col}:${C}`, over, R > 1 ? `${row}:unroll` : [],
      `${col}:vector`);
    const name = `R=${R} C=${C}`, turn = turned(k, schedule, name);
    return [{ name, schedule }, ...(turn ? [turn] : [])];
  });
}
//#endregion
//#region turned
// a matrix whose columns are far apart is copied first, so that the
// numbers of a vector are neighbours: b[l,i,k] becomes t[i,k,l]
function turned(k, schedule, name) {
  const { d } = k, col = d.vars.at(-1);
  const b = N.reads(d.sum.x).find((e) => L.text(e.index[0]) === col);
  if (!b || b.index.length !== 3) return null;
  const [l, i, m] = b.index, s = k.shapes[b.buf], open = s.dims;
  const read = (e) => (e.buf !== b.buf ? e
    : { ...e, buf: 't', index: [i, m, l] });
  return { name: `turn, ${name}`,
    temps: { t: named([s[1], s[2], s[0]], [open[1], open[2], open[0]]) },
    parts: [
      { text: `t[i,k,l] = ${b.buf}[l,i,k]`, schedule: 'l i k' },
      { d: F.mapReads(d, read), schedule }] };
}
//#endregion
const allNames = (d) => [...(d.sum ? N.reads(d.sum.x) : []), ...N.reads(d.value)].map((e) => e.buf);
// the calls of one kernel for a choice; spot(bytes, what) makes a block. An open kernel gets T as its last argument
function callsOf(k, choice, named, spot, cache) {
  const parts = choice.parts ?? [{ d: k.d, schedule: choice.schedule }], shapes = { ...k.shapes }; for (const [n, s] of Object.entries(choice.temps ?? {})) { named[n] = spot(4 * size(s), { kind: 'workspace', name: n }); shapes[n] = s; } for (const [n, w] of Object.entries(choice.consts ?? {})) { named[n] = spot(4 * w.data.length, { kind: 'weight', name: n, data: w.data }); shapes[n] = w.shape; }
  // a part with a finished kernel (Chapter 19), or one that computes only the last place: its loop over `last` begins at T − 1
  const onlyLast = (t, v) => (v ? { ...t, body: t.body.map((s) => (s.s === 'for' && s.v === v ? { ...s, lo: [L.plus(L.name('T'), L.num(-1))] } : s)) } : t);
  return parts.map((p) => { if (p.wasm) return { bytes: cache.get(p.key, p.wasm), args: p.args.map((n) => (n === 'T' ? 'T' : { block: named[n] })), uses: [...new Set(p.args.filter((n) => n !== 'T').map((n) => named[n]))], writes: named.y, text: p.key, schedule: 'by hand' }; const d = p.d ?? N.parse(p.text), text = N.print(d), bufs = [...new Set([d.out, ...allNames(d)])], mine = Object.fromEntries(bufs.map((n) => [n, shapes[n]])), open = Y.openIndices(d, mine), made = cache.get(keyOf(text, mine, `${p.schedule} | ${Object.keys(open)}${p.last ?? ''}`, 'open'), () => { const t = onlyLast(Y.openNest(d, mine, p.schedule), p.last); return { bytes: Y.wasm(t), order: P.buffers(t), once: t.once, extents: t.extents, open: Object.keys(t.open).length > 0, pieces: t.pieces }; }); return { bytes: made.bytes, args: [...made.order.map((n) => ({ block: named[n] })), ...(made.open ? ['T'] : [])], uses: [...new Set(made.order.map((n) => named[n]))], writes: named[d.out], text, schedule: p.schedule, d, order: made.order, once: made.once, extents: made.extents, pieces: made.pieces }; });
}
// one program for one choice: blocks for the largest size, and calls
function program(fn, kernels, choose, { cache = new KernelCache(), table = [], number = new Map() } = {}) {
  const blocks = [], where = new Map(), spot = (bytes, what) => blocks.push({ type: 'f32', numbers: bytes / 4, bytes: round(bytes), kind: 'tensor', ...what }) - 1, types = kernels.types, param = fn.params[0]; where.set(param, spot(4 * size(types.get(param)), { kind: 'input', name: 'input', value: param })); const calls = [];
  kernels.forEach((k, i) => { const named = { y: null }; for (const [n, v] of Object.entries(k.ins)) { if (!where.has(v)) where.set(v, spot(4 * v.value.data.length, { kind: 'weight', name: v.ref, data: v.value.data, value: v })); named[n] = where.get(v); } where.set(k.out, spot(4 * size(k.shapes.y), { name: `result of kernel ${i + 1}`, value: k.out })); named.y = where.get(k.out); const c = choose(k, i); for (const q of callsOf(k, c, named, spot, cache)) { if (!number.has(q.bytes)) { number.set(q.bytes, table.length); table.push(q.bytes); } calls.push({ ...q, kernel: number.get(q.bytes), name: `kernel ${i + 1}`, step: i }); } });
  return { blocks, calls, kernels: table, input: where.get(param), output: where.get(kernels.result) };
}
const kernelsOf = (fn) => { if (!fn.dims) fn.dims = D.infer(fn, fn.meta.inputs.map((s) => [D.T, ...s.slice(1)])); const f = F.fuse(F.kernelsOf(fn)); return Object.assign(f.map(F.canonical), { result: f.result, types: f.types }); };
const usual = (k) => candidates(k).find((c) => /turn, R=4|^R=4|walk C=8|sums R=4/.test(c.name)) ?? candidates(k)[0];
function build(fn, { profiles = [{ upTo: Infinity, choose: usual }], kernels = kernelsOf(fn) } = {}) { const shared = { cache: new KernelCache(), table: [], number: new Map() }, max = fn.meta.inputs[0][0]; return { fn, max, kernels, table: shared.table, profiles: profiles.map(({ upTo, choose }) => ({ upTo: Math.min(upTo, max), program: program(fn, kernels, choose, shared) })) }; }
//#region runner
// run(rows, T): pick the calls for this length, and give them T
function runner(engine) {
  const plans = engine.profiles.map((p) => M.planOf(p.program));
  const start = 64, weights = plans[0].weights;
  const memory = memoryFor(start + weights
    + Math.max(...plans.map((p) => p.arena)));
  const kernels = engine.table.map((k) => E.instantiate(k, memory));
  const lists = engine.profiles.map(({ upTo, program }, i) => {
    const { at } = plans[i];
    program.blocks.forEach((b, n) => { if (b.data)
      new Float32Array(memory.buffer, at[n], b.numbers).set(b.data); });
    const calls = program.calls.map((c) => {
      const f = kernels[c.kernel], open = c.args.at(-1) === 'T';
      const a = c.args.filter((q) => q !== 'T').map((q) => at[q.block]);
      return open ? (T) => f(...a, T) : () => f(...a);
    });
    return { upTo, calls, x: at[program.input], y: at[program.output] };
  });
  const [, width] = engine.fn.meta.inputs[0], [, out] = engine.fn.meta.output;
  return Object.assign((rows, T) => {
    if (!(T >= 1 && T <= engine.max))
      throw new Error(`T = ${T} is outside 1 to ${engine.max}`);
    const { calls, x, y } = lists.find((l) => T <= l.upTo);
    new Float32Array(memory.buffer, x, T * width).set(rows);
    for (const call of calls) call(T);
    return new Float32Array(memory.buffer, y, T * out);
  }, { plans, memory, weights });
}
//#endregion
module.exports = { SIZES, candidates, turned, usual, callsOf, program, kernelsOf, build, runner, named };
