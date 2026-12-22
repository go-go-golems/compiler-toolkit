// The tactics playground: the reader's tactic against the book's, on a kernel of the second network.
const T = require('book:lib/tuner'), { networkKernels } = require('book:lib/network'), { nest } = require('book:lib/loops'), { byHand } = require('book:lib/engine7');
exports.meta = {
  title: 'Write a tactic', chapters: [10, 9], about: 'A tactic is a function from a kernel to a schedule or a recipe. Yours is checked against the plain loops, timed on your machine, and entered in the list with the book’s.',
  short: 'A contest of kernels for the layers of the second network, open to your own.',
  goals: ['Enter a tactic that is right and beats the plain loops.', 'Beat the best of the book’s tactics on any kernel.', 'Write a recipe with a buffer of its own (temps).', 'Find a schedule that is refused, and read why.'],
};
const START = {
  'a schedule for convolutions': `// return a schedule, a recipe, or null if it does not apply
function tactic(kernel) {
  if (!kernel.heavy || !kernel.heavy.is('conv')) return null;
  // loops: n d p q (result), c i j (sum)
  return 'n dd:2 p qq:8 c i j d:unroll q:vector';
}`,
  'a schedule for matrix products': `function tactic(kernel) {
  if (!kernel.heavy || !kernel.heavy.is('matmul')) return null;
  const v = kernel.d.vars, q = v[v.length - 1], p = v[v.length - 2];
  const outer = v.slice(0, -2).join(' ');
  // rows of a tile, columns of a tile
  const R = 3, C = 12;
  return \`\${outer} \${p}\${p}:\${R} \${q}\${q}:\${C} k \${p}:unroll \${q}:vector\`;
}`,
  'a recipe: copy the picture first': `// two kernels with a buffer t between them.
// The picture is called a, the filter b, further inputs e, f.
function tactic(kernel) {
  if (!kernel.heavy || !kernel.heavy.is('conv')) return null;
  const { stride: s, pad } = kernel.heavy;
  const [n, C, R, S] = kernel.shapes.a;
  return {
    temps: { t: [n, C, R + 2 * pad, S + 2 * pad] },   // with a border
    parts: [
      { text: \`t[n,c,p,q] = a[n,c,p-\${pad},q-\${pad}]\`,
        schedule: 'n c p qq:8 q:vector' },
      // now nothing is outside; put the epilogue in yourself
      { text: \`y[n,d,p,q] = max((sum(c,i,j) \`
          + \`t[n,c,\${s}*p+i,\${s}*q+j] * b[d,c,i,j]) + e[d,0,0], 0)\`,
        schedule: 'n d p qq:16 c i j q:vector' }],
  };
}`,
};
exports.mount = (el, api) => {
  const { h } = api; let name = api.load('kernel') || 'convolution 5', runId = 0; const verdict = h('p.pg-verdict'), text = h('p', { style: 'font:11.5px ui-monospace,Menlo,monospace;overflow-wrap:anywhere' }), table = h('div'), choose = h('div.pg-row'), results = {}; const say = (t, bad) => { verdict.className = 'pg-verdict' + (bad ? ' bad' : ''); verdict.textContent = t; };
  const ed = api.editor({ value: api.load('tactic') || START['a schedule for convolutions'], rows: 26, label: 'tactic', run: () => enter(), onChange: (v) => api.save('tactic', v) }); const controls = () => api.put(choose, api.select('kernel', Object.keys(networkKernels()), name, (v) => { name = v; api.save('kernel', v); controls(); show(); }), api.select('start from', [['', 'my own text'], ...Object.keys(START).map((k) => [k, k])], '', (k) => { if (k) { ed.value = START[k]; api.save('tactic', ed.value); enter(); } }), api.button('Enter it', () => enter(), { primary: true, title: 'Ctrl/Cmd + Enter' }), api.button('Time the book’s', () => book())); api.add(el, h('div.pg-cols', {}, h('div', {}, choose, text, ed.el), h('div', {}, verdict, api.panel('Results for this kernel', table))));
  const kernel = () => networkKernels()[name], row = () => (results[name] ||= []), show = () => { text.textContent = kernel().text; const all = [...row()].sort((a, b) => a.us - b.us); api.put(table, all.length ? api.bars(all.map((r) => ({ label: r.name, value: all[0].us / r.us, text: api.us(r.us * 1000), hot: r.mine, pale: !r.mine }))) : h('p', {}, 'Nothing yet.')); };
  const measure = (choice) => { const s = T.alone(kernel(), choice); T.sample(s.run, { atLeast: 5 }); let us = Infinity; for (let i = 0; i < 5; i++) us = Math.min(us, T.sample(s.run)); return { us, y: s.result() }; };
  let plain = {}; const reference = () => (plain[name] ||= measure(null)); const book = () => { const id = ++runId, list = T.candidates(kernel()); let i = 0; const next = () => { if (id !== runId || !api.alive.on) return; const c = list[i++]; if (!c) { say(`${list.length} candidates of the book timed.`); return; } try { const { us } = measure(c.choice); results[name] = [...row().filter((r) => r.name !== c.name), { name: c.name, us }]; show(); } catch (e) { /* does not fit this kernel */ } setTimeout(next, 0); }; say('Timing …'); next(); };
  function enter() {
    ed.mark(null, ''); let choice; const tick = api.ticker(1e6); try { const f = new Function('__tick', `${api.guard(ed.value)}\n; return typeof tactic === 'function' ? tactic : null;`)(tick); if (!f) throw new Error('the text must define a function tactic(kernel)'); choice = f(kernel()); } catch (e) { ed.mark(null, e.message); say('This is not a program yet.', true); return; } if (choice === null || choice === undefined) { say(`The tactic returns null: it does not apply to ${name}.`); return; }
    let r; try { const ref = reference(); r = measure(choice); const top = ref.y.reduce((m, v) => Math.max(m, Math.abs(v)), 1), at = ref.y.findIndex((v, i) => !(Math.abs(v - r.y[i]) <= 1e-4 * top)); if (at >= 0) { say(`Wrong: y[${at}] is ${r.y[at]}, and ${ref.y[at]} by the plain loops.`, true); return; } results[name] = [...row().filter((q) => !q.mine && q.name !== 'plain'), { name: 'plain', us: ref.us }, { name: 'yours', us: r.us, mine: true }]; } catch (e) { ed.mark(null, e.message); say('The generator refused it.', true); api.goal(3); return; }
    show(); const others = row().filter((q) => !q.mine), best = others.reduce((a, b) => (b.us < a.us ? b : a)), known = others.length > 3; say(`Right, and ${(reference().us / r.us).toFixed(1)} times as fast as the plain loops.${known ? ` ${r.us < best.us ? 'It is the fastest of all.' : `The best of the book, ${best.name}, takes ${api.us(best.us * 1000)}.`}` : ' Time the book’s tactics to compare.'}`); if (r.us < reference().us) api.goal(0); if (known && r.us < 0.97 * best.us) api.goal(1); if (typeof choice === 'object' && choice.temps && Object.keys(choice.temps).length) api.goal(2);
  }
  controls(); show(); setTimeout(() => api.alive.on && enter(), 40);
};
