// Chapter 1's interactives. Each is a pure drawing over lib/logic.js.
Book.sketch('01/clause-reader', {
  title: 'Read a clause, piece by piece', kind: 'explorer',
  about: 'Select any piece of a clause to see what it is called and what it says.',
  params: { clause: { value: 'path(X,Y) :- path(X,Z), edge(Z,Y).', options: ['edge(a,b).', 'path(X,Y) :- edge(X,Y).', 'path(X,Y) :- path(X,Z), edge(Z,Y).', '?- path(a,Y).'] } },
  setup: ({ clause }) => {
    const toks = clause.match(/\?-|:-|[A-Za-z]+|\s+|./g), neck = toks.indexOf(':-'), q = toks[0] === '?-';
    return { q, neck, toks: toks.map((t, i) => ({ t, i, k: t === ':-' ? 'neck' : t === '?-' ? 'ask' : /^[A-Z]/.test(t) ? 'var' : /^[a-z]/.test(t) ? (toks[i + 1] === '(' ? 'rel' : 'const') : t === '.' ? 'stop' : t === ',' && toks.slice(0, i).filter((c) => c === '(').length === toks.slice(0, i).filter((c) => c === ')').length ? 'and' : 'mark' })) };
  },
  init: (m) => ({ sel: m.toks.findIndex((t) => t.k === (m.neck > 0 ? 'neck' : 'rel')) }),
  draw({ m, s, p }) {
    const S = 19, w = V.cw('0', S), x0 = 24, sel = m.toks[s.sel] || m.toks[0]; let x = x0, o = '';
    const pos = m.toks.map((t) => { const at = x; x += t.t.length * w; return at; });
    if (m.neck > 0) o += V.label(pos[0], 26, 'head') + V.line(pos[0], 32, pos[m.neck] - w, 32, 'mut') + V.label(pos[m.neck + 1] + w, 26, 'body') + V.line(pos[m.neck + 1] + w, 32, x - w, 32, 'mut');
    else o += V.label(pos[0] + (m.q ? 3 * w : 0), 26, m.q ? 'goal' : 'head, with no body');
    m.toks.forEach((t, i) => { if (!t.t.trim()) return; const same = i === s.sel || (sel.k === 'var' && t.t === sel.t) || (sel.k === 'const' && t.t === sel.t); if (same) o += V.rect(pos[i] - 2, 40, t.t.length * w + 4, 28, 'f-sel'); o += V.text(pos[i], 60, t.t, 'mono' + (same ? ' acc b' : ''), { size: S, act: t.k === 'mark' ? undefined : 'tok:' + i, name: t.t }); });
    const says = { neck: ['the neck, written :-', 'Read it as "if". What stands on its left holds whenever everything on its right holds.'], ask: ['the query prompt, written ?-', 'It turns what follows into a question. A query states nothing; it asks for facts that fit.'], var: ['a variable: ' + sel.t, `A name that begins with a capital letter stands for any constant. Within one clause, every ${sel.t} stands for the same one.`], rel: ['a relation name: ' + sel.t, `It says which relation the arguments are in. ${sel.t}(…, …) with two arguments is a different relation from ${sel.t} with three.`], const: ['a constant: ' + sel.t, 'A name that begins with a small letter stands for one particular thing, here a node of the graph.'], stop: ['the full stop', 'It ends the clause. Without it, the next clause would be read as part of this one.'], and: ['the comma between goals', 'Read it as "and". Every goal in the body has to hold, and it does not matter here in which order they are written.'] }[sel.k] || ['', ''];
    o += V.text(24, 98, says[0], 'b', { size: 13 }); V.wrap(says[1], 98).forEach((l, i) => { o += V.text(24, 117 + i * 16, l, '', { size: 12 }); });
    const reading = { 'edge(a,b).': 'There is an edge from a to b.', 'path(X,Y) :- edge(X,Y).': 'For any X and Y: there is a path from X to Y if there is an edge from X to Y.', 'path(X,Y) :- path(X,Z), edge(Z,Y).': 'For any X, Y and Z: there is a path from X to Y if there is a path from X to Z and an edge from Z to Y.', '?- path(a,Y).': 'For which Y is there a path from a to Y?' }[p.clause];
    return V.svg(188, o + V.label(24, 152, 'the whole clause') + V.text(24, 172, reading, 'it', { size: 12 }));
  },
  act(a, { s }) { if (a.startsWith('tok:')) s.sel = +a.slice(4); },
});

Book.sketch('01/instances', {
  title: 'One rule, sixty-four instances', kind: 'explorer',
  about: 'Every way to replace X, Y and Z in path(X,Y) :- path(X,Z), edge(Z,Y) by the four nodes. Filled cells are instances whose body holds.',
  params: { known: { value: 'paths of one edge', options: ['no path yet', 'paths of one edge', 'paths of up to two edges', 'all paths'], label: 'path facts known so far' } },
  setup: ({ known }) => { const [v, e] = L.GRAPHS.cycle, r = L.runBottomUp(L.graphRules(v, e)); return { v: [...v], set: r.rounds[['no path yet', 'paths of one edge', 'paths of up to two edges', 'all paths'].indexOf(known)] }; },
  init: () => ({ x: 'a', y: 'c', z: 'b' }),
  draw({ m, s }) {
    let o = '', fired = 0; const S = 25;
    m.v.forEach((z, b) => {
      const x0 = 52 + b * 160;
      o += V.text(x0 + 50, 16, `Z = ${z}`, 'b', { a: 'middle', size: 12 }) + V.grid(x0, 54, m.v, m.v, S, (x, y) => { const p = m.set.has(`path(${x},${z})`), e = m.set.has(`edge(${z},${y})`), on = s.x === x && s.y === y && s.z === z; if (p && e) fired++; return { cls: `${p && e ? 'f-ink' : p || e ? 'f-fill2' : 'f-paper'} ${on ? 'acc' : 'hair'}`, sw: on ? 2.4 : 1, act: `pick:${x}${y}${z}`, name: `X=${x} Y=${y} Z=${z}` }; }, { rowName: b ? '' : 'X', colName: 'Y' });
    });
    const p = m.set.has(`path(${s.x},${s.z})`), e = m.set.has(`edge(${s.z},${s.y})`), mk = (ok) => ok ? 'known' : 'not known';
    o += V.code(24, 190, `path(${s.x},${s.y}) :- path(${s.x},${s.z}), edge(${s.z},${s.y}).`, 'b', { size: 14 });
    o += V.text(24, 211, `path(${s.x},${s.z}) is ${mk(p)}`, p ? '' : 'acc', { size: 12 }) + V.text(190, 211, `edge(${s.z},${s.y}) is ${mk(e)}`, e ? '' : 'acc', { size: 12 }) + V.text(360, 211, p && e ? `so path(${s.x},${s.y}) follows` : 'so this instance says nothing yet', 'b', { size: 12 });
    s.fired = fired;
    return V.svg(240, o + V.rect(24, 226, 10, 10, 'f-ink') + V.text(40, 235, 'body holds', 'mut') + V.rect(118, 226, 10, 10, 'f-fill2') + V.text(134, 235, 'half of it holds', 'mut') + V.rect(236, 226, 10, 10, 'f-paper hair') + V.text(252, 235, 'neither half', 'mut'));
  },
  say: ({ s, p }) => `The edge facts are always known. With ${p.known}, ${s.fired || 'none'} of the 64 instances ${s.fired === 1 ? 'has' : 'have'} a body that holds. Select a cell to read its instance.`,
  act(a, { s }) { if (a.startsWith('pick:')) [s.x, s.y, s.z] = a.slice(5); },
});

const HAND = {
  paths: { v: 'abcd', e: ['ab', 'bc', 'ca', 'cd'], base: 'edge', rel: 'path', rules: ['path(X,Y) :- edge(X,Y).', 'path(X,Y) :- path(X,Z), edge(Z,Y).'] },
  friends: { v: 'abc', e: ['ab', 'bc'], base: 'likes', rel: 'friend', rules: ['friend(X,Y) :- likes(X,Y).', 'friend(X,Y) :- friend(Y,X).'] },
  'even steps': { v: 'abcd', e: ['ab', 'bc', 'ca', 'cd'], base: 'edge', rel: 'even', rules: ['even(X,Y) :- edge(X,Z), edge(Z,Y).', 'even(X,Y) :- even(X,Z), even(Z,Y).'] },
};
Book.sketch('01/by-hand', {
  title: 'What does the next round add?', kind: 'puzzle', about: 'Mark every fact that the next round will add, then check. Only facts known before the round may be used.',
  params: { program: { value: 'paths', options: Object.keys(HAND) } },
  setup: ({ program }) => { const h = HAND[program], c = L.parseProgram(h.e.map((x) => `${h.base}(${x[0]},${x[1]}).`).join('\n') + '\n' + h.rules.join('\n')); return { ...h, rounds: L.runBottomUp(L.instances(c, [...h.v])).rounds }; },
  init: () => ({ r: 1, guess: new Set(), note: null, missed: [], wrong: [] }),
  draw({ m, s }) {
    const known = m.rounds[s.r - 1], over = s.r >= m.rounds.length; let o = V.label(24, 20, `${m.base} facts`) + V.graph(m.v, m.e, { cx: 96, cy: 108, r: 50 });
    o += V.code(236, 20, m.rel, 'mut') + V.grid(258, 54, m.v, m.v, 30, (x, y) => { const f = `${m.rel}(${x},${y})`, on = known.has(f), g = s.guess.has(f); return { cls: on ? 'f-ink ink' : s.missed.includes(f) ? 'f-paper acc' : g ? 'f-acc' : 'f-paper hair', sw: s.missed.includes(f) ? 2.2 : 1, t: s.wrong.includes(f) ? '×' : s.missed.includes(f) ? '?' : '', tcls: s.missed.includes(f) ? 'acc b' : 'f-paper b', act: on || over ? undefined : 'mark:' + f, name: f }; }, { rowName: 'X', colName: 'Y' });
    o += V.label(410, 20, over ? 'finished' : `round ${s.r + 1} is next`, over ? 'acc' : 'mut'); m.rules.forEach((r, i) => { o += V.code(410, 48 + i * 18, r, '', { size: 11.5 }); });
    o += V.text(410, 108, `${known.size - m.e.length} ${m.rel} fact${known.size - m.e.length === 1 ? '' : 's'} known`, 'b', { size: 12 }) + V.rect(410, 126, 10, 10, 'f-ink') + V.text(426, 135, 'known', 'mut') + V.rect(478, 126, 10, 10, 'f-acc') + V.text(494, 135, 'your prediction', 'mut'); return V.svg(188, o);
  },
  say: ({ m, s }) => s.note || (s.r === 1 ? `Round 1 has added the ${m.base} facts. Which ${m.rel} facts does round 2 add?` : ''),
  actions: [{ act: 'check', label: 'Check this round' }, { act: 'none', label: 'It adds nothing' }, { act: 'show', label: 'Show me' }, { act: 'again', label: 'Start over' }],
  act(a, { s, m }) {
    if (a.startsWith('mark:')) { const f = a.slice(5); s.guess.has(f) ? s.guess.delete(f) : s.guess.add(f); s.missed = []; s.wrong = []; s.note = `${s.guess.size} marked.`; return; }
    if (a === 'again') { Object.assign(s, { r: 1, guess: new Set(), note: null, missed: [], wrong: [] }); return; } if (s.r >= m.rounds.length) return;
    const add = [...m.rounds[s.r]].filter((f) => !m.rounds[s.r - 1].has(f)), next = (t) => { s.r++; s.guess = new Set(); s.missed = []; s.wrong = []; s.note = t + (s.r >= m.rounds.length ? ' The run is over: this is everything the program implies.' : ` What does round ${s.r + 1} add?`); };
    if (a === 'show') return next(add.length ? `Round ${s.r + 1} adds \`${add.join('`, `')}\`.` : `Round ${s.r + 1} adds nothing.`);
    if (a === 'none') s.guess = new Set(); s.missed = add.filter((f) => !s.guess.has(f)); s.wrong = [...s.guess].filter((f) => !add.includes(f));
    if (!s.missed.length && !s.wrong.length) return next(add.length ? `Right: ${add.length} new fact${add.length > 1 ? 's' : ''}.` : 'Right: nothing new.');
    s.note = [s.missed.length ? `${s.missed.length} missing (?), for example \`${s.missed[0]}\`` : '', s.wrong.length ? `${s.wrong.length} too early or not implied (×)` : ''].filter(Boolean).join('; ') + '. Correct your marks and check again.';
  },
});

const CELLS = (v) => [...v].flatMap((x) => [...v].map((y) => `path(${x},${y})`));
Book.sketch('01/closed-set', {
  title: 'Find the smallest closed set', kind: 'puzzle',
  about: 'Select cells to put path facts in or out. A set is closed when no rule instance demands a fact that is missing.',
  params: { graph: { value: 'cycle', options: ['cycle', 'chain', 'diamond', 'two parts'] } },
  setup: ({ graph }) => { const [v, e] = L.GRAPHS[graph], rules = L.graphRules(v, e); return { v, e, rules, facts: e.map((x) => `edge(${x[0]},${x[1]})`), least: L.runBottomUp(rules).known }; },
  init: () => ({ on: new Set(['path(a,b)', 'path(b,c)']) }),
  draw({ m, s }) {
    const set = new Set([...m.facts, ...s.on]), bad = L.isClosed(m.rules, set), need = new Set(bad.map((r) => r.head)); s.bad = bad; s.extra = [...s.on].filter((f) => !m.least.has(f)).length; s.size = s.on.size; s.stuck = !bad.length && s.extra > 0 && ![...s.on].some((f) => { const t = new Set(set); t.delete(f); return !L.isClosed(m.rules, t).length; });
    let o = V.label(24, 20, 'edge facts, fixed') + V.graph(m.v, m.e, { cx: 96, cy: 104 }) + V.label(222, 20, 'path facts: you choose');
    o += V.grid(240, 52, m.v, m.v, 32, (x, y) => { const f = `path(${x},${y})`, on = s.on.has(f); return { cls: on ? 'f-ink ink' : need.has(f) ? 'f-sel acc' : 'f-paper hair', sw: need.has(f) ? 1.8 : 1, act: 'flip:' + f, name: f, t: need.has(f) ? '!' : '', tcls: 'acc b' }; }, { rowName: 'from', colName: 'to' });
    o += V.label(400, 20, bad.length ? `${bad.length} instance${bad.length > 1 ? 's' : ''} not satisfied` : 'every instance is satisfied', bad.length ? 'acc' : 'mut');
    bad.slice(0, 5).forEach((r, i) => { o += V.code(400, 44 + i * 30, r.head + ' :-', 'acc', { size: 11 }) + V.code(414, 57 + i * 30, r.body.join(', '), '', { size: 11 }); });
    if (bad.length > 5) o += V.text(400, 44 + 5 * 30, `and ${bad.length - 5} more`, 'mut');
    if (!bad.length) V.wrap(s.extra ? `Closed, with ${s.size} path facts. ${s.extra} of them can go: no proof ever reaches them.` : `Closed, and the smallest there is: ${s.size} path facts. This is the least model.`, 40).forEach((l, i) => { o += V.text(400, 46 + i * 17, l, i ? '' : 'b', { size: 12 }); });
    return V.svg(206, o + V.rect(24, 188, 10, 10, 'f-ink') + V.text(40, 197, 'in the set', 'mut') + V.rect(118, 188, 10, 10, 'f-sel acc') + V.text(134, 197, 'demanded by a rule instance, but missing', 'mut'));
  },
  say: ({ s }) => s.bad.length ? `Not closed: \`${s.bad[0].body.join('` and `')}\` ${s.bad[0].body.length > 1 ? 'are' : 'is'} in the set, so \`${s.bad[0].head}\` has to be in it as well.` : s.extra ? `Closed, but ${s.extra} fact${s.extra > 1 ? 's' : ''} can go. ${s.stuck ? 'No single one can: they demand each other. Take out several, then look again.' : 'Try to take facts out and keep it closed.'}` : 'Closed, and nothing can be removed. Any other closed set contains this one.',
  actions: [{ act: 'force', label: 'Add what is demanded' }, { act: 'all', label: 'Put everything in' }, { act: 'clear', label: 'Empty the set' }],
  act(a, { s, m }) { if (a.startsWith('flip:')) { const f = a.slice(5); s.on.has(f) ? s.on.delete(f) : s.on.add(f); } if (a === 'force') s.bad.forEach((r) => s.on.add(r.head)); if (a === 'all') CELLS(m.v).forEach((f) => s.on.add(f)); if (a === 'clear') s.on.clear(); },
});

Book.sketch('01/rounds', {
  title: 'Bottom-up, round by round', kind: 'stepper',
  about: 'Each round applies every rule instance once to the facts known so far. Select cells of the edge table to draw your own graph.',
  params: { graph: { value: 'cycle', options: ['cycle', 'chain', 'diamond', 'two parts', 'loop'], label: 'start from' } },
  setup: ({ graph }) => ({ v: L.GRAPHS[graph][0], e: L.GRAPHS[graph][1] }),
  init: (m) => ({ e: [...m.e] }), run: (m, s) => { const key = s.e.join(); if (s.key !== key) { s.key = key; s.r = L.runBottomUp(L.graphRules(m.v, s.e)); s.when = new Map(); s.r.rounds.forEach((set, i) => set.forEach((f) => { if (!s.when.has(f)) s.when.set(f, i + 1); })); } return s; },
  steps(m, p, s) { return this.run(m, s).r.rounds.length; }, k0: 3,
  draw({ m, s, k }) {
    this.run(m, s); const known = k ? s.r.rounds[k - 1] : new Set(), prev = k > 1 ? s.r.rounds[k - 2] : new Set();
    let o = V.label(24, 20, 'the graph') + V.graph(m.v, s.e, { cx: 92, cy: 108, r: 50 });
    o += V.label(196, 20, 'edge facts') + V.grid(214, 52, m.v, m.v, 26, (x, y) => { const on = s.e.includes(x + y); return { cls: on ? (k === 1 ? 'f-acc' : k ? 'f-ink' : 'f-fill2') : 'f-paper hair', act: 'edge:' + x + y, name: `edge ${x} to ${y}` }; }, { colName: 'to' });
    o += V.label(364, 20, 'path facts, by round found') + V.grid(382, 52, m.v, m.v, 32, (x, y) => { const f = `path(${x},${y})`, on = known.has(f), fresh = on && !prev.has(f); return { cls: fresh ? 'f-acc' : on ? 'f-ink' : 'f-paper hair', t: on ? s.when.get(f) : '', tcls: 'f-paper b' }; }, { rowName: '', colName: 'to' });
    const sizes = s.r.rounds.map((r, i) => r.size - (i ? s.r.rounds[i - 1].size : 0)); o += V.label(544, 20, 'new facts per round');
    sizes.forEach((c, i) => { const y = 38 + i * 20; if (y > 190) return; o += V.text(556, y + 11, i + 1, i + 1 === k ? 'acc b' : 'mut', { a: 'end' }) + V.rect(564, y + 2, c * 9, 11, i + 1 === k ? 'f-acc' : i + 1 < k ? 'f-ink' : 'f-fill2') + V.text(570 + c * 9, y + 11, c, i + 1 === k ? 'acc b' : 'mut'); });
    return V.svg(206, o);
  },
  say: ({ s, k, n }) => { const c = k ? s.r.rounds[k - 1].size - (k > 1 ? s.r.rounds[k - 2].size : 0) : 0; return k === 0 ? 'Nothing is known yet. Only rules with an empty body, the facts, can fire in round 1.' : k === 1 ? `Round 1 adds the ${c} edge facts: their bodies are empty, so they hold at once.` : k === n ? `Round ${k} adds nothing. Applying the rules again would add nothing again, so this is the fixpoint, and the engine stops.` : `Round ${k} adds ${c} path fact${c === 1 ? '' : 's'}: exactly those whose shortest path has ${k - 1} edge${k === 2 ? '' : 's'}.`; },
  act(a, { s }) { if (a.startsWith('edge:')) { const e = a.slice(5); s.e = s.e.includes(e) ? s.e.filter((x) => x !== e) : [...s.e, e]; } },
});

const proofNode = (g) => ({ g, rule: null, kids: [] });
const proofWalk = (nd, f, up = []) => { f(nd, up); nd.kids.forEach((k) => proofWalk(k, f, [...up, nd])); };
const fromProof = (p) => ({ g: p.goal, rule: p.rule, kids: p.parts.map(fromProof) });
Book.sketch('01/proof', {
  title: 'Prove it yourself, from the goal down', kind: 'builder',
  about: 'Select an open goal, then choose the rule instance to prove it with. A proof is finished when every branch ends in a fact.',
  params: { goal: { value: 'path(a,d)', options: ['path(a,d)', 'path(b,b)', 'path(b,d)', 'path(d,a)'] } },
  setup: ({ goal }) => { const [v, e] = L.GRAPHS.cycle; return { goal, v, e, rules: L.graphRules(v, e) }; },
  init: (m) => { const t = proofNode(m.goal); return { t, sel: t, past: [] }; },
  draw({ m, s }) {
    const lay = V.layout(s.t, { width: (d) => V.cw(d.g) + 16, gapX: 14, gapY: 42, y: 26 }), dx = Math.max(10, 330 - lay.width / 2 > 200 ? 200 : 330 - lay.width / 2); let o = '', open = 0, loop = 0, stuck = 0; const sel = s.sel;
    const at = new Map(lay.nodes.map((q) => [q.d, q]));
    proofWalk(s.t, (d, up) => {
      const q = at.get(d), again = up.some((u) => u.g === d.g), fact = d.rule && !d.rule.body.length, none = !m.rules.some((r) => r.head === d.g && (r.body.length === 0 || d.g.startsWith('path')));
      if (!d.rule) { if (none) stuck++; else if (again) loop++; else open++; }
      d.kids.forEach((k) => { const c = at.get(k); o += V.line(q.x + dx, q.y + 6, c.x + dx, c.y - 13, 'mut'); });
      o += V.rect(q.x + dx - q.w / 2, q.y - 13, q.w, 19, `${d.rule ? (fact ? 'f-fill2' : 'f-paper') : d === sel ? 'f-sel' : 'f-paper'} ${none || again ? 'acc' : d.rule ? 'hair' : 'ink'}`, { act: d.rule ? undefined : 'sel:' + d.g + ':' + up.length + ':' + lay.nodes.indexOf(q), name: d.g, sw: d === sel ? 2 : 1 }) + V.code(q.x + dx, q.y + 1, d.g, none || (again && !d.rule) ? 'acc' : '', { a: 'middle', act: d.rule ? undefined : 'sel:' + d.g + ':' + up.length + ':' + lay.nodes.indexOf(q) });
    });
    s.open = open; s.loop = loop; s.stuck = stuck; s.nodes = lay.nodes.map((q) => q.d);
    const y = Math.max(150, 26 + lay.depth * 42 + 44), cand = sel && !sel.rule ? m.rules.map((r, i) => ({ r, i })).filter((c) => c.r.head === sel.g) : [];
    o += V.line(10, y - 26, 670, y - 26, 'hair') + (sel && !sel.rule ? V.label(10, y - 8, 'instances with this head:') + V.code(178, y - 8, sel.g, 'b') : V.label(10, y - 8, 'select an open goal'));
    cand.forEach((c, j) => { const t = c.r.body.length ? ':- ' + c.r.body.join(', ') : 'is a fact', x = 10 + (j % 3) * 222, yy = y + 16 + Math.floor(j / 3) * 26; o += V.rect(x, yy - 14, 212, 21, 'f-paper ink', { act: 'use:' + c.i, name: t }) + V.code(x + 8, yy, t, '', { size: 11.5, act: 'use:' + c.i }); });
    if (sel && !sel.rule && !cand.length) o += V.text(10, y + 14, 'None. This goal cannot be proved, so the choice that led here was wrong. Undo it.', 'acc', { size: 12 });
    return V.svg(Math.max(y + 56, 240), o);
  },
  say: ({ s }) => s.stuck ? `${s.stuck} goal${s.stuck > 1 ? 's have' : ' has'} no rule at all (red). Undo and choose another instance.` : s.loop ? 'A goal in red repeats a goal above it. Proving it this way would need itself first, so this branch can only go round again.' : s.open ? `${s.open} goal${s.open > 1 ? 's are' : ' is'} still open.` : 'Finished: every branch ends in a fact. Read from the leaves up, the same tree is how bottom-up evaluation finds this fact.',
  actions: [{ act: 'undo', label: 'Undo' }, { act: 'auto', label: 'Let the engine finish' }, { act: 'reset', label: 'Start over' }],
  act(a, { s, m }) {
    const clone = (d) => ({ g: d.g, rule: d.rule, kids: d.kids.map(clone) }), firstOpen = () => { let f = null; proofWalk(s.t, (d) => { if (!f && !d.rule) f = d; }); return f; };
    if (a.startsWith('sel:')) s.sel = s.nodes[+a.split(':').pop()];
    if (a.startsWith('use:') && s.sel) { s.past.push(clone(s.t)); const r = m.rules[+a.slice(4)]; s.sel.rule = r; s.sel.kids = r.body.map(proofNode); s.sel = firstOpen(); }
    if (a === 'undo' && s.past.length) { s.t = s.past.pop(); s.sel = firstOpen(); }
    if (a === 'reset') { s.t = proofNode(m.goal); s.sel = s.t; s.past = []; }
    if (a === 'auto') { const p = L.prove(m.rules, m.goal); if (p) { s.past.push(clone(s.t)); s.t = fromProof(p); s.sel = null; } }
  },
});

const workFor = (kind, n, seed) => { const [v, e] = L.makeGraph(kind, n, seed), rules = L.graphRules(v, e), up = L.runBottomUp(rules), goal = `path(${v[0]},${v[v.length - 1]})`, down = L.runTopDown(rules, goal, 60000); return { n, v, e, goal, up: up.checks, facts: up.known.size - e.length, rounds: up.rounds.length, down: down.checks, gave: down.gaveUp, holds: up.known.has(goal) }; };
Book.sketch('01/work', {
  title: 'Same answers, different work', kind: 'race and scaling',
  about: 'Rule checks needed to settle one question, is there a path from the first node to the last, by both directions.',
  params: { family: { value: 'chain', options: ['chain', 'cycle', 'two parts', 'random'] }, n: { value: 6, min: 3, max: 10, step: 1, label: 'nodes' }, seed: { value: 4, min: 1, max: 30, step: 1, label: 'seed (random only)' } },
  setup: ({ family, seed }) => { const rows = []; for (let n = 3; n <= 10; n++) rows.push(workFor(family, n, seed)); return { rows }; },
  draw({ m, p }) {
    const r = m.rows.find((q) => q.n === p.n); let o = V.label(24, 20, 'the graph') + V.graph(r.v, r.e, { cx: 104, cy: 122, r: 72, size: 10 });
    const max = Math.max(r.up, r.down), bar = (y, name, v, cls, note) => V.text(212, y, name, 'b', { size: 12 }) + V.rect(212, y + 6, Math.max(2, v / max * 170), 14, cls) + V.text(212, y + 36, note, 'mut', { size: 11 });
    o += V.code(212, 20, '?- ' + r.goal, 'mut') + bar(46, 'bottom-up', r.up, 'f-ink', `${r.up.toLocaleString('en-US')} rule checks, ${r.facts} path facts`) + bar(106, 'top-down', r.down, 'f-acc', r.gave ? 'stopped after 60,000 rule checks' : `${r.down.toLocaleString('en-US')} rule checks, one ${r.holds ? 'yes' : 'no'}`);
    o += V.plot({ x: 470, y: 34, w: 130, h: 150, logy: true, xmin: 3, xmax: 10, ymin: 1, ymax: 65536, xticks: [3, 5, 7, 10], yticks: [1, 16, 256, 4096, 65536], xlab: 'nodes', ylab: 'rule checks', mark: p.n, series: [{ name: 'bottom-up', pts: m.rows.map((q) => [q.n, q.up]), cls: 'ink' }, { name: 'top-down', pts: m.rows.filter((q) => !q.gave).map((q) => [q.n, q.down]), cls: 'acc' }] });
    return V.svg(222, o);
  },
  say: ({ m, p }) => { const r = m.rows.find((q) => q.n === p.n); return `Bottom-up finds every path fact, whatever was asked. Top-down looks only at rules for goals it meets, but it may prove the same goal many times. Here ${r.gave ? 'top-down gave up' : r.down < r.up ? `top-down needs ${(r.up / r.down).toFixed(r.up / r.down < 10 ? 1 : 0)} times fewer checks` : `bottom-up needs ${(r.down / r.up).toFixed(1)} times fewer checks`}.`; },
});

const ENGINES = {
  A: ['correct', (v, e) => L.runBottomUp(L.graphRules(v, e)).known],
  B: ['stops one round too early', (v, e) => { const r = L.runBottomUp(L.graphRules(v, e)).rounds; return r[Math.max(0, r.length - 3)]; }],
  C: ['assumes that every node has a path to itself', (v, e) => new Set([...L.runBottomUp(L.graphRules(v, e)).known, ...[...v].map((x) => `path(${x},${x})`)])],
  D: ['refuses to go through a node twice, so it never closes a cycle', (v, e) => new Set([...L.runBottomUp(L.graphRules(v, e)).known].filter((f) => !(f.startsWith('path') && f[5] === f[7] && !e.includes(f[5] + f[7]))))],
  E: ['follows edges in both directions', (v, e) => L.runBottomUp(L.graphRules(v, [...e, ...e.map((x) => x[1] + x[0])])).known],
};
const smallGraph = (seed) => L.makeGraph('random', 4, seed);
const diffOf = (eng, seed) => { const [v, e] = smallGraph(seed), right = L.runBottomUp(L.graphRules(v, e)).known, got = ENGINES[eng][1](v, e), cells = CELLS(v); return { v, e, right, got, missing: cells.filter((f) => right.has(f) && !got.has(f)), extra: cells.filter((f) => !right.has(f) && got.has(f)) }; };
Book.sketch('01/harness', {
  title: 'Five engines, four of them wrong', kind: 'test bench',
  about: 'Each engine answers for every pair of nodes. The harness compares its answers with the least model on random graphs.',
  params: { engine: { value: 'B', options: ['A', 'B', 'C', 'D', 'E'] }, seed: { value: 1, min: 1, max: 100, step: 1, label: 'random graph' } },
  setup: ({ engine, seed }) => diffOf(engine, seed), init: () => ({ told: null, tally: null }),
  draw({ m, s, p }) {
    const cell = (set) => (x, y) => { const f = `path(${x},${y})`; return { cls: set.has(f) ? 'f-ink' : 'f-paper hair' }; }; let o = V.label(24, 20, 'graph ' + p.seed) + V.graph(m.v, m.e, { cx: 92, cy: 108, r: 50 });
    o += V.label(196, 20, 'least model') + V.grid(214, 52, m.v, m.v, 28, cell(m.right));
    o += V.label(366, 20, `engine ${p.engine}`) + V.grid(384, 52, m.v, m.v, 28, (x, y) => { const f = `path(${x},${y})`, mi = m.missing.includes(f), ex = m.extra.includes(f); return { cls: ex ? 'f-acc' : mi ? 'f-paper acc' : m.got.has(f) ? 'f-ink' : 'f-paper hair', sw: mi ? 2.4 : 1, t: mi ? '?' : '', tcls: 'acc b' }; });
    o += V.label(536, 20, 'verdict on this graph') + V.text(536, 58, `${m.missing.length} missing`, m.missing.length ? 'acc b' : '', { size: 13 }) + V.text(536, 76, m.missing.length ? 'incomplete' : 'nothing left out', 'mut') + V.text(536, 108, `${m.extra.length} wrong`, m.extra.length ? 'acc b' : '', { size: 13 }) + V.text(536, 126, m.extra.length ? 'unsound' : 'nothing false', 'mut');
    if (s.tally) o += V.text(24, 196, s.tally, 'b', { size: 12 });
    return V.svg(s.tally ? 206 : 184, o);
  },
  say: ({ s, p }) => s.told === p.engine ? `Engine ${p.engine}: ${ENGINES[p.engine][0]}.` : 'A hollow red cell is a fact the engine missed. A filled red cell is a fact it should not have. Can you say what each engine does wrong before you reveal it?',
  actions: [{ act: 'run', label: 'Test on 100 graphs' }, { act: 'tell', label: 'Reveal the bug' }],
  act(a, { s, p, set }) {
    if (a === 'tell') s.told = p.engine;
    if (a === 'run') { let bad = 0, first = 0; for (let i = 1; i <= 100; i++) { const d = diffOf(p.engine, i); if (d.missing.length || d.extra.length) { bad++; first ||= i; } } s.tally = bad ? `Engine ${p.engine} gives a wrong answer on ${bad} of 100 graphs. The first is graph ${first}.` : `Engine ${p.engine} agrees with the least model on all 100 graphs.`; if (first) set({ seed: first }, true); }
  },
});
