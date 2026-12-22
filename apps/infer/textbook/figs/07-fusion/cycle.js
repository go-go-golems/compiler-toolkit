// Figure 7.2: merging relu with the addition at the end of a residual block makes a cycle.
const S = require('../_svg.js');
module.exports = () => {
  const node = (x, y, t, cls = 'f-paper', w = 76) => S.rect(x - w / 2, y, w, 24, cls) + S.text(x, y + 16, t, 'b', 'middle'); let s = S.text(14, 18, 'the block', 'b') + S.text(370, 18, 'relu and add merged', 'b');
  s += node(150, 34, 'relu', 'f-sel') + node(150, 90, 'conv') + node(150, 146, 'conv') + node(150, 202, 'add', 'f-sel') + S.arrow(150, 58, 150, 87) + S.arrow(150, 114, 150, 143) + S.arrow(150, 170, 150, 199) + S.path('M188,46 H232 V214 H191', 'ink', 1.1) + `<path d="M191,214 l7,-3.4 v6.8 z" class="f-ink"/>` + S.text(238, 134, 'shortcut', 'mut');
  s += S.rect(420, 60, 110, 130, 'f-sel') + S.text(475, 120, 'relu', 'b', 'middle') + S.text(475, 138, 'and add', 'b', 'middle') + node(610, 78, 'conv') + node(610, 148, 'conv') + S.arrow(530, 90, 569, 90, 'acc', 1.6) + S.arrow(610, 102, 610, 145, 'acc', 1.6) + S.arrow(572, 160, 533, 160, 'acc', 1.6) + S.text(551, 82, 'x', 'acc b', 'middle') + S.text(372, 220, 'each needs a result of the other', 'acc'); return S.svg(680, 238, s);
};
