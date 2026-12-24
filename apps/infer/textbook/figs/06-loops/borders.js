// Figure 6.3: which code computes which column of a row of the convolution.
const S = require('../_svg.js'), { nest } = require('book:lib/loops');
module.exports = () => {
  const k = nest('y[n,d,p,q] = sum(c,i,j) a[n,c,p+i-1,q+j-1] * b[d,c,i,j]', { y: [1, 1, 32, 32], a: [1, 1, 32, 32], b: [1, 1, 3, 3] }, 'n d p qq:8 c i j q:vector'), out = [];
  const walk = (body, env) => { for (const s of body) if (s.s === 'for') { if (s.v === 'p') walk(s.body, env); else if (s.v === 'qq') for (let v = s.lo[0].k; v < s.hi[0].k; v += s.step) walk(s.body, { qq: v }); } else if (s.s === 'store') out.push({ at: s.at.k + (s.at.t.qq ? env.qq : 0), w: s.w || 1, tile: !!s.at.t.qq, qq: env.qq }); }; walk(k.body, {});
  let s = '', X = (c) => 14 + c * 20.4; s += S.text(14, 18, 'columns 0 to 31 of one row of the result', 'mut'); for (let c = 0; c < 32; c++) s += S.text(X(c) + 10, 34, c, 'mut', 'middle', 'font-size="8.5"');
  out.forEach((o) => { const border = o.at === 0 || o.at === 31, cls = border ? 'f-acc' : o.tile ? 'f-fill2' : 'f-paper'; s += S.rect(X(o.at) + 0.5, 40, 20.4 * o.w - 1, 26, cls) + `<text x="${X(o.at) + 10.2 * o.w}" y="57" text-anchor="middle" font-size="9.5"${border ? ' style="fill:#fff"' : ''}>${o.w}</text>`; });
  [1, 9, 17].forEach((a) => { s += S.path(`M${X(a) + 2},72 V77 H${X(a + 8) - 2} V72`, 'ink'); s += S.text(X(a + 4), 92, 'full tile', '', 'middle'); }); s += S.path(`M${X(25) + 2},72 V77 H${X(31) - 2} V72`, 'ink') + S.text(X(28), 92, 'rest', '', 'middle') + S.text(X(0), 92, 'border', 'acc') + S.text(X(32), 92, 'border', 'acc', 'end'); s += S.text(14, 114, '4: a vector of four columns; 1: a single column. The three full tiles run the same code.', 'mut'); return S.svg(680, 122, s);
};
