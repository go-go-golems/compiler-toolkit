// Figure 1.6: the compiler this book builds: what runs once, what runs for every request, and the chapter of each part.
const S = require('../_svg.js');
module.exports = () => {
  let s = ''; const box = (x, y, w, h, t, sub, cls = 'f-paper') => S.rect(x, y, w, h, cls) + S.text(x + w / 2, y + (sub ? h / 2 - 2 : h / 2 + 4), t, 'b', 'middle') + (sub ? S.text(x + w / 2, y + h / 2 + 13, sub, 'mut', 'middle', 'font-size="10"') : '');
  s += S.text(14, 20, 'build phase: once, for one network and one device', 'lbl mut');
  const top = [['read ONNX', 'Chapter 2'], ['graph', 'Chapter 3'], ['rewrite', 'Chapter 4'], ['fuse', 'Chapter 7']], bot = [['choose kernels', 'Chapters 10–11'], ['generate code', 'Chapters 6, 8, 9'], ['plan memory', 'Chapter 14'], ['write engine', 'Chapters 2, 15']];
  const W = 118, G = 24, X = (i) => 112 + i * (W + G);
  s += S.text(14, 60, 'digits.onnx', 'b') + S.arrow(84, 56, X(0) - 3, 56);
  top.forEach(([t, c], i) => { s += box(X(i), 34, W, 44, t, c); if (i) s += S.arrow(X(i - 1) + W, 56, X(i) - 3, 56); });
  s += S.path(`M${X(3) + W / 2},78 V94 H${X(0) + W / 2} V98`, 'ink') + S.arrow(X(0) + W / 2, 94, X(0) + W / 2, 107);
  bot.forEach(([t, c], i) => { s += box(X(i), 110, W, 44, t, c); if (i) s += S.arrow(X(i - 1) + W, 132, X(i) - 3, 132); });
  s += S.path(`M${X(3) + W / 2},154 V170 H345 V174`, 'acc', 1.4) + S.arrow(345, 170, 345, 189, 'acc', 1.4) + S.text(357, 185, 'digits.engine', 'acc b');
  s += S.line(14, 176, 330, 176, 'mut dash') + S.line(450, 176, 666, 176, 'mut dash');
  s += S.text(14, 212, 'run phase: for every request', 'lbl mut') + box(254, 192, 182, 40, 'runtime', 'Chapters 2, 15, 16', 'f-fill2');
  s += S.arrow(176, 224, 250, 224) + S.text(170, 228, 'x [1, 64]', '', 'end') + S.arrow(436, 212, 506, 212) + S.text(514, 216, 'y [1, 10]');
  return S.svg(680, 244, s);
};
