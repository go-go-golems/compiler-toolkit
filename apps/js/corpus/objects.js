function Point(x, y) {
  const p = {};
  p.x = x;
  p.y = y;
  return p;
}
function norm1(p) {
  return (p.x < 0 ? -p.x : p.x) + (p.y < 0 ? -p.y : p.y);
}
const pts = [];
for (let i = 0; i < 5; i++) pts.push(Point(i - 2, i * i));
let total = 0;
for (let i = 0; i < pts.length; i++) total += norm1(pts[i]);
const words = [];
words[0] = "milestone";
words[1] = "one";
console.log(total, pts.length, words.join(" "), "len:" + words[0].length, pts[4].y);
// a symbol-keyed property of an object that goes to dictionary mode: a delete of a property other than the last
// normalizes it, and the descriptors' keys, a symbol among them, move into the dictionary
const sk = Symbol('k');
const normalized = { a: 1, b: 2 };
normalized[sk] = 3;
delete normalized.a;
console.log(normalized[sk], Object.keys(normalized), Object.getOwnPropertySymbols(normalized).length);
