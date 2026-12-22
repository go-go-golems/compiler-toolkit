// Figure 4.2: a residual block with an arc from each definition to its uses.
const S = require('../_svg.js'), P = require('book:lib/pictures'), { readModel } = require('book:lib/onnx4'), E = require('book:lib/engine4');
module.exports = () => {
  const fn = E.importGraph(readModel(P.onnx()).graph), all = fn.values().filter((v) => !v.is('weight') && !v.is('ret')), from = all.findIndex((v) => v.is('norm')), vs = all.slice(from, from + 10), row = new Map(vs.map((v, i) => [v, i])), y = (i) => 26 + 22 * i; let s = '';
  vs.forEach((v, i) => { const a = v.args.filter((x) => !x.is?.('weight')).map((x) => x.ref); s += S.text(14, y(i), `${v.ref} = ${v.kind} ${a.join(', ')}${v.args.length > a.length ? ', weights' : ''}`, '', 'start', S.mono + ' font-size="11.5"'); const n = v.uses.length; s += S.text(258, y(i), i === vs.length - 1 ? '' : `${n} use${n > 1 ? 's' : ''}`, n > 1 ? 'acc b' : 'mut'); });
  for (const v of vs) for (const u of v.uses) if (row.has(u)) { const a = y(row.get(v)) - 4, b = y(row.get(u)) - 4, w = 20 + 17 * (row.get(u) - row.get(v)), two = v.uses.length > 1; s += S.path(`M310,${a} C${310 + w},${a} ${310 + w},${b} 314,${b}`, two ? 'acc' : 'mut', two ? 1.6 : 1.1) + S.arrow(318, b, 311, b, two ? 'acc' : 'ink', 0.8); }
  s += S.text(470, 60, 'Two uses: the relu after the first', 'acc') + S.text(470, 76, 'normalization is read by the next', 'acc') + S.text(470, 92, 'convolution and by the addition.', 'acc') + S.text(470, 118, 'Whatever replaces it has to', 'mut') + S.text(470, 134, 'serve both readers.', 'mut'); return S.svg(680, y(vs.length) - 10, s);
};
