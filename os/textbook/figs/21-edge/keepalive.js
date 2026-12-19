// Figure 21.6 — keep-alive against its two costs: new instances created and idle instance-steps, for the chapter's
// workload under snapshot starts with resets (OS-12), measured at eleven keep-alive values.
const S = require('../_svg.js');
const { demo } = require('book:lib/os12');
const VALUES = [0, 1000, 2000, 5000, 10000, 20000, 40000, 60000, 80000, 120000, 160000];
function sweep() { return VALUES.map((T) => { const rep = demo({ start: 'snapshot', keepAlive: T, reset: true }).run(); const served = rep.requests.filter((r) => r.start); return { T, fresh: served.filter((r) => r.start !== 'warm').length, served: served.length, idle: rep.idleTime }; }); }
module.exports = () => {
  const D = sweep(), f = (n) => n.toLocaleString('en-US');
  const panel = (x0, title, key, ymax, ticks, fmt) => {
    const w = 250, h = 130, y0 = 34, X = (t) => x0 + (t / 160000) * w, Y = (v) => y0 + h - (v / ymax) * h;
    let b = S.text(x0, y0 - 14, title, 'lbl mut');
    for (const v of ticks) b += S.line(x0 - 4, Y(v), x0 + w, Y(v), 'hair', 1) + S.text(x0 - 8, Y(v) + 4, fmt(v), 'mut', 'end');
    b += S.path(D.map((d, i) => `${i ? 'L' : 'M'}${S.r(X(d.T))},${S.r(Y(d[key]))}`).join(' '), 'ink', 1.4);
    for (const d of D) b += `<circle cx="${S.r(X(d.T))}" cy="${S.r(Y(d[key]))}" r="${d.T === 20000 ? 4 : 2.6}" class="${d.T === 20000 ? 'f-acc' : 'f-ink'}"/>`;
    for (const t of [0, 40000, 80000, 120000, 160000]) b += S.text(X(t), y0 + h + 16, f(t), 'mut', 'middle');
    b += S.text(x0 + w, y0 + h + 32, 'keep-alive, in steps', 'mut', 'end');
    const d20 = D.find((d) => d.T === 20000); b += S.text(X(20000) + 10, Y(d20[key]) + (key === 'idle' ? 18 : -8), `${f(d20[key])} at 20,000`, 'acc');
    return b;
  };
  let b = panel(70, `new instances (of ${D[0].served} served)`, 'fresh', 70, [0, 20, 40, 60], (v) => v);
  b += panel(410, 'memory held idle, instance-steps', 'idle', 1600000, [0, 400000, 800000, 1200000, 1600000], (v) => (v ? `${v / 1000}k` : 0));
  return S.svg(680, 34 + 130 + 40, b);
};
module.exports.sweep = sweep;
if (require.main === module) process.stdout.write(module.exports());
