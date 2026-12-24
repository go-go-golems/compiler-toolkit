// checks/02.js: the numbers and claims a reader of Chapter 2 reasons with.
const assert = require('assert'), L = require('../lib/logic.js'); global.L = L; global.V = require('../lib/viz.js'); global.Book = require('../lib/book.js');
require('vm').runInThisContext(`(function(){${require('fs').readFileSync(__dirname + '/../sketches/02.js', 'utf8')};globalThis.X={blow,useRule,runUnify,stepFor,solved,finished,subst,PROBLEMS,drill}})`)();
const two = (a, b) => L.parseTerm(`'='((${a}), (${b}))`).term.args, uni = (a, b, o) => { const [x, y] = two(a, b), tr = [], ok = L.unify(x, y, tr, o); return ok && !(L.hasCycle(x) || L.hasCycle(y)) ? L.show(x) : ok ? 'cycle' : null; };
// the table of six
assert.equal(uni('point(X, 2)', 'point(1, Y)'), 'point(1, 2)'); assert.equal(uni('f(X, g(X))', 'f(a, Y)'), 'f(a, g(a))'); assert.equal(uni('f(X, Y, Z)', 'f(Y, Z, a)'), 'f(a, a, a)'); assert.equal(uni('[H|T]', '[1, 2, 3]'), '[1, 2, 3]'); assert.equal(uni('f(X, b)', 'f(a, X)'), null); assert.equal(uni('g(X, X)', 'g(Y, f(Y))'), 'cycle');
assert.equal(uni('h(A, k(B), B)', 'h(k(C), A, d)'), 'h(k(d), k(d), d)'); assert.equal(L.varsOf(L.parseTerm(uni('f(X, g(Y))', 'f(g(Z), X)')).term).length, 1);
{ let n = 2; const c = [n]; for (let i = 0; i < 3; i++) c.push(n = 2 + n * n); assert.deepEqual(c, [2, 6, 38, 1446]); }
{ const [x, y] = two('f(X, g(X, Y))', 'f(b, g(Z, h(Z)))'), r = X.runUnify(x, y); assert.equal(r.frames.length, 5); assert.equal(r.trail.map((v) => v.name).join(), 'X,Z,Y'); assert.equal(r.frames[3].pair[0].name, 'X'); }
// exercise 2.2 and check 2.3
{ const [A, B, C] = 'ABC'.split('').map(L.mkvar); L.unify(A, B); L.unify(B, C); L.unify(C, L.con(5)); assert.equal(A.ref.value, 5); assert(B.ref === A && C.ref === A); }
// exercise 2.3
assert.deepEqual(['same(A, f(B))', 'same(A, f(A))', 'same(f(A), B)', 'same(f(A), A)', 'same([1|T], T)'].map((g) => uni('same(X, X)', g) === 'cycle'), [false, true, false, true, true]);
// the occurs check doubles; unification itself does one more pair than n
for (let n = 4; n < 16; n++) { const a = X.blow(n), b = X.blow(n + 1); assert.equal(a.pairs, n + 1); assert(Math.abs(b.v / a.v - 2) < .2); }
// random pairs: both sides print the same, the order does not matter, and the result covers every small common instance
const consts = ['a', 'b'].map(L.con), ground = (d) => d ? [...consts, ...ground(d - 1).flatMap((x) => [L.cmp('g', x)]), ...ground(d - 1).flatMap((x) => ground(d - 1).map((y) => L.cmp('f', x, y)))] : consts, G = ground(1), r = L.rng(5); let yes = 0, no = 0;
const term = (d, vs) => { const x = r(); return d === 0 || x < .35 ? (r() < .65 ? vs[Math.floor(r() * vs.length)] : consts[Math.floor(r() * 2)]) : x < .75 ? L.cmp('f', term(d - 1, vs), term(d - 1, vs)) : L.cmp('g', term(d - 1, vs)); };
for (let i = 0; i < 12000; i++) {
  const vs = ['X', 'Y'].map(L.mkvar), a = L.cmp('p', term(2, vs), term(1, vs)), b = L.cmp('p', term(1, vs), term(2, vs)), commons = [];
  for (const x of G) for (const y of G) { vs[0].ref = x; vs[1].ref = y; if (L.show(a) === L.show(b)) commons.push(L.parseTerm(L.show(L.cmp('q', a, vs[0], vs[1]))).term); vs[0].ref = vs[1].ref = null; }
  const tr = [], ok = L.unify(a, b, tr, { occursCheck: true }); if (ok) { yes++; assert.equal(L.show(a), L.show(b)); const m = L.cmp('q', a, ...vs); for (const c of commons) assert(L.instanceOf(c, m)); } else { no++; assert.equal(commons.length, 0); } const s = L.show(L.copy(a)); L.undo(tr, 0);
  const t2 = []; assert.equal(L.unify(b, a, t2, { occursCheck: true }), ok); L.undo(t2, 0);
  // the steps by hand agree with the program
  let eqs = [[a, b]], out = null; for (let k = 0; k < 200 && out === null; k++) { const j = eqs.findIndex((_, q) => !X.solved(eqs, q)); if (j < 0) { out = true; break; } const w = X.stepFor(eqs, j), [l, q] = eqs[j]; if (w === 'clash' || w === 'cycle') out = false; else if (w === 'drop') eqs = eqs.filter((_, z) => z !== j); else if (w === 'swap') eqs[j] = [q, l]; else if (w === 'split') eqs = [...eqs.slice(0, j), ...l.args.map((v, z) => [v, q.args[z]]), ...eqs.slice(j + 1)]; else eqs = eqs.map((e, z) => z === j ? e : e.map((t) => X.subst(t, l, q))); } assert.equal(out, ok);
}
console.log('random pairs: unified', yes, 'failed', no); assert(yes > 700 && no > 700);
{ const kinds = {}; for (let i = 7; i <= 66; i++) { const d = X.drill(i); assert(d); kinds[d.kind] = (kinds[d.kind] || 0) + 1; } console.log(kinds); assert(Math.min(...Object.values(kinds)) > 8); }
console.log('checks/02 ok');
// revised chapter: rules used by unification
{ const u = (r, g, f) => X.useRule(r, g, f); let m = u('path, longer', 'path(b, X)', true); assert.deepEqual([m.bound.join(), m.body.join()], ['X1 = b,Y1 = X', 'path(b, Z1),edge(Z1, X)']); m = u('path, longer', 'path(b, X)', false); assert.deepEqual(m.body, ['path(b, Z)', 'edge(Z, b)']);
  m = u('route, longer', 'route(a, d, R)', true); assert.deepEqual([m.asked.join(), m.body.join()], ['R = [a|R1]', 'edge(a, Z1),route(Z1, d, R1)']); assert(!u('route, one edge', 'route(c, E, [c, a, b])', true).ok); assert.deepEqual(u('route, longer', 'route(c, E, [c, a, b])', true).body, ['edge(c, Z1)', 'route(Z1, E, [a, b])']); }
{ const x = L.mkvar('X'), a = L.con('a'), b = L.con('b'), t = []; assert.equal(L.unify(L.cmp('f', x, b), L.cmp('f', a, x), t), false); assert.equal(L.deref(x), a); assert.equal(t[0], x); assert.equal(t.length, 1); }
{ const [A, B, C, D] = 'ABCD'.split('').map(L.mkvar); for (const [x, y] of [[A, B], [C, D], [B, C], [D, L.con(7)]]) L.unify(x, y); assert(D.ref === C && C.ref === A && A.ref.value === 7 && B.ref === A); }
{ const p = L.parseProgram('edge(a,b). edge(b,c). edge(c,a). edge(c,d). path(X,Y) :- edge(X,Y). path(X,Y) :- path(X,Z), edge(Z,Y).'); assert.equal(L.instances(p).filter((c) => /^path\(b/.test(c.head) && c.body.length === 2).length, 16); }
