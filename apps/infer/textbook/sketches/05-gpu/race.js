// The sum of §5.6 on the GPU model: with and without barriers, and with the groups in different orders.
const D = require('book:lib/draw');
exports.meta = {
  title: 'Who comes first?', nan: true, chapter: '5', size: [640, 420],
  about: 'Sixteen threads in two groups of eight add up sixteen numbers in the memory they share. A group moves together. Without barriers one group can run ahead of the other.',
  params: { barriers: { value: true }, order: { value: 'first group first', options: ['first group first', 'second group first', 'taking turns', 'at random'], label: 'order of the groups' }, seed: { value: 1, min: 1, max: 50, step: 1, label: 'random order number' }, step: { value: -1, min: -1, max: 14, step: 1, label: 'step (−1 plays)' }, rate: { value: 1.2, min: 0.2, max: 6, step: 0.1, label: 'steps per second' } },
};
const X0 = [3, 1, 4, 1, 5, 9, 2, 6, 5, 3, 5, 8, 9, 7, 9, 3], ROUNDS = [8, 4, 2, 1];
exports.setup = ({ params }) => {
  // program of a group: load, then one round per half; positions 0..5 (5 is the end)
  const pos = [0, 0], p = new Array(16).fill(null), states = [{ p: [...p], pos: [0, 0], who: null }], r = D.seeded(params.seed); let last = 1;
  const can = (g) => pos[g] < 5 && !(params.barriers && pos[g] > pos[1 - g]);
  while (pos[0] < 5 || pos[1] < 5) { const c = [0, 1].filter(can); let g = c[0]; if (c.length > 1) g = params.order === 'first group first' ? 0 : params.order === 'second group first' ? 1 : params.order === 'taking turns' ? 1 - last : r() < 0.5 ? 0 : 1; last = g; const from = [], hot = []; if (pos[g] === 0) for (let t = 8 * g; t < 8 * g + 8; t++) { p[t] = X0[t]; hot.push(t); } else { const h = ROUNDS[pos[g] - 1], next = [...p]; for (let t = 8 * g; t < 8 * g + 8; t++) if (t < h) { next[t] = p[t + h] === null || p[t] === null ? NaN : p[t] + p[t + h]; hot.push(t); from.push([t + h, t]); } next.forEach((v, i) => { p[i] = v; }); } pos[g]++; states.push({ p: [...p], pos: [...pos], who: g, hot, from }); }
  return states;
};
exports.draw = (ctx, env) => {
  const S = env.state, k = D.stepAt(env, S.length - 1, env.params.rate), s = S[k], X = (i) => 28 + i * 36 + (i > 7 ? 10 : 0), end = k === S.length - 1; D.clear(ctx, env.w, env.h); D.label(ctx, 'memory of the workgroup, one place per thread', 28, 24); D.text(ctx, 'group 0', 28, 46, { bold: s.who === 0, color: s.who === 0 ? D.C.acc : D.C.ink }); D.text(ctx, 'group 1', X(8), 46, { bold: s.who === 1, color: s.who === 1 ? D.C.acc : D.C.ink });
  (s.from || []).forEach(([a, b]) => { ctx.strokeStyle = D.C.acc; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(X(a) + 17, 92); ctx.bezierCurveTo(X(a) + 17, 126, X(b) + 17, 126, X(b) + 17, 94); ctx.stroke(); });
  s.p.forEach((v, i) => { const hot = (s.hot || []).includes(i); D.box(ctx, X(i), 56, 34, 34, hot ? D.C.sel : D.C.paper, hot ? D.C.acc : D.C.hair); if (v !== null) D.text(ctx, Number.isNaN(v) ? 'NaN' : v, X(i) + 17, 78, { align: 'center', bold: hot, color: Number.isNaN(v) ? D.C.acc : D.C.ink }); });
  const NAMES = ['load', 'add from 8 further', 'add from 4 further', 'add from 2 further', 'add from 1 further']; D.label(ctx, 'program', 28, 158); D.label(ctx, 'group 0', 250, 158); D.label(ctx, 'group 1', 350, 158);
  NAMES.forEach((n, i) => { const y = 178 + 26 * i; D.text(ctx, n, 28, y); [0, 1].forEach((g) => { const done = s.pos[g] > i; D.box(ctx, 250 + 100 * g, y - 11, 14, 14, done ? D.C.ink : D.C.paper, D.C.ink); }); if (env.params.barriers) { ctx.setLineDash([4, 3]); D.rule(ctx, 28, y + 9, 420, y + 9, D.C.acc); ctx.setLineDash([]); if (!i) D.text(ctx, 'barrier', 428, y + 13, { color: D.C.acc, size: 10 }); } });
  const right = X0.reduce((a, b) => a + b, 0), v = s.p[0]; D.rule(ctx, 20, 318, 620, 318, D.C.hair); D.text(ctx, end ? `Result: ${Number.isNaN(v) ? 'NaN' : v}. The sum is ${right}.` : k ? `Group ${s.who} moves: ${NAMES[s.pos[s.who] - 1]}.` : 'Nothing has happened yet.', 20, 344, { bold: true, size: 14, color: end && v !== right ? D.C.acc : D.C.ink });
  D.para(ctx, end ? (env.params.barriers ? 'With barriers, neither group can be more than one step ahead. Every order gives the same result.' : v === right ? 'Right, by luck. In another order the same program is wrong.' : 'Wrong. A group used numbers that the other had not written yet.') : env.params.barriers ? 'At each red line a group waits until the other has arrived.' : 'Nothing makes one group wait for the other.', 20, 368, 600, { size: 12 });
};
