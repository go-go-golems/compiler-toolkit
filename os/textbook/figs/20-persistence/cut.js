// Figure 20.3 — two checkpoints of the two-bank system, drawn on the payments between the accounts (latency 5).
// Left: each node checkpoints on its own, A at tick 12 and B at tick 3. Right: A starts Chandy and Lamport's
// algorithm at tick 12; its marker (dashed) makes B record at tick 17, and A records the payments that reach it
// between its own recording and B's marker (red). Every arrow is a message from the run's log.
const S = require('../_svg.js');
const { banks, recorded } = require('book:lib/os11');
const { seq } = require('../19-ocap/_seq.js');
module.exports = () => {
  let b = '';
  const H = 300, tmax = 30;
  const runs = [
    { title: 'independent: A at 12, B at 3', make: () => { const w = banks(); w.at(12, 'A', 'independent'); w.at(3, 'B', 'independent'); return w; } },
    { title: 'markers: A starts at 12', make: () => { const w = banks(); w.at(12, 'A', 'markers'); return w; } },
  ];
  runs.forEach((run, i) => {
    const w = run.make().run({ until: tmax + 1 }), rec = recorded(w);
    const tA = rec.parts.A.tick, tB = rec.parts.B.tick, side = (m) => w.channels[m.ch].from.split('/')[0];
    const recTime = { A: tA, B: tB };
    const inTransit = new Set();
    for (const m of w.log) if (m.marker === null) { const f = side(m), t = f === 'A' ? 'B' : 'A'; if (m.sent <= recTime[f] && m.at > recTime[t]) inTransit.add(m.seq); }
    const orphan = new Set(w.log.filter((m) => m.marker === null && m.sent > recTime[side(m)] && m.at <= recTime[side(m) === 'A' ? 'B' : 'A']).map((m) => m.seq));
    // on the right, the payments A records as in transit: those reaching A after it recorded and before B's marker
    const bMarker = w.log.find((m) => m.marker !== null && side(m) === 'B');
    const savedSeqs = new Set(bMarker ? w.log.filter((m) => m.marker === null && side(m) === 'B' && m.at > tA && m.at <= bMarker.at).map((m) => m.seq) : []);
    const log = w.log.filter((m) => m.at <= tmax).map((m) => ({ ...m, from: side(m), to: side(m) === 'A' ? 'B' : 'A', lost: false, text: m.marker !== null ? 'marker' : String(m.v) }));
    const x = 30 + i * 340;
    const s = seq({ x, y: 8, w: 300, h: H, log, lanes: ['A', 'B'], at: [80, 230], tmax, ticks: 5, laneNames: { A: 'node A: bank', B: 'node B: bank' }, title: run.title,
      hot: (e) => (i === 0 ? inTransit.has(e.seq) || orphan.has(e.seq) : savedSeqs.has(e.seq)), label: (e) => e.text, gap: 10 });
    b += s.svg;
    // markers are drawn again dashed over their arrows
    for (const e of log) if (e.marker !== null) b += S.line(s.X[e.from], s.T(e.sent), s.X[e.to], s.T(e.at), 'f-paper', 3) + S.line(s.X[e.from], s.T(e.sent), s.X[e.to], s.T(e.at), 'mut dash', 1.2);
    // the cut: where each node recorded
    b += S.line(s.X.A - 12, s.T(tA), s.X.A + 12, s.T(tA), i === 0 ? 'acc' : 'ink', 2) + S.line(s.X.B - 12, s.T(tB), s.X.B + 12, s.T(tB), i === 0 ? 'acc' : 'ink', 2);
    b += S.line(s.X.A, s.T(tA), s.X.B, s.T(tB), i === 0 ? 'acc dot' : 'ink dot', 1.2);
    const P = rec.parts;
    const line1 = `recorded: A ${P.A.balance} + B ${P.B.balance}`, line2 = i === 0 ? '; payments in transit: none recorded' : ` + in transit ${[...P.A.inTransit, ...P.B.inTransit].join(' + ')}`;
    b += S.text(x + 155, H + 24, `${line1}${line2}`, 'mut', 'middle');
    b += S.text(x + 155, H + 40, `total ${rec.total}${rec.total === 100 ? '' : ', not 100'}`, rec.total === 100 ? 'b' : 'acc b', 'middle');
  });
  return S.svg(680, H + 50, b);
};
if (require.main === module) process.stdout.write(module.exports());
