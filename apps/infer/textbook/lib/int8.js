// lib/int8.js: sums of products of 8-bit numbers with the instruction dot, which multiplies eight pairs and adds neighbours. The
// recipes compute the sum of a kernel into whole numbers of 32 bits; what follows the sum is a kernel from the generator.
const N = require('book:lib/notation'), L = require('book:lib/lin'), E = require('book:lib/emit'), { afterSum } = require('book:lib/conv'), { size } = require('book:lib/tensor');
// what the sum of a kernel is, if it is a sum of products of two 8-bit numbers, one of them a weight
function facts(k) {
  const x = k.d.sum?.x, v = k.heavy; if (!v || x.op !== 'mul' || x.a.op !== 'read' || x.b.op !== 'read' || k.types?.[x.a.buf] !== 'i8' || k.types?.[x.b.buf] !== 'i8') return null;
  const w = [x.a, x.b].find((e) => k.ins[e.buf].is('weight')), a = [x.a, x.b].find((e) => e !== w); if (!w || !a) return null; const at = a.index.map((x) => L.text(x)), A = k.shapes[a.buf], W = k.shapes[w.buf], y = k.shapes.y, same = (text) => N.parse(`y[n] = a[${text}]`).value.index.every((t, i) => L.text(t) === at[i] || (at[i] === '0' && A[i] === 1));
  if (v.is('conv') && A[0] === 1 && same(`n,c,${v.stride}*p+i-${v.pad},${v.stride}*q+j-${v.pad}`)) { const [, C, R, S] = A, [D, , I, J] = W; return { kind: 'planes', a: a.buf, w: k.ins[w.buf].value, C, D, I, J, R, S, P: y[2], Q: y[3], stride: v.stride, pad: v.pad, sum: 's[d,p,q]' }; }
  if (v.is('matmul') && A.length === 4 && A[0] === 1 && k.d.vars.join() === 'n,c,p,q') { const [K, M] = W; const turned = same('n,k,c,p') && !same('n,c,p,k'); if (turned || same('n,c,p,k')) return { kind: 'rows', turned, a: a.buf, w: k.ins[w.buf].value, K, N: M, M: turned ? A[2] * A[3] : A[1] * A[2], shape: y, sum: 's[n,c,p,q]' }; } return null;
}
const pad4 = (n) => Math.ceil(n / 2);
// where the pairs of a picture lie: t[g][r][row][column][2], g a pair of channels, r the column modulo the stride, with a border of zeros
function pairsOf({ C, R, S, I, J, P, Q, stride: s, pad }) { const low = Math.floor(-pad / s), high = Q - 1 + Math.floor((J - 1 - pad) / s), KW = Math.max(high, Math.ceil(S / s) - 1) - low + 1, HH = Math.max(R + pad, (P - 1) * s + I); return { G: pad4(C), KW, HH, low, plane: HH * KW * 2 }; }
//#region idea
// what the instruction does: x and w hold eight numbers of 16 bits,
// the result four of 32 bits
const dot = (x, w) => [0, 1, 2, 3].map((q) =>
  x[2 * q] * w[2 * q] + x[2 * q + 1] * w[2 * q + 1]);
// the sums for columns q to q + 3, for one row and one output channel.
// pairs(g, r, c): channels 2g and 2g + 1 at row r, columns c to c + 3
function fourSums(pairs, weights, { C, H, V }, p, q) {
  let sums = [0, 0, 0, 0];
  for (let g = 0; g < C / 2; g++)
    for (let i = 0; i < H; i++)
      for (let j = 0; j < V; j++) {
        const now = dot(pairs(g, p + i, q + j), weights(g, i, j));
        sums = sums.map((s, n) => s + now[n]);
      }
  return sums;
}
//#endregion
//#region pairs
// weights as pairs of channels, for four output channels at a time
function weightPairs(w, { C, D, I, J }) {
  const at = (d, c, i, j) => w.data[((d * C + c) * I + i) * J + j];
  const out = [];
  for (let dd = 0; dd < D; dd += 4) for (let c = 0; c < C; c += 2)
    for (let i = 0; i < I; i++) for (let j = 0; j < J; j++)
      for (let d = dd; d < dd + 4; d++)
        out.push(at(d, c, i, j), c + 1 < C ? at(d, c + 1, i, j) : 0);
  return { shape: [out.length], data: Int16Array.from(out) };
}
//#endregion
// the picture as pairs of channels of 16 bits each: a loop over eight columns at a time
function packPlanes(f) { const { C, R, S, stride: s, pad } = f, { G, KW, HH, low, plane } = pairsOf(f); return E.module('kernel', ['t', 'a'], (t, out, a) => { const { b, i, add, mul, un, loop } = t, load = (p) => (s === 1 ? b['v128.load_zero'](p, { shape: 'i64x2', offset: 0, align: 0 }) : b['v128.load'](p, { offset: 0, align: 0 })), none = t.splat(i(0), 'i32x4'); loop(i(0), i(G), 1, [], (g) => { loop(i(0), i(R), 1, [], (h) => { const from = add(a, mul(add(mul(g, 2 * R), h), S)), to = add(out, mul(add(mul(g, s * HH), h), KW * 4)); loop(i(0), i(S), 8 * s, [], (x) => { const va = load(add(from, x)), odd = C % 2 === 1, vb = odd && C === 1 ? none : load(add(add(from, x), i(R * S))), q = add(to, s === 1 ? mul(x, 4) : b['i32.mul'](b['i32.shr_u'](x, i(Math.log2(s))), i(4))); for (let r = 0; r < s; r++) { const v = b['v128.shuffle'](va, vb, { lanes: Array.from({ length: 16 }, (_, n) => (n >> 1) * s + r + (n & 1) * 16) }), off = ((r * HH + pad) * KW - low) * 4; b['v128.store'](q, un('extend_low_i8x16_s', v, 'i16x8'), { offset: off, align: 1 }); b['v128.store'](q, un('extend_high_i8x16_s', v, 'i16x8'), { offset: off + 16, align: 1 }); } return []; }, true); return []; }, true); return []; }, true); }); }
// s[d,p,q] = sum over pairs: four channels d and eight columns q
function dotPlanes(f) {
  const { D, I, J, P, Q, stride: s, pad } = f;
  const { G, KW, HH, low, plane } = pairsOf(f);
  return E.module('kernel', ['s', 't', 'w'], (t, out, pairs, w) => {
    const { b, i, add, mul, vec, splat, loop } = t;
    const load = (p, offset) => b['v128.load'](p, { offset, align: 1 }), place = (r, c) => { const u = c - pad, phase = ((u % s) + s) % s; return ((phase * HH + r) * KW + Math.floor(u / s) - low) * 4; };
    const block = G * I * J * 16;           // weights of four channels
    loop(i(0), i(D / 4), 1, [], (dd) => { loop(i(0), i(P), 1, [], (p) => {
      loop(i(0), i(Q), 8, [], (q) => {
        const from = add(pairs, add(mul(p, s * KW * 4), mul(q, 4)));
        const zero = splat(i(0), 'i32x4');
        const start = [from, add(w, mul(dd, block))]
          .map((v) => ({ v, type: 'i32' }));
        const sums = Array.from({ length: 8 },
          () => ({ v: zero, type: 'v128' }));
        const done = loop(i(0), i(G), 1, [...start, ...sums],
          (g, [tp, wp, ...acc]) => {
            // r, c: the place in the filter. acc: eight sums, for four
            // channels d and two vectors of four columns
            for (let r = 0; r < I; r++) for (let c = 0; c < J; c++) {
              const at = place(r, c);              // of these pairs
              const x = [load(tp, at), load(tp, at + 16)];
              for (let d = 0; d < 4; d++) {
                const w2 = b['v128.load_splat'](wp, { shape: 'i32x4',
                  offset: ((r * J + c) * 4 + d) * 4, align: 1 });
                for (const v of [0, 1]) {
                  const p4 = vec('dot_i16x8_s', x[v], w2, 'i32x4');
                  acc[2 * d + v] = vec('add', acc[2 * d + v], p4, 'i32x4');
                }
              }
            }
            return [add(tp, i(s * plane * 2)), add(wp, i(I * J * 16)),
              ...acc];
          }, true).slice(2);
        const to = add(out, mul(add(mul(add(mul(dd, 4 * P), p), Q), q), 4));
        done.forEach((v, n) => b['v128.store'](to, v,
          { offset: (n >> 1) * P * Q * 4 + (n & 1) * 16, align: 2 }));
        return [];
      }, true); return []; }, true); return []; }, true);
  });
}
// s[m,q] = sum over pairs k, k+1 of a[m,k] · w[k,q]: one row of a, all q
function dotRows({ K, N: W, M }) { const V = W / 4; return E.module('kernel', ['s', 'a', 'w'], (t, out, a, w) => { const { b, i, add, mul, un, vec, splat, loop } = t; for (let v0 = 0; v0 < V; v0 += 8) { const n = Math.min(8, V - v0); loop(i(0), i(M), 1, [], (m) => { const zero = splat(i(0), 'i32x4'), done = loop(i(0), i(K / 2), 1, [{ v: add(a, mul(m, K)), type: 'i32' }, { v: w, type: 'i32' }, ...Array.from({ length: n }, () => ({ v: zero, type: 'v128' }))], (g, [ap, wp, ...acc]) => { const pair = un('extend_low_i8x16_s', b['v128.load_splat'](ap, { shape: 'i16x8', offset: 0, align: 0 }), 'i16x8'); return [add(ap, i(2)), add(wp, i(V * 16)), ...acc.map((s, v) => vec('add', s, vec('dot_i16x8_s', b['v128.load'](wp, { offset: (v0 + v) * 16, align: 1 }), pair, 'i32x4'), 'i32x4'))]; }, true).slice(2); done.forEach((v, j) => b['v128.store'](add(out, mul(m, W * 4)), v, { offset: (v0 + j) * 16, align: 2 })); return []; }, true); } }); }
const rowPairs = (w, { K, N: W }) => { const out = []; for (let k = 0; k < K; k += 2) for (let q = 0; q < W; q++) out.push(w.data[k * W + q], w.data[(k + 1) * W + q]); return { shape: [out.length], data: Int16Array.from(out) }; };
// a matrix of bytes turned over, [K, M] → [M, K], two rows and eight columns at a time
function turn({ K, M }) { return E.module('kernel', ['t', 'a'], (t, out, a) => { const { b, i, add, mul, loop } = t, load = (p) => b['v128.load_zero'](p, { shape: 'i64x2', offset: 0, align: 0 }); loop(i(0), i(K), 2, [], (k) => { loop(i(0), i(M), 8, [], (m) => { const from = add(add(a, mul(k, M)), m), v = b['v128.shuffle'](load(from), load(add(from, i(M))), { lanes: Array.from({ length: 16 }, (_, n) => (n >> 1) + (n & 1) * 16) }), to = add(out, add(mul(m, K), k)); for (let l = 0; l < 8; l++) b['v128.store_lane'](to, v, { shape: 'i16x8', lane: l, offset: l * K, align: 0 }); return []; }, true); return []; }, true); }); }
// a part whose instructions are written here, and not derived from a description
const byWasm = (key, wasm, args) => ({ key, wasm, args, d: { sum: null } });
//#region dotSum
// the recipe: pairs, sums, and the rest of the kernel as it was
function dotSum(k) {
  const f = facts(k);
  if (!f) return null;
  const key = (part) => `${part} ${JSON.stringify({ ...f, w: null })}`;
  const rest = { d: afterSum(k, f.sum), schedule:
    `${k.d.vars.slice(0, 3).join(' ')} qq:8 q:vector` };
  if (f.kind === 'rows') return rowsRecipe(f, key, rest);
  // sizes for which nothing is left over
  if (f.D % 4 || f.Q % 8 || f.S % (8 * f.stride)) return null;
  const { G, plane } = pairsOf(f);
  return {
    temps: { t: { shape: [G * f.stride * plane], type: 'i16' },
      s: { shape: [f.D, f.P, f.Q], type: 'i32' } },
    consts: { w: weightPairs(f.w, f) },
    parts: [byWasm(key('pairs'), () => packPlanes(f), ['t', f.a]),
      byWasm(key('dot'), () => dotPlanes(f), ['s', 't', 'w']),
      rest] };
}
//#endregion
function rowsRecipe(f, key, rest) { if (f.K % 2 || f.N % 4 || (f.turned && f.M % 8)) return null; const rows = byWasm(key('rows'), () => dotRows(f), ['s', f.turned ? 't' : f.a, 'w']); return { temps: { ...(f.turned ? { t: { shape: [f.M, f.K], type: 'i8' } } : {}), s: { shape: f.shape, type: 'i32' } }, consts: { w: rowPairs(f.w, f) }, parts: [...(f.turned ? [byWasm(key('turn'), () => turn(f), ['t', f.a])] : []), rows, rest] }; }
// for the tuner of Chapter 10
const DOT = { name: 'dot', make: () => dotSum, sizes: [{}] };
module.exports = { dot, fourSums, DOT, facts, dotSum, weightPairs, pairsOf, dotPlanes, packPlanes, dotRows };
