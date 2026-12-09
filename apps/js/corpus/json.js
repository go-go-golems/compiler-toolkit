'use strict';
// json.js — JSON.stringify and JSON.parse (CTK-JS-011 design-doc/01 §4.4): escapes, the gap, a replacer function or
// list, toJSON, wrappers, V8's message for a circular structure, a reviver, and V8's JsonParser messages for malformed
// text (positions, lines and columns, the excerpt of the text)
const o = { a: 1, b: 'two', c: [1, 2.5, null, undefined, function () {}], d: { e: true, f: undefined }, g: -0, h: NaN, i: '\u0001"\\\n\ud800' };
console.log(JSON.stringify(o));
console.log(JSON.stringify(o, null, 2));
console.log(JSON.stringify([1, [2, [3]]], null, '--'), JSON.stringify({ a: 1 }, null, 20), JSON.stringify('x', null, 4));
console.log(JSON.stringify(o, ['b', 'a', 'zz']), JSON.stringify(o, (k, v) => (typeof v === 'number' ? v * 10 : v)));
const date = {};
date.toJSON = function (key) { return 'toJSON:' + key; };
console.log(JSON.stringify({ when: date, list: [date] }), JSON.stringify(undefined), JSON.stringify(function () {}), JSON.stringify(Symbol('s')));
console.log(JSON.stringify(new Number(3)), JSON.stringify(new String('s')), JSON.stringify(new Boolean(false)), JSON.stringify({ [Symbol('k')]: 1, k: Symbol('v') }));
const cyc = {};
cyc.self = cyc;
try { JSON.stringify(cyc); } catch (e) { console.log(e.name + ': ' + e.message); }
const deep = { n: {} };
let c = deep.n;
for (let i = 0; i < 6; i++) { c.next = {}; c = c.next; }
c.back = deep;
try { JSON.stringify(deep); } catch (e) { console.log(e.message); }
const arr = [];
arr.push({ list: arr });
try { JSON.stringify(arr); } catch (e) { console.log(e.message); }
console.log(JSON.parse('{"a":[1,2,{"b":null}],"c":"\\u0041\\n","d":-1.5e3,"e":true,"1":0}'), JSON.parse(' [ ] '), JSON.parse('"x"'), JSON.parse('-0'));
console.log(JSON.parse('{"a":1,"b":[1,2],"c":{"d":2}}', (k, v) => (typeof v === 'number' ? (v === 2 ? undefined : v + 100) : v)));
const bad = ['{x', '', '[1,]', 'tru', '{"a":1}x', '"abc', '[1,2\n,3,', '{"a" 1}', '01', '"\\x"', '-', '1e', '"a\u0001"', '{"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa":1, x', 'undefined', '{"a":1', '[1', '"\\u12x4"', '[tru]', 'trux', '[,]', '1.', '{"a":1,}', '\n\n  [1,\r\n  x]', '{"aaaaaaaaaaaaaaaaaaaa": tx}', '[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,x]'];
for (const t of bad) {
  // the message through JSON.stringify: a text with a carriage return stays on one line (no CR in json.stdout)
  try { JSON.parse(t); console.log('parsed', t); } catch (e) { console.log(e.name + ': ' + JSON.stringify(e.message)); }
}
console.log(Object.prototype.toString.call(JSON), JSON.stringify({ key: 'é😀' }), JSON.stringify(JSON.parse(JSON.stringify(o))) === JSON.stringify(o));
