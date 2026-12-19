// Figure 19.2 — the walk of depth 3 on OS-10, waiting for every lookup (left) and pipelining (right): every message on
// the link between K1 (the client) and K2 (the directory server), from the network log of real runs, latency 5.
const S = require('../_svg.js');
const { walk } = require('book:lib/os10');
const { seq } = require('./_seq.js'), { short } = require('./_label.js');
const NAMES = { 1: 'lookup', 2: 'read' };
module.exports = () => {
  let b = '';
  const H = 330, tmax = 45;
  for (const [i, pipelined] of [[0, false], [1, true]]) {
    const r = walk({ depth: 3, pipelined, latency: 5 });
    const log = r.net.log.filter((e) => e.msg.op === 'deliver' || e.msg.op === 'resolve');
    const x = 30 + i * 340;
    const s = seq({ x, y: 8, w: 310, h: H, log, lanes: ['K1', 'K2'], at: [130, 230], tmax, ticks: 5, laneNames: { K1: 'K1: walk', K2: 'K2: dirs' },
      title: pipelined ? 'pipelined: send to the promise' : 'waiting for every lookup',
      hot: (e) => e.msg.op === 'resolve' && e.msg.value && 'data' in e.msg.value, label: (e) => short(e, NAMES) });
    b += s.svg;
    const end = r.client.ended;
    b += `<circle cx="${S.r(s.X.K1)}" cy="${S.r(s.T(end))}" r="3" class="f-acc"/>`;
    b += S.text(s.X.K1 - 8, s.T(end) + 18, `prints 'd' at t = ${end}`, 'acc', 'end');
    b += S.text(x + 130, H + 26, `${r.roundTrips} round trip${r.roundTrips === 1 ? '' : 's'} · ${log.length} messages · ${r.client.machine.counters.steps} steps · ${r.client.machine.counters.crossings} crossings`, 'mut', 'middle');
  }
  return S.svg(680, H + 36, b);
};
if (require.main === module) process.stdout.write(module.exports());
