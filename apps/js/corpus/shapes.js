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
