// figs/09.js: the static figures and printed traces of Chapter 9, from recorded runs of the machine with and without switches.
const P9 = {
  outfit: ['shirt(red).\nshirt(blue).\ntrousers(blue).\ntrousers(black).\nfits(red, black).\nfits(blue, black).\noutfit(S, T) :- shirt(S), trousers(T), fits(S, T).', 'outfit(S, T)'],
  sizes: ['size(N, small)  :- N < 10.\nsize(N, medium) :- N >= 10, N < 100.\nsize(N, large)  :- N >= 100.\nsizes([], []).\nsizes([N|Ns], [S|Ss]) :- size(N, S), sizes(Ns, Ss).', 'sizes([7, 50, 300], L)'],
  append: ['append([], L, L).\nappend([H|T], L, [H|R]) :- append(T, L, R).', 'append([1, 2, 3], [4], Z)'],
  fare: ['fare(child, 0).\nfare(group(N), P) :- P is 25 * N.\nfare(X, 30) :- card(X).\nfare(adult, 40).\nfare(group(_), 200).\ncard(adult).\ncard(ann).', 'fare(child, P)'],
  train: ['train(oslo, bergen, mon).\ntrain(oslo, bergen, fri).\ntrain(oslo, trondheim, mon).\ntrain(bergen, oslo, mon).\ntrain(bergen, voss, fri).\ntrain(voss, oslo, mon).\ntrain(voss, bergen, fri).', 'train(oslo, bergen, fri)'],
  noun: ['noun([cat|S], S).\nnoun([dog|S], S).\nnoun([bird|S], S).', 'noun([dog, sees], R)'],
  greet: [':- dynamic(greet/1).\ngreet(X) :- retract((greet(_) :- _)), assertz(greet(again)), X = first.', 'greet(X)'],
  raise: [':- dynamic(price/2).\nprice(tea, 3).\nprice(cake, 4).\nraise :- retract(price(X, P)), Q is P + 1, assertz(price(X, Q)), fail.\nraise.', 'raise'],
};
const RUN9 = new Map(), run = (k, o = {}) => { const key = k + JSON.stringify(o); if (!RUN9.has(key)) RUN9.set(key, Index.trace(...P9[k], o)); return RUN9.get(key); };
const list = (l) => l.length ? l.join(' ') : 'none', pad = (rows, gap = 3) => { const w = rows[0].map((_, i) => Math.max(...rows.map((r) => String(r[i] ?? '').length)) + gap); return rows.map((r) => r.map((c, i) => String(c ?? '').padEnd(w[i])).join('').trimEnd()).join('\n'); };
const useless = (g) => g.saved && g.fit.length < 2;
const goalTable = (t, first) => pad([['goal', first ? 'clauses left' : 'clauses', 'heads that fit', 'choice point'], ...t.goals.map((g) => [g.text, list(first ? g.left : g.all), list(g.fit), g.saved ? (useless(g) ? 'saved for nothing' : 'saved') : 'none'])]);
module.exports = {
  ixData: () => ({ P9, run, useless }),
  ixGoals: () => goalTable(run('outfit', { index: 'none' })),
  ixGoalsSwitch: () => goalTable(run('outfit', { index: 'first' }), true),
  /* split by hand, clause after clause */
  ixSplit: () => {
    const cl = Index.load(P9.fare[0]).clauses.slice(0, 5), rows = [['clause', 'its key', 'the table afterwards', 'every other key']]; cl.forEach((c, i) => { const { table, rest } = Index.split(cl.slice(0, i + 1), [1]), k = Index.headKey(c, [1]); rows.push([c.n, k === null ? 'a variable' : Index.showKey(k), [...table].map(([q, l]) => `${Index.showKey(q)}: ${list(l.map((x) => x.n))}`).join(',  '), list(rest.map((x) => x.n))]); }); return pad(rows);
  },
  ixAppend: () => Index.listing(Index.load(...P9.append, { index: 'first' }).machine.program, ['append/3']),
  /* the run of Figure 3.3 again: open choice points before every head attempt, needed ones and useless ones */
  ixRun: () => {
    const strip = (t, y, title) => {
      const rows = t.events.filter((e) => e.type === 'try' || e.type === 'answer'), W = 34, X = (i) => 74 + i * W, H = 48, unit = H / 3; let o = V.label(20, y - 8, title) + V.line(X(0) - 17, y + 14 + H, X(14) + 17, y + 14 + H, 'ink'), i = 0;
      for (const e of rows) { if (e.type === 'answer') { o += V.path(`M${X(i - 1) + 17},${y + 24} l-4,-8 h8 z`, 'f-acc'); continue; } const s = e.stack.map((q) => useless(t.goals[q.goal])); s.forEach((bad, k) => { o += V.rect(X(i) - 12, y + 14 + H - (k + 1) * unit + 1, 24, unit - 2, bad ? 'f-acc' : 'f-fill2 ink'); }); o += V.text(X(i), y + 28 + H, e.clause, e.ok ? 'b' : 'mut', { a: 'middle', size: 10.5 }); i++; } return o + V.text(20, y + 28 + H, 'clause', 'mut', { size: 10.5 });
    };
    const a = run('outfit', { index: 'none' }), b = run('outfit', { index: 'first' }); return V.svg(228, strip(a, 24, 'without a switch: 15 head attempts, 7 choice points') + strip(b, 146, 'with a switch on the first argument: 11 head attempts, 3 choice points'));
  },
  /* the switches that one call has made */
  ixTree: () => {
    const r = Index.load(...P9.train); r.machine.next(); const root = r.machine.program.find('train', 3).all, want = ['bergen', 'oslo', 'fri'], nums = (b) => b.clauses.map((c) => c.n).join(' '); let o = '', x = 20, b = root; const Y = 50, box = (x, y, w, t, cls, tc) => V.rect(x, y - 14, w, 21, cls) + V.code(x + 8, y, t, tc || '', { size: 11.5 });
    o += V.label(20, 18, 'all clauses') + box(20, Y, 106, nums(root), 'f-paper ink', 'b'); let from = [126, Y - 4]; b = root; x = 158; const heads = [], W = 158;
    for (let d = 0; d < 3; d++) { const s = b.switches.find((q) => q.table); if (!s) break; const rows = [...s.table].map(([k, q]) => [Index.showKey(k), q]); rows.push(['another', s.rest]); o += V.label(x + 12, 18, `switch on argument ${Index.showPlace(s.place)}`); let next = null; rows.forEach(([k, q], i) => { const y = Y + i * 26, on = k === want[d]; o += V.text(x + 12, y, k, on ? 'b' : k === 'another' ? 'mut it' : '', { size: 12 }) + box(x + 78, y, 62, q.size ? nums(q) : 'none', on ? 'f-sel acc' : 'f-paper ink', on ? 'b' : q.size ? '' : 'mut'); if (on) next = [x + 140, y - 4, q]; }); o += V.line(from[0], from[1], x + 6, Y - 4, 'acc', { arrow: 'ara', sw: 1.5 }); if (!next) break; from = next; b = next[2]; heads.push(1); x += W + 16; }
    return V.svg(170, o);
  },
  ixTrainLeft: () => { const cl = Index.load(P9.train[0]).clauses; return pad([['argument', 'buckets', 'average size'], ...[[1], [2], [3]].map((p) => { const { table, rest } = Index.split(cl, p), n = [...table.values()].map((l) => l.length); return [p[0], [...table].map(([k, l]) => `${Index.showKey(k)}: ${list(l.map((c) => c.n))}`).join(',  '), `(${n.join('+')}+${rest.length}) / ${n.length + 1} = ${+(Index.left(cl, p)).toFixed(2)}`]; })], 2); },
  ixNoun: () => { const r = Index.load(...P9.noun); r.machine.next(); return `noun/2\n${Index.treeText(r.machine.program.find('noun', 2)).split('\n').map((l) => '  ' + l).join('\n')}`; },
  /* one bucket and one of its switches, with all their fields */
  ixFields: () => {
    const r = Index.load(...P9.train); r.machine.next(); const root = r.machine.program.find('train', 3).all, b = root.switches[0].table.get(Index.headKey({ head: L.parseTerm('k(bergen)').term }, [1])), [s1, s2] = b.switches, nums = (q) => q.clauses.map((c) => c.n).join(' ') || 'none', place = (p) => `[${p.join(', ')}]`, row = (x, y, w, k, v, cls = '') => V.code(x + 10, y, k, 'b', { size: 11.5 }) + V.text(x + 84, y, v, cls, { size: 11.5 }); if (nums(b) !== '1 2 7' || !s1.table || s2.table) throw new Error('ixFields');
    let o = V.label(20, 18, 'a bucket') + V.rect(20, 28, 300, 118, 'f-paper ink'); o += row(20, 48, 0, 'clauses', nums(b)) + V.text(176, 48, 'in the order of the program', 'mut', { size: 11 }) + row(20, 72, 0, 'places', b.places.map(place).join('  ')) + V.text(176, 72, 'not used on the way here', 'mut', { size: 11 }) + row(20, 96, 0, 'entry', 'its code, once a call has ended here') + row(20, 126, 0, 'switches', 'the best one first:') + V.rect(204, 113, 30, 18, 'f-sel acc') + V.code(219, 126, place(s1.place), 'b', { a: 'middle', size: 11 }) + V.rect(238, 113, 30, 18, 'f-paper ink') + V.code(253, 126, place(s2.place), '', { a: 'middle', size: 11 });
    o += V.path('M219,131 V160 H343 V44 H362', 'acc', { arrow: 'ara', sw: 1.5 }) + V.label(366, 18, 'a switch') + V.rect(366, 28, 294, 118, 'f-paper ink') + row(366, 48, 0, 'place', place(s1.place)) + row(366, 72, 0, 'left', `${s1.left}, the average size of its buckets`) + row(366, 96, 0, 'table', ''); let x = 450; for (const [k, q] of s1.table) { const t = Index.showKey(k); o += V.code(x, 96, t, '', { size: 11.5 }) + V.rect(x + V.cw(t, 11.5) + 6, 83, 40, 18, 'f-paper ink') + V.code(x + V.cw(t, 11.5) + 26, 96, nums(q), '', { a: 'middle', size: 11 }); x += V.cw(t, 11.5) + 60; } o += row(366, 122, 0, 'rest', '') + V.rect(450, 109, 40, 18, 'f-paper ink') + V.code(470, 122, nums(s1.rest), 'mut', { a: 'middle', size: 11 }) + V.text(498, 122, 'the bucket for another key', 'mut', { size: 11 }); if (nums(s1.rest) !== 'none') throw new Error('rest'); return V.svg(166, o);
  },
  /* raise, change by change */
  ixRaise: () => {
    const t = run('raise', { patience: 1 }), rows = [['generation', 'what happens', 'clauses of price/2: born–died']], alive = new Map([[1, [0, null]], [2, [0, null]]]), show = () => [...alive].map(([n, [b, d]]) => `${n}: ${b}–${d ?? ''}`).join('   '); rows.push([0, 'retract(price(X, P)) begins', show()]);
    for (const e of t.events) { if (e.type === 'erased') alive.get(e.clause)[1] = e.generation; if (e.type === 'added') alive.set(e.clause, [e.generation, null]); if (e.type === 'erased' || e.type === 'added') rows.push([e.generation, `${e.type === 'erased' ? 'retracted' : 'added'}: ${e.text}`, show()]); if (e.type === 'added' && e.clause === 5) rows.push(['', 'fail; back to the retract that began at 0', '']); if (e.type === 'added' && e.clause === 6) rows.push(['', 'fail; no other clause for generation 0', '']); } return pad(rows);
  },
  /* clauses as bars over the generations, goals as lines */
  ixLives: () => {
    const t = run('raise', { patience: 1 }), X = (g) => 212 + g * 86, rows = [[1, 'price(tea, 3)', 0, 1], [2, 'price(cake, 4)', 0, 3], [5, 'price(tea, 4)', 2, null], [6, 'price(cake, 5)', 4, null]]; for (const [n, , b, d] of rows) { const e = t.events.find((q) => q.type === 'erased' && q.clause === n), a = t.events.find((q) => q.type === 'added' && q.clause === n); if ((d ?? undefined) !== (e && e.generation) || (b || undefined) !== (a && a.generation)) throw new Error('ixLives'); }
    let o = V.label(20, 20, 'clause') + V.label(130, 20, 'born–died') + V.label(X(0) + 20, 20, 'generation'); for (let g = 0; g <= 4; g++) o += V.line(X(g), 44, X(g), 176, 'hair') + V.text(X(g) + 43, 38, g, 'b', { a: 'middle', size: 12 }); o += V.line(X(5), 44, X(5), 176, 'hair');
    rows.forEach(([n, s, b, d], i) => { const y = 52 + i * 31, w = X(d ?? 5) - X(b); o += V.text(20, y + 13, n, 'mut', { size: 11 }) + V.code(36, y + 13, s, '', { size: 11.5 }) + V.rect(X(b), y, w, 19, d === null ? 'f-fill2 ink' : 'f-paper ink'); });
    o += V.line(X(0) + 43, 44, X(0) + 43, 180, 'acc', { sw: 1.8 }) + V.text(X(0) + 43, 195, 'retract, began at 0', 'acc b', { a: 'middle', size: 11.5 }) + V.line(X(4) + 43, 44, X(4) + 43, 180, 'acc', { sw: 1.8 }) + V.text(X(4) + 43, 195, 'a query that begins at 4', 'acc b', { a: 'middle', size: 11.5 }); rows.forEach(([, , b, d], i) => { o += V.code(150, 52 + i * 31 + 13, `${b}–${d ?? ''}`, '', { size: 11.5 }); }); return V.svg(205, o);
  },
  /* the stack at two moments: what keeps an erased clause */
  ixHold: () => {
    const moment = (src, q, name) => { const r = Index.load(src, q, { heap: 100, stack: 400 }), m = r.machine; m.started = true; while (!(m.program.generation === 1 && m.program.owner[m.p]?.pred.name === name)) if (!m.step()) throw new Error('ixHold'); return m; }, nameOf = (o) => !o ? '' : o.pred.name === '$query' ? 'the query' : o.clause ? `clause ${o.clause.n}` : '';
    const panel = (m, x, title, own) => { const { program: pr, mem: { cells: c } } = m, w = 312; let o = V.text(x, 18, title, 'b', { size: 12 }), y = 32; const P = pr.owner[m.p], self = P.pred.name === own; o += V.text(x, y + 14, 'P', 'b', { size: 12 }) + V.rect(x + 20, y, w - 20, 20, self ? 'f-sel acc' : 'f-paper ink') + V.text(x + 28, y + 14, `in the code of clause ${P.clause.n}`, self ? 'acc b' : '', { size: 11.5 }); y += 36;
      for (const f of Engine.framesOf(m)) { const rd = f.kind === 'choice' && m.reading(f.at), at = c[f.at + (f.kind === 'env' ? 1 : 3)], pred = f.kind === 'env' ? null : pr.owner[c[f.at + 1]], who = f.kind === 'env' ? (f.at === m.e ? P.pred.name : 'retract') : rd ? 'retract' : pred.pred.name, l1 = f.kind === 'env' ? `environment of ${who}${f.how === 'kept' ? ', kept' : ''}` : `choice point of ${who}`, l2 = f.kind === 'env' ? `CP: ${at === 0 || !pr.owner[at] || pr.owner[at].pred.name === '$query' ? 'the query' : nameOf(pr.owner[at])}` : rd ? `g = ${rd.g}, next clause ${rd.list.at(rd.position).n}` : `next clause ${[...pr.blocks].map(([a, l]) => l[c[f.at + 1] - a]).find(Boolean).n}`; o += V.rect(x, y, w, 34, rd ? 'f-sel acc' : f.kind === 'choice' ? 'f-fill2 ink' : f.how === 'kept' ? 'f-paper mut dash' : 'f-paper ink') + V.text(x + 8, y + 14, l1, 'b', { size: 11.5 }) + V.text(x + 8, y + 28, l2, rd ? 'acc b' : 'mut', { size: 11 }); y += 38; } return o; };
    return V.svg(226, panel(moment(...P9.raise, 'raise'), 20, 'raise, when price(tea, 3) is erased', 'price') + panel(moment(P9.greet[0], P9.greet[1], 'greet'), 348, 'greet(X), when its clause is erased', 'greet'));
  },
};
