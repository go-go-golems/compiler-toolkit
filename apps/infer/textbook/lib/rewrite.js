// lib/rewrite.js: rules and passes that make a network do less work and leave its meaning as it is.
const { tk, Net, MEANING, shapeOf, verify, resultOf } = require('book:lib/ir4');
const { tensor, size } = require('book:lib/tensor');
const isSame = (perm) => perm.every((d, i) => d === i), scalar = (x) => tensor([], Float32Array.of(x));
//#region transposes
const transposes = tk.rules('transposes', Net)
  // two reorderings in a row are one, or none
  .rule('transpose-twice').match('t@transpose(u@transpose(x))')
    .to(({ t, u, x }, b) => {
      const perm = t.perm.map((d) => u.perm[d]);
      return isSame(perm) ? x : b.transpose(x, { perm });
    })
  // relu does not care about the order: move the transpose down
  .rule('relu-first').match('relu(t@transpose(x))')
    .to(({ t, x }, b) => b.transpose(b.relu(x), { perm: t.perm }))
  // a mean over rows and columns is the same mean before them
  .rule('mean-first').match('m@mean(t@transpose(x))')
    .when(({ m, t }) => {
      const kept = t.perm.filter((_, d) => !m.axes.includes(d));
      return kept.every((d, i) => i === 0 || kept[i - 1] < d);
    })
    .to(({ m, t, x }, b) =>
      b.mean(x, { axes: m.axes.map((d) => t.perm[d]) }));
//#endregion
//#region free
const free = tk.rules('free', Net)
  // if only lengths of 1 move, no number moves
  .rule('transpose-moves-nothing').match('t@transpose(x)')
    .when(({ t, x }) => {
      const long = t.perm.filter((d) => shapeOf(x)[d] > 1);
      return long.every((d, i) => i === 0 || long[i - 1] < d);
    })
    .to(({ t, x }, b) => b.reshape(x,
      { shape: t.perm.map((d) => shapeOf(x)[d]) }));
//#endregion
//#region constants
const single = (w) => size(w.value.shape) === 1;
// g has one number per channel of y, shaped [C, 1, 1]
const perChannel = (g, y) =>
  `${g.value.shape}` === `${[shapeOf(y)[1], 1, 1]}`;
const constants = tk.rules('constants', Net)
  // write the two inverse operations as add and mul
  .rule('sub-to-add').match('sub(x, c@weight)')
    .to(({ x, c }, b) =>
      b.add(x, b.mul(c, b.weight({ value: scalar(-1) }))))
  .rule('div-to-mul').match('div(x, c@weight)')
    .when(({ x }) => !x.is('weight'))
    .to(({ x, c }, b) =>
      b.mul(x, b.div(b.weight({ value: scalar(1) }), c)))
  // keep the multiplication next to the product, the addition last
  .rule('mul-first').match('mul(a@add(x, c@weight), d@weight)')
    .when(({ a }) => a.uses.length === 1)
    .to(({ x, c, d }, b) => b.add(b.mul(x, d), b.mul(c, d)))
  .rule('add-twice').match('add(a@add(x, c@weight), d@weight)')
    .when(({ a }) => a.uses.length === 1)
    .to(({ x, c, d }, b) => b.add(x, b.add(c, d)))
  .rule('mul-twice').match('mul(a@mul(x, c@weight), d@weight)')
    .when(({ a }) => a.uses.length === 1)
    .to(({ x, c, d }, b) => b.mul(x, b.mul(c, d)));
//#endregion
//#region products
const products = tk.rules('products', Net)
  // a factor per column of the result belongs to the weights
  .rule('mul-into-matmul')
    .match('mul(y@matmul(x, W@weight), g@weight)')
    .when(({ y, W, g }) => y.uses.length === 1 &&
      (single(g) || `${g.value.shape}` === `${W.value.shape[1]}`))
    .to(({ x, W, g }, b) => b.matmul(x,
      b.mul(W, single(g) ? b.reshape(g, { shape: [] }) : g)))
  // a factor per channel of the result belongs to the filter
  .rule('mul-into-conv').match('mul(y@conv(x, W@weight), g@weight)')
    .when(({ y, g }) => y.uses.length === 1 &&
      (single(g) || perChannel(g, y)))
    .to(({ y, x, W, g }, b) => b.conv(x,
      b.mul(W, single(g) ? g : b.reshape(g,
        { shape: [size(g.value.shape), 1, 1, 1] })),
      { stride: y.stride, pad: y.pad }))
  // one factor for all of x can be moved past the filter
  .rule('conv-of-mul').match('y@conv(m@mul(x, c@weight), W@weight)')
    .when(({ c }) => single(c))
    .to(({ y, x, c, W }, b) => b.conv(x, b.mul(W, c),
      { stride: y.stride, pad: y.pad }));
//#endregion
//#region norm
const perNumber = (t, f) => tensor([size(t.shape), 1, 1],
  Float32Array.from(t.data, (_, c) => f(c)));
const norms = tk.rules('norms', Net)
  .rule('norm-to-mul-add')
    .match('n@norm(x, s@weight, h@weight, m@weight, v@weight)')
    .to(({ n, x, s, h, m, v }, b) => {
      const g = (c) => s.value.data[c]
        / Math.sqrt(v.value.data[c] + n.eps);
      return b.add(
        b.mul(x, b.weight({ value: perNumber(s.value, g) })),
        b.weight({ value: perNumber(h.value,
          (c) => h.value.data[c] - m.value.data[c] * g(c)) }));
    });
//#endregion
//#region fold
// an operation whose arguments are all weights has a result that is
// known now: compute it with the operation's own meaning
const fold = tk.pass('fold').each((v) => {
  if (v.args.length && v.pure && v.args.every((a) => a.is('weight')))
    v.replaceWith((b) => b.weight({
      value: MEANING[v.kind](v.args.map((a) => a.value), v.attrs) }));
});
//#endregion
//#region cse
// two operations of the same kind on the same arguments: keep one
const once = tk.pass('once').run((fn) => {
  const seen = new Map();
  for (const v of fn.values()) {
    if (!v.pure || v.is('weight')) continue;
    const key = [v.kind, ...v.args.map((a) => a.ref),
      JSON.stringify(v.attrs)].join(' ');
    if (seen.has(key)) v.replaceUses(seen.get(key));
    else seen.set(key, v);
  }
});
//#endregion
//#region optimize
const rules = tk.pass('rules')
  .rules(transposes, norms, constants, products, free);
const unused = tk.std.dce;      // remove what nothing uses
const optimize = tk.seq(
  tk.fixpoint(tk.seq(rules, fold, unused)), once, unused);
//#endregion
const SETS = { transposes, norms, constants, products, free };
// the same rule sets, but every firing is reported to seen(name, old value, new value), and after `limit` firings no rule
// fires any more: for counting, and for showing the work step by step
function watched(seen, limit = Infinity, sets = Object.values(SETS)) {
  let n = 0; return sets.map((s) => { const c = s.without(); c.list = s.list.map((r) => ({ ...r, to: (...a) => { if (n >= limit) return null; const made = r.to(...a); if (made && made !== a[2]) { n++; seen(r.name, a[2], made); } return made; } })); return c; });
}
// optimize with at most `limit` firings; returns what fired, in order
function trace(fn, limit = Infinity, sets) { const fired = [], w = tk.pass('rules').rules(...watched((name, old, made) => fired.push({ name, old: old.ref, made: made.ref }), limit, sets)); fn.apply(tk.seq(tk.fixpoint(tk.seq(w, fold, unused)), once, unused)); return fired; }
const ops = (fn) => fn.values().filter((v) => !v.is('ret') && !v.is('weight')).length;
const only = (s, n) => tk.pass(n).rules(s.without(...s.names.filter((m) => m !== n)));   // one rule of a set as a pass
module.exports = { transposes, free, constants, products, norms, fold, once, unused, rules, optimize, SETS, watched, trace, only, ops, scalar };
