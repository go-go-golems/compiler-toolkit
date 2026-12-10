// fieldreps.js — double fields (CTK-JS-015 design-doc/01 §3, §7.2): a field whose first value is a number keeps a box
// it owns, written in place; a load copies it. A field that holds a Smi and then a double, in place; a Double field that
// becomes Tagged (a string, null, an object stored) after inline-cache entries were filled for it, and used after;
// aliasing (a value read before a store does not change with it); -0, NaN and Infinity; objects with double fields
// normalized, frozen, spread, assigned, printed; constructors whose first object has integer fields (nbody's case).
function P(x, y) {
  this.x = x;
  this.y = y;
}
function getX(p) {
  return p.x;
}
function setX(p, v) {
  p.x = v;
}
function addZ(p, v) {
  p.z = v;
}
function bump(p, d) {
  p.x += d;
  p.y -= d;
}
// the first object of P has integer fields, the next doubles
const ps = [new P(0, 0), new P(1.5, -2.25), new P(3, 4.5)];
for (let i = 0; i < 40; i++) bump(ps[i % 3], 0.125);
console.log(ps.map(p => `${p.x},${p.y}`).join(' '));

// a Smi, then a double, then a Smi again, in one field
const s = new P(1, 2);
setX(s, 2);
setX(s, 2.5);
setX(s, 7);
setX(s, 0.1 + 0.2);
console.log(getX(s), s.y);

// aliasing: a value read before a store keeps its value
const a = new P(1.25, 2.5);
const t = a.x;
a.x += 1;
const b = new P(0.5, 0.5);
b.y = a.x;
a.x = 9.75;
const held = [a.x, a.y];
a.y = -1.5;
console.log(t, a.x, b.y, held[0], held[1], a.y);
const c = new P(0.5, 0);
const d = new P(0.25, 0);
c.x = d.x;
d.x = 4.5;
console.log(c.x, d.x);

// -0, NaN, Infinity
const z = new P(-0, NaN);
console.log(Object.is(z.x, -0), Number.isNaN(z.y));
setX(z, Infinity);
z.y = -Infinity;
setX(z, -0);
console.log(Object.is(getX(z), -0), z.y, 1 / getX(z));

// generalization: Double to Tagged after the caches saw doubles; the old boxes stay valid values
const g = [new P(1.5, 1), new P(2.5, 2), new P(3.5, 3)];
let sum = 0;
for (let i = 0; i < 30; i++) {
  const p = g[i % 3];
  sum += getX(p);
  setX(p, getX(p) + 0.5);
  addZ(p, i * 0.25);
}
const before = g[1].x;
setX(g[0], 'str');
setX(g[2], null);
console.log(sum, before, getX(g[0]), getX(g[1]), getX(g[2]));
for (let i = 0; i < 9; i++) {
  const p = g[i % 3];
  if (typeof getX(p) === 'number') setX(p, getX(p) + 0.25);
  else setX(p, { v: i });
}
g[1].z = 'zz';
console.log(JSON.stringify(g), before);
// a transition made for numbers, then taken with an object
const q = new P(1.5, 2.5);
addZ(q, [1, 2]);
const r = new P(2.5, 3.5);
addZ(r, 0.75);
console.log(q.z, r.z, q.x + r.x);

// a prototype's double field, read through the prototype
function Base() {}
Base.prototype.scale = 1.5;
const k = new Base();
let acc = 0;
for (let i = 0; i < 10; i++) {
  acc += k.scale;
  Base.prototype.scale += 0.5;
}
const kept = k.scale;
Base.prototype.scale = 'big';
console.log(acc, kept, k.scale);

// literals, spread, Object.assign, normalization, freezing, printing
const lit = { u: 1.5, v: 2, w: 'w' };
lit.u *= 3;
const sp = { ...lit };
sp.u += 1;
const as = Object.assign({}, lit, { v: 0.5 });
as.v -= 0.25;
console.log(lit.u, sp.u, as.v, lit.v);
const n = new P(5.5, 6.5);
delete n.x;
n.y += 1;
n.w = 7.25;
console.log(n.y, n.w, Object.keys(n).join());
const f = Object.freeze(new P(8.5, 9.5));
console.log(f.x + f.y, Object.isFrozen(f));
console.log(new P(1.5, -0.5), [new P(0.1, 2)], String(Object.entries(new P(2.5, 3))));
