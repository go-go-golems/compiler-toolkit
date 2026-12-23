// Chapter 9's interactives. Every state comes from runs of the machine of lib/09.js, with or without switches.
const I9 = Index, many9 = (n, w) => `${n.toLocaleString('en-US')} ${w}${n === 1 ? '' : 's'}`, num9 = (n) => n.toLocaleString('en-US'), nums9 = (l) => l.length ? l.join(', ') : 'none', memo9 = new Map(), once9 = (k, f) => { if (!memo9.has(k)) memo9.set(k, f()); return memo9.get(k); };
const APPEND9 = 'append([], L, L).\nappend([H|T], L, [H|R]) :- append(T, L, R).', EDGES9 = 'edge(a, b).\nedge(b, c).\nedge(c, a).\nedge(c, d).\n', FARE9 = 'fare(child, 0).\nfare(group(N), P) :- P is 25 * N.\nfare(X, 30) :- card(X).\nfare(adult, 40).\nfare(group(_), 200).';
const CARD9 = '\ncard(adult).\ncard(ann).', TRAIN9 = 'train(oslo, bergen, mon).\ntrain(oslo, bergen, fri).\ntrain(oslo, trondheim, mon).\ntrain(bergen, oslo, mon).\ntrain(bergen, voss, fri).\ntrain(voss, oslo, mon).\ntrain(voss, bergen, fri).', NOUN9 = 'noun([cat|S], S).\nnoun([dog|S], S).\nnoun([bird|S], S).';
const RUNS9 = {
  'three sizes': { p: 'size(N, small)  :- N < 10.\nsize(N, medium) :- N >= 10, N < 100.\nsize(N, large)  :- N >= 100.\nsizes([], []).\nsizes([N|Ns], [S|Ss]) :- size(N, S), sizes(Ns, Ss).', q: 'sizes([7, 50, 300], L)' },
  'clothes': { p: 'shirt(red).\nshirt(blue).\ntrousers(blue).\ntrousers(black).\nfits(red, black).\nfits(blue, black).\noutfit(S, T) :- shirt(S), trousers(T), fits(S, T).', q: 'outfit(S, T)' },
  'join two lists': { p: APPEND9, q: 'append([1, 2, 3], [4], Z)' },
  'a path from a to d': { p: EDGES9 + 'path(X, Y) :- edge(X, Y).\npath(X, Y) :- edge(X, Z), path(Z, Y).', q: 'path(a, d)', one: true },
};
// clauses with their numbers; on: numbers to mark, dim: numbers to print lightly
const program9 = (src, { x = 20, y, size = 11, on = [], dim = [], step = 15.5 }) => src.split('\n').map((l, i) => (on.includes(i + 1) ? V.rect(x + 14, y + i * step - 11, V.cw(l, size) + 10, step - 1, 'f-sel') : '') + V.text(x + 10, y + i * step, i + 1, on.includes(i + 1) ? 'acc b' : 'mut', { a: 'end', size: 10 }) + V.code(x + 18, y + i * step, l, on.includes(i + 1) ? 'b' : dim.includes(i + 1) ? 'mut' : '', { size })).join('');

/* ---- 9.1 which choice points are needed? ---- */
Book.sketch('09/audit', {
  title: 'Is this choice point needed?', kind: 'puzzle', about: 'Every goal of a run, in the order of the calls. As far as the heads can tell, a choice point is needed if two or more of them fit the goal.',
  params: { program: { value: 'three sizes', options: Object.keys(RUNS9) }, first: { value: false, label: 'switch on the first argument (Section 9.3)' } },
  setup: ({ program, first }) => { const r = RUNS9[program], t = I9.trace(r.p, r.q, { index: first ? 'first' : 'none', answers: r.one ? 1 : 9 }); return { ...r, first, goals: t.goals, saved: t.goals.filter((g) => g.saved) }; }, init: (m) => ({ pick: m.goals.map(() => null), shown: false }),
  draw({ m, s }) {
    const n = m.p.split('\n').length, y0 = 26 + n * 15.5 + 36, H = 26 + 7 * 15.5 + 36 + 8 * 27 + 4; let o = V.label(20, 14, 'program') + program9(m.p, { y: 32 }); o += V.label(20, y0 - 12, 'goal') + V.label(286, y0 - 12, m.first ? 'clauses left' : 'clauses') + V.label(430, y0 - 12, 'its choice point');
    m.goals.forEach((g, i) => { const y = y0 + 8 + i * 27, need = g.fit.length > 1, wrong = s.shown && g.saved && (s.pick[i] === 'needed') !== need; o += V.code(20, y, V.cut(g.text, 36), 'b', { size: 11.5 }); (m.first ? g.left : g.all).forEach((c, j) => { const f = s.shown && g.fit.includes(c); o += V.rect(286 + j * 25, y - 14, 21, 20, f ? 'f-ink ink' : 'f-paper ink') + V.text(296.5 + j * 25, y, c, f ? 'f-paper b' : '', { a: 'middle', size: 11.5 }); });
      if (!g.saved) { o += V.text(430, y, 'none saved', 'mut', { size: 12 }); return; } ['needed', 'useless'].forEach((t, j) => { const on = s.pick[i] === t; o += V.rect(430 + j * 84, y - 15, 78, 21, on ? (wrong ? 'f-acc acc' : 'f-ink ink') : 'f-paper ink', { act: `set:${i}:${t}`, name: `${g.text}: ${t}` }) + V.text(469 + j * 84, y, t, on ? 'f-paper b' : '', { a: 'middle', size: 11.5, act: `set:${i}:${t}` }); }); if (s.shown) o += V.text(606, y, wrong ? 'no' : 'right', wrong ? 'acc b' : 'mut', { size: 12 }); }); return V.svg(H, o);
  },
  say({ m, s }) {
    if (!m.saved.length) return 'With the switch, no goal of this run saves a choice point.'; const left = m.goals.filter((g, i) => g.saved && !s.pick[i]).length; if (!s.shown) return left ? `${many9(left, 'choice point')} still to judge. Compare each goal with the heads of the clauses on offer.` : 'Press Check.';
    const i = m.goals.findIndex((g, i) => g.saved && (s.pick[i] === 'needed') !== g.fit.length > 1), k = m.saved.filter((g) => g.fit.length < 2).length; if (i < 0) return `Right. The run has saved ${many9(m.saved.length, 'choice point')}, and ${k ? `${k} of them could never lead to anything` : 'none of them is useless as far as the heads can tell'}. A filled number is a clause whose head fits.`;
    const g = m.goals[i]; return g.fit.length > 1 ? `\`${g.text}\` fits the heads of clauses ${g.fit.join(' and ')}. As far as the heads can tell, the choice point is needed.` : `\`${g.text}\` fits ${g.fit.length ? `only the head of clause ${g.fit[0]}` : 'no head at all'}. Nobody needs to come back.`;
  },
  actions: [{ act: 'check', label: 'Check' }, { act: 'solve', label: 'Show the solution' }], act(a, { s, m }) { if (a === 'check') s.shown = true; else if (a === 'solve') { s.pick = m.goals.map((g) => g.fit.length > 1 ? 'needed' : 'useless'); s.shown = true; } else { const [, i, t] = a.split(':'); s.pick[+i] = t; s.shown = false; } },
});

/* ---- 9.2 keys only: which clauses can match? ---- */
const OWNS9 = 'owns(dog(rex), ann).\nowns(dog(ben), bob).\nowns(cat(tom), ann).\nowns(X, X).';
const CALLS9 = { 'fare(X, 40)': FARE9, 'fare(group(6), 200)': FARE9, 'fare(senior, P)': FARE9, 'fare([ann, bob], 30)': FARE9, 'fare(adult, child)': FARE9, 'owns(dog(ben), P)': OWNS9, 'owns(cat(C), ann)': OWNS9, 'owns(P, P)': OWNS9 };
const goal9 = (q) => L.parseTerm(q).term, key9 = (t) => I9.headKey({ head: { type: 'cmp', name: 'k', args: [t] } }, [1]), keyText9 = (k) => k === null ? 'none' : I9.showKey(k);
Book.sketch('09/choose', {
  title: 'Choose the clauses by their keys', kind: 'drill', about: 'Compare the key of every argument of the call with the key at the same place in each head, and nothing else.',
  params: { call: { value: 'fare(X, 40)', options: Object.keys(CALLS9) } },
  setup: ({ call }) => { const g = goal9(call), clauses = I9.load(CALLS9[call]).clauses, keys = g.args.map(key9), rows = clauses.map((c) => { const k = g.args.map((_, i) => I9.headKey(c, [i + 1])); return { n: c.n, k, ok: k.every((x, i) => x === null || keys[i] === null || x === keys[i]), fits: I9.fits(g, c) }; }); return { src: CALLS9[call], g, keys, rows }; }, init: (m) => ({ pick: m.rows.map(() => false), shown: false }),
  draw({ m, s, p }) {
    let o = V.label(20, 18, 'call') + V.code(20, 42, p.call, 'b', { size: 15 }); if (s.shown) m.keys.forEach((k, i) => { o += V.text(330 + i * 110, 20, `argument ${i + 1}`, 'mut', { size: 11 }) + V.code(330 + i * 110, 42, keyText9(k), 'b', { size: 12 }); }); o += V.line(20, 58, 660, 58, 'hair') + V.label(20, 76, 'clause') + (s.shown ? V.label(330, 76, 'keys of the head') + V.label(560, 76, 'the whole head') : ''); const src = m.src.split('\n');
    m.rows.forEach((r, i) => { const y = 100 + i * 28, on = s.pick[i], wrong = s.shown && on !== r.ok; o += V.rect(20, y - 14, 20, 20, on ? (wrong ? 'f-acc acc' : 'f-ink ink') : wrong ? 'f-paper acc' : 'f-paper ink', { act: `t:${i}`, name: `clause ${r.n}`, sw: wrong ? 2 : 1 }) + V.text(30, y, r.n, on ? 'f-paper b' : 'b', { a: 'middle', size: 12, act: `t:${i}` }) + V.code(50, y, src[i], '', { size: 11.5 }); if (s.shown) { r.k.forEach((k, j) => { const bad = k !== null && m.keys[j] !== null && k !== m.keys[j]; o += V.code(330 + j * 110, y, k === null ? 'a variable' : keyText9(k), bad ? 'acc b' : '', { size: 11.5 }); }); o += V.text(560, y, r.fits ? 'fits' : 'does not fit', r.fits ? 'b' : 'mut', { size: 12 }); } }); return V.svg(100 + 5 * 28 - 4, o);
  },
  say({ m, s, p }) {
    if (!s.shown) return `What are the keys of \`${p.call}\`? Select the clauses that can match, then check.`; const i = m.rows.findIndex((r, k) => s.pick[k] !== r.ok), more = m.rows.filter((r) => r.ok && !r.fits).map((r) => r.n), left = m.rows.filter((r) => r.ok).map((r) => r.n);
    if (i >= 0) { const r = m.rows[i], j = r.k.findIndex((k, q) => k !== null && m.keys[q] !== null && k !== m.keys[q]); return r.ok ? `Clause ${r.n} stays. At every place the keys are equal, or one side has a variable.` : `Clause ${r.n} cannot match: argument ${j + 1} has the key \`${keyText9(m.keys[j])}\` in the call and \`${keyText9(r.k[j])}\` in the head.`; }
    return `Right: ${left.length ? (left.length === 1 ? `only clause ${left[0]} stays` : `clauses ${left.join(', ')} stay`) : 'no clause stays, and the call fails without a head attempt'}.${more.length ? ` Clause ${more.join(' and ')} will still fail. Its keys agree, and the difference is ${/X, X/.test(m.src) && more.includes(4) ? 'the variable that occurs twice' : 'inside the term'}.` : ''}`;
  },
  actions: [{ act: 'check', label: 'Check' }, { act: 'solve', label: 'Show the solution' }], act(a, { s, m }) { if (a === 'check') s.shown = true; else if (a === 'solve') { s.pick = m.rows.map((r) => r.ok); s.shown = true; } else { const i = +a.slice(2); s.pick[i] = !s.pick[i]; s.shown = false; } },
});

/* ---- 9.3 the reader fills in the table ---- */
const TABLES9 = { 'fares': FARE9, 'append': APPEND9, 'sizes': 'sizes([], []).\nsizes([N|Ns], [S|Ss]) :- size(N, S), sizes(Ns, Ss).', 'a day off': 'day_off(sat, _).\nday_off(sun, _).\nday_off(X, C) :- holiday(X, C).\nday_off(mon, barber).\nday_off(sun(_), shop).', 'edges': EDGES9.trim() };
Book.sketch('09/switch', {
  title: 'Fill in the table of a switch', kind: 'builder', about: 'One row for each case that a call can meet at its first argument. Select the clauses that belong to it.',
  params: { program: { value: 'a day off', options: Object.keys(TABLES9) } },
  setup: ({ program }) => { const clauses = I9.load(TABLES9[program]).clauses, { table, rest } = I9.split(clauses, [1]); return { src: TABLES9[program], clauses, rows: [['unbound', clauses], ...[...table].map(([k, l]) => [I9.showKey(k), l]), ['another', rest]].map(([name, l]) => ({ name, want: l.map((c) => c.n) })) }; }, init: (m) => ({ v: m.rows.map(() => new Set()), shown: false }),
  draw({ m, s }) {
    const n = m.clauses.length, y0 = 32 + n * 16 + 40, x0 = 130; let o = V.label(20, 14, 'program') + program9(m.src, { y: 32, size: 11.5, step: 16 }) + V.label(20, y0 - 12, 'first argument') + V.label(x0, y0 - 12, 'clauses') + (s.shown ? V.label(x0 + n * 32 + 24, y0 - 12, 'the row leads to') : '');
    m.rows.forEach((r, i) => { const y = y0 + i * 27; o += (/^(unbound|another|a list)$/.test(r.name) ? V.text(20, y + 15, r.name, r.name === 'a list' ? '' : 'it', { size: 12.5 }) : V.code(20, y + 15, r.name, 'b', { size: 12 })); m.clauses.forEach((c, j) => { const on = s.v[i].has(c.n), bad = s.shown && on !== r.want.includes(c.n); o += V.rect(x0 + j * 32, y, 26, 21, on ? (bad ? 'f-acc acc' : 'f-ink ink') : bad ? 'f-paper acc' : 'f-paper hair', { act: `t:${i}:${c.n}`, name: `${r.name}: clause ${c.n}`, sw: bad ? 2 : 1 }) + V.text(x0 + 13 + j * 32, y + 15, c.n, on ? 'f-paper b' : 'mut', { a: 'middle', size: 12, act: `t:${i}:${c.n}` }); }); if (s.shown) o += V.code(x0 + n * 32 + 24, y + 15, r.want.length === 0 ? 'fail' : r.want.length === 1 ? `clause ${r.want[0]}, no choice point` : r.want.map((c, k) => `${k === 0 ? 'try' : k === r.want.length - 1 ? 'trust' : 'retry'} ${c}`).join(', '), r.want.length > 1 ? '' : 'b', { size: 10.5 }); });
    return V.svg(32 + 5 * 16 + 40 + 6 * 27 + 2, o);
  },
  say({ m, s }) {
    if (!s.shown) return 'Go through the clauses from top to bottom. Into which rows does a clause with a variable belong?'; const i = m.rows.findIndex((r, k) => s.v[k].size !== r.want.length || r.want.some((c) => !s.v[k].has(c))); if (i < 0) { const one = m.rows.filter((r) => r.want.length === 1).length; return `Right. In ${many9(one, 'case')} a single clause is left, and the machine jumps to it without a choice point.`; }
    const r = m.rows[i], miss = r.want.find((c) => !s.v[i].has(c)), extra = [...s.v[i]].find((c) => !r.want.includes(c)); return miss ? `In the row \`${r.name}\`, clause ${miss} is missing. ${r.name === 'unbound' ? 'An unbound variable can match every head.' : r.name === 'another' ? 'A key that no clause has can still meet a variable.' : 'It has this key, or a variable, which matches every key.'}` : `In the row \`${r.name}\`, clause ${extra} is too many. ${r.name === 'another' ? 'Its head has a key of its own, so it cannot match a different one.' : 'Its key is another one.'}`;
  },
  actions: [{ act: 'check', label: 'Check' }, { act: 'solve', label: 'Show the table' }], act(a, { s, m }) { if (a === 'check') s.shown = true; else if (a === 'solve') { s.v = m.rows.map((r) => new Set(r.want)); s.shown = true; } else { const [, i, c] = a.split(':'), set = s.v[+i]; if (set.has(+c)) set.delete(+c); else set.add(+c); s.shown = false; } },
});

/* ---- 9.4 a cut, or a switch? ---- */
const CUTS9 = {
  'join two lists': { p: APPEND9, c: 'append([], L, L) :- !.\nappend([H|T], L, [H|R]) :- append(T, L, R).', a: 'append([1, 2], [3], Z)', b: 'append(X, Y, [1, 2])' },
  'a walk of 6 steps': { p: EDGES9 + 'walk(0, X, X).\nwalk(N, X, Z) :- N > 0, edge(X, Y), M is N - 1, walk(M, Y, Z).', c: EDGES9 + 'walk(0, X, X).\nwalk(N, X, Z) :- N > 0, edge(X, Y), !, M is N - 1, walk(M, Y, Z).', a: 'walk(2, a, Z)', b: 'walk(6, a, Z)' },
  'capitals': { p: 'capital(france, paris).\ncapital(italy, rome).\ncapital(spain, madrid).', c: 'capital(france, paris) :- !.\ncapital(italy, rome) :- !.\ncapital(spain, madrid).', a: 'capital(france, C)', b: 'capital(X, C)' },
};
Book.sketch('09/cut', {
  title: 'Two remedies, two questions', kind: 'comparison', paper: { show: true }, about: 'The same predicate as it is, with cuts, and with a switch on the first argument. Choice points are counted after the first answer.',
  params: { program: { value: 'capitals', options: Object.keys(CUTS9).reverse() }, show: { value: false, label: 'show what the machine does' } },
  setup: ({ program }) => { const d = CUTS9[program]; return { ...d, rows: once9('cut' + program, () => [['as it is', d.p, 'none'], ['with cuts', d.c, 'none'], ['with a switch', d.p, 'first']].map(([name, p, index]) => ({ name, cells: [d.a, d.b].map((q) => { const r = I9.solve(p, q, { index }); return { answers: r.answers, left: r.left }; }) }))) }; },
  draw({ m, p }) {
    const src = m.c.split('\n'), y0 = 32 + src.length * 15.5 + 34; let o = V.label(20, 14, 'the version with cuts') + src.map((l, i) => { const at = l.indexOf('!'); return V.text(30, 32 + i * 15.5, i + 1, 'mut', { a: 'end', size: 10 }) + V.code(38, 32 + i * 15.5, l, '', { size: 11 }) + (at >= 0 ? V.code(38 + V.cw(l.slice(0, at), 11), 32 + i * 15.5, '!', 'acc b', { size: 11 }) : ''); }).join(''), X = [130, 370]; [m.a, m.b].forEach((q, i) => { o += V.code(X[i], y0 - 8, `?- ${q}.`, 'b', { size: 11.5 }); }); const full = m.rows[0].cells.map((c) => c.answers.length);
    m.rows.forEach((r, i) => { const y = y0 + 4 + i * 58; o += V.line(20, y, 660, y, 'hair') + V.text(20, y + 20, r.name, 'b', { size: 12.5 }); r.cells.forEach((c, j) => { if (!p.show) { o += V.text(X[j], y + 20, 'How many answers?', 'mut', { size: 12 }) + V.text(X[j], y + 38, 'How many choice points are left?', 'mut', { size: 12 }); return; } const lost = c.answers.length < full[j], z = c.answers.map((a) => a.replace(/\s/g, '')).join('  '); o += V.text(X[j], y + 20, `${many9(c.answers.length, 'answer')}${lost ? ` of ${full[j]}` : ''}`, lost ? 'acc b' : '', { size: 12 }) + V.text(X[j], y + 35, c.left ? `${many9(c.left, 'choice point')} left` : 'no choice point left', c.left && !(j === 1 && r.name === 'with a switch') ? '' : 'b', { size: 12 }) + V.code(X[j], y + 50, V.cut(z, 44), 'mut', { size: 10 }); }); }); return V.svg(32 + 6 * 15.5 + 34 + 4 + 3 * 58 + 2, o);
  },
  say({ m, p }) { if (!p.show) return 'Decide for each of the six cases before you look.'; const [as, cut, sw] = m.rows; return `The cuts remove the ${as.cells[0].left === 1 ? 'choice point' : 'choice points'} of the first question, and ${as.cells[1].answers.length - cut.cells[1].answers.length} of the ${as.cells[1].answers.length} answers to the second. The switch ${sw.cells[0].left ? 'saves a choice point only where two heads fit' : 'never saves a choice point for the first question'}, and no answer is lost.`; },
});

/* ---- 9.5 a table of facts, asked in four ways ---- */
const SIZES9 = [50, 100, 150, 200, 250, 300, 350, 400], ASKED9 = { 'edge(X, n3)': 'edge(X, n3)', 'edge(n3, Y)': 'edge(n3, Y)', 'edge(n3, n36)': 'edge(n3, n36)', 'edge(X, Y)': 'edge(X, Y)' };
const facts9 = (n) => once9(`facts${n}`, () => Array.from({ length: n }, (_, i) => ({ head: L.cmp('edge', L.con(`n${i}`), L.con(`n${(i * 11 + 3) % n}`)), body: [], n: i + 1, text: '' })));
function ask9(clauses, goals, opts) { const before = I9.read, m = new I9.Meter(clauses, goals, { heap: 4096, stack: 4096, limit: 1e6, ...opts }); let answers = 0; while (m.next()) answers++; return { answers, attempts: m.attempts, choices: m.choices, looks: m.looks, read: I9.read - before }; }
Book.sketch('09/second', {
  title: 'A table of facts', kind: 'race', about: 'The table holds n facts, edge(n0, n3), edge(n1, n14) and so on. Every node has one edge out of it and one into it. Counted: head attempts until there are no more answers.',
  params: { call: { value: 'edge(X, n3)', options: Object.keys(ASKED9) }, n: { value: 200, min: 50, max: 400, step: 50, label: 'n, facts in the table' } },
  setup: ({ call }) => ({ rows: once9('second' + call, () => SIZES9.map((n) => ({ n, r: ['none', 'first', 'any'].map((index) => ask9(facts9(n), [goal9(call)], { index })) }))) }),
  draw({ m, p }) {
    const r = m.rows.find((q) => q.n === p.n).r, names = ['every clause tried', 'a switch on argument 1', 'the argument that is known'], cls = ['f-fill2 ink', 'f-ink', 'f-acc']; let o = V.code(20, 24, `?- ${p.call}.`, 'b', { size: 14 }) + V.text(20, 44, `${many9(p.n, 'fact')}, ${many9(r[0].answers, 'answer')}`, 'mut', { size: 12 });
    r.forEach((q, i) => { const y = 72 + i * 52; o += V.text(20, y, names[i], 'b', { size: 12 }) + V.rect(20, y + 7, Math.max(2, q.attempts / 400 * 330), 13, cls[i]) + V.text(20, y + 34, `${many9(q.attempts, 'head attempt')}, ${many9(q.choices, 'choice point')}`, 'mut', { size: 11 }); });
    return V.svg(222, o + V.plot({ x: 442, y: 24, w: 130, h: 150, xmin: 0, xmax: 400, ymin: 0, ymax: 400, xticks: [0, 200, 400], yticks: [0, 200, 400], xlab: 'n', ylab: 'head attempts', mark: p.n, series: [['every', 'mut'], ['first', 'ink'], ['known', 'acc']].map(([name, c], i) => ({ name, cls: c, pts: m.rows.map((q) => [q.n, q.r[i].attempts]) })) }));
  },
  say({ m, p }) { const [a, b, c] = m.rows.find((q) => q.n === p.n).r; return p.call === 'edge(X, Y)' ? 'Nothing is known, so every clause can match, and every clause is an answer. No table can help this call.' : b.attempts > c.attempts ? `The first argument is unbound, so a switch on it leads to all ${p.n} clauses. A table for the second argument leads to the only one that can match.` : `Both tables find the one clause at once. Without them the machine tries ${a.attempts} heads.`; },
});

/* ---- 9.6 and 9.7 the switches grow with the calls ---- */
const GROW9 = {
  'trains': { p: TRAIN9, calls: ['train(oslo, bergen, fri)', 'train(X, oslo, mon)', 'train(voss, Y, D)', 'train(oslo, trondheim, fri)', 'train(X, Y, fri)', 'train(oslo, bergen, mon)'] },
  'words': { p: NOUN9 + '\nnoun([W|S], S) :- name(W).', calls: ['noun([dog, sees], R)', 'noun([ann, sees], R)', 'noun(S, [])', 'noun([X], [])', 'noun([bird], R)'] },
  'fares': { p: FARE9, calls: ['fare(child, P)', 'fare(X, 40)', 'fare(group(6), 200)', 'fare(senior, 30)'] },
};
// the calls one after another on one program, which keeps its switches. For each call: the switches afterwards, those that are new, the way of the call, and its cost
function grow9({ p, calls }) {
  const system = I9.systemFor(p), m = new I9.Machine(system.program, [L.con('true')], { system }), pred = m.program.find(p.match(/^\w+/)[0], goal9(calls[0]).args.length), names = (rows) => rows.map((r) => r.switch ? path9(rows, r) : null); let old = new Set();
  return calls.map((c) => { const x = [0, ...goal9(c).args.map((t) => m.mem.build(t))], read = I9.read, looks = m.looks, end = m.narrow(pred, x), cost = { read: I9.read - read, looks: m.looks - looks }, rows = I9.tree(pred.all).map((r) => ({ ...r })), paths = names(rows), way = I9.way(m, pred, x), fresh = paths.map((q) => q !== null && !old.has(q)); old = new Set(paths); return { rows, fresh, way: new Set(way), end: end.clauses.map((q) => q.n), ...cost }; });
}
const path9 = (rows, r) => { const out = [r.switch ? `s${r.switch}` : r.key]; let d = r.depth; for (let j = rows.indexOf(r) - 1; j >= 0 && d > 0; j--) if (rows[j].depth === d - 1) { out.unshift(rows[j].switch ? `s${rows[j].switch}` : rows[j].key); d--; } return out.join('/'); };
Book.sketch('09/tree', {
  title: 'Switches, made when a call needs them', kind: 'map', about: 'One step for each call. Its way is marked, and switches that it had to make are red. Select a row to see its clauses in the program.',
  params: { program: { value: 'trains', options: Object.keys(GROW9) } },
  setup: ({ program }) => ({ ...GROW9[program], frames: once9('grow' + program, () => grow9(GROW9[program])) }), init: () => ({ at: null }), steps: (m) => m.calls.length - 1, k0: 0,
  draw({ m, s, k }) {
    const f = m.frames[k], sel = s.at !== null && f.rows[s.at]?.key ? f.rows[s.at].clauses : f.end; let o = V.label(20, 14, 'program') + program9(m.p, { y: 32, size: 10.5, on: sel }) + V.label(20, 32 + 7 * 15.5 + 14, 'calls'); m.calls.forEach((c, i) => { o += V.code(38, 32 + 7 * 15.5 + 32 + i * 16, c, i === k ? 'b' : i > k ? 'mut' : '', { size: 10.5 }) + (i === k ? V.path(`M20,${32 + 7 * 15.5 + 28 + i * 16} H32`, 'acc', { arrow: 'ara', sw: 1.6 }) : ''); });
    const x0 = 340, high = Math.max(...m.frames.map((q) => q.rows.length)), st = Math.min(15.5, 330 / high); o += V.label(x0, 14, 'the switches so far'); if (!f.rows.length) o += V.text(x0, 34, 'none yet', 'mut', { size: 12 });
    f.rows.forEach((r, i) => { const y = 32 + i * st, x = x0 + r.depth * 13; if (r.switch) { o += V.text(x, y, `switch on argument ${r.switch}`, f.fresh[i] ? 'acc b' : 'b', { size: 11 }); return; } const on = f.way.has(r.bucket); if (on) o += V.rect(x - 4, y - 10.5, 660 - x + 4, st - 1.5, 'f-sel'); o += V.rect(x - 4, y - 10.5, 660 - x + 4, st - 1.5, s.at === i ? 'f-paper acc' : on ? 'f-sel' : 'f-paper', { sw: s.at === i ? 1.4 : 0, act: `row:${i}`, name: `${r.key}: ${nums9(r.clauses)}` }) + (/^(another|a list)$/.test(r.key) ? V.text(x, y, r.key, on ? 'b' : r.key === 'another' ? 'mut' : '', { size: 11, act: `row:${i}` }) : V.code(x, y, r.key, on ? 'b' : '', { size: 10.5, act: `row:${i}` })) + V.text(560, y, r.clauses.length ? r.clauses.join(' ') : 'none', on ? 'b' : r.clauses.length ? '' : 'mut', { size: 11, act: `row:${i}` }); });
    return V.svg(Math.max(32 + 7 * 15.5 + 32 + 6 * 16, 32 + high * st) + 2, o);
  },
  say({ m, s, k }) { const f = m.frames[k], { end } = f; if (s.at !== null && f.rows[s.at]?.key) { const r = f.rows[s.at]; return `The row \`${r.key}\` leads to ${r.clauses.length ? `${r.clauses.length === 1 ? 'clause' : 'clauses'} ${r.clauses.join(', ')}` : 'no clause'}.`; } return `\`${m.calls[k]}\`: ${many9(f.looks, 'look')} at arguments of the call, ${f.read ? `${f.read} at clauses, to compare arguments and fill tables` : 'and no new table was needed'}. ${end.length === 0 ? 'No clause is left, and the call fails.' : end.length === 1 ? `Only clause ${end[0]} is left.` : `Clauses ${end.join(', ')} are left.`}`; },
  act(a, { s }) { const i = +a.slice(4); s.at = s.at === i ? null : i; },
});

/* ---- 9.8 does it pay? ---- */
const KINDS9 = { 'all different': (n) => n, 'ten values': () => 10, 'two values': () => 2 };
function pays9(n, args, kind) {
  return once9(`pays${n},${args},${kind}`, () => {
    const d = KINDS9[kind](n), clauses = Array.from({ length: n }, (_, i) => ({ head: L.cmp('fact', ...Array.from({ length: args }, (_, j) => j === args - 1 ? L.con(`v${i % d}`) : L.con(`c${(i * 7 + j) % n}`))), body: [], n: i + 1, text: '' })), out = [];
    for (const index of ['none', 'any']) { const system = { program: clauses, flags: {}, modules: new Map() }; let sum = 0; const pts = [[0, 0]]; for (let k = 1; k <= 12; k++) { const r = ask9(clauses, [L.cmp('fact', ...Array.from({ length: args - 1 }, () => L.mkvar('_')), L.con(`v${k % d}`))], { index, heap: 20000, system: index === 'any' ? system : undefined }); sum += r.attempts + r.looks + r.read; pts.push([k, sum]); } out.push(pts); } return { scan: out[0], index: out[1], from: out[0].findIndex((q, i) => i > 0 && out[1][i][1] <= q[1]) };
  });
}
Book.sketch('09/pays', {
  title: 'When does the table pay?', kind: 'race', about: 'A table of n facts. Every call has only the last argument bound, each time to another value. Counted: looks at clauses and at arguments of the call.',
  params: { n: { value: 100, min: 50, max: 200, step: 50, label: 'n, facts' }, args: { value: 2, min: 2, max: 6, step: 1, label: 'arguments of each fact' }, values: { value: 'all different', options: Object.keys(KINDS9), label: 'last argument' }, calls: { value: 3, min: 1, max: 12, step: 1, label: 'calls' } },
  setup: ({ n, args, values }) => pays9(n, args, values),
  draw({ m, p }) {
    const a = m.scan[p.calls][1], b = m.index[p.calls][1], top = Math.max(m.scan.at(-1)[1], m.index.at(-1)[1]), bar = (y, t, v, cls) => V.text(20, y, t, 'b', { size: 12 }) + V.rect(20, y + 7, Math.max(2, v / top * 330), 13, cls) + V.text(20, y + 34, `${num9(v)} looks`, 'mut', { size: 11 }), nice = [200, 500, 1000, 2000, 2500, 5000].find((q) => q >= top) || Math.ceil(top / 1000) * 1000;
    return V.svg(212, V.text(20, 22, `after ${many9(p.calls, 'call')}`, '', { size: 13 }) + bar(54, 'every clause tried, every time', a, 'f-ink') + bar(112, 'a table, made by the first call', b, 'f-acc') + V.text(20, 176, m.from > 0 ? `The table pays from call ${m.from} on.` : 'Within 12 calls the table does not pay.', 'b', { size: 13 }) + V.plot({ x: 446, y: 24, w: 130, h: 140, xmin: 0, xmax: 12, ymin: 0, ymax: nice, xticks: [0, 4, 8, 12], yticks: [0, nice / 2, nice], xlab: 'calls', ylab: 'looks', mark: p.calls, series: [{ name: 'tried', pts: m.scan, cls: 'ink' }, { name: 'table', pts: m.index, cls: 'acc' }] }));
  },
  say: ({ m, p }) => `With the table the first call costs ${num9(m.index[1][1])} looks: ${p.args} at each clause to compare the arguments, and one to file it. Without the table a call costs ${num9(m.scan[1][1])}.`,
});

/* ---- 9.9 what does a running goal see? ---- */
const TASKS9 = ':- dynamic(task/1).\ntask(wash).\ntask(cook).\ntask(shop).\n';
const VIEWS9 = {
  'one goes, one comes': { step: 'step(wash) :- retract(task(cook)), assertz(task(rest)).\nstep(T) :- T \\= wash.', all: ['wash', 'cook', 'shop', 'rest'] },
  'the one just done goes': { step: 'step(T) :- retract(task(T)).', all: ['wash', 'cook', 'shop'] },
  'a new one in front': { step: 'step(cook) :- asserta(task(rest)).\nstep(T) :- T \\= cook.', all: ['rest', 'wash', 'cook', 'shop'] },
  'the last one adds one': { step: 'step(shop) :- assertz(task(rest)).\nstep(T) :- T \\= shop.', all: ['wash', 'cook', 'shop', 'rest'] },
};
Book.sketch('09/views', {
  title: 'What does the goal see?', kind: 'puzzle', about: 'The query is task(T), step(T), and all answers are asked for. Predict the values of T under each rule.',
  params: { change: { value: 'one goes, one comes', options: Object.keys(VIEWS9) } },
  setup: ({ change }) => { const d = VIEWS9[change]; return { ...d, want: once9('views' + change, () => [I9.Immediate, I9.Machine].map((Machine) => I9.solve(TASKS9 + d.step, 'task(T), step(T)', { Machine, answers: 12, limit: 5000 }).answers.map((a) => a.replace('T = ', '')))) }; }, init: () => ({ v: [new Set(), new Set()], shown: false }),
  draw({ m, s }) {
    let o = V.label(20, 14, 'program') + (TASKS9 + m.step).split('\n').map((l, i) => V.code(20, 32 + i * 15.5, l, '', { size: 11 })).join(''); o += V.label(20, 158, 'the values of T'); const W = 74; ['a goal that sees every change', 'a goal that sees its beginning'].forEach((t, r) => { const y = 184 + r * 36; o += V.text(20, y, t, 'b', { size: 12 }); m.all.forEach((c, i) => { const on = s.v[r].has(c), bad = s.shown && on !== m.want[r].includes(c); o += V.rect(230 + i * (W + 8), y - 16, W, 24, on ? (bad ? 'f-acc acc' : 'f-ink ink') : bad ? 'f-paper acc' : 'f-paper ink', { act: `t:${r}:${c}`, name: `${t}: ${c}`, sw: bad ? 2 : 1 }) + V.code(230 + i * (W + 8) + W / 2, y, c, on ? 'f-paper b' : '', { a: 'middle', size: 12, act: `t:${r}:${c}` }); }); }); return V.svg(236, o);
  },
  say({ m, s }) { const names = ['sees every change', 'sees its beginning']; if (!s.shown) return 'Follow the query by hand: which clause does `task(T)` deliver next, after `step` has changed the program?'; for (const r of [0, 1]) { const w = m.all.find((c) => s.v[r].has(c) !== m.want[r].includes(c)); if (w) return m.want[r].includes(w) ? `The goal that ${names[r]} delivers \`${w}\`. ${r ? 'The clause was there when the goal began, and that is all that counts.' : 'When the goal asks for its next clause, this one is there and lies ahead.'}` : `The goal that ${names[r]} does not deliver \`${w}\`. ${r ? 'The clause was not there when the goal began.' : m.step.includes('asserta') ? 'The clause was put in front, and the goal has passed this place already.' : 'When the goal gets there, the clause has gone.'}`; } return `Right. ${m.want[0].join() === m.want[1].join() ? 'Here both kinds of goal deliver the same.' : `The one delivers ${m.want[0].join(', ')}, the other ${m.want[1].join(', ')}.`}`; },
  actions: [{ act: 'check', label: 'Check' }, { act: 'solve', label: 'Show the solution' }], act(a, { s, m }) { if (a === 'check') s.shown = true; else if (a === 'solve') { s.v = m.want.map((w) => new Set(w)); s.shown = true; } else { const [, r, c] = a.split(':'), set = s.v[+r]; if (set.has(c)) set.delete(c); else set.add(c); s.shown = false; } },
});

/* ---- 9.10 and 9.11 clauses over the generations ---- */
const LIVES9 = {
  'raise prices': { p: ':- dynamic(price/2).\nprice(tea, 3).\nprice(cake, 4).\nraise :- retract(price(X, P)), Q is P + 1, assertz(price(X, Q)), fail.\nraise.', q: 'raise', first: 1 },
  'one goes, one comes': { p: TASKS9 + VIEWS9['one goes, one comes'].step, q: 'task(T), step(T)', first: 1 },
  'a rule that replaces itself': { p: ':- dynamic(greet/1).\ngreet(X) :- retract((greet(_) :- _)), assertz(greet(again)), X = first.', q: 'greet(X), greet(Y)', first: 1 },
  'a counter': { p: ':- dynamic(count/1).\ncount(0).\nadd(0).\nadd(N) :- N > 0, retract(count(C)), D is C + 1, assertz(count(D)), M is N - 1, add(M).', q: 'add(3), count(X)', first: 1 },
};
function lives9(name) {
  return once9('lives' + name, () => {
    const { p, q } = LIVES9[name], t = I9.trace(p, q, { patience: 1, answers: 9 }), pred = p.match(/dynamic\((\w+)/)[1], life = new Map(), clauses = I9.load(p).clauses.filter((c) => (c.head.name ?? c.head.value) === pred); clauses.forEach((c) => life.set(c.n, { n: c.n, text: I9.clauseText(c), born: 0, died: null, freed: null })); const frames = []; let answers = [];
    const snap = (e, text) => frames.push({ g: e.generation, text, lives: [...life.values()].map((c) => ({ ...c })), readers: (e.stack || []).filter((s) => s.reading === pred).map((s) => ({ g: s.g, text: s.text === 'retract …' ? 'retract' : s.text, next: s.next })), waiting: e.waiting || [], answers: [...answers] }); snap({ generation: 0 }, `The program is loaded. All its clauses are born at 0. The query is \`${q}\`.`);
    t.events.forEach((e) => { const goal = e.goal >= 0 ? t.goals[e.goal] : null; if (e.type === 'goal' && goal.pred.startsWith(pred + '/')) snap(e, `\`${goal.text}\` begins at generation ${goal.g}. It sees ${goal.all.length ? `${goal.all.length === 1 ? 'clause' : 'clauses'} ${goal.all.join(', ')}` : 'no clause'}.`); if (e.type === 'added') { life.set(e.clause, { n: e.clause, text: e.text, born: e.generation, died: null, freed: null }); snap(e, `Clause ${e.clause} is added. It is born at generation ${e.generation}, and no goal that began earlier will see it.`); }
      if (e.type === 'erased') { life.get(e.clause).died = e.generation; const w = e.waiting.find((x) => x.n === e.clause); snap(e, `Clause ${e.clause} is retracted. It dies at generation ${e.generation}. ${w && w.by === 'goal' ? 'A goal that began earlier can still come back to it, so its code has to stay.' : w && w.by === 'body' ? 'Its own body is still running, so its code has to stay.' : 'Nobody can come back to it.'}`); } if (e.type === 'freed') { life.get(e.clause).freed = frames.length; snap(e, `The code of clause ${e.clause} is given back.`); } if (e.type === 'answer') { answers.push(e.text); snap(e, `Answer: ${e.text}.`); } if (e.type === 'end') snap(e, 'There are no more answers.'); });
    return { p, q, frames, most: Math.max(...frames.map((f) => f.g)), rows: Math.max(...frames.map((f) => f.lives.length)), end: t.end };
  });
}
Book.sketch('09/lives', {
  title: 'Clauses and goals over the generations', kind: 'timeline', about: 'A bar is the life of a clause. A red line is a goal that can still come back for another clause. It stands at the generation in which it began, and it sees the bars that it crosses.',
  params: { program: { value: 'raise prices', options: Object.keys(LIVES9) } }, setup: ({ program }) => lives9(program), steps: (m) => m.frames.length - 1, k0: 2,
  draw({ m, k }) {
    const f = m.frames[k], src = m.p.split('\n'), y0 = 26 + src.length * 15 + 34, G = m.most + 1, x0 = 262, w = Math.min(78, 396 / G), X = (g) => x0 + g * w; let o = src.map((l, i) => V.code(20, 20 + i * 15, l, '', { size: 10.5 })).join('') + V.label(20, y0 - 14, 'clause') + V.label(x0 - 70, y0 - 14, 'generation'), base = y0 + 8 + m.rows * 25;
    for (let g = 0; g <= m.most; g++) o += V.rect(X(g), y0 - 4, w, base - y0 + 4, g > f.g ? 'f-paper hair' : 'f-paper hair') + V.text(X(g) + w / 2, y0 - 14, g, g === f.g ? 'acc b' : g > f.g ? 'mut' : '', { a: 'middle', size: 11.5 });
    f.lives.forEach((c, i) => { const y = y0 + 4 + i * 25, end = c.died ?? f.g + 1, gone = c.freed !== null, wait = f.waiting.find((q) => q.n === c.n && q.by); o += V.text(30, y + 12, c.n, gone ? 'mut' : 'b', { a: 'end', size: 11 }) + V.code(36, y + 12, V.cut(c.text.replace(/\.$/, ''), 33), gone ? 'mut' : '', { size: 10.5 }) + V.rect(X(c.born), y, X(end) - X(c.born), 16, gone ? 'f-paper mut dash' : c.died === null ? 'f-fill2 ink' : 'f-paper ink') + (gone ? V.text(X(end) + 6, y + 12, 'freed', 'mut', { size: 10.5 }) : c.died !== null ? V.text(X(end) + 6, y + 12, wait ? `kept for a ${wait.by}` : 'erased', 'acc b', { size: 10.5 }) : ''); });
    f.readers.forEach((r, i) => { const x = X(r.g) + w / 2 + (i - (f.readers.length - 1) / 2) * 7; o += V.line(x, y0 - 4, x, base + 4, 'acc', { sw: 2 }) + V.text(x + (i ? 6 : 0), base + 17 + i * 14, `${V.cut(r.text, 24)}: next clause ${r.next[0]}`, 'acc b', { a: r.g * w > 250 ? 'end' : r.g ? 'middle' : 'start', size: 11 }); }); if (!f.readers.length) o += V.text(x0, base + 17, 'no goal can come back for another clause', 'mut', { size: 11 }); return V.svg(base + 48, o);
  },
  say: ({ m, k }) => m.frames[k].text,
});
