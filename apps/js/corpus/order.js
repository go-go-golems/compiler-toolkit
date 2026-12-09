'use strict';
// order.js — the order of observable operations (CTK-JS-004 design-doc/01 §7.3): getters that log their reads, read by
// Object.assign, Object.keys/values/entries, Array.prototype.map/concat/join/indexOf/sort, for-in and spread
const log = [];
function logged(name, keys) {
  const o = {};
  for (const k of keys) Object.defineProperty(o, k, { get() { log.push(name + '.' + k); return k; }, enumerable: true, configurable: true });
  return o;
}
function flush(label) { console.log(label, log.join(' ')); log.length = 0; }
Object.assign({}, logged('a', ['x', 'y']), logged('b', ['2', '1', 'z']));
flush('assign');
Object.values(logged('v', ['p', '10', 'q', '3']));
flush('values');
console.log(Object.keys({ b: 1, 10: 1, a: 1, 2: 1, [-1]: 1, '01': 1 }).join(','));
const arrayLike = { length: 3, get 0() { log.push('get0'); return 'a'; }, get 1() { log.push('get1'); return 'b'; }, get 2() { log.push('get2'); return 'c'; } };
console.log(Array.prototype.map.call(arrayLike, (x, i) => { log.push('cb' + i); return x + i; }).join(''));
flush('map');
console.log(Array.prototype.join.call(arrayLike, '-'));
flush('join');
console.log([1, 2].concat([3, , 5], 6, [[7]]).length);
const order = [];
const sorted = [5, 1, 4, 2, 3].sort((a, b) => { order.push(a + '' + b); return a - b; });
console.log(sorted.join(''), order.length > 0);
const stable = [{ k: 1, v: 'a' }, { k: 0, v: 'b' }, { k: 1, v: 'c' }, { k: 0, v: 'd' }].sort((x, y) => x.k - y.k);
console.log(stable.map(e => e.v).join(''));
function Base() { this.own = 1; }
Base.prototype.inherited = 2;
const child = new Base();
child[3] = 'three';
child.later = 4;
const seen = [];
for (const k in child) seen.push(k);
console.log(seen.join(','));
const spread = { ...logged('s', ['m', 'n']), extra: 1 };
flush('spread');
console.log(Object.keys(spread).join(','));
const entries = Object.entries({ x: 1, y: [2] });
console.log(entries.length, entries[1][0], entries[1][1][0]);
const { m, ...rest } = { m: 1, n: 2, o: 3 };
console.log(m, Object.keys(rest).join(','));
console.log([3, 1, 2].indexOf(2), [NaN].includes(NaN), [NaN].indexOf(NaN), [1, 2, 3].lastIndexOf(3, -2));
console.log([1, [2, [3, [4]]]].flat(Infinity).join(','), [1, 2].flatMap(x => [x, x * 10]).join(','));
const arr = [1, 2, 3, 4, 5];
console.log(arr.splice(1, 2, 'a', 'b', 'c').join(','), arr.join(','), arr.slice(-2).join(','), arr.reverse().join(','));
console.log([1, 2, 3].reduce((a, b) => a + b), [[1], [2]].reduceRight((a, b) => a.concat(b)).join(','));
console.log([1, 2, 3].findLast(x => x < 3), [1, 2, 3].findLastIndex(x => x > 5), [0, 1].at(-1), [0, 0, 0].fill(7, 1).join(','));
const bound = function (a, b) { return this.base + a + b; }.bind({ base: 100 }, 10);
console.log(bound(1), bound.name, bound.length);
