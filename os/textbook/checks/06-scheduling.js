// checks/06-scheduling.js — the claims of Chapter 6, asserted against the code that produced them.
require('../harness/book-require.js');
const assert = require('assert'), fs = require('fs'), path = require('path');
const { wat } = require('book:lib/wat'), { decode, validate, Machine } = require('book:lib/machine');
const P = require('book:lib/programs'), Q = require('book:lib/programs-06');
const { meter, CHECK, FAST } = require('book:lib/meter-06');
const { OS3, BUILTIN, checkPolicy, metrics } = require('book:lib/os3');
const X6 = require('book:lib/sched-06');
const md = fs.readFileSync(path.join(__dirname, '../chapters/06-scheduling.md'), 'utf8');
const has = (s) => assert.ok(md.includes(s), `the chapter should say: ${s}`);
const fences = [...md.matchAll(/```wat\n([\s\S]*?)\n```/g)].map((m) => m[1]);

require('wabt')().then((wabt) => {
  // every program and policy, and its metered version, assembles to the same bytes as wabt and validates
  const progs = { job: Q.job('A', 150), chat: Q.chat('C', 6, 0, 200), fib: Q.fib, priority: Q.priority, lottery: Q.lottery, stride: Q.stride, weighted: Q.weighted, forever: Q.forever, beyond: Q.beyond };
  for (const src of [P.hello, P.upper, P.sum, P.total, P.spin, Q.fib, Q.job('A', 100)]) progs['metered ' + src.length] = meter(src).text;
  for (const [k, src] of Object.entries(progs)) {
    const ref = Buffer.from(wabt.parseWat(k + '.wat', src).toBinary({}).buffer);
    assert.deepStrictEqual(Buffer.from(wat(src)), ref, `${k}: lib/wat.js and wabt disagree`);
    assert.ok(validate(decode(wat(src))).ok && WebAssembly.validate(wat(src)), `${k} validates`);
  }
  // the listings: the check of §6.2 is the pass's, the priority policy of §6.7 is the one OS-3 loads
  assert.strictEqual(fences[0], CHECK.join('\n'), 'the §6.2 check differs from lib/meter-06.js');
  assert.strictEqual(fences[1], Q.priority, 'the §6.7 listing differs from lib/programs-06.js');
  assert.strictEqual(CHECK.length, 10);

  // §6.1 and Figure 6.1: a job of n iterations takes 8n + 10 steps; cooperative, A never runs; 50-step slices, A ends at 680
  for (const n of [0, 1, 40, 100, 150]) {
    const m = new Machine(decode(wat(Q.job('A', n))), { os: { putc: () => {} } }); m.call('_start'); m.run();
    assert.strictEqual(m.counters.steps, 8 * n + 10, `job(${n})`);
  }
  const [coop, pre] = require('../figs/06-scheduling/slices.js').runs();
  assert.strictEqual(coop.procs[1].run, 0); assert.strictEqual(coop.procs[1].first, null);
  assert.strictEqual(pre.procs[1].finish, 680); assert.strictEqual(pre.procs[1].run, 330);
  has('finishes at step 680');

  // §6.2: the pass table. steps after = steps before + 7 × checks, the same results, and the gaps between checks
  assert.strictEqual(FAST, 7);
  const table = [
    ['hello', P.hello, '_start', [], '', 80, 136, 8, 19], ['upper', P.upper, '_start', [], 'Hi, os-0!', 149, 226, 11, 26],
    ['sum', P.sum, 'sum', [100], '', 1207, 1921, 102, 19], ['total', P.total, 'total', [16, 3], '', 58, 93, 5, 24],
    ['job', Q.job('A', 100), '_start', [], '', 810, 1524, 102, 15], ['fib', Q.fib, 'fib', [10], '', 1943, 3182, 177, 30],
  ];
  for (const [name, src, f, args, input, before, after, checks, gap] of table) {
    const go = (s) => { let i = 0; const out = []; const m = new Machine(decode(wat(s)), { os: { putc: (c) => out.push(c), getc: () => (i < input.length ? input.charCodeAt(i++) : -1), preempt: () => 1e6 } }); m.call(f, args); const ev = []; while (m.running) ev.push(m.step()); return { m, ev, out: out.join() }; };
    const b = go(src), mm = meter(src, { fuel: 1e6 }), a = go(mm.text);
    const at = []; a.ev.forEach((e, i) => { const fn = a.m.mod.funcs.find((x) => x.index === e.func); if (e.op === 'global.get' && fn.code[e.pc].imm === 0 && fn.code[e.pc + 2] && fn.code[e.pc + 2].op === 'i32.sub') at.push(i); });
    assert.deepStrictEqual([b.m.counters.steps, a.m.counters.steps, at.length], [before, after, checks], name);
    assert.strictEqual(after, before + 7 * checks, `${name}: after = before + 7 × checks`);
    assert.strictEqual(a.m.result, b.m.result, `${name}: result`); assert.strictEqual(a.out, b.out, `${name}: output`);
    assert.strictEqual(Math.max(...at.slice(1).map((x, i) => x - at[i])), gap, `${name}: steps between checks`);
    has(`| ${(before).toLocaleString('en-US')} | ${after.toLocaleString('en-US')} | ${checks} | ${Math.round((100 * (after - before)) / before)}% | ${gap} |`);
  }
  // fib(10) makes 177 calls; the metered sum has 2 checks, 41 lines
  assert.strictEqual(meter(P.sum).checks, 2); assert.strictEqual(meter(P.sum).text.split('\n').length, 41);

  // §6.3: the browser's engine. Metered spin with 1,000 checks per slice returns to the page on the third call, which throws
  {
    let calls = 0; class Preempted extends Error {}
    const inst = new WebAssembly.Instance(new WebAssembly.Module(wat(meter(P.spin, { fuel: 1000 }).text)), { os: { preempt: () => { calls++; if (calls === 3) throw new Preempted(); return 1000; } } });
    assert.throws(() => inst.exports._start(), Preempted); assert.strictEqual(calls, 3);
    // metered sum(100), 10 checks per slice: 10 calls and 5,050 on both engines; 11 slices on the teaching machine
    const text = meter(P.sum, { fuel: 10 }).text; let c2 = 0;
    const i2 = new WebAssembly.Instance(new WebAssembly.Module(wat(text)), { os: { preempt: () => { c2++; return 10; } } });
    assert.strictEqual(i2.exports.sum(100), 5050); assert.strictEqual(c2, 10);
    let c3 = 0, slices = 0; const m = new Machine(decode(wat(text)), { os: { preempt: () => { c3++; return Machine.SUSPEND; } } });
    m.call('sum', [100]); for (;;) { m.run(); slices++; if (m.status === 'suspended') m.resume(10); else break; }
    assert.deepStrictEqual([m.result, c3, slices], [5050, 10, 11]);
    // the slow path: three more steps per call
    assert.strictEqual(m.counters.steps, 1921 + 3 * 10);
  }

  // §6.4: the workload needs 2,472 steps, and every built-in policy finishes it at step 2,472
  const work = X6.WORKLOAD.filter((p) => p.need).reduce((a, p) => a + p.need, 0);
  assert.deepStrictEqual(X6.WORKLOAD.filter((p) => p.need).map((p) => p.need), [1210, 810, 330]);
  const races = Object.fromEntries(X6.POLICIES.map((p) => [p, X6.race(p)]));
  const cWork = races.rr.procs[2].run;
  assert.strictEqual(work + cWork, 2472);
  for (const p of X6.POLICIES) assert.strictEqual(races[p].now, 2472, `${p} ends at 2,472`);
  // the race table
  const want = { rr: [2472, 2094, 2112, 1046, 1931, 91.8, 112.9], priority: [2472, 2110, 1322, 368, 1568, 6.8, 0.0], mlfq: [2472, 1962, 1422, 1052, 1727, 15.0, 14.3],
    lottery: [2472, 2162, 1522, 618, 1694, 43.7, 28.6], stride: [2472, 2060, 1422, 368, 1581, 15.0, 14.3] };
  for (const [p, w] of Object.entries(want)) {
    const M = races[p].m, T = M.turnaround;
    assert.deepStrictEqual([T.A, T.B, T.C, T.D, Math.round(M.meanTurnaround), +M.meanResponse.toFixed(1), +M.response.C.toFixed(1)], w, p);
    const f = (x) => x.toLocaleString('en-US');
    has(`| ${X6.NAMES[p]} | ${f(w[0])} | ${f(w[1])} | ${f(w[2])} | ${f(w[3])} | ${f(w[4])} | ${w[5].toFixed(1)} | ${w[6].toFixed(1)} |`);
  }
  // turnaround counts from arrival (D arrives at 400); C's includes its six sleeps of 200
  for (const p of X6.POLICIES) assert.ok(races[p].m.turnaround.C >= 1200);
  // round-robin's bound: C wakes behind at most three busy processes, so waits at most 3 × 50 = 150, and the worst case is 150
  assert.strictEqual(races.rr.m.maxResponse, 150);
  // the Try it of §6.5: at step 1,500 MLFQ's last decision has A and B at level 2 with 200-step slices
  const d15 = races.mlfq.decisions.filter((d) => d.t <= 1500).pop();
  assert.deepStrictEqual(d15.table.map((e) => [races.mlfq.procs[e.pid - 1].name, e.level]).sort(), [['A', 2], ['B', 2]]);
  assert.strictEqual(d15.slice, 200);
  // and round-robin's mean response grows with the quantum
  assert.ok(X6.race('rr', { quantum: 200 }).m.meanResponse > races.rr.m.meanResponse);
  // the Try it of §6.6: different lottery seeds give different runs, the other policies do not depend on the seed
  const sig = (r) => r.slices.map((s) => s.pid).join('');
  assert.notStrictEqual(sig(X6.race('lottery', { seed: 2 })), sig(races.lottery));
  assert.strictEqual(sig(X6.race('stride', { seed: 2 })), sig(races.stride));

  // §6.6 and Figure 6.4: stride stays within one quantum and gets the shares exactly; lottery drifts
  const st = X6.proportional('stride');
  assert.strictEqual(st.slices, 600); assert.ok(Math.max(...st.err) <= 1); assert.strictEqual(Math.max(...st.err), 1);
  assert.deepStrictEqual(st.shares.map((s) => s.toFixed(3)), ['0.500', '0.333', '0.167']);
  const lot = [1, 2, 3, 4, 5].map((seed) => X6.proportional('lottery', { seed }));
  const heavy = lot.map((l) => l.shares[0]);
  assert.strictEqual(Math.max(...heavy).toFixed(3), '0.525'); assert.strictEqual(Math.min(...heavy).toFixed(3), '0.478');
  for (const l of lot) assert.ok(Math.max(...l.err) > 10, 'every lottery run drifts more than 10 quanta');
  has('0.525'); has('0.478');

  // §6.7: the modules make exactly the built-in policies' decisions when their steps are not charged (differential testing)
  for (const p of ['priority', 'lottery', 'stride']) {
    const a = X6.race(p), b = X6.load(new OS3({ policy: wat(Q[p]), quantum: 50, watchdog: false, charge: false })).run(20000);
    assert.strictEqual(a.decisions.length, 57); assert.deepStrictEqual(b.decisions.map((d) => d.pid), a.decisions.map((d) => d.pid), p);
  }
  has('exactly the 57 decisions');
  // the interface check: a module that imports anything is rejected; the policies pass
  assert.match(checkPolicy(wat(P.hello)).error, /may import nothing/);
  for (const p of X6.LOADED) assert.ok(checkPolicy(wat(Q[p])).ok, p);
  // weighted = compiler-toolkit's weighted.js: slices in the ratio 1 : 2 : 4 for a weight below, at and above 100
  {
    const m = new Machine(decode(wat(Q.weighted)), {}); const sl = (w) => { m.call('slice', [w]); m.run(); return m.result; };
    assert.deepStrictEqual([33, 99, 100, 101, 305].map(sl), [25, 25, 50, 100, 100]);
  }
  // Figure 6.5: steps per decision against n (weights all 100)
  const RS = Array.from({ length: 100 }, (_, i) => i * 37);
  for (let n = 1; n <= 8; n++) {
    assert.strictEqual(X6.decisionCost(Q.priority, n)[0], 19 * n - 9, `priority n=${n}`);
    assert.strictEqual(X6.decisionCost(Q.stride, n)[0], 24 * n + 15, `stride n=${n}`);
    assert.strictEqual(X6.decisionCost(Q.weighted, n)[0], 14, `weighted n=${n}`);
    const lc = X6.decisionCost(Q.lottery, n, RS);
    assert.ok(Math.min(...lc) >= 16 * n + 26 && Math.max(...lc) <= 31 * n + 11, `lottery n=${n}`);
    // the extremes are reached: the first holder wins, or the last
    const k = new OS3({ policy: wat(Q.lottery), charge: false }); for (let i = 0; i < n; i++) k.spawn('S' + i, wat(P.spin)); k.admit();
    k.rand = () => 0; assert.strictEqual(k.choose().steps, 16 * n + 26);
    k.rand = () => 100 * n - 1; assert.strictEqual(k.choose().steps, 31 * n + 11);
  }
  assert.strictEqual(X6.decisionCost(Q.stride, 3)[0], 87); has('87 steps choosing a 50-step slice');
  // the Try it after Figure 6.5: a longer quantum lowers the share spent choosing, but not below a third
  const share = (q) => { const r = X6.loaded('stride', { quantum: q, limit: 10000 }); return r.kernelSteps / r.now; };
  assert.ok(share(200) < share(50) && share(200) > 1 / 3 && share(400) > 1 / 3);
  // §6.8: a timeout of 1,000 is too short for the stride module at quantum 200: it is unloaded though it starves no one
  { const r = X6.loaded('stride', { quantum: 200, timeout: 1000, limit: 10000 }), u = r.events.find((e) => e.kind === 'unload');
    assert.deepStrictEqual([u.t, u.reason], [1297, 'starvation: A has waited 1010 steps']); has('unloads it at step 1,297, when A has waited 1,010 steps');
    // A last ran until step 287; of the 1,010 steps since, 721 were the module choosing, 289 the others' slices
    const lastA = r.slices.filter((x) => x.pid === 1 && x.end <= 1297).pop().end;
    const choosing = r.decisions.filter((d) => d.t > lastA && d.t <= 1297).reduce((a, d) => a + d.steps, 0);
    const others = r.slices.filter((x) => x.pid > 1 && x.start >= lastA && x.end <= 1297).reduce((a, x) => a + x.end - x.start, 0);
    assert.deepStrictEqual([lastA, choosing, others, choosing + others], [287, 721, 289, 1010]);
    assert.strictEqual(r.decisions.filter((d) => d.t > lastA && d.t <= 1297).length, 7); has('721 were the module itself, choosing seven times, and 289'); }
  // §6.8: the kept policies make 60 to 62 decisions with the choosing charged
  assert.deepStrictEqual(['priority', 'lottery', 'stride', 'weighted'].map((p) => X6.loaded(p).decisions.length), [61, 62, 62, 60]); has('make 60 to 62 decisions, not the 57');
  // OS-3 is about 220 lines
  const lines = fs.readFileSync(path.join(__dirname, '../lib/os3.js'), 'utf8').split('\n').length;
  assert.ok(Math.abs(lines - 220) <= 10, `lib/os3.js has ${lines} lines`); has('about 220 lines');

  // §6.8: the table of loaded policies on the workload
  const loadedWant = { priority: [61, 2077, 34.0, 4549, null], lottery: [62, 4856, 78.3, 7328, null], stride: [62, 4499, 72.6, 6971, null], weighted: [60, 840, 14.0, 3312, null],
    forever: [57, 1000, null, 3472, [1000, 'out of fuel: pick ran 1000 steps without returning']], beyond: [57, 2, null, 2474, [2, 'invalid choice: pick returned 3 with 3 runnable']] };
  for (const [p, [n, steps, per, end, un]] of Object.entries(loadedWant)) {
    const r = X6.loaded(p), u = r.events.find((e) => e.kind === 'unload');
    assert.deepStrictEqual([r.decisions.length, r.kernelSteps, r.now], [n, steps, end], p);
    if (per !== null) assert.strictEqual(+(r.kernelSteps / r.decisions.length).toFixed(1), per, p);
    assert.deepStrictEqual(u ? [u.t, u.reason] : null, un, p);
    assert.strictEqual(r.now, 2472 + r.kernelSteps, `${p}: work plus choosing`);
    for (const q of r.procs) assert.strictEqual(q.state, 'done');
  }
  // Figure 6.6: the starving priority module is unloaded at step 1,091; A and C then finish at 3,623 and 3,063
  const h = X6.hogged(), un = h.events.find((e) => e.kind === 'unload');
  assert.deepStrictEqual([un.t, un.reason], [1091, 'starvation: A has waited 1091 steps']);
  assert.deepStrictEqual(h.procs.map((p) => [p.name, p.finish]), [['A', 3623], ['H', null], ['C', 3063]]);
  const refused = h.decisions.find((d) => d.refused); assert.strictEqual(h.procs[refused.refused.pid - 1].name, 'H');
  assert.strictEqual(h.decisions.indexOf(refused) + 1, 11, 'decision 11 is the refused one (the Try it)');
  // before the unload every answer was valid and chose H
  for (const d of h.decisions.filter((d) => d.t < 1091)) assert.strictEqual(h.procs[d.pid - 1].name, 'H');
  // without the watchdog: at step 4,000 A and C have never run, H has run 1,900 steps and the policy the rest
  const nw = X6.load(new OS3({ policy: wat(Q.priority), quantum: 50, timeout: 1000, watchdog: false }), X6.HOGGED).run(4000);
  assert.deepStrictEqual(nw.procs.map((p) => p.run), [0, 1900, 0]); assert.ok(nw.kernelSteps > 2000); assert.strictEqual(nw.now, 1900 + nw.kernelSteps);
  has('H has run 1,900 steps, and the policy has spent the rest, more than 2,000');
  // the Try it of §6.8: with a timeout of 2,000 the watchdog still fires, later; `edit` returning n is unloaded at once
  const h2 = X6.hogged({ timeout: 2000 }); assert.ok(h2.events.find((e) => e.kind === 'unload').t > 2000);
  const edited = require('../sketches/06-scheduling/watchdog.js');
  assert.match(fs.readFileSync(path.join(__dirname, '../sketches/06-scheduling/watchdog.js'), 'utf8'), /const EDIT = `\(module/);
  void edited;

  // the built-in policies are what the modules implement
  assert.deepStrictEqual(Object.keys(BUILTIN).sort(), ['lottery', 'mlfq', 'priority', 'rr', 'stride']);
  console.log('checks/06-scheduling.js: ok');
});
