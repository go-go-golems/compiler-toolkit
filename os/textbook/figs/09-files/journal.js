// Figure 9.3 — every state a crash can leave when one block is appended to a file (OSTEP's example: inode I,
// bitmap B, data block D), with the disk free to reorder writes. Left: no journal, the three writes alone. Right:
// a journal (TxB, I, B, D to the log; TxE after them; then the three writes home), and recovery by replay.
// Each state is classified after recovery by journal() in lib/fs9.js.
const S = require('../_svg.js');
const { journal } = require('book:lib/fs9');
module.exports = () => {
  const none = journal('none'), J = journal('journal');
  let b = S.text(16, 18, `no journal: ${none.writes} writes, ${none.ok} of ${none.states.length} crash states consistent`, 'lbl mut');
  ['I', 'B', 'D'].forEach((n, i) => b += S.text(40 + i * 26, 40, n, 'b', 'middle'));
  b += S.text(120, 40, 'after the crash', 'b');
  none.states.forEach((st, r) => {
    const y = 60 + r * 20, bad = st.result !== 'ok';
    ['I', 'B', 'D'].forEach((n, i) => b += S.rect(30 + i * 26, y - 12, 20, 16, st.written.includes(n) ? 'f-ink' : 'f-paper', 'stroke="currentColor" stroke-width="0.6"'));
    b += S.text(120, y, st.result === 'ok' ? (st.written.length === 3 ? 'ok: the new version' : st.written.length === 0 ? 'ok: the old version' : 'ok: an unused block written') : st.result, bad ? 'acc' : '');
  });
  b += S.text(16, 236, 'black: the new version of that block reached the disk', 'mut', 'start', 'font-size="10"');
  // right: journal states as a grid of cells
  const x0 = 300;
  b += S.text(x0, 18, `journal: ${J.writes} writes, ${J.ok} of ${J.states.length} crash states consistent`, 'lbl mut');
  const before = J.states.filter((s) => !s.committed), after = J.states.filter((s) => s.committed);
  b += S.text(x0, 40, `crash before TxE (${before.length} states): recovery ignores the log`, 'b');
  before.forEach((st, i) => {
    const x = x0 + (i % 8) * 46, y = 50 + Math.floor(i / 8) * 34;
    ['TxB', 'I', 'B', 'D'].forEach((n, j) => b += S.rect(x + j * 9, y, 8, 12, st.written.includes('log ' + n) ? 'f-ink' : 'f-paper', 'stroke="currentColor" stroke-width="0.5"'));
    b += S.text(x + 18, y + 24, 'old', 'mut', 'middle', 'font-size="9"');
  });
  b += S.text(x0, 140, `crash after TxE (${after.length} states): recovery replays the log`, 'b');
  after.forEach((st, i) => {
    const x = x0 + i * 46, y = 150;
    ['I', 'B', 'D'].forEach((n, j) => b += S.rect(x + j * 11, y, 10, 12, st.cp.includes(n) ? 'f-ink' : 'f-paper', 'stroke="currentColor" stroke-width="0.5"'));
    b += S.text(x + 16, y + 24, 'new', 'mut', 'middle', 'font-size="9"');
  });
  b += S.text(x0, 206, 'cells: TxB, I, B, D in the log (top); I, B, D at home (bottom)', 'mut', 'start', 'font-size="10"');
  b += S.text(x0, 220, 'black: written before the crash; old or new: the version after recovery', 'mut', 'start', 'font-size="10"');
  return S.svg(680, 244, b);
};
if (require.main === module) process.stdout.write(module.exports());
