// figs/_svg.js — small helpers for figure generators: every coordinate is computed, rounded to 0.1, and colour
// comes only from the Kiln figure vocabulary (ink mut acc hair f-* dash dot lbl it b).
// (the harness has already made book:lib/… available)
const r = (x) => Math.round(x * 10) / 10;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const S = {
  r, esc,
  svg: (w, h, body) => `<svg viewBox="0 0 ${w} ${h}" font-size="11">\n<defs><marker id="ar" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-ink"/></marker><marker id="ara" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,1 L10,5 L0,9 z" class="f-acc"/></marker></defs>\n${body}</svg>`,
  rect: (x, y, w, h, cls = 'f-paper', extra = '') => `<rect x="${r(x)}" y="${r(y)}" width="${r(w)}" height="${r(h)}" class="${cls}"${/f-(paper|fill|fill2|sel)/.test(cls) && !/stroke/.test(extra) ? ' stroke="currentColor" stroke-width="0.8"' : ''}${extra ? ' ' + extra : ''}/>`,
  text: (x, y, s, cls = '', anchor = 'start', extra = '') => `<text x="${r(x)}" y="${r(y)}"${cls ? ` class="${cls}"` : ''}${anchor !== 'start' ? ` text-anchor="${anchor}"` : ''}${extra ? ' ' + extra : ''}>${esc(s)}</text>`,
  line: (x1, y1, x2, y2, cls = 'ink', w = 1, extra = '') => `<line x1="${r(x1)}" y1="${r(y1)}" x2="${r(x2)}" y2="${r(y2)}" class="${cls}" stroke-width="${w}"${extra ? ' ' + extra : ''}/>`,
  arrow: (x1, y1, x2, y2, cls = 'ink', w = 1) => `<line x1="${r(x1)}" y1="${r(y1)}" x2="${r(x2)}" y2="${r(y2)}" class="${cls}" stroke-width="${w}" marker-end="url(#${/acc/.test(cls) ? 'ara' : 'ar'})"/>`,
  path: (d, cls = 'ink', w = 1, extra = 'fill="none"') => `<path d="${d}" class="${cls}" stroke-width="${w}" ${extra}/>`,
  mono: 'font-family="ui-monospace, Menlo, Consolas, monospace"',
};
module.exports = S;
