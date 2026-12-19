// Figure 15.3 — the instructions of race's loop, and how often each appears: in the full trace of a 40 ms run, in a
// sample every 100 steps, and in a sample every 99. Counted from traceRun and sample (lib/replay15.js).
const S = require('../_svg.js');
const { wat } = require('book:lib/wat');
const R = require('book:lib/replay15'), P = require('book:lib/programs-15'), D = require('book:lib/draw');
function data() {
  const host = R.consoleClock(), { events } = R.traceRun(wat(P.race(40)), host.imports);
  const lines = D.funcLines(P.race(40)).lines, loop = lines.indexOf('loop $work');
  const pcs = []; for (let pc = loop + 1; lines[pc] !== 'end'; pc++) pcs.push(pc);
  const count = (evs) => pcs.map((pc) => evs.filter((e) => e.func === 2 && e.pc === pc).length);
  return { lines, pcs, steps: events.length, exact: count(events), s100: count(R.sample(events, 100)), s99: count(R.sample(events, 99)), n100: R.sample(events, 100).length, n99: R.sample(events, 99).length };
}
module.exports = () => {
  const d = data();
  let s = S.text(16, 16, 'instruction', 'lbl mut');
  const rowY = (i) => 44 + i * 20;
  d.pcs.forEach((pc, i) => { s += S.text(16, rowY(i) + 4, `${pc}  ${d.lines[pc]}`, '', 'start', S.mono + ' font-size="10"'); });
  const panel = (x, w, title, counts, max, cls) => {
    s += S.text(x, 16, title[0], 'lbl mut') + S.text(x, 30, title[1], 'mut');
    counts.forEach((c, i) => {
      const hot = cls === 'acc' && c === Math.max(...counts);
      s += S.rect(x, rowY(i) - 6, Math.max(c ? 1 : 0, (c / max) * w), 12, hot ? 'f-acc' : 'f-mut', 'stroke-width="0"');
      s += S.text(x + (c / max) * w + 4, rowY(i) + 4, c, hot ? 'acc' : 'mut');
    });
  };
  panel(160, 120, ['every step', `${d.steps.toLocaleString('en-US')} steps traced`], d.exact, 445, 'ink');
  panel(330, 120, ['every 100th step', `${d.n100} samples`], d.s100, 40, 'ink');
  panel(500, 120, ['every 99th step', `${d.n99} samples`], d.s99, 40, 'acc');
  return S.svg(680, rowY(d.pcs.length) + 6, s);
};
module.exports.data = data;
