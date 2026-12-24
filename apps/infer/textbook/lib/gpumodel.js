// lib/gpumodel.js: a GPU on paper. It runs a kernel written as a JavaScript generator, one thread per generator, and counts
// steps by four rules that hold for every GPU of today in some form:
//   1. threads run in groups of `width`; a group executes one instruction at a time, together;
//   2. threads of a group that want different instructions take turns, and the others wait;
//   3. an access to the large memory costs one step per different line of 64 bytes that the group touches;
//   4. arithmetic and accesses to the memory of the workgroup cost one step.
// A kernel yields what it does: { op: 'load', at }, { op: 'store', at }, { op: 'local' }, { op: 'math', n }, { op: 'wait' }.
const LINE = 16;                                                   // numbers in a line of 64 bytes
//#region group
// run the threads of one group until all are done or waiting
function runGroup(threads, count) {
  for (;;) {
    const active = threads.filter((t) => !t.done && !t.waiting);
    if (!active.length) return;
    // the instruction the first active thread wants, and who joins it
    const now = active[0].wants, key = `${now.op} ${now.id ?? ''}`;
    const joined = active.filter((t) =>
      `${t.wants.op} ${t.wants.id ?? ''}` === key);
    const far = now.op === 'load' || now.op === 'store';
    const lines = new Set(joined.map((t) =>
      `${t.wants.of ?? ''} ${Math.floor(t.wants.at / LINE)}`));
    const steps = far ? lines.size : now.op === 'wait' ? 0 : now.n ?? 1;
    count(now, joined, steps, lines);
    for (const t of joined) {
      if (now.op === 'wait') t.waiting = true;
      else advance(t);
    }
  }
}
//#endregion
const advance = (t) => { const r = t.run.next(); t.done = r.done; t.wants = r.value; };
// kernel({ t, group, id: [x, y] }) is a generator. shape: [columns, rows] of one workgroup; groups: how many of them
function simulate(kernel, { shape: [WX, WY = 1], groups: [GX, GY = 1], width = 16, order = (g) => g, log = null }) {
  const total = { steps: 0, lines: 0, waits: 0, busy: 0, threads: 0, byOp: {} };
  for (let gy = 0; gy < GY; gy++) for (let gx = 0; gx < GX; gx++) {
    const threads = Array.from({ length: WX * WY }, (_, t) => ({ t, run: kernel({ t, group: [gx, gy], id: [gx * WX + t % WX, gy * WY + Math.floor(t / WX)] }), waiting: false })); threads.forEach(advance); total.threads += threads.length;
    const parts = Array.from({ length: Math.ceil(threads.length / width) }, (_, i) => threads.slice(i * width, (i + 1) * width));
    while (threads.some((t) => !t.done)) { for (const p of order(parts)) runGroup(p, (now, joined, steps, lines) => { total.steps += steps; total.busy += steps * joined.length; total.byOp[now.op] = (total.byOp[now.op] || 0) + steps; if (now.op === 'load' || now.op === 'store') total.lines += lines.size; if (log) log({ group: parts.indexOf(p), op: now.op, steps, threads: joined.map((t) => t.t), at: joined.map((t) => t.wants.at), of: now.of, id: now.id }); }); if (threads.some((t) => t.waiting)) { total.waits++; for (const t of threads) if (t.waiting) { t.waiting = false; advance(t); } } }
  }
  total.use = total.busy / (total.steps * width); return total;                       // share of the lanes that did something
}
// the four kernels, and variants, as generators over ordinary arrays
const K = {
  relu: (x, y) => function* ({ id: [i] }) { yield { op: 'load', of: 'x', at: i }; const v = x[i]; yield { op: 'math' }; yield { op: 'store', of: 'y', at: i }; y[i] = Math.max(0, v); },
  columns: (x, y, M, N) => function* ({ id: [i] }) { const at = (i % M) * N + Math.floor(i / M); yield { op: 'load', of: 'x', at }; const v = x[at]; yield { op: 'math' }; yield { op: 'store', of: 'y', at: i }; y[i] = Math.max(0, v); },
  // cheap for negative numbers, twenty steps of arithmetic for the others
  branch: (x, y) => function* ({ id: [i] }) { yield { op: 'load', of: 'x', at: i }; const v = x[i]; if (v < 0) { yield { op: 'math', id: 'cheap' }; } else { yield { op: 'math', id: 'costly', n: 20 }; } yield { op: 'store', of: 'y', at: i }; y[i] = v < 0 ? 0 : v; },
  transpose: (x, y, M, N) => function* ({ id: [c, r] }) { if (r >= M || c >= N) return; yield { op: 'load', of: 'x', at: r * N + c }; const v = x[r * N + c]; yield { op: 'store', of: 'y', at: c * M + r }; y[c * M + r] = v; },
  // each thread loads one number in the order of x, puts it down in the workgroup's memory, and stores another in the order of y
  transposeTiled: (x, y, M, N, W, local = {}) => function* ({ t, group: [gx, gy] }) { const L = (local[`${gx},${gy}`] ||= []), r = Math.floor(t / W), c = t % W; yield { op: 'load', of: 'x', at: (gy * W + r) * N + gx * W + c }; const v = x[(gy * W + r) * N + gx * W + c]; yield { op: 'local' }; L[r * W + c] = v; yield { op: 'wait' }; yield { op: 'local' }; const u = L[c * W + r]; yield { op: 'store', of: 'y', at: (gx * W + r) * M + gy * W + c }; y[(gx * W + r) * M + gy * W + c] = u; },
  sum: (x, y, W, barrier = true, local = {}) => function* ({ t, group: [g] }) { const p = (local[g] ||= []); yield { op: 'load', of: 'x', at: g * W + t }; p[t] = x[g * W + t] ?? 0; yield { op: 'local' }; if (barrier) yield { op: 'wait' }; for (let h = W / 2; h >= 1; h /= 2) { if (t < h) { yield { op: 'local', id: h }; const u = p[t + h]; yield { op: 'math', id: h }; p[t] += u ?? NaN; } if (barrier) yield { op: 'wait' }; } if (t === 0) { yield { op: 'store', of: 'y', at: g }; y[g] = p[0]; } },
  matmul: (a, b, y, M, KK, N, flip = false) => function* ({ id }) { const [j, i] = flip ? [id[1], id[0]] : id; if (i >= M || j >= N) return; let s = 0; for (let k = 0; k < KK; k++) { yield { op: 'load', of: 'a', at: i * KK + k }; yield { op: 'load', of: 'b', at: k * N + j }; yield { op: 'math' }; s += a[i * KK + k] * b[k * N + j]; } yield { op: 'store', of: 'y', at: i * N + j }; y[i * N + j] = s; },
};
module.exports = { simulate, K, LINE };
// a tile of W x W results per workgroup: load a tile of a and one of b into the shared memory, multiply there, go on
K.matmulTiled = (a, b, y, M, KK, N, W, local = {}) => function* ({ t, group: [gx, gy] }) { const m = (local[`${gx},${gy}`] ||= { a: [], b: [] }), r = Math.floor(t / W), c = t % W; let s = 0; for (let k0 = 0; k0 < KK; k0 += W) { const pa = (gy * W + r) * KK + k0 + c, pb = (k0 + r) * N + gx * W + c; yield { op: 'load', of: 'a', at: pa }; m.a[t] = a[pa]; yield { op: 'load', of: 'b', at: pb }; m.b[t] = b[pb]; yield { op: 'wait' }; for (let k = 0; k < W; k++) { yield { op: 'local' }; const u = m.a[r * W + k], v = m.b[k * W + c]; yield { op: 'math' }; s += u * v; } yield { op: 'wait' }; } const p = (gy * W + r) * N + gx * W + c; yield { op: 'store', of: 'y', at: p }; y[p] = s; };
