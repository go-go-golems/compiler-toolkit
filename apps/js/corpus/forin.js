// forin.js — for-in: an object's own enumerable keys, then its prototype's; a key deleted during the loop is skipped,
// one added during it is not visited; for-in over null or undefined runs nothing; over a string, its indices.
function entries(o) {
  let out = '';
  for (const k in o) out += k + '=' + o[k] + ' ';
  return out;
}
function deleting(o) {
  let out = '';
  for (const k in o) {
    out += k;
    delete o.b;
    o.z = 9;
  }
  return out;
}
function count(o) {
  let n = 0;
  for (const k in o) n++;
  return n;
}
const base = {};
base.inherited = 1;
const derived = Object.create(base);
derived.own = 2;
derived.other = 3;
const abc = {};
abc.a = 1;
abc.b = 2;
abc.c = 3;
console.log(entries(derived), deleting(abc), count(abc), count(null), count(undefined), entries('hi'));

// A hidden middle property shadows tail.x. The last holder still contributes
// its enumerable index and name, even when it is itself the receiver.
const tail = Object.create(null);
tail.x = 1;
tail[3] = 2;
Object.defineProperty(tail, 'secret', {value: 3});
tail.visible = 4;
const middle = Object.create(tail);
Object.defineProperty(middle, 'x', {value: 5});
const leaf = Object.create(middle);
leaf.own = 6;
console.log(entries(leaf) + '| ' + entries(tail) + '|');
