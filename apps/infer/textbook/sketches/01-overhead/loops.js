// The three loops of a matrix product in any order: which elements each innermost step touches, and how far it jumps.
const D = require('book:lib/draw');
exports.meta = {
  title: 'Three loops, six orders', chapter: '1', size: [640, 430],
  about: 'C = A · B with the loops in the order you choose. The result is the same six times. What changes is where the next element lies in memory.',
  params: { order: { value: 'i j k', options: ['i j k', 'i k j', 'j i k', 'j k i', 'k i j', 'k j i'] }, n: { value: 4, min: 2, max: 6, step: 1, label: 'rows and columns' }, step: { value: -1, min: -1, max: 216, step: 1, label: 'step (−1 plays)' }, rate: { value: 6, min: 1, max: 30, step: 1, label: 'steps per second' } },
};
exports.setup = ({ params }) => {
  const n = params.n, names = params.order.split(' '), all = [];
  for (let p = 0; p < n; p++) for (let q = 0; q < n; q++) for (let r = 0; r < n; r++) { const at = { [names[0]]: p, [names[1]]: q, [names[2]]: r }; all.push([at.i, at.j, at.k]); }
  return { n, names, all };
};
exports.draw = (ctx, env) => {
  const { n, names, all } = env.state, s = D.stepAt(env, all.length - 1, env.params.rate), [i, j, k] = all[s], c = Math.min(26, 120 / n);
  D.clear(ctx, env.w, env.h);
  // the code, with the current values
  names.forEach((v, d) => D.text(ctx, `for (let ${v} = 0; ${v} < ${n}; ${v}++)`, 20 + 14 * d, 30 + 17 * d, { mono: true, size: 11.5 })); D.text(ctx, 'c[i][j] += a[i][k] * b[k][j];', 62, 81, { mono: true, size: 11.5, color: D.C.acc });
  D.text(ctx, `i = ${i}   j = ${j}   k = ${k}`, 400, 30, { mono: true, size: 12, bold: true }); D.text(ctx, `step ${s + 1} of ${all.length}`, 400, 48, { color: D.C.mut });
  // the matrices: how often each element was used so far
  const uses = [0, 1, 2].map(() => new Array(n * n).fill(0)), at = ([a, b, d]) => [a * n + d, d * n + b, a * n + b]; for (let t = 0; t <= s; t++) at(all[t]).forEach((p, m) => uses[m][p]++);
  const now = at(all[s]), was = s ? at(all[s - 1]) : null, X = [20, 230, 440], T = ['A', 'B', 'C'];
  T.forEach((t, m) => { D.text(ctx, t, X[m], 116, { bold: true, size: 13 }); D.matrix(ctx, uses[m], n, n, X[m], 124, { cell: c, color: (a, b, v) => `rgba(26,26,26,${0.55 * v / n})`, mark: (a, b) => (a * n + b === now[m] ? D.C.acc : null) }); });
  D.text(ctx, '·', 196, 124 + n * c / 2, { size: 22 }); D.text(ctx, '=', 404, 124 + n * c / 2, { size: 18 });
  // the same elements in memory: row after row
  const w = Math.min(16, 560 / (n * n)); D.label(ctx, 'the same matrices in memory, row after row', 20, 282);
  T.forEach((t, m) => {
    const y = 294 + 36 * m; D.text(ctx, t, 20, y + 13, { bold: true });
    for (let p = 0; p < n * n; p++) { ctx.fillStyle = p === now[m] ? D.C.acc : `rgba(26,26,26,${0.45 * uses[m][p] / n})`; ctx.fillRect(40 + p * w, y, w - 1, 16); ctx.strokeStyle = p % n ? D.C.hair : D.C.ink; ctx.beginPath(); ctx.moveTo(40.5 + p * w, y); ctx.lineTo(40.5 + p * w, y + 16); ctx.stroke(); }
    if (was) { const d = now[m] - was[m], a = 40 + (was[m] + 0.5) * w, b = 40 + (now[m] + 0.5) * w; if (d) { ctx.strokeStyle = D.C.acc; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(a, y + 17); ctx.quadraticCurveTo((a + b) / 2, y + 30, b, y + 17); ctx.stroke(); } D.text(ctx, d === 0 ? 'same element' : `${d > 0 ? '+' : '−'}${Math.abs(d)}`, 48 + n * n * w, y + 13, { color: Math.abs(d) > 1 ? D.C.acc : D.C.mut }); }
  });
  const inner = names[2], move = { i: 'A and C move by a whole row, B stays', j: 'B and C move to the next number, A stays', k: 'A moves to the next number, B by a whole row, C stays' }[inner];
  D.text(ctx, `Innermost loop: ${inner}. ${move}.`, 20, 420, { bold: true });
};
