// Chapter 4's interactives: cuts and their barrier, scopes, negation, errors and the four ports. The engine is Control (lib/04.js).
const CtlSrc = {
  sizes: 'size(N, small) :- N < 10.\nsize(N, medium) :- N >= 10, N < 100.\nsize(N, large) :- N >= 100.\nsizes([], []).\nsizes([N|Ns], [S|Ss]) :- size(N, S), sizes(Ns, Ss).',
  sizesCut: 'size(N, small) :- N < 10, !.\nsize(N, medium) :- N >= 10, N < 100, !.\nsize(N, large) :- N >= 100.\nsizes([], []).\nsizes([N|Ns], [S|Ss]) :- size(N, S), sizes(Ns, Ss).',
  short: 'size(N, small) :- N < 10, !.\nsize(N, medium) :- N < 100, !.\nsize(_, large).',
  arrow: 'size(N, S) :- ( N < 10 -> S = small ; N < 100 -> S = medium ; S = large ).',
  rooms: 'day(mon).\nday(tue).\nfree(mon, r1).\nfree(mon, r2).\nfree(mon, r3).\nfree(tue, r1).\nlarge(r2).\nbook(D, R) :- free(D, R), large(R), !.\nbook(D, R) :- free(D, R).',
  drinks: 'guest(bob).\nguest(ann).\nlikes(ann, milk).\nlikes(bob, milk).\nlikes(bob, tea).\nstock(milk).\nstock(tea).\ndrink(P, D) :- likes(P, D), stock(D), !.\ndrink(_, water).',
  menu: 'menu(X) :- main(X), !.\nmenu(none).\nmain(X) :- dish(X), fresh(X), !.\nmain(soup).\ndish(fish).\ndish(rice).\ndish(pie).\nfresh(rice).',
  graph: 'edge(a, b).\nedge(b, c).\nedge(c, a).\nedge(c, d).\nnode(a).\nnode(b).\nnode(c).\nnode(d).\npath(X, Y) :- edge(X, Y).\npath(X, Y) :- edge(X, Z), path(Z, Y).',
  member: 'member(X, [X|_]).\nmember(X, [_|T]) :- member(X, T).',
  sum: 'sum([], 0).\nsum([X|Xs], S) :- sum(Xs, T), S is X + T.\ntotal(L, S) :- catch(sum(L, S), error(type_error(_, _), _), S = unknown).',
};
// a program as numbered lines; long clauses take several lines. on: the clause to mark
const ctlProgram = (clauses, x, y, { size = 10, chars = 38, on, w = 240, gap = 17 } = {}) => {
  let o = ''; for (const c of clauses) { const lines = V.wrap(c.text, chars), hot = on === c.n; if (hot) o += V.rect(x - 4, y - 12, w, gap * lines.length - 1, 'f-sel'); o += V.text(x + 10, y, c.n, hot ? 'acc b' : 'mut', { a: 'end', size: 10 }) + lines.map((t, j) => V.code(x + 18 + (j ? 12 : 0), y + j * (gap - 2), t, hot ? 'b' : '', { size })).join(''); y += gap * lines.length; }
  return { svg: o, y };
};
// the stack of choice points, drawn from the bottom up, with the heights 0, 1, 2, … at its lines
const ctlStack = (choices, x, base, { w = 170, act, sel = new Set(), gone = new Set(), bar, h = 32 } = {}) => {
  let o = V.line(x, base, x + w, base, 'ink', { sw: 1.4 }) + V.text(x - 6, base + 4, 0, bar === 0 ? 'acc b' : 'mut', { a: 'end', size: 10 });
  choices.forEach((c, i) => { const y = base - (i + 1) * h, s = sel.has(i), g = gone.has(i); o += V.rect(x, y + 2, w, h - 4, g ? 'f-paper acc dash' : s ? 'f-sel acc' : 'f-paper ink', { act: act && act(i), name: `choice point ${c.goal}`, sw: s ? 1.8 : 1 }) + V.code(x + 7, y + 14, V.cut(c.goal, Math.floor((w - 12) / 6.4)), g ? 'mut' : '', { size: 10.5, act: act && act(i) }) + V.text(x + 7, y + 26, c.next ? `next: clause ${c.next}` : 'next: this goal', 'mut', { size: 10, act: act && act(i) }) + V.text(x + w - 6, y + 26, `trail ${c.mark}`, 'mut', { a: 'end', size: 10, act: act && act(i) }) + V.text(x - 6, y + 4, i + 1, bar === i + 1 ? 'acc b' : 'mut', { a: 'end', size: 10 }); });
  if (bar !== undefined) { const y = base - bar * h; o += V.line(x - 2, y, x + w + 10, y, 'acc', { sw: 2.4 }); }
  return o;
};

/* ------------------------------------------------------------------ 4.1 */
const ctlItems = (n) => Array.from({ length: n }, (_, i) => [7, 50, 300][i % 3]);
const ctlHeights = (src, n) => {                      // the height of the stack after every step, up to the answer and up to the end
  const m = new Control.Machine(Control.parseProgram(src), Control.parseQuery(`sizes([${ctlItems(n).join(', ')}], L)`).goals), pts = [[0, 0]]; let at = 0;
  for (;;) { if (!m.goals) { at = m.steps; if (!m.backtrack()) break; continue; } if (!m.step()) break; pts.push([m.steps, m.choices.length]); }
  return { pts: pts.slice(0, at + 1), at, left: pts[at][1], end: m.steps };
};
let ctlRows = null;
Book.sketch('04/settled', {
  title: 'Choice points that nobody needs', kind: 'race', about: 'A list of n numbers is sorted into sizes, with the program as it stands and with a cut behind each test. On the left the height of the choice-point stack after every step, up to the answer.',
  params: { n: { value: 9, min: 1, max: 24, step: 1, label: 'n, numbers in the list' } },
  setup: ({ n }) => ({ a: ctlHeights(CtlSrc.sizes, n), b: ctlHeights(CtlSrc.sizesCut, n), rows: ctlRows ||= Array.from({ length: 24 }, (_, i) => [i + 1, ctlHeights(CtlSrc.sizes, i + 1).left, ctlHeights(CtlSrc.sizesCut, i + 1).left]) }),
  draw({ m, p }) {
    const { a, b } = m, last = Math.max(a.at, b.at), hi = Math.max(3, ...a.pts.map((q) => q[1])), tick = (t) => [0, Math.round(t / 2), t];
    return V.svg(268, V.plot({ x: 48, y: 34, w: 330, h: 120, xmin: 0, xmax: last, ymin: 0, ymax: hi, xticks: tick(last), yticks: tick(hi), xlab: 'steps', ylab: 'choice points', labels: false, series: [{ name: 'as it stands', pts: a.pts, cls: 'ink' }, { name: 'with cuts', pts: b.pts, cls: 'acc' }] })
      + V.plot({ x: 470, y: 34, w: 130, h: 120, xmin: 1, xmax: 24, ymin: 0, ymax: 18, xticks: [1, 12, 24], yticks: [0, 6, 12, 18], xlab: 'n', ylab: 'left at the answer', mark: p.n, series: [{ name: 'no cut', pts: m.rows.map((r) => [r[0], r[1]]), cls: 'ink' }, { name: 'cuts', pts: m.rows.map((r) => [r[0], r[2]]), cls: 'acc' }] })
      + V.text(300, 214, 'steps to the answer', 'mut', { a: 'end' }) + V.text(440, 214, 'choice points left then', 'mut', { a: 'end' }) + V.text(640, 214, 'steps to learn that it was the only one', 'mut', { a: 'end' }) + V.line(24, 221, 650, 221, 'hair')
      + V.text(24, 238, 'as it stands', 'b', { size: 12 }) + V.text(300, 238, a.at, '', { a: 'end', size: 13 }) + V.text(440, 238, a.left, 'b', { a: 'end', size: 13 }) + V.text(640, 238, a.end - a.at, '', { a: 'end', size: 13 })
      + V.text(24, 258, 'with cuts', 'acc b', { size: 12 }) + V.text(300, 258, b.at, '', { a: 'end', size: 13 }) + V.text(440, 258, b.left, 'acc b', { a: 'end', size: 13 }) + V.text(640, 258, b.end - b.at, '', { a: 'end', size: 13 }));
  },
  say: ({ m }) => `Without cuts, ${m.a.left} choice point${m.a.left === 1 ? ' is' : 's are'} left at the answer, and going back through them takes ${m.a.end - m.a.at} more step${m.a.end - m.a.at === 1 ? '' : 's'} that find nothing. With cuts ${m.b.left} is left, from the last goal \`sizes([], …)\`.`,
});

/* ------------------------------------------------------------------ 4.2 */
const CtlCases = {
  'a drink for a guest': { p: CtlSrc.drinks, q: 'guest(P), drink(P, D)', nth: 0, clause: 8 },
  'the menu, first cut': { p: CtlSrc.menu, q: 'menu(X)', nth: 0, clause: 3 },
  'the menu, second cut': { p: CtlSrc.menu, q: 'menu(X)', nth: 1, clause: 1 },
  'cut at the front': { p: 'day(mon).\nday(tue).\nopen(mon) :- !.\nopen(tue).\nopen(sun).\nplan(D) :- day(D), open(D).', q: 'plan(D)', nth: 0, clause: 3 },
  'a path that is good enough': { p: 'edge(a, b).\nedge(a, c).\nedge(b, d).\nedge(c, d).\npath(X, Y) :- edge(X, Y).\npath(X, Y) :- edge(X, Z), path(Z, Y).\ngoal(d).\nfound(Y) :- path(a, Y), goal(Y), !.\nfound(none).', q: 'found(Y)', nth: 0, clause: 8 },
};
const ctlAtCut = (c) => { const r = Control.record(c.p, c.q, { max: 80 }); let n = c.nth; const k = r.frames.findIndex((f, i) => i + 1 < r.frames.length && f.goals.length && f.goals[0].text === '!' && n-- === 0); return { r, f: r.frames[k], after: r.frames[k + 1] }; };
Book.sketch('04/which-go', {
  title: 'Which choice points does the cut remove?', kind: 'puzzle', about: 'The machine has stopped with a cut as its first goal. Select the choice points that the cut will remove, then run it.',
  params: { situation: { value: 'a drink for a guest', options: Object.keys(CtlCases) } },
  setup: ({ situation }) => { const c = CtlCases[situation]; return { ...ctlAtCut(c), c }; }, init: () => ({ pick: [], done: false }),
  draw({ m, s }) {
    const f = m.f, cut = f.goals[0].cut, tall = 6, pr = ctlProgram(m.r.clauses, 20, 40, { on: m.c.clause, chars: 42, w: 300 }), base = Math.max(pr.y, 46 + tall * 32 + 8);
    let o = V.label(20, 20, 'program') + pr.svg + V.label(360, 20, 'goal list'); let x = 360; f.goals.slice(0, 3).forEach((g, i) => { const c = V.chip(x, 44, V.cut(g.text, 20), i ? 'hair' : 'acc', { fill: i ? 'f-paper' : 'f-sel', sw: i ? 1 : 1.8 }); o += c.svg; x += c.w + 6; });
    const right = f.choices.map((_, i) => i >= cut); o += V.label(360, 76, 'choice points, newest on top') + ctlStack(f.choices, 380, base, { w: 230, act: s.done ? undefined : (i) => 'pick:' + i, sel: new Set(s.done ? [] : s.pick), gone: new Set(s.done ? right.flatMap((r, i) => r ? [i] : []) : []), bar: s.done ? cut : undefined });
    if (s.done) f.choices.forEach((c, i) => { const ok = right[i] === s.pick.includes(i), y = base - i * 32 - 12; o += V.text(618, y, ok ? 'right' : right[i] ? 'it goes' : 'it stays', ok ? '' : 'acc b', { size: 11 }); });
    return V.svg(base + 16, o);
  },
  say: ({ m, s }) => { const f = m.f, cut = f.goals[0].cut, n = f.choices.length - cut; if (!s.done) return `The cut stands in clause ${m.c.clause}, the marked one. Which goal was called when that clause was chosen, and which choice points are newer than that call?`; const ok = f.choices.every((_, i) => (i >= cut) === s.pick.includes(i)); return `${ok ? 'Right.' : 'Not quite.'} When the goal for clause ${m.c.clause} was called, the stack had the height ${cut}. ${n === 0 ? 'Nothing is above that, so nothing goes.' : `Everything above that goes (dashed): ${f.choices.slice(cut).map((c) => `\`${c.goal}\``).join(', ')}.`}${cut ? ` The ${cut === 1 ? 'choice point' : `${cut} choice points`} below ${cut === 1 ? 'was' : 'were'} there before the call.` : ''}`; },
  actions: [{ act: 'run', label: 'Run the cut' }, { act: 'again', label: 'Try again' }],
  act(a, { s }) { if (a === 'run') s.done = true; else if (a === 'again') { s.done = false; s.pick = []; } else if (!s.done && a.startsWith('pick:')) { const i = +a.slice(5); s.pick = s.pick.includes(i) ? s.pick.filter((x) => x !== i) : [...s.pick, i]; } },
});

/* ------------------------------------------------------------------ 4.3 */
const CtlRuns = {
  'book a room': { p: CtlSrc.rooms, q: 'day(D), book(D, R)' }, 'the menu, two cuts': { p: CtlSrc.menu, q: 'menu(X)' },
  'sizes with cuts': { p: CtlSrc.sizesCut, q: 'sizes([50, 7], L)' }, 'sizes with arrows': { p: CtlSrc.arrow, q: 'size(50, S)' },
  'no edge to a': { p: CtlSrc.graph, q: 'node(X), \\+ edge(X, a)' }, 'cut inside call/1': { p: CtlSrc.member, q: 'member(X, [1, 2]), call(!)' },
};
Book.sketch('04/machine', {
  title: 'The machine with barriers', kind: 'stepper', about: 'The number at the end of a goal is its barrier. The numbers beside the stack are heights. A cut goes back from the one to the other.',
  params: { program: { value: 'book a room', options: Object.keys(CtlRuns) }, query: { value: '', text: true, label: 'another query for this program (optional)' } },
  setup: ({ program, query }) => { const c = CtlRuns[program]; return Control.record(c.p, query.trim() || c.q, { max: 90, answers: 8 }); },
  steps: (m) => m.frames.length - 1, k0: 6,
  draw({ m, k }) {
    const f = m.frames[k], pr = m.frames[k - 1], prog = ctlProgram(m.clauses, 20, 40, { on: f.clause, chars: 38, w: 250 }), tall = (g) => Math.max(...m.frames.map(g)), gs = Math.min(8, Math.max(3, tall((q) => q.goals.length))), cs = Math.min(6, Math.max(2, tall((q) => q.choices.length))), base = Math.max(prog.y, 34 + gs * 21, 34 + cs * 32 + 4);
    let o = V.label(20, 20, 'program') + prog.svg + V.label(284, 20, 'goals') + V.label(484, 20, 'barrier', 'mut', { a: 'end' }); const isCut = f.goals.length && f.goals[0].text === '!';
    f.goals.slice(0, 8).forEach((g, i) => { const y = 28 + i * 21, hot = i === 0; o += V.rect(284, y, 176, 18, `f-paper ${hot ? 'ink' : 'hair'}`, { sw: hot ? 1.6 : 1 }) + V.code(290, y + 13, V.cut(g.text, 26), hot ? 'b' : '', { size: 10.5 }) + V.text(480, y + 13, g.cut, hot && isCut ? 'acc b' : 'mut', { a: 'end', size: 11 }); }); if (f.goals.length > 8) o += V.text(284, 28 + 8 * 21 + 10, `and ${f.goals.length - 8} more`, 'mut');
    if (!f.goals.length) o += V.text(284, 42, f.event === 'uncaught' ? 'the run has ended' : f.event === 'end' ? 'empty' : 'empty: an answer', 'acc b', { size: 12 });
    o += V.label(512, 20, 'choice points') + ctlStack(f.choices.slice(-6), 512, base, { w: 154, bar: isCut ? f.goals[0].cut : undefined });
    let tx = 20, ty = base + 44; o += V.line(16, base + 12, 668, base + 12, 'hair') + V.label(20, base + 27, 'trail, oldest first'); const old = pr ? pr.trail.length : 0; f.trail.forEach((v, i) => { const t = `${v.name} → ${V.cut(v.value, 20)}`, w = V.cw(t, 10.5) + 12; if (tx + w > 664) { tx = 20; ty += 24; } if (ty < base + 100) o += V.chip(tx, ty, t, i >= old ? 'acc' : 'hair', { size: 10.5 }).svg; tx += w + 7; }); if (!f.trail.length) o += V.text(20, ty, 'empty', 'mut');
    const rows = (q) => { let x = 20, r = 1; for (const v of q.trail) { const w = V.cw(`${v.name} → ${V.cut(v.value, 20)}`, 10.5) + 12; if (x + w > 664) { x = 20; r++; } x += w + 7; } return Math.min(3, r); }, y = base + 44 + tall(rows) * 24; return V.svg(y + 10, o + V.label(20, y, 'the query now reads') + V.code(170, y, V.cut(f.query.map((q) => q[0] === q[1] ? `${q[0]} still open` : `${q[0]} = ${q[1]}`).join(',  ') || 'no variables', 66), 'b', { size: 12 }));
  },
  say: ({ m, k }) => m.frames[k].text + (k === m.frames.length - 1 && m.why === 'limit' ? ' The recording stops here.' : ''),
});

/* ------------------------------------------------------------------ 4.4 */
const CtlColour = {
  'sizes, every test written out': { p: CtlSrc.sizesCut.split('\n').slice(0, 3).join('\n'), q: 'size(50, S)' },
  'the first number above 4': { p: 'pick([X|_], X) :- X > 4, !.\npick([_|T], X) :- pick(T, X).', q: 'pick([3, 8, 6], X)' },
  'joining lists': { p: 'append([], L, L) :- !.\nappend([H|T], L, [H|R]) :- append(T, L, R).', q: 'append([1, 2], [3], Z)' },
  'splitting a list': { p: 'append([], L, L) :- !.\nappend([H|T], L, [H|R]) :- append(T, L, R).', q: 'append(X, Y, [1, 2])' },
  'is it a member?': { p: 'member(X, [X|_]) :- !.\nmember(X, [_|T]) :- member(X, T).', q: 'member(b, [a, b, c])' },
  'all members': { p: 'member(X, [X|_]) :- !.\nmember(X, [_|T]) :- member(X, T).', q: 'member(X, [a, b, c])' },
  'sizes, tests left out': { p: CtlSrc.short, q: 'size(7, S)' },
};
const ctlSame = (a, b) => [...new Set(a)].sort().join('|') === [...new Set(b)].sort().join('|');
Book.sketch('04/colours', {
  title: 'Does this cut change the answers?', kind: 'drill', paper: { answer: 'shown' }, about: 'A program, a query. Would the query have the same answers if every cut were taken out? An answer that comes twice counts once. Decide, then look at both runs.',
  params: { problem: { value: 'the first number above 4', options: Object.keys(CtlColour) }, answer: { value: 'hidden', options: ['hidden', 'shown'] } },
  setup: ({ problem }) => { const c = CtlColour[problem], cl = Control.parseProgram(c.p), a = Control.solve(cl, c.q, { max: 2000 }), b = Control.solve(Control.withoutCuts(cl), c.q, { max: 2000 }); return { c, cl, a, b, same: ctlSame(a.answers, b.answers) }; },
  init: () => ({ guess: null }),
  draw({ m, p, s }) {
    const open = s.guess !== null || p.answer === 'shown', pr = ctlProgram(m.cl, 20, 40, { size: 11.5, chars: 56, w: 500, gap: 19 }); let o = V.label(20, 20, 'program') + pr.svg + V.code(20, pr.y + 14, '?- ' + m.c.q + '.', 'b', { size: 13 });
    const y = 138, col = (x, t, r) => V.label(x, y, t) + (open ? (r.answers.length ? r.answers.slice(0, 4).map((a, i) => V.code(x, y + 21 + i * 18, V.cut(a, 40), 'b', { size: 12 })).join('') : V.text(x, y + 21, 'no answer', 'b', { size: 12 })) + V.text(x, y + 98, `${r.steps} steps in all`, 'mut') : V.text(x, y + 21, '?', 'mut', { size: 16 }));
    return V.svg(y + 108, o + V.line(20, y - 16, 660, y - 16, 'hair') + col(20, 'answers with the cuts', m.a) + col(350, 'answers without them', m.b));
  },
  say: ({ m, s, p }) => { if (s.guess === null && p.answer === 'hidden') return 'Look at what the cut throws away when it is reached: the later clauses, and the choices of the goals before it. Could any of that have led to another answer?'; const v = m.same ? `The answers are the same. For this query the cut only saves ${m.b.steps > m.a.steps ? 'work' : 'choice points'}.` : `The cut has changed the answers: without it there ${m.b.answers.length - m.a.answers.length === 1 ? 'is one more' : `are ${m.b.answers.length - m.a.answers.length} more`}.`; return s.guess === null ? v : `${(s.guess === 'same') === m.same ? 'Right.' : 'No.'} ${v}`; },
  actions: [{ act: 'same', label: 'The same answers' }, { act: 'other', label: 'Different answers' }],
  act(a, { s }) { s.guess = a; },
});

/* ------------------------------------------------------------------ 4.6 */
const CtlClauses = ['p(X) :- q(X), ( r(X), ! -> s(X) ; t(X) ), !, u(X)', 'p(X) :- q(X), call((r(X), !)), s(X)', 'p(X) :- ( q(X), ! ; r(X) ), s(X)', 'p(X) :- q(X), ( r(X) -> !, s(X) ; t(X) )', 'p(X) :- q(X), \\+ ( r(X, Y), !, s(Y) ), t(X)', 'p(X) :- q(X), once(( r(X) ; s(X), ! )), t(X)'];
const ctlTree = (body) => {                           // conjunctions as nodes with any number of children, each node with its path in the term
  const conv = (t, path) => { t = L.deref(t); const k = L.keyOf(t); if (k === ',/2') { const kids = []; let r = t, p = path; while (L.keyOf(r) === ',/2') { kids.push(conv(r.args[0], [...p, 0])); p = [...p, 1]; r = L.deref(r.args[1]); } kids.push(conv(r, p)); return { path, name: ', and', kids }; } if (k === ';/2') return { path, name: '; or', kids: [conv(t.args[0], [...path, 0]), conv(t.args[1], [...path, 1])] }; if (k === '->/2') return { path, name: '-> then', kids: [conv(t.args[0], [...path, 0]), conv(t.args[1], [...path, 1])] }; if (['\\+/1', 'once/1', 'call/1'].includes(k)) return { path, name: t.name, kids: [conv(t.args[0], [...path, 0])] }; if (k === 'catch/3') return { path, name: 'catch', kids: [conv(t.args[0], [...path, 0])] }; return { path, name: Control.write(t, 999), leaf: t, kids: [] }; };
  return conv(body, []);
};
const ctlUnder = (p, q) => q.length >= p.length && p.every((x, i) => x === q[i]);
// what a cut drops, read off the clause: goals before it in its scope, right sides of `or` around it, and the other clauses
const ctlDropped = (tree, cut) => { const out = []; const walk = (n) => { if (!ctlUnder(n.path, cut.path) || !n.kids.length) return; const i = n.kids.findIndex((k) => ctlUnder(k.path, cut.path)); if (i < 0) return; const inside = ctlUnder(cut.by.path, n.path) && (n.path.length > cut.by.path.length || cut.by.what === 'clause' || ctlUnder(cut.by.path, n.path)); if (inside && n.name === ', and') out.push(...n.kids.slice(0, i)); if (inside && n.name === '; or' && i === 0 && n.kids[0].name !== '-> then') out.push(n.kids[1]); walk(n.kids[i]); }; walk(tree); return out; };
Book.sketch('04/scope', {
  title: 'How far does this cut reach?', kind: 'map', about: 'The body of a clause as a tree. Select a cut: the red line leads to the place where its barrier was set, and the goals whose choice points it removes are shaded.',
  params: { clause: { value: CtlClauses[0], options: CtlClauses }, own: { value: '', text: true, label: 'your own clause (optional)' } },
  setup: ({ clause, own }) => { const cl = Control.parseProgram((own.trim() || clause).replace(/\.?\s*$/, '.')); if (cl.length !== 1 || !cl[0].body.length) throw new Error('Write one clause with a body, for example p(X) :- q(X), !, r(X).'); const b = cl[0].body, body = b.reduceRight((r, g) => L.cmp(',', g, r)), cuts = Control.scopes(body); if (!cuts.length) throw new Error('This clause has no cut. Add one.'); if (b.length > 8 || cuts.length > 6) throw new Error('That is too large for the drawing: at most 8 goals and 6 cuts.'); return { c: cl[0], tree: ctlTree(body), cuts }; },
  init: () => ({ sel: 0 }),
  draw({ m, s }) {
    const cut = m.cuts[Math.min(s.sel, m.cuts.length - 1)], root = { name: V.cut(L.show(m.c.head), 24), path: [], head: true, kids: [m.tree] }, lay = V.layout(root, { width: (d) => V.cw(d.name, 11.5) + 16, gapX: 12, gapY: 44, x: 20, y: 58 }), w = Math.max(680, lay.width + 180), dropped = ctlDropped(m.tree, cut), shaded = (d) => !d.head && dropped.some((q) => ctlUnder(q.path, d.path)), whole = cut.by.what === 'clause';
    const isBar = (d) => whole ? d.head : !d.head && d.path.join() === cut.by.path.join(), chain = (d) => !d.head && ctlUnder(d.path, cut.path) && ctlUnder(cut.by.path, d.path); let o = V.code(20, 24, V.cut(m.c.text, 88), 'b', { size: 12 });
    for (const q of lay.nodes) if (q.parent) { const hot = chain(q.d) && (whole || !isBar(q.d)); o += V.line(q.parent.x, q.parent.y + 7, q.x, q.y - 13, hot ? 'acc' : 'mut', { sw: hot ? 2 : 1 }); }
    for (const q of lay.nodes) { const d = q.d, i = m.cuts.findIndex((c) => !d.head && d.leaf && c.path.join() === d.path.join()), me = i >= 0 && m.cuts[i] === cut; o += V.rect(q.x - q.w / 2, q.y - 13, q.w, 20, me ? 'f-sel acc' : `${shaded(d) ? 'f-fill2' : 'f-paper'} ${isBar(d) ? 'acc' : d.leaf || d.head ? 'ink' : 'hair'}`, { sw: me || isBar(d) ? 2 : 1, act: i >= 0 ? 'cut:' + i : undefined, name: i >= 0 ? `cut ${i + 1}` : undefined }) + V.code(q.x, q.y + 1, d.name, (i >= 0 || d.head ? 'b' : '') + (me ? ' acc' : ''), { a: 'middle', size: 11.5, act: i >= 0 ? 'cut:' + i : undefined }); }
    const rx = lay.root.x + lay.root.w / 2 + 14, oc = `other clauses for ${L.keyOf(m.c.head)}`, ow = V.cw(oc, 10.5) + 12; o += V.rect(rx, 45, ow, 20, `${whole ? 'f-fill2' : 'f-paper'} hair`) + V.code(rx + 6, 59, oc, whole ? '' : 'mut', { size: 10.5 });
    return V.svg(58 + Math.max(4, lay.depth) * 44 + 26, o, Math.max(w, rx + ow + 10));
  },
  say: ({ m, s }) => { const cut = m.cuts[Math.min(s.sel, m.cuts.length - 1)], k = L.keyOf(m.c.head), d = ctlDropped(m.tree, cut).length; return cut.by.what === 'clause' ? `This cut belongs to the clause. It goes back to the call of \`${k}\`: no other clause for that goal will be tried${d ? ', and the shaded goals will not be asked for another answer' : ''}.` : `This cut is local to ${cut.by.what === 'condition' ? 'the condition' : `the argument of \`${cut.by.what}\``}. ${d ? 'It removes the choices of the shaded goals and nothing else.' : 'Nothing inside comes before it, so it removes nothing.'} The other clauses for \`${k}\` stay.`; },
  act(a, { s }) { if (a.startsWith('cut:')) s.sel = +a.slice(4); },
});

/* ------------------------------------------------------------------ 4.8 */
const CtlNot = ['node(X), \\+ edge(X, a)', '\\+ edge(X, a), node(X)', 'node(X), \\+ edge(X, _)', '\\+ edge(X, _), node(X)', '\\+ \\+ edge(X, a), node(X)', 'node(X), \\+ ( edge(X, Y), edge(Y, a) )'];
const ctlOne = (r) => r.answers.map((a) => (a.match(/X = (\w+)/) || [, '?'])[1]);
const ctlByHand = (q) => [...'abcd'].filter((v) => Control.solve(CtlSrc.graph, q.replace(/\bX\b/g, v), { answers: 1, max: 3000 }).answers.length);   // the query with X already given
Book.sketch('04/unbound', {
  title: 'Ask for each node, or ask once', kind: 'comparison', paper: { machine: true }, about: 'The first row puts each node in the place of X and runs the query four times. The second row runs the query once, as it is written.',
  params: { query: { value: CtlNot[1], options: CtlNot }, machine: { value: false, label: 'show the run of the query as written' } },
  setup: ({ query }) => { const r = Control.solve(CtlSrc.graph, query, { max: 3000 }); return { hand: ctlByHand(query), run: ctlOne(r) }; },
  draw({ m, p }) {
    let o = V.graph('abcd', ['ab', 'bc', 'ca', 'cd'], { cx: 82, cy: 96, r: 52 }) + V.code(190, 28, '?- ' + p.query + '.', 'b', { size: 13 }); const row = (y, t, set, open) => V.text(190, y + 18, t, '', { size: 12 }) + [...'abcd'].map((c, i) => { const on = open && set.includes(c), bad = open && set !== m.hand && on !== m.hand.includes(c), x = 420 + i * 56; return V.rect(x, y, 46, 28, on ? `f-ink ${bad ? 'acc' : 'ink'}` : `f-paper ${bad ? 'acc' : 'hair'}`, { sw: bad ? 3 : 1 }) + V.text(x + 23, y + 18, open ? c : '?', on ? 'f-paper b' : 'mut', { a: 'middle', size: 13 }); }).join('');
    return V.svg(182, o + V.label(420, 58, 'answers for X') + row(66, 'each node given in turn', m.hand, true) + row(112, 'the query as written', m.run, p.machine) + V.text(190, 168, 'Filled: an answer. Red border: the two rows disagree.', 'mut'));
  },
  say: ({ m, p }) => { if (!p.machine) return 'Before you look: when the machine reaches `\\+`, does X have a value? If not, which question does it answer?'; const lost = m.hand.filter((c) => !m.run.includes(c)), extra = m.run.filter((c) => !m.hand.includes(c)); return !lost.length && !extra.length ? 'Both rows agree. When the negated goal was reached, X had a value.' : `${lost.length ? `Lost: ${lost.join(', ')}. ` : ''}${extra.length ? `Wrongly reported: ${extra.join(', ')}. ` : ''}The negated goal was reached while X was unbound, so the machine asked whether there is any X at all.`; },
});

/* ------------------------------------------------------------------ 4.9 */
const CtlThrow = {
  'one catch': { p: CtlSrc.member, q: 'catch((member(X, [1, 2, 3]), X > 1, throw(big(X))), big(Y), true)' },
  'two catches, one catcher fits': { p: CtlSrc.member, q: 'catch(catch((member(X, [1, 2]), throw(big(X))), small(_), X = 0), big(Y), true)' },
  'a catch that has finished': { p: CtlSrc.member, q: 'catch((catch(member(X, [1, 2]), _, true), throw(late(X))), late(Y), true)' },
  'an error deep in a sum': { p: CtlSrc.sum, q: 'total([3, abc, 4], S)' },
  'no catcher fits': { p: CtlSrc.sum, q: 'total([3, N, 4], S)' },
};
Book.sketch('04/unwind', {
  title: 'Where does the ball land?', kind: 'prediction', paper: { result: 'shown' }, about: 'The first goal is about to raise a ball. Select the frame that will take it, or “no frame”. Goals above that frame are never run.',
  params: { program: { value: 'two catches, one catcher fits', options: Object.keys(CtlThrow) }, result: { value: 'hidden', options: ['hidden', 'shown'] } },
  setup: ({ program }) => { const r = Control.record(CtlThrow[program].p, CtlThrow[program].q, { max: 80, answers: 1 }), k = r.frames.findIndex((f) => f.event === 'caught' || f.event === 'uncaught'), f = r.frames[k - 1], a = r.frames[k]; return { q: CtlThrow[program].q, f, a, ball: a.text.match(/raises `([^`]+)`/)[1], land: a.event === 'uncaught' ? -1 : a.landed }; },
  init: () => ({ guess: null }),
  draw({ m, p, s }) {
    const f = m.f, open = s.guess !== null || p.result === 'shown', H = 26; let o = V.label(20, 20, 'query') + V.code(20, 38, V.cut(m.q, 92), 'b', { size: 11 }) + V.label(20, 66, 'the ball') + V.code(84, 66, V.cut(m.ball, 70), 'acc b', { size: 12 }) + V.label(20, 94, 'goal list');
    f.goals.forEach((g, i) => { const y = 102 + i * H, fr = g.frame, hit = open && m.land === i, skip = open && (m.land < 0 || i < m.land), my = s.guess === i; o += V.rect(20, y, 360, 21, fr ? `${hit ? 'f-sel acc' : 'f-paper ink'}` : 'f-paper hair', { sw: hit ? 2 : fr ? 1.6 : 1, act: fr && !open ? 'land:' + i : undefined, name: fr ? 'frame of a catch' : undefined }) + (fr ? V.text(28, y + 14, 'frame', 'b', { size: 10.5, act: !open ? 'land:' + i : undefined }) + V.code(66, y + 14, V.cut(`fits ${fr.catcher}`, 46), '', { size: 10.5, act: !open ? 'land:' + i : undefined }) : V.code(28, y + 14, V.cut(g.text, 52), skip || (open && i === 0) ? 'mut' : '', { size: 10.5 })); if (skip) o += V.line(20, y + 10, 380, y + 10, 'acc'); if (my && !hit) o += V.text(386, y + 14, 'your guess', 'mut', { size: 10 }); });
    const n = f.goals.length, y = 102 + n * H; o += V.rect(20, y + 4, 360, 21, `${open && m.land < 0 ? 'f-sel acc' : 'f-paper hair'}`, { sw: open && m.land < 0 ? 2 : 1, act: !open ? 'land:-1' : undefined, name: 'no frame' }) + V.text(28, y + 18, 'no frame: the run ends with an error', open && m.land < 0 ? 'b' : 'mut', { size: 10.5, act: !open ? 'land:-1' : undefined });
    const st = open && m.land >= 0 ? f.goals[m.land].cut : open ? 0 : undefined, base = Math.max(y + 24, 110 + Math.max(3, f.choices.length) * 32); o += V.label(460, 94, 'choice points') + ctlStack(f.choices, 470, base, { w: 180, bar: st, gone: new Set(f.choices.map((_, i) => i).filter((i) => open && i >= st)) });
    return V.svg(base + 42, o + V.label(20, base + 30, 'next goal') + V.code(92, base + 30, V.cut(!open ? '?' : m.land < 0 ? 'none' : m.a.goals[0].text, 34), 'b', { size: 11.5 }) + V.label(330, base + 30, 'the query then reads') + V.code(470, base + 30, V.cut(!open ? '?' : m.land < 0 ? 'the run has ended' : m.a.query.filter((q) => q[0] !== q[1]).map((q) => q.join(' = ')).join(', ') || 'all still open', 26), 'b', { size: 11.5 }));
  },
  say: ({ m, s, p }) => { if (s.guess === null && p.result === 'hidden') return 'Go down the goal list from the top. Ordinary goals are skipped. The first frame whose catcher unifies with the ball takes it.'; const t = m.land < 0 ? 'No frame has a catcher that fits, so the ball leaves the machine.' : `The machine takes the ${m.f.goals.slice(0, m.land).some((g) => g.frame) ? 'first frame that fits, not the nearest one' : 'nearest frame'}, cuts the stack back to the height ${m.f.goals[m.land].cut} and the trail to the length ${m.f.goals[m.land].frame.mark}, and runs the recovery goal \`${m.f.goals[m.land].frame.recovery}\`.`; return s.guess === null ? t : `${s.guess === m.land ? 'Right.' : 'No.'} ${t}`; },
  act(a, { s }) { if (a.startsWith('land:') && s.guess === null) s.guess = +a.slice(5); if (a === 'again') s.guess = null; },
  actions: [{ act: 'again', label: 'Guess again' }],
});

/* ------------------------------------------------------------------ 4.10 */
const CtlPorts = {
  'book a room': { p: CtlSrc.rooms, q: 'day(D), book(D, R)' }, 'book a room, without the cut': { p: Control.withoutCuts(Control.parseProgram(CtlSrc.rooms)).map((c) => c.text.replace(', true.', '.')).join('\n'), q: 'book(mon, R)' },
  'two tests': { p: 'p(X) :- q(X), r(X).\nq(1).\nq(2).\nq(3).\nr(2).\nr(3).', q: 'p(X)' }, 'no edge to a': { p: CtlSrc.graph, q: 'node(X), \\+ edge(X, a)' },
  'paths from b': { p: CtlSrc.graph, q: 'path(b, Q)', answers: 3 }, 'a sum with an error': { p: CtlSrc.sum, q: 'total([3, abc], S)' },
};
const ctlEvents = (name) => { const c = CtlPorts[name]; return Control.trace(c.p, c.q, { answers: c.answers || 20, max: 64 }); };
const CtlPortNames = ['call', 'exit', 'redo', 'fail'];
const ctlWhy = (t, i) => { const e = t.events[i], b = t.events[i - 1]; switch (e.port) { case 'call': return b.port === 'fail' || b.port === 'redo' ? `the newest choice point keeps another clause for a goal around it, and the body of that clause begins with \`${e.goal}\`` : b.port === 'call' ? `the body of the clause for \`${b.goal}\` begins with it` : 'it is the next goal in the goal list'; case 'exit': return b.port === 'fail' && e.goal.startsWith('\\+') ? 'the search inside has ended without a proof, and that is success for \\+' : b.port === 'fail' ? 'the newest choice point offered another way, and nothing is left to do there' : b.port === 'call' || b.port === 'redo' ? 'a fact or a built-in has proved it, so nothing is left to do inside' : 'its last body goal has just been proved'; case 'fail': return b.port === 'call' ? 'no clause that is left matches it' : b.port === 'exit' ? 'the goal inside was proved, and this one fails for that very reason' : 'no choice point is left inside it'; case 'redo': return b.answer ? 'another answer is wanted, and the newest choice point lies inside this goal' : b.port === 'redo' ? 'the choice point lies further inside, in this goal' : 'the newest choice point lies inside this goal, which had been left through exit'; default: return 'an error passes through it'; } };
Book.sketch('04/ports', {
  title: 'Which port comes next?', kind: 'prediction', about: 'The trace so far is on the left. On the right is the state of the machine at its last line. Say through which port control passes next.',
  params: { program: { value: 'two tests', options: ['two tests', 'no edge to a', 'paths from b', 'book a room, without the cut', 'book a room'] } },
  setup: ({ program }) => ({ t: ctlEvents(program), cl: Control.parseProgram(CtlPorts[program].p), q: CtlPorts[program].q }), init: () => ({ k: 3, right: 0, tries: 0, msg: '' }),
  draw({ m, s }) {
    const ev = m.t.events, from = Math.max(0, s.k - 11), rows = 12, e = ev[s.k - 1]; let o = V.label(20, 20, 'trace of') + V.code(78, 20, '?- ' + m.q + '.', 'b', { size: 11 }); if (from) o += V.text(20, 40, `… ${from} earlier line${from === 1 ? '' : 's'}`, 'mut', { size: 10 });
    ev.slice(from, s.k).forEach((x, i) => { const y = 58 + i * 19, hot = from + i === s.k - 1; if (hot) o += V.rect(16, y - 13, 352, 18, 'f-sel'); o += V.text(34, y, x.box, 'mut', { a: 'end', size: 10 }) + V.text(44, y, x.port, hot ? 'acc b' : 'b', { size: 11.5 }) + V.code(80 + x.depth * 14, y, V.cut(x.goal, 36 - x.depth * 2), hot ? 'b' : '', { size: 11 }); if (x.answer) o += V.text(362, y, 'answer', 'acc', { a: 'end', size: 10.5 }); });
    const done = s.k >= ev.length; o += V.text(44, 58 + (s.k - from) * 19, done ? (m.t.why === 'finished' ? 'end of the search' : 'the trace stops here') : '?', done ? 'b' : 'acc b', { size: 12 });
    const pr = ctlProgram(m.cl.filter((c) => c.body.length || m.cl.length < 12), 396, 40, { chars: 38, w: 270, gap: 15 }), base = Math.max(pr.y + 24 + 4 * 32, 58 + rows * 19); o += V.label(396, 20, 'program') + pr.svg + V.label(396, base - 4 * 32 - 8, 'choice points') + ctlStack(e.choices.slice(-4).map((c) => ({ ...c, mark: '' })), 412, base, { w: 220 }).replace(/>trail </g, '><');
    return V.svg(base + 14, o);
  },
  say: ({ m, s }) => { const ev = m.t.events; if (s.k >= ev.length) return `${s.msg} ${s.tries ? `You named ${s.right} of ${s.tries} ports at the first try.` : ''} ${m.t.why === 'finished' ? 'No choice point is left, so there are no more answers.' : ''}`.trim(); const e = ev[s.k - 1]; return `${s.msg ? s.msg + ' ' : ''}${e.answer ? `This is the answer \`${e.answer}\`, and another one is wanted. ` : ''}What is next after \`${e.port} ${e.goal}\`?`; },
  actions: [...CtlPortNames.map((p) => ({ act: p, label: p })), { act: 'reset', label: 'From the start' }],
  act(a, { m, s }) {
    if (a === 'reset') { s.k = 1; s.right = s.tries = 0; s.msg = ''; s.miss = false; return; } const e = m.t.events[s.k]; if (!e || !CtlPortNames.includes(a)) return;
    if (a === e.port) { if (!s.miss) s.right++; s.tries++; s.miss = false; s.msg = `Yes: \`${e.port} ${e.goal}\`, because ${ctlWhy(m.t, s.k)}.`; s.k++; }
    else { s.miss = true; s.msg = `Not ${a}. ${e.port === 'fail' || e.port === 'redo' ? 'Look at the newest choice point: which goal does it belong to, and are we inside that goal now?' : 'Look at the program: what does the clause that is being used ask for now?'}`; }
  },
});

Book.sketch('04/boxes', {
  title: 'A whole run as boxes', kind: 'timeline', about: 'Each row is one goal. A bar begins at call or redo and ends at exit or fail. Select a row to read its passages.',
  params: { program: { value: 'book a room', options: Object.keys(CtlPorts) }, cut: { value: true, label: 'keep the cuts' } },
  setup: ({ program, cut }) => { const c = CtlPorts[program], cl = Control.parseProgram(c.p), t = Control.trace(cut ? cl : Control.withoutCuts(cl), c.q, { answers: c.answers || 20, max: 60 }), rows = []; t.events.forEach((e, i) => { const r = rows[e.box - 1] ||= { box: e.box, goal: e.goal, depth: e.depth, bars: [], ev: [] }; r.ev.push([e.port, i]); if (e.port === 'call' || e.port === 'redo') r.bars.push({ a: i, how: e.port }); else Object.assign(r.bars[r.bars.length - 1], { b: i, out: e.port }); }); return { t, rows, q: c.q, cuts: Control.countCuts(cl) }; },
  init: () => ({ sel: 0 }),
  draw({ m, s }) {
    const n = m.t.events.length, x0 = 226, W = Math.min(26, 440 / n), X = (i) => x0 + i * W, rows = m.rows.slice(0, 18), H = 21; let o = V.code(20, 22, '?- ' + m.q + '.', 'b', { size: 12 });
    m.t.events.forEach((e, i) => { if (e.answer) o += V.line(X(i) + W, 34, X(i) + W, 44 + rows.length * H, 'acc', { sw: 1.4 }) + V.text(X(i) + W, 31, 'answer', 'acc', { a: i > n - 3 ? 'end' : 'middle', size: 10 }); });
    rows.forEach((r, j) => { const y = 44 + j * H, on = s.sel === j; o += V.rect(14, y - 1, x0 - 20, H - 2, on ? 'f-sel' : 'f-paper', { act: 'row:' + j, name: r.goal, sw: 0 }) + V.code(20 + r.depth * 10, y + 13, V.cut(r.goal, 30 - r.depth * 2), on ? 'b' : '', { size: 10.5, act: 'row:' + j }) + V.line(x0, y + H - 2, x0 + n * W, y + H - 2, 'hair'); r.bars.forEach((b) => { const end = b.b ?? n - 1, bad = b.out === 'fail' || b.out === 'exception'; o += V.rect(X(b.a) + 1, y + 3, (end - b.a + 1) * W - 2, H - 9, `${bad ? 'f-fill2 hair' : 'f-ink ink'}`, { act: 'row:' + j }) + (b.how === 'redo' ? V.line(X(b.a) + 2, y, X(b.a) + 2, y + H - 4, 'acc', { sw: 3 }) : ''); }); });
    return V.svg(44 + Math.max(9, rows.length) * H + 24, o + V.text(20, 44 + rows.length * H + 16, `Filled: ends with exit. Shaded: ends with fail or an error. Red edge: begins with redo.${m.rows.length > 18 ? ` ${m.rows.length - 18} more goals are not drawn.` : ''}`, 'mut', { size: 10.5 }));
  },
  say: ({ m, s, p }) => { const r = m.rows[Math.min(s.sel, m.rows.length - 1)], redos = m.t.events.filter((e) => e.port === 'redo').length, dead = m.rows.filter((q) => q.bars.length === 1 && q.bars[0].out === 'exit').length; return `\`${r.goal}\`: ${r.ev.map((e) => e[0]).join(', ')}. In the whole run there are ${m.t.events.length} passages, ${redos} of them redo, and ${dead} of ${m.rows.length} goals are left through exit and never entered again.${m.cuts && !p.cut ? ' The cuts are taken out.' : ''}${m.t.why === 'limit' ? ' The recording stops before the end of the search.' : ''}`; },
  act(a, { s }) { if (a.startsWith('row:')) s.sel = +a.slice(4); },
});
