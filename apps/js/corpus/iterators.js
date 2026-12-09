'use strict';
// iterators.js — the iteration protocol (CTK-JS-011 design-doc/01 §4.2): for-of, spread, destructuring, Array.from
// over arrays, strings, arguments and user-defined iterables; IteratorClose on break and on a throw; an array's own
// @@iterator seen by spread and Array.from
function args() {
  return [...arguments];
}
function range(from, to) {
  const r = {};
  r[Symbol.iterator] = function () {
    let i = from;
    const iter = {};
    iter.next = () => (i <= to ? { value: i++, done: false } : { value: undefined, done: true });
    iter.return = () => {
      console.log('closed');
      return {};
    };
    return iter;
  };
  return r;
}
const it = range(1, 4);
console.log([...it], Array.from(it, x => x * 2), args(1, 2, 3), Array.from('ab'));
for (const x of it) {
  if (x > 2) break;
  console.log('x', x);
}
const [a, b] = it;
console.log(a, b, [...'a\u{1F600}b'], Math.max(...it));
const pairs = [];
pairs.push(['p', 1], ['q', 2]);
for (const [k, v] of pairs.entries()) console.log(k, v);
console.log(typeof [][Symbol.iterator], [][Symbol.iterator] === [].values, Object.prototype.toString.call([].values()));
// an array with its own @@iterator: spread and Array.from take the protocol, not the elements (a patch of
// Array.prototype[Symbol.iterator] would also reach the ign interpreter, which runs in node's own realm)
const patched = [1, 2, 3];
patched[Symbol.iterator] = function () {
  let done = false;
  const iter = {};
  iter.next = () => {
    if (done) return { value: undefined, done: true };
    done = true;
    return { value: 'patched', done: false };
  };
  return iter;
};
console.log([...patched], Array.from(patched), [...[1, 2, 3]]);
// (V8 names what is not iterable by its source text; the ign interpreter, which spreads in node's realm, by its own)
try {
  [...5];
} catch (e) {
  console.log(e.name, e.message.endsWith(' is not iterable'));
}
const counted = range(1, 10);
try {
  for (const x of counted) {
    if (x === 2) throw new Error('stop at ' + x);
  }
} catch (e) {
  console.log(e.message);
}
const strIter = 'hé'[Symbol.iterator]();
console.log(strIter.next(), strIter.next(), strIter.next(), Object.prototype.toString.call(strIter));
const arrIter = [7, 8].entries();
console.log(arrIter.next().value, [...arrIter], [...[5, 6].keys()], Array.from({ length: 3 }, (_, i) => i * i));
const bad = {};
bad[Symbol.iterator] = () => 1;
try { [...bad]; } catch (e) { console.log(e.name + ': ' + e.message); }
const notFn = {};
notFn[Symbol.iterator] = 5;
// (V8 names the iterable by its source text, `notFn is not iterable`, which compiled code does not have)
try { for (const x of notFn) console.log(x); } catch (e) { console.log(e.name); }
