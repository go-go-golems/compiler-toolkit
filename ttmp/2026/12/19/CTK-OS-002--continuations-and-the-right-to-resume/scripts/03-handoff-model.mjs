// Ticket study: every schedule of one hand-off, under two sets of rules, by breadth-first search.
//
//   first    doc 01 §7: FROZEN -> accept -> READY -> admit -> RUNNING; a start permission is sent once and never
//            again; alpha may cancel only while FROZEN
//   second   doc 02: PARKED -> admit -> RUNNING; one decision. An admit repeated by the worker that won gets the same
//            answer; alpha may take an unstarted process back
//
// The world: alpha has parked the process and sent the image. Beta has two workers racing for it. The network may lose
// and duplicate messages (budgets below); a worker may crash and not return. Two questions:
//   safety   does any schedule run the guest twice?
//   strands  is a state reachable from which no continuation runs the guest, although no worker that was running
//            it crashed? (A loss after the guest starts needs a checkpoint under either rules.)
// node 03-handoff-model.mjs
const NONE = '-';
const rules = {
  first: {
    start: { s: 'FROZEN', who: NONE, w: NONE },
    handle(a, m) {
      if (m.op === 'accept' && a.s === 'FROZEN') return [{ s: 'READY', who: 'beta', w: NONE }, 'accepted'];
      if (m.op === 'cancel' && a.s === 'FROZEN') return [{ s: 'READY', who: 'alpha', w: NONE }, 'yours'];
      if (m.op === 'accept') return [a, a.who === 'beta' && a.s === 'READY' ? 'accepted' : 'no'];
      if (m.op === 'cancel') return [a, a.who === 'alpha' && a.s === 'READY' ? 'yours' : 'no'];
      if (m.op === 'admit' && a.s === 'READY' && a.who === node(m.from)) return [{ s: 'RUNNING', who: a.who, w: m.from }, 'start'];
      return [a, 'no'];
    },
    asks: { staged: ['accept'], accepted: ['admit'] },
    alphaAsks: { parked: ['cancel'], yours: ['admit'] },
  },
  second: {
    start: { s: 'PARKED', who: 'beta', w: NONE },
    handle(a, m) {
      if (m.op === 'admit' && a.s === 'PARKED' && a.who === node(m.from)) return [{ s: 'RUNNING', who: a.who, w: m.from }, 'start'];
      if (m.op === 'admit' && a.s === 'RUNNING' && a.w === m.from) return [a, 'start'];
      if (m.op === 'cancel' && a.s === 'PARKED') return [{ s: 'PARKED', who: 'alpha', w: NONE }, 'yours'];
      return [a, 'no'];
    },
    asks: { staged: ['admit'] },
    alphaAsks: { parked: ['cancel'], yours: ['admit'] },
  },
};
const node = w => w[0] === 'a' ? 'alpha' : 'beta';
function explore(r, { lose, dup, crash, betaGone }) {
  // workers: a (alpha), b1, b2; each runs the guest at most once (its scheduler consumes one start)
  const init = { a: r.start, w: { a: 'parked', b1: 'staged', b2: 'staged' }, ran: 0, net: [], lose, dup, crash };
  const key = s => JSON.stringify([s.a, s.w, s.ran, s.net.map(m => `${m.from}${m.op ?? ''}${m.ans ?? ''}`).sort(), s.lose, s.dup, s.crash]);
  const states = new Map([[key(init), init]]), from = new Map(), queue = [init], edges = [];
  const same = (x, y) => x.from === y.from && x.op === y.op && x.ans === y.ans;
  while (queue.length) {
    const s = queue.shift(), ks = key(s), next = [], go = (label, f) => { const t = structuredClone(s); f(t); next.push([label, t]); };
    for (const w of ['a', 'b1', 'b2']) {
      const st = s.w[w], table = w === 'a' ? r.alphaAsks : r.asks;
      for (const op of table[st] ?? []) if (!s.net.some(m => m.from === w)) go(`${w} asks ${op}`, t => t.net.push({ from: w, op }));
      if (s.crash > 0 && w !== 'a' && st !== 'dead' && st !== 'ran') go(`${w} crashes`, t => { t.w[w] = 'dead'; t.crash--; });
    }
    s.net.forEach((m, i) => {
      const drop = t => t.net.splice(i, 1);
      if (s.lose > 0) go(`lost: ${m.from} ${m.op ?? m.ans}`, t => { drop(t); t.lose--; });
      if (s.dup > 0) go(`duplicated: ${m.from} ${m.op ?? m.ans}`, t => { t.net.push({ ...m }); t.dup--; });
      if (m.op) go(`authority answers ${m.from} ${m.op}`, t => { drop(t); const [a, ans] = r.handle(t.a, m); t.a = a; t.net.push({ from: m.from, ans }); });
      else go(`${m.from} hears ${m.ans}`, t => {
        drop(t); const st = t.w[m.from]; if (st === 'dead' || st === 'ran') return;
        if (m.ans === 'start') { t.w[m.from] = 'ran'; t.ran++; } else if (m.ans === 'accepted' && st === 'staged') t.w[m.from] = 'accepted'; else if (m.ans === 'yours') t.w[m.from] = 'yours';
      });
    });
    for (const [label, t] of next) { const kt = key(t); edges.push([ks, kt]); if (!states.has(kt)) { states.set(kt, t); from.set(kt, [ks, label]); queue.push(t); } }
  }
  const back = new Map(); for (const [x, y] of edges) (back.get(y) ?? back.set(y, []).get(y)).push(x);
  const good = new Set([...states].filter(([, s]) => s.ran > 0).map(([q]) => q)), work = [...good];
  while (work.length) for (const p of back.get(work.pop()) ?? []) if (!good.has(p)) { good.add(p); work.push(p); }
  const twice = [...states].filter(([, s]) => s.ran > 1), stuck = [...states].filter(([q, s]) => !good.has(q) && !(s.a.s === 'RUNNING' && s.w[s.a.w] === 'dead'));
  const path = q => { const out = []; while (from.has(q)) { const [p, l] = from.get(q); out.unshift(l); q = p; } return out; };
  return { states: states.size, twice: twice.length, stuck: stuck.length, why: stuck.length ? path(stuck[0][0]) : [] };
}
const worlds = { 'no faults': { lose: 0, dup: 0, crash: 0 }, 'one loss': { lose: 1, dup: 0, crash: 0 }, 'one duplicate': { lose: 0, dup: 1, crash: 0 }, 'both beta workers gone': { lose: 0, dup: 0, crash: 2 }, 'two losses, a duplicate, a crash': { lose: 2, dup: 1, crash: 1 } };
console.log('rules\tworld\tstates\tran_twice\tstranded\tshortest strand');
for (const [name, r] of Object.entries(rules)) for (const [world, w] of Object.entries(worlds)) { const x = explore(r, w); console.log([name, world, x.states, x.twice, x.stuck, x.why.join('; ') || '-'].join('\t')); }
