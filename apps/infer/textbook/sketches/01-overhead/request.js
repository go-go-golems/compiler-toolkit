// One request through the five operators. Draw on the picture and watch the scores change.
const D = require('book:lib/draw'), N = require('book:lib/digits'), { call } = require('book:lib/eager'), T = require('book:lib/tensor');
exports.meta = {
  title: 'One request', chapter: '1', size: [640, 440],
  about: 'A handwritten digit through the network, one operator per step. Press or drag on the picture to change its pixels.',
  params: { digit: { value: 7, min: 0, max: 359, step: 1, label: 'test image' }, step: { value: 5, min: -1, max: 5, step: 1, label: 'step (−1 plays)' }, rate: { value: 1, min: 1, max: 4, step: 1, label: 'steps per second' } },
};
exports.setup = ({ params }) => ({ x: N.image(params.digit).data.slice(), last: -1, was: false });
const OPS = [['matmul', 'W1', 'h0'], ['add', 'b1', 'h1'], ['relu', '', 'h'], ['matmul', 'W2', 'y0'], ['add', 'b2', 'y']];
exports.draw = (ctx, env) => {
  const s = env.state, { W1, b1, W2, b2 } = N.weights, G = 20, gx = 24, gy = 70;
  const m = env.mouse, cx = Math.floor((m.x - gx) / G), cy = Math.floor((m.y - gy) / G), at = cx >= 0 && cx < 8 && cy >= 0 && cy < 8 ? 8 * cy + cx : -1;
  if (m.down && at >= 0 && (at !== s.last || !s.was)) { if (!s.was) s.pen = s.x[at] > 0.5 ? 0 : 1; s.x[at] = s.pen; s.last = at; }
  s.was = m.down;
  const k = D.stepAt(env, 5, env.params.rate), x = T.tensor([1, 64], s.x);
  const h0 = call('matmul', x, W1), h1 = call('add', h0, b1), h = call('relu', h1), y0 = call('matmul', h, W2), y = call('add', y0, b2), vals = [h0, h1, h, y0, y];
  D.clear(ctx, env.w, env.h);
  D.label(ctx, 'x [1, 64]', gx, 58);
  for (let i = 0; i < 64; i++) { const v = Math.round(255 - 229 * s.x[i]); D.box(ctx, gx + G * (i % 8), gy + G * (i >> 3), G, G, `rgb(${v},${v},${v})`, D.C.rule); }
  D.box(ctx, gx, gy, 8 * G, 8 * G, null, D.C.hair);
  D.text(ctx, `label: ${N.labels[env.params.digit]}`, gx, gy + 8 * G + 20, { color: D.C.mut });
  D.text(ctx, k === 0 ? 'input' : `step ${k}: ${OPS[k - 1][0]}(${k === 1 ? 'x' : OPS[k - 2][2]}${OPS[k - 1][1] ? ', ' + OPS[k - 1][1] : ''}) → ${OPS[k - 1][2]}`, gx, 28, { bold: true, size: 13 });
  const X = [222, 306, 390], H = 300, top = 70;
  for (let q = 0; q < 5; q++) {
    const n = q < 3 ? 32 : 10, x0 = q < 3 ? X[q] : 474 + 84 * (q - 3), on = q < k, now = q === k - 1, bh = H / n, sc = q < 3 ? 6 : 1.7;
    D.text(ctx, OPS[q][2], x0, 58, { bold: now, color: on ? D.C.ink : D.C.hair }); D.text(ctx, `[1, ${n}]`, x0 + 22, 58, { color: on ? D.C.mut : D.C.hair, size: 10 });
    D.box(ctx, x0, top, 70, H, D.C.fill, now ? D.C.acc : D.C.rule); if (!on) continue;
    const best = q === 4 ? T.argmax(vals[4]) : -1;
    for (let j = 0; j < n; j++) { const v = Math.max(-34, Math.min(34, vals[q].data[j] * sc)); ctx.fillStyle = j === best ? D.C.acc : D.C.ink; ctx.fillRect(x0 + 35 + Math.min(0, v), top + bh * j + 1, Math.max(0.7, Math.abs(v)), bh - 2); if (n === 10) D.text(ctx, String(j), x0 - 8, top + bh * j + bh / 2 + 4, { size: 9, color: D.C.mut }); }
  }
  if (k === 5) { const b = T.argmax(y); D.text(ctx, `largest score: ${b}  (${y.data[b].toFixed(2)})`, 474, top + H + 22, { bold: true, color: D.C.acc }); }
  D.text(ctx, 'Bars show each element; the middle line is zero.', 222, top + H + 22, { color: D.C.mut });
  D.text(ctx, `${[0, 4096, 4128, 4160, 4800, 4810][k].toLocaleString('en-US')} additions, products so far`, gx, gy + 8 * G + 40, { color: D.C.mut });
};
