// lib/loops0.js: the principle of lib/loops.js, for schedules that only order the loops.
const L = require('book:lib/lin'), N = require('book:lib/notation'), { flat, extents } = require('book:lib/loops'), { num, name } = L;
//#region simple
function simpleNest(text, shapes, order) {
  const d = N.parse(text), n = extents(d, shapes);
  const at = (buf, index) => flat(index, shapes[buf]);
  const load = (buf, index) => ({ op: 'load', buf, at: at(buf, index) });
  // a[i,k] → a[64*i + k], if a has 64 columns
  const value = (e) => N.map(e, (x) =>
    (x.op === 'read' ? load(x.buf, x.index) : null));
  const y = d.vars.map(name), over = d.sum ? d.sum.over : [];

  // one loop per name; inside all of them, the statement
  const loops = (names, inner) => names.reduceRight((body, v) =>
    [{ s: 'for', v, lo: [num(0)], hi: [num(n[v])], step: 1, body }],
    [inner]);
  const store = (value) =>
    ({ s: 'store', buf: d.out, at: at(d.out, y), value });

  if (!over.length) return loops(order, store(value(d.value)));
  return [
    ...loops(d.vars, store({ op: 'num', v: 0 })),
    ...loops(order, store({ op: 'add', a: load(d.out, y),
      b: value(d.sum.x) })),
  ];
}
//#endregion
module.exports = { simpleNest };
