// Chapter 17's interactives: needed facts, calls, magic predicates, adornments, goal order, stored matches, tables, cost. The model always comes from lib/17.js.
const DM17 = {
  edges: (es) => es.map((e) => `edge(${e[0]},${e[1]}).`).join('\n') + '\n',
  ring: ['ab', 'bc', 'ca', 'cd'],
  first: 'path(X,Y) :- edge(X,Y).\npath(X,Y) :- path(X,Z), edge(Z,Y).\n',
  edge: 'path(X,Y) :- edge(X,Y).\npath(X,Y) :- edge(X,Z), path(Z,Y).\n',
  boss: { ben: 'ada', cora: 'ada', dov: 'ben', eli: 'cora', fay: 'cora', gus: 'dov', hal: 'eli', ivy: 'fay' },
  goals: ['boss(X,P)', 'peer(P,Q)', 'boss(Y,Q)'],
  peerRules: (order = [0, 1, 2]) => `peer(X,X) :- top(X).\npeer(X,Y) :- ${order.map((i) => DM17.goals[i]).join(', ')}.\n`,
  list: (l, and = 'and') => l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} ${and} ${l[l.length - 1]}`,
  many: (n, w, ws = w + 's') => `${n} ${n === 1 ? w : ws}`,
  num: (n) => n.toLocaleString('en-US'),
  // names without adornments, for programs in which every relation is asked in one way only
  plain: (s) => s.replace(/\b(ask_)?([a-z]\w*?)_[bf]+\b/g, '$1$2'),
  at: { ada: [150, 18], ben: [62, 70], cora: [208, 70], dov: [62, 122], eli: [158, 122], fay: [258, 122], gus: [62, 174], hal: [158, 174], ivy: [258, 174] },
};
DM17.staff = 'top(ada).\n' + Object.entries(DM17.boss).map(([x, p]) => `boss(${x},${p}).`).join('\n') + '\n';
DM17.peers = DM17.staff + DM17.peerRules();
DM17.trip = DM17.edges(DM17.ring) + 'home(ann,a).\nhome(bob,d).\nstop(c).\n' + DM17.first + 'trip(X,Y) :- home(X,A), path(A,Z), stop(Z), path(Z,Y).\n';
DM17.letter = (n) => 'ABCDEFGH'[n - 1];                                // the rules of a rewritten program have letters, those of the source numbers
DM17.paths = (rule, es = DM17.ring) => DM17.edges(es) + (rule === 'the path first' ? DM17.first : DM17.edge);
DM17.rows = (run) => run.answers.map((r) => r.join()).sort();
// the nine employees; look(name) gives { cls, tcls, sw, act }, hot is a set of names whose line to the boss is red
DM17.tree = (x, y, { look = () => ({}), hot = new Set() } = {}) => {
  let o = ''; for (const [n, p] of Object.entries(DM17.boss)) { const [a, b] = [DM17.at[n], DM17.at[p]], h = hot.has(n); o += V.line(x + a[0], y + a[1] - 11, x + b[0], y + b[1] + 12, h ? 'acc' : 'mut', { sw: h ? 1.8 : 1 }); }
  for (const [n, [a, b]] of Object.entries(DM17.at)) { const q = look(n) || {}; o += V.rect(x + a - 23, y + b - 11, 46, 22, q.cls || 'f-paper hair', { sw: q.sw, act: q.act, name: n }) + V.text(x + a, y + b + 4, n, q.tcls || '', { a: 'middle', size: 12, act: q.act }); }
  return o;
};
// boxes in rows, from left to right: items are [text, class of the box, class of the text]
DM17.chips = (x, y, w, items, { size = 11, step = 23 } = {}) => { let o = '', cx = x, cy = y; for (const [t, cls, tcls] of items) { const cw = V.cw(t, size) + 12; if (cx > x && cx + cw > x + w) { cx = x; cy += step; } o += V.chip(cx, cy, t, cls, { size, text: tcls }).svg; cx += cw + 6; } return { svg: o, y: cy }; };
globalThis.DM17 = DM17;

/* ------------------------------------------------------------------ 17.1 */
// a fact is needed if it is an answer or a goal of a rule match for a needed fact; why: the match that shows it
DM17.needed = (src, start) => {
  const run = Datalog.record(src), by = new Map(), key = (r) => r.join(''); for (const R of run.rounds) for (const J of R.joins) for (const M of J.matches) { const k = key(M.row); if (!by.has(k)) by.set(k, []); by.get(k).push({ rule: J.rule, env: M.env }); }
  const all = [...run.db.get('path')].map(key), why = new Map(all.filter((f) => f[0] === start).map((f) => [f, null]));
  for (const f of why.keys()) for (const { rule, env } of by.get(f)) for (const g of rule.body) if (g.rel === 'path') { const k = key(Datalog.build(g, env)); if (!why.has(k)) why.set(k, { head: f, rule, env }); }
  return { run, all, why };
};
Book.sketch('17/needed', {
  title: 'Which facts does the question need?', kind: 'puzzle', about: 'All path facts are shaded. Select those that occur in a proof of an answer to the question.',
  params: { rule: { value: 'the path first', options: ['the path first', 'the edge first'], label: 'rule 2 begins with' }, start: { value: 'a', options: ['a', 'b', 'c', 'd'], label: 'paths from' }, graph: { value: 'the running graph', options: ['the running graph', 'a chain'] } },
  setup: ({ rule, start, graph }) => { const es = graph === 'a chain' ? ['ab', 'bc', 'cd'] : DM17.ring; return { es, start, rules: rule === 'the path first' ? DM17.first : DM17.edge, ...DM17.needed(DM17.paths(rule, es), start) }; },
  init: () => ({ got: [], note: '', over: false }),
  draw({ m, s }) {
    let o = V.label(24, 18, 'question') + V.code(24, 38, `path(${m.start},Y)`, 'b', { size: 13 }) + V.label(24, 66, 'rules') + m.rules.trim().split('\n').map((t, i) => V.code(24, 84 + i * 17, t, '', { size: 11 })).join('') + V.graph('abcd', m.es, { cx: 112, cy: 178, r: 48, sel: new Set([m.start]) });
    o += V.grid(360, 54, 'abcd', 'abcd', 42, (x, y) => { const f = x + y, on = m.all.includes(f), got = s.got.includes(f); return { cls: got ? 'f-acc ink' : on ? 'f-fill ink' : 'f-paper hair', t: got ? 'x' : '', tcls: 'f-paper b', act: on ? 'f:' + f : undefined, name: `path(${x},${y})` }; }, { rowName: 'from', colName: 'to' });
    o += V.label(556, 60, 'marked') + V.text(556, 84, s.got.length, 'b', { size: 18 }) + V.label(556, 116, 'computed') + V.text(556, 140, m.all.length, 'b', { size: 18 }) + (s.over ? V.label(556, 172, 'not needed') + V.text(556, 196, m.all.length - m.why.size, m.all.length > m.why.size ? 'acc b' : 'b', { size: 18 }) : ''); return V.svg(244, o);
  },
  say: ({ m, s }) => s.note || `Begin with the answers, the facts \`path(${m.start},…)\`. Then ask of each marked fact: which path facts can stand in the body of a rule that gives it?`,
  actions: [{ act: 'all', label: 'Are these all?' }, { act: 'again', label: 'Start over' }],
  act(a, { s, m }) {
    const T = (f) => `\`path(${f[0]},${f[1]})\``, because = (f) => { const w = m.why.get(f); return w ? `${T(w.head)} follows from \`${w.rule.body.map((g) => Datalog.showGoal(g, w.env)).join('` and `')}\`` : 'it is an answer'; };
    if (a === 'again') { s.got = []; s.note = ''; s.over = false; return; }
    if (a === 'all') { const left = [...m.why.keys()].filter((f) => !s.got.includes(f)); s.over = !left.length; if (left.length) { const f = left[0], w = m.why.get(f); s.note = w ? `Not yet. Look at ${T(w.head)} once more. It has a proof that uses a path fact you have not marked.` : 'Not yet. An answer is missing.'; } else s.note = !m.why.size ? `There is no answer, and nothing is needed. All ${m.all.length} facts are computed for nothing.` : `Yes, ${m.why.size === 1 ? 'one fact is' : `${m.why.size} facts are`} needed. ${m.all.length === m.why.size ? 'With this rule, everything that is computed is needed.' : `The other ${m.all.length - m.why.size} are computed for nothing.`}`; return; }
    const f = a.slice(2); s.over = false; if (s.got.includes(f)) { s.got = s.got.filter((x) => x !== f); s.note = ''; return; }
    if (m.why.has(f)) { s.got.push(f); s.note = `${T(f)} is needed: ${because(f)}.`; } else s.note = `${T(f)} is not needed. It is no answer, and no proof of an answer contains it.`;
  },
});

/* ------------------------------------------------------------------ 17.2 */
Book.sketch('17/calls', {
  title: 'You ask the questions', kind: 'builder', about: 'First collect the calls: select each person whose peers have to be known. When there are no more calls, compute the answers, one call after the other.',
  params: { who: { value: 'eli', options: ['eli', 'gus', 'cora', 'ivy', 'ada'], label: 'who are the peers of' } },
  setup: ({ who }) => { const chain = [who]; while (DM17.boss[chain[chain.length - 1]]) chain.push(DM17.boss[chain[chain.length - 1]]); const db = Demand.solve(DM17.peers, `peer(${who},Y)`).db, peers = (x) => [...db.get('peer_bf')].filter((r) => r[0] === x).map((r) => r[1]).sort(); return { who, chain, peers: Object.fromEntries(chain.map((x) => [x, peers(x)])) }; },
  init: (m) => ({ asked: [m.who], done: [], phase: 1, note: '' }),
  draw({ m, s }) {
    let o = DM17.tree(0, 26, { look: (n) => ({ cls: s.done.includes(n) ? 'f-ink ink' : s.asked.includes(n) ? 'f-sel acc' : 'f-paper ink', tcls: s.done.includes(n) ? 'f-paper b' : s.asked.includes(n) ? 'b' : '', sw: s.asked.includes(n) ? 1.8 : 1, act: 'p:' + n }) }) + V.label(24, 16, 'staff, the boss above');
    o += V.label(330, 16, 'calls') + V.label(450, 16, 'answers'); s.asked.forEach((n, i) => { const y = 40 + i * 24; o += V.code(330, y, `peer(${n},_)`, s.done.includes(n) ? '' : 'acc b', { size: 12 }) + (s.done.includes(n) ? V.text(450, y, m.peers[n].join(', '), '', { size: 12 }) : s.phase === 2 ? V.text(450, y, 'not yet', 'mut', { size: 12 }) : ''); });
    const facts = s.done.reduce((a, n) => a + m.peers[n].length, 0); o += V.line(330, 146, 664, 146, 'hair') + V.label(330, 166, 'rules') + V.code(330, 184, 'peer(X,X) :- top(X).', '', { size: 10.5 }) + V.code(330, 201, 'peer(X,Y) :- boss(X,P), peer(P,Q), boss(Y,Q).', '', { size: 10.5 }) + V.text(664, 166, s.phase === 2 ? `${DM17.many(facts, 'fact')} computed` : '', 'b', { a: 'end', size: 12 }); return V.svg(222, o);
  },
  say: ({ m, s }) => s.note || `The question is the call \`peer(${m.who},_)\`. Which call does rule 2 make for it? Select the person.`,
  actions: [{ act: 'none', label: 'No more calls' }, { act: 'again', label: 'Start over' }],
  act(a, { s, m }) {
    const B = DM17.boss, last = s.asked[s.asked.length - 1];
    if (a === 'again') { Object.assign(s, { asked: [m.who], done: [], phase: 1, note: '' }); return; }
    if (a === 'none') { if (s.phase === 2) { s.note = 'The calls are complete. Now compute their answers.'; return; } if (B[last]) { s.note = `Not yet. For \`peer(${last},_)\`, rule 2 finds a row \`boss(${last},P)\` and has to know the peers of P.`; return; } s.phase = 2; s.note = `Right: ada has no boss, so rule 2 asks nothing for her. ${DM17.many(m.chain.length, 'call')} in all. Which of them can be answered first?`; return; }
    if (!a.startsWith('p:')) return; const n = a.slice(2);
    if (s.phase === 1) {
      if (s.asked.includes(n)) s.note = `\`peer(${n},_)\` has been asked already. One call is enough.`;
      else if (B[last] === n) { s.asked.push(n); s.note = `Rule 2 with X = ${last} finds \`boss(${last},${n})\`, so P = ${n}, and the next goal asks \`peer(${n},_)\`.`; }
      else { const kids = Object.keys(B).filter((k) => B[k] === n); s.note = `Nobody asks for the peers of ${n}. ${kids.length ? `Only a call for ${DM17.list(kids, 'or')} would do that.` : `Nobody has ${n} as boss, so rule 2 never gives P = ${n}.`}`; } return;
    }
    if (!s.asked.includes(n)) { s.note = `Nobody has asked for the peers of ${n}, so they are not computed.`; return; } if (s.done.includes(n)) { s.note = `These answers are known: ${DM17.list(m.peers[n])}.`; return; }
    if (B[n] && !s.done.includes(B[n])) { s.note = `Rule 2 needs the answers of \`peer(${B[n]},_)\` first.`; return; } s.done.push(n);
    s.note = B[n] ? `Q is ${DM17.list(m.peers[B[n]], 'or')}, a peer of ${B[n]}. Y is anybody with such a boss: ${DM17.list(m.peers[n])}.` : 'Rule 1 gives the first answer: ada is her own peer.';
    if (s.done.length === s.asked.length) { const f = s.done.reduce((t, x) => t + m.peers[x].length, 0); s.note += ` That is the end: ${DM17.many(s.asked.length, 'call')} and ${DM17.many(f, 'fact')} of \`peer\`, where a full evaluation finds 23.`; }
  },
});

/* ------------------------------------------------------------------ 17.3 */
DM17.runs = { 'peers of eli': [DM17.peers, 'peer(eli,Y)'], 'paths from a, the path first': [DM17.paths('the path first'), 'path(a,Y)'], 'paths from a, the edge first': [DM17.paths('the edge first'), 'path(a,Y)'], 'a trip of ann': [DM17.trip, 'trip(ann,Y)'] };
Book.sketch('17/run', {
  title: 'Calls and answers in one evaluation', kind: 'stepper', about: 'The evaluator of Chapter 12 runs the rewritten program. A step is one rule match. Red names have been asked about.',
  params: { program: { value: 'peers of eli', options: Object.keys(DM17.runs) } },
  setup: ({ program }) => {
    const [src, q] = DM17.runs[program], run = Demand.solve(src, q), all = Demand.solve(src, q, { full: true, keep: false }), start = run.program.facts[0], ev = [{ start: true }]; run.rounds.forEach((R) => { const before = ev.length; R.joins.forEach((J) => J.matches.forEach((M) => ev.push({ R, J, M }))); if (ev.length === before) ev.push({ R }); });
    const rel = src === DM17.peers ? 'peer' : 'path';
    return { run, full: { matches: all.count.matches, facts: all.db.get(rel).size }, ev, start, tree: src === DM17.peers, rel };
  },
  steps: (m) => m.ev.length - 1, k0: 0,
  draw({ m, k }) {
    const e = m.ev[k], rules = m.run.program.rules; let o = V.label(24, 16, 'the rewritten rules');
    rules.forEach((r, i) => { const on = e.J && e.J.rule === r, y = 36 + i * 18; if (on) o += V.rect(16, y - 13, 648, 18, 'f-sel'); o += V.text(30, y, DM17.letter(r.n), on ? 'acc b' : 'mut', { a: 'end', size: 10 }) + V.code(38, y, DM17.plain(r.text), on ? 'b' : '', { size: 11 }); });
    const y0 = 36 + 5 * 18, say = (rel, row) => DM17.plain(Datalog.showRow(rel, row)), calls = [say(m.start.rel, m.start.row)], ans = [], asked = new Set(m.start.rel === `ask_${m.rel}_bf` ? [m.start.row[0]] : []);
    m.ev.slice(1, k + 1).forEach((q) => { if (!q.M || !q.M.isNew) return; const h = q.J.rule.head.rel; (/^ask/.test(h) ? calls : ans).push(say(h, q.M.row)); if (h === `ask_${m.rel}_bf`) asked.add(q.M.row[0]); });
    const last = e.M && e.M.isNew ? e.M : null, isCall = e.J && /^ask/.test(e.J.rule.head.rel);
    if (m.tree) o += DM17.tree(0, y0 + 6, { look: (n) => ({ cls: asked.has(n) ? 'f-sel acc' : 'f-paper hair', tcls: asked.has(n) ? 'b' : 'mut', sw: asked.has(n) ? 1.8 : 1 }), hot: new Set(e.M ? [e.M.env.X, isCall ? null : e.M.env.Y].filter((n) => n && DM17.boss[n]) : []) });
    else o += V.graph('abcd', DM17.ring, { cx: 150, cy: y0 + 96, r: 62, sel: asked, hot: new Set(e.M ? e.J.rule.body.filter((g) => g.rel === 'edge').map((g) => Datalog.build(g, e.M.env).join('')) : []) });
    o += V.label(330, y0 + 6, 'calls'); const c = DM17.chips(330, y0 + 28, 334, calls.map((t, i) => [t, last && isCall && i === calls.length - 1 ? 'acc' : 'hair', last && isCall && i === calls.length - 1 ? 'b' : ''])); o += c.svg;
    const yA = y0 + 80; o += V.label(330, yA, 'answers') + (ans.length ? DM17.chips(330, yA + 22, 334, ans.map((t, i) => [t, last && !isCall && i === ans.length - 1 ? 'acc' : 'hair', last && !isCall && i === ans.length - 1 ? 'b' : ''])).svg : V.text(330, yA + 22, 'none yet', 'mut', { size: 12 }));
    const yB = y0 + 206; o += V.line(16, yB, 664, yB, 'hair') + V.text(24, yB + 19, e.start ? 'before round 1' : `round ${e.R.n}`, 'b', { size: 12 }); if (e.M) { const b = e.J.rule.body.map((g) => DM17.plain(Datalog.showGoal(g, e.M.env))).join(', '); o += V.code(94, yB + 19, b, '', { size: 11 }) + V.text(94, yB + 37, 'gives', 'mut', { size: 12 }) + V.code(130, yB + 37, DM17.plain(Datalog.showRow(e.J.rule.head.rel, e.M.row)), 'b', { size: 12 }); }
    return V.svg(yB + 48, o + V.text(664, yB + 37, `${m.ev.slice(1, k + 1).filter((q) => q.M).length} of ${m.run.count.matches} matches`, 'b', { a: 'end', size: 12 }));
  },
  say: ({ m, k }) => {
    const e = m.ev[k], end = k === m.ev.length - 1 ? ` The run is over: ${m.run.count.matches} rule matches and ${m.run.sizes.get(`${m.rel}_bf`)} facts of \`${m.rel}\`. Without demand it is ${m.full.matches} matches and ${m.full.facts} facts of \`${m.rel}\`.` : '';
    if (e.start) return `The question is the fact \`${DM17.plain(Datalog.showRow(m.start.rel, m.start.row))}\`. Nothing else is asked, and nothing has been derived.`; if (!e.M) return `No rule finds a new match in round ${e.R.n}.${end}`;
    const call = /^ask/.test(e.J.rule.head.rel); return (e.M.isNew ? (call ? 'A new call. From now on the answer rules work for it too.' : 'A new answer. Its first argument was asked for.') : call ? 'This call is known already, so nothing follows from it a second time.' : 'This answer is known already.') + end;
  },
});

/* ------------------------------------------------------------------ 17.4 */
DM17.others = [['peers of eli', 'peer(cora,Y)', 'The call `peer(cora,_)` was made on the way.'], ['peers of eli', 'peer(fay,Y)', 'Nobody asked for the peers of fay.'], ['peers of eli', 'peer(X,eli)', 'Of the three people who have eli as a peer, only eli was asked about.'],
  ['paths from a, the path first', 'path(b,Y)', 'With this rule the only call is `path(a,_)`.'], ['paths from a, the edge first', 'path(b,Y)', 'With this rule the call `path(b,_)` was made.'], ['paths from a, the path first', 'path(a,d)', 'Every answer to this question is an answer to `path(a,Y)` too.'], ['paths from a, the path first', 'path(X,d)', 'Only the paths that begin with a were computed.'], ['paths from a, the edge first', 'path(X,d)', 'Here all calls have been made, so all paths are there.']];
Book.sketch('17/other', {
  title: 'Another question to the same rewritten program', kind: 'drill', paper: { reveal: true }, about: 'The program was rewritten and run for the first question. Then somebody looks for the answers to the second one among its rows. How many of the right answers are there?',
  params: { reveal: { value: false, label: 'show all results' } },
  setup: () => DM17.others.map(([name, q, why]) => { const [src, made] = DM17.runs[name], run = Demand.solve(src, made, { keep: false }), goal = Demand.readQuery(q), n = Demand.answersIn(run.db, { ...goal, rel: run.query.rel }).length, all = Demand.solve(src, q, { full: true, keep: false }).answers.length; return { name, made, q, why, n, all, is: n === all ? 'all' : n ? 'some' : 'none' }; }),
  init: () => ({ said: {}, last: null }),
  draw({ m, s, p }) {
    let o = V.label(24, 18, 'rewritten for') + V.label(300, 18, 'asked now') + V.label(404, 18, 'your answer') + V.label(576, 18, 'found');
    m.forEach((c, i) => { const y = 42 + i * 27, a = s.said[i], shown = p.reveal || a !== undefined; if (s.last === i) o += V.rect(16, y - 16, 648, 24, 'f-sel'); o += V.code(24, y, c.made, '', { size: 12 }) + V.text(112, y, c.name.includes(',') ? c.name.split(', ')[1] : '', 'mut', { size: 11 }) + V.code(300, y, c.q, 'b', { size: 12 });
      ['all', 'some', 'none'].forEach((t, j) => { const x = 404 + j * 54, on = a === t; o += V.rect(x, y - 13, 48, 19, on ? 'f-ink ink' : 'f-paper ink', { act: `say:${i}:${t}`, name: `${c.q}: ${t}` }) + V.text(x + 24, y + 1, t, on ? 'f-paper b' : '', { a: 'middle', act: `say:${i}:${t}` }); }); if (shown) o += V.text(576, y, `${c.n} of ${c.all}`, a !== undefined && a !== c.is ? 'acc b' : 'b', { size: 12 }); });
    return V.svg(42 + m.length * 27 - 4, o);
  },
  say: ({ m, s, p }) => { if (s.last === null) return p.reveal ? 'All answers are there when the call was made, or a call that covers it. Otherwise answers are missing.' : 'Think of the calls first: which ones did the program make for its own question?'; const c = m[s.last], n = Object.keys(s.said).length; return `${s.said[s.last] === c.is ? 'Right.' : 'No.'} ${c.why}${n === m.length ? ` ${m.filter((q, i) => s.said[i] === q.is).length} of ${m.length} right.` : ''}`; },
  actions: [{ act: 'again', label: 'Start over' }],
  act(a, { s }) { if (a === 'again') { s.said = {}; s.last = null; } if (a.startsWith('say:')) { const [, i, t] = a.split(':'); s.said[+i] = t; s.last = +i; } },
});

/* ------------------------------------------------------------------ 17.5 */
DM17.letters = { 'path first, asked for the start': ['path(X,Y) :- path(X,Z), edge(Z,Y).', 'bf', ['path']], 'path first, asked for the end': ['path(X,Y) :- path(X,Z), edge(Z,Y).', 'fb', ['path']], 'edge first, asked for the end': ['path(X,Y) :- edge(X,Z), path(Z,Y).', 'fb', ['path']], 'two path goals, asked for the end': ['path(X,Y) :- path(X,Z), path(Z,Y).', 'fb', ['path']], 'peers, asked for the second': ['peer(X,Y) :- boss(X,P), peer(P,Q), boss(Y,Q).', 'fb', ['peer']], 'peers, goals turned round': ['peer(X,Y) :- boss(Y,Q), peer(P,Q), boss(X,P).', 'bf', ['peer']], 'a constant in the body': ['cost(X,F) :- path(X,rome), fare(X,F).', 'bf', ['path', 'fare']] };
Book.sketch('17/adorn', {
  title: 'Which arguments are known when a goal is asked?', kind: 'puzzle', about: 'The letters under the head say how the rule is asked. Select the boxes under the derived goals to set b for known or f for free. Goals are asked from left to right.',
  params: { rule: { value: 'edge first, asked for the end', options: Object.keys(DM17.letters) } },
  setup: ({ rule }) => { const [text, ad, derived] = DM17.letters[rule], r = Datalog.program(text).rules[0], c = Demand.adornRule(r, ad, new Set(derived)), out = Demand.magic({ query: c.head, rules: [c] }); return { text, ad, r, c, asks: out.rules.filter((q) => /^ask_/.test(q.head.rel)).map((q) => ({ text: Demand.showRule(q), self: q.body.length === 1 && Datalog.showGoal(q.body[0]) === Datalog.showGoal(q.head) })) }; },
  init: (m) => ({ set: m.c.body.map((g) => g.of ? [...g.ad].map(() => '?') : null), note: '', right: false }),
  draw({ m, s }) {
    const S = 13, cw = V.cw('x', S), goal = (x, g, letters, act) => { const t = Datalog.showGoal(g), args = g.args.map((q) => q.var || Datalog.showValue(q.value)); let o = V.code(x, 44, t, 'b', { size: S }), at = g.rel.length + 1; if (letters) args.forEach((q, j) => { const mid = x + (at + q.length / 2) * cw; o += act ? V.rect(mid - cw + .5, 54, 2 * cw - 1, 20, letters[j] === '?' ? 'f-paper acc' : 'f-sel ink', { act: `${act}:${j}`, name: `${t}, argument ${j + 1}` }) + V.code(mid, 68, letters[j], 'b', { a: 'middle', size: 13, act: `${act}:${j}` }) : V.code(mid, 68, letters[j], 'b', { a: 'middle', size: 13 }); at += q.length + 1; }); return [o, V.cw(t, S)]; };
    let [o, w] = goal(24, m.r.head, [...m.ad]), x = 24 + w + 10; o = V.label(24, 18, 'the rule, as it is asked') + o + V.code(x, 44, ':-', '', { size: S }); x += 28; m.r.body.forEach((g, i) => { const [q, w2] = goal(x, g, s.set[i], 'l:' + i); o += q; x += w2 + 16; });
    o += V.line(16, 92, 664, 92, 'hair'); if (s.right) { o += V.label(24, 112, m.asks.length > 1 ? 'the calls it makes' : 'the call it makes'); m.asks.forEach((q, i) => { o += V.code(24, 132 + i * 18, q.text, '', { size: 11.5 }) + (q.self ? V.text(24 + V.cw(q.text, 11.5) + 12, 132 + i * 18, 'nothing new: left out', 'mut') : ''); }); } else o += V.text(24, 114, 'When the letters are right, the calls of the rule appear here.', 'mut', { size: 12 });
    return V.svg(164, o);
  },
  say: ({ m, s }) => s.note || `The rule is asked as \`${m.c.head.rel}\`: ${m.r.head.args.map((q, j) => `${q.var} is ${m.ad[j] === 'b' ? 'known' : 'free'}`).join(', ')}. Which values are known when each derived goal is reached?`,
  actions: [{ act: 'check', label: 'Check' }, { act: 'again', label: 'Start over' }],
  act(a, { s, m }) {
    if (a === 'again') { s.set = m.c.body.map((g) => g.of ? [...g.ad].map(() => '?') : null); s.note = ''; s.right = false; return; }
    if (a.startsWith('l:')) { const [, i, j] = a.split(':').map(Number); s.set[i][j] = s.set[i][j] === 'b' ? 'f' : 'b'; s.note = ''; s.right = false; return; }
    const known = new Map(m.r.head.args.map((q, j) => [q.var, m.ad[j] === 'b' ? 'the call gives it' : null]).filter((q) => q[1])); s.right = false;
    for (let i = 0; i < m.r.body.length; i++) { const g = m.r.body[i], ad = m.c.body[i].ad; if (ad) for (let j = 0; j < ad.length; j++) if (s.set[i][j] !== ad[j]) { const v = g.args[j].var, t = `\`${Datalog.showGoal(g)}\``; s.note = s.set[i][j] === '?' ? 'Some boxes are still open.' : !v ? `In ${t}, \`${g.args[j].value}\` is a constant, so it is known.` : ad[j] === 'b' ? `In ${t}, ${v} is known: ${known.get(v)}.` : `In ${t}, ${v} is free. ${i ? 'No goal before it' : 'It is the first goal, and the call'} ${i ? 'contains' : 'does not contain'} ${v}${i ? ', and the call does not give it' : ''}.`; return; } g.args.forEach((q) => { if (q.var && !known.has(q.var)) known.set(q.var, `\`${Datalog.showGoal(g)}\` stands before it`); }); }
    const all = m.c.body.filter((g) => g.of); s.right = true; s.note = `Right: ${DM17.list(all.map((g) => `\`${g.rel}\``))}.${all.some((g) => !g.ad.includes('b')) ? ' With no argument known, the goal asks for the whole relation.' : ''}`;
  },
});

/* ------------------------------------------------------------------ 17.6 */
DM17.six = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]; let DM_ORDERS = {};
DM17.orders = (q) => DM_ORDERS[q] ||= DM17.six.map((order) => { const r = Demand.solve(DM17.staff + DM17.peerRules(order), q, { keep: false }), sum = (re) => [...r.sizes].filter(([rel]) => re.test(rel)).reduce((a, [, n]) => a + n, 0); const ad = r.program.copies.rules.flatMap((c) => c.body).find((g) => g.of); return { order, text: order.map((i) => DM17.goals[i]).join(', '), ad: ad.ad, calls: sum(/^ask_/), facts: sum(/^peer/), matches: r.count.matches }; });
Book.sketch('17/order', {
  title: 'Six orders for one body', kind: 'experiment', paper: { all: true }, about: 'Select the three goals in the order in which the rule should ask them. The program is rewritten for this order and run.',
  params: { query: { value: 'peer(eli,Y)', options: ['peer(eli,Y)', 'peer(X,eli)', 'peer(eli,fay)', 'peer(X,Y)'] }, all: { value: false, label: 'show all six orders' } },
  setup: ({ query }) => ({ rows: DM17.orders(query), full: Demand.solve(DM17.peers, query, { full: true, keep: false }).count }), init: () => ({ pick: [], seen: [] }),
  draw({ m, s, p }) {
    let o = V.label(24, 18, 'the body of the second rule for peer'), x = 24; const col = [[336, 'asked as'], [440, 'calls'], [510, 'peer facts'], [606, 'matches']]; DM17.goals.forEach((g, i) => { const n = s.pick.indexOf(i) + 1, w = V.cw(g, 13) + 34; o += V.rect(x, 28, w, 24, n ? 'f-sel acc' : 'f-paper ink', { act: 'g:' + i, name: g, sw: n ? 1.8 : 1 }) + V.code(x + 8, 44, g, 'b', { size: 13, act: 'g:' + i }) + (n ? V.text(x + w - 14, 44, n, 'acc b', { size: 13 }) : ''); x += w + 10; });
    o += V.label(24, 80, 'order'); col.forEach(([cx, t]) => { o += V.label(cx, 80, t); }); const line = (y, t, c, cls = '') => V.code(24, y, t, cls, { size: 11.5 }) + c.map((v, i) => V.text(col[i][0] + (i ? 14 : 0), y, v, cls + (i === 3 ? ' b' : ''), { size: 12 })).join('');
    o += V.text(24, 102, 'without demand', 'mut', { size: 12 }) + [m.full.facts, m.full.matches].map((v, i) => V.text(col[i + 2][0] + 14, 102, v, 'mut b', { size: 12 })).join('') + V.line(24, 110, 664, 110, 'hair'); const best = Math.min(...m.rows.map((r) => r.matches)), shown = p.all ? m.rows.map((_, i) => i) : s.seen; shown.forEach((i, j) => { const r = m.rows[i]; o += line(128 + j * 20, r.text, [`peer_${r.ad}`, r.calls, r.facts, r.matches], r.matches === best ? 'acc' : ''); }); if (!shown.length) o += V.text(24, 130, 'No order has been tried yet.', 'mut', { size: 12 });
    return V.svg(240, o);
  },
  say: ({ m, s, p }) => { if (s.pick.length && s.pick.length < 3) return `Goal ${s.pick.length + 1}: which goal should be asked next?`; const i = s.seen[s.seen.length - 1]; if (!p.all && i === undefined) return 'Which order needs the fewest rule matches? Which order makes the known argument useless?'; if (p.all && i === undefined) { const best = Math.min(...m.rows.map((r) => r.matches)); return `The best order needs ${best} rule matches, the worst ${Math.max(...m.rows.map((r) => r.matches))}. ${m.rows.filter((r) => r.matches > m.full.matches).length} of the six are worse than no demand at all.`; } const r = m.rows[i]; return `\`peer(P,Q)\` is asked as \`peer_${r.ad}\`: ${{ bf: 'P is known, Q is free', fb: 'Q is known, P is free', bb: 'both are known', ff: 'neither is known, so the whole relation is asked for' }[r.ad]}. ${r.matches < m.full.matches ? `This saves ${m.full.matches - r.matches} of ${m.full.matches} matches.` : r.matches === m.full.matches ? 'This saves nothing.' : `This is ${r.matches - m.full.matches} matches more than without demand.`}`; },
  actions: [{ act: 'again', label: 'Start over' }],
  act(a, { s }) { if (a === 'again') { s.pick = []; s.seen = []; return; } if (!a.startsWith('g:')) return; if (s.pick.length === 3) s.pick = []; const i = +a.slice(2); if (s.pick.includes(i)) { s.pick = s.pick.filter((x) => x !== i); return; } s.pick.push(i); if (s.pick.length === 3) { const n = DM17.six.findIndex((q) => q.join() === s.pick.join()); s.seen = [...s.seen.filter((x) => x !== n), n]; } },
});

/* ------------------------------------------------------------------ 17.8 */
DM17.firm = (levels) => { const out = ['top(n1).'], n = 2 ** (levels + 1) - 1; for (let i = 2; i <= n; i++) out.push(`boss(n${i},n${Math.floor(i / 2)}).`); return { src: out.join('\n') + '\n' + DM17.peerRules(), n, ask: `peer(n${2 ** levels},Y)` }; };
DM17.units = { 'row tests, no index': 'tests', 'work, with indexes': 'work', 'rule matches': 'matches' }; let DM_FIRMS = null;
Book.sketch('17/store', {
  title: 'Match the first goals once, or twice', kind: 'race', about: 'The peers of one employee at the lowest level. Every boss has two people. Compare the rewritten program with and without the stored matches.',
  params: { levels: { value: 3, min: 1, max: 5, step: 1, label: 'levels below the top' }, unit: { value: 'row tests, no index', options: Object.keys(DM17.units) } },
  setup: () => ({ rows: DM_FIRMS ||= [1, 2, 3, 4, 5].map((l) => { const f = DM17.firm(l); return { l, n: f.n, off: Demand.cost(f.src, f.ask), on: Demand.cost(f.src, f.ask, { supplementary: true }) }; }) }),
  draw({ m, p }) {
    const u = DM17.units[p.unit], r = m.rows.find((q) => q.l === p.levels), max = Math.max(r.off[u], r.on[u]), bar = (y, t, v, cls) => V.text(24, y, t, 'b', { size: 12 }) + V.rect(24, y + 7, Math.max(2, v / max * 250), 14, cls) + V.text(30 + Math.max(2, v / max * 250), y + 19, DM17.num(v), 'b', { size: 12 }); const top = Math.max(...m.rows.map((q) => Math.max(q.off[u], q.on[u])));
    const ticks = [10, 100, 1000, 10000].filter((t) => t <= top); return V.svg(214, V.text(24, 24, `${r.n} employees`, '', { size: 12 }) + bar(56, 'the first goals matched twice', r.off[u], 'f-ink') + bar(110, 'the matches stored', r.on[u], 'f-acc') + V.text(24, 172, `rows that are stored in addition: ${r.on.facts - r.off.facts}`, 'mut', { size: 12 }) + V.plot({ x: 404, y: 34, w: 176, h: 136, logy: true, xmin: 3, xmax: 63, ymin: 3, ymax: top, xticks: [3, 15, 31, 63], yticks: ticks, xlab: 'employees', ylab: p.unit, mark: r.n, series: [{ name: 'twice', pts: m.rows.map((q) => [q.n, q.off[u]]), cls: 'ink' }, { name: 'stored', pts: m.rows.map((q) => [q.n, q.on[u]]), cls: 'acc' }] }));
  },
  say: ({ m, p }) => { const u = DM17.units[p.unit], r = m.rows.find((q) => q.l === p.levels); return u === 'matches' ? `Each stored row is a rule match of its own, so by this count the second program looks worse: ${r.on.matches} against ${r.off.matches}. The count does not show how much searching a match took.` : `${DM17.num(r.on[u])} instead of ${DM17.num(r.off[u])}. The rule for calls and the rule for answers begin with the same goals. Now these are matched once.`; },
});

/* ------------------------------------------------------------------ 17.9 */
DM17.beside = { 'paths, the edge first': [DM17.paths('the edge first'), 'path(a,Y)'], 'paths, the path first': [DM17.paths('the path first'), 'path(a,Y)'], 'paths to d': [DM17.paths('the edge first'), 'path(X,d)'], 'peers': [DM17.peers, 'peer(eli,Y)'], 'a trip of ann': [DM17.trip, 'trip(ann,Y)'], 'a variable twice in a goal': [DM17.paths('the path first') + 'ring(X) :- path(X,X).\n', 'ring(X)'] };
// a table's goal with equal letters for equal variables: path(V,V); other variables as in the text, path(a,_)
DM17.goalText = (t) => { const seen = L.varsOf(t), all = t.args ? t.args.map((x) => L.deref(x)) : [], twice = seen.filter((v) => all.filter((x) => x === v).length > 1); return t.args ? `${t.name}(${all.map((x) => x.type === 'var' ? (twice.includes(x) ? 'VWU'[twice.indexOf(x)] : '_') : L.show(x)).join(',')})` : L.show(t); };
DM17.side = (src, q, turn) => {
  const p = Datalog.program(src), other = turn ? { ...p, rules: p.rules.map((r) => ({ ...r, body: [...r.body].reverse() })) } : p, run = Demand.solve(other, q), start = run.program.facts[0], calls = [[Demand.showCall(start.rel, start.row), 0]]; run.rounds.forEach((R) => R.added.forEach((a) => { if (/^ask_/.test(a.rel)) calls.push([Demand.showCall(a.rel, a.row), R.n]); }));
  const head = [...p.derived].map((r) => `${r}/${p.arity.get(r)}`).join(', '), tab = Tabling.solve(`:- table ${head}.\n${src}`, q, { answers: 60, limit: 1e6 }), tables = tab.tables.all.map((t) => ({ goal: DM17.goalText(t.goal), rows: t.rows.filter(Boolean).length })); return { calls, tables, run, same: calls.map((c) => c[0]).sort().join() === tables.map((t) => t.goal).sort().join() };
};
Book.sketch('17/tables', {
  title: 'Calls as rows, calls as tables', kind: 'side by side', about: 'Left: the rows of the magic predicates, in the order in which bottom-up evaluation finds them. Right: the tables that the library of Chapter 16 makes for the same program and query. A line connects equal calls.',
  params: { program: { value: 'paths, the edge first', options: Object.keys(DM17.beside) }, turn: { value: false, label: 'rewrite with the goals of each rule in the opposite order' } },
  setup: ({ program, turn }) => ({ src: DM17.beside[program][0], q: DM17.beside[program][1], ...DM17.side(...DM17.beside[program], turn) }),
  draw({ m }) {
    const rules = m.src.split('\n').filter((l) => l.includes(':-')); let o = V.code(24, 20, '?- ' + m.q + '.', 'b', { size: 13 }) + rules.map((t, i) => V.code(24 + (i % 2) * 330, 42 + Math.floor(i / 2) * 16, t, 'mut', { size: 10.5 })).join(''); const y0 = 88; o += V.label(24, y0, 'demand: calls') + V.label(200, y0, 'round') + V.label(400, y0, 'tabling: tables') + V.label(560, y0, 'answers'); const Y = (i) => y0 + 24 + i * 23;
    m.calls.slice(0, 9).forEach(([t, r], i) => { const j = m.tables.findIndex((q) => q.goal === t); o += V.code(24, Y(i), t, j < 0 ? 'acc b' : 'b', { size: 12 }) + V.text(212, Y(i), r ? r : 'given', 'mut', { size: 12 }); if (j >= 0) o += V.line(254, Y(i) - 4, 392, Y(j) - 4, 'mut'); });
    m.tables.slice(0, 9).forEach((t, i) => { const j = m.calls.some((c) => c[0] === t.goal); o += V.code(400, Y(i), t.goal, j ? 'b' : 'acc b', { size: 12 }) + V.text(572, Y(i), t.rows, 'mut', { size: 12 }); }); return V.svg(y0 + 24 + 7 * 23 - 8, o);
  },
  say: ({ m, p }) => m.same ? `The same ${DM17.many(m.calls.length, 'call')} on both sides, in ${m.calls.every((c, i) => c[0] === m.tables[i].goal) ? 'the same order' : 'a different order'}.` : p.turn ? 'The calls differ. The goals were asked in another order, so other values were known.' : 'The calls differ. Tabling keeps a call in which one unknown variable stands twice apart. The letters b and f cannot say that, so demand asks for `path(_,_)`.',
});

/* ------------------------------------------------------------------ 17.10 */
let DM_SHARE = null;
DM17.share = () => DM_SHARE ||= (() => { const src = Array.from({ length: 19 }, (_, i) => `edge(n${i + 1},n${i + 2}).`).join('\n') + '\n' + DM17.edge; const full = Demand.cost(src, 'path(n1,Y)', { full: true }); return { full, rows: Array.from({ length: 20 }, (_, i) => { const s = i + 1, q = `path(n${s},Y)`; return { s, facts: (20 - s) * (21 - s) / 2, off: Demand.cost(src, q), on: Demand.cost(src, q, { supplementary: true }) }; }) }; })();
Book.sketch('17/share', {
  title: 'How much is asked for, and what it costs', kind: 'plot', about: 'A chain of 20 nodes, the path rules with the edge first, and the question path(s,Y). The later s stands in the chain, the fewer path facts are asked for.',
  params: { s: { value: 11, min: 1, max: 20, step: 1, label: 's, the start of the paths' }, unit: { value: 'rule matches', options: ['rule matches', 'work, with indexes'] } },
  setup: () => DM17.share(),
  draw({ m, p }) {
    const u = DM17.units[p.unit], r = m.rows[p.s - 1], pct = (q) => q.facts / 190 * 100, all = m.full[u], top = Math.max(...m.rows.map((q) => Math.max(q.off[u], q.on[u])), all), Yt = u === 'work' ? [200, 400, 600, 800, 1000] : [50, 100, 150, 200];
    let o = V.label(24, 18, 'the chain'); for (let i = 1; i <= 20; i++) { const x = 36 + (i - 1) * 32; if (i < 20) o += V.line(x + 6, 38, x + 26, 38, i >= p.s ? 'acc' : 'mut', { sw: i >= p.s ? 1.6 : 1 }); o += V.circle(x, 38, i === p.s ? 7 : 5, i === p.s ? 'f-acc' : i > p.s ? 'f-sel acc' : 'f-paper mut'); }
    o += V.label(24, 78, 'facts asked for') + V.text(24, 100, `${r.facts} of 190`, 'b', { size: 15 }) + V.text(24, 118, `${Math.round(pct(r))} percent`, 'mut', { size: 12 }) + V.label(24, 146, p.unit); [['everything', all, ''], ['on demand', r.off[u], 'acc'], ['with stored matches', r.on[u], 'mut']].forEach(([t, v, c], i) => { o += V.text(24, 168 + i * 20, t, c, { size: 12 }) + V.text(196, 168 + i * 20, DM17.num(v), 'b ' + c, { a: 'end', size: 13 }); });
    return V.svg(262, o + V.plot({ x: 276, y: 84, w: 262, h: 130, xmin: 0, xmax: 100, ymin: 0, ymax: top, xticks: [0, 25, 50, 75, 100], yticks: Yt, xlab: 'percent of all path facts asked for', ylab: p.unit, series: [{ name: 'on demand', pts: m.rows.map((q) => [pct(q), q.off[u]]).reverse(), cls: 'acc' }, { name: 'stored matches', pts: m.rows.map((q) => [pct(q), q.on[u]]).reverse(), cls: 'mut' }, { name: 'everything', pts: [[0, all], [100, all]], cls: 'ink' }].sort((a, b) => b.pts[b.pts.length - 1][1] - a.pts[a.pts.length - 1][1]) }) + V.line(276 + pct(r) / 100 * 262, 84, 276 + pct(r) / 100 * 262, 214, 'mut dash') + V.circle(276 + pct(r) / 100 * 262, 214 - r.off[u] / top * 130, 3, 'f-acc'));
  },
  say: ({ m, p }) => { const u = DM17.units[p.unit], r = m.rows[p.s - 1], d = m.full[u] - r.off[u]; return `${d > 0 ? `Demand saves ${DM17.num(d)} of ${DM17.num(m.full[u])}.` : d === 0 ? 'Demand saves nothing.' : `Demand costs ${DM17.num(-d)} more than computing everything.`} ${u === 'work' ? 'In this unit every match pays for the additional goal in its rule.' : 'In this unit only the calls themselves are extra.'}`; },
});
