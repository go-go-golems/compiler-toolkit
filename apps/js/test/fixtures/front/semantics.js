const fs = [];
for (let i = 0; i < 3; i++) fs.push(() => i);
console.log(fs.map(f => f()).join());
function tf(n) { let log = ''; for (let i = 0; i < n; i++) { try { if (i === 1) continue; if (i === 3) break; log += i; } finally { log += 'f'; } } return log; }
console.log(tf(5));
function tr() { try { return 'try'; } finally { console.log('finally runs'); } }
console.log(tr());
outer: for (const a of [1, 2]) { for (const b of [1, 2]) { try { if (b === 2) continue outer; } finally { console.log('fin', a, b); } } }
let closed = 0;
const it = { [Symbol.iterator]() { let k = 0; return { next: () => ({ done: k > 5, value: k++ }), return() { closed++; return {}; } }; } };
for (const v of it) if (v === 2) break;
const [p, q = 'dq', ...rest] = it;
console.log(closed, p, q, rest.length);
const { a = 1, b: { c } = { c: 'cc' }, ...others } = { a: undefined, x: 1, y: 2 };
console.log(a, c, Object.keys(others).join());
const o = { get g() { return 'g'; }, ['k' + 1]: 'v', set s(v) { this._s = v; }, ...{ sp: 1 } };
o.s = 5;
console.log(o.g, o.k1, o._s, o.sp, Object.keys(o).join());
console.log(`t${1 + 1}x${'y'}`, o?.missing?.deep, o.g?.length, null ?? 'n');
let x = 1; x ||= 2; let y = 0; y ||= 3; let z = null; z ??= 4;
console.log(x, y, z);
function args() { return arguments.length + [].slice.call(arguments).join(''); }
console.log(args(1, 2, 3), Math.max(...[1, 5, 3]), [...'ab', ...[1]].join());
try { tdz; let tdz = 1; } catch (e) { console.log(e.constructor.name); }
const K = 1; try { K = 2; } catch (e) { console.log(e.constructor.name, e.message); }
switch (3) { case 1: console.log('no'); case 3: { let w = 'three'; console.log(w); } case 4: console.log('four'); break; default: console.log('no'); }
for (const k in { m: 1, n: 2 }) console.log(k);
function never() { return 'compiled, though never called'; }
console.log(typeof never, never.name);
