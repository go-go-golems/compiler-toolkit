// the network that somebody brought, as a row of boxes. For Figures 18.1 and 18.3.
const S = require('../_svg.js'), B = require('book:lib/brought'), P = require('book:lib/partition'), I = require('book:lib/ir4');
const fn = B.network({ apart: false }), types = I.verify(fn), ops = fn.values().filter((v) => !v.is('weight') && !v.is('ret') && !v.is('reshape')), W = 34, NAME = { matmul: 'product' };
// parts: the number of the part of every box, when the kinds in `more` can be compiled too
const partsOf = (more) => { const l = P.levels(fn, (v) => P.supported(v) || more.includes(v.kind)); return ops.map((v) => l.get(v)); };
function row(y, h, level, { gap = 5, x0 = 14 } = {}) { let s = '', x = x0; const at = []; ops.forEach((v, i) => { if (level && i && level[i] !== level[i - 1]) x += gap; at.push(x); const out = level ? level[i] % 2 === 0 : !P.supported(v), X = x + (W - 3) / 2, name = NAME[v.kind] ?? v.kind; s += S.rect(x, y, W - 3, h, out ? 'f-paper' : 'f-fill2', out ? '' : '') + (out ? `<rect x="${S.r(x)}" y="${y}" width="${W - 3}" height="${h}" fill="none" class="acc" stroke-width="1.8"/>` : '') + `<text transform="translate(${S.r(X + 4)},${y + h - 7}) rotate(-90)" font-size="11"${out ? ' class="acc b"' : ''}>${name}</text>`; x += W; }); return { s, at, end: x - 3 }; }
module.exports = { ops, types, row, partsOf, W, P, I };
