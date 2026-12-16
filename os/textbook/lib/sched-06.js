// lib/sched-06.js — the experiments of Chapter 6, shared by its figures, sketches and check: the workload of §6.4,
// the race of five policies on it (§6.6), the proportional-share run of lottery against stride, and the watchdog runs
// of §6.8. Everything is computed by OS-3 (lib/os3.js) on the teaching machine.
const { wat } = require('book:lib/wat');
const P = require('book:lib/programs'), Q = require('book:lib/programs-06');
const { OS3, metrics } = require('book:lib/os3');

// The workload: two long jobs, an interactive process and a short job that arrives late. `need` is what each costs
// in steps when it runs alone.
const WORKLOAD = [
  { name: 'A', src: () => Q.job('A', 150), arrive: 0, weight: 100, need: 8 * 150 + 10, kind: 'job' },
  { name: 'B', src: () => Q.job('B', 100), arrive: 0, weight: 100, need: 8 * 100 + 10, kind: 'job' },
  { name: 'C', src: () => Q.chat('C', 6, 0, 200), arrive: 0, weight: 300, kind: 'chat', requests: 6, nap: 200 },
  { name: 'D', src: () => Q.job('D', 40), arrive: 400, weight: 200, need: 8 * 40 + 10, kind: 'job' },
];
function load(k, w = WORKLOAD) { for (const p of w) k.spawn(p.name, wat(p.src()), { arrive: p.arrive, weight: p.weight }); return k; }
const POLICIES = ['rr', 'priority', 'mlfq', 'lottery', 'stride'];
const NAMES = { rr: 'round-robin', priority: 'priority', mlfq: 'MLFQ', lottery: 'lottery', stride: 'stride' };
function race(policy, { quantum = 50, seed = 1, limit = 20000 } = {}) {
  const r = load(new OS3({ policy, quantum, seed })).run(limit);
  return { ...r, m: metrics(r) };
}
// Three processes that never end, with weights 300, 200 and 100: the share each gets, and the largest error against
// its entitlement (in quanta) after every slice.
function proportional(policy, { seed = 1, steps = 30000, quantum = 50, weights = [300, 200, 100] } = {}) {
  const k = new OS3({ policy, quantum, seed });
  weights.forEach((w, i) => k.spawn('XYZ'[i], wat(P.spin), { weight: w }));
  const r = k.run(steps), total = weights.reduce((a, b) => a + b, 0), got = weights.map(() => 0), err = [];
  for (const s of r.slices) { got[s.pid - 1] += s.end - s.start; err.push(Math.max(...weights.map((w, i) => Math.abs(got[i] - (s.end * w) / total))) / quantum); }
  return { got, err, shares: got.map((g) => g / steps), slices: r.slices.length };
}
// The watchdog: each loaded policy on the workload, and the priority policy with a high-weight process that never ends.
const LOADED = ['priority', 'lottery', 'stride', 'weighted', 'forever', 'beyond'];
function loaded(name, { quantum = 50, timeout = 2000, policyFuel = 1000, limit = 20000, src } = {}) {
  const r = load(new OS3({ policy: wat(src || Q[name]), quantum, timeout, policyFuel, name })).run(limit);
  return { ...r, m: metrics(r) };
}
const HOGGED = [
  { name: 'A', src: () => Q.job('A', 150), arrive: 0, weight: 100 },
  { name: 'H', src: () => P.spin, arrive: 0, weight: 300 },
  { name: 'C', src: () => Q.chat('C', 6, 0, 200), arrive: 0, weight: 200 },
];
function hogged({ quantum = 50, timeout = 1000, limit = 4000, src = Q.priority, policyFuel = 1000 } = {}) {
  return load(new OS3({ policy: wat(src), quantum, timeout, policyFuel, name: 'priority' }), HOGGED).run(limit);
}
module.exports = { WORKLOAD, HOGGED, POLICIES, NAMES, LOADED, load, race, proportional, loaded, hogged };
// The steps one decision costs a loaded policy with n runnable processes of weight 100, for each random number r
// in rs (only lottery depends on r).
function decisionCost(src, n, rs = [0]) {
  const { OS3 } = require('book:lib/os3');
  return rs.map((r) => {
    const k = new OS3({ policy: wat(src), charge: false });
    for (let i = 0; i < n; i++) k.spawn('S' + i, wat(P.spin), { weight: 100 });
    k.admit(); k.rand = () => r;
    return k.choose().steps;
  });
}
module.exports.decisionCost = decisionCost;
