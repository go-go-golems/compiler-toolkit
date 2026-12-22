// lib/server.js: a small server. Several threads, each with a context of the same engine, take requests from one queue. For Chapter 20.
// Runs in Node: the threads are workers, and everything they share lies in shared memory. node lib/server.js is the program of a worker.
const T = require('worker_threads'), R = require('book:lib/runtime');
//#region thread
// what every thread does. at[i]: when request i comes. next: the number
// of the next request that nobody has taken. done[i]: when i is answered
function thread(context, { at, next, done, picture, answer, now }) {
  for (;;) {
    const i = Atomics.add(next, 0, 1);      // take a number
    if (i >= at.length) return;
    while (now() < at[i]);                  // it has not come yet
    const scores = context.run(picture(i));
    answer[i] = scores.indexOf(Math.max(...scores));
    done[i] = now();
  }
}
//#endregion
// a kernel says in one bit whether its memory is shared between threads
const sharing = (file) => { const h = R.header(file), g = file.slice(); for (const [at, len] of h.kernels) { const k = g.subarray(h.start + at, h.start + at + len), i = Buffer.from(k).indexOf(Buffer.from([6, ...Buffer.from('memory'), 2, 1])); k[i + 8] = 3; } return g; };
const shared = (Kind, n) => new Kind(new SharedArrayBuffer(n * Kind.BYTES_PER_ELEMENT)), base = T.workerData?.base ?? performance.timeOrigin, now = () => 1000 * (performance.timeOrigin - base + performance.now()); // µs since the main thread began, the same clock in all threads
const answers = (w) => new Promise((ok, no) => { w.once('message', (m) => { w.off('error', no); ok(m); }); w.once('error', no); });
/** start({ file, threads, pictures }) → { run(times) → { done, answer }, stop() }. pictures: Float32Array with `size` numbers for each; times in µs */
async function start({ file, threads = 1, pictures, size = 1024 }) {
  const memory = new WebAssembly.Memory({ initial: 32, maximum: 1024, shared: true }), e = R.open(sharing(file), { memory, check: false }), all = shared(Float32Array, pictures.length); all.set(pictures);
  const ws = Array.from({ length: threads }, (_, i) => new T.Worker(__filename, { execArgv: ['-r', require.resolve('../measure/setup.js')], workerData: { base, head: e.head, modules: e.modules, memory, weights: e.weights, next: e.next + i * R.up(e.head.arena), all, size } })); await Promise.all(ws.map(answers));
  return { async run(times) { const n = times.length, at = shared(Float64Array, n), done = shared(Float64Array, n), answer = shared(Int32Array, n), next = shared(Int32Array, 1), begin = now() + 5000; times.forEach((t, i) => { at[i] = begin + t; }); ws.forEach((w) => w.postMessage({ at, done, answer, next })); await Promise.all(ws.map(answers)); return { latency: Array.from(done, (d, i) => d - at[i]), answer: [...answer] }; }, stop: () => Promise.all(ws.map((w) => w.terminate())) };
}
if (!T.isMainThread && T.workerData?.modules) {
  const { all, size, base: _, ...e } = T.workerData, context = R.context({ ...e, kernels: R.instantiate(e.modules, e.memory) }), count = all.length / size, picture = (i) => all.subarray(size * (i % count), size * (i % count + 1)); for (let i = 0; i < 400; i++) context.run(picture(i)); T.parentPort.postMessage('ready');
  T.parentPort.on('message', (m) => { thread(context, { ...m, picture, now }); T.parentPort.postMessage('done'); });
}
module.exports = { start, thread, sharing };
