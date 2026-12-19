// checks/22-verification.js — the claims of Chapter 22, asserted against the code that produced them.
require('../harness/book-require.js');
const assert = require('assert'), fs = require('fs'), path = require('path');
const { wat } = require('book:lib/wat'), { decode, validate } = require('book:lib/machine');
const P = require('book:lib/programs-22'), V = require('book:lib/verify22');
const md = fs.readFileSync(path.join(__dirname, '../chapters/22-verification.md'), 'utf8');
const has = (s) => assert.ok(md.includes(s), `the chapter should say: ${s}`);
const f = (n) => n.toLocaleString('en-US');

require('wabt')().then((wabt) => {
  // the policies assemble to the same bytes as wabt's, validate on both engines, and have OS-3's loaded-policy shape
  for (const [k, src] of Object.entries(P)) {
    const ref = Buffer.from(wabt.parseWat(k + '.wat', src).toBinary({}).buffer);
    assert.deepStrictEqual(Buffer.from(wat(src)), ref, `${k}: lib/wat.js and wabt disagree`);
    assert.ok(validate(decode(wat(src))).ok && WebAssembly.validate(wat(src)));
    let os3 = null; try { os3 = require('book:lib/os3'); } catch (e) { /* OS-3 not present: skip the cross-check */ }
    if (os3 && os3.checkPolicy) assert.ok(os3.checkPolicy(wat(src)).ok, `${k} is a valid OS-3 policy: ${os3.checkPolicy(wat(src)).error}`);
  }
  for (const m of md.matchAll(/```wat\n([\s\S]*?)\n```/g)) assert.ok(Object.values(P).some((src) => src.includes(m[1])), 'a wat listing is not in lib/programs-22.js');
  // the spec and alpha listings are the code
  const lib = fs.readFileSync(path.join(__dirname, '../lib/verify22.js'), 'utf8');
  const specListing = md.match(/```js\n(const spec = \{[\s\S]*?\n\};)\n```/)[1];
  assert.ok(lib.includes(specListing), 'the specification listing is the code');
  assert.ok(lib.includes(md.match(/```js\n(const alpha = .*)\n```/)[1]), 'the abstraction function listing is the code');

  // §22.6: the table, for every workload of 2 to 4 processes, on the teaching machine
  const WS = (n) => V.sizes(n).filter((w) => w.length === n);
  const rows = { rr: 'round-robin', priority: 'priority', aging: 'priority with aging' };
  const want = { rr: { 2: [81, 0, 1], 3: [1755, 0, 2], 4: [51192, 0, 3] }, priority: { 2: [165, 6], 3: [4140, 24], 4: [73326, 78] }, aging: { 2: [85, 0, 2], 3: [1866, 0, 3], 4: [54380, 0, 4] } };
  let agingCalls = 0, agingSteps = 0;
  for (const pol of Object.keys(rows)) for (const n of [2, 3, 4]) {
    let states = 0, fails = 0, worst = 0;
    for (const w of WS(n)) {
      const m = V.scheduler({ weights: w, policy: P[pol], k: 8 }), r = V.check(m);
      states += r.states; if (!r.ok) { fails++; assert.strictEqual(r.invariant, 'no runnable process waits more than 8 slices'); assert.ok(new Set(w).size > 1, 'only unequal weights fail'); }
      else worst = Math.max(worst, V.worstWait(V.scheduler({ weights: w, policy: P[pol], k: 8 })).worst);
      if (pol === 'aging' && n === 4) { agingCalls += m.runner.stats.calls; agingSteps += m.runner.stats.steps; }
    }
    const exp = want[pol][n];
    assert.deepStrictEqual([states, fails], exp.slice(0, 2), `${pol}, n = ${n}`);
    if (pol !== 'priority') { assert.strictEqual(worst, exp[2]); assert.strictEqual(worst, pol === 'rr' ? n - 1 : n); }
    assert.strictEqual(fails, pol === 'priority' ? WS(n).length - 3 : 0);
    has(`| ${rows[pol]} | ${n} | ${WS(n).length} | ${f(states)} | ${fails} | ${pol === 'priority' ? 'starves' : worst} |`);
  }
  assert.deepStrictEqual([agingCalls, agingSteps], [54299, 5053835]); has('54,299 times'); has('5,053,835 steps');
  assert.strictEqual(V.sizes(3).length, 39); has('$3 + 9 + 27 = 39$');
  // the first failing workload in order is the smallest, and its counterexample has 9 decisions of "run 2; requeue"
  const firstFail = V.sizes(3).find((w) => !V.check(V.scheduler({ weights: w, policy: P.priority, k: 8 })).ok);
  assert.deepStrictEqual(firstFail, [100, 200]);
  const fig3 = require('../figs/22-verification/counterexamples.js').traces();
  assert.strictEqual(fig3.starve.trace.length - 1, 9); assert.ok(fig3.starve.trace.slice(1).every((t) => t.label === 'run 2; requeue'));
  assert.strictEqual(fig3.starve.why, 'process 1 has waited 9 slices');
  assert.deepStrictEqual(fig3.dupe.trace.map((t) => t.label), ['start', 'run 1; block; io wakes 1', 'run 1; requeue; timer wakes 1']);
  assert.strictEqual(fig3.dupe.why, 'process 1 is in the run queue twice');
  has('run 1; block; io wakes 1       queue [1]'); has('run 1; requeue; timer wakes 1  queue [1,1]');
  // §22.4: with the invariant the bug shows at depth 2; refinement alone sees it one step later
  const bugInv = V.check(V.refinement(V.scheduler({ weights: [100], policy: P.rr, k: 8, wakeBug: true }), { invariant: true }));
  const bugRef = V.check(V.refinement(V.scheduler({ weights: [100], policy: P.rr, k: 8, wakeBug: true }), { invariant: false }));
  assert.strictEqual(bugInv.trace.length - 1, 2); assert.strictEqual(bugRef.trace.length - 1, 3);
  assert.strictEqual(bugRef.why, '1 is both runnable and blocked'); assert.strictEqual(bugRef.trace[3].label, 'run 1; block');
  // the correct kernel refines the specification for every workload of up to three processes, with every policy
  for (const pol of Object.keys(P)) for (const w of V.sizes(3)) assert.ok(V.check(V.refinement(V.scheduler({ weights: w, policy: P[pol], k: 8 }), { invariant: false })).ok, `${pol} ${w} refines`);
  // Figure 22.1's states
  const fig1 = require('../figs/22-verification/refinement.js').states();
  assert.deepStrictEqual(V.alpha(fig1.good.s), { runnable: [1, 2, 3], blocked: [] }); assert.deepStrictEqual(V.alpha(fig1.good.t), { runnable: [1, 3], blocked: [2] });
  assert.strictEqual(V.spec.step(V.alpha(fig1.good.s), V.alpha(fig1.good.t)), true);
  // Figure 22.2: the state explosion for one configuration per n
  const ex = require('../figs/22-verification/explosion.js').measure();
  assert.deepStrictEqual(ex.map((d) => d.states), [2, 9, 65, 632, 7935, 122228]); assert.strictEqual(ex[5].transitions, 980324);
  assert.strictEqual((ex[1].states / ex[0].states).toFixed(1), '4.5'); assert.strictEqual(Math.round(ex[5].states / ex[4].states), 15);
  has('Six processes need 122,228 states and about a million transitions');
  // the Try it of §22.5: states by depth for three processes under round-robin; and §22.6's second Try it
  assert.deepStrictEqual(V.check(V.scheduler({ weights: [100, 200, 300], policy: P.rr, k: 8 })).byDepth, [1, 2, 6, 22, 24, 10]); has('1, 2, 6, 22, 24 and 10 states');
  const ag2 = V.check(V.scheduler({ weights: [100, 200, 300], policy: P.aging, k: 2 }));
  assert.deepStrictEqual(ag2.trace.map((t) => t.label), ['start', 'run 3; requeue', 'run 2; requeue', 'run 3; requeue']); assert.strictEqual(ag2.why, 'process 1 has waited 3 slices');
  const ag3 = V.check(V.scheduler({ weights: [100, 200, 300], policy: P.aging, k: 3 })); assert.ok(ag3.ok && ag3.states === 68); has('ends after 68 states');
  const rr1 = V.check(V.scheduler({ weights: [100, 200, 300], policy: P.rr, k: 1 })); assert.strictEqual(rr1.trace.length - 1, 2);
  assert.ok(V.check(V.scheduler({ weights: [100, 200, 300], policy: P.rr, k: 2 })).ok);
  // Figure 22.4: random tests against the checker
  const tst = require('../figs/22-verification/testing.js').measure();
  assert.deepStrictEqual(tst.map((d) => d.found), [996, 929, 710, 449, 240, 132, 42]);
  assert.ok(tst.every((d) => d.states === 2 * d.k + 7 && d.depth === d.k + 1));
  has('42 in 1,000 do');
  // Figure 22.5 and the Try it
  const sg = require('../figs/22-verification/stategraph.js').search();
  assert.deepStrictEqual([sg.states, sg.graph.edges.length, sg.expanded, sg.trace.length - 1], [11, 48, 8, 3]);
  assert.ok(V.check(V.scheduler({ weights: [100, 200], policy: P.aging, k: 2 })).ok);
  const tryWake = V.check(V.scheduler({ weights: [100, 200], policy: P.aging, k: 2, wakeBug: true }));
  assert.strictEqual(tryWake.trace.length - 1, 2); assert.strictEqual(tryWake.invariant, 'the run queue is a permutation of the runnable processes');
  // both engines give the same verdicts, states and counterexamples, for every workload of up to three processes
  for (const pol of Object.keys(P)) for (const bug of [false, true]) for (const w of V.sizes(3)) {
    const a = V.check(V.scheduler({ weights: w, policy: P[pol], k: 8, wakeBug: bug })), b = V.check(V.scheduler({ weights: w, policy: P[pol], k: 8, wakeBug: bug, engine: 'native' }));
    assert.deepStrictEqual([a.ok, a.states, a.transitions, a.trace && a.trace.map((t) => t.label)], [b.ok, b.states, b.transitions, b.trace && b.trace.map((t) => t.label)], `${pol} ${w} ${bug}`);
  }
  // the checker is about twenty-five lines
  const lines = lib.slice(lib.indexOf('function check('), lib.indexOf('\n}\n', lib.indexOf('function check(')) + 2).split('\n').length;
  assert.ok(lines >= 22 && lines <= 28, `check() has ${lines} lines`);
  console.log('checks/22-verification.js: ok');
});
