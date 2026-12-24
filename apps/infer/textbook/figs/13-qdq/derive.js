// Walkthrough 13.1: the kernel of a quantized convolution, derived step by step by the functions of lib/qdq.js.
const S = require('../_svg.js'), B = require('book:lib/block'), F = require('book:lib/fuse'), X = require('book:lib/qdq'), N = require('book:lib/notation'), I = require('book:lib/ir4');
// the second kernel of the block, as a chain of its own operations
const NAMES = { v0: 'a' };
module.exports = () => {
  const fn = X.lower(B.block([0, 1, 3], { C: 8, H: 16 })), all = F.kernelsOf(fn), conv = all.find((k) => k.heavy), own = [];
  // from the convolution backwards to its inputs, forwards to its quantize
  for (const a of conv.of[0].args) own.push(all.find((k) => k.out === a)); own.push(conv); for (let k = conv; !k.out.is('quantize');) { k = all.find((q) => F.readsOf(q, k.out).length); own.push(k); }
  const names = new Map(), call = (b, k) => { const v = k.value[b]; if (!names.has(v)) { const kind = v.is('weight') ? { quantize: 0 } : 0; names.set(v, null); } return v; };
  const label = new Map(), [da, dw] = own, q = own.at(-1); label.set(da.out.arg(0), 'a'); label.set(da.out.arg(1), 's'); label.set(dw.out.arg(0), 'w'); label.set(dw.out.arg(1), 't'); label.set(own[3].out.arg(1), 'b'); label.set(q.out.arg(1), 'u'); label.set(q.out, 'y'); label.set(da.out, 'a1'); label.set(dw.out, 'w1'); label.set(conv.out, 'r1'); own.slice(3, -1).forEach((k, i) => label.set(k.out, `r${i + 2}`));
  const text = (k) => { const d = F.mapReads(k.d, (e) => ({ ...e, buf: label.get(k.value[e.buf]) ?? 'm' })); return N.print({ ...d, out: label.get(k.out) }); };
  const copied = X.copyInto(Object.assign([...own], { result: q.out, params: fn.params, types: fn.types }), (v) => v.is('dequantize')), merged = F.fuse(Object.assign([...copied], { result: q.out }), F.POLICY.once), pulled = { ...merged[0], d: X.pull(merged[0].d) }, done = X.combine(pulled);
  const short = new Map(Object.entries(done.value).filter(([b, v]) => !label.has(v)).map(([, v], i) => [v, 'mo'[i]])); for (const [v, n] of short) label.set(v, n);
  const steps = [[own.map(text), 'The operations around one convolution, as kernels. a and w are whole numbers of 8 bits; s, t and u are the scales. All results in between are real numbers.'], [copied.map(text), 'Both dequantize are copied into their reader. The convolution now reads whole numbers and multiplies each by its scale.'], [merged.map(text), 'The usual fusion makes one kernel of the rest. Its result is written with 8 bits.'], [[text(pulled)], 's and t[d] do not depend on c, i, j. They leave the sum. What is left inside are products of whole numbers.'], [[text(done)], `Constants into tables: m[d] = s · t[d] / u, and o[d] = b[d] / u. After relu there is no need for a lower limit.`]];
  const wrap = (t) => { const out = []; let line = ''; for (const w of t.split(' ')) { if ((line + ' ' + w).length > 88) { out.push(line); line = '      ' + w; } else line = line ? line + ' ' + w : w; } out.push(line); return out; };
  const frames = steps.map(([lines, caption]) => { let y = 22, s = ''; for (const l of lines) { const w = wrap(l), h = 14 + w.length * 17; s += S.rect(8, y - 16, 664, h, /sum/.test(l) ? 'f-sel' : 'f-paper'); w.forEach((t, i) => { s += `<text x="18" y="${y + 3 + i * 17}" ${S.mono} font-size="12" xml:space="preserve">${S.esc(t)}</text>`; }); y += h + 6; } return { svg: S.svg(680, 270, s), caption }; });
  return { title: 'From real numbers to whole numbers', frames };
};
