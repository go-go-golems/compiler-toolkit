// Figure 17.4 — asking the squares server k questions from alpha against sending an agent to beta to ask them,
// measured on OS-9 (lib/scenarios-17.js) for k from 1 to 300 on the default link.
const S = require('../_svg.js');
const F = require('./_lib.js');
const SC = require('book:lib/scenarios-17');
const KS = [1, 2, 5, 10, 20, 50, 100, 130, 200, 300];
module.exports = () => {
  const G = { x: 70, y: 22, w: 560, h: 240 };
  const lx = (k) => G.x + Math.log10(k) / Math.log10(300) * G.w, ly = (t) => G.y + G.h - (Math.log10(t) - 3) / 3 * G.h;   // 1 ms … 1 s
  let b = '';
  for (const t of [1e3, 1e4, 1e5, 1e6]) b += S.line(G.x, ly(t), G.x + G.w, ly(t), 'hair', 1) + S.text(G.x - 6, ly(t) + 4, t >= 1e6 ? '1 s' : `${t / 1000} ms`, 'mut', 'end');
  for (const k of [1, 10, 100, 300]) b += S.line(lx(k), G.y + G.h, lx(k), G.y + G.h + 4, 'mut', 1) + S.text(lx(k), G.y + G.h + 16, k, 'mut', 'middle');
  b += S.text(G.x + G.w, G.y + G.h + 32, 'k, questions asked', 'mut', 'end');
  b += S.text(G.x, G.y - 8, 'link time', 'lbl mut');
  const series = [
    { name: 'calls from alpha', cls: 'ink', f: (k) => SC.agent({ k, travel: 0 }).clock },
    { name: 'agent, changed memory', cls: 'mut', f: (k) => SC.agent({ k, travel: 1 }).clock },
    { name: 'agent, all memory', cls: 'acc', f: (k) => SC.agent({ k, travel: 1, memory: 'all' }).clock },
  ];
  for (const s of series) {
    const pts = KS.map((k) => [k, s.f(k)]);
    b += `<polyline points="${pts.map(([k, t]) => `${S.r(lx(k))},${S.r(ly(t))}`).join(' ')}" fill="none" class="${s.cls}" stroke-width="1.2"/>`;
    for (const [k, t] of pts) b += `<circle cx="${S.r(lx(k))}" cy="${S.r(ly(t))}" r="2.6" class="${s.cls === 'ink' ? 'f-ink' : s.cls === 'mut' ? 'f-mut' : 'f-acc'}"/>`;
    const [kl, tl] = s.cls === 'ink' ? pts[4] : s.cls === 'mut' ? pts[5] : pts[1];
    b += S.text(lx(kl) + (s.cls === 'ink' ? -8 : 0), ly(tl) + (s.cls === 'ink' ? -10 : s.cls === 'mut' ? 16 : -8), s.name, s.cls === 'ink' ? 'b' : s.cls, s.cls === 'ink' ? 'end' : 'middle');
  }
  // the breakeven of the agent with all of its memory: the first k at which calling costs more
  let k = 1; while (SC.agent({ k, travel: 0 }).clock <= SC.agent({ k, travel: 1, memory: 'all' }).clock) k++;
  const t = SC.agent({ k, travel: 1, memory: 'all' }).clock;
  b += `<circle cx="${S.r(lx(k))}" cy="${S.r(ly(t))}" r="5" class="f-acc"/>` + S.text(lx(k) - 8, ly(t) - 10, `k = ${k}: calling costs more`, 'acc', 'end');
  return S.svg(680, G.y + G.h + 40, b);
};
if (require.main === module) process.stdout.write(module.exports());
