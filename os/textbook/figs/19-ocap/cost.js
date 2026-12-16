// Figure 19.3 — what pipelining saves. Left: the client's elapsed time against the depth n of the walk, waiting for
// every lookup and pipelining, measured on OS-10 with latency 5 (one round trip is 10 ticks). Right: the messages on
// the link (deliver and resolve), which are the same for both.
const S = require('../_svg.js');
const { walk } = require('book:lib/os10');
const ns = [0, 1, 2, 3, 4, 5, 6, 7, 8];
const runs = () => ns.map((n) => ({ n, wait: walk({ depth: n }), pipe: walk({ depth: n, pipelined: true }) }));
const msgs = (r) => r.net.log.filter((e) => e.msg.op === 'deliver' || e.msg.op === 'resolve').length;
module.exports = () => {
  const R = runs(); let b = '';
  const panel = (P, title, ymax, yt, series, notes) => {
    const X = (n) => P.x + (n / 8) * P.w, Y = (v) => P.y + P.h - (v / ymax) * P.h;
    b += S.text(P.x - 30, P.y - 14, title, 'lbl mut');
    for (const v of yt) b += S.line(P.x - 4, Y(v), P.x + P.w, Y(v), 'hair', 1) + S.text(P.x - 8, Y(v) + 4, v, 'mut', 'end');
    for (const n of [0, 2, 4, 6, 8]) b += S.text(X(n), P.y + P.h + 16, n, 'mut', 'middle');
    b += S.text(P.x + P.w, P.y + P.h + 32, 'depth n of the walk', 'mut', 'end');
    for (const s of series) {
      if (s.line) b += S.line(X(0), Y(s.line(0)), X(8), Y(s.line(8)), s.cls + ' dash', 1);
      R.forEach((r) => { const v = s.v(r); b += s.open ? `<circle cx="${S.r(X(r.n))}" cy="${S.r(Y(v))}" r="3.4" class="f-paper ${s.cls}" stroke-width="1.2"/>` : `<circle cx="${S.r(X(r.n))}" cy="${S.r(Y(v))}" r="2.4" class="f-${s.cls}"/>`; });
    }
    for (const [x, y, t, c] of notes) b += S.text(X(x), Y(y), t, c);
  };
  panel({ x: 64, y: 30, w: 250, h: 150 }, 'client elapsed time, ticks', 100, [0, 20, 40, 60, 80, 100], [
    { v: (r) => r.wait.elapsed, line: (n) => 10 * (n + 1), cls: 'ink' },
    { v: (r) => r.pipe.elapsed, line: () => 10, cls: 'acc' },
  ], [[0.3, 88, 'waiting: 10(n + 1)', ''], [3.2, 18, 'pipelined: 10, for every n', 'acc']]);
  panel({ x: 420, y: 30, w: 236, h: 150 }, 'messages on the link', 20, [0, 5, 10, 15, 20], [
    { v: (r) => msgs(r.wait), line: (n) => 2 * (n + 1), cls: 'ink', open: true },
    { v: (r) => msgs(r.pipe), cls: 'acc' },
  ], [[0.3, 17.5, 'both: 2(n + 1)', ''], [0.3, 15.3, 'open: waiting · red: pipelined', 'mut']]);
  return S.svg(680, 222, b);
};
module.exports.runs = runs;
if (require.main === module) process.stdout.write(module.exports());
