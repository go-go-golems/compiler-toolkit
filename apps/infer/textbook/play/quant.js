// The quantization playground: bits for the inputs and the weights of every layer, tested on 1,800 pictures in the page.
const T = require('book:lib/quanttest'), Q = require('book:lib/quant'), { network } = require('book:lib/network'), X = require('book:lib/qdq'), E7 = require('book:lib/engine7'), { sample } = require('book:lib/tuner');
exports.meta = {
  title: 'Quantize the network', chapters: [12, 13], about: 'Choose the bits for the inputs and the weights of every layer of the second network. It is quantized with these bits, compiled, and tested on 1,800 pictures. Every attempt becomes a point in the chart: its size, and how many pictures it reads.',
  short: 'Bits for every layer of the network, and what they do to its answers.',
  goals: ['At least 1,752 right (ten more mistakes than with 32 bits) with weights of at most 5 kB.', 'The same with at most 4.7 kB. Not every layer can have the same number of bits.', 'Find a layer for which 3-bit weights do more harm than 3-bit inputs.', 'Find a setting where the method of the range changes more than 100 answers.', 'At least 1,700 right with weights of at most 4.2 kB.'],
};
const BITS = [32, 8, 7, 6, 5, 4, 3, 2], OPS = network().values().filter(Q.heavy), COUNT = OPS.map((v) => v.arg(1).value.data.length), kb = (each) => each.reduce((a, [, w], i) => a + w * COUNT[i], 0) / 8000;
const START = { 'eight bits everywhere': [8, 8], 'four bits everywhere': [4, 4], 'inputs 8, weights 4': [8, 4], 'inputs 4, weights 8': [4, 8], '32 bits everywhere': [32, 32] };
exports.mount = (el, api) => {
  const { h, svg } = api; let each = api.load('each') || OPS.map(() => [4, 4]), method = 'mse', per = true, id = 0, tried = api.load('tried') || [], last = null;
  const verdict = h('p.pg-verdict'), rows = h('div'), chart = h('div'), changed = h('div', { style: 'display:flex;flex-wrap:wrap;gap:8px' }), speed = h('div', {}, h('p', {}, 'Nothing timed yet.')), say = (t, bad) => { verdict.className = 'pg-verdict' + (bad ? ' bad' : ''); verdict.textContent = t; };
  const cell = (i, k) => h('select', { 'aria-label': `${T.NAMES[i]}, ${k ? 'weights' : 'inputs'}`, onchange: (e) => { each[i][k] = +e.target.value; go(); } }, BITS.map((b) => h('option', { value: String(b), selected: b === each[i][k] ? true : null }, String(b))));
  const layers = () => api.put(rows, api.table(['layer', 'weights', 'bits of inputs', 'bits of weights'], OPS.map((v, i) => [T.NAMES[i], COUNT[i].toLocaleString('en'), cell(i, 0), cell(i, 1)])));
  const start = api.select('start from', [['', 'my own choice'], ...Object.keys(START).map((k) => [k, k])], '', (k) => { if (k) { each = OPS.map(() => [...START[k]]); layers(); go(); } });
  const meth = api.select('range of the inputs', [['mse', 'least error'], ['percentile', '99.99 percent'], ['max', 'largest number']], method, (v) => { method = v; go(); }), perBox = api.check('one scale per output channel', per, (v) => { per = v; go(); });
  api.add(el, h('div.pg-cols', {}, h('div', {}, h('div.pg-row', {}, start, meth), h('div.pg-row', {}, perBox), rows), h('div', {}, verdict, api.panel('Your attempts', chart, h('p', {}, 'Across: the size of the weights. Up: pictures read. The line is the network with 32 bits. The last attempt is red. ', api.button('forget them', () => { tried = last ? [last] : []; api.save('tried', tried); draw(); }))), api.panel('Time of one request', speed, h('p', {}, api.button('Compile and time it', () => time()), ' Kernels on whole numbers with dot, for the layers that have 8 bits or fewer on both sides (Chapter 13).')), api.panel('Pictures that are read differently now', changed))));
  function draw() {
    const W = 520, H = 220, X = (v) => 44 + Math.min(1, v / 10) * (W - 60), lo = 1500, Y = (r) => 14 + (1800 - Math.max(lo, r)) / (1800 - lo) * (H - 44); let s = '';
    for (const r of [1500, 1600, 1700, 1800]) s += `<line x1="44" x2="${W - 16}" y1="${Y(r)}" y2="${Y(r)}" stroke="currentColor" opacity=".18"/><text x="38" y="${Y(r) + 4}" text-anchor="end" font-size="10.5" fill="currentColor">${r === lo ? '≤ ' : ''}${r.toLocaleString('en')}</text>`;
    for (const k of [0, 2, 4, 6, 8, 10]) s += `<text x="${X(k)}" y="${H - 10}" text-anchor="middle" font-size="10.5" fill="currentColor">${k === 10 ? '≥ 10' : k} kB</text>`; s += `<line x1="44" x2="${W - 16}" y1="${Y(1762)}" y2="${Y(1762)}" stroke="currentColor" stroke-dasharray="4 3"/>`;
    for (const t of [...tried].reverse()) { const hot = t === tried[0]; s += `<circle cx="${X(t.kb).toFixed(1)}" cy="${Y(t.right).toFixed(1)}" r="${hot ? 5.5 : 4}" fill="${hot ? '#e2001a' : 'currentColor'}" opacity="${hot ? 1 : 0.45}"><title>${t.kb.toFixed(2)} kB, ${t.right} right: inputs ${t.each.map((e) => e[0]).join(' ')}, weights ${t.each.map((e) => e[1]).join(' ')}</title></circle>`; }
    api.put(chart, svg(W, H, s));
  }
  const pick = (y) => { let m = 0; for (let i = 1; i < 10; i++) if (y[i] > y[m]) m = i; return m; };
  function go() {
    const my = ++id, now = each.map((e) => [...e]), set = { each: now, method, per }; api.save('each', each); let run; say('Compiling …');
    setTimeout(() => {
      if (my !== id || !api.alive.on) return; const t0 = performance.now(), list = T.pictures(), exact = T.exact(); try { run = T.engine({ each: now, method, perChannel: per }); } catch (e) { say(e.message, true); return; }
      let i = 0, right = 0, d = 0, m = 0; const other = []; const step = () => {
        if (my !== id || !api.alive.on) return; const until = performance.now() + 25; while (i < list.length && performance.now() < until) { const y = run(list[i].x), e = exact[i], mean = e.reduce((a, b) => a + b, 0) / 10, a = pick(y), b = pick(e); if (a === list[i].label) right++; if (a !== b) other.push({ i, a, b }); for (let j = 0; j < 10; j++) { d += (y[j] - e[j]) ** 2; m += (e[j] - mean) ** 2; } i++; }
        if (i < list.length) { say(`${right} of ${i} right so far …`); setTimeout(step, 0); return; } done({ ...set, right, error: Math.sqrt(d / m), kb: kb(now) }, other, performance.now() - t0);
      }; step();
    }, 30);
  }
  let plain = null; const bestOf = (run) => { const x = T.pictures()[3].x, f = () => run(x); sample(f, { atLeast: 30 }); let us = Infinity; for (let i = 0; i < 8; i++) us = Math.min(us, sample(f, { atLeast: 3 })); return us; };
  function time() {
    api.put(speed, h('p', {}, 'Compiling and timing …')); setTimeout(() => {
      if (!api.alive.on) return; try {
        const fn = network(), q = X.lower(Q.quantized(fn, { each: each.map((e) => [...e]), method, perChannel: per, seen: T.seenFor(fn), fold: false })), kernels = X.integerKernels(q), run = E7.build(q, { kernels, choose: X.byHand }); plain ||= (() => { const r = E7.build(network()); return { us: bestOf(r), between: r.between }; })(); const us = bestOf(run), whole = run.steps.filter((s) => s.calls.length > 1).length;
        api.put(speed, api.bars([{ label: '32 bits, plain loops', value: plain.us, text: api.us(plain.us * 1000), pale: true }, { label: 'this network', value: us, text: api.us(us * 1000), hot: true }]), h('p', {}, `${whole} of 9 sums are computed with dot. Between the kernels, ${Math.round(run.between / 1024)} KB are written instead of ${Math.round(plain.between / 1024)}.`));
      } catch (e) { api.put(speed, h('p.bad', {}, e.message)); }
    }, 30);
  }
  const KEY = (t) => JSON.stringify([t.each, t.method, t.per]);
  function done(t, other, ms) {
    last = t; tried = [t, ...tried.filter((q) => KEY(q) !== KEY(t))].slice(0, 60); api.save('tried', tried); draw(); const diff = 1762 - t.right;
    say(`${t.right.toLocaleString('en')} of 1,800 right, ${diff > 0 ? `${diff} fewer than with 32 bits` : diff < 0 ? `${-diff} more than with 32 bits` : 'as many as with 32 bits'}. The scores are off by ${(100 * t.error).toFixed(t.error < 0.1 ? 1 : 0)} %. The weights take ${t.kb.toFixed(2)} kB instead of 35.9.`);
    api.put(changed, other.length ? other.slice(0, 24).map((o) => { const c = h('canvas', { width: 32, height: 32, style: 'width:48px;height:48px;image-rendering:pixelated;display:block' }), g = c.getContext('2d'), im = g.createImageData(32, 32), x = T.pictures()[o.i].x; let top = 1e-9; for (const v of x) top = Math.max(top, v); x.forEach((v, k) => { const q = 255 - Math.round(255 * Math.max(0, v) / top); im.data.set([q, q, q, 255], 4 * k); }); g.putImageData(im, 0, 0); return h('div', { style: 'font-size:11px;text-align:center', title: `It is a ${T.pictures()[o.i].label}.` }, c, `${o.b} → ${o.a}`); }) : h('p', {}, 'None.'), other.length > 24 ? h('p', {}, `and ${other.length - 24} more`) : null);
    if (t.right >= 1752 && t.kb <= 5) api.goal(0); if (t.right >= 1752 && t.kb <= 4.7) api.goal(1); if (t.right >= 1700 && t.kb <= 4.2) api.goal(4);
    const only = (q) => { const at = q.each.map((e, i) => (e[0] === 8 && e[1] === 8 ? -1 : i)).filter((i) => i >= 0); return at.length === 1 ? at[0] : -1; }, k = only(t); if (k >= 0) { const like = tried.filter((q) => only(q) === k && q.method === t.method && q.per === t.per), wi = like.find((q) => q.each[k][0] === 8 && q.each[k][1] === 3), xi = like.find((q) => q.each[k][0] === 3 && q.each[k][1] === 8); if (wi && xi && wi.error > xi.error) api.goal(2); }
    if (tried.some((q) => q.method !== t.method && q.per === t.per && JSON.stringify(q.each) === JSON.stringify(t.each) && Math.abs(q.right - t.right) > 100)) api.goal(3);
  }
  layers(); draw(); go();
};
