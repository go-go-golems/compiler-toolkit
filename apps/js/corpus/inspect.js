'use strict';
// inspect.js — what console.log prints for 60 values (CTK-JS-004 design-doc/01 §7.6): primitives, strings that need
// quotes and escapes, objects and arrays (nested, long, sparse, with extra keys), functions, class instances,
// null-prototype objects, boxed primitives, dates, regular expressions, accessors, circular references
function Point(x, y) { this.x = x; this.y = y; }
function Empty() {}
const values = [];
values.push(0, -0, 1.5, -1e21, NaN, Infinity, true, false, null, undefined);
for (const s of ['', 'plain', "it's", 'say "hi"', 'both \' and "', 'tab\there', 'line\nbreak', 'back\\slash', '\u0007bell', 'é ü']) values.push([s]);
values.push({}, { a: 1 }, { a: { b: { c: { d: 1 } } } }, { 'a-b': 1, 7: 2, _ok: 3, $no: 4 }, { __proto__: null, x: 1 });
values.push([], [1, 2, 3], [1, , 3], [, , ,], ['a', 'b'], [[1, [2, [3, [4]]]]], new Array(3));
const extra = [1, 2]; extra.label = 'x'; values.push(extra);
const many = []; for (let i = 0; i < 30; i++) many.push(i * i); values.push(many);
const words = []; for (let i = 0; i < 12; i++) words.push('w' + i); values.push(words);
const long = []; for (let i = 0; i < 105; i++) long.push(i % 7); values.push(long);
values.push(function named() {}, function () {}, () => 1, Object.assign(function withProps() {}, { p: 1 }));
values.push(new Point(1, 2), new Empty(), Object.create(Point.prototype), Object.create(null));
values.push(new String('box'), new Number(-0), new Boolean(true), Object('wrapped'));
values.push(new Date(0), new Date(1e12), new Date(NaN), /ab+c/gi, new RegExp('a/b', 'm'), /(?:)/);
const acc = { get g() { return 1; }, set s(v) {}, get gs() { return 2; }, set gs(v) {} }; values.push(acc);
const self = { name: 'self' }; self.me = self; values.push(self);
const ring = [1]; ring.push(ring); values.push(ring);
values.push({ longKeyNumberOne: 'aaaaaaaaaaaaaaaa', longKeyNumberTwo: 'bbbbbbbbbbbbbbbb', longKeyNumberThree: 'cccc' });
values.push({ text: 'a string long enough to be split by the inspector at each of its line breaks\nsecond line\nthird' });
values.push([{ a: 1, b: { c: [1, 2, { d: 3 }] } }, { e: [[], {}] }]);
for (const v of values) console.log(v);
console.log(values.length, 'values');
console.log('%s and %d and %i', 'str', 42.5, 42.5, 'rest', { r: 1 });
