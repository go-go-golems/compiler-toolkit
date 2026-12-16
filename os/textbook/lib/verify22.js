// lib/verify22.js — a model checker for OS-3-style schedulers (Chapter 22). It explores, breadth first, every state a
// small scheduler can reach under every workload of a given size, checks invariants in each state, and returns the
// shortest trace to the first state that breaks one.
//
//   const { check, scheduler, sizes, randomTest } = require('book:lib/verify22');
//   const model = scheduler({ weights: [300, 100], policy: P.priority, k: 8 });
//   const r = check(model);    // { ok, states, transitions, depth, byDepth, worst, invariant?, why?, trace? }
//
// The scheduler model is an abstraction of OS-3's kernel (lib/os3.js): processes are runnable (in the run queue) or
// blocked; one transition is one scheduling decision, in which the loaded policy picks a process, that process runs
// one slice, and then the workload decides whether it blocks and whether a wake-up arrives for some process. The
// policy is real code: a WebAssembly module run on the teaching machine (or on the host's engine) at every decision.
const { wat } = require('book:lib/wat');
const { decode, validate, Machine } = require('book:lib/machine');

/* ---------- the checker: breadth-first search over reachable states ---------- */
function check({ init, next, invariants, steps = {}, key }, { limit = 2000000, record = false } = {}) {
  const seen = new Map(), frontier = [], edges = record ? [] : null;
  const add = (s, parent, label, depth) => { const k = key(s); if (record && parent !== null) edges.push({ from: parent, to: k, label }); if (seen.has(k)) return; seen.set(k, { s, parent, label, depth }); frontier.push(k); };
  const graph = () => (record ? { nodes: frontier.map((k) => ({ key: k, ...seen.get(k) })), edges, expanded: 0 } : undefined);
  for (const s of init) add(s, null, 'start', 0);
  let transitions = 0, depth = 0; const byDepth = [];
  for (let head = 0; head < frontier.length; head++) {
    const k = frontier[head], node = seen.get(k);
    depth = node.depth; byDepth[depth] = (byDepth[depth] || 0) + 1;
    for (const [name, inv] of Object.entries(invariants)) {          // check every invariant in every state
      const why = inv(node.s);
      if (why !== true) return { ok: false, invariant: name, why, trace: trace(seen, k), states: seen.size, transitions, depth, byDepth, graph: graph(), bad: k, expanded: head };
    }
    for (const t of next(node.s)) {                                   // then expand it
      transitions++;
      if (t.error) return { ok: false, invariant: 'the policy makes a valid choice', why: t.error, trace: [...trace(seen, k), { label: t.label, s: null }], states: seen.size, transitions, depth, byDepth, graph: graph(), bad: k, expanded: head };
      for (const [name, rel] of Object.entries(steps)) {               // properties of transitions, such as refinement
        const why = rel(node.s, t.s, t.label);
        if (why !== true) return { ok: false, invariant: name, why, trace: [...trace(seen, k), { label: t.label, s: t.s }], states: seen.size, transitions, depth, byDepth, graph: graph(), bad: k, expanded: head };
      }
      add(t.s, k, t.label, node.depth + 1);
      if (seen.size > limit) throw new Error(`more than ${limit} states`);
    }
  }
  return { ok: true, states: seen.size, transitions, depth, byDepth, graph: graph(), expanded: frontier.length };
}
function trace(seen, k) { const out = []; for (let n = seen.get(k); n; n = n.parent === null ? null : seen.get(n.parent)) out.unshift({ label: n.label, s: n.s }); return out; }

/* ---------- the policy, run at every decision ---------- */
// A policy module is validated once, then called with the run queue written into its memory, as OS-3 does.
function policyRunner(src, engine = 'machine') {
  const bytes = typeof src === 'string' ? wat(src) : src;
  const mod = decode(bytes), v = validate(mod);
  if (!v.ok) throw new Error(`policy: ${v.error}`);
  const stats = { calls: 0, steps: 0 };
  if (engine === 'native') {
    const inst = new WebAssembly.Instance(new WebAssembly.Module(bytes), {});
    return { stats, pick(table) { const dv = new DataView(inst.exports.memory.buffer); table.forEach((e, j) => { dv.setInt32(16 * j, e.pid, true); dv.setInt32(16 * j + 4, e.weight, true); dv.setInt32(16 * j + 8, e.run, true); dv.setInt32(16 * j + 12, e.wait, true); }); stats.calls++; return inst.exports.pick(table.length, 0); } };
  }
  const m = new Machine(mod, {}, { fuel: Infinity });
  return { stats, pick(table) {
    const dv = m.view();
    table.forEach((e, j) => { dv.setInt32(16 * j, e.pid, true); dv.setInt32(16 * j + 4, e.weight, true); dv.setInt32(16 * j + 8, e.run, true); dv.setInt32(16 * j + 12, e.wait, true); });
    const s0 = m.counters.steps; m.call('pick', [table.length, 0]); m.run(10000);
    stats.calls++; stats.steps += m.counters.steps - s0;
    if (m.status !== 'done') return NaN;
    return m.result;
  } };
}

/* ---------- the scheduler model ---------- */
// State: { q: run queue (pids, longest-waiting first), blocked, timer, wait } with one entry per process in the last
// three. A process that blocks arms a timer, as one that sleeps with a timeout does. It is woken either by the event it
// waits for ('io') or by its timer, whichever comes first. The correct kernel disarms the timer when the process wakes
// and ignores a wake-up for a process that is not blocked. With `wakeBug` it does neither: a timer that fires after an
// I/O wake-up puts a runnable process into the run queue a second time.
function scheduler({ weights, policy, k = 8, wakeBug = false, engine = 'machine' }) {
  const n = weights.length, pids = weights.map((_, i) => i + 1), run = policyRunner(policy, engine);
  const copy = (s) => ({ q: s.q.slice(), blocked: s.blocked.slice(), timer: s.timer.slice(), wait: s.wait.slice() });
  const wake = (s, c, how) => {
    const t = copy(s);
    if (wakeBug) { if (how === 'timer') t.timer[c - 1] = false; }
    else { t.timer[c - 1] = false; if (!s.blocked[c - 1]) return t; }   // a wake-up for a runnable process is ignored
    t.blocked[c - 1] = false; t.q.push(c); t.wait[c - 1] = 0; return t;
  };
  const wakeups = (s) => { const w = []; for (const c of pids) { if (s.blocked[c - 1]) w.push([c, 'io']); if (s.timer[c - 1]) w.push([c, 'timer']); } return w; };
  return {
    n, weights, k, runner: run,
    init: [{ q: pids.slice(), blocked: pids.map(() => false), timer: pids.map(() => false), wait: pids.map(() => 0) }],
    key: (s) => `${s.q.join(',')}|${s.blocked.map((b) => +b).join('')}|${s.timer.map((b) => +b).join('')}|${s.wait.map((w, i) => (s.q.includes(i + 1) ? Math.min(w, k + 1) : 0)).join(',')}`,
    next(s) {
      const out = [];
      if (!s.q.length) { for (const [c, how] of wakeups(s)) out.push({ label: `idle; ${how} wakes ${c}`, s: wake(s, c, how) }); return out; }
      const table = s.q.map((pid) => ({ pid, weight: weights[pid - 1], run: 0, wait: s.wait[pid - 1] }));
      const i = run.pick(table);
      if (!(i >= 0 && i < s.q.length)) return [{ label: `pick returned ${i}`, error: `pick returned ${i} with ${s.q.length} runnable` }];
      const p = s.q[i], base = copy(s);
      base.q.splice(i, 1);
      for (const x of new Set(base.q)) base.wait[x - 1] = Math.min(base.wait[x - 1] + 1, k + 1);   // everyone else waited one slice
      base.wait[p - 1] = 0;
      for (const outcome of ['requeue', 'block']) {
        const t = copy(base);
        if (outcome === 'requeue') { if (!t.q.includes(p) || wakeBug) t.q.push(p); } else { t.blocked[p - 1] = true; t.timer[p - 1] = true; t.q = t.q.filter((x) => x !== p || wakeBug); }
        out.push({ label: `run ${p}; ${outcome}`, s: t });
        for (const [c, how] of wakeups(t)) out.push({ label: `run ${p}; ${outcome}; ${how} wakes ${c}`, s: wake(t, c, how) });
      }
      return out;
    },
    invariants: {
      'the run queue is a permutation of the runnable processes': (s) => {
        const seenQ = new Set();
        for (const x of s.q) { if (seenQ.has(x)) return `process ${x} is in the run queue twice`; if (s.blocked[x - 1]) return `blocked process ${x} is in the run queue`; seenQ.add(x); }
        for (const x of pids) if (!s.blocked[x - 1] && !seenQ.has(x)) return `runnable process ${x} is not in the run queue`;
        return true;
      },
      [`no runnable process waits more than ${k} slices`]: (s) => {
        for (const x of s.q) if (s.wait[x - 1] > k) return `process ${x} has waited ${s.wait[x - 1]} slices`;
        return true;
      },
    },
  };
}

/* ---------- the specification, and refinement ---------- */
// The specification of a scheduler, as a state machine over sets: some processes are runnable, the rest blocked. In one
// step a runnable process runs and stays runnable or blocks, and at most one blocked process becomes runnable. It says
// nothing about queues, policies or timers.
const spec = {
  valid: (a) => a.runnable.every((x) => !a.blocked.includes(x)),
  step(a, b) {
    if (!spec.valid(b)) return `${b.runnable.filter((x) => b.blocked.includes(x)).join(', ')} is both runnable and blocked`;
    const newlyBlocked = b.blocked.filter((x) => !a.blocked.includes(x)), woken = a.blocked.filter((x) => !b.blocked.includes(x));
    if (newlyBlocked.length > 1 || newlyBlocked.some((x) => !a.runnable.includes(x))) return 'more than the running process blocked';
    if (woken.length > 1) return 'more than one process woke';
    return true;
  },
};
// The abstraction function: what an implementation state means as a specification state.
const alpha = (s) => ({ runnable: [...new Set(s.q)].sort(), blocked: s.blocked.map((b, i) => (b ? i + 1 : 0)).filter(Boolean) });
// The model with the refinement check turned on: every implementation step must be a specification step, and the
// representation invariant (the permutation) may be switched off to see what the refinement check finds without it.
function refinement(model, { invariant = true } = {}) {
  const inv = invariant ? { 'the run queue is a permutation of the runnable processes': model.invariants['the run queue is a permutation of the runnable processes'] } : {};
  return { ...model, invariants: inv, steps: { 'every step refines a step of the specification': (s, t) => spec.step(alpha(s), alpha(t)) } };
}

// The worst wait any reachable state has, for a model that satisfies its invariants (an exhaustive measurement).
function worstWait(model) {
  let worst = 0; const m = { ...model, invariants: { w: (s) => { for (const x of s.q) worst = Math.max(worst, s.wait[x - 1]); return true; } } };
  const r = check(m); return { ...r, worst };
}

// Every workload up to a size: n = 1…maxN processes, each with a weight from `ws`.
function sizes(maxN, ws = [100, 200, 300]) {
  const out = [];
  for (let n = 1; n <= maxN; n++) { const rec = (pre) => { if (pre.length === n) { out.push(pre); return; } for (const w of ws) rec([...pre, w]); }; rec([]); }
  return out;
}

// Testing instead of checking: random walks through the same model, choosing each transition uniformly.
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function randomTest(model, { length = 20, seed = 1 } = {}) {
  const R = rng(seed); let s = model.init[0], worst = 0;
  for (let i = 0; i < length; i++) {
    for (const [name, inv] of Object.entries(model.invariants)) { const why = inv(s); if (why !== true) return { failed: name, why, at: i, worst }; }
    for (const x of s.q) worst = Math.max(worst, s.wait[x - 1]);
    const ts = model.next(s); if (!ts.length) break;
    const t = ts[Math.floor(R() * ts.length)]; if (t.error) return { failed: 'the policy makes a valid choice', why: t.error, at: i, worst };
    s = t.s;
  }
  for (const x of s.q) worst = Math.max(worst, s.wait[x - 1]);
  return { failed: null, worst };
}

module.exports = { check, trace, scheduler, policyRunner, worstWait, sizes, randomTest, rng, spec, alpha, refinement };
