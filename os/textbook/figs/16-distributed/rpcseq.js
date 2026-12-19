// Figure 16.2 — the first three system calls of cat on alpha as a sequence diagram, drawn from the log of a real run
// on the simulated link (lib/net16.js): every time, size and result is read from net.log.
const S = require('../_svg.js');
const F = require('./_lib.js');
const N = require('book:lib/net16'), P = require('book:lib/programs-16');
module.exports = () => {
  const w = N.world(), p = w.alpha.spawn(P.cat('/home/ada/notes.txt', 64)); w.run(p);
  const log = w.net.log, sys = log.filter((e) => e.kind === 'sys').slice(0, 3);
  const tEnd = sys[2].t1 + 150, top = 58;
  // vertical position: time, plus a small gap before each system call so that a return and the next call do not
  // share a line (the guest's own steps take no time in this model)
  const gap = (t) => 16 * sys.filter((e) => e.t <= t && e !== sys[0]).length, Y = (t, k) => top + t * 0.125 + (k ?? gap(t));
  const X = { guest: 120, alpha: 300, beta: 580 };
  let b = '';
  // lanes
  b += S.text(X.guest, 18, 'guest: cat', 'b', 'middle') + S.text(X.guest, 32, 'on alpha', 'mut', 'middle');
  b += S.text(X.alpha, 18, 'kernel alpha', 'b', 'middle') + S.text(X.alpha, 32, 'user-stub, client runtime', 'mut', 'middle');
  b += S.text(X.beta, 18, 'kernel beta', 'b', 'middle') + S.text(X.beta, 32, 'server stub, server', 'mut', 'middle');
  for (const x of Object.values(X)) b += S.line(x, 40, x, Y(tEnd), 'hair', 1);
  const at = (e) => 16 * sys.indexOf(e);
  b += S.text((X.alpha + X.beta) / 2, 32, 'link', 'lbl mut', 'middle');
  // the first READ's round trip, in red
  const rd = sys[1], k1 = at(rd), y0 = Y(rd.t, k1), y1 = Y(rd.t1, k1);
  b += S.rect(X.alpha - 6, y0, 12, y1 - y0, 'f-sel', 'stroke-width="0"');
  b += S.line(X.alpha - 22, y0, X.alpha - 22, y1, 'acc', 1.4) + S.line(X.alpha - 26, y0, X.alpha - 18, y0, 'acc', 1.4) + S.line(X.alpha - 26, y1, X.alpha - 18, y1, 'acc', 1.4);
  b += S.text(X.alpha - 30, (y0 + y1) / 2, `one round trip`, 'acc', 'end');
  b += S.text(X.alpha - 30, (y0 + y1) / 2 + 13, `${F.fmt(rd.t1 - rd.t)} µs`, 'acc', 'end');
  const label = (e) => e.name === 'open' ? 'os.open(path)' : e.name === 'read' ? `os.read(${e.args[0]}, 256, ${e.args[1]})` : `os.write(${e.args[0]}, 256, 64)`;
  for (const e of sys) {
    const k = at(e), Yk = (t) => Y(t, k);
    b += F.arrow(X.guest, Yk(e.t), X.alpha, Yk(e.t), 'ink', 1);
    b += S.text(X.guest + 6, Yk(e.t) - 4, `step ${e.step}: ${label(e)}`, '', 'start', 'font-size="10"');
    b += S.text(X.guest - 8, Yk(e.t) + 4, `${F.fmt(e.t)} µs`, 'mut', 'end', 'font-size="9"');
    const msgs = log.filter((m) => m.kind === 'msg' && m.t0 >= e.t && m.t1 <= e.t1);
    if (!msgs.length) { b += S.text(X.alpha + 10, Yk(e.t) + 4, `handle 1 is alpha's console: no message, ${e.result} bytes written`, 'mut', 'start', 'font-size="10"'); continue; }
    for (const m of msgs) {
      const [x0, x1] = m.from === 'alpha' ? [X.alpha, X.beta] : [X.beta, X.alpha];
      b += F.arrow(x0, Yk(m.t0), x1, Yk(m.t1), 'ink', 1);
      const mx = (x0 + x1) / 2, my = (Yk(m.t0) + Yk(m.t1)) / 2;
      b += S.text(mx, my - 10, m.type === 'call' ? `${m.proc} call, ${m.bytes} B` : `reply, ${m.bytes} B`, '', 'middle', 'font-size="10"');
      if (m.type === 'call') { const ex = log.find((x) => x.kind === 'exec' && x.id === m.id); b += S.text(X.beta + 8, Yk(m.t1) + 4, `${ex.proc} runs → ${ex.result}`, 'mut', 'start', 'font-size="10"'); }
    }
    b += F.arrow(X.alpha, Yk(e.t1), X.guest, Yk(e.t1), 'mut', 1);
    b += S.text(X.guest + 6, Yk(e.t1) - 4, `returns ${e.result}`, 'mut', 'start', 'font-size="10"');
    b += S.text(X.guest - 8, Yk(e.t1) + 4, `${F.fmt(e.t1)} µs`, 'mut', 'end', 'font-size="9"');
  }
  return S.svg(680, Y(tEnd, 16 * 3) + 4, b);
};
if (require.main === module) process.stdout.write(module.exports());
