// lib/steps.js: many texts at once, with a batch that is formed once or at every step. For Chapter 19.
//#region steps
// requests: { at, read, write }: when it comes, how many characters it
// brings, how many it wants. cost(read, texts): µs for one step.
// refill: may a new text take a free seat while the others go on?
function steps(requests, { seats, cost, refill }) {
  const waiting = requests.map((r, id) => ({ ...r, id }));
  const done = [], log = [];
  let now = 0, active = [];
  while (waiting.length || active.length) {
    if (!active.length) now = Math.max(now, waiting[0].at);
    let read = 0;
    if (refill || !active.length)
      while (active.length < seats && waiting[0]?.at <= now) {
        const r = waiting.shift();
        active.push({ ...r, left: r.write, start: now });
        read += r.read;
      }
    const took = cost(read, active.length);
    log.push({ start: now, end: now + took, read,
      active: active.map((r) => ({ ...r })) });
    now += took;
    for (const r of active) {
      if (r.left === r.write) r.first = now;
      if (--r.left === 0) done.push({ ...r, end: now });
    }
    // without refill a finished text keeps its seat until all are done
    active = refill ? active.filter((r) => r.left > 0)
      : active.some((r) => r.left > 0) ? active : [];
  }
  return { done, log, end: now };
}
//#endregion
// requests at random times, with lengths of which most are short and a few are long
const requests = (n, { every, read, write, most = 2000 }, random) => { let at = 0; const len = (mean) => Math.min(most, 1 + Math.floor(-Math.log(1 - random()) * mean)); return Array.from({ length: n }, () => ({ at: (at += -Math.log(1 - random()) * every), read: len(read), write: len(write) })); };
// characters per second, seats that did something, and the times that a client sees
function facts({ done, log, end }) { const sorted = (f) => done.map(f).sort((a, b) => a - b), p = (l, q) => l[Math.min(l.length - 1, Math.ceil(q * l.length) - 1)], first = sorted((r) => r.first - r.at), each = sorted((r) => (r.end - r.at) / r.write), written = done.reduce((n, r) => n + r.write, 0); return { perSecond: written / (end - done.reduce((m, r) => Math.min(m, r.at), Infinity)) * 1e6, first50: p(first, 0.5), first99: p(first, 0.99), each50: p(each, 0.5), each99: p(each, 0.99), useful: written / log.reduce((s, l) => s + l.active.length, 0), batch: log.reduce((s, l) => s + l.active.length, 0) / log.length }; }
// which text sits where: [{ step, seat, id, writes }], for drawing
const seating = (log, seats) => { const at = new Array(seats).fill(null), out = []; log.forEach((l, step) => { const ids = l.active.map((r) => r.id); at.forEach((id, n) => { if (id !== null && !ids.includes(id)) at[n] = null; }); for (const r of l.active) { let n = at.indexOf(r.id); if (n < 0) { n = at.indexOf(null); at[n] = r.id; } out.push({ step, seat: n, id: r.id, writes: r.left > 0 }); } }); return out; };
module.exports = { steps, requests, facts, seating };
