// Figure 7.4 — the MMU pass over hello: the input on the left, the output on the right (lib/mem7.js, mmu). The one
// load becomes a call of $mmu_r1, which translates the address; the pass adds an import, a global and the helper.
const S = require('../_svg.js');
const P = require('book:lib/programs'), { mmu } = require('book:lib/mem7');
const CW = 5.8, LH = 12.6, FS = 'font-size="9.6"';
// a line too wide for a column (52 characters) is broken before its last parenthesized group that fits
const wrap = (L) => {
  if (L.length <= 52) return [L];
  const ind = L.match(/^\s*/)[0].length; let k = L.lastIndexOf(' (', 52); if (k <= ind) k = L.indexOf(' (', ind + 1);
  return [L.slice(0, k), ...wrap(' '.repeat(ind + 6) + L.slice(k + 1))];
};
const line = (x, y, L, cls = '') => { const ind = L.match(/^\s*/)[0].length; return S.text(x + ind * CW, y, L.trim(), cls, 'start', S.mono + ' ' + FS); };
module.exports = () => {
  const src = P.hello.split('\n').flatMap(wrap), r = mmu(P.hello), out = r.text.split('\n'), ins = new Set(r.inserted);
  const top = 40, helperAt = out.findIndex((L) => L.trim().startsWith('(func $mmu_'));
  let b = S.text(16, 16, 'input: hello', 'lbl mut') + S.text(356, 16, 'output: hello after the MMU pass', 'lbl mut');
  src.forEach((L, i) => { b += line(16, top + i * LH, L, /load|store/.test(L) ? 'b' : ''); });
  let y = top;
  for (let i = 0; i < helperAt; i++) for (const L of wrap(out[i])) { b += line(356, y, L, ins.has(i) ? 'acc' : /load|store/.test(L) ? 'b' : ''); y += LH; }
  const n = out.length - helperAt;
  b += S.rect(352, y - 9, 312, 30, 'f-sel acc', 'stroke-width="1"');
  b += S.text(360, y + 3, '(func $mmu_r1 (param $va i32) (result i32) …)', 'acc', 'start', S.mono + ' ' + FS);
  b += S.text(360, y + 16, `${n - 1} instructions: look up the page of $va, return the physical address`, 'acc', 'start', FS);
  y += 30;
  b += S.arrow(296, top + 6 * LH, 340, top + 6 * LH, 'ink', 1.2) + S.text(318, top + 6 * LH - 6, 'pass', 'mut', 'middle', FS);
  const h = Math.max(top + src.length * LH, y) + 4;
  b += S.text(16, h + 8, `the data segment "hello\\n" is gone from the module: the kernel's loader writes it into the process's page 0`, 'mut');
  return S.svg(680, h + 20, b);
};
if (require.main === module) process.stdout.write(module.exports());
