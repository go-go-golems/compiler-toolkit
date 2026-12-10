// elementkinds.js — elements kinds (CTK-JS-015 design-doc/01 §4, §7.2): every transition (Smi to double to tagged,
// packed to holey, to dictionary), holes, NaN and -0 stored and searched for, each Array.prototype method on each kind,
// length set down and up, delete, holes read through the prototype, literals of each kind, new Array(n).
function show(a) {
  const parts = [];
  for (let i = 0; i < a.length; i++) parts.push(i in a ? String(Object.is(a[i], -0) ? '-0' : a[i]) : '_');
  return `[${parts.join(' ')}]`;
}
function fill(a, n, f) {
  for (let i = 0; i < n; i++) a[i] = f(i);
  return a;
}
function sum(a) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i];
  return s;
}
function put(a, i, v) {
  a[i] = v;
}
// Smi, then double, then tagged
const t = fill([], 6, i => i * 2);
console.log(show(t), sum(t));
put(t, 2, 2.5);
console.log(show(t), sum(t));
put(t, 3, NaN);
put(t, 4, -0);
console.log(show(t), t.indexOf(NaN), t.includes(NaN), t.indexOf(0), t.includes(-0), Object.is(t[4], -0));
put(t, 5, 'five');
console.log(show(t), t.indexOf('five'), t.includes(NaN));
// holes
const h = [1, 2, 3];
put(h, 6, 7);
console.log(show(h), h.length, 4 in h, h[4]);
const hd = [1.5, 2.5];
put(hd, 4, 5.5);
delete hd[0];
console.log(show(hd), hd.indexOf(undefined), hd.includes(undefined), hd.findIndex(x => x === undefined));
// holes read through the prototype
Array.prototype[1] = 'proto';
const hp = [0.5, , 2.5];
console.log(hp[1], show(hp), hp.join('-'));
delete Array.prototype[1];
console.log(hp[1], hp.join('-'));
// literals of each kind and new Array(n)
const lits = [[1, 2, 3], [1.5, 2, 3], ['a', 1], [1, , 3], [0.5, , 1], [{}, , 'x'], new Array(4), new Array(2.5 > 2 ? 3 : 1)];
for (const l of lits) console.log(show(l), l.length);
const na = new Array(5);
fill(na, 5, i => i / 4);
console.log(show(na), sum(na));
// length down and up, then dictionary
const ln = fill([], 8, i => i + 0.25);
ln.length = 3;
console.log(show(ln));
ln.length = 6;
console.log(show(ln), ln.length);
put(ln, 5000, 1.5);
console.log(ln.length, ln[5000], ln[2], Object.keys(ln).length);
// methods on each kind
function methods(name, a) {
  const c = a.slice();
  const out = [];
  out.push(c.push(9.5, 'z'), c.pop(), c.shift(), c.unshift(-1), show(c));
  out.push(show(c.splice(1, 2, 0.125, 7)), show(c));
  out.push(show(c.slice(1, 3)), show(c.concat([1, 2.5], 'q')), show([...c].reverse()));
  out.push(show(c.map(x => (typeof x === 'number' ? x * 2 : x))), show(c.filter(x => typeof x === 'number')));
  out.push(c.indexOf(7), c.lastIndexOf(0.125), c.includes(-1), c.join('|'));
  out.push(show(c.slice().sort()), show(c.slice().sort((x, y) => (x < y ? -1 : x > y ? 1 : 0))));
  out.push(show(c.slice().fill(0.5, 1, 3)), show(Array.from(c)), show(Array.of(...c)), JSON.stringify(c));
  out.push(c.reduce((s, x) => s + (typeof x === 'number' ? x : 0), 0), c.some(x => x === 7), c.every(x => x !== null));
  console.log(name, out.join(' '));
}
methods('smi', [3, 1, 2, 5]);
methods('holey-smi', [3, , 2, 5]);
methods('double', [3.5, 1.25, 2, 5]);
methods('holey-double', [3.5, , 2.25, 5]);
methods('tagged', [3, 'b', 2, { k: 1 }]);
methods('holey-tagged', [3, , 'b', null]);
// a double array printed, and JSON round trips
const pj = JSON.parse('[1, 2.5, -0, 3]');
put(pj, 1, 4);
console.log(pj, JSON.stringify(pj), [0.1, 0.2, 0.30000000000000004]);
// for-in, Object.keys, spread, entries on a double array
const fk = [1.5, , 3.5];
const keys = [];
for (const k in fk) keys.push(k);
console.log(keys.join(), Object.keys(fk).join(), [...fk].length, JSON.stringify(Object.entries(fk)));
// a frozen double array, and an object with double elements
const fr = Object.freeze([1.5, 2.5]);
console.log(Object.isFrozen(fr), fr[0] + fr[1]);
const obj = {};
put(obj, 0, 0.5);
put(obj, 1, 1);
console.log(JSON.stringify(obj), obj[0] + obj[1]);
// a sieve of Smis and prefix sums of doubles (the arrays kernel's pattern)
const sieve = fill([], 50, () => 1);
for (let i = 2; i < 50; i++) if (sieve[i] === 1) for (let j = i * i; j < 50; j += i) put(sieve, j, 0);
const xs = fill([], 20, i => (i + 3) * 0.5);
for (let i = 1; i < xs.length; i++) xs[i] = xs[i] + xs[i - 1];
console.log(sum(sieve), xs[19], show(xs.slice(0, 4)));
