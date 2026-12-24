// Where the slowest requests come from: a request that finds the room for new objects full waits for the collector.
const D = require('book:lib/draw'), { percentile } = require('book:lib/bench');
exports.meta = {
  title: 'Garbage and the slowest request', chapter: '1', size: [640, 420],
  about: 'A model of a program that makes new arrays for every request. When the room for new objects is full, garbage collection runs, and one request has to wait for it. The starting values are close to §1.3.',
  params: { bytes: { value: 1300, min: 0, max: 8000, step: 50, label: 'new bytes per request' }, room: { value: 512, min: 32, max: 4096, step: 32, label: 'room for new objects, KB' }, pause: { value: 190, min: 10, max: 2000, step: 10, label: 'one collection, µs' }, base: { value: 11.6, min: 1, max: 40, step: 0.1, label: 'a request without it, µs' } },
};
exports.setup = ({ params: { bytes, room, pause, base } }) => {
  const r = D.seeded(5), t = []; let full = 0, runs = 0; const fill = [];
  for (let i = 0; i < 20000; i++) { let v = base * (1 + 0.03 * r() + (r() < 0.01 ? 0.8 * r() : 0)); full += bytes; if (full > room * 1024) { v += pause; full = bytes; runs++; } fill.push(full / (room * 1024)); t.push(v); }
  return { t, fill, runs, sorted: [...t].sort((a, b) => a - b) };
};
exports.draw = (ctx, env) => {
  const { t, fill, runs, sorted } = env.state, { bytes, room, pause } = env.params, W = 300, at = Math.floor(env.t * 90) % (t.length - W), us = (v) => `${v < 100 ? v.toFixed(1) : v.toFixed(0)} µs`, top = Math.max(...sorted.slice(-1)) * 1.05;
  D.clear(ctx, env.w, env.h); D.label(ctx, 'time of each request, one bar per request', 20, 22);
  for (let i = 0; i < W; i++) { const v = t[at + i], h = 120 * v / top; ctx.fillStyle = v > 0.7 * pause && bytes ? D.C.acc : D.C.ink; ctx.fillRect(20 + 2 * i, 156 - h, 1.6, h); } D.rule(ctx, 20, 156.5, 620, 156.5, D.C.ink); D.text(ctx, us(top), 620, 34, { align: 'right', color: D.C.mut });
  D.label(ctx, 'room for new objects', 20, 186); D.box(ctx, 20, 194, 600, 20, D.C.fill); ctx.strokeStyle = D.C.mut; ctx.beginPath(); for (let i = 0; i < W; i++) { ctx.fillStyle = '#c4c4c4'; ctx.fillRect(20 + 2 * i, 214 - 20 * fill[at + i], 2, 20 * fill[at + i]); }
  const f = fill[at + W - 1]; D.text(ctx, `${(100 * f).toFixed(0)} % full`, 620, 230, { align: 'right', bold: true }); D.text(ctx, `request ${at + W}`, 20, 230, { color: D.C.mut });
  const every = bytes ? Math.floor(room * 1024 / bytes) : Infinity; D.text(ctx, bytes ? `One collection every ${every.toLocaleString('en')} requests, so ${(100 / every).toFixed(every > 1000 ? 3 : 2)} % of the requests meet one.` : 'Nothing is allocated, so nothing is ever collected.', 20, 264, { bold: true });
  D.label(ctx, 'fraction of requests', 20, 296); D.label(ctx, 'none of them slower than', 150, 296);
  [['median', 0.5], ['99 % (p99)', 0.99], ['99.9 % (p99.9)', 0.999], ['mean', null], ['slowest', 1]].forEach(([n, p], i) => { const v = p ? percentile(sorted, p) : t.reduce((a, b) => a + b, 0) / t.length, y = 304 + 21 * i, slow = v > 0.7 * pause && bytes; D.text(ctx, n, 20, y + 10); ctx.fillStyle = slow ? D.C.acc : D.C.ink; ctx.fillRect(150, y, Math.max(1, 380 * v / top), 12); D.text(ctx, us(v), 158 + 380 * v / top, y + 10, { bold: true }); });
  const need = 1 / every; D.text(ctx, need > 0.01 ? 'Even p99 sees the collector.' : need > 0.001 ? 'p99 hides the collector, p99.9 shows it.' : bytes ? 'Not even p99.9 shows the collector. The slowest request does.' : '', 620, 296, { align: 'right', color: D.C.acc });
};
