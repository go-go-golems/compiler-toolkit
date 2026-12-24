// lib/dims.js: shape inference with dimensions that have a name. For Chapter 17.
const L = require('book:lib/lin'), I = require('book:lib/ir4');
const refuse = (why) => { throw new Error(why); };
//#region dims
// a dimension is a number or a sum such as 64*T, in the form of §6.3
const dim = (d) => (typeof d === 'number' ? L.num(d) : d);
const same = (a, b) => L.text(dim(a)) === L.text(dim(b));
const one = (d) => same(d, 1);
const show = (shape) => `[${shape.map((d) => L.text(dim(d)))}]`;
// 4 · T · 16 is 64*T. T · T is no sum, and we get along without it
const product = (shape) => shape.map(dim).reduce((a, b) =>
  (L.isConst(a) ? L.times(b, a.k) : L.isConst(b) ? L.times(a, b.k)
    : refuse('two unknown dimensions multiplied')), L.num(1));
//#endregion
//#region rules
const pair = ([a, b]) => {
  const n = Math.max(a.length, b.length), out = [];
  for (let i = 1; i <= n; i++) {          // from the last dimension on
    const p = a[a.length - i] ?? 1, q = b[b.length - i] ?? 1;
    if (!same(p, q) && !one(p) && !one(q))
      refuse(`${show(a)} and ${show(b)} do not fit for every T`);
    out.unshift(one(p) ? q : p);
  }
  return out;
};
const RULE = {
  add: pair, sub: pair, mul: pair, div: pair,
  matmul: ([a, b]) => (same(a.at(-1), b[0])
    ? [...a.slice(0, -1), b[1]] : refuse(`${show(a)} times ${show(b)}`)),
  transpose: ([a], { perm }) => perm.map((d) => a[d]),
  // −1 stands for what is left: 64*T numbers as [−1, 4, 16] are [T, 4, 16]
  reshape: ([a], { shape }) => {
    const all = product(a), rest = product(shape.filter((d) => d !== -1));
    const left = Object.fromEntries(Object.entries(all.t)
      .map(([v, c]) => [v, c / rest.k]));
    return shape.map((d) => (d === -1 ? L.lin(all.k / rest.k, left) : d));
  },
};
//#endregion
Object.assign(RULE, { relu: ([a]) => a, exp: ([a]) => a, sqrt: ([a]) => a, mask: ([a]) => (same(a[1], a[2]) ? a : refuse(`no mask for ${show(a)}`)), total: ([a]) => [...a.slice(0, -1), 1], bmm: ([a, b]) => (same(a[0], b[0]) && same(a[2], b[1]) ? [a[0], a[1], b[2]] : refuse(`${show(a)} times ${show(b)}`)), weight: (_, { value }) => value.shape });
// the shape of every value; inputs: shapes with names in them
function infer(fn, inputs) { const dims = new Map(); fn.params.forEach((p, i) => dims.set(p, inputs[i])); for (const v of fn.values()) { if (v.is('ret')) continue; const rule = RULE[v.kind]; if (!rule) refuse(`no rule for ${v.kind}`); try { dims.set(v, rule(v.args.map((a) => dims.get(a)), v.attrs)); } catch (e) { throw new Error(`${v.ref} = ${v.kind}: ${e.message}`); } } return dims; }
const print = (fn, dims, { width = 44 } = {}) => [`fn ${fn.name}(${fn.params.map((p) => `${p.ref}: f32${show(dims.get(p)).replace(/,/g, ', ')}`)}) {`, ...fn.values().filter((v) => !v.is('weight')).map((v) => (v.is('ret') ? `  ret ${v.arg(0).ref}` : `  ${v.ref} = ${v.kind} ${v.args.map((a) => a.ref).join(', ')}${I.attrText(v)}`.trimEnd().padEnd(width) + `: f32${show(dims.get(v)).replace(/,/g, ', ')}`)), '}'].join('\n');
module.exports = { dim, same, one, show, product, RULE, infer, print, T: L.name('T') };
