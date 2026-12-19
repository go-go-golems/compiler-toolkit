// Figure 19.1 — a remote reference in OS-10, as the tables hold it: the waiting walk of depth 3 at t = 10, when the
// first lookup's answer has arrived. Every row is read from the kernels' tables (Net.tables) in a recorded run, and
// written in the chapter's notation: eN is position N of K2's export table, qN question N of K1.
const S = require('../_svg.js');
const { walk } = require('book:lib/os10');
module.exports = () => {
  const r = walk({ depth: 3, record: true });
  const f = r.net.frames.find((x) => x.t === 10 && /q1 = e1/.test(x.text));
  const T1 = f.tables.K1, T2 = f.tables.K2, s1 = T1.sessions.K2, s2 = T2.sessions.K1;
  let b = '';
  const RH = 17;
  const table = (x, y, w, title, cols, rows, hotRow = -1) => {
    let o = S.text(x, y, title, 'lbl mut');
    const cw = cols.map((c) => c[1]);
    let cx = x; cols.forEach(([c, wd]) => { o += S.text(cx + 4, y + 16, c, 'mut', 'start', 'font-size="9.5"'); cx += wd; });
    rows.forEach((row, i) => {
      const ry = y + 22 + i * RH, hot = i === hotRow;
      o += S.rect(x, ry, w, RH, hot ? 'f-sel' : i % 2 ? 'f-paper' : 'f-fill', 'stroke="none"');
      let c2 = x; row.forEach((v, j) => { o += S.text(c2 + 4, ry + 12, v, hot ? 'acc' : '', 'start', S.mono + ' font-size="10"'); c2 += cw[j]; });
    });
    o += S.rect(x, y + 22, w, rows.length * RH, '', 'fill="none" stroke="currentColor" stroke-width="0.6"');
    return { svg: o, rowY: (i) => y + 22 + i * RH + RH / 2, bottom: y + 22 + rows.length * RH };
  };
  // kernel frames
  b += S.rect(12, 28, 300, 294, '', 'fill="none" stroke="currentColor" stroke-width="0.8"') + S.text(22, 46, 'kernel K1', 'b');
  b += S.rect(368, 28, 300, 294, '', 'fill="none" stroke="currentColor" stroke-width="0.8"') + S.text(378, 46, 'kernel K2', 'b');
  b += S.line(340, 20, 340, 330, 'mut dash', 1) + S.text(340, 14, 'link, latency 5', 'mut', 'middle');
  // K1: the process's handles, the import table and the questions
  const hrows = T1.procs.walk.map(([h, d]) => [`h${h}`, d.replace(/^K2 e(\d+)$/, 'e$1')]);
  if (hrows.length !== 2 || hrows[1][1] !== 'e1') throw new Error('figure 19.1: unexpected handle table ' + JSON.stringify(hrows));
  const P = table(28, 66, 268, 'process walk: handle table', [['handle', 60], ['names', 208]], [['h0', 'e0, K2\'s bootstrap object'], ['h1', 'promise q1, which became e1']], 1);
  const I = table(28, 150, 268, 'import table, for K2', [['position', 70], ['received', 80], ['stands for', 118]], s1.imports.map(([pos, w]) => [String(pos), pos === 0 ? '(bootstrap)' : `${w} time${w === 1 ? '' : 's'}`, `K2's e${pos}`]), 1);
  const Q = table(28, 234, 268, 'questions, for K2', [['position', 70], ['state', 198]], s1.questions.map(([pos, st]) => [`q${pos}`, `${st}: e1`]));
  const E = table(384, 66, 268, 'export table, for K1', [['position', 70], ['object', 90], ['sent', 108]], [['0', 'dirs#0', '(bootstrap)'], ...s2.exports.map(([pos, d, c]) => [String(pos), d, `${c} time${c === 1 ? '' : 's'}`])], 1);
  const A = table(384, 150, 268, 'answers, for K1', [['position', 70], ['state', 198]], s2.answers.map(([pos, st]) => [`q${pos}`, `${st}: dirs#1`]));
  const D = table(384, 234, 268, 'process dirs: handle table', [['handle', 60], ['names', 208]], [['h0', 'dirs#0'], ['h1', 'dirs#1'], ['h2 … h8', 'dirs#2 … dirs#8']], 1);
  b += P.svg + I.svg + Q.svg + E.svg + A.svg + D.svg;
  // the reference, end to end
  b += S.path(`M296,${S.r(P.rowY(1))} C320,${S.r(P.rowY(1))} 320,${S.r(I.rowY(1))} 296,${S.r(I.rowY(1))}`, 'acc', 1.2, 'fill="none" marker-end="url(#ara)"');
  b += S.arrow(296, I.rowY(1), 384, E.rowY(1), 'acc', 1.4);
  b += S.path(`M652,${S.r(E.rowY(1))} C680,${S.r(E.rowY(1))} 680,${S.r(D.rowY(1))} 652,${S.r(D.rowY(1))}`, 'acc', 1.2, 'fill="none" marker-end="url(#ara)"');
  b += S.text(344, I.rowY(1) + 30, 'position 1', 'acc', 'middle') + S.text(344, I.rowY(1) + 42, 'on this link', 'acc', 'middle');
  return S.svg(680, 334, b);
};
if (require.main === module) process.stdout.write(module.exports());
