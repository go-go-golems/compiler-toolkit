// figs/02.js: the static figures and printed traces of Chapter 2.
const nd = { deref: false };
const cell = (x, y, name, val, cls = 'ink') => V.code(x - 6, y + 4, name, 'b', { a: 'end', size: 13 }) + V.rect(x, y - 12, 46, 24, `f-paper ${cls}`) + (val ? V.code(x + 23, y + 4, val, '', { a: 'middle' }) : '');
module.exports = {
  replace: () => {
    const t = L.parseTerm('f(X, g(X, Y))').term, [X] = L.varsOf(t), A = V.termTree(t, L, { x: 40, y: 50, marks: new Map([[X, 1]]) }), tr = []; L.unify(X, L.parseTerm('h(a)').term, tr); const r = L.copy(t); L.undo(tr, 0); const B = V.termTree(r, L, { x: 330, y: 50 });
    return V.svg(196, V.label(40, 20, 'a term') + A.svg + V.label(330, 20, 'its instance under X = h(a)') + B.svg + V.line(210, 90, 300, 90, 'acc', { arrow: 'ara', sw: 1.6 }) + V.text(255, 80, 'X = h(a)', 'acc b', { a: 'middle', size: 12 }) + V.text(520, 76, 'Both places that held X') + V.text(520, 92, 'now hold h(a). Y is not') + V.text(520, 108, 'mentioned, so it stays.'));
  },
  chain: () => {
    let o = V.label(24, 20, 'before') + V.label(250, 20, 'X and Y made equal') + V.label(470, 20, 'then X made equal to b');
    const term = (x) => V.rect(x, 34, 104, 24, 'f-paper ink') + V.code(x + 13, 50, 'p', 'b', { a: 'middle' }) + [0, 1, 2].map((i) => V.line(x + 26 + i * 26, 34, x + 26 + i * 26, 58, 'ink') + V.code(x + 39 + i * 26, 50, '•', '', { a: 'middle' }) + V.line(x + 39 + i * 26, 54, [x + 42, x + 116, x + 54][i], 100, 'mut', { arrow: 'arm' })).join('');
    o += term(40) + cell(66, 114, 'X', '') + cell(146, 114, 'Y', '') + V.text(66, 146, 'empty', 'mut') + V.text(146, 146, 'empty', 'mut');
    o += term(262) + cell(288, 114, 'X', '') + cell(368, 114, 'Y', '•') + V.path('M391,120 v24 H311 v-14', 'acc', { sw: 1.6, arrow: 'ara' });
    o += term(482) + cell(508, 114, 'X', '•') + cell(588, 114, 'Y', '•') + V.path('M611,120 v24 H544 v-14', 'ink', { sw: 1.2, arrow: true }) + V.path('M531,120 v34', 'acc', { sw: 1.6, arrow: 'ara' }) + V.code(531, 172, 'b', 'acc b', { a: 'middle', size: 14 });
    return V.svg(204, o + V.text(24, 196, 'The term p(X, Y, X) itself never changes. Its arguments point to the variables’ cells.', 'mut'));
  },
  unifytrace: () => {
    const [a, b] = L.parseTerm("'='(f(X, g(X, Y)), f(b, g(Z, h(Z))))").term.args, trail = [], rows = []; let prev = 0; const text = [];
    const ok = L.unify(a, b, trail, { log: (pair, x, y, work, tr) => { if (text.length) text[text.length - 1].push(tr.length > prev ? `bind ${tr[tr.length - 1].name} to ${L.show(tr[tr.length - 1].ref, nd)}` : 'split'); prev = tr.length; text.push([`${L.show(pair[0], nd)} = ${L.show(pair[1], nd)}`, pair[0] !== x || pair[1] !== y ? `${L.show(x, nd)} = ${L.show(y, nd)}` : 'the same']); } });
    text[text.length - 1].push(`bind ${trail[trail.length - 1].name} to ${L.show(trail[trail.length - 1].ref, nd)}`);
    return ['step  pair                              after following bindings  action', ...text.map((r, i) => `${i + 1}     ${r[0].padEnd(34)}${r[1].padEnd(26)}${r[2]}`), '', `result: ${ok}, both terms are now ${L.show(a)}`].join('\n');
  },
};
