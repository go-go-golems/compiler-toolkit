// Figure 10.1 — the access matrix of the chapter's compiler system (Lampson): a row per subject, a column per object,
// in each cell the rights the subject has to the object, read from lib/programs-10.js (the files' access lists and
// the endpoint's keys). A column is the object's access control list; a row is the subject's list of capabilities.
const S = require('../_svg.js');
const P = require('book:lib/programs-10');
module.exports = () => {
  const subjects = ['user', 'compiler'], files = Object.keys(P.ACLS), objects = [...files, 'compile endpoint'];
  const cell = (s, o) => o === 'compile endpoint' ? (s === 'user' ? 'send' : 'serve') : (P.ACLS[o][s] || '').split('').map((c) => (c === 'r' ? 'read' : 'write')).join(', ') || '—';
  const x0 = 112, cw = 136, y0 = 54, rh = 36;
  let b = S.text(16, 18, 'the access matrix', 'lbl mut');
  objects.forEach((o, j) => b += S.text(x0 + j * cw + cw / 2, y0 - 10, o, 'b', 'middle', o.length > 16 ? 'font-size="10"' : ''));
  // the bill's column, highlighted: an access control list
  const bj = objects.indexOf('/sysx/bill');
  b += S.rect(x0 + bj * cw + 2, y0 - 2, cw - 4, rh * 2 + 4, 'f-sel acc', 'stroke-width="1"');
  subjects.forEach((s, i) => {
    const y = y0 + i * rh;
    b += S.text(16, y + 22, s, 'b');
    objects.forEach((o, j) => { b += S.rect(x0 + j * cw + 6, y + 4, cw - 12, rh - 8, j === bj ? 'f-paper' : 'f-fill'); b += S.text(x0 + j * cw + cw / 2, y + 22, cell(s, o), cell(s, o) === '—' ? 'mut' : '', 'middle', S.mono + ' font-size="10.5"'); });
  });
  // the user's row, outlined: a list of capabilities
  b += S.rect(x0 + 2, y0 + 2, cw * objects.length - 4, rh - 4, 'f-paper', 'fill-opacity="0" stroke="currentColor" stroke-width="1.4" stroke-dasharray="4 3"');
  const y2 = y0 + 2 * rh + 30;
  b += S.text(x0 + bj * cw + cw / 2, y2, 'stored by column: the ACL', 'acc', 'middle');
  b += S.text(x0 + bj * cw + cw / 2, y2 + 15, `of /sysx/bill: ${Object.entries(P.ACLS['/sysx/bill']).map(([k, v]) => `${k} ${v}`).join(', ')}`, 'acc', 'middle', 'font-size="10"');
  b += S.text(16, y2, 'stored by row (dashed): the user’s', 'mut');
  b += S.text(16, y2 + 15, 'capability list, one key per object', 'mut');
  return S.svg(680, y2 + 28, b);
};
if (require.main === module) process.stdout.write(module.exports());
