'use strict';
// symbols.js — Symbol values and the well-known symbols (CTK-JS-011 design-doc/01 §4.1): descriptions, the registry,
// symbol-keyed properties (own keys, copying, inspection), the conversions that throw, and the protocols the runtime
// consults through a well-known symbol (@@toPrimitive, @@hasInstance, @@toStringTag)
const s = Symbol('desc');
const t = Symbol();
console.log(typeof s, String(s), s.toString(), s.description, t.description, String(t));
const o = { a: 1 };
o[s] = 2;
o.b = 3;
console.log(o[s], Object.keys(o), Object.getOwnPropertySymbols(o).length, s in o);
// (no console.log of an object with symbol keys: node 24's util.inspect, which prints the ign interpreter's output
// in interp.test.ts, writes `Symbol(desc): 2` where node 22 writes `[Symbol(desc)]: 2`)
console.log(Object.getOwnPropertySymbols(o)[0] === s, Object.getOwnPropertyNames(o));
console.log(Symbol.for('app') === Symbol.for('app'), Symbol.keyFor(Symbol.for('app')), Symbol.keyFor(s));
try { s + ''; } catch (e) { console.log(e.message); }
try { +s; } catch (e) { console.log(e.message); }
console.log(Object.prototype.toString.call(s), [s], s === s, s == Object(s));
const copy = Object.assign({}, o);
const spread = { ...o };
console.log(copy[s], spread[s], Object.getOwnPropertyNames(o));
const money = {};
money[Symbol.toPrimitive] = function (hint) { return hint === 'number' ? 42 : hint === 'string' ? 'forty-two' : 'default'; };
console.log(+money, `${money}`, money + '', money * 2);
const Even = {};
Object.defineProperty(Even, Symbol.hasInstance, { value: n => n % 2 === 0 });
console.log(2 instanceof Even, 3 instanceof Even);
const tagged = {};
Object.defineProperty(tagged, Symbol.toStringTag, { value: 'Tagged' });
console.log(Object.prototype.toString.call(tagged), String(tagged), tagged);
console.log(Symbol.iterator.toString(), Symbol.asyncIterator.description, typeof Symbol.for, Symbol.prototype[Symbol.toStringTag]);
console.log(Symbol('x').toString === Symbol.prototype.toString, Object(s) instanceof Symbol, typeof Object(s), Object(s).description);
try { new Symbol(); } catch (e) { console.log(e.name + ': ' + e.message); }
try { Symbol.keyFor('app'); } catch (e) { console.log(e.name + ': ' + e.message); }
const keyed = {};
keyed[Symbol('one')] = 1;
keyed[Symbol.for('two')] = 2;
keyed.three = 3;
console.log(Object.keys(keyed), Object.getOwnPropertySymbols(keyed).map(k => k.toString()).join(' '), JSON.stringify(keyed));
function named() {}
const holder = {};
holder[Symbol('method')] = function () {};
console.log(holder[Object.getOwnPropertySymbols(holder)[0]].name, named.name);
// Function.prototype's @@hasInstance on a receiver that is not callable answers false (OrdinaryHasInstance, which
// would throw, is not reached); on a function it is the ordinary instanceof
const borrowed = {};
borrowed[Symbol.hasInstance] = Function.prototype[Symbol.hasInstance];
function Shape() {}
console.log(({}) instanceof borrowed, [] instanceof borrowed, new Shape() instanceof Shape, ({}) instanceof Shape, [] instanceof Array);
