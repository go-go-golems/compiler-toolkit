// Figure 5.3: a transpose through the workgroup's memory: read rows, wait, write rows.
const S = require('../_svg.js');
module.exports = () => {
  const n = 4, c = 24; let s = ''; const L = (i, j) => String.fromCharCode(97 + i * n + j), grid = (x, y, f, row, title, sub) => { let t = S.text(x, y - 22, title, 'b') + S.text(x, y - 8, sub, 'mut'); for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) t += S.rect(x + j * c, y + i * c, c, c, i === row ? 'f-sel' : 'f-paper') + S.text(x + (j + 0.5) * c, y + (i + 0.68) * c, f(i, j), i === row ? 'b' : '', 'middle'); return t; };
  s += grid(14, 48, L, 1, 'large memory: x', 'one row is one line'); s += grid(206, 48, L, 1, 'shared memory', 'any thread, any number'); s += grid(494, 48, (i, j) => L(j, i), 1, 'large memory: y', 'one row is one line');
  s += S.arrow(116, 96, 198, 96) + S.text(157, 88, 'read a row', '', 'middle', 'font-size="10.5"') + S.line(330, 40, 330, 152, 'acc dash', 1.4) + S.text(336, 146, 'all wait', 'acc', 'start', 'font-size="10.5"'); for (let k = 0; k < n; k++) s += S.line(206 + 1.5 * c, 48 + (k + 0.8) * c, 206 + 1.5 * c, 48 + (k + 0.95) * c, 'acc', 1.2);
  s += `<rect x="${206 + c}" y="48" width="${c}" height="${n * c}" fill="none" class="acc" stroke-width="1.6"/>` + S.arrow(342, 96, 486, 96) + S.text(414, 88, 'take a column,', '', 'middle', 'font-size="10.5"') + S.text(414, 112, 'write it as a row', '', 'middle', 'font-size="10.5"');
  return S.svg(680, 158, s);
};
