// Chapter 12's interactives: safe rules, matching, deltas, components. The model always comes from lib/12.js.
// Sketch files share one scope in the browser, so everything here hangs on one name.
const DL12 = {
  edges: (es) => es.map((e) => `edge(${e[0]},${e[1]}).`).join('\n') + '\n',
  one: 'path(X,Y) :- edge(X,Y).\npath(X,Y) :- path(X,Z), edge(Z,Y).\n',
  two: 'path(X,Y) :- edge(X,Y).\npath(X,Y) :- path(X,Z), path(Z,Y).\n',
  built: 'built(T) :- source(T).\nbuilt(T) :- needs(T,A,B), built(A), built(B).\n',
  tool: 'source(main).\nsource(util).\nsource(data).\nneeds(lib, util, data).\nneeds(app, lib, main).\nneeds(test, main, lib).\nneeds(pack, app, test).\nneeds(release, data, pack).\n',
  odd: 'odd(X,Y) :- edge(X,Y).\nodd(X,Y) :- even(X,Z), edge(Z,Y).\neven(X,Y) :- odd(X,Z), edge(Z,Y).\nboth(X,Y) :- odd(X,Y), even(X,Y).\nloop(X) :- both(X,X).\n',
  points: 'points(V,O) :- new(V,O).\npoints(V,O) :- assign(V,W), points(W,O).\npoints(V,O) :- load(V,P), points(P,A), holds(A,O).\nholds(A,O) :- store(P,W), points(P,A), points(W,O).\nalias(V,W) :- points(V,O), points(W,O).\n',
  heap: 'new(p, box).\nnew(x, cell).\nassign(q, p).\nstore(p, x).\nload(y, q).\n',
  ring: ['ab', 'bc', 'ca', 'cd'],
  row: (r) => r.join(''),
  num: (n) => n.toLocaleString('en-US'),
};
DL12.programs = {
  'paths': DL12.edges(DL12.ring) + DL12.one,
  'paths, two path goals': DL12.edges(DL12.ring) + DL12.two,
  'what can be built': DL12.tool + DL12.built,
  'odd and even': DL12.edges(DL12.ring) + DL12.odd,
};
// only the versions listed for the rule with two growing goals; every other rule keeps its own
DL12.only = (list) => (rule, growing) => { const grows = rule.body.map((g) => growing.includes(g.rel)); if (grows.filter(Boolean).length < 2) return Datalog.versions(rule, growing); return list.map((v) => { let i = 0; return grows.map((g) => g ? v[i++] : 'all'); }); };

DL12.facts = 'person(ann).\nperson(bob).\nowns(ann,car).\n';
DL12.safeCases = [
  ['pair(X,Y) :- person(X), person(Y).', 'X and Y both occur in the body.'],
  ['likes(X,Y) :- person(X).', 'Y occurs only in the head. Nothing says which values it may have.'],
  ['owner(X) :- owns(X,Y).', 'X occurs in the body. A variable that occurs only in the body, such as Y, does no harm.'],
  ['self(X,X) :- person(X).', 'The head uses X twice, and the body gives it a value.'],
  ['taxed(X,T) :- owns(X,Y), person(X).', 'The body is long, and T is still not in it.'],
  ['rich(yes) :- owns(X,car).', 'The head has no variable at all, so there is nothing to bind.'],
  ['known(X).', 'A fact is a rule with an empty body, so its variable cannot occur there.'],
];
Book.sketch('12/safe', {
  title: 'Does the body give every head variable a value?', kind: 'drill', about: 'The facts are person(ann), person(bob) and owns(ann,car). Decide for each clause whether it is safe.',
  setup: () => DL12.safeCases.map(([text, why]) => {
    const rel = text.slice(0, text.indexOf('(')), p = Datalog.program(DL12.facts + text, { allowUnsafe: true }), loose = Datalog.unsafe(p.rules[p.rules.length - 1]);
    if (!loose.length) return { text, why, ok: true, rows: [...Datalog.record(p).db.get(rel)].map((r) => Datalog.showRow(rel, r)) };
    const size = (src) => [...L.bottomUp(L.instances(L.parseProgram(src)))].filter((f) => f.startsWith(rel)).length;
    return { text, why, ok: false, loose, n: size(DL12.facts + text), more: size(DL12.facts + 'colour(red).\n' + text) };
  }),
  init: () => ({ said: {}, last: null }),
  draw({ m, s }) {
    let o = V.label(24, 18, 'clause') + V.label(330, 18, 'your answer') + V.label(500, 18, 'the check');
    m.forEach((c, i) => {
      const y = 42 + i * 27, a = s.said[i], right = a !== undefined && a === c.ok;
      if (s.last === i) o += V.rect(16, y - 16, 648, 24, 'f-sel');
      o += V.code(24, y, c.text, '', { size: 12 });
      for (const [k, t, x] of [[true, 'safe', 330], [false, 'not safe', 390]]) o += V.rect(x, y - 13, k ? 50 : 72, 19, a === k ? 'f-ink ink' : 'f-paper ink', { act: `say:${i}:${k ? 1 : 0}`, name: `${c.text} ${t}` }) + V.text(x + (k ? 25 : 36), y + 1, t, a === k ? 'f-paper b' : '', { a: 'middle', act: `say:${i}:${k ? 1 : 0}` });
      if (a !== undefined) o += V.text(500, y, right ? (c.ok ? 'right, safe' : `right, ${c.loose[0]} is loose`) : (c.ok ? 'it is safe' : `${c.loose[0]} is not in the body`), right ? 'b' : 'acc b', { size: 12 });
    });
    return V.svg(42 + m.length * 27 - 4, o);
  },
  say: ({ m, s }) => { if (s.last === null) { return 'Look at the head first, then look for each of its variables in the body.'; } const c = m[s.last], n = Object.keys(s.said).length; return `${c.why} ${c.ok ? `The clause gives \`${c.rows.join('`, `')}\`.` : `Read as in Chapter 1, with every constant of the program for ${c.loose[0]}, it gives ${c.n} facts. Add the unrelated fact \`colour(red)\` and it gives ${c.more}.`}${n === m.length ? ` ${m.filter((q, i) => s.said[i] === q.ok).length} of ${m.length} right.` : ''}`; },
  actions: [{ act: 'again', label: 'Start over' }],
  act(a, { s }) { if (a === 'again') { s.said = {}; s.last = null; } if (a.startsWith('say:')) { const [, i, k] = a.split(':'); s.said[+i] = k === '1'; s.last = +i; } },
});

DL12.joinCases = {
  'path(X,Y) :- path(X,Z), edge(Z,Y).': { edge: DL12.ring.map((e) => [...e]), path: DL12.ring.map((e) => [...e]) },
  'two(X,Y) :- edge(X,Z), edge(Z,Y).': { edge: DL12.ring.map((e) => [...e]) },
  'built(T) :- needs(T,A,B), built(A), built(B).': { needs: [['lib', 'util', 'data'], ['app', 'lib', 'main'], ['test', 'main', 'lib'], ['pack', 'app', 'test'], ['release', 'data', 'pack']], built: [['main'], ['util'], ['data'], ['lib']] },
};
// the events of Datalog.join, one per row test: the same loops over the same Datalog.match
DL12.joinEvents = (body, sources) => { const out = []; const go = (env, i, at) => { if (i === body.length) return; sources[i].forEach((row, r) => { const next = Datalog.match(body[i], row, env), here = [...at, r]; out.push({ i, at: here, env, next, full: !!next && i === body.length - 1 }); if (next) go(next, i + 1, here); }); }; go({}, 0, []); return out; };
Book.sketch('12/join', {
  title: 'Matching a rule body, row by row', kind: 'stepper', about: 'Each step is one row test. The goals are tested from left to right, against the rows known at this moment.',
  params: { rule: { value: 'path(X,Y) :- path(X,Z), edge(Z,Y).', options: Object.keys(DL12.joinCases) } },
  setup: ({ rule }) => { const r = Datalog.program(rule).rules[0], db = DL12.joinCases[rule], sources = r.body.map((g) => db[g.rel]); return { r, db, sources, ev: DL12.joinEvents(r.body, sources) }; },
  steps: (m) => m.ev.length, k0: 3,
  draw({ m, k }) {
    const e = m.ev[k - 1], done = m.ev.slice(0, k).filter((q) => q.full), S = 12, gap = m.r.body.length > 2 ? 14 : 60, w = (t) => V.cw(t, S), top = 38 + m.r.vars.length * 17 + 12; let x = 24, o = '', H = 0;
    m.r.body.forEach((g, i) => {
      const txt = m.sources[i].map((r) => Datalog.showRow(g.rel, r)), wide = Math.max(w(Datalog.showGoal(g)), ...txt.map(w)) + 14, env = e ? (i < e.i ? m.ev.slice(0, k).reverse().find((q) => q.i === i).env : i === e.i ? e.env : null) : i ? null : {};
      o += V.label(x, 18, `goal ${i + 1}`) + V.code(x, 38, Datalog.showGoal(g), 'mut', { size: S });
      o += V.code(x, 56, env ? Datalog.showGoal(g, env) : '', 'b', { size: S });
      txt.forEach((t, r) => { const y = 82 + r * 21, cur = e && e.at[i] === r, now = cur && i === e.i; if (cur) o += V.rect(x - 6, y - 14, wide, 19, now && !e.next ? 'f-paper acc' : 'f-sel acc', { sw: now ? 1.8 : 0 }); o += V.code(x, y, t, cur ? 'b' : '', { size: S }); });
      H = Math.max(H, 82 + txt.length * 21); x += wide + gap;
    });
    const envNow = e ? (e.next || e.env) : {}, names = m.r.vars.filter((v) => envNow[v] !== undefined);
    H = Math.max(H, top + 22 + 19 * m.ev.filter((q) => q.full).length); o += V.line(x - 8, 10, x - 8, H - 8, 'hair') + V.label(x + 4, 18, 'variables') + m.r.vars.map((v, i) => V.code(x + 4, 38 + i * 17, `${v} = ${envNow[v] ?? ''}`, names.includes(v) ? 'b' : 'mut', { size: S })).join('');
    o += V.label(x + 4, top + 6, `matches: ${done.length}`); done.forEach((q, i) => { o += V.code(x + 4, top + 26 + i * 19, Datalog.showGoal(m.r.head, q.next), q === e ? 'acc b' : '', { size: S }); });
    return V.svg(H + 4, o);
  },
  say: ({ m, k }) => { if (!k) return 'Nothing has been tested yet. The first goal can be matched with any row of its relation.'; const e = m.ev[k - 1], g = m.r.body[e.i], row = `\`${Datalog.showRow(g.rel, m.sources[e.i][e.at[e.i]])}\``, goal = `\`${Datalog.showGoal(g, e.env)}\``; const end = k === m.ev.length ? ` All rows have been tried: ${m.ev.length} row tests, ${m.ev.filter((q) => q.full).length} matches.` : ''; return (!e.next ? `${row} does not fit ${goal}. The next row is tried.` : e.full ? `${row} fits ${goal}. The whole body holds, so \`${Datalog.showGoal(m.r.head, e.next)}\` follows.` : `${row} fits ${goal}. On to goal ${e.i + 2}, with the variables filled so far.`) + end; },
});

DL12.stepRules = { 'one edge': ['one(X,Y) :- edge(X,Y).', 2], 'two edges': ['two(X,Y) :- edge(X,Z), edge(Z,Y).', 3], 'three edges': ['three(X,Y) :- edge(X,U), edge(U,V), edge(V,Y).', 4] };
DL12.belt = (n, d) => { const e = []; for (let i = 0; i < n; i++) for (let j = 1; j <= d; j++) if (d > 1 || i + j < n) e.push(`edge(n${i},n${(i + j) % n}).`); return e.join('\n') + '\n'; };
Book.sketch('12/instances', {
  title: 'All instances, or only the rows that exist', kind: 'comparison', about: 'One rule on graphs with n nodes. Chapter 1 checks every instance; matching tests rows. The scale is logarithmic.',
  params: { rule: { value: 'two edges', options: Object.keys(DL12.stepRules) }, n: { value: 28, min: 8, max: 40, step: 4, label: 'n, nodes' }, d: { value: 1, min: 1, max: 4, step: 1, label: 'edges leaving each node' } },
  setup: ({ rule, d }) => { const [text, vars] = DL12.stepRules[rule]; return { text, vars, rows: Array.from({ length: 9 }, (_, i) => { const n = 8 + 4 * i, c = Datalog.record(DL12.belt(n, d) + text, { keep: false }).count; return { n, all: n ** vars, tests: c.tests, hits: c.matches }; }) }; },
  draw({ m, p }) {
    const r = m.rows.find((q) => q.n === p.n), max = Math.max(...m.rows.map((q) => Math.max(q.all, q.tests))); let o = V.code(24, 22, m.text, 'b', { size: 12 });
    [['instances to check', r.all, ''], ['row tests', r.tests, 'acc'], ['rule matches', r.hits, 'mut']].forEach(([t, v, c], i) => { o += V.text(24, 58 + i * 42, t, c, { size: 12 }) + V.text(24, 76 + i * 42, DL12.num(v), 'b ' + c, { size: 15 }); });
    return V.svg(230, o + V.plot({ x: 280, y: 46, w: 270, h: 140, logy: true, xmin: 8, xmax: 40, ymin: 4, ymax: max, xticks: [8, 16, 24, 32, 40], yticks: [10, 100, 1000, 10000, 100000, 1000000].filter((t) => t <= max), xlab: 'n', ylab: 'work', mark: p.n, series: [{ name: 'instances', pts: m.rows.map((q) => [q.n, q.all]), cls: 'ink' }, { name: 'row tests', pts: m.rows.map((q) => [q.n, q.tests]), cls: 'acc' }, { name: 'rule matches', pts: m.rows.map((q) => [q.n, q.hits]), cls: 'mut' }] }));
  },
  say: ({ m, p }) => { const r = m.rows.find((q) => q.n === p.n); return `${m.vars} variables over ${p.n} constants give ${DL12.num(r.all)} instances, of which ${DL12.num(r.hits)} have a body that holds. ${r.tests < r.all ? `Matching finds them with ${DL12.num(r.tests)} row tests.` : `Here matching needs ${DL12.num(r.tests)} row tests, which is more: the graph is small and full, and every row is compared with every other.`}`; },
});

DL12.handGraphs = { 'the running graph': DL12.ring, 'a way back': ['ab', 'bc', 'cb', 'bd'], 'two routes': ['ab', 'ac', 'bd', 'cd'], 'one ring': ['ab', 'bc', 'cd', 'da'] };
Book.sketch('12/by-hand', {
  title: 'Every match with a new row, and no other', kind: 'builder', about: 'Rule 2 is path(X,Y) :- path(X,Z), edge(Z,Y). Select a path row, then the edge row to match it with. End the round when no match with a new row is left.',
  params: { graph: { value: 'the running graph', options: Object.keys(DL12.handGraphs) } },
  setup: ({ graph }) => { const e = DL12.handGraphs[graph], run = Datalog.record(DL12.edges(e) + DL12.one); return { e, run, rounds: run.rounds.slice(1).map((r) => ({ old: r.before.path.old.map(DL12.row), delta: r.before.path.delta.map(DL12.row), todo: r.joins[0].matches.map((q) => q.env.X + q.env.Z + q.env.Y) })) }; },
  init: () => ({ r: 0, pick: null, done: [], note: '', total: 0, over: false }),
  draw({ m, s }) {
    const R = m.rounds[Math.min(s.r, m.rounds.length - 1)], known = new Set([...R.old, ...R.delta]); let o = '';
    const cells = (y, title, rows, cls, act) => { o += V.label(24, y, title); if (!rows.length) o += V.text(24, y + 22, 'none', 'mut', { size: 12 }); rows.forEach((r, i) => { const x = 24 + (i % 6) * 56, yy = y + 10 + Math.floor(i / 6) * 25, on = s.pick === r && act === 'p'; o += V.rect(x, yy, 50, 20, on ? 'f-acc acc' : cls, { act: s.over ? undefined : `${act}:${r}`, name: `${act === 'p' ? 'path' : 'edge'}(${r[0]},${r[1]})` }) + V.code(x + 25, yy + 14, `${r[0]},${r[1]}`, on ? 'f-paper b' : '', { a: 'middle', size: 12, act: s.over ? undefined : `${act}:${r}` }); }); };
    cells(20, 'path rows from earlier rounds (old)', R.old, 'f-fill hair', 'p'); cells(110, 'path rows that the last round added (delta)', R.delta, 'f-paper acc', 'p'); cells(180, 'edge rows', m.e, 'f-paper ink', 'e');
    o += V.line(384, 10, 384, 224, 'hair') + V.label(400, 20, s.over ? 'the run is over' : `round ${s.r + 2}: matches made`, s.over ? 'acc' : 'mut');
    s.done.forEach((t, i) => { const nw = !known.has(t[0] + t[2]) && s.done.findIndex((q) => q[0] + q[2] === t[0] + t[2]) === i; o += V.code(400, 42 + i * 19, `path(${t[0]},${t[1]}), edge(${t[1]},${t[2]})`, '', { size: 11 }) + V.code(564, 42 + i * 19, `(${t[0]},${t[2]})`, nw ? 'acc b' : 'mut', { size: 11 }) + V.text(606, 42 + i * 19, nw ? 'new' : 'known', nw ? 'acc b' : 'mut'); });
    return V.svg(236, o + V.text(400, 220, `${m.e.length + s.total} rule matches so far, ${m.e.length} of them in round 1`, 'b', { size: 12 }));
  },
  say: ({ m, s }) => s.note || `Round 1 found ${m.e.length} rows with rule 1. They are the delta of round 2. Select one of them, then an edge that begins where it ends.`,
  actions: [{ act: 'end', label: 'End the round' }, { act: 'one', label: 'Make one match for me' }, { act: 'again', label: 'Start over' }],
  act(a, { s, m }) {
    if (a === 'again') { Object.assign(s, { r: 0, pick: null, done: [], note: '', total: 0, over: false }); return; } if (s.over) return;
    const R = m.rounds[s.r], left = R.todo.filter((t) => !s.done.includes(t)), P = (r) => `path(${r[0]},${r[1]})`, E = (r) => `edge(${r[0]},${r[1]})`;
    const make = (t) => { s.done.push(t); s.total++; s.pick = null; const f = t[0] + t[2]; s.note = `\`${P(t)}\` and \`${E(t.slice(1))}\` give \`${P(f)}\`${[...R.old, ...R.delta].includes(f) ? ', which is known already.' : '.'} That was one rule match.`; };
    if (a === 'one') { if (left.length) make(left[0]); else s.note = 'No match with a new row is left. End the round.'; return; }
    if (a === 'end') { if (left.length) { const t = left[0]; s.note = `Not yet. \`${P(t)}\` is new, and there is an edge that begins with ${t[1]}.`; return; } s.r++; s.done = []; s.pick = null; if (s.r >= m.rounds.length) { s.over = true; s.note = `The last round added nothing, so the run is over: ${m.e.length + s.total} rule matches for ${m.run.db.get('path').size} path rows.`; } else s.note = `Round ${s.r + 2}. The old delta has joined the old rows, and the rows you found are the new delta.`; return; }
    const r = a.slice(2);
    if (a[0] === 'p') { if (R.old.includes(r)) { s.pick = null; s.note = `\`${P(r)}\` is old. It was matched with every edge in the round after it was found, and the edges have not changed.`; } else { s.pick = r; s.note = `\`${P(r)}\` is selected. Which edge begins with ${r[1]}?`; } return; }
    if (!s.pick) { s.note = 'Select a path row first.'; return; }
    if (s.pick[1] !== r[0]) { s.note = `\`${P(s.pick)}\` ends in ${s.pick[1]} and \`${E(r)}\` begins with ${r[0]}. Z cannot be both.`; return; }
    const t = s.pick + r[1]; if (s.done.includes(t)) { s.note = 'You have made this match already in this round.'; return; } make(t);
  },
});

DL12.blockRun = (program, on) => Datalog.record(DL12.programs[program], { versions: DL12.only([['delta', 'delta'], ['delta', 'old'], ['old', 'delta']].filter((_, i) => on[i])) });
Book.sketch('12/blocks', {
  title: 'Which pairs of rows does a round look at?', kind: 'explorer', about: 'Rows for the first growing goal downward, rows for the second across. A cell is a pair of rows; a mark in it is a pair that fits.',
  params: { program: { value: 'paths, two path goals', options: ['paths, two path goals', 'what can be built'] }, nn: { value: true, label: 'match new with new' }, no: { value: false, label: 'match new with old' }, on: { value: false, label: 'match old with new' } },
  setup: (p) => {
    const rel = p.program === 'what can be built' ? 'built' : 'path', run = DL12.blockRun(p.program, [p.nn, p.no, p.on]), full = Datalog.record(DL12.programs[p.program]), when = (r) => { const w = new Map(); r.rounds.forEach((q) => q.added.forEach((a) => w.set(a.row.join(), q.n))); return w; };
    const all = [...full.db.get(rel)], need = rel === 'built' ? [...full.db.get('needs')].map(([t, a, b]) => [a, b, t]) : null, fits = (a, b) => need ? (need.find((q) => q[0] === a[0] && q[1] === b[0]) || [])[2] : a[1] === b[0] ? a[0] + ',' + b[1] : undefined;
    return { rel, run, all, when: when(run), fits, max: Math.max(...full.rounds.map((r) => r.before[rel].old.length + r.before[rel].delta.length)) };
  },
  steps: (m) => m.run.rounds.length - 1, k0: 'last',
  draw({ m, p, k }) {
    const R = m.run.rounds[k], { old, delta } = R.before[m.rel], rows = [...old, ...delta], S = Math.min(19, 228 / m.max), x0 = 88, y0 = 52, short = (r) => m.rel === 'path' ? r.join('') : r[0], q = (r) => m.when.get(r.join()), done = (a, b, n) => { const A = q(a), B = q(b); if (Math.max(A, B) + 1 !== n) return false; return A === B ? p.nn : A > B ? p.no : p.on; };
    let o = V.label(24, 18, `round ${k + 1}`, 'acc') + V.text(90, 18, k ? `${old.length} old rows, ${delta.length} new` : 'no row is known when it begins', '', { size: 12 }), lost = 0, hits = 0; const n = old.length, e = rows.length, box = (i, j, h, w, cls, sw) => h && w ? V.rect(x0 + j * S, y0 + i * S, w * S, h * S, cls, { sw }) : '';
    o += box(0, 0, n, n, 'f-fill hair') + (p.nn ? '' : box(n, n, e - n, e - n, 'f-fill2 hair')) + (p.no ? '' : box(n, 0, e - n, n, 'f-fill2 hair')) + (p.on ? '' : box(0, n, n, e - n, 'f-fill2 hair'));
    for (let i = 0; i <= e && e; i++) o += V.line(x0, y0 + i * S, x0 + e * S, y0 + i * S, 'hair') + V.line(x0 + i * S, y0, x0 + i * S, y0 + e * S, 'hair');
    o += (p.nn ? box(n, n, e - n, e - n, 'acc', 2) : '') + (p.no ? box(n, 0, e - n, n, 'acc', 2) : '') + (p.on ? box(0, n, n, e - n, 'acc', 2) : '');
    rows.forEach((a, i) => { o += V.code(x0 - 6, y0 + i * S + S / 2 + 4, short(a), i >= n ? 'acc b' : '', { a: 'end', size: 10.5 }) + V.code(x0 + i * S + S / 2, y0 - 6, m.rel === 'path' ? short(a) : i + 1, i >= n ? 'acc b' : '', { a: 'middle', size: 10 }); if (m.rel !== 'path') o += V.text(20, y0 + i * S + S / 2 + 4, i + 1, 'mut', { size: 10 }); });
    rows.forEach((a, i) => rows.forEach((b, j) => { if (m.fits(a, b) === undefined) return; const cx = x0 + j * S + S / 2, cy = y0 + i * S + S / 2, now = i >= n || j >= n, made = now ? (i >= n && j >= n ? p.nn : i >= n ? p.no : p.on) : done(a, b, Math.max(q(a), q(b)) + 1); if (made) { if (now) hits++; o += V.rect(cx - 4, cy - 4, 8, 8, now ? 'f-acc' : 'f-mut'); } else { lost++; o += V.line(cx - 4, cy - 4, cx + 4, cy + 4, 'acc', { sw: 1.8 }) + V.line(cx - 4, cy + 4, cx + 4, cy - 4, 'acc', { sw: 1.8 }); } }));
    const x1 = 400, last = k === m.run.rounds.length - 1, have = new Set([...rows, ...R.added.map((a) => a.row)].map((r) => r.join())), fresh = new Set(R.added.map((a) => a.row.join()));
    o += V.label(x1, 18, `${m.rel} rows after round ${k + 1}`);
    if (m.rel === 'path') o += V.grid(x1 + 34, 62, 'abcd', 'abcd', 28, (x, y) => { const f = `${x},${y}`, h = have.has(f); return { cls: fresh.has(f) ? 'f-acc ink' : h ? 'f-ink ink' : 'f-paper hair', t: !h && last && m.all.some((r) => r.join() === f) ? '?' : '', tcls: 'acc b', name: f }; }, { rowName: 'from', colName: 'to' });
    else m.all.forEach((r, i) => { const h = have.has(r.join()); o += V.rect(x1, 36 + i * 18, 11, 11, fresh.has(r.join()) ? 'f-acc ink' : h ? 'f-ink ink' : 'f-paper hair') + V.code(x1 + 20, 46 + i * 18, r[0], h ? '' : last ? 'acc b' : 'mut', { size: 11 }) + (!h && last ? V.text(x1 + 84, 46 + i * 18, 'missing', 'acc') : ''); });
    const y2 = 206, key = (y, d, t) => d(x1, y) + V.text(x1 + 18, y + 9, t, 'mut'); m.lost = lost; m.hits = hits;
    o += key(y2, (x, y) => V.rect(x + 1, y + 1, 8, 8, 'f-acc'), 'a match made in this round') + key(y2 + 18, (x, y) => V.rect(x + 1, y + 1, 8, 8, 'f-mut'), 'a match made in an earlier round') + key(y2 + 36, (x, y) => V.line(x + 1, y + 1, x + 9, y + 9, 'acc', { sw: 1.8 }) + V.line(x + 1, y + 9, x + 9, y + 1, 'acc', { sw: 1.8 }), 'a match that is never made');
    return V.svg(292, o);
  },
  say: ({ m, k }) => { const have = m.run.db.get(m.rel).size, miss = m.all.length - have, last = k === m.run.rounds.length - 1; if (!k) return 'In round 1 only the rule without a growing goal finds anything. Its rows are the delta of round 2.'; return `${m.hits} match${m.hits === 1 ? '' : 'es'} in the outlined blocks. ${m.lost ? `${m.lost} pair${m.lost === 1 ? '' : 's'} would fit and ${m.lost === 1 ? 'is' : 'are'} never matched.` : 'No pair that fits has been left out.'} ${last ? (miss ? `The run has stopped with ${have} of ${m.all.length} rows.` : `The run has found all ${m.all.length} rows.`) : ''}`; },
});

DL12.faults = [['delta', 'delta'], ['delta', 'old'], ['old', 'delta']]; DL12.faultNames = ['new A with new B', 'new A with old B', 'old A with new B'];
DL12.faultCase = (c) => {
  for (let t = 0; t < 500; t++) {
    const r = L.rng(c * 131 + t * 17 + 5), names = ['a', 'b', 'c'], needs = [], fault = (c * 2 + 2) % 3;
    for (const n of 'defghij') { const pool = names.slice(-5), A = pool[Math.floor(r() * pool.length)]; let B = A; while (B === A) B = pool[Math.floor(r() * pool.length)]; needs.push([n, A, B]); names.push(n); }
    const src = 'source(a).\nsource(b).\nsource(c).\n' + needs.map((q) => `needs(${q.join(',')}).`).join('\n') + '\n' + DL12.built, run = Datalog.record(src, { versions: DL12.only(DL12.faults.filter((_, i) => i !== fault)) }), when = new Map(); run.rounds.forEach((q) => q.added.forEach((a) => when.set(a.row[0], q.n)));
    const clue = needs.filter(([n, A, B]) => !when.has(n) && when.has(A) && when.has(B));
    if (clue.length && (!fault || (when.size >= 6 && when.size <= 9))) return { needs, fault, when, clue, src };
  }
};
Book.sketch('12/forgotten', {
  title: 'Which combination was forgotten?', kind: 'puzzle', about: 'An evaluator for built(T) :- needs(T,A,B), built(A), built(B) leaves out one of the three combinations. Some targets are never built.',
  params: { n: { value: 1, min: 1, max: 12, step: 1, label: 'case' } }, setup: ({ n }) => DL12.faultCase(n), init: () => ({ said: null, tried: [] }),
  draw({ m, s }) {
    const open = s.said === m.fault; let o = V.label(24, 18, 'goal needs(T,A,B)') + V.label(190, 18, 'T is built') + (open ? V.label(300, 18, 'A') + V.label(370, 18, 'B') : '') + V.label(452, 18, 'sources'); const at = (n) => m.when.has(n) ? `round ${m.when.get(n)}` : 'never';
    m.needs.forEach((q, i) => { const y = 42 + i * 24, w = at(q[0]), key = open && m.clue.includes(q); if (key) o += V.rect(16, y - 15, 410, 21, 'f-sel'); o += V.code(24, y, `needs(${q.join(',')})`, 'b', { size: 13 }) + V.text(190, y, w, w === 'never' ? 'acc b' : '', { size: 13 }); if (open) o += V.text(300, y, at(q[1]), key ? 'b' : 'mut', { size: 12 }) + V.text(370, y, at(q[2]), key ? 'b' : 'mut', { size: 12 }); });
    o += V.text(452, 42, 'a, b and c are built in round 1.', '', { size: 12 }) + V.label(452, 72, 'what was left out?'); DL12.faultNames.forEach((t, i) => { const on = s.said === i, no = s.tried.includes(i) && i !== m.fault; o += V.rect(452, 82 + i * 30, 176, 24, on && open ? 'f-ink ink' : no ? 'f-fill2 hair' : 'f-paper ink', { act: 'say:' + i, name: t }) + V.text(540, 98 + i * 30, t, on && open ? 'f-paper b' : no ? 'mut' : '', { a: 'middle', size: 12, act: 'say:' + i }); });
    return V.svg(42 + 6 * 24 + 14, o);
  },
  say: ({ m, s }) => { if (s.said === null) return 'Look for a target that is never built although both of its parts are. In which rounds were the parts built?'; const [t, A, B] = m.clue[0], a = m.when.get(A), b = m.when.get(B), first = Math.max(a, b) + 1; if (s.said === m.fault) return `Right. Take \`needs(${t},${A},${B})\`: ${A} was built in round ${a} and ${B} in round ${b}. So ${t} was due in round ${first}, by matching ${DL12.faultNames[m.fault]}.`; return `No. Take \`needs(${t},${A},${B})\`. Its match became possible in round ${first}. Which of ${A} and ${B} was new at that moment, and which was old?`; },
  actions: [{ act: 'next', label: 'Next case' }],
  act(a, { s, p, set }) { if (a === 'next') { set({ n: p.n % 12 + 1 }); return; } if (a.startsWith('say:')) { s.said = +a.slice(4); if (!s.tried.includes(s.said)) s.tried.push(s.said); } },
});

DL12.flat = (run) => { const ev = []; run.rounds.forEach((R, r) => { ev.push({ r, j: -1, q: -1, kind: 'round' }); R.joins.forEach((J, j) => { ev.push({ r, j, q: -1, kind: 'join' }); J.matches.forEach((_, q) => ev.push({ r, j, q, kind: 'match' })); }); }); ev.push({ r: run.rounds.length - 1, j: -2, q: -1, kind: 'end' }); return ev; };
Book.sketch('12/evaluator', {
  title: 'Semi-naive evaluation, match by match', kind: 'stepper', about: 'Left: the rules, and the version being matched. Right: the three parts of every relation that is growing now. A step is one rule match, or the start of a version or a round.',
  params: { program: { value: 'paths, two path goals', options: ['paths', 'paths, two path goals', 'what can be built', 'odd and even'] } },
  setup: ({ program }) => { const run = Datalog.record(DL12.programs[program]), ev = DL12.flat(run); return { run, ev, rules: run.program.rules }; },
  steps: (m) => m.ev.length - 1, k0: 16,
  draw({ m, k }) {
    const e = m.ev[k], R = m.run.rounds[e.r], J = R.joins[e.j], M = J && J.matches[e.q], S = 10.5; let o = V.label(24, 18, `round ${R.n}`, 'acc') + V.label(24, 40, 'rules'), y = 60;
    for (const r of m.rules) {
      const inside = R.rels.includes(r.head.rel), cur = J && J.rule === r, vs = R.joins.filter((q) => q.rule === r); if (cur) o += V.rect(16, y - 13, 298, 17, 'f-sel');
      o += V.text(30, y, r.n, cur ? 'acc b' : 'mut', { a: 'end', size: 10 }) + V.code(38, y, V.cut(r.text, 45), inside ? (cur ? 'b' : '') : 'mut', { size: 10 }); y += 17;
      vs.forEach((q) => { const on = q === J; o += V.text(46, y, on ? '▶' : '', 'acc', { size: 10 }) + V.code(60, y, q.version.join(', '), on ? 'acc b' : 'mut', { size: 10 }); y += 15; }); y += 5;
    }
    const ruleH = 60 + m.rules.length * 22 + 15 * Math.max(...m.run.rounds.map((q) => q.joins.length)), x = 326, tag = (rel, r) => r.join(','), wide = (rel) => Math.max(...[...m.run.db.get(rel)].map((r) => V.cw(tag(rel, r), S))) + 10;
    const upto = new Map(R.rels.map((r) => [r, []])); R.joins.forEach((q, j) => q.matches.forEach((t, i) => { if (t.isNew && (e.kind === 'end' || j < e.j || (j === e.j && i <= e.q))) upto.get(q.rule.head.rel).push(t.row); }));
    let yy = 18; const comps = m.run.rounds.map((q) => q.rels), H = (rel) => Math.max(1, Math.ceil(m.run.db.get(rel).size / Math.max(1, Math.floor(122 / wide(rel))))) * 16 + 12, tallest = Math.max(...comps.map((c) => c.reduce((a, r) => a + 34 + H(r), 0)));
    for (const rel of R.rels) {
      const b = R.before[rel], h = H(rel), w = wide(rel); o += V.code(x, yy, rel, 'b', { size: 12 });
      [['old', b.old, 'f-fill hair', 130], ['delta', b.delta, 'f-paper acc', 98], ['next', upto.get(rel), 'f-paper ink', 98]].reduce((xx, [t, rows, cls, bw]) => { o += V.text(xx, yy + 16, t, 'mut') + V.rect(xx, yy + 21, bw, h, cls); const n = Math.max(1, Math.floor((bw - 8) / w)); rows.forEach((r, i) => { const cur = t === 'next' && M && M.isNew && i === rows.length - 1 && J.rule.head.rel === rel; o += V.code(xx + 6 + (i % n) * w, yy + 21 + 15 + Math.floor(i / n) * 16, tag(rel, r), cur ? 'acc b' : '', { size: S }); }); return xx + bw + 6; }, x);
      yy += 34 + h;
    }
    const base = Math.max(ruleH, tallest) + 12; o += V.line(16, base, 664, base, 'hair') + V.label(24, base + 20, 'the match');
    if (M) o += V.code(110, base + 20, J.rule.body.map((g) => Datalog.showGoal(g, M.env)).join(', '), '', { size: 12 }) + V.text(110, base + 40, 'gives', 'mut', { size: 12 }) + V.code(146, base + 40, Datalog.showRow(J.rule.head.rel, M.row), 'b', { size: 12 }) + V.text(146 + V.cw(Datalog.showRow(J.rule.head.rel, M.row)) + 10, base + 40, M.isNew ? 'new' : 'known already', M.isNew ? 'acc b' : 'mut', { size: 12 });
    const made = m.ev.slice(0, k + 1).filter((q) => q.kind === 'match').length; return V.svg(base + 50, o + V.text(664, base + 40, `${made} of ${m.run.count.matches} matches`, 'b', { a: 'end', size: 12 }));
  },
  say: ({ m, k }) => { const e = m.ev[k], R = m.run.rounds[e.r], J = R.joins[e.j]; if (e.kind === 'end') return `The last round added nothing. The run is over after ${m.run.count.matches} rule matches in ${m.run.count.rounds} rounds.`; if (e.kind === 'round') return R.first ? `${R.rels.map((r) => `\`${r}\``).join(' and ')}: round ${R.n} matches every rule once, against all rows known.` : `Round ${R.n} begins. What the last round found is now delta, and the delta before it has joined old.`; const names = J.version.map((v, i) => `\`${J.rule.body[i].rel}\` from ${v}`).join(', '); if (e.kind === 'join') return `Rule ${J.rule.n}, with ${names}.${J.matches.length ? '' : ' No row fits.'}`; const M = J.matches[e.q]; return M.isNew ? `A new row. It goes into next and waits there until the round is over.` : `A row that is known already. The set does not take it twice, but the match has been paid for.`; },
});

/* the dependency graph, drawn in layers: inputs first, then each component right of everything it needs */
DL12.levels = (p) => {
  const comps = Datalog.components(p), level = new Map([...p.input].map((r) => [r, 0])), needs = (rels) => comps.length ? [...new Set(p.rules.filter((r) => rels.includes(r.head.rel)).flatMap((r) => r.body.map((g) => g.rel)))].filter((r) => !rels.includes(r)) : [];
  for (const c of comps) { const l = 1 + Math.max(0, ...needs(c.rels).map((r) => level.get(r) || 0)); c.rels.forEach((r) => level.set(r, l)); }
  return { comps, level, depth: Math.max(1, ...level.values()) };
};
DL12.depGraph = (p, { x = 60, w = 560, h = 190, y = 14, sel, act, mark = () => '' } = {}) => {
  const { comps, level, depth } = DL12.levels(p), at = new Map(), cols = Array.from({ length: depth + 1 }, () => []); for (const r of p.input) cols[0].push([r]); for (const c of comps) cols[level.get(c.rels[0])].push(c.rels);
  cols.forEach((col, l) => { const n = col.reduce((a, g) => a + g.length, 0), step = Math.min(44, (h - 10) / Math.max(1, n)); let i = 0; for (const g of col) for (const r of g) at.set(r, [x + l * (w / depth), y + h / 2 + (i++ - (n - 1) / 2) * step]); });
  const W = (r) => V.cw(r, 12) + 16; let o = ''; const rest = sel && p.derived.has(sel) ? Datalog.restsOn(p).get(sel) : new Set(sel ? [sel] : []);
  for (const c of comps) if (c.rels.length > 1) { const ys = c.rels.map((r) => at.get(r)[1]), ww = Math.max(...c.rels.map(W)); o += V.rect(at.get(c.rels[0])[0] - ww / 2 - 30, Math.min(...ys) - 19, ww + 60, Math.max(...ys) - Math.min(...ys) + 38, 'mut dash'); }
  const seen = new Set();
  for (const r of p.rules) for (const g of r.body) {
    const a = g.rel, b = r.head.rel, k = a + ' ' + b; if (seen.has(k)) continue; seen.add(k); const [ax, ay] = at.get(a), [bx, by] = at.get(b), hot = sel && rest.has(b) && (rest.has(a) || p.input.has(a)), cls = hot ? 'acc' : 'ink', arrow = hot ? 'ara' : true, q = { arrow, sw: hot ? 1.8 : 1.1 };
    if (a === b) { const s = ax + W(a) / 2; o += V.path(`M${V.n(s)},${V.n(ay - 6)} h12 v12 h-10`, cls, q); continue; }
    const same = comps.some((c) => c.rels.includes(a) && c.rels.includes(b));
    if (same) { const dn = by > ay, off = dn ? -7 : 7; o += V.line(ax + off, ay + (dn ? 11 : -11), bx + off, by + (dn ? -12 : 12), cls, q); continue; }
    if (level.get(b) - level.get(a) > 1 && depth > 2) { const up = ay <= y + h / 2 ? -1 : 1; o += V.path(`M${V.n(ax + W(a) / 2 - 6)},${V.n(ay + up * 11)} Q${V.n((ax + bx) / 2)},${V.n(ay + up * 58)} ${V.n(bx - 8)},${V.n(by + up * 13)}`, cls, q); continue; }
    o += V.line(ax + W(a) / 2 + 1, ay, bx - W(b) / 2 - 2, by + Math.max(-7, Math.min(7, (ay - by) / 8)), cls, q);
  }
  for (const [r, [cx, cy]] of at) { const m = mark(r), inp = p.input.has(r); o += V.rect(cx - W(r) / 2, cy - 11, W(r), 22, m || (inp ? 'f-fill hair' : 'f-paper ink'), { act: act && act(r), name: r, sw: sel === r ? 2.2 : 1 }) + V.code(cx, cy + 4, r, /f-ink|f-acc/.test(m) ? 'f-paper b' : sel === r ? 'b' : '', { a: 'middle', size: 12, act: act && act(r) }); }
  return o;
};
DL12.layers = {
  'odd and even': DL12.edges(DL12.ring) + DL12.odd,
  'rings and exits': DL12.edges(DL12.ring) + 'start(a).\n' + DL12.one + 'reach(X) :- start(X).\nreach(Y) :- reach(X), edge(X,Y).\nring(X) :- path(X,X).\nenter(X) :- ring(X), reach(X).\nexit(X,Y) :- enter(X), path(X,Y).\n',
  'what variables point to': DL12.heap + DL12.points,
};
Book.sketch('12/components', {
  title: 'What has to be finished first?', kind: 'map', about: 'An arrow leads from a relation to one whose rules use it. A dashed box holds relations that need each other. Shaded relations are input.',
  params: { program: { value: 'odd and even', options: Object.keys(DL12.layers) } },
  setup: ({ program }) => { const p = Datalog.program(DL12.layers[program]), run = Datalog.record(p); return { p, run, comps: Datalog.components(p), rests: Datalog.restsOn(p) }; }, init: () => ({ sel: null, done: [], note: '' }),
  draw({ m, s }) {
    const g = DL12.depGraph(m.p, { h: 160, y: 8, sel: s.sel, act: (r) => m.p.derived.has(r) ? 'go:' + r : undefined, mark: (r) => s.done.includes(r) ? 'f-ink ink' : '' }), rules = s.sel ? m.p.rules.filter((r) => m.comps.find((c) => c.rels.includes(s.sel)).rels.includes(r.head.rel)) : [];
    let o = g + V.line(16, 182, 664, 182, 'hair') + V.label(24, 202, s.sel ? 'rules of the selected component' : 'nothing selected yet') + V.label(500, 202, 'finished, in order'); rules.slice(0, 4).forEach((r, i) => { o += V.code(24, 222 + i * 17, r.text, '', { size: 11 }); });
    m.comps.filter((c) => s.done.includes(c.rels[0])).sort((a, b) => s.done.indexOf(a.rels[0]) - s.done.indexOf(b.rels[0])).forEach((c, i) => { o += V.code(500, 222 + i * 17, `${i + 1}. ${c.rels.join(', ')}`, '', { size: 11 }); }); return V.svg(300, o);
  },
  say: ({ s }) => s.note || 'Which derived relation can be evaluated first? Select it.',
  actions: [{ act: 'order', label: 'Show the order of the evaluator' }, { act: 'again', label: 'Start over' }],
  act(a, { s, m }) {
    if (a === 'again') { Object.assign(s, { sel: null, done: [], note: '' }); return; }
    if (a === 'order') { s.done = m.comps.flatMap((c) => c.rels); s.sel = null; s.note = `The evaluator takes ${m.comps.map((c) => `\`${c.rels.join(' + ')}\``).join(', then ')}. Another order is right too if no arrow between them leads backward.`; return; }
    if (!a.startsWith('go:')) return; const r = a.slice(3), c = m.comps.find((q) => q.rels.includes(r)); s.sel = r; const wait = [...m.rests.get(r)].filter((q) => !c.rels.includes(q) && !s.done.includes(q)), R = m.run.rounds.filter((q) => q.rels.includes(r)), n = R.reduce((t, q) => t + q.joins.reduce((u, j) => u + j.matches.length, 0), 0);
    if (s.done.includes(r)) { s.note = `\`${r}\` is finished. Red arrows show everything it rests on.`; return; } if (wait.length) { s.note = `Not yet: \`${r}\` rests on \`${wait.join('`, `')}\`, and rows may still be added there.`; return; }
    s.done.push(...c.rels); s.note = `${c.rels.length > 1 ? `\`${c.rels.join('` and `')}\` need each other, so they are evaluated together` : `\`${r}\` is evaluated`}: ${R.length} round${R.length === 1 ? '' : 's'}, ${n} rule match${n === 1 ? '' : 'es'}.${s.done.length === m.p.derived.size ? ' Everything is finished.' : ''}`;
  },
});

DL12.big = { 'a chain': (n) => Array.from({ length: n - 1 }, (_, i) => `edge(n${i},n${i + 1}).`).join('\n') + '\n', 'a ring': (n) => Array.from({ length: n }, (_, i) => `edge(n${i},n${(i + 1) % n}).`).join('\n') + '\n' };
DL12.workCache = {};
Book.sketch('12/work', {
  title: 'What the wording of a rule costs', kind: 'race', about: 'All path rows of a graph with n nodes, with two methods and two ways to write the recursive rule. The unit is the rule match.',
  params: { graph: { value: 'a chain', options: Object.keys(DL12.big) }, n: { value: 12, min: 4, max: 20, step: 2, label: 'n, nodes' } },
  setup: ({ graph }) => DL12.workCache[graph] ||= Array.from({ length: 9 }, (_, i) => { const n = 4 + 2 * i, f = (r, method) => Datalog.record(DL12.big[graph](n) + r, { method, keep: false }).count; return { n, one: [f(DL12.one, 'naive'), f(DL12.one)], two: [f(DL12.two, 'naive'), f(DL12.two)] }; }),
  draw({ m, p }) {
    const r = m.find((q) => q.n === p.n), max = Math.max(...m.map((q) => Math.max(q.two[0].matches, q.one[0].matches))); let o = V.label(24, 20, 'recursive rule') + V.label(200, 20, 'naive') + V.label(268, 20, 'semi-naive') + V.label(348, 20, 'rounds');
    [['one', 'path, then edge'], ['two', 'path, then path']].forEach(([k, t], i) => { const y = 50 + i * 38; o += V.text(24, y, t, 'b', { size: 12 }) + V.text(236, y, DL12.num(r[k][0].matches), '', { a: 'end', size: 13 }) + V.text(326, y, DL12.num(r[k][1].matches), 'acc b', { a: 'end', size: 13 }) + V.text(388, y, r[k][1].rounds, '', { a: 'end', size: 13 }) + V.line(24, y + 14, 390, y + 14, 'hair'); });
    o += V.text(24, 140, `path rows found: ${DL12.num(r.one[1].facts)}`, '', { size: 12 }) + V.line(24, 161, 48, 161, 'ink', { sw: 1.8 }) + V.text(54, 165, 'naive', 'mut') + V.line(120, 161, 144, 161, 'acc', { sw: 1.8 }) + V.text(150, 165, 'semi-naive', 'mut') + V.line(24, 183, 48, 183, 'mut', { sw: 1.8 }) + V.text(54, 187, 'path, then edge', 'mut') + V.line(160, 183, 184, 183, 'mut dash', { sw: 1.8 }) + V.text(190, 187, 'path, then path', 'mut');
    const ps = (k, j) => m.map((q) => [q.n, q[k][j].matches]), tick = [1000, 2000, 5000, 10000].filter((t) => t <= max).slice(-2);
    return V.svg(210, o + V.plot({ x: 456, y: 26, w: 196, h: 140, xmin: 4, xmax: 20, ymin: 0, ymax: max, xticks: [4, 8, 12, 16, 20], yticks: tick, xlab: 'n', ylab: 'rule matches', mark: p.n, labels: false, series: [{ name: '', pts: ps('one', 0), cls: 'ink' }, { name: '', pts: ps('two', 0), cls: 'ink', dash: true }, { name: '', pts: ps('one', 1), cls: 'acc' }, { name: '', pts: ps('two', 1), cls: 'acc', dash: true }] }));
  },
  say: ({ m, p }) => { const r = m.find((q) => q.n === p.n), a = r.one[1], b = r.two[1]; return `The rule with two path goals needs ${b.rounds} rounds instead of ${a.rounds}, and ${DL12.num(b.matches)} rule matches instead of ${DL12.num(a.matches)}. Both find the same ${DL12.num(a.facts)} rows.`; },
});
globalThis.DL12 = DL12;
