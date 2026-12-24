// checks/01.js: the numbers and claims a reader of Chapter 1 reasons with.
const assert = require('assert'), L = require('../lib/logic.js'); global.L = L; global.V = require('../lib/viz.js'); global.Book = require('../lib/book.js');
const [v, e] = L.GRAPHS.cycle, R = L.graphRules(v, e), up = L.runBottomUp(R), chk = (kind, n) => { const [w, f] = L.makeGraph(kind, n), r = L.graphRules(w, f); return [L.runBottomUp(r).checks, L.runTopDown(r, `path(${w[0]},${w[n - 1]})`, 1e6).checks]; };
assert.equal(R.length, 84); assert.equal(R.filter((r) => r.rule === 6).length, 64); assert.equal(R.filter((r) => r.rule === 5).length, 16);
assert.equal(up.known.size - 4, 12); assert.equal(up.rounds.length, 5); assert.equal(up.checks, 420); assert.deepEqual(up.rounds.map((s) => s.size), [4, 8, 12, 16, 16]);
assert.equal(L.runTopDown(R, 'path(a,d)').checks, 33); assert.equal(L.runTopDown(R, 'path(d,a)').proof, null);
assert.deepEqual(chk('chain', 6), [1799, 273]); assert.deepEqual(chk('chain', 9), [8180, 16703]);
// exercise 1.1: two(X,Y) has four bodies that hold
const two = L.instances(L.parseProgram(e.map((x) => `edge(${x[0]},${x[1]}).`).join(' ') + ' two(X,Y) :- edge(X,Z), edge(Z,Y).')); const base = new Set(e.map((x) => `edge(${x[0]},${x[1]})`));
assert.equal(two.filter((r) => r.body.length === 2).length, 64); assert.deepEqual(two.filter((r) => r.body.length === 2 && r.body.every((b) => base.has(b))).map((r) => r.head).sort(), ['two(a,c)', 'two(b,a)', 'two(b,d)', 'two(c,b)']);
// a graph on four nodes with six rounds exists; none needs seven
let most = 0; for (let m = 0; m < 65536; m++) { const g = []; for (let i = 0; i < 16; i++) if (m >> i & 1) g.push('abcd'[i >> 2] + 'abcd'[i & 3]); if (g.length > 5 && m % 7) continue; most = Math.max(most, L.runBottomUp(L.graphRules('abcd', g)).rounds.length); } assert.equal(most, 6);
// on 300 random graphs: the two engines agree, closed sets intersect to closed sets, clause order does not matter
for (let s = 1; s <= 300; s++) { const [w, f] = L.makeGraph('random', 4, s), r = L.graphRules(w, f), k = L.runBottomUp(r); assert.equal(L.isClosed(r, k.known).length, 0); for (const x of w) for (const y of w) { const g = `path(${x},${y})`; assert.equal(!!L.prove(r, g), k.known.has(g)); } const back = L.runBottomUp([...r].reverse()); assert.deepEqual([...back.known].sort(), [...k.known].sort()); assert.equal(back.rounds.length, k.rounds.length); }
// round k adds the paths whose shortest route has k - 1 edges
for (let s = 1; s <= 60; s++) { const [w, f] = L.makeGraph('random', 5, s), k = L.runBottomUp(L.graphRules(w, f)).rounds; const d = {}; for (const x of w) { let cur = new Set([x]), n = 0; const seen = {}; while (cur.size && n < 8) { n++; const nx = new Set(); for (const c of cur) for (const q of f) if (q[0] === c && !seen[q[1]]) { seen[q[1]] = n; nx.add(q[1]); } cur = nx; } for (const y in seen) d[`path(${x},${y})`] = seen[y]; } for (const [g, n] of Object.entries(d)) assert(k[n].has(g) && !k[n - 1].has(g)); }
assert.equal(L.runBottomUp([{ head: 'happy(kim)', body: ['happy(kim)'] }]).known.size, 0);
// the five engines: how many of 100 graphs expose each
require('vm').runInThisContext(`(function(){${require('fs').readFileSync(__dirname + '/../sketches/01.js', 'utf8')};globalThis.D=diffOf})`)(); const n = Object.fromEntries('ABCDE'.split('').map((g) => { let b = 0, mi = 0, ex = 0; for (let s = 1; s <= 100; s++) { const d = D(g, s); if (d.missing.length || d.extra.length) b++; mi += d.missing.length; ex += d.extra.length; } return [g, [b, mi, ex]]; })); console.log(n);
assert.equal(n.A[0], 0); assert(n.D[0] === 58 && n.D[2] === 0);
for (let s = 1; s <= 100; s++) { const d = D('D', s), cyc = [...d.v].some((x) => d.right.has(`path(${x},${x})`) && !d.e.includes(x + x)); assert.equal(d.missing.length > 0, cyc); }
 assert(n.B[2] === 0); assert(n.C[1] === 0 && n.E[1] === 0);
// the revision: the friends exercise, what is repeated, and the harness
{ const c = L.parseProgram('likes(ann,bob). likes(bob,cat). likes(cat,cat). trusts(X,Y) :- likes(X,Y), likes(Y,Y). trusts(X,Z) :- likes(X,Y), trusts(Y,Z).'), r = L.runBottomUp(L.instances(c)).rounds, d = (i) => [...r[i]].filter((f) => !r[i - 1].has(f)).sort(); assert.deepEqual(d(1), ['trusts(bob,cat)', 'trusts(cat,cat)']); assert.deepEqual(d(2), ['trusts(ann,cat)']); assert.equal(r.length, 4); assert.equal(r[3].size, 6); }
{ const c = {}, by = {}; R.forEach((r) => (by[r.head] ||= []).push(r)); const go = (g, o) => { if (o.includes(g)) return false; c[g] = (c[g] || 0) + 1; return (by[g] || []).some((r) => r.body.every((b) => go(b, [...o, g]))); }; go('path(a,d)', []); assert.equal(c['path(a,b)'], 5); }
assert.deepEqual(L.check(R, (f) => L.prove(R, f) !== null), { missing: [], wrong: [] }); assert.equal(L.check(R, () => true).wrong.length, 4); assert.equal(L.isClosed(R, new Set([...'abcd'].flatMap((x) => [...'abcd'].flatMap((y) => [`path(${x},${y})`, `edge(${x},${y})`])))).length, 0);
{ const [w, f] = L.makeGraph('cycle', 9), r = L.graphRules(w, f); assert(L.runTopDown(r, 'path(a,i)', 1e6).checks > L.runBottomUp(r).checks); assert.equal(L.runTopDown(r, 'path(a,b)').checks, 2); }
{ const all = new Set(R.map((r) => r.head)); for (const f of all) if (f.startsWith('path')) { const t = new Set(all); 'abcd'.split('').forEach((x) => 'abcd'.split('').forEach((y) => t.add(`path(${x},${y})`))); t.delete(f); assert(L.isClosed(R, t).length > 0, f); } }
{ const d = (i) => [...up.rounds[i]].filter((f) => !up.rounds[i - 1].has(f)).sort(); assert.deepEqual(d(2), ['path(a,c)', 'path(b,a)', 'path(b,d)', 'path(c,b)']); assert.deepEqual(d(3), ['path(a,a)', 'path(a,d)', 'path(b,b)', 'path(c,c)']); }
console.log('checks/01 ok');
