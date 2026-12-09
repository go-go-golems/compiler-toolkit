'use strict';
// maps.js — which objects share a map (CTK-JS-004 design-doc/01 §7.4): %HaveSameMap under node and the compiled
// program's own, for pairs where V8's rules and §5.2's agree (open question 1). No literal holds an array or object:
// whole compilation recovers such a literal from the source, which a parser without V8's natives syntax cannot read
function P(x, y) { this.x = x; this.y = y; }
const a = {}; a.x = 1; a.y = 2;
const b = {}; b.x = 3; b.y = 4;
const c = {}; c.y = 1; c.x = 2;
const e = {}; e.x = 1;
const f = {}; f.x = 1; f.y = 2; delete f.x;
const g = {}; g.x = 'string'; g.y = {};
const p1 = new P(1, 2);
const p2 = new P('a', 'b');
const h = {}; h.x = 1; h.y = 2; h.z = 3;
const i = {}; i.x = 1; i.y = 2; i.w = 3;
console.log('same order', %HaveSameMap(a, b));
console.log('other order', %HaveSameMap(a, c));
console.log('delete first', %HaveSameMap(f, e));
console.log('other values', %HaveSameMap(a, g));
console.log('constructor', %HaveSameMap(p1, p2));
console.log('constructor vs literal', %HaveSameMap(p1, a));
console.log('branch', %HaveSameMap(h, i));
console.log('prefix', %HaveSameMap(h, a));
const arr1 = Array.of(1, 2, 3);
const arr2 = Array.of(4, 5, 6);
console.log('packed arrays', %HaveSameMap(arr1, arr2));
