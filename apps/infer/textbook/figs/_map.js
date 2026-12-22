// figs/_map.js: the map of the compiler (Figures 1.5, 2.1, 3.1, and N.0 of every later chapter). done lists the boxes that exist
// at this point; now marks those the chapter works on. at(n) gives the map for the start of Chapter n.
const S = require('./_svg.js');
const map = (done = [], now = [], file = 'digits') => {
  let s = ''; const cls = (k) => (done.includes(k) ? 'f-fill2' : 'f-paper');
  const box = (k, x, y, w, h, t, sub) => S.rect(x, y, w, h, cls(k)) + (now.includes(k) ? `<rect x="${S.r(x)}" y="${S.r(y)}" width="${S.r(w)}" height="${S.r(h)}" fill="none" class="acc" stroke-width="2"/>` : '') + S.text(x + w / 2, y + h / 2 - 2, t, now.includes(k) ? 'b acc' : 'b', 'middle') + S.text(x + w / 2, y + h / 2 + 13, sub, 'mut', 'middle', 'font-size="10"');
  const W = 118, G = 24, X = (i) => 112 + i * (W + G), W5 = 96, G5 = 18, X5 = (i) => 112 + i * (W5 + G5);
  s += S.text(14, 18, 'build phase: once, for one network and one device', 'lbl mut');
  s += S.text(14, 56, `${file}.onnx`, 'b') + S.arrow(file.length > 6 ? 94 : 84, 52, X5(0) - 3, 52);
  [['read', 'read ONNX', 'Chapter 2'], ['ir', 'IR', 'Chapter 3'], ['rewrite', 'rewrite', 'Chapter 4'], ['bits', 'fewer bits', 'Chapters 12, 13'], ['fuse', 'fuse', 'Chapter 7']].forEach(([k, t, c], i) => { s += box(k, X5(i), 32, W5, 40, t, c); if (i) s += S.arrow(X5(i - 1) + W5, 52, X5(i) - 3, 52); });
  s += box('check', X5(1), 84, 4 * W5 + 3 * G5, 28, '', '').replace(/<text[\s\S]*?<\/text>/g, '') + S.text(X5(1) + (4 * W5 + 3 * G5) / 2, 102, 'checked after every step: verifier, interpreter, random networks (Chapter 3)', now.includes('check') ? 'acc' : '', 'middle', 'font-size="10.5"');
  for (const i of [1, 2, 3, 4]) s += S.line(X5(i) + W5 / 2, 72, X5(i) + W5 / 2, 84, 'mut dash');
  s += S.path(`M${X5(4) + W5},52 H${X5(4) + W5 + 8} V122 H${X(0) + W / 2} V126`, 'ink') + S.arrow(X(0) + W / 2, 122, X(0) + W / 2, 135);
  [['choose', 'choose kernels', 'Chapters 10, 11'], ['code', 'generate code', 'Chapters 6, 8, 9'], ['plan', 'execution plan', 'Chapters 2, 14'], ['write', 'write the file', 'Chapters 2, 15']].forEach(([k, t, c], i) => { s += box(k, X(i), 138, W, 40, t, c); if (i) s += S.arrow(X(i - 1) + W, 158, X(i) - 3, 158); });
  s += S.path(`M${X(3) + W / 2},178 V192 H345 V194`, 'acc', 1.4) + S.arrow(345, 192, 345, 211, 'acc', 1.4) + S.text(357, 207, `${file}.engine`, 'acc b') + S.line(14, 198, 330, 198, 'mut dash') + S.line(file.length > 6 ? 462 : 450, 198, 666, 198, 'mut dash');
  s += S.text(14, 232, 'run phase: for every request', 'lbl mut') + box('run', 254, 214, 182, 40, 'runtime', 'Chapters 2, 15, 16') + S.arrow(176, 246, 250, 246) + S.text(170, 250, file === 'digits' ? 'x [1, 64]' : 'x [1, 32, 32, 1]', '', 'end') + S.arrow(436, 234, 506, 234) + S.text(514, 238, 'y [1, 10]');
  return S.svg(680, 264, s);
};
const NOW = { 4: ['rewrite'], 5: [], 6: ['code'], 7: ['fuse'], 8: ['code'], 9: ['code'], 10: ['choose'], 11: ['choose'], 12: ['bits'], 13: ['bits', 'code'], 14: ['plan'], 15: ['write', 'run'], 16: ['run'], 17: ['ir', 'code', 'plan'], 18: ['read', 'run'], 19: ['run'], 20: ['check'] };
map.at = (n) => { const done = ['read', 'ir', 'check', 'plan', 'write', 'run']; for (let k = 4; k < n; k++) done.push(...NOW[k]); return map(done, NOW[n], 'pictures'); };
module.exports = map;
