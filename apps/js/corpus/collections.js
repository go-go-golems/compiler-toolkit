'use strict';
// collections.js — Map and Set (CTK-JS-011 design-doc/01 §4.3): SameValueZero keys of every kind, objects by identity
// (their identity hash in fast and dictionary mode), growth and deletion, iteration while the table changes (entries
// added are visited, deleted ones are not, clear ends it), forEach, the iterators, V8's messages, and util.inspect's
// formatMap, formatSet and formatIterator
const m = new Map();
const k1 = {};
const k2 = function () {};
m.set('a', 1).set(2, 'two').set(k1, 'obj').set(k2, 'fn').set(NaN, 'nan').set(-0, 'zero').set(null, 'null').set(undefined, 'u').set(true, 't').set(1.5, 'f');
console.log(m.size, m.get('a'), m.get(2), m.get(k1), m.get(k2), m.get(NaN), m.get(0), m.get(-0), m.get(null), m.get(undefined), m.get(true), m.get(1.5), m.get({}), m.has('a'), m.has('b'));
console.log([...m.keys()].length, [...m.values()].join(','), m.delete('a'), m.delete('a'), m.size);
const s = new Set([1, 2, 2, 3, 'x', 'x', k1, k1]);
console.log(s.size, s.has(2), s.has('x'), s.has(k1), s.has(4), [...s].length, s.delete(2), [...s.values()].join(','));
const big = new Map();
for (let i = 0; i < 1000; i++) big.set('k' + i, i);
for (let i = 0; i < 1000; i += 2) big.delete('k' + i);
let sum = 0;
for (const [k, v] of big) sum += v;
console.log(big.size, sum, big.get('k999'), big.get('k998'));
// iteration while mutating: entries added are visited, deleted ones are not
const it = new Map([[1, 'a'], [2, 'b'], [3, 'c']]);
const seen = [];
for (const [k] of it) {
  seen.push(k);
  if (k === 1) { it.delete(2); it.set(4, 'd'); }
  if (k === 4) for (let i = 10; i < 30; i++) it.set(i, i);
  if (k === 15) it.clear();
}
console.log(seen.join(','));
const so = new Set();
const order = [];
so.add(1); so.add(2); so.add(3);
so.forEach(function (v, v2, set) { order.push(v + ':' + v2 + ':' + (set === so) + ':' + (this === undefined ? 'u' : this.t)); if (v === 1) so.add(9); }, { t: 'this' });
console.log(order.join(' '));
const mi = m.entries();
console.log(Object.prototype.toString.call(mi), typeof mi.next, mi[Symbol.iterator]() === mi, mi.next().value.length, Object.prototype.toString.call(m), Object.prototype.toString.call(s));
console.log(Map.prototype[Symbol.iterator] === Map.prototype.entries, Set.prototype.keys === Set.prototype.values, Map.name, Set.length, Map.prototype.set.length);
for (const f of [() => Map(), () => new Map(5), () => new Map([1]), () => Map.prototype.get.call({}, 1), () => new Map().forEach(1), () => new Set(5), () => Set.prototype.add.call([], 1), () => new Map().entries().next.call({}), () => Object.getOwnPropertyDescriptor(Map.prototype, 'size').get.call(1)]) {
  try { console.log(f()); } catch (e) { console.log(e.name + ': ' + e.message); }
}
const ws = new Set();
for (let i = 0; i < 50; i++) { ws.add(i); ws.delete(i - 1); }
console.log(ws.size, [...ws].join(','));
const sm = new Map([['x', 1]]);
sm.clear();
console.log(sm.size, sm.get('x'), [...sm].length);
const keyobjs = [];
const om = new Map();
for (let i = 0; i < 100; i++) { const o = { i }; keyobjs.push(o); om.set(o, i); }
let ok = true;
for (let i = 0; i < 100; i++) if (om.get(keyobjs[i]) !== i) ok = false;
const dict = { a: 1 };
delete dict.a;
om.set(dict, 'dict');
dict.b = 2;
for (let i = 0; i < 20; i++) dict['p' + i] = i;
const grown = {};
om.set(grown, 'grown');
for (let i = 0; i < 20; i++) grown['q' + i] = i;
console.log(ok, om.get(dict), om.get(grown), grown.q19, dict.p19, Object.keys(grown).length);
{
  const m = new Map();
  m.set('a', 1).set({ x: 1 }, [1, 2]).set(3, new Set([1]));
  console.log(m);
  console.log(new Set(['a', { b: 2 }]));
  console.log(new Map(), new Set());
  const it = m.entries();
  it.next();
  const s12 = new Set();
  s12.add(1).add(2);
  console.log(it, m.keys(), m.values(), s12.entries(), new Set([5]).values());
  const big = new Map();
  for (let i = 0; i < 8; i++) big.set('key' + i, { v: i, w: 'x'.repeat(i) });
  console.log(big);
  const s = new Set();
  for (let i = 0; i < 120; i++) s.add(i);
  console.log(s);
  const mm = new Map();
  mm.set(1, 2);
  mm.extra = 'e';
  const nested = new Map();
  nested.set(1, 2);
  console.log(mm, { nested: { deeper: { m: nested, s: new Set() } } });
  console.log(JSON, [][Symbol.iterator](), 'ab'[Symbol.iterator](), /a/[Symbol.matchAll]('a'), Object(Symbol('q')));
  const o = { a: 1 };
  o[Symbol.toStringTag] = 'T';
  const pp = {};
  Object.defineProperty(pp, Symbol.toStringTag, { value: 'P' });
  const p = Object.create(pp);
  p.x = 1;
  const np = Object.create(null);
  Object.defineProperty(np, Symbol.toStringTag, { value: 'N' });
  console.log(Object.prototype.toString.call(o), p, np);
  function K() {}
  Object.defineProperty(K.prototype, Symbol.toStringTag, { get() { return 'KT'; } });
  const inner = new Map();
  inner.set(1, { a: [1, { b: 2 }] });
  console.log(new K(), [inner]);
  const done = new Set([1]).values();
  done.next();
  done.next();
  console.log(done);
  const bm = new Map();
  for (let i = 0; i < 105; i++) bm.set(i, i);
  const bi = bm.entries();
  console.log(bi);
}
