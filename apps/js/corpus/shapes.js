// shapes.js — objects with the same properties added in different orders (in V8, different hidden classes), with
// properties added later or deleted, made by a constructor or by assignment, read at one site by several functions:
// what a later step's inline caches are measured on. Every object is built from {} or by `new`.
function xy(x, y) {
  const o = {};
  o.x = x;
  o.y = y;
  return o;
}
function yx(x, y) {
  const o = {};
  o.y = y;
  o.x = x;
  return o;
}
function xyz(x, y, z) {
  const o = xy(x, y);
  o.z = z;
  return o;
}
function Vec(x, y) {
  this.x = x;
  this.y = y;
}
Vec.prototype.dot = function (o) {
  return this.x * o.x + this.y * o.y;
};
function sumX(list) {
  let s = 0;
  for (let i = 0; i < list.length; i++) s += list[i].x;
  return s;
}
function keys(o) {
  let out = '';
  for (const k in o) out += k;
  return out;
}
const list = [];
for (let i = 0; i < 12; i++) {
  const kind = i % 4;
  if (kind === 0) list.push(xy(i, -i));
  else if (kind === 1) list.push(yx(i, -i));
  else if (kind === 2) list.push(xyz(i, -i, i * i));
  else list.push(new Vec(i, -i));
}
const shrunk = xyz(1, 2, 3);
delete shrunk.y;
const grown = yx(5, 6);
grown.w = 7;
grown.x = grown.x + 100;
console.log(sumX(list), keys(list[0]), keys(list[1]), keys(list[2]), keys(list[3]), keys(shrunk), keys(grown));
console.log(new Vec(3, 4).dot(list[1]), Vec.prototype.dot.call(xy(1, 1), yx(2, 3)), grown.x, shrunk.y, 'z' in shrunk);
// the inline caches' invalidation (CTK-JS-007): one site each, run in a loop while what it cached changes. A
// prototype's property written, deleted, shadowed by Object.prototype's, by an own property, and its prototype replaced
const probe = new Vec(1, 2);
Vec.prototype.tag = 'a';
let seen = '';
for (let i = 0; i < 9; i++) {
  if (i === 2) Vec.prototype.tag = 'b';
  if (i === 3) delete Vec.prototype.tag;
  if (i === 4) Object.prototype.tag = 'o';
  if (i === 5) probe.tag = 'own';
  if (i === 6) delete probe.tag;
  if (i === 7) Object.setPrototypeOf(Vec.prototype, { tag: 'p' });
  if (i === 8) Object.setPrototypeOf(Vec.prototype, Object.prototype);
  seen += probe.tag + ' ';
}
delete Object.prototype.tag;
// a dictionary-mode receiver (a delete normalized it): its own property changed, deleted and added again, and two
// such receivers at one site
const dict = { a: 1, b: 2 };
delete dict.a;
const dict2 = { c: 3, b: 4 };
delete dict2.c;
for (let i = 0; i < 6; i++) {
  if (i === 2) dict.b = 5;
  if (i === 3) delete dict.b;
  if (i === 4) dict.b = 7;
  seen += dict.b + ',' + dict2.b + ' ';
}
// a global written, deleted and defined again
globalThis.gv = 1;
for (let i = 0; i < 5; i++) {
  if (i === 1) globalThis.gv = 2;
  if (i === 2) delete globalThis.gv;
  if (i === 3) globalThis.gv = 3;
  seen += (typeof gv === 'undefined' ? 'none' : gv) + ' ';
}
console.log(seen);
// an addition cached, then a setter of the key on the prototype (the assignment calls it, the object gets nothing);
// stores into an object frozen after the site cached its field
const made = [];
for (let i = 0; i < 5; i++) {
  const o = new Vec(i, i);
  if (i === 3) Object.defineProperty(Vec.prototype, 'extra', { set: sumX, configurable: true });
  o.extra = i;
  made.push(o.extra);
}
delete Vec.prototype.extra;
const fz = xy(0, 0);
for (let i = 0; i < 5; i++) {
  if (i === 2) Object.freeze(fz);
  fz.x = i;
}
// elements: a hole read through Array.prototype, past the length, a store that adds and one into a hole
const holes = [1, , 3];
Array.prototype[1] = 'proto';
const grownArr = [0, 0];
grownArr[3] = 9;
let els = '';
for (let i = 0; i < 5; i++) {
  els += holes[i] + ' ';
  grownArr[i] = i * 2;
}
delete Array.prototype[1];
// `length` of a string, an array, an object with its own, a function; charCodeAt of a flat string, a cons string, past
// the end, and a callee that is not the built-in
let lens = 0;
const sized = ['abcd', [1, 2], { length: 9 }, xy];
for (let i = 0; i < 8; i++) lens += sized[i % 4].length;
let rope = '';
for (let i = 0; i < 20; i++) rope += 'ab';
let codes = 0;
for (let i = 0; i < 41; i++) codes += rope.charCodeAt(i) || 0;
const fake = { x: 2, y: 3, charCodeAt: Vec.prototype.dot };
console.log(made.join(' '), fz.x, els, grownArr.join(','), lens, codes, 'abc'.charCodeAt(5), fake.charCodeAt(fake));
// an inherited setter that defines its receiver's own property of the same name: the assignment runs it every time,
// though its first run made the transition a plain addition makes (CTK-JS-007, PR #59)
let setterCalls = 0;
const WithSetter = {};
Object.defineProperty(WithSetter, 'w', {
  set(v) {
    setterCalls++;
    Object.defineProperty(this, 'w', { value: v * 2, writable: true, enumerable: true, configurable: true });
  },
  configurable: true,
});
const viaSetter = [];
for (let i = 0; i < 5; i++) {
  const o = Object.create(WithSetter);
  o.w = i;
  viaSetter.push(o.w);
}
console.log(setterCalls, viaSetter.join(' '));
