// Figure 23.1 — the shared workload ("hello\n" to the console) on every example OS whose module is present, measured
// with that OS's own module by lib/atlas23.js: steps, crossings and bytes copied. OS-0's values are the red line.
const S = require('../_svg.js');
const A = require('book:lib/atlas23');
module.exports = () => {
  const rows = A.measureAll(), ok = rows.filter((r) => r.ok), base = ok.find((r) => r.os === 'OS-0');
  const y0 = 40, rh = 19, H = y0 + rows.length * rh;
  let b = '';
  const panel = (x0, w, title, key, max) => {
    let g = S.text(x0, y0 - 22, title, 'lbl mut');
    for (const v of [0, max / 2, max]) g += S.text(x0 + (v / max) * w, y0 - 8, v, 'mut', 'middle') + S.line(x0 + (v / max) * w, y0 - 4, x0 + (v / max) * w, H, 'hair', 1);
    rows.forEach((r, i) => {
      const y = y0 + i * rh;
      if (!r.ok) { g += S.text(x0 + 4, y + 13, 'not measured', 'mut it'); return; }
      const v = r[key];
      g += S.rect(x0, y + 3, Math.max(1, (Math.min(v, max) / max) * w), rh - 7, 'f-ink', 'stroke="none"');
      g += S.text(x0 + (Math.min(v, max) / max) * w + 4, y + 13, v, '');
    });
    const bx = x0 + (base[key] / max) * w; g += S.line(bx, y0 - 2, bx, H, 'acc dash', 1.2);
    return g;
  };
  rows.forEach((r, i) => { const y = y0 + i * rh; b += S.text(16, y + 13, r.os, 'b') + S.text(66, y + 13, r.name, 'mut'); });
  b += panel(160, 140, 'steps', 'steps', 160);
  b += panel(340, 130, 'crossings', 'crossings', 14);
  b += panel(510, 120, 'bytes copied', 'bytes', 40);
  return S.svg(680, H + 10, b);
};
if (require.main === module) process.stdout.write(module.exports());
