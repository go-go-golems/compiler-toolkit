// figs/_strip.js: a network as rows of small boxes, in order; used by Chapters 4, 7, 11 and 13. style(v) gives { cls, note }.
const S = require('./_svg.js');
const NAME = { transpose: 'transp.', reshape: 'reshape' };
module.exports = function strip(values, { x = 14, y = 30, per = 13, w = 46, h = 22, gap = 4, lead = 40, style = () => ({}) } = {}) {
  let s = ''; const P = new Map(); values.forEach((v, i) => P.set(v, [x + (i % per) * (w + gap), y + Math.floor(i / per) * lead]));
  values.forEach((v, i) => { const [X, Y] = P.get(v), o = style(v, i); if (i && i % per) s += S.line(X - gap, Y + h / 2, X, Y + h / 2, 'mut'); s += S.rect(X, Y, w, h, o.cls || 'f-paper'); if (o.frame) s += `<rect x="${X}" y="${Y}" width="${w}" height="${h}" fill="none" class="acc" stroke-width="1.8"/>`; s += S.text(X + w / 2, Y + h / 2 + 3.5, o.label || NAME[v.kind] || v.kind, o.text || '', 'middle', 'font-size="9.5"'); if (o.note) s += S.text(X + w / 2, Y + h + 10, o.note, o.noteCls || 'mut', 'middle', 'font-size="8.5"'); });
  return { s, height: y + Math.ceil(values.length / per) * lead, at: P };
};
