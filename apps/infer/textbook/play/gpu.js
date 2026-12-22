// The GPU playground: the reader's kernel, on the GPU on paper or on the reader's own GPU, compared with the definition.
const { simulate, K, LINE } = require('book:lib/gpumodel'), W = require('book:lib/wgsl'), G = require('book:lib/gpu'), I = require('book:lib/ir4'), { randomTensor } = require('book:lib/netlang'), { tensor, size } = require('book:lib/tensor');
exports.meta = {
  title: 'Write a GPU kernel', chapters: [5], about: 'Write a kernel for the GPU on paper, which counts steps, or for your own GPU, which is timed. Each result is compared with the definition of the operation.',
  short: 'Threads, lines and barriers: write a kernel, on paper or on your own GPU.',
  goals: ['On paper: a transpose with fewer than 1,100 steps.', 'On paper: a relu that needs more than 4,000 steps and is still right.', 'On paper: a sum that is right in one order of the groups and wrong in another.', 'On your GPU: a matmul at least twice as fast as the book’s.'],
};
const HEAD = '// one thread. t: its number in the workgroup; id: [column, row];\n// group: the workgroup. Say what you do with yield, then do it.\n';
const PAPER = {
  relu: { 'the book’s': `const shape = [64, 1];\n${HEAD}function* kernel({ t, id: [i] }, x, y) {\n  yield { op: 'load', of: 'x', at: i };\n  const v = x[i];\n  yield { op: 'math' };\n  yield { op: 'store', of: 'y', at: i };\n  y[i] = Math.max(v, 0);\n}`, 'a branch': `const shape = [64, 1];\n${HEAD}function* kernel({ t, id: [i] }, x, y) {\n  yield { op: 'load', of: 'x', at: i };\n  const v = x[i];\n  if (v < 0) yield { op: 'math', id: 'cheap' };\n  else yield { op: 'math', id: 'costly', n: 20 };\n  yield { op: 'store', of: 'y', at: i };\n  y[i] = v < 0 ? 0 : v;\n}` },
  transpose: { 'the book’s': `// try [64, 1], [16, 4], [4, 16], [1, 64]\nconst shape = [8, 8];\n${HEAD}function* kernel({ id: [column, row] }, x, y) {\n  const from = row * N + column, to = column * M + row;\n  yield { op: 'load', of: 'x', at: from };\n  const v = x[from];\n  yield { op: 'store', of: 'y', at: to };\n  y[to] = v;\n}`, 'through the workgroup’s memory': `const shape = [8, 8], W = 8;\n${HEAD}function* kernel({ t, id: [column, row], group: [gx, gy], local }, x, y) {\n  const r = Math.floor(t / W), c = t % W;\n  yield { op: 'load', of: 'x', at: row * N + column };\n  const v = x[row * N + column];\n  yield { op: 'local' };\n  local[r * W + c] = v;\n  yield { op: 'wait' };           // until all have loaded\n  yield { op: 'local' };\n  const u = local[c * W + r];     // what another thread loaded\n  const to = (gx * W + r) * M + gy * W + c;\n  yield { op: 'store', of: 'y', at: to };\n  y[to] = u;\n}` },
  sum: { 'the book’s': `// y[g] is the sum of the g-th part of 64 numbers\nconst shape = [64, 1];\n${HEAD}function* kernel({ t, id: [i], group: [g], local }, x, y) {\n  yield { op: 'load', of: 'x', at: i };\n  local[t] = x[i];\n  yield { op: 'wait' };\n  for (let half = 32; half >= 1; half /= 2) {\n    if (t < half) {\n      yield { op: 'local', id: half };\n      const other = local[t + half];\n      yield { op: 'math', id: half };\n      local[t] += other;\n    }\n    yield { op: 'wait' };          // take this line away\n  }\n  if (t === 0) {\n    yield { op: 'store', of: 'y', at: g };\n    y[g] = local[0];\n  }\n}` },
  matmul: { 'the book’s': `const shape = [16, 4];\n${HEAD}function* kernel({ id: [j, i] }, a, b, y) {\n  let sum = 0;\n  for (let k = 0; k < K; k++) {\n    yield { op: 'load', of: 'a', at: i * K + k };\n    yield { op: 'load', of: 'b', at: k * N + j };\n    yield { op: 'math' };\n    sum += a[i * K + k] * b[k * N + j];\n  }\n  yield { op: 'store', of: 'y', at: i * N + j };\n  y[i * N + j] = sum;\n}` },
};
const strip = (k) => k.code.replace(/^const .*\n/gm, '').trim();
const LOCAL = `@group(0) @binding(0) var<storage, read> a: array<f32>;
@group(0) @binding(1) var<storage, read> b: array<f32>;
@group(0) @binding(2) var<storage, read_write> y: array<f32>;
const T = 16u;                        // tiles of T x T numbers
var<workgroup> A: array<f32, 256>;
var<workgroup> B: array<f32, 256>;

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) id: vec3u,
        @builtin(local_invocation_id) me: vec3u,
        @builtin(workgroup_id) g: vec3u) {
  var sum = 0.0;
  for (var k0 = 0u; k0 < K; k0 += T) {
    // load a tile of a and a tile of b into the shared memory
    let r = me.y; let c = me.x;
    let ai = g.y * T + r; let ak = k0 + c;
    let bk = k0 + r;      let bj = g.x * T + c;
    A[r * T + c] = select(0.0, a[ai * K + ak], ai < M && ak < K);
    B[r * T + c] = select(0.0, b[bk * N + bj], bk < K && bj < N);
    workgroupBarrier();
    for (var k = 0u; k < T; k++) { sum += A[r * T + k] * B[k * T + c]; }
    workgroupBarrier();
  }
  if (id.y < M && id.x < N) { y[id.y * N + id.x] = sum; }
}`;
const REAL = { relu: { 'the book’s': strip(W.relu(64)) }, transpose: { 'the book’s': strip(W.transpose(8, 8)).replace('WX, WY', '8, 8') }, sum: { 'the book’s': strip(W.sum(256)) }, matmul: { 'the book’s': strip(W.matmul(8, 8, 8)), 'tiles in the workgroup’s memory': LOCAL } };
const SHAPES = { relu: [[1, 10000], [1, 1 << 20]], transpose: [[37, 101], [1024, 1024]], sum: [[1, 5000], [1, 1 << 20]], matmul: [[41, 37, 29], [256, 256, 256], [512, 512, 512]] };
exports.mount = (el, api, params) => {
  const { h } = api; let op = PAPER[params.op] ? params.op : 'transpose', where = 'on paper', device = null, busy = false;
  const verdict = h('p.pg-verdict'), info = h('div'), pic = h('div'), log = h('div'), choose = h('div.pg-row'), src = () => (where === 'on paper' ? PAPER : REAL)[op], slot = () => `gpu:${where}:${op}`;
  const ed = api.editor({ value: '', rows: 26, label: 'kernel', run: () => run(), onChange: (v) => api.save(slot(), v) }), say = (t, bad) => { verdict.className = 'pg-verdict' + (bad ? ' bad' : ''); verdict.textContent = t; };
  const load = () => { ed.value = api.load(slot()) || Object.values(src())[0]; };
  const controls = () => api.put(choose, api.select('machine', [['on paper', 'the GPU on paper'], ['your GPU', device ? `your GPU: ${device.label}` : 'your GPU']], where, async (v) => { where = v; if (v === 'your GPU' && !device) { device = await G.open(); if (!device) { where = 'on paper'; controls(); load(); say(`This browser gives no access to a GPU: ${G.reason()}. The GPU on paper works everywhere.`); return; } } controls(); load(); run(); }), api.select('operation', Object.keys(PAPER), op, (v) => { op = v; controls(); load(); run(); }), api.select('start from', [['', 'my own text'], ...Object.keys(src()).map((k) => [k, k])], '', (k) => { if (k) { ed.value = src()[k]; api.save(slot(), ed.value); run(); } }), api.button('Run', () => run(), { primary: true, title: 'Ctrl/Cmd + Enter' }));
  api.add(el, h('div.pg-cols', {}, h('div', {}, choose, ed.el), h('div', {}, verdict, info, pic, api.panel('Attempts', log))));
  const DIM = { relu: { M: 1, N: 4096 }, transpose: { M: 64, N: 64 }, sum: { M: 1, N: 4096 }, matmul: { M: 16, K: 32, N: 64 } };
  function onPaper() {
    const d = DIM[op], tick = api.ticker(4e6), text = api.guard(ed.value); let made; try { made = new Function('__tick', 'M', 'K', 'N', `${text}\n; return { shape, kernel };`)(tick, d.M, d.K, d.N); } catch (e) { ed.mark(null, e.message); say('This is not a program yet.', true); return; }
    const args = op === 'matmul' ? [randomTensor([d.M, d.K], 1), randomTensor([d.K, d.N], 2)] : [randomTensor([d.M, d.N], 1)], part = made.shape[0] * (made.shape[1] || 1), want = op === 'relu' ? I.MEANING.relu(args).data : op === 'transpose' ? I.MEANING.transpose(args, { perm: [1, 0] }).data : op === 'matmul' ? I.MEANING.matmul(args).data : Float32Array.from({ length: Math.ceil(4096 / part) }, (_, g) => args[0].data.slice(g * part, g * part + part).reduce((a, b) => a + b, 0));
    const [wx, wy = 1] = made.shape; if (!(wx * wy <= 256)) { say('A workgroup has at most 256 threads.', true); return; } const groups = op === 'relu' || op === 'sum' ? [Math.ceil(4096 / (wx * wy))] : [Math.ceil(d.N / wx), Math.ceil(d.M / wy)];
    const go = (order) => { const y = new Float32Array(want.length).fill(777), local = {}; tick.reset(); const total = simulate(({ t, id, group }) => { if (id[0] >= (op === 'transpose' || op === 'matmul' ? d.N : 4096) || (id[1] >= d.M)) return (function* () {})(); return made.kernel({ t, id, group, local: (local[group] ||= []) }, ...args.map((a) => a.data), y); }, { shape: [wx, wy], groups, order }); const at = want.findIndex((v, i) => !(Math.abs(v - y[i]) <= 1e-3)); return { total, at, got: y[at] }; };
    let a, b; try { a = go((g) => g); b = go((g) => [...g].reverse()); } catch (e) { ed.mark(null, e.message); say('The kernel stopped with an error.', true); return; }
    if (a.at >= 0 && b.at >= 0) say(`Wrong: y[${a.at}] is ${a.got}, and ${want[a.at].toFixed(4)} by the definition.`, true); else if (a.at >= 0 || b.at >= 0) { say('A race. The result is right in one order of the groups and wrong in the other.', true); api.goal(2); } else say(`Right, in ${a.total.steps.toLocaleString('en')} steps.`);
    const ok = a.at < 0 && b.at < 0, T = a.total; api.put(info, api.table(['', 'steps'], [...Object.entries(T.byOp).map(([k, v]) => [{ load: 'reading the large memory', store: 'writing the large memory', math: 'arithmetic', local: 'memory of the workgroup', wait: 'waiting at barriers' }[k] || k, v.toLocaleString('en')]), ['all', T.steps.toLocaleString('en')]].map((cells) => ({ cells }))), h('p', {}, `${groups.join(' × ')} workgroups of ${wx} × ${wy} threads. On average ${Math.round(100 * T.use)} % of the threads in a group take part in a step.`)); api.put(pic);
    if (ok && op === 'transpose' && T.steps < 1100) api.goal(0); if (ok && op === 'relu' && T.steps > 4000) api.goal(1); record(ok ? `${T.steps.toLocaleString('en')} steps` : 'wrong');
  }
  async function onGpu() {
    if (busy) return; busy = true; say('Running on your GPU …'); try {
      const m = /@workgroup_size\(\s*(\d+)\s*(?:,\s*(\d+))?/.exec(ed.value); if (!m) { say('The text needs a line @workgroup_size(columns, rows) with numbers.', true); return; } const wx = +m[1], wy = +(m[2] || 1), rows = [];
      const launchOf = (s) => (op === 'relu' ? [Math.ceil(s[1] / (wx * wy))] : op === 'sum' ? [Math.ceil(s[1] / (wx * wy))] : op === 'transpose' ? [Math.ceil(s[1] / wx), Math.ceil(s[0] / wy)] : [Math.ceil(s[2] / wx), Math.ceil(s[0] / wy)]), headOf = (s) => (op === 'relu' || op === 'sum' ? W.sizes({ SIZE: s[1] }) : op === 'transpose' ? W.sizes({ M: s[0], N: s[1] }) : W.sizes({ M: s[0], K: s[1], N: s[2] })), outOf = (s) => (op === 'relu' ? s[1] : op === 'sum' ? Math.ceil(s[1] / (wx * wy)) : op === 'transpose' ? s[0] * s[1] : s[0] * s[2]);
      const argsOf = (s) => (op === 'matmul' ? [randomTensor([s[0], s[1]], 1), randomTensor([s[1], s[2]], 2)] : [randomTensor(s, 1)]), book = (s) => (op === 'relu' ? W.relu(s[1]) : op === 'sum' ? W.sum(s[1]) : op === 'transpose' ? W.transpose(...s) : W.matmul(...s));
      const s0 = SHAPES[op][0], a0 = argsOf(s0), want = op === 'relu' ? I.MEANING.relu(a0).data : op === 'transpose' ? I.MEANING.transpose(a0, { perm: [1, 0] }).data : op === 'matmul' ? I.MEANING.matmul(a0).data : Float32Array.from({ length: outOf(s0) }, (_, g) => a0[0].data.slice(g * wx * wy, (g + 1) * wx * wy).reduce((a, b) => a + b, 0));
      const got = await G.run(device, { code: headOf(s0) + ed.value, groups: launchOf(s0), out: outOf(s0) }, a0.map((t) => t.data)), at = want.findIndex((v, i) => !(Math.abs(v - got[i]) <= 1e-3)); if (at >= 0) { say(`Wrong: y[${at}] is ${got[at]}, and ${want[at].toFixed(4)} by the definition, for ${s0.join(' × ')}.`, true); record('wrong'); return; }
      const time = async (k, s) => { const p = await G.compile(device, k.code), bs = [...argsOf(s).map((t) => G.upload(device, t.data)), G.upload(device, new Float32Array(k.out))]; await G.timed(device, () => G.launch(device, p, bs, k.groups)); let n = 1, t = 0; for (;;) { t = (await G.timed(device, () => G.launch(device, p, bs, k.groups, n))).done; if (t > 20 || n > 4096) break; n = Math.min(4096, Math.ceil(n * Math.max(2, 25 / Math.max(t, 0.5)))); } bs.forEach((b) => b.destroy()); return t / n; };
      for (const s of SHAPES[op].slice(1)) rows.push({ s, mine: await time({ code: headOf(s) + ed.value, groups: launchOf(s), out: outOf(s) }, s), theirs: await time(book(s), s) });
      say(`Right. ${rows.map((r) => `${(r.theirs / r.mine).toFixed(2)} times as fast as the book’s kernel for ${r.s.join(' × ')}`).join('; ')}.`); api.put(info, ...rows.flatMap((r) => [h('p', {}, h('b', {}, r.s.join(' × '))), api.bars([{ label: 'yours', value: 1 / r.mine, text: `${(r.mine * 1000).toFixed(0)} µs`, hot: r.mine < r.theirs }, { label: 'the book’s', value: 1 / r.theirs, text: `${(r.theirs * 1000).toFixed(0)} µs`, pale: true }])]), device.software ? h('p', {}, 'This device is a program that imitates a GPU, so its times are not those of a GPU.') : null); if (op === 'matmul' && rows.at(-1).theirs / rows.at(-1).mine >= 2) api.goal(3); record(rows.map((r) => `${(r.theirs / r.mine).toFixed(2)} ×`).join(', '));
    } catch (e) { ed.mark(null, e.message); say('The GPU did not accept the kernel.', true); } finally { busy = false; }
  }
  function run() { ed.mark(null, ''); api.put(info); if (where === 'on paper') onPaper(); else onGpu(); }
  function record(result) { const all = api.load('log') || []; all.unshift({ op, where, result, text: ed.value.slice(0, 5000) }); const kept = all.filter((a, i) => all.findIndex((b) => b.text === a.text && b.op === a.op && b.where === a.where) === i).slice(0, 12); api.save('log', kept); list(kept); }
  function list(all) { const mine = all.filter((a) => a.op === op && a.where === where); api.put(log, mine.length ? api.table(['result', ''], mine.map((a) => ({ cells: [a.result, api.button('take it back', () => { ed.value = a.text; run(); })] }))) : h('p', {}, 'None yet.')); }
  controls(); load(); setTimeout(() => api.alive.on && run(), 40);
};
