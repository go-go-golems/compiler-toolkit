// A group of threads on the GPU model: what it does in each step, and which lines of memory it touches.
const D = require('book:lib/draw'), { simulate, K, LINE } = require('book:lib/gpumodel');
exports.meta = {
  title: 'A group of threads at work', chapter: '5', size: [640, 470],
  about: 'The GPU on paper of §5.4. The two maps are the memory that is read and the memory that is written, one row per line of 16 numbers. Red is what the group touches in this step.',
  params: { kernel: { value: 'relu', options: ['relu', 'columns', 'branch', 'transpose', 'transpose through workgroup memory'] }, shape: { value: '8 x 8', options: ['64 x 1', '16 x 4', '8 x 8', '4 x 16', '1 x 64', '16 x 16'], label: 'workgroup (transpose)' }, step: { value: -1, min: -1, max: 200, step: 1, label: 'instruction (−1 plays)' }, rate: { value: 4, min: 1, max: 30, step: 1, label: 'instructions per second' } },
};
const M = 32, N = 32;
exports.setup = ({ params }) => {
  const r = D.seeded(4), x = Float32Array.from({ length: M * N }, () => 2 * r() - 1), y = new Float32Array(M * N), log = []; let [WX, WY] = params.shape.split(' x ').map(Number); const k = params.kernel; let kernel, shape = [64], groups = [M * N / 64];
  if (k === 'relu') kernel = K.relu(x, y); else if (k === 'columns') kernel = K.columns(x, y, M, N); else if (k === 'branch') kernel = K.branch(x, y); else { if (WX > N) WX = N; if (WY > M) WY = M; shape = [WX, WY]; groups = [Math.ceil(N / WX), Math.ceil(M / WY)]; if (k === 'transpose') kernel = K.transpose(x, y, M, N); else { const W = WX === 16 ? 16 : 8; shape = [W, W]; groups = [N / W, M / W]; kernel = K.transposeTiled(x, y, M, N, W); } }
  const total = simulate(kernel, { shape, groups, log: (e) => log.push(e) }); let n = 0; log.forEach((e) => { n += e.steps; e.sum = n; }); return { log: log.slice(0, 200), total, shape, groups };
};
exports.draw = (ctx, env) => {
  const { log, total, shape, groups } = env.state, k = D.stepAt(env, log.length - 1, env.params.rate), e = log[k], c = 13; D.clear(ctx, env.w, env.h);
  ['x', 'y'].forEach((name, q) => { const X = 20 + 230 * q; D.text(ctx, q ? 'memory written' : 'memory read', X, 22, { bold: true }); const rows = Math.min(32, M * N / LINE), seen = new Set(), now = new Set(); log.slice(0, k + 1).forEach((f) => { if (f.of === name) f.at.forEach((a) => (f === e ? now : seen).add(a)); }); const lines = new Set([...now].map((a) => Math.floor(a / LINE)));
    for (let l = 0; l < rows; l++) { if (lines.has(l)) { ctx.fillStyle = D.C.sel; ctx.fillRect(X - 3, 30 + l * 11 - 1, 16 * c + 6, 11); } for (let i = 0; i < LINE; i++) { const a = l * LINE + i; ctx.fillStyle = now.has(a) ? D.C.acc : seen.has(a) ? '#9a9a9a' : D.C.fill2; ctx.fillRect(X + i * c, 30 + l * 11, c - 1, 9); } } if (M * N / LINE > rows) D.text(ctx, `… ${M * N / LINE - rows} more lines`, X, 30 + rows * 11 + 10, { color: D.C.mut, size: 9.5 }); });
  const X = 480; D.label(ctx, 'this instruction', X, 22); D.text(ctx, { load: 'read memory', store: 'write memory', math: 'arithmetic', local: 'workgroup memory', wait: 'barrier' }[e.op], X, 42, { bold: true, size: 14, color: D.C.acc }); D.text(ctx, `group ${e.group} of its workgroup`, X, 60, { color: D.C.mut });
  D.label(ctx, 'the 16 threads', X, 86); const on = new Set(e.threads.map((t) => t % 16)); for (let t = 0; t < 16; t++) D.box(ctx, X + (t % 8) * 17, 94 + Math.floor(t / 8) * 17, 15, 15, on.has(t) ? D.C.ink : D.C.paper, D.C.ink); D.text(ctx, on.size < 16 ? `${16 - on.size} wait${on.size === 15 ? 's' : ''}` : 'all take part', X, 144, { color: on.size < 16 ? D.C.acc : D.C.mut });
  const ls = new Set(e.at.map((a) => Math.floor(a / LINE))).size; D.text(ctx, e.op === 'load' || e.op === 'store' ? `${ls} line${ls > 1 ? 's' : ''}: ${e.steps} step${e.steps > 1 ? 's' : ''}` : `${e.steps} step${e.steps === 1 ? '' : 's'}`, X, 176, { bold: true, size: 13 }); D.text(ctx, `${e.sum} steps so far`, X, 194, { color: D.C.mut });
  D.label(ctx, 'the whole kernel', X, 232); [['workgroup', shape.join(' × ')], ['workgroups', groups.join(' × ')], ['lines moved', total.lines], ['steps', total.steps], ['threads at work', `${Math.round(100 * total.use)} %`]].forEach(([n, v], i) => { D.text(ctx, n, X, 252 + 19 * i); D.text(ctx, v, 622, 252 + 19 * i, { align: 'right', bold: true }); });
  D.text(ctx, `1,024 numbers, ${total.steps} steps: ${(total.steps / 64).toFixed(1)} per group of 16 numbers. The least possible is ${env.params.kernel.startsWith('transpose') ? '2' : '3'}.`, 20, 440, { bold: true, size: 12.5 });
};
