// The kernel playground: the reader's kernel, checked against the definition and timed against the book's.
const K = require('book:lib/kernels'), K3 = require('book:lib/kernels3'), I = require('book:lib/ir'), T = require('book:lib/testing'), W = require('book:lib/wasm-kernels'), D = require('book:lib/digits'), { tensor, size } = require('book:lib/tensor'), { randomTensor } = require('book:lib/netlang');
exports.meta = {
  title: 'Write a kernel', chapters: [1, 3], about: 'Change a kernel and run it. It is first compared with the definition of the operation on 400 random inputs. If it is right, it is timed in your browser on four sizes, beside the book’s kernel. Attempts stay in the table.',
  short: 'Write a matmul, add or relu in JavaScript. It is checked, then raced against the book’s kernel.',
  goals: ['Make matmul at least twice as fast as the book’s on the 128 × 128 product.', 'Make it faster on the digit picture by using that many of its pixels are zero.', 'Write a kernel that is wrong and see which input shows it.', 'Leave out Math.fround. Is the result still within the tolerance? Is it faster?'],
};
const src = (name, body) => `function ${name}(out, a, b) {\n${body}\n}`, HEAD = '  const [M, K] = a.shape, N = b.shape[1];\n  const x = a.data, w = b.data, y = out.data;\n';
const START = {
  matmul: {
    'the book’s': `const f = Math.fround;   // round to a 32-bit number\n${K.matmul}`,
    'loops in the order i k j': `const f = Math.fround;\n${src('matmul', HEAD + '  y.fill(0);\n  for (let i = 0; i < M; i++)\n    for (let k = 0; k < K; k++) {\n      const v = x[i * K + k];       // one number of a …\n      for (let j = 0; j < N; j++)   // … times a row of b\n        y[i * N + j] += f(v * w[k * N + j]);\n    }')}`,
    'skip the zeros': `const f = Math.fround;\n${src('matmul', HEAD + '  y.fill(0);\n  for (let i = 0; i < M; i++)\n    for (let k = 0; k < K; k++) {\n      const v = x[i * K + k];\n      if (v === 0) continue;        // nothing to add\n      for (let j = 0; j < N; j++)\n        y[i * N + j] += f(v * w[k * N + j]);\n    }')}`,
    'four sums at a time': `const f = Math.fround;\n${src('matmul', HEAD + '  for (let i = 0; i < M; i++) {\n    let j = 0;\n    for (; j + 4 <= N; j += 4) {    // four columns together\n      let s0 = 0, s1 = 0, s2 = 0, s3 = 0;\n      for (let k = 0; k < K; k++) {\n        const v = x[i * K + k], p = k * N + j;\n        s0 = f(s0 + f(v * w[p]));\n        s1 = f(s1 + f(v * w[p + 1]));\n        s2 = f(s2 + f(v * w[p + 2]));\n        s3 = f(s3 + f(v * w[p + 3]));\n      }\n      y[i * N + j] = s0; y[i * N + j + 1] = s1;\n      y[i * N + j + 2] = s2; y[i * N + j + 3] = s3;\n    }\n    for (; j < N; j++) {            // what is left over\n      let sum = 0;\n      for (let k = 0; k < K; k++)\n        sum = f(sum + f(x[i * K + k] * w[k * N + j]));\n      y[i * N + j] = sum;\n    }\n  }')}`,
    'wrong for some shapes': `const f = Math.fround;\n${src('matmul', HEAD + '  // forgets the columns that do not fill a group of four\n  for (let i = 0; i < M; i++)\n    for (let j = 0; j + 4 <= N; j += 4)\n      for (let c = j; c < j + 4; c++) {\n        let sum = 0;\n        for (let k = 0; k < K; k++)\n          sum = f(sum + f(x[i * K + k] * w[k * N + c]));\n        y[i * N + c] = sum;\n      }')}`,
  },
  add: { 'the book’s, Chapter 3': String(K3.add), 'the book’s, Chapter 1': String(K.add), 'a loop per case': src('add', '  const [M, N] = out.shape, y = out.data, x = a.data, c = b.data;\n  if (x.length === y.length && c.length === y.length) {\n    for (let i = 0; i < y.length; i++) y[i] = x[i] + c[i];\n    return;\n  }\n  // everything else, slowly\n  const at = (t, i, j) => {\n    const n = t.shape[t.shape.length - 1], m = t.data.length / n;\n    return t.data[(m === 1 ? 0 : i) * n + (n === 1 ? 0 : j)];\n  };\n  for (let i = 0; i < M; i++)\n    for (let j = 0; j < N; j++) y[i * N + j] = at(a, i, j) + at(b, i, j);') },
  relu: { 'the book’s': String(K.relu), 'with Math.max': 'function relu(out, a) {\n  const x = a.data, y = out.data;\n  for (let i = 0; i < y.length; i++) y[i] = Math.max(0, x[i]);\n}', 'without a comparison': 'function relu(out, a) {\n  const x = a.data, y = out.data;\n  for (let i = 0; i < y.length; i++) y[i] = (x[i] + Math.abs(x[i])) / 2;\n}' },
};
const SIZES = { matmul: [['digit picture, [1, 64] · [64, 32]', () => [D.image(7), D.weights.W1]], ['[1, 256] · [256, 256]', () => [randomTensor([1, 256], 1), randomTensor([256, 256], 2)]], ['[32, 32] · [32, 32]', () => [randomTensor([32, 32], 3), randomTensor([32, 32], 4)]], ['[128, 128] · [128, 128]', () => [randomTensor([128, 128], 5), randomTensor([128, 128], 6)]]], add: [['[1, 32] + [32]', () => [randomTensor([1, 32], 1), randomTensor([32], 2)]], ['[64, 64] + [64]', () => [randomTensor([64, 64], 1), randomTensor([64], 2)]], ['[64, 64] + [64, 64]', () => [randomTensor([64, 64], 1), randomTensor([64, 64], 2)]], ['[64, 64] + [64, 1]', () => [randomTensor([64, 64], 1), randomTensor([64, 1], 2)]]], relu: [['32 numbers', () => [randomTensor([1, 32], 1)]], ['1,024 numbers', () => [randomTensor([1, 1024], 2)]], ['65,536 numbers', () => [randomTensor([256, 256], 3)]]] };
const flops = (op, args, out) => (op === 'matmul' ? 2 * size(out) * args[0].shape[1] : size(out));
exports.mount = (el, api, params) => {
  const { h } = api; let op = START[params.op] ? params.op : 'matmul', limit = null, turn = 0;
  const verdict = h('p.pg-verdict'), first = h('div'), speed = h('div'), log = h('div'), choose = h('div.pg-row');
  const ed = api.editor({ value: '', rows: 24, label: 'kernel', run: () => run(), onChange: (v) => api.save('src:' + op, v) });
  const fill = (key) => { ed.value = START[op][key]; api.save('src:' + op, ed.value); };
  const controls = () => api.put(choose, api.select('operation', Object.keys(START), op, (v) => { op = v; ed.value = api.load('src:' + op) || Object.values(START[op])[0]; controls(); run(); }), api.select('start from', [['', 'my own text'], ...Object.keys(START[op]).map((k) => [k, k])], '', (k) => { if (k) { fill(k); run(); } }), api.button('Check and time it', () => run(), { primary: true, title: 'Ctrl/Cmd + Enter' }));
  api.add(el, h('div.pg-cols', {}, h('div', {}, choose, ed.el), h('div', {}, verdict, first, api.panel('Speed in your browser', speed), api.panel('Attempts', log))));
  const build = (text, tick) => { const f = new Function('__tick', `${text}\n; return typeof ${op} === 'function' ? ${op} : null;`)(tick || (() => true)); if (!f) throw new Error(`the text must define a function ${op}`); return f; };
  function checkIt(kernel, tick) {
    const r = T.rng(11), dim = (m) => 1 + Math.floor(r() * m); let worst = 0;
    for (let t = 0; t < 400; t++) {
      const m = t < 200 ? 5 : 19, M = dim(m), k = dim(m), N = dim(m), a = randomTensor(op === 'matmul' ? [M, k] : [M, N], t + 1), b = op === 'matmul' ? randomTensor([k, N], t + 5000) : op === 'add' ? randomTensor([[N], [1, N], [M, 1], [1, 1], [M, N]][Math.floor(r() * 5)], t + 5000) : null, args = b ? [a, b] : [a], want = I.MEANING[op](args), out = tensor(want.shape); out.data.fill(777); tick.reset(); kernel(out, ...args); const d = T.distance(out.data, want.data); worst = Math.max(worst, d); if (!(d <= 1)) return { bad: true, n: t + 1, args, want, out };
    }
    return { worst };
  }
  // both kernels in turns, so that a slow moment of the machine hits both; the best of the rounds
  // about 60 ms per kernel and size, in small pieces, so that the page stays alive in between
  async function timeAll(mine, theirs, wanted) {
    const rows = [], once = (k, out, args, n) => { const t0 = performance.now(); for (let z = 0; z < n; z++) k(out, ...args); return performance.now() - t0; };
    for (const [name, make] of SIZES[op]) {
      const args = make(), out = I.MEANING[op](args), f = flops(op, args, out.shape), t = [Infinity, Infinity]; let n = 1;
      while (once(theirs, out, args, n) < 1 && n < 1e6) n *= 2;
      for (let round = 0; round < 6; round++) {
        [mine, theirs].forEach((k, i) => { const until = performance.now() + 10; do t[i] = Math.min(t[i], once(k, out, args, n) * 1e6 / n); while (performance.now() < until); });
        await new Promise((go) => setTimeout(go, 0)); if (!wanted()) return null;
      }
      rows.push({ name, mine: t[0], theirs: t[1], f });
    }
    return rows;
  }
  const peak = () => { if (limit === null) { try { const w = W.instantiate(W.peak); let best = 0; for (let i = 0; i < 30; i++) { const t0 = performance.now(); w.run(200000, 0); const dt = performance.now() - t0; best = Math.max(best, 200000 * 12 * 8 / (dt * 1e6)); } limit = Number.isFinite(best) ? best : 0; } catch (e) { limit = 0; } } return limit; };
  function run() {
    turn++;
    api.put(first); api.put(speed); ed.mark(null, ''); let kernel, raw; const tick = api.ticker(3e6);
    try { kernel = build(api.guard(ed.value), tick); raw = build(ed.value); } catch (e) { ed.mark(null, e.message); say('This is not a program yet.', true); return; }
    let c; try { c = checkIt(kernel, tick); } catch (e) { ed.mark(null, e.message); say('The kernel stopped with an error.', true); return; }
    if (c.bad) { api.goal(2); say(`Wrong. Input ${c.n} of 400 shows it.`, true); const wrong = (i, j) => !(T.distance([c.out.data[i * c.want.shape[1] + j]], [c.want.data[i * c.want.shape[1] + j]]) <= 1), show = (t, title, w) => { const s = t.shape.length === 1 ? [1, t.shape[0]] : t.shape; return api.matrix(t.data, ...s, { cell: 22, top: 6, title: `${title} [${t.shape.join(', ')}]`, wrong: w }); }; api.add(first, h('div.pg-row.top', {}, show(c.args[0], 'a'), c.args[1] && show(c.args[1], 'b')), h('div.pg-row.top', {}, show(c.want, 'by the definition'), show(c.out, 'by your kernel', wrong)), h('p', {}, 'Point at a cell to read its number. The output was filled with 777 before, so an element that was never written shows that value.')); record('wrong', null); return; }
    say(`Right on all 400 inputs. The largest difference is ${(100 * c.worst).toFixed(c.worst < 0.1 ? 1 : 0)} % of the tolerance.`); api.add(speed, h('p', {}, 'Measuring …'));
    const mineTurn = ++turn; setTimeout(async () => { if (!api.alive.on || mineTurn !== turn) return; const base = op === 'matmul' ? K.matmul : op === 'add' ? K3.add : K.relu, rows = await timeAll(raw, base, () => api.alive.on && mineTurn === turn); if (!rows) return; const P = op === 'matmul' ? peak() : 0; api.put(speed, ...rows.flatMap((r) => [h('p', {}, h('b', {}, r.name), `: ${(r.theirs / r.mine).toFixed(2)} times as fast as the book’s`), api.bars([{ label: 'yours', value: r.f / r.mine, text: `${(r.f / r.mine).toFixed(2)} GFLOP/s, ${api.us(r.mine)}`, hot: r.mine < r.theirs * 0.95 }, { label: 'the book’s', value: r.f / r.theirs, text: `${(r.f / r.theirs).toFixed(2)} GFLOP/s, ${api.us(r.theirs)}`, pale: true }])]), P ? h('p', {}, `For comparison, WebAssembly’s vector instructions reach ${P.toFixed(0)} GFLOP/s in this browser.`) : null); record('right', rows); if (op === 'matmul') { if (rows[3].theirs / rows[3].mine >= 2) api.goal(0); if (/===?\s*0|!v\b/.test(ed.value) && rows[0].theirs / rows[0].mine > 1.05) api.goal(1); if (!/fround/.test(ed.value.replace(/^.*const f = Math\.fround.*$/m, '')) && !/\bf\(/.test(ed.value)) api.goal(3); } }, 40);
  }
  function record(result, rows) { const all = api.load('log') || []; const best = rows ? rows.map((r) => (r.theirs / r.mine).toFixed(2)) : []; all.unshift({ op, result, best, text: ed.value.slice(0, 6000) }); const kept = all.filter((a, i) => all.findIndex((b) => b.text === a.text && b.op === a.op) === i).slice(0, 12); api.save('log', kept); list(kept); }
  function list(all) { const mine = all.filter((a) => a.op === op); api.put(log, mine.length ? api.table(['result', ...SIZES[op].map(([n]) => n.split(',').slice(-1)[0].length > 14 || op === 'matmul' ? n.replace('digit picture, ', '') : n), ''], mine.map((a) => ({ cells: [a.result, ...(a.best.length ? a.best.map((b) => b + ' ×') : SIZES[op].map(() => '–')), api.button('take it back', () => { ed.value = a.text; run(); })], cls: a.result === 'wrong' ? 'mut' : '' }))) : h('p', {}, 'None yet. The numbers will say how many times as fast as the book’s kernel each was.')); }
  const say = (t, bad) => { verdict.className = 'pg-verdict' + (bad ? ' bad' : ''); verdict.textContent = t; };
  controls(); ed.value = params.start && START[op][params.start] ? START[op][params.start] : api.load('src:' + op) || Object.values(START[op])[0]; list(api.load('log') || []); setTimeout(() => api.alive.on && run(), 60);
};
