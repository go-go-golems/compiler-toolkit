// Chapter 18's interactives: now or later, residual programs, merged instructions, compiling late, modes, generated code. The models come from lib/18.js.
const S18 = {
  num: (n) => n.toLocaleString('en-US'), cache: {}, once: (key, f) => S18.cache[key] ||= f(),
  list: (n) => `[${Array.from({ length: n }, (_, i) => i + 1).join(', ')}]`,
  APPEND: 'append([], L, L).\nappend([H|T], L, [H|R]) :- append(T, L, R).\n',
  GRAPH: 'edge(a,b). edge(b,c). edge(c,a). edge(c,d).\n',
  PATH: 'path(X,Y) :- edge(X,Y).\npath(X,Y) :- path(X,Z), edge(Z,Y).\n',
  QUEENS: 'queens(N, Qs) :- numbers(N, Ns), pick(Ns, [], Qs).\npick([], Qs, Qs).\npick(Ns, Sofar, Qs) :-\n  select(Q, Ns, Rest), safe(Q, 1, Sofar), pick(Rest, [Q|Sofar], Qs).\nsafe(_, _, []).\nsafe(Q, D, [P|Ps]) :-\n  P =\\= Q + D, P =\\= Q - D, E is D + 1, safe(Q, E, Ps).\nselect(X, [X|T], T).\nselect(X, [H|T], [H|R]) :- select(X, T, R).\nnumbers(0, []) :- !.\nnumbers(N, [N|Ns]) :- M is N - 1, numbers(M, Ns).\n',
  ROUTES: 'edge(a,b).\nedge(a,c).\nedge(b,d).\nedge(c,d).\npath(X,Y) :- edge(X,Y).\npath(X,Y) :- edge(X,Z), path(Z,Y).\n',
  START: 'start(R) :- colour(C), size(S), pair(C, S, P), box(P, B), label(B, L), wrap(L, R).\ncolour(red).\nsize(large).\npair(C, S, p(C, S)).\nbox(P, box(P)).\nlabel(box(P), l(P, new)).\nwrap(L, done(L)).\n',
};
S18.REVERSE = 'reverse([], []).\nreverse([H|T], R) :- reverse(T, S), append(S, [H], R).\n' + S18.APPEND;
S18.TURN = 'reverse(L, R) :- turn(L, [], R).\nturn([], R, R).\nturn([H|T], A, R) :- turn(T, [H|A], R).\n';
S18.PROGS = { 'reverse, 30 items': [S18.REVERSE, `reverse(${S18.list(30)}, R)`], 'six queens': [S18.QUEENS, 'queens(6, Qs)'], 'paths in a small graph': [S18.ROUTES, 'path(X, Y)'] };
globalThis.S18 = S18;
const num = S18.num;

/* ---------------------------------------------------------------- 18.1 now or later */
S18.expressions = ['2 * (n + 3 * 4)', '(n + 1) * (2 + 5)', 'n * 0 + 3', '(a + 2 * 3) * (b + 1)'];
S18.hand = (text) => S18.once('hand ' + text, () => {
  const e = Spec.tree(text), list = Spec.decisions(e), program = Spec.parse(Spec.SAMPLES.value.text), env = Object.fromEntries(list.filter((d) => d.e.op === 'variable').map((d) => [d.e.name, 5])), made = Spec.specialise(program, 'value', { e });
  return { e, list, code: made.text, general: Spec.evaluate(program, 'value', [e, env]).steps, special: Spec.evaluate(made.program, made.main, [env]).steps };
});
Book.sketch('18/by-hand', {
  title: 'Now or later?', kind: 'builder', paper: { solution: true }, about: 'e is known, env is not. The framed node is next. Its parts have been dealt with already.',
  params: { expression: { value: S18.expressions[0], options: S18.expressions }, solution: { value: false, label: 'show all decisions' } },
  setup: ({ expression }) => S18.hand(expression), init: () => ({ i: 0, msg: '' }),
  draw({ m, p, s }) {
    const at = p.solution ? m.list.length : s.i, done = new Map(m.list.slice(0, at).map((d) => [d.path, d])), next = m.list[at], S = 11.5; let o = V.label(24, 18, 'the expression');
    const node = (e, path) => ({ e, path, kids: e.left ? [node(e.left, path + '.0'), node(e.right, path + '.1')] : [] }), name = (d) => d.e.left ? d.e.op : d.e.op === 'number' ? String(d.e.number) : d.e.name, by = new Map(m.list.map((d) => [d.path, d]));
    const lay = V.layout(node(m.e, '0'), { width: (d) => Math.max(30, V.cw(by.get(d.path).code, 10.5) + 12), gapX: 12, gapY: 56, x: 24, y: 42 });
    for (const q of lay.nodes) if (q.parent) o += V.line(q.parent.x, q.parent.y + (done.has(q.parent.d.path) ? 25 : 6), q.x, q.y - 14, 'mut');
    for (const q of lay.nodes) { const d = done.get(q.d.path), on = next && next.path === q.d.path; o += V.rect(q.x - 14, q.y - 14, 28, 20, `f-paper ${on ? 'acc' : 'ink'}`, { sw: on ? 2.2 : 1 }) + V.code(q.x, q.y + 1, name(q.d), 'b', { a: 'middle', size: 12.5 }); if (d) { const w = V.cw(d.code, 10.5) + 10; o += V.rect(q.x - w / 2, q.y + 8, w, 17, d.now ? 'f-ink' : 'f-paper acc') + V.code(q.x, q.y + 20, d.code, d.now ? 'f-paper b' : 'acc', { a: 'middle', size: 10.5 }); } }
    const x = 396; o += V.label(x, 18, 'decided so far') + (at ? '' : V.text(x, 42, 'nothing yet', 'mut', { size: 12 })); m.list.slice(0, at).forEach((d, i) => { const y = 42 + i * 20; o += V.code(x, y, V.cut(Spec.showTree(d.e), 21), '', { size: S }) + V.text(x + 172, y, d.now ? 'now' : 'later', d.now ? 'b' : 'acc b', { size: 12 }); });
    const y = Math.max(42 + m.list.length * 20 + 16, 42 + lay.depth * 56 + 46); o += V.line(24, y - 12, 656, y - 12, 'hair') + V.label(24, y + 8, 'what remains'); o += at < m.list.length ? V.text(150, y + 8, 'appears when all nodes are decided', 'mut', { size: 12 }) : V.code(150, y + 8, m.code, 'b', { size: 12 });
    return V.svg(y + 20, o);
  },
  say: ({ m, p, s }) => p.solution || s.i >= m.list.length ? `All ${m.list.length} nodes are decided. In a run, \`value\` takes ${m.general} steps: ${m.general - m.special} questions and ${m.special} steps of work. What remains takes only the ${m.special}. A filled result is a value, a red one is code.` : s.msg || `The next node is \`${Spec.showTree(m.list[s.i].e)}\`. Can its value be computed now?`,
  actions: [{ act: 'now', label: 'Compute it now' }, { act: 'later', label: 'Write code for later' }, { act: 'reset', label: 'Start over' }],
  act(a, { m, s, p }) {
    if (a === 'reset') { s.i = 0; s.msg = ''; return; } const d = m.list[s.i]; if (!d || p.solution) return; const t = `\`${Spec.showTree(d.e)}\``;
    if ((a === 'now') === d.now) { s.i++; const n = m.list[s.i]; s.msg = `Right: ${d.why}.${n ? ` The next node is \`${Spec.showTree(n.e)}\`.` : ''}`; } else s.msg = a === 'now' ? `Not possible for ${t}: ${d.why}.${d.e.op === '*' && d.parts?.some((q) => q.value === 0) ? ' That anything times 0 is 0 is a law about multiplication, and `value` does not use it.' : ''}` : `Code for ${t} would give the right result, but every run would do this again, and ${d.why}. Compute it now.`;
  },
});

/* ---------------------------------------------------------------- 18.2 residual programs */
S18.cases = {
  'power, n = 3': ['power', { n: '3' }, { x: '5' }], 'power, x = 2': ['power', { x: '2' }, { n: '3' }], 'power, both known': ['power', { x: '2', n: '3' }, {}], 'add, n = 4': ['add', { n: '4' }, { x: '0' }], 'add, x = 0': ['add', { x: '0' }, { n: '4' }],
  'value, the expression': ['value', { e: '2 * (n + 3 * 4)' }, { env: '{ n: 5 }' }], 'value, env only': ['value', { env: '{ n: 5 }' }, { e: '2 * (n + 3 * 4)' }], 'run, the instructions and p': ['machine', { code: Spec.SAMPLES.machine.args.code, p: '0' }, { a: '1' }],
};
S18.lines = (text, max = 92) => text.split('\n').flatMap((l) => { const wide = l.match(/^ */)[0].length, pad = ' '.repeat(wide > 4 ? (l.trim()[0] === ':' ? 6 : 2) : wide); return V.wrap(l.trim(), max - pad.length).map((t, i) => pad + (i ? '    ' : '') + t); });
Book.sketch('18/explore', {
  title: 'What remains', kind: 'explorer', paper: { shown: true }, about: 'A program in the small language, the arguments that are known early, and the residual program.',
  params: { example: { value: 'add, n = 4', options: Object.keys(S18.cases), label: 'case' }, shown: { value: false, label: 'show what remains' }, own: { value: '', text: true, label: 'or your own function, such as f = (x, n) => n === 0 ? 0 : x + f(x, n - 1)' }, early: { value: '', text: true, label: 'known early for your own, such as n = 3' } },
  setup({ example, own, early }) {
    let text, name, now, late = null; const val = (k, t) => k === 'e' ? Spec.tree(t) : Spec.literal(t);
    if (own.trim()) { text = own.trim(); now = Object.fromEntries(early.split(/,(?=\s*\w+\s*=)/).map((x) => x.trim()).filter(Boolean).map((x) => { const q = x.match(/^(\w+)\s*=\s*([^]+)$/); if (!q) throw new Error('Write what is known as in: n = 3, x = 2'); return [q[1], q[2]]; })); } else { const c = S18.cases[example]; text = Spec.SAMPLES[c[0]].text.split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n').trim(); now = c[1]; late = c[2]; }
    const program = Spec.parse(text), f = [...program.values()][0]; name = f.name; for (const k of Object.keys(now)) if (!f.params.includes(k)) throw new Error(`${name} has no parameter ${k}`); const vals = Object.fromEntries(Object.entries(now).map(([k, t]) => [k, val(k, t)])); let made = null, bad = null; try { made = Spec.specialise(program, name, vals); } catch (e) { bad = e.message; }
    let counts = null; if (made && late) { const v = Object.fromEntries(Object.entries(late).map(([k, t]) => [k, val(k, t)])), all = f.params.map((q) => q in vals ? vals[q] : v[q]), a = Spec.evaluate(program, name, all), b = Spec.evaluate(made.program, made.main, f.params.filter((q) => !(q in vals)).map((q) => v[q])); if (JSON.stringify(a.value) !== JSON.stringify(b.value)) throw new Error('the two programs disagree'); counts = { a: a.steps, b: b.steps, value: a.value, late: Object.entries(late).map(([k, t]) => `${k} = ${t}`).join(', ') }; }
    return { text, name, now: Object.entries(now).map(([k, t]) => `${k} = ${t}`).join(', '), made, bad, counts };
  },
  draw({ m, p }) {
    let y = 20, o = V.label(24, y, 'the program'); const put = (t, cls = '') => S18.lines(t).forEach((l) => { y += 17; o += `<g xml:space="preserve">${V.code(24 + (l.length - l.trimStart().length) * 6.65, y, l.trim(), cls, { size: 11 })}</g>`.replace(/<\/?g[^>]*>/g, ''); });
    put(m.text); y += 28; o += V.label(24, y, 'known early'); put(m.now || 'nothing'); y += 28; o += V.label(24, y, 'what remains', 'acc'); if (!p.shown) return V.svg(y + 34, o + V.text(24, y + 18, 'Write it down before you look.', 'mut', { size: 12 })); if (m.made) put(m.made.text, 'b'); else V.wrap(m.bad[0].toUpperCase() + m.bad.slice(1) + '.', 100).forEach((l) => { y += 17; o += V.text(24, y, l, 'acc b', { size: 12 }); });
    if (m.counts) { y += 30; const c = m.counts, top = Math.max(c.a, c.b, 1), bar = (t, n, cls) => { o += V.text(24, y, t, '', { size: 12 }) + V.rect(130, y - 10, Math.max(2, n / top * 330), 13, cls) + V.text(138 + Math.max(2, n / top * 330), y + 1, `${n} step${n === 1 ? '' : 's'}`, 'b', { size: 12 }); y += 20; }; bar('the program', c.a, 'f-ink'); bar('what remains', c.b, 'f-acc'); y -= 6; } return V.svg(y + 14, o);
  },
  say: ({ m, p }) => !p.shown ? 'Which tests can be answered now? Does the recursion end, or does a call have to stay?' : m.bad ? 'The partial evaluator was stopped. A known argument takes ever new values, and the test that would end this is late.' : m.counts ? `Both give ${JSON.stringify(m.counts.value)}${m.counts.late ? ` for ${m.counts.late.length > 40 ? 'the example expression' : m.counts.late}` : ''}${m.counts.a === m.counts.b ? ', and nothing is saved: no test and no operation could be carried out early' : ''}. ${m.made.functions.length === 1 && !/\w_\d+\(/.test(m.made.text.replace(/^const \w+/, '')) ? 'No call is left.' : `${m.made.functions.length === 1 ? 'One function is left. It calls itself, because the known arguments come back unchanged.' : `${['', '', 'Two', 'Three', 'Four', 'Five'][m.made.functions.length] || 'Several'} functions are left, one for each set of known arguments that comes back.`}`}` : 'This is the residual program for your function.',
});

/* ---------------------------------------------------------------- 18.4 merging */
S18.mergeCases = { reverse: { p: S18.REVERSE, q: `reverse(${S18.list(30)}, R)`, show: 'append([H|T], L, [H|R]) :- append(T, L, R).' }, 'six queens, first answer': { p: S18.QUEENS, q: 'queens(6, Qs)', show: 'safe(Q, D, [P|Ps]) :- P =\\= Q + D, P =\\= Q - D, E is D + 1, safe(Q, E, Ps).' }, 'paths in a small graph': { p: S18.ROUTES, q: 'path(X, Y)', show: 'path(X,Y) :- edge(X,Z), path(Z,Y).' } };
S18.measure = (name, merges) => S18.once(`merge ${name} ${merges.join(';')}`, () => { const c = S18.mergeCases[name]; return Spec.profile(c.p, c.q, merges, { answers: /first/.test(name) ? 1 : 50 }); });
Book.sketch('18/merge', {
  title: 'Four merges', kind: 'puzzle', about: 'Select a pair to merge it. The program runs again after every merge, and the pairs are counted anew.',
  params: { program: { value: 'reverse', options: Object.keys(S18.mergeCases) } },
  setup: ({ program }) => ({ name: program, best: S18.once('best ' + program, () => { const c = S18.mergeCases[program], merges = []; for (let i = 0; i < 4; i++) { const [a, b] = S18.measure(program, merges).pairs[0]; merges.push([a, b]); } return S18.measure(program, merges).dispatches; }), start: S18.measure(program, []).dispatches }), init: () => ({ merges: [] }),
  draw({ m, s }) {
    const now = S18.measure(m.name, s.merges), code = Spec.showCode(S18.mergeCases[m.name].show, s.merges), W = 330; let o = V.label(24, 18, 'dispatches') + V.rect(24, 26, W, 15, 'f-paper hair') + V.rect(24, 26, now.dispatches / m.start * W, 15, 'f-acc') + V.text(24 + W + 10, 38, num(now.dispatches), 'acc b', { size: 14 }) + V.text(24 + W + 70, 38, `of ${num(m.start)} before`, 'mut', { size: 12 }) + V.text(656, 38, `${s.merges.length} of 4 merges used`, 'b', { a: 'end', size: 12 });
    o += V.label(24, 66, 'one clause of the program'); let y = 84; code.forEach((parts) => { const h = parts.length * 15 + 3; o += V.rect(24, y - 12, 206, h, `f-paper ${parts.length > 1 ? 'acc' : 'hair'}`, { sw: parts.length > 1 ? 1.6 : 1 }) + parts.map((t, j) => V.code(30, y + j * 15, V.cut(t, 32), '', { size: 10.5 })).join(''); y += h + 3; });
    const all = S18.once('height ' + m.name, () => Spec.showCode(S18.mergeCases[m.name].show, []).length * 21 + 84), x = 254; o += V.label(x, 66, 'pairs in the run, most frequent first'); const rows = now.pairs.slice(0, 7), top = rows.length ? rows[0][2] : 1, full = s.merges.length >= 4;
    rows.forEach(([a, b, n], i) => { const yy = 76 + i * 37, act = full ? undefined : `pair:${i}`, short = (t) => { const l = Spec.opsOf(t); return l.length < 3 ? l.join(' + ') : `${l[0]} + … + ${l.at(-1)} (${l.length} parts)`; }; o += V.rect(x, yy, 402, 32, `f-paper ${full ? 'hair' : 'ink'}`, { act, name: `merge ${short(a)} and ${short(b)}` }) + V.code(x + 8, yy + 13, V.cut(short(a), 48), full ? 'mut' : '', { size: 10.5, act }) + V.code(x + 8, yy + 26, V.cut(short(b), 48), full ? 'mut' : '', { size: 10.5, act }) + V.rect(x + 320 - n / top * 60, yy + 10, n / top * 60, 11, full ? 'f-fill2' : 'f-ink') + V.text(x + 394, yy + 20, num(n), full ? 'mut' : 'b', { a: 'end', size: 12 }); });
    if (!rows.length) o += V.text(x, 92, 'No pair is left that may be merged.', 'mut', { size: 12 }); return V.svg(Math.max(all, 76 + 7 * 37 + 8), o);
  },
  say({ m, s }) { const now = S18.measure(m.name, s.merges).dispatches; if (!s.merges.length) return 'Each row is a pair of instructions, with the number of times that the second was carried out right after the first.'; if (s.merges.length < 4) return `Merged. ${num(m.start - now)} dispatches are saved so far.`; return now <= m.best ? `${num(now)} dispatches are left of ${num(m.start)}. Taking the most frequent pair each time gives ${num(m.best)} as well${now < m.best ? ', or rather more: you have done better' : ''}.` : `${num(now)} dispatches are left. Taking the most frequent pair each time leaves ${num(m.best)}.`; },
  actions: [{ act: 'undo', label: 'Undo the last merge' }, { act: 'reset', label: 'Start over' }],
  act(a, { m, s }) { if (a === 'undo') s.merges = s.merges.slice(0, -1); if (a === 'reset') s.merges = []; if (a.startsWith('pair:') && s.merges.length < 4) { const p = S18.measure(m.name, s.merges).pairs[+a.slice(5)]; if (p) s.merges = [...s.merges, [p[0], p[1]]]; } },
});

/* ---------------------------------------------------------------- 18.6 compile now, later or never */
S18.waits = [0, 1, 2, 5, 10, 20, 50, 100, 200, Infinity]; S18.waitName = (t) => t === 0 ? 'before the run' : t === Infinity ? 'never' : `after ${t} call${t === 1 ? '' : 's'}`;
S18.runs = { 'six queens': [S18.QUEENS, 'queens(6, Qs)'], 'each used once': [S18.START, 'start(R)'] };
Book.sketch('18/when', {
  title: 'When to compile', kind: 'race', about: 'Red: the cost of compiling. Filled: dispatches of interpreted code. Shaded: dispatches of compiled code. Those of the query itself are left out.',
  params: { program: { value: 'six queens', options: Object.keys(S18.runs) }, after: { value: 'before the run', options: S18.waits.map(S18.waitName), label: 'compile' }, price: { value: '20', options: ['1', '5', '20', '100'], label: 'price' } },
  setup({ program, after, price }) { const h = S18.once('heat ' + program, () => Spec.heat(...S18.runs[program])); return { all: S18.waits.map((t) => ({ t, ...Spec.delayed(h, t, +price) })), pick: S18.waits.findIndex((t) => S18.waitName(t) === after) }; },
  draw({ m }) {
    const c = m.all[m.pick], top = Math.max(...m.all.map((q) => q.total)), H = 150, X = (i) => 382 + i * 28; let o = V.label(24, 18, 'predicate') + V.text(196, 18, 'calls', 'mut', { a: 'end' }) + V.text(208, 18, 'its share of the total', 'mut');
    const big = Math.max(...m.all.flatMap((q) => q.rows.map((r) => r.build + r.slow + r.fast))); c.rows.forEach((r, i) => { const y = 42 + i * 25; let x = 208; o += V.code(24, y, V.cut(r.name, 18), '', { size: 11.5 }) + V.text(196, y, num(r.calls), '', { a: 'end', size: 12 }); for (const [n, cls] of [[r.build, 'f-acc'], [r.slow, 'f-ink'], [r.fast, 'f-fill2 ink']]) { const w = n / big * 120; if (n) o += V.rect(x, y - 11, Math.max(1, w), 14, cls); x += w; } });
    o += V.line(350, 12, 350, 246, 'hair') + V.label(372, 18, 'the whole run'); m.all.forEach((q, i) => { let y = 36 + H; for (const [n, cls] of [[q.build, 'f-acc'], [q.rows.reduce((a, r) => a + r.slow, 0), 'f-ink'], [q.rows.reduce((a, r) => a + r.fast, 0), 'f-fill2 ink']]) { const h = n / top * H; y -= h; if (n) o += V.rect(X(i), y, 20, h, cls); } const on = i === m.pick; o += V.text(X(i) + 10, 52 + H, q.t === Infinity ? 'never' : q.t, on ? 'acc b' : 'mut', { a: 'middle', size: 10 }); if (on) o += V.line(X(i) - 1, 58 + H, X(i) + 21, 58 + H, 'acc', { sw: 2 }); }); o += V.line(376, 36 + H, 664, 36 + H, 'ink') + V.text(372, 76 + H, 'compiled after so many calls', 'mut', { size: 11 }) + V.text(372, 98 + H, num(c.total), 'acc b', { size: 15 }) + V.text(426, 98 + H, `= ${num(c.build)} to compile + ${num(c.run)} to run`, '', { size: 12 });
    return V.svg(260, o);
  },
  say: ({ m }) => { const c = m.all[m.pick], best = m.all.reduce((a, b) => b.total < a.total ? b : a); return `${c.made ? `${c.made} of ${c.rows.length} predicates are compiled` : 'Nothing is compiled'}, and the run costs ${num(c.total)} in all. ${best.total === c.total ? 'No other moment is better for this program and price.' : !best.made ? 'It would be cheaper to compile nothing.' : `The lowest bar costs ${num(best.total)}.`}`; },
});

/* ---------------------------------------------------------------- 18.7 modes */
S18.modes = { 'append(in, in, out)': { m: ['in', 'in', 'out'], goal: 'append([1, 2], [3], Z)', det: 'det: exactly one answer', both: 'The other clause needs `[]` in A1, so only one of the two can fit. No choice point is needed, and there is always one answer.' }, 'append(out, out, in)': { m: ['out', 'out', 'in'], goal: 'append(X, Y, [1, 2])', det: 'multi: at least one answer', both: 'The clause `append([], L, L)` fits this goal too, since A1 is unbound. Both clauses have to be tried, so a choice point is needed.' }, 'append(in, in, in)': { m: ['in', 'in', 'in'], goal: 'append([1], [2], [1, 2])', det: 'semidet: at most one answer', both: 'A1 decides between the clauses, so no choice point is needed. The other tests can still fail.' } };
Book.sketch('18/modes', {
  title: 'Which tests are left?', kind: 'drill', paper: { solution: true }, about: 'The tests that the code for append([H|T], L, [H|R]) makes. Select those that the declaration does not answer, then check.',
  params: { mode: { value: 'append(in, in, out)', options: Object.keys(S18.modes) }, solution: { value: false, label: 'show the answers' } },
  setup: ({ mode }) => ({ ...S18.modes[mode], list: Spec.modeTests(S18.modes[mode].m) }), init: () => ({ open: [], checked: false }),
  draw({ m, p, s }) {
    const shown = p.solution || s.checked; let o = V.text(24, 20, 'a goal of this kind:', 'mut', { size: 12 }) + V.code(140, 20, m.goal, 'b', { size: 12 });
    m.list.forEach((q, i) => { const y = 50 + i * 26, on = p.solution ? !q.answer : s.open.includes(i), fresh = i === 0 || m.list[i - 1].ins !== q.ins, wrong = shown && on !== !q.answer, act = p.solution ? undefined : `q:${i}`; if (fresh) o += V.code(24, y, q.ins, '', { size: 11 }); o += V.rect(166, y - 15, 232, 21, `${on ? 'f-sel' : 'f-paper'} ${on ? 'acc' : 'hair'}`, { act, name: q.text, sw: on ? 1.6 : 1 }) + V.text(174, y, q.text, on ? 'b' : '', { size: 12, act }); if (shown) o += V.text(410, y, q.answer ? V.cut(q.answer, 46) : 'left: it depends on the goal', wrong ? 'acc b' : q.answer ? 'mut' : 'b', { size: 11.5 }); });
    const y = 50 + 9 * 26 + 6; return V.svg(y + 16, o + V.text(24, y, shown ? m.det : `${s.open.length} selected`, 'b', { size: 12.5 }));
  },
  say({ m, p, s }) { if (p.solution) { const n = m.list.filter((q) => !q.answer).length; return `${n} of ${m.list.length} tests ${n === 1 ? 'is' : 'are'} left. ${m.both}`; } if (!s.checked) return 'A test disappears if the declaration alone gives its result, or shows that nobody needs it. An output is a place that nobody reads before it is filled.'; const bad = m.list.filter((q, i) => s.open.includes(i) !== !q.answer).length; return bad ? `${bad} of your decisions ${bad === 1 ? 'is' : 'are'} wrong. The reasons in red say why. Change them and look again.` : `Right: left of the ${m.list.length} tests: ${m.list.filter((q) => !q.answer).length}. ${m.both}`; },
  actions: [{ act: 'check', label: 'Check' }, { act: 'reset', label: 'Start over' }],
  act(a, { s }) { if (a === 'reset') { s.open = []; s.checked = false; } if (a === 'check') s.checked = true; if (a.startsWith('q:')) { const i = +a.slice(2); s.open = s.open.includes(i) ? s.open.filter((x) => x !== i) : [...s.open, i]; } },
});

/* ---------------------------------------------------------------- 18.9 plan and code side by side */
S18.rules = { 'all paths': S18.PATH, 'near a new page': 'near(X,Z) :- link(X,Y), link(Y,Z), new(Z).', 'rings of links': 'ring(X,Y,Z) :- link(X,Y), link(Y,Z), link(Z,X).', 'a constant, and a variable twice': 'odd(X) :- sees(X,X), at(X,rome), knows(X,Y), sees(Y,X).' };
S18.sizes = { new: 1, sibling: 20 };
S18.study = (text, options) => { const program = Datalog.program(text), sizes = new Map([...program.arity.keys()].map((r) => [r, S18.sizes[r] ?? (program.derived.has(r) ? 1000 : 100)])); if (program.rules.length > 6) throw new Error('At most six rules here'); return { program, made: Spec.generate(program, { sizes, order: options.asWritten ? 'as written' : 'planned', index: options.index }) }; };
Book.sketch('18/code', {
  title: 'The plan and its code', kind: 'map', about: 'Select a line of the code or a goal of the plan. The other side shows what belongs to it.',
  params: { rules: { value: 'all paths', options: Object.keys(S18.rules) }, index: { value: true, label: 'use indexes' }, asWritten: { value: false, label: 'order as written' }, own: { value: '', text: true, label: 'your own rules (optional)' } },
  setup: (p) => { const r = S18.study(p.own.trim() || S18.rules[p.rules], p), at = r.made.lines.findIndex((l) => l.plan && l.step === 1 && l.plan.version.includes('delta')); return { ...r, at: at >= 0 ? at : Math.max(0, r.made.lines.findIndex((l) => l.step === 1), r.made.lines.findIndex((l) => l.step === 0)) }; }, init: (m) => ({ at: m.at }),
  draw({ m, s }) {
    const { lines } = m.made, cur = lines[s.at] || lines[m.at], plan = cur.plan, step = cur.step, S = 10; let o = V.label(270, 18, 'the generated code'); lines.forEach((l, i) => { const y = 38 + i * 16.5, on = plan && l.plan === plan && l.step !== undefined && l.step === step; if (on) o += V.rect(264, y - 12, 410, 16, 'f-sel'); const pad = l.text.length - l.text.trimStart().length; o += V.code(270 + pad * V.cw(' ', S), y, V.cut(l.text.trim(), 67 - pad), /^\s*\/\//.test(l.text) ? 'mut' : on ? 'b' : '', { size: S, act: `line:${i}` }); });
    o += V.line(256, 10, 256, 38 + lines.length * 16.5, 'hair') + V.label(24, 18, 'the plan'); if (!plan) return V.svg(Math.max(52 + lines.length * 16.5, 250), o + V.text(24, 42, 'This line belongs to the whole program:', '', { size: 12 }) + V.text(24, 58, /^const/.test(cur.text) ? 'it gets a relation from the database.' : /^while/.test(cur.text) ? 'it ends a round, and goes on if' : 'it ends the work on a group of', '', { size: 12 }) + V.text(24, 74, /^const/.test(cur.text) ? '' : /^while/.test(cur.text) ? 'a relation has grown.' : 'relations or a loop.', '', { size: 12 }));
    V.wrap(plan.rule.text.replace(/\s+/g, ' '), 36).slice(0, 3).forEach((t, i) => { o += V.code(24, 38 + i * 14, t, 'mut', { size: 10 }); }); const seen = new Set(); let y = 92;
    plan.steps.forEach((st, k) => { const goal = plan.rule.body[plan.order[k]], on = step === k, i = lines.findIndex((l) => l.plan === plan && l.step === k), gives = goal.args.flatMap((a, c) => a.var && !seen.has(a.var) ? (seen.add(a.var), [`${a.var} = ${Spec.LETTER[k]}[${c}]`]) : []); o += V.rect(16, y - 15, 230, 50, `${on ? 'f-sel' : 'f-paper'} ${on ? 'acc' : 'hair'}`, { act: `line:${i}`, name: `goal ${Datalog.showGoal(goal)}` }) + V.code(24, y, V.cut(`${Spec.LETTER[k]}: ${Datalog.showGoal(goal)}`, 32), 'b', { size: 11.5, act: `line:${i}` }) + V.text(24, y + 14, V.cut(st.find.length ? `look up ${st.find.map(([c, q]) => `column ${c} = ${Spec.cell(q)}`).join(', ')}` : `all rows of ${st.rel}.${st.from}`, 42), '', { size: 11, act: `line:${i}` }) + V.text(24, y + 28, V.cut([st.check.length ? `test ${st.check.map(([c, q]) => `${Spec.LETTER[k]}[${c}] = ${Spec.cell(q)}`).join(', ')}` : '', gives.length ? `gives ${gives.join(', ')}` : ''].filter(Boolean).join('; ') || 'gives nothing new', 42), 'mut', { size: 11, act: `line:${i}` }); y += 56; });
    const i = lines.findIndex((l) => l.plan === plan && l.step === plan.steps.length), on = step === plan.steps.length; o += V.rect(16, y - 15, 230, 22, `${on ? 'f-sel' : 'f-paper'} ${on ? 'acc' : 'hair'}`, { act: `line:${i}`, name: 'the head' }) + V.code(24, y, V.cut(`add ${plan.rel}(${plan.row.map(Spec.cell).join(', ')})`, 32), 'b', { size: 11.5, act: `line:${i}` }); return V.svg(Math.max(52 + lines.length * 16.5, y + 20, 250), o);
  },
  say({ m, s }) { const cur = m.made.lines[s.at] || m.made.lines[m.at]; if (!cur.plan) return `The whole program has ${m.made.lines.length} lines and ${m.made.tokens} tokens.`; if (cur.step === undefined) return 'A comment: the rule, and which goal reads the delta.'; if (cur.step === cur.plan.steps.length) return 'The head: each argument is a column of a row that some step has in hand.'; const st = cur.plan.steps[cur.step]; return `${st.find.length ? 'A lookup: the values were known before the row is taken.' : 'A loop over all rows of one part.'} ${st.check.length ? 'The `if` compares what no lookup has settled.' : 'Nothing has to be compared any more.'}`; },
  act(a, { s }) { if (a.startsWith('line:')) s.at = +a.slice(5); },
});

/* ---------------------------------------------------------------- 18.10 break-even */
// the site of §13.1: a home page h linked with n pages in both directions, and the first half of them in a chain
S18.page = (i) => i === 0 ? 'h' : i <= 5 ? 'abcde'[i - 1] : 'p' + i;
S18.site = (n) => { const e = []; for (let i = 1; i <= n; i++) e.push([S18.page(i), 'h'], ['h', S18.page(i)]); for (let i = 1; i < Math.ceil(n / 2); i++) e.push([S18.page(i), S18.page(i + 1)]); return e; };
S18.facts = (rel, rows) => rows.map((r) => `${rel}(${r.join(',')}).`).join('\n') + '\n';
S18.near = (n) => S18.facts('link', S18.site(n)) + 'new(c).\n' + S18.rules['near a new page'];
S18.ring = (n) => S18.facts('link', S18.site(n)) + S18.rules['rings of links'];
S18.chain = (n) => S18.facts('edge', Array.from({ length: n - 1 }, (_, i) => ['n' + i, 'n' + (i + 1)])) + S18.PATH;
S18.cost = (n) => S18.once('cost ' + n, () => { const p = Datalog.program(S18.near(n)), out = {}; for (const w of ['rule', 'plan', 'code']) { const r = Spec.run(p, w); out[w] = { work: r.work, asked: r.asked, built: r.built }; } return out; });
S18.total = (c, price) => c.work + c.asked + c.built.asked + c.built.tokens * price;
S18.line = (way, price) => { const a = S18.total(S18.cost(100)[way], price), b = S18.total(S18.cost(200)[way], price), k = (b - a) / 100; return { k, c: a - 100 * k }; };       // all counts are straight lines in n
S18.meets = (one, two, price) => { const a = S18.line(one, price), b = S18.line(two, price); return Math.max(0, Math.ceil((b.c - a.c) / (a.k - b.k))); };
Book.sketch('18/break-even', {
  title: 'When does building pay?', kind: 'comparison', about: 'One run of near(X,Z) :- link(X,Y), link(Y,Z), new(Z) in the good order, on a site with n pages and a home page. The cost is work, questions and building.',
  params: { n: { value: 40, min: 10, max: 400, step: 10, label: 'n, pages besides h' }, price: { value: '3', options: ['1', '3', '10', '30', '100'], label: 'questions that one token costs' } },
  setup: ({ price }) => ({ price: +price, series: ['rule', 'plan', 'code'].map((w) => ({ w, pts: [10, 100, 200, 300, 400].map((n) => [n, S18.total(S18.cost(n)[w], +price)]) })) }), init: () => ({ ms: null }),
  draw({ m, p, s }) {
    const names = { rule: 'rule', plan: 'plan', code: 'code' }, full = { rule: 'join of §13.2', plan: 'follow a plan', code: 'generated code' }, c = S18.cost(p.n), max = Math.max(...m.series.flatMap((q) => q.pts.map((x) => x[1]))), tick = max > 8000 ? 4000 : max > 4500 ? 2000 : 1000;
    let o = V.plot({ x: 64, y: 30, w: 270, h: 180, xmin: 10, xmax: 400, ymin: 0, ymax: max * 1.04, xticks: [10, 100, 200, 300, 400], yticks: [1, 2, 3, 4, 5].map((i) => i * tick).filter((t) => t <= max), xlab: 'n', ylab: 'total cost of one run', series: m.series.map((q) => ({ name: names[q.w], pts: q.pts, cls: q.w === 'code' ? 'acc' : q.w === 'plan' ? 'mut' : 'ink' })) }); const X = 64 + (p.n - 10) / 390 * 270; o += V.line(X, 30, X, 210, 'mut dash');
    const x = 404, head = ['build', 'work', 'questions', 'total']; o += V.text(x, 24, `n = ${p.n}`, 'b', { size: 12 }) + head.map((t, i) => V.text(x + 100 + i * 52, 42, t, 'mut', { a: 'end', size: 10 })).join(''); ['rule', 'plan', 'code'].forEach((w, i) => { const y = 66 + i * 40, q = c[w]; o += V.text(x, y - 14, full[w], w === 'code' ? 'acc b' : 'b', { size: 11.5 }) + [q.built.asked + q.built.tokens * m.price, q.work, q.asked, S18.total(q, m.price)].map((v, j) => V.text(x + 100 + j * 52, y + 2, num(v), j === 3 ? 'b' : '', { a: 'end', size: 12 })).join('') + V.line(x, y + 9, 664, y + 9, 'hair'); if (s.ms?.n === p.n) o += V.text(x, y + 2, `${s.ms[w].toFixed(3)} ms`, 'mut', { size: 11 }); });
    const a = S18.meets('rule', 'code', m.price), b = S18.meets('plan', 'code', m.price); o += V.label(x, 200, 'generated code pays') + V.text(x, 218, `against the join from n = ${num(a)}`, '', { size: 12 }) + V.text(x, 234, `against the plan from n = ${num(b)}`, '', { size: 12 }); return V.svg(250, o);
  },
  say({ m, p, s }) { const c = S18.cost(p.n), t = Object.fromEntries(Object.keys(c).map((w) => [w, S18.total(c[w], m.price)])), best = Object.keys(t).reduce((a, b) => t[b] < t[a] ? b : a); if (s.ms?.n === p.n) return s.ms.no ? 'This page does not allow programs that are made from text, so the generated code could not be measured.' : `Measured here, for one run each. The time for building is not in it: ${s.ms.build.toFixed(3)} ms for writing and compiling the code.`; return `For one run with n = ${p.n}, ${best === 'code' ? 'the generated code is cheapest, although it has to be built' : best === 'plan' ? 'following the plan is cheapest: it costs almost nothing to build' : 'the join is cheapest'}.`; },
  actions: [{ act: 'time', label: 'Measure on this machine' }],
  act(a, { p, s }) {
    if (a !== 'time') return; if (!Spec.canRunText()) { s.ms = { n: p.n, rule: 0, plan: 0, code: 0, no: true }; return; } const prog = Datalog.program(S18.near(p.n)), groups = Spec.plansOf(prog), best = (prep, f) => Spec.time(prep, f, { batch: 10, rounds: 3 }), made = Spec.generate(prog, { groups }), fn = Spec.callable(made), db = () => Spec.database(prog); let k = 0;
    s.ms = { n: p.n, rule: best(db, (d) => Spec.run(prog, 'rule', { groups, db: d })), plan: best(db, (d) => Spec.run(prog, 'plan', { groups, db: d })), code: best(db, (d) => fn(d, Spec.grow, Spec.settle)), build: best(() => 0, () => Spec.callable({ text: Spec.generate(prog).text + `//${k++}` })) };
  },
});

/* ---------------------------------------------------------------- 18.11 six ways in order */
S18.jobs = { 'near, n = 40': () => S18.near(40), 'near, n = 20': () => S18.near(20), 'rings of links, n = 40': () => S18.ring(40), 'paths on a chain of 20': () => S18.chain(20) };
S18.plans = { 'every row': { index: false, order: 'as written' }, 'index, as written': { order: 'as written' }, 'index, good order': {} };
S18.six = (job) => S18.once('six ' + job, () => { const p = Datalog.program(S18.jobs[job]()), out = []; for (const w of ['rule', 'code']) for (const [k, o] of Object.entries(S18.plans)) { const r = Spec.run(p, w, o); out.push({ w, k, name: `${w === 'rule' ? 'interpreted' : 'generated'}: ${k}`, cost: r.work + r.asked }); } return out; });
Book.sketch('18/limits', {
  title: 'Six ways to run one program', kind: 'prediction', paper: { shown: true }, about: 'Select them in the order that you expect, the cheapest first. The counts appear at the end.',
  params: { job: { value: 'near, n = 40', options: Object.keys(S18.jobs), label: 'program' }, shown: { value: false, label: 'show the counts' } }, setup: ({ job }) => ({ six: S18.six(job) }), init: () => ({ order: [] }),
  draw({ m, p, s }) {
    const open = p.shown || s.order.length === 6, top = Math.max(...m.six.map((q) => q.cost)), rank = [...m.six].sort((a, b) => a.cost - b.cost); let o = V.label(24, 18, 'the rule, interpreted') + V.label(352, 18, 'generated code');
    m.six.forEach((q, i) => { const x = i < 3 ? 24 : 352, y = 30 + (i % 3) * 62, at = s.order.indexOf(i), act = open ? undefined : `way:${i}`; o += V.rect(x, y, 304, 52, `f-paper ${at >= 0 && !open ? 'acc' : 'ink'}`, { act, name: q.name, sw: at >= 0 && !open ? 1.8 : 1 }) + V.text(x + 12, y + 20, q.k, 'b', { size: 12.5, act }); if (at >= 0) o += V.text(x + 292, y + 20, open ? `you said ${at + 1}` : at + 1, open ? 'mut' : 'acc b', { a: 'end', size: open ? 11 : 14 }); if (open) { const w = Math.max(2, q.cost / top * 190); o += V.rect(x + 12, y + 29, w, 13, i < 3 ? 'f-ink' : 'f-acc') + V.text(x + 20 + w, y + 40, num(q.cost), 'b', { size: 12 }); if (p.shown && at < 0) o += V.text(x + 292, y + 20, `place ${rank.findIndex((r) => r.cost === q.cost) + 1}`, 'mut', { a: 'end', size: 11 }); } else o += V.text(x + 12, y + 39, at >= 0 ? 'placed' : 'select', 'mut', { size: 11 }); });
    return V.svg(222, o);
  },
  say({ m, p, s }) { const by = (w, k) => m.six.find((q) => q.w === w && q.k === k).cost; if (!(p.shown || s.order.length === 6)) return s.order.length ? `${6 - s.order.length} to go.` : 'Which of the six do you expect to be the cheapest?'; let bad = 0; if (s.order.length === 6) for (let i = 0; i < 6; i++) for (let j = i + 1; j < 6; j++) if (m.six[s.order[i]].cost > m.six[s.order[j]].cost) bad++; const a = by('rule', 'index, good order'), b = by('code', 'index, as written'); return `${s.order.length === 6 ? (bad ? `${bad} of 15 pairs are the wrong way round. ` : 'Your order is right. ') : ''}The interpreted rule in the good order costs ${num(a)}, the generated code for the order as written ${num(b)}.`; },
  actions: [{ act: 'reset', label: 'Start over' }],
  act(a, { s }) { if (a === 'reset') s.order = []; if (a.startsWith('way:')) { const i = +a.slice(4); s.order = s.order.includes(i) ? s.order.filter((x) => x !== i) : s.order.length < 6 ? [...s.order, i] : s.order; } },
});

/* ---------------------------------------------------------------- 18.12 decide */
S18.ways = { steps: 'Look for a better order, an index or another program', keep: 'Keep interpreting', before: 'Generate or compile code before the run', during: 'Compile during the run what is used often', merge: 'Use an interpreter with merged instructions', modes: 'Declare modes and types' };
S18.wrong = { steps: 'Nothing here says that much work leads nowhere. That is the first thing to check, but it is not the answer for this case.', keep: 'The interpreter would ask the same questions in every run, and here there are many.', before: 'The work of building would not come back here, or the program is not fixed when it would be done.', during: 'That needs runs that repeat themselves long enough, and a compiler at hand during the run.', merge: 'This helps a little everywhere. Here something is known that allows more, or nothing is worth building.', modes: 'A declaration answers questions about arguments. That is not where the time goes here.' };
S18.quiz = [
  ['A rule joins three relations. After two goals there are 9 million partial matches, at the end 400 rule matches.', 'steps', 'Partial matches that lead nowhere are work. No specialisation removes them.'],
  ['A user types a query about 200 facts and will never ask it again.', 'keep', 'One small run cannot pay for building anything.'],
  ['The same twelve rules analyse a large program every night, for an hour. Partial matches and rule matches are close to each other.', 'before', 'The rules are fixed, the rows are many, and no work is wasted. Building is paid once and saves in every run.'],
  ['A Prolog server runs for weeks. It has 3,000 predicates, and requests use a few of them again and again.', 'during', 'Only the run shows which predicates these are, and it is long enough to pay for them.'],
  ['A Prolog system for a small device. There is no compiler on it, and programs add clauses while they run.', 'merge', 'Merged instructions are chosen when the engine is built. New clauses can use them at once.'],
  ['A company writes a large new program. Every predicate is called with the same arguments known, and mistakes must be found early.', 'modes', 'The declarations answer most questions about arguments, and a compiler can check them.'],
  ['A Prolog program finds a customer by going through 100,000 facts with `customer(N, Name)`, one after another.', 'steps', 'Native code would try the 100,000 facts faster. An index on the first argument tries one.'],
  ['A test suite starts the engine 2,000 times. Every start runs a new small program for some milliseconds.', 'keep', 'Every program is new and short. A compiler would be started 2,000 times as well.'],
];
Book.sketch('18/decide', {
  title: 'What would you do first?', kind: 'drill', about: 'Select one of the six answers.',
  params: { example: { value: 1, min: 1, max: 8, step: 1, label: 'case' } }, setup: ({ example }) => ({ n: example, q: S18.quiz[example - 1] }), init: () => ({ pick: null }),
  draw({ m, s }) { let o = V.label(24, 18, `case ${m.n} of 8`), y = 40; V.wrap(m.q[0].replace(/`/g, ''), 96).forEach((t) => { o += V.text(24, y, t, 'b', { size: 13 }); y += 18; }); Object.entries(S18.ways).forEach(([k, t], i) => { const yy = 88 + i * 30, on = s.pick === k, right = on && k === m.q[1]; o += V.rect(24, yy, 420, 24, `${on ? 'f-sel' : 'f-paper'} ${on ? 'acc' : 'ink'}`, { act: `pick:${k}`, name: t, sw: on ? 1.8 : 1 }) + V.text(34, yy + 16, t, on ? 'b' : '', { size: 12.5, act: `pick:${k}` }); if (on) o += V.text(456, yy + 16, right ? 'right' : 'not here', right ? 'b' : 'acc b', { size: 12.5 }); }); return V.svg(276, o); },
  say: ({ m, s }) => !s.pick ? 'Ask first whether there is work to remove. Then ask how often the same program runs, and when it is known.' : s.pick === m.q[1] ? m.q[2] : S18.wrong[s.pick],
  act(a, { s }) { if (a.startsWith('pick:')) s.pick = a.slice(5); },
});
