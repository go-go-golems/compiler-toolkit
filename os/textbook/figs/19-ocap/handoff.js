// Figure 19.4 — Alice (K1) gives Bob (K2) her reference to Carol (K3), and Bob calls Carol three times. Left: without
// handoff, K1 exports a proxy and relays every call. Right: with third-party handoff, K2 withdraws the reference from
// K3 and calls it directly. Every message from the network log of real OS-10 runs; latency 5 on every link.
const S = require('../_svg.js');
const { handoff } = require('book:lib/os10');
const { seq } = require('./_seq.js'), { short } = require('./_label.js');
const NAMES = { 1: 'take', 2: 'next' };
module.exports = () => {
  let b = '';
  const H = 400, tmax = 70;
  for (const [i, h] of [[0, false], [1, true]]) {
    const r = handoff({ handoff: h });
    const log = r.net.log.filter((e) => e.msg.op !== 'finish' && e.msg.op !== 'drop');
    const x = 22 + i * 338;
    const s = seq({ x, y: 8, w: 316, h: H, log, lanes: ['K2', 'K1', 'K3'], at: [118, 200, 282], tmax, ticks: 10,
      place: (e) => (e.from === 'K2' ? 'from' : e.to === 'K2' ? 'to' : 'mid'),
      laneNames: { K2: 'K2: bob', K1: 'K1: alice', K3: 'K3: carol' },
      title: h ? 'third-party handoff' : 'proxy through K1',
      hot: (e) => (e.from === 'K2' || e.to === 'K2') && e.msg.op === 'deliver' && e.msg.method === 2,
      label: (e) => { const t = short(e, NAMES); return (e.from === 'K2' ? t : t.replace(/^(e|q)\d+\.(next)/, '$2')).replace(/^deposit (\S+) for K2: .*$/, 'deposit').replace(/^withdraw \S+/, 'withdraw').replace(/\(gift [^)]*\)/, '(gift)'); } });
    b += s.svg;
    const end = r.bob.ended;
    b += `<circle cx="${S.r(s.X.K2)}" cy="${S.r(s.T(end))}" r="3" class="f-acc"/>`;
    b += S.text(s.X.K2 + 6, s.T(end) + 16, `bob prints ${r.bob.output} at t = ${end}`, 'acc');
    const n = (a, c) => r.net.log.filter((e) => e.msg.op !== 'finish' && e.msg.op !== 'drop' && ((e.from === a && e.to === c) || (e.from === c && e.to === a))).length;
    b += S.text(x + 196, H + 26, `messages: K1–K2 ${n('K1', 'K2')} · K1–K3 ${n('K1', 'K3')} · K2–K3 ${n('K2', 'K3')}`, 'mut', 'middle');
  }
  return S.svg(680, H + 36, b);
};
if (require.main === module) process.stdout.write(module.exports());
