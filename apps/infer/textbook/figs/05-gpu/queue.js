// Figure 5.4: host and GPU over time.
const S = require('../_svg.js'), T = require('book:lib/measured').gpu.times.matmul256;
module.exports = () => {
  let s = S.text(14, 44, 'host', 'b') + S.text(14, 94, 'GPU', 'b') + S.line(64, 56, 660, 56, 'hair') + S.line(64, 106, 660, 106, 'hair');
  s += S.rect(70, 30, 34, 26, 'f-fill2') + S.text(87, 47, 'launch', '', 'middle', 'font-size="9"') + S.rect(108, 30, 368, 26, 'f-paper') + S.text(292, 47, 'await: nothing to do', 'mut', 'middle') + S.rect(480, 30, 80, 26, 'f-fill2') + S.text(520, 47, 'use result', '', 'middle', 'font-size="10"');
  s += S.arrow(100, 58, 122, 78) + S.rect(124, 80, 320, 26, 'f-ink') + `<text x="284" y="97" text-anchor="middle" fill="var(--bg, #fff)" style="fill:#fff">the kernel runs</text>` + S.arrow(446, 80, 476, 58);
  s += S.path('M70,128 V122 H104 V128', 'acc', 1.4) + S.text(70, 144, `first measurement: ${T.sent.toFixed(1)} ms`, 'acc b') + S.path('M70,166 V160 H476 V166', 'ink', 1.4) + S.text(273, 182, `second measurement: ${T.done.toFixed(0)} ms`, 'b', 'middle') + S.text(660, 144, 'time →', 'mut', 'end'); return S.svg(680, 192, s);
};
