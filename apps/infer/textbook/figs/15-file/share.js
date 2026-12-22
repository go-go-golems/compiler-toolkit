// Figure 15.2: one engine, two contexts: what is shared and what is not.
const S = require('../_svg.js');
module.exports = () => {
  let s = S.rect(230, 14, 220, 98, 'f-fill') + S.text(340, 34, 'engine', 'b', 'middle') + S.text(340, 54, 'compiled kernels', '', 'middle') + S.text(340, 72, 'prepared weights', '', 'middle') + S.text(340, 90, 'list of calls', '', 'middle') + S.text(340, 106, 'only read after loading', 'acc', 'middle', 'font-size="10.5"');
  for (const [x, n] of [[60, 1], [440, 2]]) { s += S.rect(x, 152, 180, 62, 'f-paper') + S.text(x + 90, 172, `context ${n}`, 'b', 'middle') + S.text(x + 90, 190, 'an arena of its own', '', 'middle') + S.text(x + 90, 207, 'one request at a time', 'mut', 'middle', 'font-size="10.5"') + S.arrow(x + 90, 150, n === 1 ? 262 : 418, 116); s += S.arrow(n === 1 ? 14 : 666, 184, n === 1 ? 57 : 623, 184) + S.text(n === 1 ? 14 : 666, 176, `request`, 'mut', n === 1 ? 'start' : 'end', 'font-size="10.5"'); } return S.svg(680, 222, s);
};
