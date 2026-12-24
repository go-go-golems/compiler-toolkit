// lib/notation.js: index notation. parse('y[i,j] = sum(k) a[i,k] * b[k,j]') gives a tree; describe() writes the text for an
// operation of the IR.
const L = require('book:lib/lin');
const TOKEN = /\s*(?:(\d+\.?\d*(?:e-?\d+)?)|([A-Za-z_]\w*'?)|([-+*\/%(),\[\]=:]))/y, UNARY = ['exp', 'sqrt', 'abs', 'floor', 'round', 'neg'], BINARY = ['max', 'min'];
function parse(source) {
  const toks = []; let p = 0; TOKEN.lastIndex = 0; while (TOKEN.lastIndex < source.length) { const from = TOKEN.lastIndex, m = TOKEN.exec(source); if (!m) { if (!source.slice(from).trim()) break; throw new Error(`cannot read "${source.slice(from).trim().slice(0, 12)}"`); } toks.push(m[1] !== undefined ? { n: +m[1] } : m[2] ? { id: m[2] } : { c: m[3] }); }
  const peek = (c) => toks[p]?.c === c, eat = (c) => { if (!peek(c)) throw new Error(`expected "${c}"${toks[p] ? ` before "${toks[p].id ?? toks[p].c ?? toks[p].n}"` : ' at the end'}`); p++; }, list = (f, end) => { const out = []; if (!peek(end)) do out.push(f()); while (peek(',') && ++p); eat(end); return out; };
  const ident = () => { const t = toks[p++]; if (!t?.id) throw new Error('expected a name'); return t.id; };
  // an index: sums of variables with whole factors, and division by a whole number
  const iAtom = () => { const t = toks[p++]; if (t?.n !== undefined) return L.num(t.n); if (t?.id) return L.name(t.id); if (t?.c === '(') { const x = iSum(); eat(')'); return x; } if (t?.c === '-') return L.times(iAtom(), -1); throw new Error('expected an index'); };
  const iMul = () => { let a = iAtom(); for (;;) { if (peek('*')) { p++; const b = iAtom(); if (L.isConst(a)) a = L.times(b, a.k); else if (L.isConst(b)) a = L.times(a, b.k); else throw new Error('an index may not multiply two variables'); } else if (peek('/') || peek('%')) { const op = toks[p++].c === '/' ? 'div' : 'mod', b = iAtom(); if (!L.isConst(b)) throw new Error('an index is divided by a number only'); a = L.divide(op, a, b.k, null); } else return a; } };
  const iSum = () => { let a = iMul(); while (peek('+') || peek('-')) { const s = toks[p++].c === '+' ? 1 : -1; a = L.plus(a, iMul(), s); } return a; };
  let sum = null;
  const atom = () => {
    const t = toks[p]; if (t?.n !== undefined) { p++; return { op: 'num', v: t.n }; } if (peek('-')) { p++; const a = atom(); return a.op === 'num' ? { op: 'num', v: -a.v } : { op: 'neg', a }; } if (peek('(')) { p++; const e = expr(); eat(')'); return e; } const id = ident();
    if (id === 'sum' && peek('(')) { p++; if (sum) throw new Error('one sum per kernel'); const range = {}, over = list(() => { const v = ident(); if (peek(':')) { p++; range[v] = toks[p++]?.n; if (!(range[v] > 0)) throw new Error(`how far does ${v} run?`); } return v; }, ')'); sum = { over, range, x: null }; sum.x = product(); return { op: 'sum' }; }
    if (UNARY.includes(id) && peek('(')) { p++; const a = expr(); eat(')'); return { op: id, a }; } if (BINARY.includes(id) && peek('(')) { p++; const [a, b] = list(expr, ')'); return { op: id, a, b }; } if (peek('[')) { p++; return { op: 'read', buf: id, index: list(iSum, ']') }; } throw new Error(`"${id}" needs an index: ${id}[…]`);
  };
  const product = () => { let a = atom(); while (peek('*') || peek('/')) { const op = toks[p++].c === '*' ? 'mul' : 'div'; a = { op, a, b: atom() }; } return a; };
  const expr = () => { let a = product(); while (peek('+') || peek('-')) { const op = toks[p++].c === '+' ? 'add' : 'sub'; a = { op, a, b: product() }; } return a; };
  const out = ident(); eat('['); const vars = list(ident, ']'); eat('='); const value = expr(); if (p < toks.length) throw new Error(`cannot read from "${toks[p].id ?? toks[p].c ?? toks[p].n}" on`);
  return { out, vars, sum, value };
}
const kids = (e) => [e.a, e.b].filter(Boolean), reads = (e, out = []) => { if (e.op === 'read') out.push(e); for (const k of kids(e)) reads(k, out); return out; };
const map = (e, f) => { const r = f(e); if (r) return r; const c = { ...e }; if (e.a) c.a = map(e.a, f); if (e.b) c.b = map(e.b, f); return c; };
const SIGN = { add: '+', sub: '-', mul: '*', div: '/' }, PREC = { add: 1, sub: 1, mul: 2, div: 2 };
function show(e, d, above = 0) { const s = SIGN[e.op]; if (e.op === 'num') return String(e.v); if (e.op === 'read') return `${e.buf}[${e.index.map((x) => L.text(x).replace(/ /g, '')).join(',')}]`; if (e.op === 'sum') { const t = `sum(${d.sum.over.map((v) => (d.sum.range?.[v] ? `${v}:${d.sum.range[v]}` : v)).join(',')}) ${show(d.sum.x, d, 2)}`; return above >= 1 ? `(${t})` : t; } if (s) { const p = PREC[e.op], t = `${show(e.a, d, p)} ${s} ${show(e.b, d, p + 1)}`; return p < above ? `(${t})` : t; } if (e.op === 'neg') return `-${show(e.a, d, 3)}`; return `${e.op}(${kids(e).map((k) => show(k, d)).join(', ')})`; }
const print = (d) => `${d.out}[${d.vars.join(',')}] = ${show(d.value, d)}`;
// the text for one operation: shapes of the arguments, shape of the result, attributes
const IDX = ['i', 'j', 'l', 'm'], V4 = ['n', 'c', 'p', 'q'];
//#region describe
function describe(kind, shapes, shape, attrs = {}) {
  const r = shape.length, I = r === 4 ? V4 : IDX.slice(0, r);
  // the index of an argument that may be repeated along some dimensions
  const at = (s) => s.map((n, d) =>
    (n === 1 ? '0' : I[r - s.length + d])).join(',');
  const y = `y[${I.join(',')}]`, [a, b] = shapes;
  switch (kind) {
    case 'relu': return `${y} = max(a[${at(a)}], 0)`;
    case 'exp': return `${y} = exp(a[${at(a)}])`;
    case 'add': return `${y} = a[${at(a)}] + b[${at(b)}]`;
    case 'sub': return `${y} = a[${at(a)}] - b[${at(b)}]`;
    case 'mul': return `${y} = a[${at(a)}] * b[${at(b)}]`;
    case 'div': return `${y} = a[${at(a)}] / b[${at(b)}]`;
    case 'transpose': {
      const from = attrs.perm.map((_, d) => I[attrs.perm.indexOf(d)]);
      return `${y} = a[${from.join(',')}]`;
    }
    case 'matmul': {
      const row = I.slice(0, -1).join(','), j = I[r - 1];
      return `${y} = sum(k) a[${row},k] * b[k,${j}]`;
    }
    case 'conv': {
      const { stride: s, pad } = attrs, m = s === 1 ? '' : `${s}*`;
      const row = `${m}p+i-${pad}`, col = `${m}q+j-${pad}`;
      return `y[n,d,p,q] = sum(c,i,j) `
        + `a[n,c,${row},${col}] * b[d,c,i,j]`;
    }
  }
  return null;                           // no loops for this one
}
//#endregion
// operations of later chapters add their own line here
const MORE = {};
const describeMore = (kind, shapes, shape, attrs) => { if (MORE[kind]) return MORE[kind](shapes, shape, attrs, (r) => (r === 4 ? V4 : IDX.slice(0, r))); const t = describe(kind, shapes, shape, attrs); if (t) return t.replace(/\+([ij])-0/g, '+$1'); if (kind === 'mean') { const all = shapes[0].map((_, d) => 'abcd'[d]), keep = all.filter((_, d) => !attrs.axes.includes(d)), n = attrs.axes.reduce((m, d) => m * shapes[0][d], 1); return `y[${keep.join(',')}] = sum(${attrs.axes.map((d) => all[d]).join(',')}) x[${all.join(',')}] * ${1 / n}`; } return null; };
module.exports = { MORE, parse, print, describe: describeMore, reads, map, show, kids };
