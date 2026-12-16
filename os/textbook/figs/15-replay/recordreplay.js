// Figure 15.4 — recording and replaying upper with the input "Hi, os-0!": who talks to whom in each phase, and the
// log itself, entry by entry, as record() wrote it (lib/replay15.js).
const S = require('../_svg.js');
const { wat } = require('book:lib/wat'), P0 = require('book:lib/programs');
const R = require('book:lib/replay15');
module.exports = () => {
  const host = R.consoleClock({ input: 'Hi, os-0!' }), { log } = R.record(wat(P0.upper), host.imports);
  const rep = R.replay(wat(P0.upper), log);
  let s = '';
  const box = (x, y, w, h, title, sub, cls = 'f-paper') => S.rect(x, y, w, h, cls) + S.text(x + w / 2, y + 18, title, 'b', 'middle') + (sub ? S.text(x + w / 2, y + 33, sub, 'mut', 'middle') : '');
  // recording
  s += S.text(16, 16, 'recording', 'lbl mut');
  s += box(16, 26, 130, 44, 'guest: upper', `${log.header.steps} steps`);
  s += box(200, 26, 150, 44, 'recorder', 'wraps every import');
  s += box(404, 26, 260, 44, 'OS-0 console', `input "Hi, os-0!" · output "${host.con.text()}"`);
  s += S.arrow(146, 42, 200, 42, 'ink', 1.2) + S.arrow(200, 56, 146, 56, 'ink', 1.2);
  s += S.arrow(350, 42, 404, 42, 'ink', 1.2) + S.arrow(404, 56, 350, 56, 'ink', 1.2);
  s += S.text(173, 84, 'getc, putc', 'mut', 'middle') + S.text(377, 84, 'the same calls', 'mut', 'middle');
  s += S.arrow(275, 70, 275, 124, 'ink', 1.2) + S.text(281, 104, 'appends one entry per crossing', 'mut');
  // the log
  const ly = 116, cw = 30;
  s += S.text(16, ly + 26, 'the log', 'b');
  log.entries.forEach((e, k) => {
    const x = 70 + k * cw, res = e.r !== undefined, name = log.names[e.i].split('.')[1];
    s += S.rect(x, ly + 10, cw - 2, 24, res ? 'f-sel acc' : 'f-fill', res ? 'stroke-width="1"' : '');
    s += S.text(x + (cw - 2) / 2, ly + 26, res ? e.r : e.args[0], res ? 'acc' : 'mut', 'middle', S.mono + ' font-size="10"');
    if (k < 2 || k === log.entries.length - 1) s += S.text(x + (cw - 2) / 2, ly + 46, name, 'mut', 'middle', 'font-size="9"');
  });
  s += S.text(300, ly + 62, `${log.entries.length} entries. Red: the ${log.entries.filter((e) => e.r !== undefined).length} results of getc, ${R.logSize(log)} bytes.`, 'mut') + S.text(300, ly + 76, 'Grey: putc arguments, kept only to check the replay.', 'mut');
  // replay
  const ry = 214;
  s += S.text(16, ry, 'replay', 'lbl mut');
  s += box(16, ry + 10, 130, 44, 'guest: upper', `${rep.steps} steps, same module`);
  s += box(200, ry + 10, 150, 44, 'replayer', 'answers from the log');
  s += S.rect(404, ry + 10, 260, 44, 'f-paper mut dash', 'stroke-width="1"') + S.text(534, ry + 28, 'OS-0 console', 'mut', 'middle') + S.text(534, ry + 43, 'not used', 'mut', 'middle');
  s += S.arrow(146, ry + 26, 200, ry + 26, 'ink', 1.2) + S.arrow(200, ry + 40, 146, ry + 40, 'acc', 1.2);
  s += S.arrow(275, ly + 36, 275, ry + 10, 'acc', 1.2) + S.text(268, ry - 4, 'reads the next entry', 'acc', 'end');
  s += S.text(16, ry + 74, `output, computed again by the guest: "${R.outputOf(rep.calls)}" · ${rep.crossings} crossings, as recorded`, 'mut');
  return S.svg(680, ry + 84, s);
};
