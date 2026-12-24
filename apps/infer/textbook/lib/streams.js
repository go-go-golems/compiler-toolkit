// lib/streams.js: calls that may overlap. A call is { name, us, needs: [numbers of earlier calls] }. For Chapter 16.
//#region assign
// every call goes to the stream whose last call it needs, so that the
// two follow each other without waiting. If there is none, to a new
// stream, and if all are in use, to the one that has least to do
function assign(calls, streams) {
  const last = Array(streams).fill(null), busy = Array(streams).fill(0);
  return calls.map((c, i) => {
    let s = last.findIndex((l) => c.needs.includes(l));
    if (s < 0) s = last.indexOf(null);
    if (s < 0) s = busy.indexOf(Math.min(...busy));
    last[s] = i;
    busy[s] += c.us;
    return s;
  });
}
//#endregion
//#region before
// before[i] holds every call that is certainly finished when i starts:
// those it waits for, the one before it in its stream, and all that
// were finished before these
const previous = (stream, i) =>         // -1: the first in its stream
  stream.slice(0, i).lastIndexOf(stream[i]);
function before(calls, stream) {
  const sets = [];
  calls.forEach((c, i) => {
    const direct = [...c.needs, previous(stream, i)]
      .filter((k) => k >= 0);
    sets[i] = new Set(direct.flatMap((k) => [k, ...sets[k]]));
  });
  return sets;
}
//#endregion
//#region events
// a call has to wait for calls in other streams, unless something else
// already guarantees that they are finished
function events(calls, stream) {
  const sets = before(calls, stream), list = [];
  calls.forEach((c, i) => {
    const others = [previous(stream, i), ...c.needs];
    for (const k of c.needs)
      if (stream[k] !== stream[i]
        && !others.some((o) => o !== k && sets[o]?.has(k)))
        list.push({ from: k, to: i });
  });
  return list;
}
//#endregion
//#region timeline
// when each call starts and ends, if a wait costs `wait`
function timeline(calls, stream, { wait = 0 } = {}) {
  const waits = events(calls, stream), end = [], start = [];
  calls.forEach((c, i) => {
    const mine = waits.filter((w) => w.to === i);
    const ready = [previous(stream, i), ...mine.map((w) => w.from)]
      .filter((k) => k >= 0).map((k) => end[k]);
    start[i] = Math.max(0, ...ready) + wait * mine.length;
    end[i] = start[i] + c.us;
  });
  return { start, end, total: Math.max(...end), waits };
}
//#endregion
// the longest chain of calls that need each other: no number of streams is faster
function longest(calls) { const end = []; calls.forEach((c, i) => { end[i] = c.us + Math.max(0, ...c.needs.map((k) => end[k])); }); return Math.max(...end); }
//#region clash
// two blocks may share bytes only if everything that uses the one is
// certainly finished before anything that uses the other begins
function clash(p, q, sets) {
  const all = (first, then) =>
    then.every((t) => first.every((f) => sets[t].has(f)));
  return !all(p.uses, q.uses) && !all(q.uses, p.uses);
}
//#endregion
// as in Chapter 14, the largest first, each into the smallest gap; only the question who meets whom is another
function arena(blocks, sets) { const at = [], done = []; for (const b of blocks.map((_, i) => i).sort((x, y) => blocks[y].bytes - blocks[x].bytes || x - y)) { const others = done.filter((o) => clash(blocks[o], blocks[b], sets)).sort((o, p) => at[o] - at[p]); let free = 0, best = null; for (const o of others) { const gap = at[o] - free; if (gap >= blocks[b].bytes && !(best?.gap <= gap)) best = { gap, free }; free = Math.max(free, at[o] + blocks[o].bytes); } at[b] = best ? best.free : free; done.push(b); } return { at, bytes: Math.max(0, ...blocks.map((b, i) => at[i] + b.bytes)) }; }
// the blocks of a graph of lib/order.js: the result of call i is used by i itself and by its readers
const blocksOf = (nodes, order = nodes.map((_, i) => i)) => order.map((n, i) => ({ name: nodes[n].name, bytes: nodes[n].bytes, uses: [i, ...order.map((m, t) => (nodes[m].reads.includes(n) ? t : -1)).filter((t) => t >= 0)] }));
//#region tryOrder
// a machine that starts the calls in some order that the streams allow.
// Every byte remembers which call wrote it. Returns the first mistake
function tryOrder(calls, sets, blocks, at, random) {
  const bytes = [], done = new Set();
  while (done.size < calls.length) {
    const ready = calls.map((_, i) => i).filter((i) => !done.has(i)
      && [...sets[i]].every((k) => done.has(k)));
    const i = ready[Math.floor(random() * ready.length)];
    for (const k of calls[i].needs)
      for (let b = 0; b < blocks[k].bytes; b++)
        if (bytes[at[k] + b] !== k)
          return `${calls[i].name} reads ${calls[k].name} and finds `
            + `${calls[bytes[at[k] + b]].name}`;
    for (let b = 0; b < blocks[i].bytes; b++) bytes[at[i] + b] = i;
    done.add(i);
  }
  return null;
}
//#endregion
module.exports = { assign, before, events, timeline, longest, clash, arena, blocksOf, tryOrder, previous };
