// Chapter 3's interactives: resolution, the search tree, the machine and other strategies.
const APPEND = 'append([], L, L).\nappend([H|T], L, [H|R]) :- append(T, L, R).';
const EDGES = (es) => es.map((e) => `edge(${e[0]},${e[1]}).`).join('\n') + '\n';
const PROGS = {
  'split a list': { p: APPEND, q: 'append(X, Y, [1, 2])' },
  'join two lists': { p: APPEND, q: 'append([1, 2], [3], Z)' },
  'paths, no cycle': { p: EDGES(['ab', 'ac', 'bd', 'cd']) + 'path(X,Y) :- edge(X,Y).\npath(X,Y) :- edge(X,Z), path(Z,Y).', q: 'path(a,Q)' },
  'choose clothes': { p: 'shirt(red).\nshirt(blue).\ntrousers(blue).\ntrousers(black).\nfits(red, black).\nfits(blue, black).\noutfit(S,T) :- shirt(S), trousers(T), fits(S,T).', q: 'outfit(S,T)' },
  'paths with a cycle': { p: EDGES(['ab', 'bc', 'ca', 'cd']) + 'path(X,Y) :- edge(X,Y).\npath(X,Y) :- edge(X,Z), path(Z,Y).', q: 'path(a,Q)' },
};
const answerOf = (n) => n.names.length ? n.names.map((v, i) => `${v} = ${L.show(n.answer.args[i])}`).join(', ') : 'yes';
Book.sketch('03/one-step', {
  title: 'You choose the clause', kind: 'builder', about: 'The goal list is at the top. Choose a clause for its first goal. Go back when nothing fits.',
  params: { program: { value: 'paths, no cycle', options: ['paths, no cycle', 'choose clothes', 'split a list'] } },
  setup: ({ program }) => ({ c: L.parseProgram(PROGS[program].p), q: PROGS[program].q }), init: (m) => { L.resetUses(); const n = L.rootNode(m.q); return { path: [n], msg: '' }; },
  draw({ m, s }) {
    const n = s.path[s.path.length - 1]; let o = V.label(24, 20, 'goals still to prove'), x = 24, y = 44; if (!n.goals.length) o += V.text(24, 45, 'none: this is an answer', 'acc b', { size: 13 });
    n.goals.forEach((g, i) => { const t = L.show(g), c = V.chip(x, y, t, i ? 'hair' : 'acc', { fill: i ? 'f-paper' : 'f-sel', sw: i ? 1 : 1.8 }); o += c.svg; x += c.w + 8; });
    o += V.label(430, 20, 'the query so far') + V.code(430, 45, V.cut(s.path[0].names.map((v, i) => n.answer.args[i].type === 'var' ? `${v} still open` : `${v} = ${L.show(n.answer.args[i])}`).join(', '), 34), 'b', { size: 12 });
    o += V.line(24, 66, 656, 66, 'hair') + V.label(24, 84, 'clauses'); m.c.forEach((c, i) => { const yy = 104 + i * 23, can = n.goals.length && L.keyOf(c.head) === L.keyOf(L.deref(n.goals[0])); o += V.text(38, yy, i + 1, 'mut', { a: 'end' }) + V.rect(46, yy - 14, 420, 20, can ? 'f-paper ink' : 'f-paper hair', { act: can ? 'try:' + i : undefined, name: 'clause ' + (i + 1) }) + V.code(54, yy, c.text, can ? '' : 'mut', { size: 12, act: can ? 'try:' + i : undefined }); });
    o += V.label(490, 84, 'choices made'); s.path.slice(1).slice(-8).forEach((k, i) => { o += V.text(490, 104 + i * 18, `step ${Math.max(0, s.path.length - 9) + i + 1}: clause ${k.clause}`, '', { size: 12 }); });
    return V.svg(104 + m.c.length * 23 + 6, o);
  },
  say: ({ s }) => { const n = s.path[s.path.length - 1]; return s.msg || (n.goals.length ? `Which clause can prove \`${L.show(n.goals[0])}\`? Only clauses with the same name and arity can be chosen.` : `Answer found: \`${s.path[0].names.map((v, i) => `${v} = ${L.show(n.answer.args[i])}`).join(', ')}\`. Go back to look for another.`); },
  actions: [{ act: 'back', label: 'Go back one choice' }, { act: 'reset', label: 'Start over' }],
  act(a, { s, m }) {
    const n = s.path[s.path.length - 1]; s.msg = '';
    if (a === 'back' && s.path.length > 1) s.path.pop(); if (a === 'reset') s.path.length = 1;
    if (a.startsWith('try:')) { const c = m.c[+a.slice(4)], g = L.show(n.goals[0]), k = L.expandAll([c], n)[0]; if (!k) s.msg = `Clause ${c.n} has the right name, but \`${L.show(c.head)}\` does not unify with \`${g}\`.`; else { s.path.push(k); if (k.goals.length) s.msg = `Clause ${c.n} fits. ${c.body.length ? 'Its body has taken the place of the goal.' : 'It is a fact, so the goal is done.'}`; } }
  },
});

Book.sketch('03/renaming', {
  title: 'What happens without fresh variables', kind: 'explorer', about: 'The same program and query, with and without a new copy of the clause for every use.',
  params: { fresh: { value: false, label: 'copy the clause for every use' }, query: { value: 'append([1, 2], [3], Z)', options: ['append([1, 2], [3], Z)', 'append([1], [2], Z)', 'append(X, [2], [1, 2])'] } },
  setup: ({ fresh, query }) => L.traceMachine(APPEND, query, { max: 14, answers: 1, opts: { noRename: !fresh } }),
  draw({ m }) {
    let o = V.label(24, 20, 'goal') + V.label(300, 20, 'clause') + V.label(360, 20, 'result'); const rows = m.frames.filter((f) => f.clause);
    rows.slice(0, 7).forEach((f, i) => { const y = 44 + i * 24, ok = f.event === 'match' || f.event === 'answer', b = f.bound || []; o += V.line(24, y + 8, 656, y + 8, 'hair') + V.code(24, y, V.cut(f.goal, 36), ok ? 'b' : 'mut', { size: 12 }) + V.text(318, y, f.clause, ok ? 'b' : 'mut', { a: 'middle', size: 12 }) + V.text(360, y, ok ? 'fits' : 'does not fit', ok ? '' : 'mut', { size: 12 }) + V.code(440, y, V.cut(ok ? b.map((v) => { const q = f.bindings.find((z) => z[0] === v); return q ? `${v}=${q[2]}` : v; }).join(' ') : '', 30), 'mut', { size: 10.5 }); });
    const y = 56 + rows.length * 24 + 12, a = m.answers[0]; return V.svg(y + 18, o + V.text(24, y, a ? 'Answer: ' : 'No answer.', a ? 'b' : 'acc b', { size: 13 }) + (a ? V.code(80, y, a.map((q) => q.join(' = ')).join(', '), 'b', { size: 13 }) : ''));
  },
  say: ({ m, p }) => p.fresh ? 'Every use of clause 2 has its own H, T, L and R, written with the number of the use. The answer is right.' : m.answers.length ? 'This query happens to use clause 2 only once, so sharing its variables does no harm.' : 'The first use of clause 2 gave values to H and T. The second use finds them filled, and its head can only fit the same list again. The program is right, and the engine says no.',
});

Book.sketch('03/tree', {
  title: 'The search tree, in the order of a depth-first search', kind: 'stepper', about: 'Each node is a goal list, each branch a clause that fits the first goal. The number on a branch is the clause.',
  params: { program: { value: 'choose clothes', options: Object.keys(PROGS) }, swap: { value: false, label: 'try the clauses in the opposite order' } },
  setup: ({ program, swap }) => { const c = L.parseProgram(PROGS[program].p); if (swap) c.reverse(); const t = L.searchTree(c, PROGS[program].q, { nodes: program === 'paths with a cycle' ? 17 : 26, depth: 9 }); const all = []; const walk = (n, up) => { n.up = up; n.k = all.push(n) - 1; n.kids.forEach((k) => walk(k, n)); }; walk(t, null); return { t, all, q: PROGS[program].q }; },
  steps: (m) => m.all.length - 1, k0: 'last',
  draw({ m, k }) {
    const S = 10.5, lab = (d) => V.cut(d.label, d.k ? 34 : 44), lay = V.layout(m.t, { width: (d) => V.cw(lab(d), S) + 14, gapX: 8, gapY: 46, x: 12, y: 24 }), w = Math.max(680, lay.width + 30), cur = m.all[k], onPath = new Set(); for (let n = cur; n; n = n.up) onPath.add(n); let o = '';
    for (const q of lay.nodes) if (q.parent && q.d.k <= k) { const hot = onPath.has(q.d); o += V.line(q.parent.x, q.parent.y + 6, q.x, q.y - 13, hot ? 'acc' : 'mut', { sw: hot ? 1.6 : 1 }); if (q.d.clause) { const mx = (q.parent.x + q.x) / 2, my = (q.parent.y + q.y) / 2 - 3; o += V.rect(mx - 7, my - 7, 14, 14, 'f-paper') + V.text(mx, my + 4, q.d.clause, hot ? 'acc b' : 'mut', { a: 'middle', size: 11 }); } }
    for (const q of lay.nodes) { const d = q.d, seen = d.k <= k; if (!seen) { o += V.rect(q.x - q.w / 2, q.y - 12, q.w, 18, 'f-paper hair'); continue; } const st = d.status; o += V.rect(q.x - q.w / 2, q.y - 12, q.w, 18, `${st === 'answer' ? 'f-ink ink' : st === 'fail' ? 'f-fill2 hair' : 'f-paper ink'}`, { sw: d === cur ? 2.2 : 1 }) + V.code(q.x, q.y + 1, lab(d), st === 'answer' ? 'f-paper b' : st === 'fail' ? 'mut' : '', { a: 'middle', size: S }); if (st === 'fail') o += V.text(q.x, q.y + 17, 'fails', 'mut', { a: 'middle', size: 10 }); if (st === 'more') o += V.text(q.x, q.y + 17, 'goes on', 'acc', { a: 'middle', size: 10 }); }
    return V.svg(24 + lay.depth * 46 + 26, o, w);
  },
  say: ({ m, k }) => { const n = m.all[k], up = m.all.slice(0, k + 1), a = up.filter((x) => x.status === 'answer').length; return `${k === 0 ? 'The root is the query.' : n.status === 'answer' ? 'No goals are left: an answer.' : n.status === 'fail' ? 'No clause fits the first goal. The search goes back to the nearest node with a branch it has not tried.' : n.status === 'more' ? 'The drawing stops here; the tree does not.' : 'The search takes the first clause that fits and goes down.'} ${a} answer${a === 1 ? '' : 's'} so far.`; },
});

Book.sketch('03/machine', {
  title: 'The search machine', kind: 'stepper', about: 'Everything the machine knows is on screen: the goals, the trail with its bindings, and the choice points.',
  params: { program: { value: 'choose clothes', options: Object.keys(PROGS) }, query: { value: '', text: true, label: 'another query for this program (optional)' } },
  setup: ({ program, query }) => { const m = L.traceMachine(PROGS[program].p, query.trim() || PROGS[program].q, { max: 90, answers: 8 }); return { ...m, src: m.clauses }; },
  steps: (m) => m.frames.length - 1, k0: 3,
  draw({ m, k }) {
    const f = m.frames[k], pr = m.frames[k - 1]; let o = V.label(20, 20, 'program'), py = 40; m.src.forEach((c) => { const on = f.clause === c.n, cut = c.text.length > 38 ? c.text.lastIndexOf(',', 36) + 1 || c.text.indexOf(':-') + 2 : 0, L1 = cut ? [c.text.slice(0, cut), '    ' + c.text.slice(cut).trim()] : [c.text]; if (on) o += V.rect(16, py - 12, 254, 17 * L1.length - 1, 'f-sel'); o += V.text(30, py, c.n, on ? 'acc b' : 'mut', { a: 'end', size: 10 }) + L1.map((t, j) => V.code(38 + (j ? 14 : 0), py + j * 15, t.trim(), on ? 'b' : '', { size: 10 })).join(''); py += 17 * L1.length; });
    const x = 292; o += V.label(x, 20, 'goals, first on top'); f.goals.slice(0, 5).forEach((g, i) => { o += V.rect(x, 28 + i * 21, 196, 18, `${i ? 'f-paper hair' : 'f-paper ink'}`, { sw: i ? 1 : 1.6 }) + V.code(x + 7, 41 + i * 21, V.cut(g, 27), i ? '' : 'b', { size: 11 }); }); if (!f.goals.length) o += V.text(x, 42, k && f.event !== 'end' ? 'empty: an answer' : 'empty', 'acc b', { size: 12 }); if (f.goals.length > 5) o += V.text(x, 28 + 5 * 21 + 12, `and ${f.goals.length - 5} more`, 'mut');
    const x2 = 508; o += V.label(x2, 20, 'choice points'); if (!f.choices.length) o += V.text(x2, 42, 'none', 'mut'); f.choices.slice().reverse().slice(0, 5).forEach((c, i) => { const nw = f.pushed && i === 0; o += V.rect(x2, 28 + i * 33, 164, 30, `f-paper ${nw ? 'acc' : 'ink'}`, { sw: nw ? 1.8 : 1 }) + V.code(x2 + 6, 40 + i * 33, V.cut(c.goal, 23), '', { size: 10.5 }) + V.text(x2 + 6, 53 + i * 33, `next clause ${c.from}, trail length ${c.mark}`, 'mut', { size: 10 }); });
    const tall = (g) => Math.max(...m.frames.map(g)), y = Math.max(py + 6, 28 + Math.min(6, tall((q) => q.goals.length)) * 21 + 14, 28 + Math.min(5, tall((q) => q.choices.length)) * 33 + 14); o += V.line(16, y - 10, 672, y - 10, 'hair') + V.label(20, y + 8, 'trail, oldest first'); let tx = 20, ty = y + 32; const marks = new Set(f.choices.map((c) => c.mark)), vals = new Map(f.bindings.map((b) => [b[0], b[1]])); const oldn = pr ? pr.trail.length : 0;
    f.trail.forEach((v, i) => { const t = `${v} → ${V.cut(vals.get(v) || '', 18)}`, w = V.cw(t, 10.5) + 12; if (tx + w > 664) { tx = 20; ty += 25; } if (marks.has(i)) o += V.line(tx - 4, ty - 16, tx - 4, ty + 8, 'acc', { sw: 2 }); const c = V.chip(tx, ty, t, i >= oldn ? 'acc' : 'hair', { size: 10.5 }); o += c.svg; tx += c.w + 8; }); if (marks.has(f.trail.length)) o += V.line(tx - 4, ty - 16, tx - 4, ty + 8, 'acc', { sw: 2 }); if (!f.trail.length) o += V.text(20, ty, 'empty', 'mut');
    o += V.label(20, ty + 32, 'the query now reads') + V.code(170, ty + 32, V.cut(f.query.map((q) => q[0] === q[1] ? `${q[0]} still open` : `${q[0]} = ${q[1]}`).join(',  ') || 'no variables', 66), 'b', { size: 12 }); return V.svg(ty + 46, o);
  },
  say: ({ m, k }) => m.frames[k].text + (k === m.frames.length - 1 && m.why === 'limit' ? ' The recording stops here; the machine would go on.' : ''),
});

const sizeOf = (t) => { t = L.deref(t); return t.type === 'cmp' ? 1 + t.args.reduce((a, b) => a + sizeOf(b), 0) : 1; };
const keepCost = (n) => { const q = L.parseQuery(`append(X, Y, [${Array.from({ length: n }, (_, i) => i + 1).join(', ')}])`), m = new L.Machine(L.parseProgram(APPEND), q.goals); let copied = 0, choices = 0, trailed = 0, answers = 0; for (let i = 0; i < 4000; i++) { if (!m.goals) { answers++; if (!m.backtrack()) break; continue; } const c = m.choices.length, t = m.trail.length, g = L.goalArray(m.goals), size = g.reduce((a, x) => a + sizeOf(x), 0) + q.vars.reduce((a, v) => a + sizeOf(v), 0); const ok = m.step(); if (m.choices.length > c) { choices++; copied += size; } if (m.trail.length > t) trailed += m.trail.length - t; if (!ok) break; } return { n, copied, choices, trailed, undone: m.undone, answers }; };
let KEEP = null;
Book.sketch('03/trail-cost', {
  title: 'Two ways to go back', kind: 'race', about: 'All ways to split a list of n items. Either the state is copied at every choice point, or bindings are noted on the trail and undone.',
  params: { n: { value: 8, min: 2, max: 24, step: 1, label: 'n, items in the list' } }, setup: () => ({ rows: KEEP ||= Array.from({ length: 23 }, (_, i) => keepCost(i + 2)) }),
  draw({ m, p }) {
    const r = m.rows[p.n - 2], max = m.rows[22].copied, bar = (y, t, v, cls, note) => V.text(24, y, t, 'b', { size: 12 }) + V.rect(24, y + 7, Math.max(2, v / max * 330), 14, cls) + V.text(24, y + 37, note, 'mut', { size: 11 });
    return V.svg(214, V.text(24, 24, `${r.choices} choice points, ${r.answers} answers`, '', { size: 12 }) + bar(56, 'copying the state', r.copied, 'f-ink', `${r.copied} nodes of terms copied`) + bar(118, 'noting bindings', r.trailed + r.undone, 'f-acc', `${r.trailed} trail entries written, ${r.undone} undone`) + V.plot({ x: 440, y: 34, w: 150, h: 138, xmin: 2, xmax: 24, ymin: 0, ymax: Math.ceil(max / 100) * 100, xticks: [2, 8, 16, 24], yticks: [0, 500, 1000, 1500].filter((t) => t <= max), xlab: 'n', ylab: 'work', mark: p.n, series: [{ name: 'copying', pts: m.rows.map((q) => [q.n, q.copied]), cls: 'ink' }, { name: 'trail', pts: m.rows.map((q) => [q.n, q.trailed + q.undone]), cls: 'acc' }] }));
  },
  say: ({ m, p }) => { const r = m.rows[p.n - 2]; return `Copying pays for the whole state, whether or not it changes. The trail pays only for what was bound after the choice. For ${p.n} items that is ${r.copied} against ${r.trailed + r.undone}.`; },
});

const MODES = { 'join: both parts known': 'append([a, b], [c], Z)', 'split: the whole known': 'append(X, Y, [a, b, c])', 'take off the end': 'append(X, [c], [a, b, c])', 'check': 'append([a], [b, c], [a, b, c])', 'only the first part known': 'append([a, b], Y, Z)', 'only the second part known': 'append(X, [c], Z)' };
Book.sketch('03/append-modes', {
  title: 'One relation, six questions', kind: 'explorer', about: 'Nothing in append/3 says which arguments are inputs. Filled cells are the first list, shaded cells the second.',
  params: { question: { value: 'split: the whole known', options: Object.keys(MODES) } }, setup: ({ question }) => L.traceMachine(APPEND, MODES[question], { max: 80, answers: 5 }),
  draw({ m, p }) {
    const q = L.parseQuery(MODES[p.question]).goals[0]; let o = V.code(24, 24, '?- ' + MODES[p.question] + '.', 'b', { size: 14 });
    const items = (t) => { const r = []; t = L.deref(t); while (t.type === 'cmp' && t.name === '.') { r.push(L.show(t.args[0])); t = L.deref(t.args[1]); } return { r, open: t.type === 'var' }; };
    m.answers.forEach((a, i) => { const env = new Map(a.map(([v, t]) => [v, L.parseTerm(t).term])), val = (t) => t.type === 'var' && env.has(t.name) ? env.get(t.name) : t, X = items(val(q.args[0])), Y = items(val(q.args[1])); let x = 24; const y = 46 + i * 32; const cell = (s, c, d) => { o += V.rect(x, y, 34, 22, c + ' ink') + V.code(x + 17, y + 15, s, d ? 'f-paper' : '', { a: 'middle', size: 11 }); x += 34; }; X.r.forEach((s) => cell(s, 'f-ink', 1)); Y.r.forEach((s) => cell(s, 'f-fill2')); if (Y.open) { o += V.rect(x, y, 70, 22, 'f-paper mut') + V.text(x + 35, y + 15, 'any rest', 'mut', { a: 'middle' }); x += 70; } if (!X.r.length && !Y.r.length) o += V.text(24, y + 15, '[]'); o += V.code(300, y + 15, V.cut(a.map((z) => z[0] === z[1] ? `${z[0]} stays open` : z.join(' = ')).join(',  ') || 'yes', 50), '', { size: 11 }); });
    if (!m.answers.length) o += V.text(24, 60, 'no', 'acc b', { size: 14 }); const y = 46 + Math.max(1, m.answers.length) * 32 + 16; if (m.why !== 'finished') o += V.text(24, y, 'and more without end', 'acc b', { size: 12 }); return V.svg(y + 12, o);
  },
  say: ({ m }) => m.why === 'finished' ? `${m.answers.length} answer${m.answers.length === 1 ? '' : 's'}, after ${m.attempts} head attempts. Then the machine reports that there are no more.` : 'There is always a longer first list that would do, so the answers never end. The machine delivers them one at a time, as long as you keep asking.',
});

const ORDER = (cl, go) => { const r1 = 'path(X,Y) :- edge(X,Y).', r2 = go ? 'path(X,Y) :- path(X,Z), edge(Z,Y).' : 'path(X,Y) :- edge(X,Z), path(Z,Y).'; return cl ? [r2, r1] : [r1, r2]; };
Book.sketch('03/order', {
  title: 'Four programs with the same meaning', kind: 'comparison', paper: { runs: true }, about: 'The two path rules, with the clauses in either order and the recursive goal first or last. Query: path(a,Q).',
  params: { graph: { value: 'no cycle', options: ['no cycle', 'with a cycle'] }, runs: { value: false, label: 'show what the machine does' } },
  setup: ({ graph }) => ({ rows: [[0, 0], [1, 0], [0, 1], [1, 1]].map(([c, g]) => { const rules = ORDER(c, g), P = EDGES(graph === 'no cycle' ? ['ab', 'bc', 'cd'] : ['ab', 'bc', 'ca', 'cd']); const t = L.traceMachine(P + rules.join('\n'), 'path(a,Q)', { max: 260, answers: 40 }); const seq = t.answers.map((a) => a[0][1]); return { rules, seq, set: [...new Set(seq)], stop: t.why === 'finished', n: t.attempts }; }), all: graph === 'no cycle' ? 3 : 4 }),
  draw({ m, p }) {
    let o = ''; m.rows.forEach((r, i) => { const x = 16 + (i % 2) * 330, y = 12 + Math.floor(i / 2) * 124, good = p.runs && r.stop && r.set.length === m.all; if (!p.runs) { o += V.rect(x, y, 318, 112, 'f-paper hair') + r.rules.map((t, j) => V.code(x + 10, y + 20 + j * 17, t, '', { size: 11 })).join('') + V.text(x + 10, y + 66, 'Which answers, in which order?', 'mut') + V.text(x + 10, y + 84, 'Does it stop?', 'mut'); return; } o += V.rect(x, y, 318, 112, good ? 'f-paper ink' : 'f-paper hair') + r.rules.map((t, j) => V.code(x + 10, y + 20 + j * 17, t, '', { size: 11 })).join('') + V.text(x + 10, y + 62, 'answers, in order', 'mut'); if (!r.seq.length) o += V.text(x + 10, y + 82, 'none', 'acc b', { size: 13 }); r.seq.slice(0, 11).forEach((c, j) => { const dup = r.seq.indexOf(c) < j; o += V.rect(x + 10 + j * 21, y + 68, 18, 18, dup ? 'f-fill2 hair' : 'f-ink') + V.text(x + 19 + j * 21, y + 81, c, dup ? 'mut' : 'f-paper b', { a: 'middle', size: 11 }); }); if (r.seq.length > 11) o += V.text(x + 12 + 11 * 21, y + 81, '…', 'b'); o += V.text(x + 10, y + 103, r.stop ? `stops, after ${r.n} head attempts` : 'never stops', r.stop ? 'b' : 'acc b', { size: 11.5 }); }); return V.svg(258, o);
  },
  say: ({ m, p }) => { if (!p.runs) return 'Decide for each program before you look: which answers does the machine find, in what order, and does it stop?'; const ok = m.rows.filter((r) => r.stop).length; return `Bottom-up evaluation gives the same ${m.all} answers for all four. Of the depth-first runs, ${ok ? ok : 'none'} stop${ok === 1 ? 's' : ''}. A filled cell is a new answer, a shaded one a repetition.`; },
});

const STRAT = { 'numbers, rule first': { p: 'nat(s(N)) :- nat(N).\nnat(z).', q: 'nat(X)' }, 'paths with a cycle': { p: PROGS['paths with a cycle'].p, q: 'path(a,d)' }, 'two endless branches': { p: 'num(X) :- even(X).\nnum(X) :- odd(X).\neven(z).\neven(s(s(N))) :- even(N).\nodd(s(z)).\nodd(s(s(N))) :- odd(N).', q: 'num(X)' }, 'a finite tree': { p: 'bit(0).\nbit(1).\ncode(A,B,C,D) :- bit(A), bit(B), bit(C), bit(D), key(A,B,C,D).\nkey(1,1,0,1).', q: 'code(A,B,C,D)' } };
const WAYS = ['depth-first', 'breadth-first', 'iterative deepening', 'interleaving'];
Book.sketch('03/strategies', {
  title: 'Four ways through the same tree', kind: 'race', about: 'Each strip shows the nodes in the order in which a strategy visits them. Red is an answer.',
  params: { program: { value: 'a finite tree', options: ['a finite tree', 'numbers, rule first', 'paths with a cycle', 'two endless branches'] }, visits: { value: 100, min: 5, max: 120, step: 5, label: 'nodes each may visit' } },
  setup: ({ program, visits }) => { const c = L.parseProgram(STRAT[program].p), words = STRAT[program].p.split('\n').join('  '), lines = ['']; for (const w of words.split(/(?<=\.)  /)) { if ((lines[lines.length - 1] + '  ' + w).length > 100) lines.push(w); else lines[lines.length - 1] += (lines[lines.length - 1] ? '  ' : '') + w; } const top = (n) => { while (n.depth > 1) n = n.parent; return n.clause; }; const dfs = L.search(c, STRAT[program].q, 'depth-first', { max: visits, answers: 1e9 }).found.map(top); return { q: STRAT[program].q, lines, oneSided: program === 'two endless branches' && new Set(dfs).size === 1, rows: WAYS.map((w) => ({ w, r: L.search(c, STRAT[program].q, w, { max: visits, answers: 1e9 }) })), all: WAYS.map((w) => L.search(c, STRAT[program].q, w, { max: 120, answers: 1 })) }; },
  draw({ m }) {
    const top = m.lines.length * 15 + 12; let o = m.lines.map((t, i) => V.code(20, 16 + i * 15, t, 'mut', { size: 10.5 })).join('') + `<g transform="translate(0 ${top})">` + V.code(20, 20, '?- ' + m.q + '.', 'b', { size: 13 }) + V.text(520, 20, 'answers', 'mut', { a: 'end' }) + V.text(590, 20, 'first at', 'mut', { a: 'end' }) + V.text(664, 20, 'most kept', 'mut', { a: 'end' });
    m.rows.forEach(({ w, r }, i) => { const y = 38 + i * 44; o += V.text(20, y + 9, w, 'b', { size: 12 }); const seen = new Set(); r.order.forEach((n, j) => { const again = seen.has(n); seen.add(n); const a = !n.goals.length && r.found.includes(n) && !again, W = Math.min(11, 436 / r.order.length); o += V.rect(20 + j * W, y + 15, W - (W > 5 ? 1.5 : .5), 14, a ? 'f-acc' : again ? 'f-fill2' : 'f-ink'); }); const first = m.all[i].firstAt; o += V.text(520, y + 26, r.found.length, r.found.length ? 'b' : 'acc b', { a: 'end', size: 13 }) + V.text(590, y + 26, first ?? '—', '', { a: 'end', size: 13 }) + V.text(664, y + 26, r.peak, '', { a: 'end', size: 13 }); }); return V.svg(228 + top, o + V.text(20, 222, 'Shaded cells are nodes visited again. “Most kept” is the largest number of nodes waiting to be visited.', 'mut', { size: 10.5 }) + '</g>');
  },
  say: ({ m }) => { if (m.oneSided) return 'Depth-first search finds many answers, and every one of them comes from the first clause of `num/1`. It never tries the second. The other three visit both branches.'; const d = m.rows[0].r, f = m.rows.slice(1).filter((x) => x.r.found.length); return d.found.length ? `Depth-first search finds ${d.found.length} answer${d.found.length === 1 ? '' : 's'} here and keeps few nodes. Compare what the others keep.` : f.length ? 'Depth-first search goes down one endless branch and never looks beside it. The other three visit the same tree and find answers.' : 'No strategy has reached an answer yet. Allow more visits.'; },
});
