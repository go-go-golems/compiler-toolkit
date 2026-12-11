// virtual.js — new objects that do not escape (CTK-JS-017 D7): made virtual in the hot loops, and every way one can
// escape, be observed or be made real again at a bailout

function Vec(x, y) {
  this.x = x;
  this.y = y;
}
function pair(a, b) {
  return { a: a, b: b };
}
function len2(v) {
  return v.x * v.x + v.y * v.y;
}

// virtual: a constructor's object and a literal, read back
function sumVec(n) {
  let s = 0;
  for (let i = 0; i < n; i++) {
    const v = new Vec(i & 7, i & 3);
    const p = pair(i, v.x);
    s += len2(v) + p.a - p.b;
  }
  return s;
}

// a field that changes in a loop, and one set on one path only (the same keys on both)
function counter(n) {
  const c = { odd: 0, even: 0 };
  for (let i = 0; i < n; i++) {
    if (i & 1) c.odd += i;
    else c.even += 1;
  }
  return c.odd * 2 + c.even;
}

// different keys where paths join: stays real
function shapes(n) {
  let s = 0;
  for (let i = 0; i < n; i++) {
    const o = {};
    if (i % 3 === 0) o.a = i;
    else o.b = i;
    s += o.a === undefined ? o.b : o.a;
  }
  return s;
}

// escapes: a call it is passed to, a store into another object, a comparison, a method from its prototype
const kept = [];
function keep(o) {
  if (kept.length < 3) kept.push(o);
  return 1;
}
Vec.prototype.dot = function (w) {
  return this.x * w.x + this.y * w.y;
};
function escapes(n) {
  let s = 0;
  const box = { last: null };
  for (let i = 0; i < n; i++) {
    const v = new Vec(i, 1);
    const w = new Vec(1, i);
    s += keep(v) + v.dot(w);
    box.last = w;
    if (w === box.last) s += 1;
  }
  return s + box.last.y;
}

// a bailout with a virtual object live: the product becomes a double, after which the object (made real at the
// bailout) is read in the generic region
function scaled(v, k) {
  return v * k;
}
function live(n, k) {
  let s = 0;
  let last = '';
  for (let i = 0; i < n; i++) {
    const o = { first: i, second: i + 1, third: 'x' };
    const t = scaled(o.second, k);
    s += t + o.first;
    last = o.third + o.second;
  }
  return s + ' ' + last;
}

// an exception thrown by an inlined callee while an object is virtual
function check(x) {
  if (x > 1000) throw new RangeError('too big: ' + x);
  return x;
}
function guarded(n, top) {
  let s = 0;
  for (let i = 0; i < n; i++) {
    const o = { v: i * top };
    s += check(o.v);
  }
  return s;
}
function tryGuarded(n, top) {
  try {
    return guarded(n, top);
  } catch (e) {
    return e.message;
  }
}

// additions the prototype chain changes: an accessor on Object.prototype, then one on a constructor's prototype
function Rec(a) {
  this.a = a;
  this.q = a + 1;
}
function addQ(n) {
  let s = 0;
  for (let i = 0; i < n; i++) {
    const o = {};
    o.q = i;
    o.r = 2;
    s += o.r + (o.q === undefined ? 100 : o.q);
  }
  return s;
}
function recs(n) {
  let s = 0;
  for (let i = 0; i < n; i++) {
    const r = new Rec(i);
    s += r.a + r.q;
  }
  return s;
}

const out = [];
for (let round = 0; round < 3; round++) {
  out.push(sumVec(2000), counter(3000), shapes(300), escapes(500), live(400, 3), tryGuarded(50, 2), addQ(200), recs(200));
}
console.log(out.join(' '));
console.log(live(10, 0.5), live(3, 3));
console.log(tryGuarded(50, 30), kept.length, kept[0].x, kept[2].y);
let set = 0;
Object.defineProperty(Object.prototype, 'q', { set(v) { set += v; }, get() { return undefined; }, configurable: true });
console.log(addQ(10), set);
delete Object.prototype.q;
Object.defineProperty(Rec.prototype, 'q', { set(v) { set += 2 * v; }, get() { return 7; } });
console.log(recs(10), addQ(10), set);
