// Random networks against a compiler with one planted bug: how many it takes, and what the first failure looks like.
const D = require('book:lib/draw'), T = require('book:lib/testing'), I = require('book:lib/ir'), { compile } = require('book:lib/engine3'), { BUGS } = require('book:lib/bugs'), { size } = require('book:lib/tensor');
exports.meta = {
  title: 'Hunting a planted bug', chapter: '3', size: [640, 440],
  about: 'Each square is a random network, run by the engine and by the reference. The first one that disagrees is shown below with the operation to blame.',
  params: { bug: { value: 'old add kernel', options: ['none', ...Object.keys(BUGS)] }, start: { value: 1, min: 1, max: 5000, step: 1, label: 'first network number' }, step: { value: -1, min: -1, max: 200, step: 1, label: 'networks tried (−1 plays)' }, rate: { value: 12, min: 1, max: 60, step: 1, label: 'networks per second' } },
};
exports.setup = ({ params }) => {
  const b = BUGS[params.bug] || {}, found = T.search(b, { from: params.start, tries: 200 }), n = found ? found.seed - params.start + 1 : 200; let first = null, rows = [];
  if (found) {
    const want = I.interpret(found.fn, [found.x]), got = compile(found.fn, b)(found.x), vs = [...found.fn.params, ...found.fn.values()];
    // buffers may be shared by a planner bug, so blame the first prefix of the network whose result is wrong
    for (const v of found.fn.values()) { if (v.is('ret') || v.is('weight')) continue; const g = T.randomGraph(found.seed), u = g.fn.values()[found.fn.values().indexOf(v)]; g.fn.entry.terminator.setArg(0, u); g.fn.meta.output = I.inferTypes(g.fn).get(u); if (!T.agrees(g.fn, g.x, b)) { first = v; const y = I.interpret(g.fn, [g.x]).get(u), x = compile(g.fn, b)(g.x).out; rows = [[...x.data].slice(0, size(y.shape)), [...y.data], y.shape]; break; } }
  }
  return { found, n, first, rows, what: b.what };
};
exports.draw = (ctx, env) => {
  const { found, n, first, rows, what } = env.state, k = D.stepAt(env, n, env.params.rate); D.clear(ctx, env.w, env.h);
  D.text(ctx, what ? `Planted: ${what}.` : 'No bug planted: the engine as Chapter 3 leaves it.', 20, 24, { bold: true });
  for (let i = 0; i < 200; i++) { const x = 20 + 12 * (i % 50), y = 40 + 14 * Math.floor(i / 50), bad = found && i === n - 1; if (i < k) { ctx.fillStyle = bad ? D.C.acc : D.C.ink; ctx.fillRect(x, y, 9, 10); } else D.box(ctx, x, y, 9, 10, D.C.paper, D.C.rule); }
  D.text(ctx, k < n ? `${k} networks agree` : found ? `network ${found.seed}, number ${n} in this search, disagrees` : `${n} networks agree`, 20, 116, { color: k === n && found ? D.C.acc : D.C.ink, bold: true });
  if (k < n || !found) return;
  const text = I.print(found.fn).split('\n'), lh = Math.min(17, 200 / text.length), mark = first ? `${first.ref} =` : null; D.rule(ctx, 20, 130, 620, 130, D.C.hair);
  text.forEach((t, i) => { const y = 138 + lh * i, on = mark && t.trim().startsWith(mark); if (on) D.box(ctx, 20, y, 330, lh, D.C.sel, null); D.text(ctx, t, 26, y + lh * 0.75, { mono: true, size: 11, bold: on, color: on ? D.C.acc : D.C.ink }); });
  if (first) { const [x, y, [M, N]] = rows; [['engine', x, 146], ['reference', y, 172 + 17 * M]].forEach(([l, v, y0]) => { D.label(ctx, l, 372, y0); for (let i = 0; i < M; i++) for (let j = 0; j < N; j++) { const wrong = T.distance([x[i * N + j]], [y[i * N + j]]) > 1; D.text(ctx, v[i * N + j].toFixed(2), 372 + 50 * j + 40, y0 + 18 + 17 * i, { mono: true, size: 10.5, align: 'right', color: wrong && l === 'engine' ? D.C.acc : D.C.ink, bold: wrong && l === 'engine' }); } });
    D.text(ctx, `The first operation whose result differs is ${first.ref} = ${first.kind}.`, 20, 368, { bold: true }); D.text(ctx, 'Its result is shown on the right, computed by the engine and by the reference.', 20, 388, { color: D.C.mut }); }
};
