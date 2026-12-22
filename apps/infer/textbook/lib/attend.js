// lib/attend.js: attention as one operation with one kernel. For Chapter 19.
const I = require('book:lib/ir4'), N = require('book:lib/notation'), E = require('book:lib/emit'), D = require('book:lib/dims'), X = require('book:lib/text'), TN = require('book:lib/textnet'), { tk, Net, MEANING, TYPE, at, fill } = I, H = X.H, S = X.D / X.H;
Net.op('attend', { args: 3 });
const refuse = (t) => { throw new Error(t); }; TYPE.attend = ([q, k, v]) => (k[0] === v[0] && q[0] <= k[0] && q[1] === X.D && k[1] === X.D && v[1] === X.D ? q : refuse(`cannot attend with [${q}], [${k}], [${v}]`));
D.RULE.attend = ([q, k, v]) => (D.same(k[0], v[0]) ? q : refuse('keys and values for different places'));
// only what is read, for the memory plan. The kernel is written by hand
N.MORE.attend = () => 'y[i,j] = sum(k,l) a[i,j] * b[k,l] * e[k,l]';
//#region row
// the new row of one place in one head: q is its question, keys and
// values are those of all places up to this one
function newRow(q, keys, values) {
  const sum = q.map(() => 0);
  let total = 0;
  for (let j = 0; j < keys.length; j++) {
    let fit = 0;
    for (let c = 0; c < 16; c++) fit += q[c] * keys[j][c];
    const e = Math.exp(fit / 4);
    total += e;
    for (let c = 0; c < 16; c++) sum[c] += e * values[j][c];
  }
  return sum.map((s) => s / total);
}
//#endregion
//#region meaning
// q: a row for each place that is computed, the last ones of the text.
// k and v: a row for every place up to now
MEANING.attend = ([q, k, v]) => {
  const first = k.shape[0] - q.shape[0], out = fill(q.shape, () => 0);
  for (let i = 0; i < q.shape[0]; i++)
    for (let h = 0; h < H; h++) {
      const share = [];
      for (let j = 0; j <= first + i; j++) {
        let fit = 0;
        for (let c = h * S; c < (h + 1) * S; c++)
          fit += at(q, [i, c]) * at(k, [j, c]);
        share.push(Math.exp(fit / Math.sqrt(S)));
      }
      const all = share.reduce((a, b) => a + b);
      for (let c = h * S; c < (h + 1) * S; c++)
        out.data[i * q.shape[1] + c] = share.reduce((sum, s, j) =>
          sum + s / all * at(v, [j, c]), 0);
    }
  return out;
};
//#endregion
//#region rule
const HEADS = 'transpose(reshape';
const attention = tk.rules('attention', Net).rule('attend')
  .match('reshape(p@transpose(bmm(div(e@mask(exp(mul(bmm('
    + `${HEADS}(q)), transpose(${HEADS}(k)))), s@weight)), m), `
    + `total(e2)), ${HEADS}(v)))))`)
  .when(({ e, e2 }) => e === e2)
  .to(({ q, k, v }, b) => b.attend(q, k, v));
//#endregion
const pass = tk.seq(tk.pass('attend').rules(attention), tk.std.dce);
//#region kernel
// y[i,·], four places j at a time. Nothing of size T × T is stored.
// only: compute the last row and no other
const kernel = ({ only = false } = {}) =>
  E.module('kernel', ['y', 'q', 'k', 'v', 'T'], (t, y, q, k, v, T) => {
    const { b, i, add, mul, num, splat, vec, loop } = t, W = 4 * X.D;
    const load = (p, offset) => b['v128.load'](p, { offset, align: 2 });
    const zero = splat(num(0)), begin = only ? b['i32.sub'](T, i(1)) : i(0);
    const four = [0, 1, 2, 3], sums = four.map(() => vector(zero));
    loop(begin, T, 1, [y, q].map(place), (row, [out, from]) => {
      loop(i(0), i(H), 1, [out, from, k, v].map(place), (_, [o, a, ks, vs]) => {
        // four sums of shares times values, and the sum of the shares
        const [,, total, ...mixed] = loop(i(0), add(row, i(1)), 4,
          [place(ks), place(vs), vector(zero), ...sums],
          (j, [kp, vp, total, ...mixed]) => {
            // how well do the places j to j + 3 fit?
            const fit = dots(t, four.map((r) => four.map((c) =>
              [load(a, 16 * c), load(kp, r * W + 16 * c)])));
            const e = share(t, fit, b['i32.sub'](row, j));
            const parts = four.map((r) => lane(t, e, r));
            return [add(kp, i(4 * W)), add(vp, i(4 * W)),
              vec('add', total, e), ...mixed.map((m, c) =>
                parts.reduce((s, p, r) => vec('add', s,
                  vec('mul', p, load(vp, r * W + 16 * c))), m))];
          }, true);
        const all = splat(across(t, total));
        mixed.forEach((m, c) => b['v128.store'](o, vec('div', m, all),
          { offset: 16 * c, align: 2 }));
        return [o, a, ks, vs].map((p) => add(p, i(4 * S)));
      }, true);
      return [add(out, i(W)), add(from, i(W))];
    }, true);
  });
//#endregion
const place = (v) => ({ v, type: 'i32' }), vector = (v) => ({ v, type: 'v128' });
const lane = ({ b }, x, r) => b['v128.shuffle'](x, x, { lanes: Array.from({ length: 16 }, (_, n) => 4 * r + n % 4) });
// four dot products of 16 numbers each → one vector with the four sums
function dots(t, rows) { const { b, vec } = t, s = rows.map((r) => r.map(([p, q]) => vec('mul', p, q)).reduce((x, y) => vec('add', x, y))), mix = (x, y, l) => b['v128.shuffle'](x, y, { lanes: l.flatMap((k) => [0, 1, 2, 3].map((n) => 4 * k + n)) }), half = (x, y) => vec('add', mix(x, y, [0, 1, 4, 5]), mix(x, y, [2, 3, 6, 7])), p = half(s[0], s[1]), q = half(s[2], s[3]); return vec('add', mix(p, q, [0, 2, 4, 6]), mix(p, q, [1, 3, 5, 7])); }
const across = (t, x) => { const { b } = t, l = (n) => b['v128.extract_lane'](x, { shape: 'f32x4', lane: n }); return b['f32.add'](b['f32.add'](l(0), l(1)), b['f32.add'](l(2), l(3))); };
// e^(fit / 4), and 0 for places after row: left says how many places j + 0, j + 1, … are allowed after j
function share(t, fit, left) { const { b, splat, vec, num, i } = t, e = E.expv(t, vec('mul', fit, splat(num(1 / Math.sqrt(S))))), n = [0, 1, 2, 3].reduce((v, r) => (r ? b['v128.replace_lane'](v, i(r), { shape: 'i32x4', lane: r }) : v), splat(i(0), 'i32x4')), ok = b['v128.compare'](n, splat(left, 'i32x4'), { shape: 'i32x4', operation: 'le_s' }); return b['v128.binop'](e, ok, { shape: 'v128', operation: 'and' }); }
module.exports = { pass, rules: attention, kernel, newRow };
