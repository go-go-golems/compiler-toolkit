// lib/engine6.js: an engine whose kernels are generated. All buffers lie in one memory of WebAssembly, so that every kernel
// can reach them, and a kernel gets the positions of its buffers in bytes.
const { planOf } = require('book:lib/engine4'), plainKernels = require('book:lib/kernels4'), { size, tensor } = require('book:lib/tensor');
const N = require('book:lib/notation'), { nest } = require('book:lib/loops'), P = require('book:lib/printers'), E = require('book:lib/emit');
//#region schedules
// one schedule per kind of operation, chosen by hand; last: the last dimension
function byHand(kind, d) {
  const vars = d.vars, last = vars.at(-1), outer = vars.slice(0, -1);
  if (kind === 'conv') return 'n d p qq:16 c i j q:vector';
  if (kind === 'matmul') {
    const row = outer.at(-1);
    return [...outer.slice(0, -1), `${row}${row}:2`, `${last}${last}:16`,
      'k', `${row}:unroll`, `${last}:vector`].join(' ');
  }
  if (d.sum) return null;               // the mean: loops as they come
  return [...outer, `${last}${last}:8`, `${last}:vector`].join(' ');
}
//#endregion
const shapesOf = (d, out, args) => { const s = { [d.out]: out }; for (const e of [...(d.sum ? N.reads(d.sum.x) : []), ...N.reads(d.value)]) s[e.buf] = args[e.buf === 'x' ? 0 : 'abcdefgh'.indexOf(e.buf)]; return s; };
//#region cache
// a kernel depends on its description, the shapes and the schedule, and on nothing else
const keyOf = (text, shapes, schedule, target) =>
  JSON.stringify([target, text, shapes, schedule]);
class KernelCache {
  constructor() { this.made = new Map(); this.hits = 0; }
  get(key, make) {
    if (this.made.has(key)) this.hits++;
    else this.made.set(key, make());
    return this.made.get(key);
  }
}
//#endregion
const memoryFor = (bytes) => new WebAssembly.Memory({ initial: Math.ceil(bytes / 65536) + 1, maximum: 65536 });
// place buffers one after the other; those that share say so
function layout(buffers, at = 64) { const where = []; buffers.forEach((b, i) => { if (b.same !== undefined) { where[i] = where[b.same]; return; } where[i] = at; at += Math.ceil(size(b.shape) * 4 / 64) * 64; }); return { where, bytes: at }; }
/** choose(kind, description, shapes) → a schedule, null for loops as they come, or undefined for the kernel of Chapter 4. target: 'wasm' or 'js' */
function build(fn, { choose = byHand, target = 'wasm', cache = new KernelCache(), keep = null } = {}) {
  const plan = planOf(fn), { where, bytes } = layout(plan.buffers), memory = memoryFor(bytes), view = (i) => new Float32Array(memory.buffer, where[i], size(plan.buffers[i].shape)), views = plan.buffers.map((b, i) => view(i)); plan.buffers.forEach((b, i) => { if (b.data) views[i].set(b.data); });
  const kernels = [], steps = plan.steps.map((s) => {
    const shapes = s.args.map((a) => plan.buffers[a].shape), out = plan.buffers[s.out].shape, text = N.describe(s.kernel, shapes, out, s.attrs), d = text && N.parse(text), schedule = d ? choose(s.kernel, d, shapes, s) : undefined;
    if (!d || schedule === undefined) { const o = tensor(out, views[s.out]), a = [...s.args.map((i) => tensor(plan.buffers[i].shape, views[i])), ...(s.attrs ? [s.attrs] : [])], k = plainKernels[s.kernel]; kernels.push({ kind: s.kernel, plain: true, out }); return () => k(o, ...a); }
    const table = shapesOf(d, out, shapes), key = keyOf(text, table, schedule, target), made = cache.get(key, () => { const k = nest(text, table, schedule), order = P.buffers(k); return target === 'js' ? { order, run: P.compileJs(k), text } : { order, bytes: E.wasm(k), text }; });
    kernels.push({ kind: s.kernel, text, schedule, shapes: table, out, bytes: made.bytes?.length }); const ids = made.order.map((n) => (n === d.out ? s.out : s.args[n === 'x' ? 0 : 'abcdefgh'.indexOf(n)]));
    if (target === 'js') { const v = ids.map((i) => views[i]); return () => made.run(...v); } const f = E.instantiate(made.bytes, memory), a = ids.map((i) => where[i]); const [p, q, r, z] = a; return a.length === 2 ? () => f(p, q) : a.length === 3 ? () => f(p, q, r) : a.length === 4 ? () => f(p, q, r, z) : () => f(...a);
  });
  if (keep) keep.push(...views); const x = views[plan.input], y = views[plan.output], run = (data) => { x.set(data); for (let i = 0; i < steps.length; i++) steps[i](); return y; };
  return Object.assign(run, { plan, kernels, steps, cache, memory, bytes });
}
module.exports = { build, byHand, KernelCache, layout, memoryFor, shapesOf, keyOf };
