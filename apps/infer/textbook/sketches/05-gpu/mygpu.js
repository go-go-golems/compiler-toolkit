// The device profile of the reader's GPU, measured in the page.
const D = require('book:lib/draw'), G = require('book:lib/gpu'), M = require('book:lib/measured');
exports.meta = {
  title: 'Your GPU', chapter: '5', size: [640, 440],
  about: 'Measures how long an empty launch takes, how fast memory delivers, and how fast the arithmetic is, on your own GPU through WebGPU. It takes a few seconds. Press Restart to measure again.',
  params: {},
};
const FLOP = 6.5e6, STEPS = 32;
exports.setup = () => { const s = { stage: 'asking for the GPU', result: null, name: '' }; if (typeof navigator === 'undefined') { s.failed = 'This picture needs a browser with WebGPU.'; return s; } (async () => { try { const d = await G.open(); if (!d) { s.failed = `No GPU to measure: ${G.reason()}.`; return; } s.name = d.label; s.software = d.software; s.result = await G.profile(d, (p) => { s.stage = `measuring ${p}`; }); } catch (e) { s.failed = `The measurement stopped: ${e.message}`; } })(); return s; };
exports.draw = (ctx, env) => {
  const s = env.state, r = s.result; D.clear(ctx, env.w, env.h); D.text(ctx, s.name || 'your GPU', 20, 28, { bold: true, size: 14 }); if (s.software) D.text(ctx, 'This is a program that imitates a GPU. Its times say nothing about a real one.', 20, 46, { color: D.C.acc });
  const cols = [['NVIDIA H100, from its data sheet', { launch: 3, bandwidth: 3350, peak: 67000 }], ['the book’s processor core', { launch: null, bandwidth: M.read.at(-1)[1], peak: M.peak }], [s.name ? 'your GPU' : 'your GPU', r]];
  const rows = [['empty launch', 'launch', 'µs', 0.01, 1000], ['memory', 'bandwidth', 'GB/s', 1, 10000], ['arithmetic', 'peak', 'GFLOP/s', 1, 100000]];
  rows.forEach(([name, key, unit, lo, hi], i) => { const y = 76 + 84 * i, NONE = 'a function call, below 0.1 µs'; D.text(ctx, name, 20, y, { bold: true, size: 12.5 }); cols.forEach(([n, v], j) => { const Y = y + 8 + 19 * j, w = v && v[key] ? 250 * Math.log(Math.max(lo, v[key]) / lo) / Math.log(hi / lo) : 0; D.text(ctx, n, 20, Y + 11, { color: j === 2 ? D.C.acc : D.C.ink }); D.box(ctx, 220, Y + 1, 250, 13, D.C.fill, null); ctx.fillStyle = j === 2 ? D.C.acc : '#8a8a8a'; ctx.fillRect(220, Y + 1, w, 13); D.text(ctx, v && v[key] === null ? NONE : v ? `${v[key] >= 1000 ? Math.round(v[key]).toLocaleString('en') : v[key].toPrecision(2)} ${unit}` : '', 480, Y + 12, { bold: j === 2 }); }); });
  D.text(ctx, 'bars are logarithmic', 620, 76, { align: 'right', color: D.C.mut }); D.rule(ctx, 20, 326, 620, 326, D.C.hair);
  if (s.failed) D.para(ctx, s.failed, 20, 352, 600, { bold: true, size: 13, lead: 19, color: D.C.acc }); else if (!r) D.text(ctx, `${s.stage}${'.'.repeat(1 + Math.floor(env.t * 2) % 3)}`, 20, 352, { bold: true, size: 13 });
  else { const math = FLOP / (r.peak * 1e3), orders = STEPS * r.launch, us = (v) => (v < 10 ? v.toFixed(2) : v.toFixed(0)); D.text(ctx, 'The second network on your GPU, at best:', 20, 350, { size: 12.5 }); D.text(ctx, `arithmetic ${us(math)} µs`, 20, 374, { bold: true, size: 13 }); D.text(ctx, `${STEPS} launches ${us(orders)} µs`, 200, 374, { bold: true, size: 13, color: D.C.acc }); const w = 600 * math / (math + orders); D.box(ctx, 20, 386, 600, 16, D.C.acc, null); ctx.fillStyle = D.C.ink; ctx.fillRect(20, 386, Math.max(1, w), 16); D.text(ctx, `${(100 * orders / (math + orders)).toFixed(1)} % of the time would go into orders.`, 20, 424, { bold: true, size: 12.5 }); }
};
