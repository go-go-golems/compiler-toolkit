// Figure 5.3: the lines of memory that one group touches.
const S = require('../_svg.js');
module.exports = () => {
  let s = ''; [['neighbouring numbers: 1 line', (t) => [0, t], 14], ['one row apart: 16 lines', (t) => [t, 0], 354]].forEach(([title, at, X], q) => { s += S.text(X, 16, title, 'b'); const used = new Set(); for (let t = 0; t < 16; t++) used.add(at(t)[0]);
    for (let l = 0; l < 16; l++) for (let c = 0; c < 16; c++) { const hit = q ? c === 0 : l === 0; s += `<rect x="${X + 60 + c * 15}" y="${28 + l * 11}" width="14" height="10" class="${hit ? 'f-acc' : used.has(l) ? 'f-fill2' : 'f-fill'}"/>`; }
    for (let t = 0; t < 16; t++) { const [l, c] = at(t); if (q) s += S.line(X + 30, 33 + t * 11, X + 58, 33 + l * 11, 'mut', 0.7) + `<circle cx="${X + 28}" cy="${33 + t * 11}" r="3" class="f-ink"/>`; else s += S.line(X + 28 , 52 + t * 8, X + 60 + c * 15 + 7, 39, 'mut', 0.5) + `<circle cx="${X + 28}" cy="${52 + t * 8}" r="3" class="f-ink"/>`; }
    s += S.text(X, 212, q ? '' : '16 threads', 'mut', 'start', 'font-size="9.5"'); });
  s += S.text(14, 226, 'each row is a line of 16 numbers; red: used; grey: fetched and not used', 'mut'); return S.svg(680, 234, s);
};
