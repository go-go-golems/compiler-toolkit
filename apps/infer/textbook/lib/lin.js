// lib/lin.js: index expressions as sums. { k: 5, t: { i: 24, j: 1 } } is 24*i + j + 5. What is not a sum of multiples (i/4, i%4)
// is an atom with a name of its own, looked up in ATOMS.
const ATOMS = new Map();
//#region lin
const lin = (k, t = {}) => ({ k, t });
const plus = (a, b, times = 1) => {
  const t = { ...a.t };
  for (const [v, c] of Object.entries(b.t)) {
    t[v] = (t[v] || 0) + times * c;
    if (t[v] === 0) delete t[v];       // 4*i - 4*i
  }
  return lin(a.k + times * b.k, t);
};
const times = (a, c) => plus(lin(0), a, c);
//#endregion
const num = (n) => lin(n), name = (v) => lin(0, { [v]: 1 }), isConst = (a) => Object.keys(a.t).length === 0;
function atom(op, x, n) {
  if (n === 1) return op === 'div' ? x : num(0); if (isConst(x)) return num(op === 'div' ? Math.floor(x.k / n) : x.k - n * Math.floor(x.k / n));
  const key = `${op === 'div' ? '' : ''}(${text(x)})${op === 'div' ? '/' : '%'}${n}`; ATOMS.set(key, { op, x, n }); return name(key);
}
const vars = (a, out = new Set()) => { for (const v of Object.keys(a.t)) if (ATOMS.has(v)) vars(ATOMS.get(v).x, out); else out.add(v); return out; };
//#region range
// the smallest and the largest value, given those of the variables
function range(a, env) {
  let lo = a.k, hi = a.k;
  for (const [v, c] of Object.entries(a.t)) {
    const [p, q] = env[v] ?? atomRange(v, env);
    lo += c * (c > 0 ? p : q);
    hi += c * (c > 0 ? q : p);
  }
  return [lo, hi];
}
//#endregion
function atomRange(key, env) { const q = ATOMS.get(key); if (!q) return [-Infinity, Infinity]; const [a, b] = range(q.x, env), n = q.n; if (q.op === 'div') return [Math.floor(a / n), Math.floor(b / n)]; return Math.floor(a / n) === Math.floor(b / n) ? [a - n * Math.floor(a / n), b - n * Math.floor(b / n)] : [0, n - 1]; }
// replace variables; divisions are made again, and are resolved when the range of what is left over allows it
function subst(a, sub, env = null) {
  let r = lin(a.k); for (const [v, c] of Object.entries(a.t)) { if (sub[v]) r = plus(r, sub[v], c); else if (ATOMS.has(v)) { const q = ATOMS.get(v); r = plus(r, divide(q.op, subst(q.x, sub, env), q.n, env), c); } else r = plus(r, name(v), c); } return r;
}
// (4*i + j)/4 is i, and (4*i + j)%4 is j, if j lies between 0 and 3
// A loop over tiles only takes multiples of its step; env.$step says so, and then (jj + j)/16 is jj/16 with no remainder. The
// fraction disappears when the position is multiplied by the size of a tile.
function divide(op, x, n, env) {
  const whole = lin(Math.floor(x.k / n)), rest = lin(x.k - n * Math.floor(x.k / n)); for (const [v, c] of Object.entries(x.t)) { if (c % n === 0) whole.t[v] = c / n; else if (env?.$step?.[v] && c * env.$step[v] % n === 0) whole.t[v] = c / n; else rest.t[v] = c; }
  if (env) { const [lo, hi] = range(rest, env); if (lo >= 0 && hi < n) return op === 'div' ? whole : rest; } for (const v of Object.keys(whole.t)) if (!Number.isInteger(whole.t[v])) { rest.t[v] = whole.t[v] * n; delete whole.t[v]; } return op === 'div' ? plus(whole, atom('div', rest, n)) : atom('mod', rest, n);
}
const order = (v) => (ATOMS.has(v) ? 1 : 0);
function text(a, spell = (v) => v) {
  const parts = Object.entries(a.t).sort((p, q) => Math.abs(q[1]) - Math.abs(p[1]) || order(p[0]) - order(q[0])); let s = ''; const sorted = [...parts.filter((p) => p[1] > 0), ...parts.filter((p) => p[1] < 0)]; const put = (c, t) => { s += s ? (c < 0 ? ' - ' : ' + ') + t : (c < 0 ? '-' : '') + t; };
  if (a.k > 0 && sorted.length && sorted[0][1] < 0) { put(1, String(a.k)); for (const [v, c] of sorted) put(c, Math.abs(c) === 1 ? spell(v) : `${Math.abs(c)}*${spell(v)}`); return s; }
  for (const [v, c] of sorted) put(c, Math.abs(c) === 1 ? spell(v) : `${Math.abs(c)}*${spell(v)}`); if (a.k || !s) put(a.k, String(Math.abs(a.k))); return s;
}
module.exports = { lin, plus, times, num, name, isConst, vars, range, subst, divide, text, ATOMS };
