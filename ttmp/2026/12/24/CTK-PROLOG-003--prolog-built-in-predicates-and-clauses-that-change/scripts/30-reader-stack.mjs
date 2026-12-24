// The design of the store before any of it is compiled: a stack of the calls that are still reading, against a model that
// remembers for each call the whole list of clauses that it has to see.  node 30-reader-stack.mjs [runs]
// Checked at every step: a call reads exactly the clauses of its beginning; nothing that was given back is read; and what no
// call can read any more has been given back.
import assert from 'node:assert/strict';

function machine(preds) {
  const procs = Array.from({ length: preds }, () => ({ first: null, last: null, reader: null }));
  const choices = [], readers = [];                       // the choice stack; the readers in the order in which they began
  let now = 0, worst = 0;
  const live = r => r.at < choices.length && choices[r.at] === r.frame;
  const drop = c => {                                     // take a record out of its list and give it back
    const { proc } = c;
    if (c.prev) c.prev.next = c.next;
    if (c.next) c.next.prev = c.prev; else proc.last = c.prev;
    c.freed = true;
  };
  const pop = () => { const r = readers.pop(); r.pushed = false; r.proc.reader = r.before; r.waiting.forEach(drop); };
  const settle = () => { while (readers.length && !live(readers.at(-1))) pop(); };      // forget the calls whose choice point is gone
  const visible = (c, t) => { for (; c; c = c.next) { assert(!c.freed, 'a record that was given back is read'); if (c.born <= t && t < c.died) return c; } return null; };
  /** `next` is the clause behind c that the call will read, if it comes back */
  const take = (c, next, r) => {
    if (!next) return c;
    const frame = { next, r };
    choices.push(frame);
    if (r.pushed) while (readers.at(-1) !== r) pop();     // the same call goes on: what waits for it goes on waiting
    else {
      const before = r.proc.reader, j = before?.jump;
      r.before = before; r.depth = before ? before.depth + 1 : 1;
      r.jump = j && before.depth - j.depth === j.depth - (j.jump?.depth ?? 0) ? j.jump : before;
      r.proc.reader = r; r.pushed = true; readers.push(r);
    }
    r.at = choices.length - 1; r.frame = frame;
    return c;
  };
  return {
    choices, procs, settle,
    add(p, atEnd) {
      const proc = procs[p], c = { proc, born: ++now, died: Infinity, next: null, prev: null };
      if (atEnd || !proc.first) { c.prev = proc.last; if (proc.last) proc.last.next = c; proc.last = c; proc.first ??= c; }
      else { const f = proc.first; c.next = f; c.prev = f.prev; if (f.prev) f.prev.next = c; f.prev = c; proc.first = c; }
      return c;
    },
    call(p) { settle(); const proc = procs[p], c = visible(proc.first, now); return c && take(c, visible(c.next, now), { proc, now, waiting: [] }); },
    /** back into the newest choice point */
    again() { const { next, r } = choices.pop(); return take(next, visible(next.next, r.now), r); },
    cut(depth) { choices.length = depth; },
    erase(c) {
      if (c.died !== Infinity) return;
      c.died = ++now;
      const { proc } = c;
      if (proc.first === c) { let f = c.next; while (f && f.died !== Infinity) f = f.next; proc.first = f; }
      settle();
      let x = proc.reader, n = 0;
      if (!x || x.now < c.born) return drop(c);
      for (;;) { n++; if (x.jump && x.jump.now >= c.born) x = x.jump; else if (x.before && x.before.now >= c.born) x = x.before; else break; }
      worst = Math.max(worst, n);
      x.waiting.push(c);                                  // the oldest call that can read it is the last one to go
    },
    get worst() { return worst; },
  };
}

const random = seed => () => { seed = seed + 0x6d2b79f5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 2 ** 32; };
const runs = Number(process.argv[2] ?? 2000), count = { calls: 0, again: 0, cuts: 0, erased: 0, waited: 0 };
for (let seed = 1; seed <= runs; seed++) {
  // now: the clauses of each predicate. expect: for each choice point what its call has still to read
  const next = random(seed), int = n => Math.floor(next() * n), m = machine(3), now = [[], [], []], all = [], expect = [], some = 1 + int(20);
  for (let i = 0; i < 300; i++) {
    const x = next(), p = int(3);
    if (x < .3) { const atEnd = next() < .7, c = m.add(p, atEnd); all.push(c); if (atEnd) now[p].push(c); else now[p].unshift(c); }
    else if (x < .5) {
      const want = [...now[p]];
      assert.equal(m.call(p), want.shift() ?? null);
      if (want.length) expect.push(want);
      count.calls++;
    } else if (x < .65 && expect.length) {
      const want = expect.pop();
      assert.equal(m.again(), want.shift());
      if (want.length) expect.push(want);
      count.again++;
    } else if (x < .68 && expect.length) { expect.length = Math.max(0, expect.length - 1 - int(some)); m.cut(expect.length); count.cuts++; }
    else if (all.length) {                                // a clause of the program, or one that a waiting call has still to read
      const from = next() < .5 && expect.length ? expect[int(expect.length)] : now[p], c = from[int(from.length)];
      if (!c || c.died !== Infinity) continue;
      m.erase(c);
      count.erased++;
      if (!c.freed) count.waited++;
      const k = m.procs.indexOf(c.proc);
      now[k] = now[k].filter(d => d !== c);
    }
    m.settle();
    const needed = new Set([...now.flat(), ...expect.flat()]);
    for (const c of all) if (c.freed) assert(!needed.has(c), `run ${seed}, step ${i}: given back too early`);
    // A call that goes on keeps what waits for it until it is gone, also what it has read itself.
    const reading = new Set(m.choices.map(f => f.r)), may = c => [...reading].some(r => r.proc === c.proc && c.born <= r.now && r.now < c.died);
    for (const c of all) if (!c.freed) assert(needed.has(c) || may(c), `run ${seed}, step ${i}: given back too late`);
  }
}
console.log(`${runs} runs agree:`, JSON.stringify(count));

// The worst case for the search: n calls of one predicate are open, and each of them has removed a clause that all of them see.
for (const n of [100, 10000, 1000000]) {
  const m = machine(1), clauses = Array.from({ length: n + 1 }, () => m.add(0, true));
  for (let i = 0; i < n; i++) m.erase(m.call(0));
  console.log(`${n} open calls: at most ${m.worst} steps to the call that a clause waits for`);
  m.cut(0); m.settle();
  assert.equal(clauses.filter(c => c.freed).length, n);
}
