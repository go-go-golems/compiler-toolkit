// lib/kernels4.js: plain kernels for the operations of lib/ir4.js. Every sum rounds to 32 bits after each step, as a 32-bit
// unit does. A kernel gets its output, its inputs and the attributes of the operation.
const { size } = require('book:lib/tensor'), f = Math.fround;
// for each dimension of the result: how far to move in t when that index grows by one (0 where t repeats)
const steps = (t, shape) => { const s = new Array(shape.length).fill(0); let n = 1; for (let d = t.shape.length - 1, k = shape.length - 1; d >= 0; d--, k--) { s[k] = t.shape[d] === 1 ? 0 : n; n *= t.shape[d]; } return s; };
const four = (a) => [...new Array(Math.max(0, 4 - a.length)).fill(1), ...a], zeros = (a) => [...new Array(Math.max(0, 4 - a.length)).fill(0), ...a];
const pair = (op) => new Function('steps', 'four', 'zeros', `return function ${op[0]}(out, a, b) {
  const x = a.data, c = b.data, y = out.data; if (x.length === y.length && c.length === y.length) { for (let i = 0; i < y.length; i++) y[i] = x[i] ${op[1]} c[i]; return; } if (x.length === y.length && c.length === 1) { const s = c[0]; for (let i = 0; i < y.length; i++) y[i] = x[i] ${op[1]} s; return; }
  const [P, Q, R, S] = four(out.shape), [p1, p2, p3, p4] = zeros(steps(a, out.shape)), [q1, q2, q3, q4] = zeros(steps(b, out.shape)); let o = 0;
  for (let i = 0; i < P; i++) for (let j = 0; j < Q; j++) for (let k = 0; k < R; k++) { let u = i * p1 + j * p2 + k * p3, v = i * q1 + j * q2 + k * q3; for (let l = 0; l < S; l++, u += p4, v += q4) y[o++] = x[u] ${op[1]} c[v]; }
}`)(steps, four, zeros);
//#region conv
function conv(out, x, W, { stride, pad }) {
  const [N, C, R, S] = x.shape, [D, , H, V] = W.shape;
  const [, , P, Q] = out.shape, a = x.data, w = W.data, y = out.data;
  let o = 0;
  for (let n = 0; n < N; n++) for (let d = 0; d < D; d++)
    for (let p = 0; p < P; p++) for (let q = 0; q < Q; q++) {
      const top = p * stride - pad, left = q * stride - pad;
      // the part of the filter that lies inside the picture
      const i0 = Math.max(0, -top), i1 = Math.min(H, R - top);
      const j0 = Math.max(0, -left), j1 = Math.min(V, S - left);
      let sum = 0;
      for (let c = 0; c < C; c++)
        for (let i = i0; i < i1; i++)
          for (let j = j0; j < j1; j++)
            sum = f(sum + f(a[((n * C + c) * R + top + i) * S + left + j]
              * w[((d * C + c) * H + i) * V + j]));
      y[o++] = sum;
    }
}
//#endregion
const kernels = {
  add: pair(['add', '+']), sub: pair(['sub', '-']), mul: pair(['mul', '*']), div: pair(['div', '/']), conv,
  relu(out, a) { const x = a.data, y = out.data; for (let i = 0; i < y.length; i++) y[i] = x[i] > 0 ? x[i] : 0; },
  exp(out, a) { const x = a.data, y = out.data; for (let i = 0; i < y.length; i++) y[i] = Math.exp(x[i]); },
  reshape(out, a) { if (out.data !== a.data) out.data.set(a.data); },
  transpose(out, a, { perm }) { const st = [], x = a.data, y = out.data; let n = 1; for (let d = a.shape.length - 1; d >= 0; d--) { st[d] = n; n *= a.shape[d]; } const [P, Q, R, S] = four(out.shape), [p1, p2, p3, p4] = zeros(perm.map((d) => st[d])); let o = 0; for (let i = 0; i < P; i++) for (let j = 0; j < Q; j++) for (let k = 0; k < R; k++) for (let l = 0, u = i * p1 + j * p2 + k * p3; l < S; l++, u += p4) y[o++] = x[u]; },
  matmul(out, a, b) { const [K, N] = b.shape, M = size(a.shape) / K, x = a.data, w = b.data, y = out.data; for (let i = 0; i < M; i++) for (let j = 0; j < N; j++) { let sum = 0; for (let k = 0; k < K; k++) sum = f(sum + f(x[i * K + k] * w[k * N + j])); y[i * N + j] = sum; } },
  mean(out, a, { axes }) { const keep = a.shape.map((_, d) => d).filter((d) => !axes.includes(d)), x = a.data, y = out.data, o = []; let n = 1; for (let k = keep.length - 1; k >= 0; k--) { o[keep[k]] = n; n *= a.shape[keep[k]]; } y.fill(0); const [P, Q, R, S] = four(a.shape), [p1, p2, p3, p4] = zeros(a.shape.map((_, d) => o[d] ?? 0)); let u = 0; for (let i = 0; i < P; i++) for (let j = 0; j < Q; j++) for (let k = 0; k < R; k++) for (let l = 0, v = i * p1 + j * p2 + k * p3; l < S; l++, v += p4) y[v] += x[u++]; const m = x.length / y.length; for (let i = 0; i < y.length; i++) y[i] /= m; },
  norm(out, x, scale, shift, mean, variance, { eps }) { const [N, C, R, S] = four(x.shape), a = x.data, y = out.data, m = a.length / (x.shape[0] * x.shape[1]); let o = 0; for (let n = 0; n < x.shape[0]; n++) for (let c = 0; c < x.shape[1]; c++) { const d = f(1 / f(Math.sqrt(f(variance.data[c] + eps)))), u = mean.data[c], g = scale.data[c], h = shift.data[c]; for (let i = 0; i < m; i++, o++) y[o] = f(f(f(f(a[o] - u) * d) * g) + h); } },
};
module.exports = kernels;
