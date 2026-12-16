// Figure 21.5 — the whole run of configuration D (snapshot starts, keep-alive 20,000, reset) on the chapter's
// workload: instances over time, the starts and rejections of each tenant, and eve's budget.
const S = require('../_svg.js');
const { demo } = require('book:lib/os12');
const CFG = { start: 'snapshot', keepAlive: 20000, reset: true };
module.exports = (cfg = CFG) => {
  const rep = demo(cfg).run(), T = 400000, x0 = 70, W = 590, X = (t) => x0 + (Math.min(t, T) / T) * W;
  let b = '';
  const f = (n) => n.toLocaleString('en-US');
  // instances, busy and idle
  const top = 30, ih = 11, maxI = 6, Yi = (n) => top + maxI * ih - n * ih;
  b += S.text(x0, top - 12, 'instances', 'lbl mut');
  for (const n of [0, 3, 6]) b += S.line(x0 - 4, Yi(n), x0 + W, Yi(n), 'hair', 1) + S.text(x0 - 8, Yi(n) + 4, n, 'mut', 'end');
  const step = (key) => { let d = `M${x0},${Yi(0)}`, prev = 0; for (const s of rep.series) { const v = key(s); if (v !== prev) { d += `H${S.r(X(s.t))}V${S.r(Yi(v))}`; prev = v; } } return d + `H${S.r(X(T))}V${Yi(0)}Z`; };
  b += `<path d="${step((s) => s.busy + s.idle)}" class="f-fill2" stroke="none"/>`;
  b += `<path d="${step((s) => s.busy)}" class="f-ink" stroke="none"/>`;
  b += S.text(x0 + W, top - 12, 'busy (dark) and idle (light)', 'mut', 'end');
  // lanes
  const lanes = { ada: 120, bob: 150, eve: 180 };
  for (const [t, y] of Object.entries(lanes)) b += S.text(16, y + 4, t, 'b') + S.line(x0, y, x0 + W, y, 'hair', 1);
  // stopped requests that overlap in time get sub-rows, so that each bar can be seen
  const sub = new Map(), ends = {};
  for (const r of rep.requests.filter((q) => q.status === 'out of fuel').sort((p, q) => p.dispatched - q.dispatched)) {
    const rows = (ends[r.tenant] ||= []); let k = rows.findIndex((e) => e < r.dispatched); if (k < 0) k = rows.length; rows[k] = r.end; sub.set(r.id, k);
  }
  for (const r of rep.requests) {
    const y = lanes[r.tenant], x = X(r.status === 'rejected' ? r.at : r.dispatched);
    if (r.status === 'rejected') { b += S.line(x - 3, y - 3, x + 3, y + 3, 'acc', 1.4) + S.line(x - 3, y + 3, x + 3, y - 3, 'acc', 1.4); continue; }
    if (r.status === 'out of fuel') { const yy = y - 5 - 5 * sub.get(r.id); b += S.line(x, yy, X(r.end), yy, 'acc', 3); }
    b += r.start === 'warm' ? S.line(x, y - 4, x, y + 4, 'mut', 1) : S.line(x, y - 9, x, y + 9, 'ink', 1.4);
  }
  // eve's budget
  const by = 230, bh = 64, bmax = 60000, Yb = (v) => by + bh - (v / bmax) * bh;
  b += S.text(x0, by - 12, 'eve\u2019s budget, in steps', 'lbl mut');
  for (const v of [0, 20000, 60000]) b += S.text(x0 - 8, Yb(v) + 4, v ? `${v / 1000}k` : 0, 'mut', 'end');
  b += S.line(x0, Yb(0), x0 + W, Yb(0), 'hair', 1) + S.line(x0, Yb(20000), x0 + W, Yb(20000), 'mut dash', 1) + S.text(x0 + 4, Yb(20000) - 4, 'cap 20,000', 'mut');
  b += S.path(rep.series.map((s, i) => `${i ? 'L' : 'M'}${S.r(X(s.t))},${S.r(Yb(s.tokens.eve))}`).join(' '), 'ink', 1.2);
  for (const r of rep.requests.filter((q) => q.tenant === 'eve' && q.status === 'rejected')) b += `<circle cx="${S.r(X(r.at))}" cy="${S.r(Yb(0) + 8)}" r="2" class="f-acc"/>`;
  // axis
  for (const t of [0, 100000, 200000, 300000, 400000]) b += S.text(X(t), by + bh + 24, f(t), 'mut', 'middle');
  b += S.text(x0 + W, by + bh + 40, 'clock, in steps', 'mut', 'end');
  return S.svg(680, by + bh + 48, b);
};
if (require.main === module) process.stdout.write(module.exports());
