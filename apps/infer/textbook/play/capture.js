// The capture playground: write a program for the library, and turn it into a graph in three ways.
const C = require('book:lib/capture'), DG = require('book:lib/digits'), I = require('book:lib/ir4'), E7 = require('book:lib/engine7'), R = require('book:lib/rewrite'), { tensor } = require('book:lib/tensor');
exports.meta = {
  title: 'Capture a function', chapters: [18], about: 'A model is a function that calls a library. The page runs it with a library that writes down every call, and compiles the graph. Then it compares graph and function on 120 pictures, half of them inverted.',
  short: 'Write a model as a program, turn it into a graph, and find out when the graph is wrong.',
  goals: ['Get an error by recording without numbers.', 'Get a graph that disagrees with your program on at least 50 pictures.', 'Write a program with at least 3 versions, all of them right.', 'Write a program whose graph has more than 40 operations, in fewer than 12 lines.'],
};
const PRE = {
  'a question': `// W1, b1, W2, b2 are the weights of the digit network.
// lib: matmul add sub mul relu mean reshape, and more(t, limit)
function model(lib, x) {
  if (lib.more(lib.mean(x, { axes: [1] }), 0.5)) x = lib.sub(1, x);
  const h = lib.relu(lib.add(lib.matmul(x, W1), b1));
  return lib.add(lib.matmul(h, W2), b2);
}`,
  'a loop': `// The loop runs while the graph is recorded. The graph has no loop.
function model(lib, x) {
  for (let i = 0; i < 5; i++) x = lib.sub(1, lib.sub(1, x));
  const h = lib.relu(lib.add(lib.matmul(x, W1), b1));
  return lib.add(lib.matmul(h, W2), b2);
}`,
  'a loop that looks at numbers': `// Make the picture darker until it is dark enough. How many versions?
function model(lib, x) {
  while (lib.more(lib.mean(x, { axes: [1] }), 0.4)) x = lib.mul(x, 0.8);
  const h = lib.relu(lib.add(lib.matmul(x, W1), b1));
  return lib.add(lib.matmul(h, W2), b2);
}`,
  'without a question': `// The same decision as arithmetic: no question, no guard.
// big is 1 for light pictures and 0 for dark ones.
function model(lib, x) {
  const m = lib.mean(x, { axes: [1] });
  const d = lib.relu(lib.mul(lib.sub(m, 0.5), 1e6));
  const big = lib.sub(1, lib.relu(lib.sub(1, d)));
  // x + big · (1 − 2x)
  x = lib.add(x, lib.mul(big, lib.sub(1, lib.mul(x, 2))));
  const h = lib.relu(lib.add(lib.matmul(x, W1), b1));
  return lib.add(lib.matmul(h, W2), b2);
}`,
};
const WAYS = { 'without numbers': 0, 'with a dark picture': 1, 'with a light picture': 2, 'versions with guards': 3 }, inverted = (t) => tensor(t.shape, t.data.map((v) => 1 - v)), top = (d) => { let b = 0; for (let j = 1; j < 10; j++) if (d[j] > d[b]) b = j; return b; };
exports.mount = (el, api) => {
  const { h } = api; let way = api.load('way') || 'versions with guards'; const verdict = h('p.pg-verdict'), out = h('div'), say = (t, bad) => { verdict.className = 'pg-verdict' + (bad ? ' bad' : ''); verdict.textContent = t; };
  const ed = api.editor({ value: api.load('code') || PRE['a question'], rows: 15, label: 'the program', run: () => go(), onChange: (v) => api.save('code', v) });
  const build = (fn) => { fn.apply(R.optimize); I.verify(fn); const run = E7.build(fn); return Object.assign((d) => run(d).slice(), { fn, kernels: run.steps.length }); };
  function go() {
    ed.mark(null, ''); api.put(out); let f; try { const tick = api.ticker(4e6); f = new Function('__tick', 'W1', 'b1', 'W2', 'b2', `${api.guard(ed.value)}\n; return typeof model === 'function' ? model : null;`)(tick, DG.weights.W1, DG.weights.b1, DG.weights.W2, DG.weights.b2); if (!f) throw new Error('the text must define a function model(lib, x)'); } catch (e) { say(e.message, true); return; }
    const dark = DG.image(0), light = inverted(dark); let run, versions = null; try { const w = WAYS[way]; if (w === 3) { run = C.capture(f, build); versions = run.versions; run(dark); run(light); } else { const g = C.record(f, w === 0 ? { shape: [1, 64] } : w === 1 ? dark : light), r = build(g); run = Object.assign((x) => r(x.data), { fn: r.fn, kernels: r.kernels }); } } catch (e) { say(e.message, true); if (/no numbers/.test(e.message)) api.goal(0); return; }
    const count = [[0, 0, 0], [0, 0, 0]]; try { for (let i = 0; i < 120; i++) { const k = i % 2, x = k ? inverted(DG.image(i)) : DG.image(i), a = f(C.compute, x).data, b = run(x); count[k][0] += top(a) === DG.labels[i]; count[k][1] += top(b) === DG.labels[i]; count[k][2] += a.every((v, j) => Math.abs(v - b[j]) < 1e-3 * (1 + Math.abs(v))); } } catch (e) { say(e.message, true); return; }
    const same = count[0][2] + count[1][2], bad = 120 - same, ops = (g) => g.values().filter((v) => !v.is('weight') && !v.is('ret')).length; say(bad ? `The graph gives another result than the program for ${bad} of 120 pictures.` : `The graph and the program agree on all 120 pictures.${versions ? ` There ${versions.length === 1 ? 'is 1 version' : `are ${versions.length} versions`}.` : ''}`, bad);
    const show = (g, title) => h('details', { open: true }, h('summary', {}, `${title}: ${ops(g)} operations`), h('pre', { style: 'overflow:auto;max-height:260px' }, I.print(g, { weights: false }))); api.put(out, h('table.pg-table', {}, h('tr', {}, ...['60 pictures', 'program right', 'graph right', 'same numbers'].map((t) => h('th', {}, t))), ...['light on dark', 'dark on light'].map((t, k) => h('tr', {}, ...[t, ...count[k]].map((v) => h('td', {}, String(v)))))), ...(versions ? versions.slice(0, 6).map((v, i) => show(v.run.fn, `version ${i + 1}${v.guards.length ? ', if the answers are ' + v.guards.map((q) => (q.answer ? 'yes' : 'no')).join(', ') : ''}`)) : [show(run.fn, 'the graph')]));
    if (bad >= 50) api.goal(1); if (versions && versions.length >= 3 && !bad) api.goal(2); const n = versions ? Math.max(...versions.map((v) => ops(v.run.fn))) : ops(run.fn); if (n > 40 && ed.value.split('\n').filter((l) => l.trim() && !/^\s*\/\//.test(l)).length < 12) api.goal(3);
  }
  api.add(el, h('div.pg-row', {}, ...Object.keys(PRE).map((k) => api.button(k, () => { ed.value = PRE[k]; api.save('code', PRE[k]); go(); }))), ed.el, h('div.pg-row', {}, api.select('record', Object.keys(WAYS), way, (v) => { way = v; api.save('way', v); go(); }), api.button('Record and compare', () => go(), { primary: true, title: 'Ctrl/Cmd + Enter' })), verdict, out); go();
};
