// Forty random networks at a time, each run by the engine and by the reference. Point at one to read it.
const D = require('book:lib/draw'), T = require('book:lib/testing'), I = require('book:lib/ir'), { BUGS } = require('book:lib/bugs');
exports.meta = {
  title: 'A wall of random networks', chapter: '3', size: [640, 460], still: true,
  about: 'Each tile is a network from randomGraph, one mark per operation. A red tile gives another result than the definitions. Point at a tile to read its network.',
  params: { bug: { value: 'matmul reads row 0', options: ['none', ...Object.keys(BUGS)], label: 'bug in the engine' }, from: { value: 1, min: 1, max: 20000, step: 40, label: 'first network number' } },
};
const COLS = 10, ROWS = 4, W = 60, H = 46, tile = (i) => [20 + (i % COLS) * W, 34 + Math.floor(i / COLS) * H], MARK = { matmul: '×', add: '+', relu: '⌐', transpose: 'ᵀ' };
exports.setup = ({ params }) => Array.from({ length: COLS * ROWS }, (_, i) => { const seed = params.from + i, { fn, x } = T.randomGraph(seed), ops = fn.values().filter((v) => !v.is('ret') && !v.is('weight')); let ok, where = null; try { ok = T.agrees(fn, x, BUGS[params.bug] || {}); if (!ok) { const c = T.compare(fn, x, BUGS[params.bug] || {}); where = c && c.value; } } catch (e) { ok = false; } return { seed, fn, ops, ok, where, text: I.print(fn).split('\n') }; });
exports.draw = (ctx, env) => {
  const s = env.state, hot = s.findIndex((_, i) => D.inside(env.mouse, ...tile(i), W, H)), bad = s.filter((g) => !g.ok); D.clear(ctx, env.w, env.h); D.text(ctx, `networks ${s[0].seed} to ${s[s.length - 1].seed}: ${bad.length} of ${s.length} disagree`, 20, 22, { bold: true, size: 12.5 });
  const pick = hot >= 0 ? hot : Math.max(0, s.findIndex((g) => !g.ok));
  s.forEach((g, i) => { const [x, y] = tile(i); D.box(ctx, x, y, W - 3, H - 3, g.ok ? D.C.fill : D.C.sel, i === pick ? D.C.ink : g.ok ? D.C.hair : D.C.acc); D.text(ctx, g.seed, x + 4, y + 12, { size: 8.5, color: D.C.mut }); const n = g.ops.length, w = Math.min(9, 50 / n); g.ops.forEach((v, q) => { D.text(ctx, MARK[v.kind], x + 5 + q * w, y + 31, { size: 12, bold: v === g.where, color: v === g.where ? D.C.acc : D.C.ink }); }); });
  const g = s[pick], y = 34 + ROWS * H + 22, bugLine = (l) => g.where && l.trim().startsWith(g.where.ref + ' ='); D.text(ctx, `network ${g.seed}`, 20, y, { bold: true }); D.text(ctx, g.ok ? 'agrees with the definitions' : g.where ? `first differs at ${g.where.ref} = ${g.where.kind}` : 'the result differs; buffers are shared, so the place is not known', 100, y, { color: g.ok ? D.C.mut : D.C.acc });
  g.text.forEach((l, i) => D.text(ctx, l, 20 + (i > 12 ? 320 : 0), y + 20 + 14.5 * (i > 12 ? i - 12 : i), { mono: true, size: 10.5, color: bugLine(l) ? D.C.acc : D.C.ink, bold: bugLine(l) }));
  D.text(ctx, '× matmul    + add    ⌐ relu    ᵀ transpose', 620, 22, { align: 'right', color: D.C.mut });
};
