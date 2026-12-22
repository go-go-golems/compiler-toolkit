// Figure 4.2: two input channels, two filters, two output channels.
const S = require('../_svg.js');
module.exports = () => {
  const c = 20, grid = (x, y, n, m, hot, cls = 'f-paper') => { let s = ''; for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) s += S.rect(x + j * c, y + i * c, c, c, hot(i, j) ? 'f-sel' : cls); return s; }, on = (i, j) => i < 3 && j < 3, no = () => false; let s = '';
  s += S.text(14, 20, 'input', 'b') + S.text(14, 36, 'channel 0', 'mut') + grid(14, 44, 5, 5, on) + S.text(14, 168, 'channel 1', 'mut') + grid(14, 176, 5, 5, on);
  for (const [k, y] of [[0, 44], [1, 176]]) { s += S.text(180, y - 24, `filter ${k}`, 'b') + S.text(180, y - 8, 'for channel 0', 'mut') + grid(180, y + 14, 3, 3, () => true, 'f-sel') + S.text(292, y - 8, 'for channel 1', 'mut') + grid(292, y + 14, 3, 3, () => true, 'f-sel') + S.text(262, y + 49, '+', 'b', 'middle', 'font-size="15"') + S.arrow(372, y + 44, 440, y + 44) + S.text(406, y + 36, 'add up', 'mut', 'middle', 'font-size="10"'); s += S.text(462, y - 24, 'result', k ? 'lbl mut' : 'b').replace(k ? /<text[\s\S]*<\/text>/ : /$^/, '') + S.text(462, y - 8, `channel ${k}`, 'mut') + grid(462, y, 5, 5, (i, j) => i === 1 && j === 1); }
  s += S.text(590, 60, '9 + 9 products', 'mut') + S.text(590, 75, 'for one number', 'mut') + S.text(590, 192, '9 + 9 products', 'mut') + S.text(590, 207, 'for one number', 'mut'); return S.svg(690, 286, s);
};
