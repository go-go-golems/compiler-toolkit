// Figure 17.1 — producer on alpha, consumer on beta: the first values as a sequence diagram from the OS-9 log, with
// the time each process spends blocked in send or recv.
const S = require('../_svg.js');
const F = require('./_lib.js');
const SC = require('book:lib/scenarios-17');
module.exports = () => {
  const os = SC.pipeline({ n: 5 }), log = os.log, tCut = 3 * 1014, tEnd = tCut + 60, top = 46, Y = (t) => top + t * 0.085;
  const X = { producer: 150, consumer: 530 }, pid = { producer: 1, consumer: 2 };
  let b = '';
  b += S.text(X.producer, 16, 'producer on alpha', 'b', 'middle') + S.text(X.consumer, 16, 'consumer on beta', 'b', 'middle');
  b += S.text(X.producer, 30, 'send(0, v)', 'mut', 'middle') + S.text(X.consumer, 30, 'v = recv(0); putc(96 + v)', 'mut', 'middle');
  for (const x of Object.values(X)) b += S.line(x, 38, x, Y(tEnd), 'hair', 1);
  // blocked spans: from a call that waits to the wake-up that ends it
  for (const [name, p] of Object.entries(pid)) {
    const calls = log.filter((e) => e.kind === 'sys' && e.pid === p && e.result === 'waits');
    for (const c of calls) {
      const w = log.slice(log.indexOf(c) + 1).find((e) => e.kind === 'wake' && e.pid === p); if (!w || c.t >= tCut) continue;
      const y0 = Y(c.t), y1 = Y(Math.min(w.t, tEnd));
      b += S.rect(X[name] - 3, y0, 6, Math.max(1, y1 - y0), name === 'producer' ? 'f-acc' : 'f-mut', 'stroke-width="0"');
      if (name === 'producer') b += S.text(X[name] - 10, (y0 + y1) / 2 + 4, `send(0, ${c.args[1]}) waits ${F.fmt(w.t - c.t)} µs`, 'acc', 'end', 'font-size="10"');
    }
  }
  for (const m of log.filter((e) => e.kind === 'msg' && e.t0 < tCut)) {
    const [x0, x1] = m.from === 'alpha' ? [X.producer + 4, X.consumer - 4] : [X.consumer - 4, X.producer + 4];
    b += F.arrow(x0, Y(m.t0), x1, Y(m.t1), m.type === 'ACK' ? 'mut' : 'ink', 1);
    b += S.text((x0 + x1) / 2, (Y(m.t0) + Y(m.t1)) / 2 - 8, m.type === 'VAL' ? `value ${m.value}, ${m.bytes} B` : `ack, ${m.bytes} B`, m.type === 'ACK' ? 'mut' : '', 'middle', 'font-size="10"');
  }
  for (const e of log.filter((e) => e.kind === 'sys' && e.pid === 2 && e.name === 'putc' && e.t < tEnd)) b += S.text(X.consumer + 10, Y(e.t) + 4, `prints ${String.fromCharCode(e.args[0])}`, '', 'start', 'font-size="10"');
  return S.svg(680, Y(tEnd) + 8, b);
};
if (require.main === module) process.stdout.write(module.exports());
