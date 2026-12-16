// Figure 13.5 — state spill: clients a and b send lines to a logger, which is restarted between two rounds. Left: the
// logger numbers each client's lines in its own array (state held for the clients); after the restart the numbers
// start again. Right: each client keeps its own count and sends it. Output and the logger's state from lib/os7.js.
const S = require('../_svg.js');
const O = require('book:lib/os7');
const P = require('book:lib/programs-13');
function run(src) {
  const k = new O.Monolingual(src), sched = ['a', 'b', 'logger'];
  const first = k.run(sched).output;
  const mem = k.memoryOf('logger'), pid = k.procs.findIndex((p) => p.name === 'logger'), base = O.regionOf(pid);
  const held = Array.from(new Int32Array(mem.slice(base, base + 16).buffer));
  k.restart('logger');
  const all = k.run(sched).output;
  return { first: first.trim().split('\n'), second: all.slice(first.length).trim().split('\n'), held, bytes: held.filter((x) => x).length * 4 };
}
module.exports = () => {
  const cols = [['state spill: the logger counts', run(P.spill)], ['no state spill: each client counts', run(P.nospill)]];
  let b = '';
  cols.forEach(([title, r], i) => {
    const x = 16 + i * 340;
    b += S.text(x, 18, title, 'lbl mut') + S.text(x, 38, 'round 1', 'b');
    r.first.forEach((l, j) => { b += S.text(x + 70, 38 + j * 15, l, '', 'start', S.mono); });
    const y = 38 + r.first.length * 15 + 8;
    b += S.line(x, y, x + 300, y, 'acc dash', 1) + S.text(x, y + 14, `restart: the logger held ${r.bytes} bytes of its clients’ state`, r.bytes ? 'acc' : 'mut');
    b += S.text(x, y + 34, 'round 2', 'b');
    r.second.forEach((l, j) => { const wrong = i === 0; b += S.text(x + 70, y + 34 + j * 15, l, wrong ? 'acc' : '', 'start', S.mono); });
    b += S.text(x, y + 34 + r.second.length * 15 + 10, i === 0 ? 'line numbers start again: a’s third line is 1.1' : 'a’s third line is 1.3, as it should be', i === 0 ? 'acc' : 'mut');
  });
  b += S.line(346, 8, 346, 186, 'hair', 1);
  return S.svg(680, 192, b);
};
module.exports.run = run;
if (require.main === module) process.stdout.write(module.exports());
