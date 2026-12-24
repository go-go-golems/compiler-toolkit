// The network playground: a network as text goes through every stage of the book's compiler while you type.
const N = require('book:lib/netlang'), D = require('book:lib/digits'), I = require('book:lib/ir'), E = require('book:lib/engine3'), E2 = require('book:lib/engine2'), T = require('book:lib/testing'), { BUGS } = require('book:lib/bugs'), { size, tensor } = require('book:lib/tensor'), { bench } = require('book:lib/bench');
exports.meta = {
  title: 'Write a network', chapters: [2, 3], about: 'Type a network, one value per line. It goes through the real compiler as you type: types appear beside the lines, then the graph, the plan, and the numbers, computed by the engine and by the definitions. Lines may stand in any order.',
  short: 'Type a network and watch every stage of the compiler work on it, from the graph to the engine file.',
  goals: ['Give two lines shapes that do not fit, and read which operation refuses.', 'Make a circle: let two values wait for each other.', 'Put the lines in reverse order. The plan stays correct.', 'Write a network with one operation that catches the old add kernel.', 'Write one network that catches all seven planted bugs.'],
};
const named = Object.fromEntries(Object.entries(D.weights).map(([k, t]) => ['digits.' + k, t]));
const SAMPLES = {
  'a small one': 'x = input [2, 3]\nW = weight [3, 3]\nb = weight [2, 1]\n\nh = matmul x W\ns = add h b        // one number per row\nt = transpose s\ny = relu t\nret y',
  'the digit network': 'image = input [1, 64]\nW1 = weight digits.W1\nb1 = weight digits.b1\nW2 = weight digits.W2\nb2 = weight digits.b2\n\nh0 = matmul image W1\nh1 = add h0 b1\nh = relu h1\ny0 = matmul h W2\ny = add y0 b2\nret y',
  'two branches': 'x = input [2, 4]\nW = weight [4, 4]\nV = weight [4, 4]\n\na = matmul x W\nb = relu a\nc = matmul a V\nd = relu b\ne = relu c\nf = add d e\nret f',
  'values by hand': '// the exercise of §3.3\na = input [2, 3] = 1 2 3 4 5 6\nb = weight [2, 1] = 10 20\n\ny = add a b\nret y',
  'a network with a skip': '// the input is added to the result, as in many large networks\nx = input [3, 4]\nU = weight [4, 8]\nV = weight [8, 4]\n\nh = matmul x U\ng = relu h\np = matmul g V\ny = add x p\nret y',
};
exports.mount = (el, api, params) => {
  const { h, svg, text, esc } = api; let seed = 1, bug = 'none', tab = api.load('tab') || 'numbers', state = null, pick = null;
  const ed = api.editor({ value: params.random ? random(+params.random) : params.text || (params.sample && SAMPLES[params.sample]) || api.load('text') || SAMPLES['a small one'], rows: 17, lang: 'net', label: 'network', onChange: (v) => { api.save('text', v); sample.set(''); later(); } });
  function random(s) { const { fn } = T.randomGraph(s); return `// random network ${s}\n` + N.textOf(fn, I.inferTypes(fn)); }
  const sample = api.select('start from', [['', 'my own text'], ...Object.keys(SAMPLES).map((k) => [k, k])], params.sample || '', (v) => { if (v) { ed.value = SAMPLES[v]; api.save('text', ed.value); run(); } });
  const verdict = h('p.pg-verdict'), graphBox = h('div'), tabs = h('div.pg-tabs'), out = h('div'), caught = h('div');
  const TABS = { numbers: 'Numbers', ir: 'IR', plan: 'Plan', file: 'Engine file', code: 'Speed' };
  for (const [k, t] of Object.entries(TABS)) tabs.append(h('button', { type: 'button', class: k === tab ? 'on' : null, onclick: (e) => { tab = k; api.save('tab', k); [...tabs.children].forEach((b) => b.classList.toggle('on', b === e.target)); detail(); } }, t));
  api.add(el, h('div.pg-cols', {},
    h('div', {}, h('div.pg-row', {}, sample, api.button('random network', () => { ed.value = random(1 + Math.floor(Math.random() * 1e6)); api.save('text', ed.value); sample.set(''); run(); })), ed.el, h('div.pg-row', { style: 'margin-top:10px' }, api.button('other input', () => { seed++; run(); }), api.select('engine', [['none', 'the correct one'], ...Object.keys(BUGS).map((k) => [k, k])], bug, (v) => { bug = v; run(); })), api.panel('Which planted bugs would this network catch?', caught)),
    h('div', {}, verdict, api.panel('The graph', graphBox), api.panel(null, tabs, out))));
  function compileText() {
    const { graph, line, x: given } = N.parse(ed.value, { named }), x = seed === 1 ? given : graph.inputs[0].shape.join() === '1,64' ? D.image(seed % D.count) : N.randomTensor(given.shape, seed * 101), x1 = seed === 1 && given.shape.join() === '1,64' && !/input\s*\[[^\]]*\]\s*=/.test(ed.value) ? D.image(7) : x;
    const order = E2.sorted(graph).nodes, fn = E.importGraph(graph), names = new Map([[fn.params[0], graph.inputs[0].name]]), vals = fn.values().filter((v) => !v.is('ret')); let k = 0; Object.keys(graph.weights).forEach((w, i) => names.set(vals[i], w)); vals.filter((v) => !v.is('weight')).forEach((v) => names.set(v, order[k++].outputs[0]));
    return { graph, line, x: x1, order, fn, names };
  }
  function run() {
    state = null; pick = null; let s;
    try { s = compileText(); } catch (e) { fail(e.line, e.message); if (/no node can run/.test(e.message)) api.goal(1); return; }
    // types as far as the rules go: each value whose arguments have types
    const types = new Map([[s.fn.params[0], s.graph.inputs[0].shape]]), notes = []; let err = null; for (const v of s.fn.values()) { if (v.is('ret')) continue; const args = v.args.map((a) => types.get(a)); if (args.some((a) => !a)) continue; try { types.set(v, I.TYPE[v.kind](args, v.attrs)); } catch (e) { err = err || { v, message: e.message }; notes[s.line[s.names.get(v)] - 1] = { text: 'does not fit', bad: true }; } }
    for (const [v, t] of types) notes[s.line[s.names.get(v)] - 1] = `[${t.join(', ')}]`; ed.mark(null, ''); ed.notes(notes); s.types = types; draw(s, err);
    if (err) { fail(s.line[s.names.get(err.v)], `${err.v.kind}: ${err.message}`, true); ed.notes(notes); api.goal(0); return; }
    s.fn.meta.output = types.get(I.resultOf(s.fn)); const sources = s.graph.nodes.map((n) => n.outputs[0]); if (sources.length > 2 && s.order.map((n) => n.outputs[0]).join() === [...sources].reverse().join()) api.goal(2);
    s.broken = BUGS[bug] || {}; s.plan = (s.broken.plan || E.planOf)(s.fn); s.want = I.interpret(s.fn, [s.x]); try { s.run = E.compile(s.fn, s.broken)(s.x); s.d = T.distance(s.run.out.data, s.want.get(I.resultOf(s.fn)).data); } catch (e) { s.d = Infinity; s.error = e.message; } state = s;
    verdict.className = 'pg-verdict' + (s.d <= 1 ? '' : ' bad'); verdict.textContent = s.error ? `The engine stopped: ${s.error}` : s.d <= 1 ? `The engine agrees with the definitions${s.d ? ` (it uses ${(100 * s.d).toFixed(s.d < 0.1 ? 1 : 0)} % of the tolerance)` : ', bit for bit'}.` : 'The engine and the definitions disagree.';
    pick = I.resultOf(s.fn); detail(); hunt(s);
  }
  function fail(line, message, drawn) { ed.mark(line, message); verdict.className = 'pg-verdict bad'; verdict.textContent = 'This network does not compile.'; if (!drawn) api.put(graphBox, h('p', {}, 'No graph yet.')); api.put(out, h('p', {}, message)); api.put(caught, h('p', {}, 'It has to compile first.')); }
  function hunt(s) {
    let n = 0; const rows = Object.entries(BUGS).map(([k, b]) => { let hits = 0; for (let i = 0; i < 20; i++) { const x = i ? N.randomTensor(s.x.shape, i * 31) : s.x; try { if (!T.agrees(s.fn, x, b)) hits++; } catch (e) { hits++; } } if (hits) n++; return { cells: [hits ? '✓' : '–', k, hits === 20 ? 'with every input' : hits ? `with ${hits} of 20 inputs` : 'not visible here'], cls: hits ? '' : 'mut' }; });
    api.put(caught, h('p', {}, h('b', {}, `${n} of 7`), n === 7 ? ', all of them.' : ' with 20 different inputs.'), api.table(null, rows)); if (rows[2].cells[0] === '✓' && s.graph.nodes.length === 1) api.goal(3); if (n === 7) api.goal(4);
  }
  function draw(s, err) {
    // columns by the longest way from the input
    const depth = new Map([[s.fn.params[0], 0]]), ops = s.fn.values().filter((v) => !v.is('ret') && !v.is('weight')); for (const v of ops) depth.set(v, 1 + Math.max(0, ...v.args.map((a) => depth.get(a) ?? 0)));
    const cols = []; for (const [v, d] of depth) (cols[d] ||= []).push(v); const W = 104, H = 58, bw = 84, tall = Math.max(...cols.map((c) => c.length)), P = new Map(); cols.forEach((c, d) => c.forEach((v, i) => P.set(v, [8 + d * W, 14 + (i + (tall - c.length) / 2) * H]))); let g = '', res = I.resultOf(s.fn);
    for (const v of ops) v.args.forEach((a, i) => { const [x, y] = P.get(v); if (P.has(a)) { const [ax, ay] = P.get(a); g += `<path d="M${ax + bw},${ay + 19} C${ax + bw + 14},${ay + 19} ${x - 14},${y + 19} ${x},${y + 19}" class="ln"/>`; } });
    for (const [v, [x, y]] of P) { const t = s.types.get(v), ws = v.is ? v.args.filter((a) => a.is?.('weight')).map((a) => s.names.get(a)) : [], bad = err && err.v === v; g += `<g data-v="${esc(s.names.get(v))}" style="cursor:pointer"><rect x="${x}" y="${y}" width="${bw}" height="38" class="${bad || v === res ? 'boxa' : ops.includes(v) ? 'box' : 'boxh'}"/>${text(x + bw / 2, y + 16, ops.includes(v) ? `${s.names.get(v)}: ${v.kind}` : s.names.get(v), { mid: 1, cls: 'b' + (bad ? ' acc' : ''), size: 11 })}${text(x + bw / 2, y + 30, bad ? 'does not fit' : t ? `[${t.join(', ')}]` : '?', { mid: 1, cls: bad ? 'acc' : 'mut', size: 10 })}${ws.length ? text(x + bw / 2, y + 49, `weight ${ws.join(', ')}`, { mid: 1, cls: 'mut', size: 9 }) : ''}</g>`; }
    const box = svg(cols.length * W, 20 + tall * H, g); box.addEventListener('click', (e) => { const q = e.target.closest('[data-v]'); if (!q || !state) return; pick = [...state.names].find(([, n]) => n === q.dataset.v)[0]; tab = 'numbers'; [...tabs.children].forEach((b, i) => b.classList.toggle('on', i === 0)); detail(); }); api.put(graphBox, h('div', { style: 'overflow-x:auto' }, box), h('div.pg-cap', {}, 'Click a box to see its numbers.'));
  }
  function detail() {
    const s = state; if (!s) return; const name = (v) => s.names.get(v), all = [s.fn.params[0], ...s.fn.values().filter((v) => !v.is('ret'))];
    if (tab === 'ir') api.put(out, h('pre.pg-pre', {}, I.print(s.fn)), h('p', {}, 'The compiler gives numbers to values that had no name in the file. The order is topological, whatever the order of your lines.'));
    else if (tab === 'plan') api.put(out, api.table(['step', 'kernel', 'reads', 'writes'], s.plan.steps.map((t, i) => [i + 1, t.kernel, t.args.join(', '), t.out])), h('p', {}, ''), api.table(['buffer', 'value', 'shape', 'bytes'], s.plan.buffers.map((b, i) => [i, `${name(all[i]) || b.name}${b.data ? ' (weight)' : ''}`, `[${b.shape.join(', ')}]`, 4 * size(b.shape)])));
    else if (tab === 'file') { const f = E2.writeEngine(s.plan), hex = []; for (let i = 0; i < Math.min(f.length, 1024); i += 16) { const r = [...f.subarray(i, i + 16)]; hex.push(`${String(i).padStart(5)}  ${r.map((b) => b.toString(16).padStart(2, '0')).join(' ').padEnd(47)}  ${r.map((b) => (b > 31 && b < 127 ? String.fromCharCode(b) : '·')).join('')}`); } api.put(out, h('p', {}, `${f.length.toLocaleString('en')} bytes. `, api.button('Save it', async (e) => { e.target.textContent = await api.download('network.engine', f); })), h('pre.pg-pre', {}, hex.join('\n') + (f.length > 1024 ? '\n…' : ''))); }
    else if (tab === 'code') { const go = E.prepare(s.plan, s.broken.table || E.kernels), t = bench(() => go(s.x.data), { warmup: 500, samples: 200, inner: 50 }), i = bench(() => I.interpret(s.fn, [s.x]), { warmup: 200, samples: 100, inner: 20 }), flop = s.fn.values().reduce((a, v) => { if (v.is('ret') || v.is('weight')) return a; const o = size(s.types.get(v)); return a + (v.is('matmul') ? 2 * o * s.types.get(v.args[0])[1] : v.is('transpose') ? 0 : o); }, 0); api.put(out, api.bars([{ label: 'engine', value: t.median, text: api.us(t.median) }, { label: 'interpreter', value: i.median, text: api.us(i.median), pale: true }]), h('p', {}, `${flop.toLocaleString('en')} arithmetic operations, so the engine reaches ${(flop / t.median).toFixed(2)} GFLOP/s in your browser.`)); }
    else { const v = pick, t = s.types.get(v), want = s.want.get(v), i = all.indexOf(v), got = s.run && s.plan === undefined ? null : s.run && !['square transpose', 'matmul in place'].includes(bug) ? s.run.bufs[i] : v === I.resultOf(s.fn) && s.run ? s.run.out : null, shape = t.length === 1 ? [1, t[0]] : t, off = (a, b) => got && !(T.distance([got.data[a * shape[1] + b]], [want.data[a * shape[1] + b]]) <= 1), same = got && T.distance(got.data, want.data) <= 1, cell = Math.max(14, Math.min(44, 560 / shape[1])), dg = cell > 26 ? 2 : null;
      api.put(out, h('p', {}, h('b', {}, name(v)), ` f32[${t.join(', ')}]`, v.is ? (v.is('weight') ? ', a weight' : ` = ${v.kind} ${v.args.map(name).join(' ')}`) : ', the input', '. Red is negative.'), api.matrix(want.data, ...shape, { cell, digits: dg, title: got ? (same ? 'by the definition and by the engine' : 'by the definition') : 'by the definition' }), got && !same ? api.matrix(got.data, ...shape, { cell, digits: dg, wrong: off, title: 'by the engine; wrong elements framed' }) : null);
      if (v === I.resultOf(s.fn) && t.join() === '1,10') api.add(out, h('p', {}, 'The largest score is at ', h('b', {}, String(want.data.indexOf(Math.max(...want.data)))), '.')); }
  }
  const later = api.debounce(run, 300); run(); return () => later.stop();
};
