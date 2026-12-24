// lib/serve.js: requests that come at random times, and a machine that answers them alone or in batches. Times in µs. For Chapter 16.
const { percentile } = require('book:lib/bench');
//#region arrivals
// n requests with `rate` per second on average, each at a random time
// that does not depend on the others
function arrivals(rate, n, random) {
  const times = []; let t = 0;
  for (let i = 0; i < n; i++)
    times.push(t += -Math.log(1 - random()) * 1e6 / rate);
  return times;
}
//#endregion
//#region serve
// time(n): how long a batch of n takes. most: the largest batch.
// wait: how long the first request may wait for others
function serve(arrivals, { time, most = 1, wait = 0 }) {
  const batches = []; let free = 0, i = 0;
  while (i < arrivals.length) {
    const full = arrivals[i + most - 1] ?? Infinity;
    const start = Math.max(free, Math.min(full, arrivals[i] + wait));
    let n = 1;
    while (n < most && arrivals[i + n] <= start) n++;
    free = start + time(n);
    batches.push({ first: i, n, start, end: free });
    i += n;
  }
  return batches;
}
//#endregion
const latencies = (times, batches) => batches.flatMap((b) => Array.from({ length: b.n }, (_, k) => b.end - times[b.first + k]));
function facts(times, batches) { const l = latencies(times, batches).slice(Math.floor(times.length / 10)).sort((a, b) => a - b); return { p50: percentile(l, 0.5), p99: percentile(l, 0.99), batch: times.length / batches.length, busy: batches.reduce((s, b) => s + b.end - b.start, 0) / (batches.at(-1).end - times[0]) }; }
//#region highest
// the highest rate at which 99 of 100 requests are answered within
// `limit` µs: halve the interval until it is small. newRandom() makes
// a generator, so that every rate is tried with the same luck
function highest(policy, limit, newRandom, n = 20000) {
  let low = 0, high = 1e6 * policy.most / policy.time(policy.most);
  while (high - low > 0.005 * high) {
    const rate = (low + high) / 2, times = arrivals(rate, n, newRandom());
    const ok = facts(times, serve(times, policy)).p99 <= limit;
    if (ok) low = rate; else high = rate;
  }
  return low;
}
//#endregion
//#region threads
// the same queue with several threads, which take one request each.
// time(): how long a request takes. Returns the latencies
function threads(times, count, time) {
  const free = new Array(count).fill(0);
  return times.map((t) => {
    const k = free.indexOf(Math.min(...free));
    free[k] = Math.max(free[k], t) + time();
    return free[k] - t;
  });
}
//#endregion
module.exports = { arrivals, serve, latencies, facts, highest, threads };
