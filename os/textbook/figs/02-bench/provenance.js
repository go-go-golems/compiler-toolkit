// Figure 2.3 — provenance across the translation: every Mid value of sum (right) that the toolkit built from a Wasm
// instruction records that instruction's byte offset in the module (v.loc.where); the lines join each value to the
// instruction it came from (left, offsets from lib/wat.js's map). Block parameters have no source instruction.
const S = require('../_svg.js');
const CTK = require('book:lib/ctk'), { wat } = require('book:lib/wat'), P = require('book:lib/programs');
module.exports = () => {
  const { bytes, map } = wat.withMap(P.sum);
  const f = CTK.lift(bytes).ir.fn('f0');
  const ins = map.funcs[0].instrs, lh = 16, yL = 34, yR = 34, xL = 20, xR = 420;
  const lineText = { 'local.get': 'local.get', 'local.set': 'local.set' };
  const srcLines = require('book:lib/draw').funcLines(P.sum, 'sum').lines;
  let s = S.text(xL, 18, 'Wasm instruction, byte offset', 'lbl mut') + S.text(xR, 18, 'Mid value, v.loc.where', 'lbl mut');
  const ly = {}; ins.forEach((it, i) => { const y = yL + i * lh; ly[it.at] = y; s += S.text(xL, y, '0x' + it.at.toString(16), 'mut', 'start', S.mono) + S.text(xL + 40, y, srcLines[i], '', 'start', S.mono); });
  const vals = []; for (const b of f.blocks) { vals.push({ head: b.name }); for (const v of b.values()) vals.push({ v }); }
  let y = yR; const links = [];
  for (const it of vals) {
    if (it.head) { s += S.text(xR, y, it.head + ':', 'b', 'start', S.mono); y += lh; continue; }
    const t = String(it.v), at = it.v.loc ? parseInt(it.v.loc.where.split('@0x')[1], 16) : null;
    s += S.text(xR + 12, y, t, at === null ? 'mut' : '', 'start', S.mono);
    if (at !== null && ly[at] !== undefined) links.push([ly[at], y, /i32\.(add|sub|eqz)|i32\.const 1/.test(t)]);
    y += lh;
  }
  for (const [a, b, hot] of links) s += S.line(xL + 170, a - 4, xR - 6, b - 4, hot ? 'acc' : 'hair', hot ? 1.2 : 1);
  return S.svg(680, Math.max(yL + ins.length * lh, y) + 4, s);
};
if (require.main === module) process.stdout.write(module.exports());
