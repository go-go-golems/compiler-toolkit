'use strict';
// indexed.js — elements against their descriptors (PR #50's review): an assignment to an index the receiver lacks
// meets the prototype chain first (a setter there is called with the receiver, a read-only element there refuses);
// shrinking an array's length stops above its highest non-configurable element; a read-only length refuses new
// lengths and elements past it. Strict code: each refusal is a TypeError.
function attempt(f) {
  try {
    return f();
  } catch (e) {
    return e.name + ': ' + e.message;
  }
}
// Object.defineProperty's success (define comes with CTK-JS-006)
function define(o, k, desc) {
  try {
    Object.defineProperty(o, k, desc);
    return true;
  } catch (e) {
    return e.name;
  }
}
const describe = (o, k) => {
  const d = Object.getOwnPropertyDescriptor(o, k);
  return d === undefined ? 'none' : `${d.value} ${d.writable} ${d.enumerable} ${d.configurable}`;
};

// 1. inherited descriptors before a new own element
const seen = [];
const proto = {
  set 0(v) {
    seen.push(this === child, v);
  },
  get 0() {
    return 'inherited';
  },
};
const child = Object.create(proto);
child[0] = 7;
console.log(seen, Object.keys(child), child[0], Object.hasOwn(child, 0));
const fixed = Object.defineProperty({}, '1', { value: 'p', writable: false });
const heir = Object.create(fixed);
console.log(attempt(() => (heir[1] = 'mine')), heir[1], Object.hasOwn(heir, 1));
const open = Object.create(Object.defineProperty({}, '2', { value: 'q', writable: true }));
open[2] = 'own';
console.log(open[2], Object.hasOwn(open, 2), Object.getPrototypeOf(open)[2]);
const arr = [];
Object.setPrototypeOf(arr, Object.create(Array.prototype, { 3: { set(v) { seen.push('array', v); }, get() { return 'g'; } } }));
arr[3] = 'x';
console.log(arr.length, seen, Object.keys(arr));

// 2. a shorter length stops above a non-configurable element
const a = [1, 2, 3, 4, 5];
Object.defineProperty(a, '2', { value: 3, configurable: false });
console.log(attempt(() => (a.length = 0)), a.length, a, describe(a, 'length'));
const b = [1, 2, 3];
Object.defineProperty(b, '0', { value: 'k', configurable: false });
console.log(define(b, 'length', { value: 0 }), b.length, b, attempt(() => b.splice(0)));
const c = [1, 2, 3];
Object.defineProperty(c, '1', { value: 2, configurable: false });
console.log(define(c, 'length', { value: 0, writable: false }), c, describe(c, 'length'));

// 3. a read-only length
const d = [1, 2];
Object.defineProperty(d, 'length', { writable: false });
console.log(describe(d, 'length'), Object.isFrozen(d), Object.isSealed(d));
console.log(attempt(() => (d.length = 5)), attempt(() => (d.length = 0)), attempt(() => (d.length = 2)), d.length, d);
console.log(attempt(() => (d[5] = 1)), attempt(() => d.push(3)), d, d.length);
console.log(attempt(() => d.pop()), d, d.length);
console.log(attempt(() => Object.defineProperty(d, 'length', { value: 1 })), define(d, 'length', { value: 2 }));
console.log(define(d, '5', { value: 2 }), define(d, '0', { value: 'z' }), d);
d[0] = 'w';
console.log(d, Object.keys(d));
