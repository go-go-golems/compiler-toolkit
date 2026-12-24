// Figure 3.1: the digit network in the compiler's own form, with an arc from every definition to each of its uses.
const S = require('../_svg.js'), D = require('book:lib/digits'), { readModel } = require('book:lib/onnx'), { importGraph } = require('book:lib/engine3'), I = require('book:lib/ir');
module.exports = () => {
  const fn = importGraph(readModel(D.onnx()).graph), text = I.print(fn).split('\n'), y0 = 24, lh = 20; let s = '';
  const vals = [...fn.params, ...fn.values()], row = new Map(vals.map((v, i) => [v, i])), x = 300;
  text.slice(0, -1).forEach((t, i) => { const [l, ty] = i ? t.split(/ +: /) : [t]; s += S.text(i ? 28 : 14, y0 + lh * i, l.trim(), '', 'start', S.mono + ' font-size="11.5"'); if (ty) s += S.text(212, y0 + lh * i, ty, 'mut', 'start', S.mono + ' font-size="11.5"'); });
  s += S.text(14, y0 + lh * (text.length - 1), '}', '', 'start', S.mono + ' font-size="11.5"');
  let k = 0; const X = 350;
  for (const v of vals) for (const u of new Set(v.uses)) {
    const a = y0 + lh * row.get(v) - 4, b = y0 + lh * row.get(u) - 4, w = 26 + 15 * (row.get(u) - row.get(v)), wt = v.is('weight');
    s += S.path(`M${X},${S.r(a)} C${X + w},${S.r(a)} ${X + w},${S.r(b)} ${X + 4},${S.r(b)}`, wt ? 'mut dash' : 'acc', 1.1, 'fill="none"') + `<circle cx="${X}" cy="${S.r(a)}" r="2.6" class="${wt ? 'f-mut' : 'f-acc'}"/>` + S.path(`M${X + 10},${S.r(b - 3.6)} L${X + 2},${S.r(b)} L${X + 10},${S.r(b + 3.6)} z`, wt ? 'mut' : 'acc', 0.5, `class="${wt ? 'f-mut' : 'f-acc'}"`).replace(/class="[^"]*" stroke-width="0.5" class/, 'class'); k++;
  }
  const lx = 520; s += S.line(lx, 40, lx + 24, 40, 'acc', 1.4) + S.text(lx + 30, 44, 'a computed value') + S.line(lx, 60, lx + 24, 60, 'mut dash', 1.2) + S.text(lx + 30, 64, 'a weight', 'mut') + S.text(lx, 90, `${k} uses of ${vals.length - 1} values`, 'mut');
  return S.svg(680, y0 + lh * text.length - 6, s);
};
