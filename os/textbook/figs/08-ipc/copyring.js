// Figure 8.2 — three ways to send n lines of 16 bytes to the console server, measured on OS-4: a synchronous call
// per line (call), a queued message per line (post, queue of 8), and a ring in a shared page (ring). Four panels,
// one per cost: IPC crossings, bytes copied, context switches and guest steps, each against n.
const S = require('../_svg.js');
const P = require('book:lib/programs-08');
const NS = [1, 2, 4, 8, 16, 32, 64], MODES = ['call', 'post', 'ring'], LEN = 16;
const measure = () => Object.fromEntries(MODES.map((mode) => [mode, NS.map((n) => P.boot('lines', { mode, n, len: LEN }).run().counters)]));
module.exports = () => {
  const M = measure();
  const panels = [['IPC crossings', 'ipc'], ['bytes copied', 'bytes'], ['context switches', 'switches'], ['guest steps', 'steps']];
  const style = { call: ['ink', ''], post: ['mut dash', ''], ring: ['acc', ''] };
  let b = '';
  panels.forEach(([title, key], i) => {
    const x0 = 58 + (i % 2) * 336, y0 = 34 + Math.floor(i / 2) * 170, w = 206, h = 110;
    const max = Math.max(...MODES.flatMap((m) => M[m].map((c) => c[key])));
    const nice = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000].find((v) => v >= max) || max;
    const X = (n) => x0 + (n / 64) * w, Y = (v) => y0 + h - (v / nice) * h;
    b += S.text(x0 - 46, y0 - 14, title, 'lbl mut');
    for (const v of [0, nice / 2, nice]) b += S.line(x0, Y(v), x0 + w, Y(v), 'hair', 1) + S.text(x0 - 6, Y(v) + 4, v.toLocaleString('en-US'), 'mut', 'end');
    for (const n of [1, 16, 32, 64]) b += S.text(X(n), y0 + h + 15, n, 'mut', 'middle');
    for (const m of MODES) {
      const pts = NS.map((n, j) => `${S.r(X(n))},${S.r(Y(M[m][j][key]))}`).join(' ');
      b += `<polyline points="${pts}" fill="none" class="${style[m][0]}" stroke-width="${m === 'ring' ? 1.8 : 1.3}"/>`;
      NS.forEach((n, j) => b += `<circle cx="${S.r(X(n))}" cy="${S.r(Y(M[m][j][key]))}" r="2.2" class="${m === 'ring' ? 'f-acc' : m === 'post' ? 'f-mut' : 'f-ink'}"/>`);
    }
    // end labels: equal values merged, then spread at least 12 px apart
    const labs = [];
    for (const m of MODES) { const v = M[m][NS.length - 1][key], same = labs.find((l) => l.v === v); if (same) { same.names.push(m); } else labs.push({ v, names: [m] }); }
    labs.sort((a, c) => c.v - a.v); let prev = -Infinity;
    for (const l of labs) { let y = Y(l.v) + 4; if (y < prev + 12) y = prev + 12; prev = y; b += S.text(X(64) + 12, y, `${l.names.join(', ')} ${l.v.toLocaleString('en-US')}`, l.names.includes('ring') ? 'acc' : 'mut'); }
  });
  b += S.text(58, 362, 'x axis of every panel: n, the number of 16-byte lines sent', 'mut');
  return S.svg(680, 372, b);
};
module.exports.measure = measure;
if (require.main === module) process.stdout.write(module.exports());
