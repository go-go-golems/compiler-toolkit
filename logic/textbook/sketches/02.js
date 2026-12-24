// Chapter 2's interactives: terms, instances and unification.
const kindOf = (t) => t.type === 'var' ? 'a variable: an unknown, not yet given a value' : t.type === 'con' ? (typeof t.value === 'number' ? 'a constant, here a number' : 'a constant, here an atom') : `a compound term with functor ${t.name === '.' ? "'.'" : t.name}/${t.args.length}`;
const sub = (t, path) => path.split('.').slice(1).reduce((q, i) => q.args[+i], t);
Book.sketch('02/term-tree', {
  title: 'A term is a tree', kind: 'explorer', about: 'Type any term. Select a node to see the subterm it stands for.',
  params: { term: { value: 'date(24, december, 2026)', text: true, label: 'term' }, pairs: { value: true, label: 'draw lists as pairs' } },
  setup: ({ term }) => ({ t: L.parseTerm(term).term }), init: () => ({ pick: '0.1' }),
  draw({ m, s, p }) {
    const o = V.termTree(m.t, L, { y: 26, pairs: p.pairs, act: p.pairs ? (q) => 'pick:' + q : undefined, pick: p.pairs ? s.pick : null }), w = Math.max(680, o.width + 40), x = (w - o.width) / 2; let q = null; try { q = p.pairs && sub(m.t, s.pick); } catch { /* the term changed */ }
    const y = Math.max(o.height + 34, 120); s.q = q;
    return V.svg(y + 26, `<g transform="translate(${V.n(x)} 0)">${o.svg}</g>` + V.line(24, y - 14, w - 24, y - 14, 'hair') + (q ? V.code(24, y + 6, V.cut(L.show(q), 44), 'b acc', { size: 13 }) + V.text(Math.min(400, 40 + V.cw(L.show(q), 13)), y + 6, kindOf(q), '', { size: 12 }) : V.text(24, y + 6, 'Draw lists as pairs to select subterms.', 'mut')), w);
  },
  say: ({ p, s, m }) => p.pairs && s.q && s.q.type === 'cmp' && s.q.name === '.' ? 'This subterm is a list. A list is a chain of pairs, each holding one item and the rest of the list, and it ends in the atom `[]` or in a variable for a rest that is not known yet.' : `The whole term has ${L.varsOf(m.t).length} variable${L.varsOf(m.t).length === 1 ? '' : 's'}${L.varsOf(m.t).length ? ': `' + L.varsOf(m.t).map((v) => v.name).join('`, `') + '`' : ', so it stands for exactly one thing'}.`,
  act(a, { s }) { s.pick = a.slice(5); },
});

const GEN = [['p(X, Y)'], ['p(X, X)', 'p(a, Y)', 'p(X, b)', 'p(f(Z), Y)'], ['p(a, a)', 'p(b, b)', 'p(f(Z), f(Z))', 'p(a, b)', 'p(f(Z), b)']];
Book.sketch('02/generality', {
  title: 'Which terms have something in common?', kind: 'explorer', about: 'Every line leads from a term down to an instance of it. Select two terms to see what they share.',
  setup: () => { const ts = GEN.flatMap((r, i) => r.map((s, j) => ({ s, i, j, t: L.parseTerm(s).term, x: 340 + (j - (r.length - 1) / 2) * (i === 1 ? 160 : 132), y: 34 + i * 84 }))); return { ts, inst: (a, b) => a !== b && L.instanceOf(L.copy(ts[a].t), ts[b].t) }; },
  init: () => ({ a: 1, b: 2, next: 0 }),
  draw({ m, s }) {
    const T = m.ts, below = (i) => T.map((_, k) => k).filter((k) => k === i || m.inst(k, i)), A = below(s.a), B = below(s.b), both = A.filter((k) => B.includes(k)), top = both.find((k) => both.every((q) => q === k || m.inst(q, k)));
    s.top = top === undefined ? null : T[top].s; s.A = T[s.a].s; s.B = T[s.b].s; let o = '';
    for (let a = 0; a < T.length; a++) for (let b = 0; b < T.length; b++) if (T[b].i === T[a].i + 1 && m.inst(b, a)) { const on = both.includes(b) && (A.includes(a) || B.includes(a)); o += V.line(T[a].x, T[a].y + 10, T[b].x, T[b].y - 15, on ? 'acc' : 'hair', { sw: on ? 1.6 : 1 }); }
    T.forEach((t, k) => { const w = V.cw(t.s) + 18, sel = k === s.a || k === s.b, r = k === top; o += V.rect(t.x - w / 2, t.y - 14, w, 23, `${r ? 'f-ink ink' : both.includes(k) ? 'f-sel' : 'f-paper'} ${r ? '' : sel ? 'acc' : 'ink'}`, { act: 'sel:' + k, name: t.s, sw: sel ? 2.4 : 1 }) + V.code(t.x, t.y + 2, t.s, r ? 'f-paper b' : sel ? 'acc b' : '', { a: 'middle', act: 'sel:' + k }); });
    return V.svg(236, o + V.text(24, 38, 'more general', 'mut') + V.text(24, 228, 'more specific', 'mut'));
  },
  say: ({ s }) => s.A === s.B ? 'Select a second term.' : s.top ? `\`${s.A}\` and \`${s.B}\` have common instances. The most general of them is \`${s.top}\`: every other common instance lies below it.` : `\`${s.A}\` and \`${s.B}\` have no instance in common.`,
  act(a, { s }) { const k = +a.slice(4); if (s.next) s.b = k; else { s.a = k; s.b = k; } s.next = 1 - s.next; },
});

const PROBLEMS = { 'two unknowns': 'point(X, 2) = point(1, Y)', 'one unknown, twice': 'f(X, g(X)) = f(a, Y)', 'a chain': 'f(X, Y, Z) = f(Y, Z, a)', 'a list': '[H|T] = [1, 2, 3]', 'against itself': 'f(X, b) = f(a, X)', 'inside itself': 'g(X, X) = g(Y, f(Y))' };
const subst = (t, v, u) => t === v ? u : t.type === 'cmp' ? L.cmp(t.name, ...t.args.map((a) => subst(a, v, u))) : t;
const occursIn = (v, t) => L.varsOf(t).includes(v);
const eqText = (e) => `${L.show(e[0])} = ${L.show(e[1])}`;
Book.sketch('02/by-hand', {
  title: 'Unify by hand', kind: 'puzzle', about: 'Select an equation, then the step that applies to it. You are done when every equation reads variable = term and no variable on the left is used anywhere else.',
  params: { problem: { value: 'one unknown, twice', options: Object.keys(PROBLEMS) } },
  setup: ({ problem }) => { const t = L.parseTerm(PROBLEMS[problem]).term; return { eq: [t.args[0], t.args[1]] }; },
  init: (m) => ({ eqs: [m.eq], sel: 0, past: [], msg: '', end: null }),
  draw({ s }) {
    let o = V.label(24, 20, 'equations still to satisfy'); const y0 = 46;
    s.eqs.forEach((e, i) => { const t = eqText(e), done = solved(s.eqs, i), y = y0 + i * 28; o += V.rect(24, y - 16, 300, 24, i === s.sel ? 'f-sel acc' : 'f-paper hair', { act: 'eq:' + i, name: t }) + V.code(34, y, V.cut(t, 36), done ? 'b' : '', { size: 13, act: 'eq:' + i }) + (done ? V.text(332, y, 'solved', 'mut') : ''); });
    if (!s.eqs.length) o += V.text(24, y0, 'none left', 'mut');
    const steps = [['drop', 'Drop', 'both sides are the same'], ['split', 'Split', 'same functor: one equation per argument'], ['swap', 'Swap', 'put the variable on the left'], ['use', 'Substitute', 'replace the variable everywhere else'], ['clash', 'Clash', 'different names or arities: no solution'], ['cycle', 'Cycle', 'a variable inside its own term: no solution']];
    o += V.label(400, 20, 'steps'); steps.forEach(([a, n, w], i) => { const y = 46 + i * 27; o += V.rect(400, y - 16, 74, 23, 'f-paper ink', { act: 'do:' + a, name: n }) + V.text(437, y, n, 'b', { a: 'middle', size: 12, act: 'do:' + a }) + V.text(482, y, w, 'mut', { size: 10.5 }); });
    return V.svg(Math.max(208, y0 + s.eqs.length * 28 + 20), o);
  },
  say: ({ s }) => s.end === 'fail' ? s.msg + ' The two terms do not unify.' : finished(s.eqs) ? `${s.msg} Finished. ${s.eqs.length ? 'The equations are the answer: `' + s.eqs.map(eqText).join('`, `') + '`.' : 'The terms were already equal.'}` : s.msg || 'Which step applies to the marked equation?',
  actions: [{ act: 'undo', label: 'Undo' }, { act: 'hint', label: 'Hint' }],
  act(a, { s }) {
    if (a.startsWith('eq:')) { s.sel = +a.slice(3); s.msg = ''; return; }
    if (a === 'undo') { if (s.past.length) { s.eqs = s.past.pop(); s.end = null; s.sel = 0; s.msg = 'Undone.'; } return; }
    if (a === 'hint') { if (finished(s.eqs)) return; const i = s.eqs.findIndex((_, j) => !solved(s.eqs, j)); s.sel = i; s.msg = `Look at \`${eqText(s.eqs[i])}\` and try ${{ drop: 'Drop', split: 'Split', swap: 'Swap', use: 'Substitute', clash: 'Clash', cycle: 'Cycle' }[stepFor(s.eqs, i)]}.`; return; }
    const step = a.slice(3), e = s.eqs[s.sel]; if (!e || s.end) return; const right = stepFor(s.eqs, s.sel), [l, r] = e;
    if (step !== right) { s.msg = right === null ? 'This equation is solved: its variable occurs nowhere else.' : { drop: 'The two sides are not the same term.', split: l.type === 'cmp' && r.type === 'cmp' ? 'The functors differ, so there is nothing to split.' : 'Only two compound terms can be split.', swap: 'Swapping helps when only the right side is a variable.', use: l.type !== 'var' ? 'There is no variable on the left.' : 'The variable occurs inside its own term, so substituting would never end.', clash: 'These two sides do not contradict each other.', cycle: 'No variable is inside its own term here.' }[step]; return; }
    s.past.push(s.eqs); const rest = s.eqs.filter((_, i) => i !== s.sel);
    if (step === 'drop') { s.eqs = rest; s.msg = 'An equation that is always true says nothing.'; }
    if (step === 'split') { s.eqs = [...s.eqs.slice(0, s.sel), ...l.args.map((x, i) => [x, r.args[i]]), ...s.eqs.slice(s.sel + 1)]; s.msg = `Two compounds are equal exactly when their arguments are, so there ${l.args.length === 1 ? 'is one equation' : `are ${l.args.length} equations`} now.`; }
    if (step === 'swap') { s.eqs = s.eqs.map((q, i) => i === s.sel ? [r, l] : q); s.msg = 'The same equation, the other way round.'; }
    if (step === 'use') { s.eqs = s.eqs.map((q, i) => i === s.sel ? q : q.map((t) => subst(t, l, r))); s.msg = `Every other \`${l.name}\` is now \`${L.show(r)}\`.`; }
    if (step === 'clash' || step === 'cycle') { s.end = 'fail'; s.msg = step === 'clash' ? `\`${L.show(l)}\` and \`${L.show(r)}\` can never be equal.` : `\`${l.name}\` would have to contain itself.`; }
    const n = s.eqs.findIndex((_, j) => !solved(s.eqs, j)); s.sel = Math.max(0, n);
  },
});
function stepFor(eqs, i) { const [l, r] = eqs[i]; if (L.same(l, r)) return 'drop'; if (l.type === 'var') return occursIn(l, r) ? 'cycle' : eqs.some((e, j) => j !== i && e.some((t) => occursIn(l, t))) ? 'use' : null; if (r.type === 'var') return 'swap'; if (l.type === 'cmp' && r.type === 'cmp' && L.keyOf(l) === L.keyOf(r)) return 'split'; return 'clash'; }
function solved(eqs, i) { return stepFor(eqs, i) === null; }
function finished(eqs) { return eqs.every((_, i) => solved(eqs, i)); }

function runUnify(a, b, opts = {}) {
  const frames = [], trail = []; let ok; try { ok = L.unify(a, b, trail, { ...opts, fuel: 60, log: (pair, x, y, work, tr) => frames.push({ pair, x, y, work: work.map((w) => [...w]), mark: tr.length }) }); } catch { L.undo(trail, 0); throw new Error('After 60 steps unification is still going round a cyclic term. Section 2.8 explains why.'); }
  frames.forEach((f, i) => { f.after = i + 1 < frames.length ? frames[i + 1].mark : trail.length; }); return { frames, trail, ok };
}
Book.sketch('02/machine', {
  title: 'Unification, one pair at a time', kind: 'stepper', about: 'The work list holds pairs of terms that must become equal. Each step takes the top pair, follows bindings, and compares.',
  params: { a: { value: 'f(X, g(X, Y))', text: true, label: 'first term' }, b: { value: 'f(b, g(Z, h(Z)))', text: true, label: 'second term' } },
  setup: ({ a, b }) => { const t = L.parseTerm(`'='(${a}, ${b})`).term; const [x, y] = t.args; const before = [L.show(x), L.show(y)]; return { x, y, before, ...runUnify(x, y) }; },
  steps: (m) => m.frames.length, k0: 2,
  draw({ m, k }) {
    const f = m.frames[k - 1], marks = new Map(f ? [[f.pair[0], 1], [f.pair[1], 1]] : []), nd = { deref: false }, A = V.termTree(m.x, L, { y: 50, gapX: 8, marks }), B = V.termTree(m.y, L, { y: 50, gapX: 8, marks }), wa = Math.max(150, A.width), xb = 24 + wa + 40, h = Math.max(A.height, B.height) + 34, upto = f ? f.after : 0;
    let o = V.label(24, 20, 'first term') + `<g transform="translate(24 0)">${A.svg}</g>` + V.label(xb, 20, 'second term') + `<g transform="translate(${V.n(xb)} 0)">${B.svg}</g>`;
    const x0 = Math.max(430, xb + B.width + 30), work = f ? (m.frames[k] ? m.frames[k].work.concat([m.frames[k].pair]) : (m.ok ? [] : [])) : [[m.x, m.y]]; o += V.label(x0, 20, 'work list, top first');
    work.slice().reverse().slice(0, 6).forEach((w, i) => { o += V.rect(x0, 30 + i * 24, 226, 19, 'f-paper hair') + V.code(x0 + 7, 43 + i * 24, V.cut(`${L.show(w[0], nd)} = ${L.show(w[1], nd)}`, 30), '', { size: 11.5 }); }); if (!work.length) o += V.text(x0, 44, k === m.frames.length ? (m.ok ? 'empty: the terms are unified' : 'abandoned') : 'empty', m.ok ? 'b' : 'acc b');
    const y = Math.max(h + 30, 190); o += V.line(24, y - 24, x0 + 226, y - 24, 'hair') + V.label(24, y - 6, 'bindings, in the order they were made'); let x = 24; m.trail.slice(0, upto).forEach((v, i) => { const t = `${v.name} → ${L.show(v.ref, nd)}`, c = V.chip(x, y + 18, V.cut(t, 26), f && i >= f.mark ? 'acc' : 'ink', { text: f && i >= f.mark ? 'acc' : '' }); o += c.svg; x += c.w + 8; }); if (!upto) o += V.text(24, y + 16, 'none yet', 'mut');
    return V.svg(y + 34, o, x0 + 250);
  },
  say: ({ m, k, n }) => {
    if (!k) return `Start: one pair on the work list, \`${m.before[0]}\` and \`${m.before[1]}\`.`; const f = m.frames[k - 1], nd = { deref: false }, X = L.show(f.x, nd), Y = L.show(f.y, nd); const hop = [0, 1].filter((i) => f.pair[i] !== [f.x, f.y][i]).map((i) => `\`${f.pair[i].name}\` is bound, so look at what it stands for: \`${[X, Y][i]}\`.`).join(' ');
    const last = k === n && !m.ok; const what = f.x === f.y ? 'Both sides are the same object. Nothing to do.' : f.x.type === 'var' || f.y.type === 'var' ? (() => { const v = m.trail[f.mark]; return `\`${v.name}\` is unbound, so bind it to \`${L.show(v.ref, nd)}\`.`; })() : f.x.type === 'con' || f.y.type === 'con' ? (last ? `\`${X}\` and \`${Y}\` are different, so unification fails.` : `Both sides are the constant \`${X}\`.`) : last ? `\`${L.keyOf(f.x)}\` and \`${L.keyOf(f.y)}\` are different functors, so unification fails.` : `Both have functor \`${L.keyOf(f.x)}\`: put ${f.x.args.length === 1 ? 'the pair' : 'the ' + f.x.args.length + ' pairs'} of arguments on the work list.`;
    return `${hop} ${what}${k === n && m.ok ? ` The work list is empty. Both terms now read \`${L.show(m.x)}\`.` : ''}`.trim();
  },
});

const LOOPS = { 'X = f(X)': ['X', 'f(X)'], 'X = g(X, a)': ['X', 'g(X, a)'], 'X = f(Y), Y = g(X)': ['h(X, Y)', 'h(f(Y), g(X))'] };
Book.sketch('02/cyclic', {
  title: 'A term that contains itself', kind: 'explorer', about: 'Without the occurs check, unification builds a loop. Follow it as far as you like.',
  params: { equation: { value: 'X = f(X)', options: Object.keys(LOOPS) }, check: { value: false, label: 'occurs check' }, depth: { value: 4, min: 1, max: 9, step: 1, label: 'levels to follow' } },
  setup: ({ equation, check }) => { const t = L.parseTerm(`'='(${LOOPS[equation].join(', ')})`).term, tr = []; const ok = L.unify(t.args[0], t.args[1], tr, { occursCheck: check }); return { ok, tr, x: L.varsOf(L.parseTerm('X').term)[0], v: tr[0] }; },
  draw({ m, p }) {
    let o = V.label(24, 20, 'what is in memory');
    if (!m.ok) return V.svg(150, o + V.text(24, 60, 'The occurs check finds the variable inside the term it is about to be', '', { size: 13 }) + V.text(24, 78, 'bound to. Unification fails, and nothing is built.', '', { size: 13 }) + V.text(24, 108, 'no', 'acc b', { size: 18 }));
    m.tr.forEach((v, i) => { const y = 62 + i * 74, t = v.ref, n = m.tr.length; o += V.rect(40, y - 16, 34, 24, 'f-paper ink') + V.code(57, y, v.name, 'b', { a: 'middle' }) + V.line(74, y - 4, 116, y - 4, 'ink', { arrow: true }) + V.rect(118, y - 16, 26 + t.args.length * 30, 24, 'f-paper ink') + V.code(130, y, t.name, 'b', { a: 'middle' }) + V.line(143, y - 16, 143, y + 8, 'ink');
      t.args.forEach((a, j) => { const x = 159 + j * 30; o += V.code(x, y, a.type === 'var' ? '•' : L.show(a), '', { a: 'middle' }); if (a.type === 'var') { const k = m.tr.indexOf(a), ty = 62 + k * 74; o += n === 1 ? V.path(`M${x},${y + 8} v18 H57 V${ty + 10}`, 'acc', { sw: 1.6, arrow: 'ara' }) : i < k ? V.path(`M${x},${y + 8} v26 H57 V${ty - 18}`, 'acc', { sw: 1.6, arrow: 'ara' }) : V.path(`M${x},${y + 8} v18 H24 V${ty - 4} h14`, 'acc', { sw: 1.6, arrow: 'ara' }); } }); });
    const unroll = (t, d) => { t = L.deref(t); if (t.type !== 'cmp') return { name: L.show(t), kids: [] }; return d === 0 ? { name: '…', kids: [] } : { name: t.name, kids: t.args.map((a) => unroll(a, d - 1)) }; }, lay = V.layout(unroll(m.tr[0], p.depth), { width: (d) => V.cw(d.name) + 14, gapX: 10, gapY: 24, x: 0, y: 40 }), dx = 420;
    o += V.label(dx - 40, 20, `followed for ${p.depth} level${p.depth > 1 ? 's' : ''}`); for (const q of lay.nodes) if (q.parent) o += V.line(q.parent.x + dx, q.parent.y + 5, q.x + dx, q.y - 9, 'mut'); for (const q of lay.nodes) o += V.code(q.x + dx, q.y + 2, q.d.name, q.d.name === '…' ? 'acc b' : q.kids.length ? 'b' : '', { a: 'middle' });
    return V.svg(Math.max(190, 40 + lay.depth * 24 + 18), o);
  },
  say: ({ m, p }) => m.ok ? `${m.tr.length === 1 ? 'One compound term' : 'Two compound terms'} in memory, and a tree without end when you follow the reference. A program that prints or copies this term by following it never finishes.` : 'With the check, the answer is no: there is no finite term that is equal to something containing it.',
});

const blow = (n) => { const X = Array.from({ length: n + 1 }, (_, i) => L.mkvar('X' + i)), a = L.cmp('f', ...X.slice(1)), b = L.cmp('f', ...X.slice(0, n).map((x) => L.cmp('g', x, x))); let v = 0, pairs = 0; L.occurs.visit = () => { v++; }; L.unify(a, b, [], { occursCheck: true, log: () => { pairs++; } }); L.occurs.visit = null; return { n, v, pairs, leaves: 2 ** n }; };
let BLOW = null;
Book.sketch('02/blowup', {
  title: 'Small in memory, huge on paper', kind: 'worst case', about: 'Unify f(X1, …, Xn) with f(g(X0,X0), g(X1,X1), …). Each variable is bound to a term that uses the previous one twice.',
  params: { n: { value: 5, min: 1, max: 16, step: 1, label: 'n' } }, setup: () => ({ rows: BLOW ||= Array.from({ length: 16 }, (_, i) => blow(i + 1)) }),
  draw({ m, p }) {
    const r = m.rows[p.n - 1], k = Math.min(p.n, 7); let o = V.label(24, 20, 'in memory: one small term each');
    for (let i = 0; i < k; i++) { const y = 42 + i * 28, idx = p.n - i; o += V.code(44, y + 4, 'X' + idx, 'b', { a: 'end' }) + V.line(48, y, 70, y, 'ink', { arrow: true }) + V.rect(72, y - 9, 66, 18, 'f-paper ink') + V.code(84, y + 4, 'g', 'b', { a: 'middle' }) + V.line(96, y - 9, 96, y + 9, 'ink') + V.line(117, y - 9, 117, y + 9, 'ink') + V.code(106, y + 4, '•', '', { a: 'middle' }) + V.code(127, y + 4, '•', '', { a: 'middle' }) + (i < k - 1 ? V.line(106, y + 5, 106, y + 18, 'mut', { arrow: 'arm' }) + V.line(127, y + 5, 127, y + 18, 'mut', { arrow: 'arm' }) : ''); }
    o += V.text(160, 44, p.n > 7 ? `the first 7 of ${p.n}` : '', 'mut') + V.label(230, 20, `X${p.n} printed out`) + V.text(230, 62, r.leaves.toLocaleString('en-US'), 'b', { size: 26 }) + V.text(230, 80, `times X0, because every level doubles it`, 'mut') + V.text(230, 124, `${r.pairs}`, 'b', { size: 18 }) + V.text(230, 140, 'pairs compared by unify', 'mut') + V.text(230, 172, r.v.toLocaleString('en-US'), 'acc b', { size: 18 }) + V.text(230, 188, 'subterms visited by the occurs check', 'mut');
    o += V.plot({ x: 500, y: 40, w: 112, h: 150, logy: true, xmin: 1, xmax: 16, ymin: 1, ymax: 262144, xticks: [1, 8, 16], yticks: [1, 64, 4096, 262144], xlab: 'n', ylab: 'steps', mark: p.n, series: [{ name: 'check', pts: m.rows.map((q) => [q.n, q.v]), cls: 'acc' }, { name: 'pairs', pts: m.rows.map((q) => [q.n, q.pairs]), cls: 'ink' }] });
    return V.svg(232, o);
  },
  say: ({ m, p }) => { const r = m.rows[p.n - 1]; return `Unification itself compares ${r.pairs} pairs, one more than n. The occurs check walks through every occurrence of every variable, ${r.v.toLocaleString('en-US')} visits, and one more variable doubles that.`; },
});

const LET = [...'ABCDEFGH'];
Book.sketch('02/classes', {
  title: 'Unifying variables with variables', kind: 'sandbox', about: 'Select two variables to unify them. An arrow is a binding: it leads from a variable to the one it now stands for.',
  params: { rule: { value: 'younger to older', options: ['younger to older', 'first to second', 'smaller class to larger'], label: 'which way to bind' }, squash: { value: false, label: 'shorten chains when following them' } },
  init: () => ({ up: { B: 'A', D: 'C', E: 'C' }, sel: null, hops: 0, done: 3 }),
  draw({ s }) {
    const kids = (v) => LET.filter((x) => s.up[x] === v), roots = LET.filter((x) => !s.up[x]), dep = (v) => { let d = 0; while (s.up[v]) { v = s.up[v]; d++; } return d; }; let x = 20, o = V.label(20, 18, 'the bindings');
    const max = Math.max(...LET.map(dep));
    for (const r of roots) { const lay = V.layout(r, { kids, width: () => 34, gapX: 14, gapY: 38, x, y: 50 }); for (const q of lay.nodes) { if (q.parent) o += V.line(q.x, q.y - 15, q.parent.x, q.parent.y + 13, 'ink', { arrow: true, sw: 1.2 }); } for (const q of lay.nodes) o += V.rect(q.x - 15, q.y - 14, 30, 26, `${s.sel === q.d ? 'f-sel acc' : q.parent ? 'f-fill2 ink' : 'f-paper ink'}`, { act: 'v:' + q.d, name: q.d, sw: s.sel === q.d ? 2.4 : q.parent ? 1 : 1.8 }) + V.text(q.x, q.y + 4, q.d, 'b', { a: 'middle', size: 13, act: 'v:' + q.d }); x += lay.width + 26; }
    s.max = max; s.roots = roots.length; return V.svg(Math.max(140, 50 + max * 38 + 30), o);
  },
  say: ({ s }) => s.sel ? `\`${s.sel}\` is selected. Select the variable to unify it with.` : `${s.done} unification${s.done === 1 ? '' : 's'}, ${s.roots} separate class${s.roots === 1 ? '' : 'es'}. The longest chain has ${s.max} binding${s.max === 1 ? '' : 's'}, and following chains took ${s.hops} step${s.hops === 1 ? '' : 's'} so far.${s.note ? ' ' + s.note : ''}`,
  actions: [{ act: 'chain', label: 'Unify them in the worst order' }, { act: 'clear', label: 'Clear' }],
  act(a, { s, p }) {
    const find = (v) => { const seen = []; while (s.up[v]) { seen.push(v); v = s.up[v]; s.hops++; } if (p.squash) seen.forEach((x) => { s.up[x] = v; }); return v; }, size = (r) => LET.filter((x) => { let v = x; while (s.up[v]) v = s.up[v]; return v === r; }).length;
    const join = (u, v) => { const x = find(u), y = find(v); s.done++; if (x === y) { s.note = 'Those two were already in one class, so nothing was bound.'; return; } s.note = ''; if (p.rule === 'first to second') s.up[x] = y; else if (p.rule === 'younger to older') s.up[x > y ? x : y] = x > y ? y : x; else size(x) <= size(y) ? s.up[x] = y : s.up[y] = x; };
    if (a.startsWith('v:')) { const v = a.slice(2); if (!s.sel) s.sel = v; else { if (s.sel !== v) join(s.sel, v); s.sel = null; } }
    if (a === 'clear') Object.assign(s, { up: {}, sel: null, hops: 0, done: 0, note: '' });
    if (a === 'chain') { Object.assign(s, { up: {}, sel: null, hops: 0, done: 0, note: '' }); if (p.rule === 'younger to older') for (let i = 7; i > 0; i--) join(LET[i], LET[i - 1]); else if (p.rule === 'smaller class to larger') for (const g of ['AB', 'CD', 'EF', 'GH', 'AC', 'EG', 'AE']) join(g[0], g[1]); else for (let i = 0; i < 7; i++) join(LET[i], LET[i + 1]); }
  },
});

const randTerm = (r, d, vars) => { const x = r(); if (d === 0 || x < .3) return r() < .6 ? vars[Math.floor(r() * vars.length)] : L.con('ab'[Math.floor(r() * 2)]); return x < .65 ? L.cmp('f', randTerm(r, d - 1, vars), randTerm(r, d - 1, vars)) : L.cmp('g', randTerm(r, d - 1, vars)); };
const drill = (seed) => { const r = L.rng(seed * 7919), want = ['yes', 'clash', 'cycle'][Math.floor(L.rng(seed * 31)() * 3)]; for (let i = 0; i < 4000; i++) { const vs = ['X', 'Y', 'Z'].map(L.mkvar), f = () => L.cmp('p', randTerm(r, 2, vs), randTerm(r, 1, vs), randTerm(r, 1, vs)), a = f(), b = f(), txt = [L.show(a), L.show(b)]; if (txt[0] === txt[1] || txt.join().length > 60) continue; let tr = [], free; try { free = L.unify(a, b, tr, { fuel: 500 }); } catch { L.undo(tr, 0); continue; } const cyc = free && (L.hasCycle(a) || L.hasCycle(b)), kind = !free ? 'clash' : cyc ? 'cycle' : 'yes'; if (kind === want && tr.length >= (kind === 'yes' ? 2 : 1)) { const ans = kind === 'yes' ? tr.map((v) => `${v.name} = ${L.show(v)}`) : []; const common = kind === 'yes' ? L.show(a) : ''; L.undo(tr, 0); return { txt, kind, ans, common }; } } return null; };
Book.sketch('02/predict', {
  title: 'Say it before you compute it', kind: 'drill', about: 'Do these two terms unify? A variable inside its own value means no. Decide by looking, then check.',
  params: { round: { value: 1, min: 1, max: 60, step: 1, label: 'round' } }, setup: ({ round }) => drill(round + 6), init: () => ({ said: null }),
  draw({ m, s }) {
    let o = V.code(340, 44, m.txt[0], 'b', { a: 'middle', size: 17 }) + V.code(340, 78, m.txt[1], 'b', { a: 'middle', size: 17 }); [['yes', 'They unify'], ['clash', 'Clash: two different names meet'], ['cycle', 'Cycle: a variable would contain itself']].forEach(([k, t], i) => { const w = [120, 220, 250][i], x = [24, 160, 396][i], right = s.said && k === m.kind, wrong = s.said === k && k !== m.kind; o += V.rect(x, 104, w, 28, right ? 'f-ink ink' : wrong ? 'f-sel acc' : 'f-paper ink', { act: 'say:' + k, name: t, sw: 1.2 }) + V.text(x + w / 2, 122, t, right ? 'f-paper b' : wrong ? 'acc' : '', { a: 'middle', size: 12, act: 'say:' + k }); });
    if (s.said && m.kind === 'yes') o += V.code(24, 160, m.ans.join(',  '), '', { size: 12 }) + V.code(24, 180, 'both become ' + m.common, 'b', { size: 12 }); return V.svg(s.said && m.kind === 'yes' ? 192 : 146, o);
  },
  say: ({ m, s }) => !s.said ? 'Work through the arguments from left to right and keep the bindings in mind.' : (s.said === m.kind ? 'Right. ' : 'No. ') + { yes: 'The bindings below make the two terms equal.', clash: 'Somewhere two different names or arities have to be equal, once the earlier bindings are taken into account.', cycle: 'No names clash, but the bindings would put a variable inside its own value.' }[m.kind],
  actions: [{ act: 'next', label: 'Next pair' }],
  act(a, { s, p, set }) { if (a.startsWith('say:')) s.said ||= a.slice(4); if (a === 'next') set({ round: p.round % 60 + 1 }); },
});

const USE = { 'path, one edge': 'path(X,Y) :- edge(X,Y).', 'path, longer': 'path(X,Y) :- path(X,Z), edge(Z,Y).', 'route, one edge': 'route(X,Y,[X,Y]) :- edge(X,Y).', 'route, longer': 'route(X,Y,[X|R]) :- edge(X,Z), route(Z,Y,R).', 'equal things': 'same(X, X).' };
const useRule = (rule, goal, fresh) => {
  const g = L.parseTerm(goal).term, own = new Map(L.varsOf(g).map((v) => [v.name, v])), c = L.parseProgram(USE[rule])[0], map = new Map(), all = L.varsOf(L.cmp('c', c.head, ...c.body)); all.forEach((v) => map.set(v, fresh ? L.mkvar(v.name + '1') : own.get(v.name) || L.mkvar(v.name)));
  const cp = (t) => t.type === 'var' ? map.get(t) : t.type === 'cmp' ? L.cmp(t.name, ...t.args.map(cp)) : t, head = cp(c.head), body = c.body.map(cp), clause = L.show(head) + (body.length ? ' :- ' + body.map((b) => L.show(b)).join(', ') : ''), trail = [], before = L.show(g);
  const ok = L.keyOf(L.deref(head)) === L.keyOf(g) && L.unify(head, g, trail, { occursCheck: true }), vars = L.varsOf(L.parseTerm(goal).term).map((v) => v.name);
  return { ok, clause, before, bound: ok ? trail.map((v) => `${v.name} = ${L.show(v)}`) : [], body: body.map((b) => L.show(b)), asked: vars.map((n) => L.show(own.get(n)) === n ? `${n} is still open` : `${n} = ${L.show(own.get(n))}`), shared: !fresh && all.some((v) => own.has(v.name)) };
};
Book.sketch('02/use-rule', {
  title: 'Use a rule for a goal', kind: 'explorer', about: 'Choose a clause and type a goal. The figure renames, unifies, and reads off what is left to prove.',
  params: { rule: { value: 'path, longer', options: Object.keys(USE), label: 'clause' }, goal: { value: 'path(b, X)', text: true, label: 'goal' }, fresh: { value: true, label: 'new names for the clause’s variables' } },
  setup: ({ rule, goal, fresh }) => useRule(rule, goal, fresh),
  draw({ m, p }) {
    const row = (y, n, name, svg) => V.text(24, y, n, 'acc b', { size: 15 }) + V.text(44, y, name, 'b', { size: 12.5 }) + svg; let o = V.label(200, 20, 'goal') + V.code(200, 42, m.before, 'b', { size: 14 }) + V.line(24, 58, 656, 58, 'hair');
    o += row(84, 1, p.fresh ? 'copy the clause' : 'take the clause', V.code(200, 84, m.clause, '', { size: 12.5 }) + V.text(200, 101, p.fresh ? 'every variable has a new name' : m.shared ? 'its variables are mixed up with the goal’s' : 'no name is shared, so nothing goes wrong this time', p.fresh || !m.shared ? 'mut' : 'acc'));
    o += row(132, 2, 'unify head and goal', m.ok ? (m.bound.length ? V.code(200, 132, m.bound.join(',  '), '', { size: 12.5 }) : V.text(200, 132, 'already equal', 'mut')) : V.text(200, 132, 'impossible: this clause cannot be used', 'acc b', { size: 12.5 }));
    if (m.ok) o += row(172, 3, 'what is left', m.body.length ? m.body.reduce((q, b) => { const c = V.chip(q.x, 172, b, 'ink'); return { x: q.x + c.w + 8, s: q.s + c.svg }; }, { x: 200, s: '' }).s : V.text(200, 172, 'nothing: the goal is proved', 'b', { size: 12.5 }));
    return V.svg(196, o);
  },
  say: ({ m }) => !m.ok ? 'No instance of this clause has a head that fits the goal.' : m.shared ? `The goal’s variable and the clause’s variable of the same name became one variable. What is left is not the question you asked.` : `${m.body.length ? 'To prove the goal, prove what is left.' : 'The goal follows at once.'}${m.asked.length ? ` For the goal’s own variables: ${m.asked.map((x) => x.includes('=') ? '`' + x + '`' : x).join(', ')}.` : ''}`,
});
