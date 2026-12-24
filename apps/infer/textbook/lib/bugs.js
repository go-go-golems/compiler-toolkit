// lib/bugs.js: seven compilers that are wrong, each by a small and believable mistake. Each entry replaces one kernel or
// the planner; give it to compile(), agrees() or search() of lib/testing.js.
const good = require('book:lib/kernels3');
const { planOf } = require('book:lib/engine3');
const { size } = require('book:lib/tensor');
const f = Math.fround;
const table = (over) => ({ table: { ...good, ...over } });
const product = (from, last) => (out, a, b) => { const [M, K] = a.shape, N = b.shape[1]; for (let i = 0; i < M; i++) for (let j = 0; j < N; j++) { let sum = 0; for (let k = 0; k < K - last; k++) sum = f(sum + f(a.data[from(i, K) + k] * b.data[k * N + j])); out.data[i * N + j] = sum; } };
const BUGS = {
  'matmul stops early': { where: 'kernel', what: 'the inner loop of matmul ends one term too soon', ...table({ matmul: product((i, K) => i * K, 1) }) },
  'matmul reads row 0': { where: 'kernel', what: 'matmul uses the first row of a for every row of the result', ...table({ matmul: product(() => 0, 0) }) },
  'old add kernel': { where: 'kernel', what: 'the type rule of add now allows every broadcast, but the kernel is still the one of Chapter 1', ...table({ add: require('book:lib/kernels').add }) },
  'relu misses the last': { where: 'kernel', what: 'relu copies the last element unchanged', ...table({ relu: (out, a) => { good.relu(out, a); const n = a.data.length - 1; out.data[n] = a.data[n]; } }) },
  'relu before add': { where: 'planner', what: 'a step that should compute relu(a + b) computes relu(a) + b', plan: (fn) => { const p = planOf(fn); p.steps.forEach((s, i) => { const t = p.steps[i + 1]; if (s.kernel === 'add' && t && t.kernel === 'relu' && t.args[0] === s.out && String(p.buffers[s.args[0]].shape) === String(p.buffers[s.out].shape) && !p.buffers[s.args[0]].data) { p.steps[i] = { kernel: 'relu', args: [s.args[0]], out: s.out }; p.steps[i + 1] = { kernel: 'add', args: [s.out, s.args[1]], out: t.out }; } }); return p; } },
  'square transpose': { where: 'planner', what: 'the planner leaves out a transpose when the shape does not change', plan: (fn) => { const p = planOf(fn); for (const s of p.steps) if (s.kernel === 'transpose' && p.buffers[s.args[0]].shape[0] === p.buffers[s.args[0]].shape[1]) s.kernel = 'copy'; return p; }, ...table({ copy: (out, a) => out.data.set(a.data) }) },
  'matmul in place': { where: 'planner', what: 'matmul writes its result over its first input when both have the same size', plan: (fn) => { const p = planOf(fn), alias = {}, to = (b) => alias[b] ?? b, uses = (b, i) => p.steps.slice(i + 1).some((s) => s.args.includes(b)); p.steps = p.steps.map((s, i) => { const args = s.args.map(to), a = s.args[0]; let out = s.out; if (s.kernel === 'matmul' && a !== p.input && !p.buffers[a].data && size(p.buffers[a].shape) === size(p.buffers[s.out].shape) && !uses(a, i) && a !== p.output) { alias[s.out] = args[0]; out = args[0]; } return { ...s, args, out, shape: p.buffers[s.out].shape }; }); p.output = to(p.output); return p; } },
};
module.exports = { BUGS };
