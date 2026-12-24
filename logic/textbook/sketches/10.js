// Chapter 10's interactives. Every heap, stack and count comes from the machine of lib/10.js, stopped at one call or run to its end.
const R10 = Reclaim, one10 = new Cells.Memory(8), say10 = (c) => c === undefined ? '' : one10.say(c), num10 = (n) => n.toLocaleString('en-US'), many10 = (n, w) => `${n === 0 ? 'no' : num10(n)} ${w}${n === 1 ? '' : 's'}`, list10 = (l, last = 'and') => l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} ${last} ${l.at(-1)}`;
const memo10 = new Map(), once10 = (k, f) => { if (!memo10.has(k)) memo10.set(k, f()); return memo10.get(k); };
const APPEND10 = 'append([], L, L).\nappend([H|T], L, [H|R]) :- append(T, L, R).', NUMBERS10 = 'numbers(0, []) :- !.\nnumbers(N, [N|T]) :- M is N - 1, numbers(M, T).\nsum([], S, S).\nsum([X|Xs], A, S) :- B is A + X, sum(Xs, B, S).', MEMBER10 = 'member(X, [X|_]).\nmember(X, [_|T]) :- member(X, T).';
const CASES10 = {
  'a walk': { p: 'walk([], P, P).\nwalk([north|Ms], at(X, Y), P) :- Z is Y + 1, walk(Ms, at(X, Z), P).\nwalk([east|Ms], at(X, Y), P) :- Z is X + 1, walk(Ms, at(Z, Y), P).', q: 'walk([north, east], at(1, 1), P)', at: 2 },
  'a list in the making': { p: APPEND10 + '\njoin :- append([1, 2, 3], [4], _).', q: 'join', at: 4 },
  'a box used twice': { p: 'pack(K) :- wash(e(K)), A = box(K), load(car(A, A), A).\nwash(_).\nload(_, _).', q: 'pack(K)', at: 3 },
  'a queue': { p: APPEND10 + '\nturn([P|Ps]) :- append(Ps, [P], R), next(R).\nnext(_).', q: 'turn([ann, bob, eva])', at: 5 },
  'the reversal': { ...R10.PROGRAMS.rev },
  'a greeting': { ...R10.PROGRAMS.greet },
  'a trip': { ...R10.PROGRAMS.trip },
};
const state10 = (d, o = {}) => once10(JSON.stringify([d.p, d.q, d.at, o]), () => R10.stateAt(d.p, d.q, d.at, o));

/* ---- shared drawings ---- */
// cells in rows of `per`; look(a) -> { cls, tcls, sw, act, name, t }
function cells10(n, look, { x = 16, y = 30, per = 9, w = 72, h = 24, gap = 22, names } = {}) {
  let o = '', top = ''; for (let a = 0; a < n; a++) { const q = look(a), cx = x + (a % per) * w, cy = y + Math.floor(a / per) * (h + gap), t = V.text(cx + 2, cy - 4, `${a}${names && names.has(a) ? ' ' + names.get(a) : ''}`, q.acls || 'mut', { size: 10 }) + V.rect(cx, cy, /f-(ink|acc)/.test(q.cls) ? w - 1 : w, h, q.cls || 'f-paper ink', { sw: q.sw ?? 1, act: q.act, name: q.name || `cell ${a}` }) + V.code(cx + w / 2, cy + h / 2 + 4, q.t ?? '', q.tcls || '', { a: 'middle', size: 11, act: q.act }); if (q.sw > 1) top += t; else o += t; } return o + top;
}
const high10 = (n, { per = 9, h = 24, gap = 22 } = {}) => Math.ceil(Math.max(1, n) / per) * (h + gap);
// registers A1 to An in a row
const regs10 = (regs, { x = 16, y, hot = -1, w = 92 }) => regs.slice(1).map((c, i) => V.text(x + i * w, y, `A${i + 1}`, i + 1 === hot ? 'acc b' : 'mut', { size: 11 }) + V.rect(x + 20 + i * w, y - 14, w - 28, 20, i + 1 === hot ? 'f-sel acc' : 'f-paper ink', { sw: i + 1 === hot ? 1.8 : 1 }) + V.code(x + 20 + i * w + (w - 28) / 2, y, say10(c), '', { a: 'middle', size: 11 })).join('');
const goal10 = (s) => s.goal.replace(/\b_\b/g, '_');
// a root in words
const root10 = (s, q) => q.via.kind === 'A' ? `A${q.via.i}` : q.via.kind === 'query' ? `the query's variable ${(s.vars.find(([, a]) => a === q.via.at) || ['?'])[0]}` : q.via.kind === 'handle' ? 'a handle' : `the word ${q.via.at} of the stack`;
const program10 = (src, { x = 16, y, size = 10.5, step = 14, on = '' }) => src.split('\n').map((l, i) => (on && l.includes(on) ? V.rect(x + V.cw(l.slice(0, l.indexOf(on)), size) - 2, y + i * step - 10, V.cw(on, size) + 4, 13.5, 'f-sel') : '') + V.code(x, y + i * step, l, '', { size })).join('');

/* ---- 10.1 the same jobs, by going back and by recursion ---- */
function ways10(n, items) {
  return once10(`ways${n},${items}`, () => {
    const job = `${R10.PROGRAMS.reverse.p}job :- reverse([${'abcdefgh'.slice(0, items).split('').join(', ')}], _).\n`, run = (p, q) => { const r = R10.calls(job + p, q, { max: 5000 }), at = r.flatMap((c, i) => c.goal === 'job' ? [i] : []); return { tops: r.map((c) => c.top), at }; };
    return [{ name: 'by going back', ...run(`${Array.from({ length: n }, (_, i) => `task(${i + 1}).`).join(' ')}\nall :- task(_), job, fail.\nall.`, 'all') }, { name: 'by recursion', ...run('row(0) :- !.\nrow(N) :- job, M is N - 1, row(M).', `row(${n})`) }];
  });
}
Book.sketch('10/two-ways', {
  title: 'The same jobs, done in two ways', kind: 'race', about: 'How many cells of the heap are in use, from call to call. A dot marks the beginning of a job. Each job turns a list round and throws the result away.',
  params: { jobs: { value: 5, min: 2, max: 12, step: 1, label: 'jobs' }, items: { value: 5, min: 2, max: 8, step: 1, label: 'items in the list of a job' } },
  setup: ({ jobs, items }) => ({ ways: ways10(jobs, items) }), steps: (m) => m.ways[0].at.length - 1, k0: 1,
  draw({ m, p, k }) {
    let o = V.code(16, 18, 'all :- task(_), job, fail.', '', { size: 11 }) + V.code(16, 33, 'all.', '', { size: 11 }) + V.code(372, 18, 'row(0) :- !.', '', { size: 11 }) + V.code(372, 33, 'row(N) :- job, M is N - 1, row(M).', '', { size: 11 }); const max = Math.max(...m.ways.flatMap((w) => w.tops)), step = [10, 20, 50, 100, 200, 500, 1000].find((s) => max / s <= 5), yMax = Math.ceil(max / step) * step;
    m.ways.forEach((w, i) => { const x = 52 + i * 356, y = 64, W = 262, H = 150, n = w.tops.length - 1, X = (j) => x + j / n * W, Y = (v) => y + H - v / yMax * H; for (let t = 0; t <= yMax; t += step) o += V.line(x, Y(t), x + W, Y(t), t ? 'hair' : 'ink') + V.text(x - 5, Y(t) + 3.5, num10(t), 'mut', { a: 'end', size: 10 }); o += V.path('M' + w.tops.map((v, j) => `${V.n(X(j))},${V.n(Y(v))}`).join(' L'), 'ink', { sw: 1.5 }); w.at.forEach((j, q) => { o += V.circle(X(j), Y(w.tops[j]), q === k ? 4.5 : 2.6, q === k ? 'f-acc' : 'f-ink'); }); o += V.text(x, y - 8, w.name, 'b', { size: 12 }) + V.text(x + W, y + H + 15, `${num10(n + 1)} calls`, 'mut', { a: 'end', size: 10 }) + V.text(x, y + H + 32, `job ${k + 1} begins with ${many10(w.tops[w.at[k]], 'cell')} in use`, 'acc', { size: 12 }); });
    return V.svg(252, o);
  },
  say: ({ m, p, k }) => { const [a, b] = m.ways, one = b.tops[b.at[1]] - b.tops[b.at[0]]; return `${k ? `Before job ${k + 1}, going back has given up everything that ${k === 1 ? 'the first job' : `the first ${k} jobs`} wrote. In the recursion, ${k === 1 ? 'its' : 'their'} ${num10(b.tops[b.at[k]])} cells are still there, ${one} for each round.` : 'Both begin with an empty heap.'} At the highest, ${num10(Math.max(...a.tops))} against ${num10(Math.max(...b.tops))} cells.`; },
});

/* ---- 10.2 mark by hand ---- */
const why10 = (s, a) => { const q = s.log.find((x) => x.to && x.to.includes(a) && (x.a === null || s.needed[x.a])); return q.a === null ? `${root10(s, q)} holds \`${say10(q.c)}\`` : `cell ${q.a} is needed, and it holds \`${say10(q.c)}\``; };
Book.sketch('10/by-hand', {
  title: 'Which cells are still needed?', kind: 'builder', about: 'The machine is about to carry out the call. Start from the registers, follow the addresses, and select every cell that you reach.',
  params: { heap: { value: 'a walk', options: ['a walk', 'a list in the making', 'a box used twice', 'the reversal'] } },
  setup: ({ heap }) => ({ d: CASES10[heap], s: state10(CASES10[heap]) }), init: (m) => ({ v: m.s.cells.map(() => false), shown: false, msg: '' }),
  draw({ m, s }) {
    const q = m.s, n = m.d.p.split('\n').length, y = 34 + 3 * 14; let o = program10(m.d.p, { y: 16 }) + V.label(16, y, 'the call') + V.code(76, y, q.goal, 'b', { size: 12 }) + V.label(16, y + 30, 'roots') + regs10(q.regs, { x: 76, y: y + 30 }) + V.label(16, y + 60, 'heap');
    const miss = q.needed.findIndex((x, a) => x && !s.v[a]), err = miss >= 0 ? miss : s.v.findIndex((x, a) => x && !q.needed[a]); o += cells10(q.cells.length, (a) => { const on = s.v[a], bad = s.shown && a === err; return { t: say10(q.cells[a]), cls: on ? (bad ? 'f-acc acc' : 'f-ink ink') : bad ? 'f-paper acc' : 'f-paper ink', tcls: on ? 'f-paper b' : '', sw: bad ? 2.4 : 1, act: `t:${a}`, name: `cell ${a}: ${say10(q.cells[a])}` }; }, { y: y + 82, names: q.names }); return V.svg(y + 82 + high10(18) - 12, o);
  },
  say({ m, s }) {
    const q = m.s, k = s.v.filter(Boolean).length; if (!s.shown) return k ? `${many10(k, 'cell')} selected. Check when you can go nowhere else.` : `Begin with A1, which holds \`${say10(q.regs[1])}\`.${q.vars.length ? ' The query\'s variable is a root too, because its value is the answer.' : ''}`;
    const miss = q.needed.findIndex((x, a) => x && !s.v[a]), extra = s.v.findIndex((x, a) => x && !q.needed[a]); if (miss >= 0) return `Cell ${miss} is missing: ${why10(q, miss)}.`; if (extra >= 0) return `Cell ${extra} is too many. Nothing that is needed leads to it${q.cells.some((c, a) => !q.needed[a] && Cells.isAddress(c) && q.log.some((l) => l.a !== null && l.a === Cells.valueOf(c))) ? '. (That it leads to a needed cell itself does not count.)' : '.'}`;
    return `Right. ${k} of ${q.cells.length} cells are needed. The other ${q.cells.length - k} cannot be reached any more, and nobody will miss them.`;
  },
  actions: [{ act: 'check', label: 'Check' }, { act: 'solve', label: 'Show the solution' }, { act: 'none', label: 'Empty the selection' }],
  act(a, { s, m }) { if (a === 'check') s.shown = true; else if (a === 'solve') { s.v = m.s.needed.slice(); s.shown = true; } else if (a === 'none') { s.v = m.s.cells.map(() => false); s.shown = false; } else { const i = +a.slice(2); s.v[i] = !s.v[i]; s.shown = false; } },
});

/* ---- 10.3 the marking, step by step ---- */
// the work list after every entry of the log, reconstructed from what each step has pushed
function work10(s, wrong) { const out = []; let work = []; const marked = new Set(); for (const q of s.log.filter((x) => x.to)) { if (q.a === null) work = q.to.slice(); else { while (work.length && work.at(-1) !== q.a) work.pop(); work.pop(); marked.add(q.a); work = [...work, ...q.to]; } const skip = wrong && Cells.tagOf(q.c) === Cells.LIS && marked.has(Cells.valueOf(q.c)) ? Cells.valueOf(q.c) : null; if (skip !== null) work = q.a === null ? [] : work.slice(0, -q.to.length); out.push({ q, skip, work: work.slice(), marked: new Set(marked) }); } return out; }
Book.sketch('10/marking', {
  title: 'The marking', kind: 'stepper', about: 'Filled cells are marked, and the one just marked is red. The list on the right holds the addresses that still have to be looked at, the next one at the end. An address that is marked already is taken off without doing anything.',
  params: { heap: { value: 'a greeting', options: ['a greeting', 'a list in the making', 'a box used twice', 'the reversal'] }, wrong: { value: false, label: 'treat a pair as done when its first cell is marked' } },
  setup: ({ heap, wrong }) => { const s = state10(CASES10[heap], wrong ? { pairs: 'first' } : {}); return { s, right: state10(CASES10[heap]), frames: work10(s, wrong) }; }, steps: (m) => m.frames.length, k0: 2,
  draw({ m, k }) {
    const s = m.s, end = k === m.frames.length, f = m.frames[Math.min(k, m.frames.length - 1)], q = f.q, reg = !end && q.a === null && q.via.kind === 'A' ? q.via.i : -1; let o = V.label(16, 18, 'the call') + V.code(76, 18, s.goal, 'b', { size: 12 }) + V.label(16, 48, 'roots') + regs10(s.regs, { x: 76, y: 48, hot: reg }) + (s.vars.length ? V.text(76 + 92 * (s.regs.length - 1), 48, `and the query's variable, cell ${s.vars[0][1]}`, !end && q.a === null && q.via.kind === 'query' ? 'acc b' : 'mut', { size: 11 }) : '');
    o += V.label(16, 80, 'heap') + cells10(s.cells.length, (a) => { const on = f.marked.has(a), now = !end && q.a === a, lost = end && !on && m.right.needed[a]; return { t: say10(s.cells[a]), cls: lost ? 'f-paper acc' : now ? 'f-acc acc' : on ? 'f-ink ink' : 'f-paper ink', tcls: on ? 'f-paper b' : lost ? 'acc b' : '', sw: lost ? 2.6 : 1, acls: now ? 'acc b' : 'mut' }; }, { y: 102, per: 7, names: s.names });
    const x = 536; o += V.label(x, 80, 'still to look at'); if (end || !f.work.length) o += V.text(x, 102, 'empty', 'mut', { size: 12 }); else f.work.slice(-14).forEach((a, i) => { o += V.rect(x + (i % 4) * 32, 90 + Math.floor(i / 4) * 24, 28, 19, i === Math.min(14, f.work.length) - 1 ? 'f-paper ink' : 'f-paper hair') + V.code(x + 14 + (i % 4) * 32, 103.5 + Math.floor(i / 4) * 24, a, i === Math.min(14, f.work.length) - 1 ? 'b' : '', { a: 'middle', size: 11 }); });
    return V.svg(102 + high10(15, { per: 7 }) - 14, o);
  },
  say({ m, k, p }) {
    const s = m.s, n = m.frames.length; if (k === n) { const lost = m.right.needed.flatMap((x, a) => x && !s.needed[a] ? [a] : []); return lost.length ? `The end. ${lost.length === 1 ? `Cell ${lost[0]} is` : `Cells ${list10(lost)} are`} needed and not marked. After the collection the call would read \`${s.goalAfter}\`.` : `The end. ${s.needed.filter(Boolean).length} of ${s.cells.length} cells are marked.${p.wrong ? ' In this heap the mistake does no harm: every pair is reached by its `LIS` cell first.' : ''}`; }
    const { q, skip, marked } = m.frames[k], to = q.to.length ? `leads to ${q.to.length === 1 ? 'cell' : 'cells'} ${list10(q.to)}` : 'leads nowhere', tail = skip !== null ? `. Cell ${skip} is marked, so the pair is taken as done.` : q.a !== null && q.to.length && q.to.every((a) => marked.has(a)) ? ', marked already.' : '.'; return q.a === null ? `The root ${root10(s, q)}: \`${say10(q.c)}\` ${to}${tail}` : `Cell ${q.a} is marked. It holds \`${say10(q.c)}\`, which ${to}${tail}`;
  },
});

/* ---- 10.4 the roots on the stack ---- */
const REPORT10 = R10.PROGRAMS.report.p;
const BODIES10 = {
  'during the sum': { p: REPORT10, q: 'report(3, D)', at: 6, now: { 'report/2': 'sum(L, 0, S)' } },
  'after the sum': { p: REPORT10, q: 'report(3, D)', at: 10, now: { 'report/2': 'half(S, H)' } },
  'two bodies': { p: REPORT10 + '\nyear(T) :- numbers(2, Ls), sum(Ls, 0, N), report(N, D), T is D + 1.', q: 'year(T)', at: 17, now: { 'report/2': 'half(S, H)', 'year/1': 'report(N, D)' } },
  'the list to the end': { p: REPORT10.replace(/report\(N[^]*?\n/, 'mean(M) :- numbers(3, L), sum(L, 0, S), count(L, 0, N), M is S / N.\n') + '\ncount([], N, N).\ncount([_|T], A, N) :- B is A + 1, count(T, B, N).', q: 'mean(M)', at: 6, now: { 'mean/1': 'sum(L, 0, S)' } },
  'an open condition': { p: 'price(small, 3).\nprice(large, 8).\ncheap(N) :- N < 10.\nfee(N, P) :- ( cheap(N) -> S = small ; S = large ), price(S, P).', q: 'fee(50, P)', at: 2, now: { 'fee/2': 'cheap(N)' } },
};
function words10(d) {
  const s = state10(d), clauses = d.p.split('\n'), out = s.regs.slice(1).map((c, i) => ({ id: `A${i + 1}`, c, ok: true, reg: true, name: '' }));
  for (const f of s.frames) { if (f.kind !== 'env') continue; const now = d.now[f.pred], text = clauses[f.clause - 1], later = text.slice(text.indexOf(now) + now.length), goals = later.match(/(\w+\([^()]*\)|\w+ is [^,.]+|\w+ = \w+)/g) || []; f.text = text; f.now = now; f.names.forEach((n, i) => { const name = n === 'barrier' ? 'cut' : n, used = n === 'barrier' ? 'the arrow' : goals.find((g) => new RegExp(`\\b${name}\\b`).test(g)), ok = s.wordNeeded(f.at + 3 + i); out.push({ id: `${f.at}Y${i + 1}`, frame: f, c: f.words[3 + i], ok, name, y: i + 1, at: f.at + 3 + i, used, blank: !ok && !!used }); }); }
  return { s, words: out };
}
Book.sketch('10/roots', {
  title: 'Choose the roots', kind: 'puzzle', about: 'Each body is stopped at the goal that is marked. Select the registers and the variables on the stack from which the collector has to start: those that have a value now and will still be read.',
  params: { state: { value: 'during the sum', options: Object.keys(BODIES10) } },
  setup: ({ state }) => words10(BODIES10[state]), init: (m) => ({ v: m.words.map(() => false), shown: false }),
  draw({ m, s, p }) {
    const f0 = m.s.frames.filter((f) => f.kind === 'env').reverse(), cp = m.s.frames.find((f) => f.kind !== 'env'); let o = V.label(16, 16, 'the call') + V.code(76, 16, goal10(m.s), 'b', { size: 12 }) + V.label(16, 46, 'registers'); const err = m.words.findIndex((w, k) => s.v[k] !== w.ok), box = (w, i, x, y, wd, h) => { const on = s.v[i], bad = s.shown && i === err, t = w.blank ? 'no value yet' : say10(w.c); return V.rect(x, y, wd, h, on ? (bad ? 'f-acc acc' : 'f-ink ink') : bad ? 'f-paper acc' : 'f-paper ink', { act: `t:${i}`, name: `${w.reg ? w.id : `Y${w.y}, ${w.name}`}: ${t}`, sw: bad ? 2.4 : 1 }) + (w.blank ? V.text(x + wd / 2, y + h / 2 + 4, t, on ? 'f-paper' : 'mut', { a: 'middle', size: 10.5, act: `t:${i}` }) : V.code(x + wd / 2, y + h / 2 + 4, t, on ? 'f-paper b' : '', { a: 'middle', size: 11, act: `t:${i}` })); };
    m.words.forEach((w, i) => { if (w.reg) o += V.text(88 + i * 150, 46, w.id, 'mut', { size: 11 }) + box(w, i, 108 + i * 150, 32, 96, 21); }); o += V.label(16, 82, 'stack, the newest frame on top');
    f0.forEach((f, r) => { const y = 92 + r * 92 + (cp ? 50 : 0), at = f.text.indexOf(f.now), sz = 10.5, nm = ['E', 'CP', 'n']; o += V.rect(16, y, 648, 84, 'f-paper ink') + V.text(24, y + 15, f.at, 'mut', { size: 10 }) + V.text(52, y + 15, `environment of ${f.pred}`, 'b', { size: 11 }) + V.rect(24 + V.cw(f.text.slice(0, at), sz) - 2, y + 22, V.cw(f.now, sz) + 4, 14, 'f-sel') + V.code(24, y + 33, f.text, '', { size: sz });
      nm.forEach((t, i) => { o += V.text(26 + i * 40, y + 50, t, 'mut', { size: 10 }) + V.rect(24 + i * 40, y + 54, 36, 21, 'f-paper hair') + V.code(42 + i * 40, y + 68.5, f.words[i], 'mut', { a: 'middle', size: 10.5 }); }); m.words.forEach((w, i) => { if (w.frame !== f) return; const x = 152 + (w.y - 1) * 128; o += V.text(x + 2, y + 50, `Y${w.y}  ${w.name}   (${w.at})`, 'mut', { size: 10 }) + box(w, i, x, y + 54, 118, 21); }); });
    if (cp) { o += V.rect(16, 92, 648, 42, 'f-fill2 ink') + V.text(24, 108, cp.at, 'mut', { size: 10 }) + V.text(52, 108, `choice point in ${cp.pred}`, 'b', { size: 11 }) + V.text(24, 125, 'no arguments; it goes on at the else-part, S = large, in the environment below', '', { size: 11 }) + V.code(16, 256, 'cheap(N) :- N < 10.', '', { size: 10.5 }) + V.code(200, 256, 'price(small, 3).', '', { size: 10.5 }) + V.code(340, 256, 'price(large, 8).', '', { size: 10.5 }); } else if (f0.length === 1) { const own = f0[0].text, used = own.slice(own.indexOf(':-')), rest = BODIES10[p.state].p.split('\n').filter((l) => l !== own && !/^(numbers|sum)/.test(l) && used.includes(l.match(/^\w+/)[0] + '(')); o += V.label(16, 204, 'the other clauses') + V.code(16, 222, 'sum([], S, S).', '', { size: 10.5 }) + V.code(16, 236, 'sum([X|Xs], A, S) :- B is A + X, sum(Xs, B, S).', '', { size: 10.5 }) + rest.slice(0, 2).map((l, i) => V.code(16, 250 + i * 14, l, '', { size: 10.5 })).join(''); } return V.svg(92 + 2 * 92, o);
  },
  say({ m, s }) {
    if (!s.shown) return `Ask two things about each variable on the stack: does it have a value by now, and does a goal behind the marked one still contain it?${m.s.marks.length ? ' Here a goal of the else-part counts as well.' : ''}`; const i = m.words.findIndex((w, k) => s.v[k] !== w.ok); if (i < 0) { const dead = m.words.filter((w) => !w.ok && !w.blank); return `Right. ${dead.length ? `${list10(dead.map((w) => `${w.name} of \`${w.frame.pred}\``))} still ${dead.length === 1 ? 'has a value' : 'have values'}, and nobody will read ${dead.length === 1 ? 'it' : 'them'} again.` : 'Every variable that has a value is read again.'} E, CP and n are plain numbers, not cells.`; }
    const w = m.words[i]; if (w.reg) return `${w.id} is an argument of the call, so the called clause will read it.`; if (w.ok) return `${w.name} of \`${w.frame.pred}\` is needed: ${w.used === 'the arrow' ? 'when the condition has succeeded, the arrow cuts back to it' : `\`${w.used}\` comes behind the marked goal and reads it`}.`; return w.blank ? `${w.name} of \`${w.frame.pred}\` has no value yet. The word holds whatever was there before, and a collector that follows it goes astray.` : `No goal behind \`${w.frame.now}\` contains ${w.name}. ${m.words.some((q) => q.reg && q.c === w.c) ? 'What the present goal needs of it is in the registers.' : 'It has a value, but nobody will read it again.'}`;
  },
  actions: [{ act: 'check', label: 'Check' }, { act: 'solve', label: 'Show the solution' }],
  act(a, { s, m }) { if (a === 'check') s.shown = true; else if (a === 'solve') { s.v = m.words.map((w) => w.ok); s.shown = true; } else { const i = +a.slice(2); s.v[i] = !s.v[i]; s.shown = false; } },
});

/* ---- 10.5 and 10.6 slide by hand ---- */
Book.sketch('10/slide', {
  title: 'Slide the cells together', kind: 'builder', about: 'Above, the heap after the marking; shaded cells are garbage. Fill in the heap as it is after the collection. Select a cell below, then its content. The next cell is selected for you.',
  params: { heap: { value: 'a queue', options: ['a queue', 'a list in the making', 'a box used twice', 'a trip'] } },
  setup({ heap }) { const s = state10(CASES10[heap]), want = s.after.cells.map(say10), kept = s.needed.flatMap((x, a) => x ? [a] : []), all = [...new Set([...want, ...kept.map((a) => say10(s.cells[a]))])], key = (t) => { const [g, v] = [t.slice(0, 3), t.slice(4)]; return ['CON', 'INT', 'FUN', 'LIS', 'REF', 'STR'].indexOf(g) * 1000 + (+v || 0); }; return { s, want, kept, all: all.sort((x, y) => key(x) - key(y)), mark: s.marks[0] }; },
  init: (m) => ({ v: m.want.map(() => null), mark: null, at: 0, shown: false }),
  draw({ m, s }) {
    const q = m.s, hs = m.mark ? m.mark.mark : -1, n = m.want.length, line = (i, y, cls = 'acc') => { const x = 16 + (i % 9) * 72, yy = y + Math.floor(i / 9) * 46; return V.line(x, yy - 12, x, yy + 30, cls, { sw: 2.6 }); }; let o = V.label(16, 14, m.mark ? 'before; the red line is the heap mark of a choice point' : 'before');
    o += cells10(q.cells.length, (a) => ({ t: say10(q.cells[a]), cls: q.needed[a] ? 'f-paper ink' : 'f-fill2 hair', tcls: q.needed[a] ? 'b' : 'mut' }), { y: 36 }) + (m.mark ? line(hs, 36) : ''); const y = 36 + high10(18) + 18; o += V.label(16, y - 22, 'after') + cells10(n, (i) => { const v = s.v[i], bad = s.shown && i === m.want.findIndex((t, k) => s.v[k] !== t); return { t: v ?? '', cls: bad ? 'f-paper acc' : s.at === i ? 'f-sel ink' : 'f-paper ink', tcls: bad ? 'acc b' : 'b', sw: s.at === i || bad ? 2.4 : 1, act: `at:${i}`, name: `new cell ${i}` }; }, { y }) + (m.mark && s.mark !== null ? line(s.mark, y) : '');
    const y2 = y + high10(Math.max(...[10, n])) + 8; o += V.label(16, y2, 'contents to choose from'); m.all.forEach((t, i) => { const x = 16 + (i % 8) * 81, yy = y2 + 10 + Math.floor(i / 8) * 26; o += V.rect(x, yy, 75, 21, 'f-paper ink', { act: `put:${i}`, name: t }) + V.code(x + 37.5, yy + 14.5, t, '', { a: 'middle', size: 11, act: `put:${i}` }); });
    if (m.mark) { const yy = y2 + 10 + 2 * 26 + 18; o += V.label(16, yy, 'the new heap mark'); for (let i = 4; i <= n; i++) { const x = 16 + (i - 4) * 40, on = s.mark === i, bad = s.shown && on && i !== q.after.marks[0].mark; o += V.rect(x, yy + 8, 34, 21, on ? (bad ? 'f-acc acc' : 'f-ink ink') : 'f-paper ink', { act: `mark:${i}`, name: `heap mark ${i}` }) + V.text(x + 17, yy + 22.5, i, on ? 'f-paper b' : '', { a: 'middle', size: 11.5, act: `mark:${i}` }); } }
    return V.svg(y2 + 10 + 2 * 26 + (m.mark ? 52 : 0), o);
  },
  say({ m, s }) {
    const q = m.s, i = s.shown ? m.want.findIndex((t, k) => s.v[k] !== t) : -1; if (!s.shown) return s.at < m.want.length ? `New cell ${s.at}. Which cell comes here, and where does its address lead now?` : m.mark && s.mark === null ? 'One question is left: where is the heap mark now?' : 'Press Check.';
    if (i >= 0) { const a = m.kept[i], old = say10(q.cells[a]), to = Cells.isAddress(q.cells[a]) ? Cells.valueOf(q.cells[a]) : -1; return `Cell ${i}: here comes the old cell ${a}, which holds \`${old}\`.${to < 0 ? ' It has no address, so its content stays the same.' : s.v[i] === null ? ` How many needed cells lie below ${to}?` : ` The address ${to} has to change to the number of needed cells below ${to}, which is ${q.to[to]}.`}`; }
    if (m.mark && s.mark !== q.after.marks[0].mark) return `The cells are right. ${s.mark === null ? 'Now choose the new heap mark.' : `The heap mark is wrong: below ${m.mark.mark} there were ${q.to[m.mark.mark]} needed cells, and they must stay below it.`}`; return `Right: ${q.cells.length} cells before, ${m.want.length} after. The call now reads its arguments from ${list10(q.after.regs.slice(1).map((c) => `\`${say10(c)}\``))}.`;
  },
  actions: [{ act: 'check', label: 'Check' }, { act: 'solve', label: 'Show the solution' }, { act: 'empty', label: 'Start over' }],
  act(a, { s, m }) { const [k, v] = a.split(':'); if (k === 'check') s.shown = true; else if (k === 'solve') { s.v = m.want.slice(); s.mark = m.mark ? m.s.after.marks[0].mark : null; s.at = m.want.length; s.shown = true; } else if (k === 'empty') { s.v = m.want.map(() => null); s.mark = null; s.at = 0; s.shown = false; } else if (k === 'at') { s.at = +v; s.shown = false; } else if (k === 'mark') { s.mark = +v; s.shown = false; } else if (k === 'put') { if (s.at < m.want.length) { s.v[s.at] = m.all[+v]; s.at++; } s.shown = false; } },
});

/* ---- 10.7 early reset ---- */
const EARLY10 = {
  'a stop': { p: 'visit :- town(T), guide(T, G), pay(G, 5), leave.\ntown(oslo).\ntown(rome).\nguide(oslo, team(ann, bob)).\nguide(oslo, eva).\nguide(rome, max).\npay(_, _).\nleave.', q: 'visit', at: 5, show: 0 },
  'an average': { p: NUMBERS10.split('\n').slice(2).join('\n') + '\nmean(R) :- supply(L), sum(L, 0, S), count(L, 0, N), R is S / N.\nsupply([4, 6]).\nsupply([]).\ncount([], N, N).\ncount([_|T], A, N) :- B is A + 1, count(T, B, N).', q: 'mean(R)', at: 6, show: 2 },
  'a team': { p: 'tour(T, G) :- town(T), guide(T, G), pay(G, 5).\ntown(oslo).\ntown(rome).\nguide(oslo, team(ann, bob)).\nguide(oslo, eva).\nguide(rome, max).\npay(_, _).', q: 'tour(T, G)', at: 4, show: 0 },
  'the stock': { ...R10.PROGRAMS.stock, show: 4 },
};
function entries10(s) {                      // every trail entry with the choice point that it belongs to, and what the collector does with it
  return s.trail.map((a, i) => { const m = s.marks.filter((q) => q.trail <= i).at(-1), older = m && (a < 100 ? a < m.mark : a < m.b), f = s.frames.find((q) => a >= q.at && a < q.at + q.size); return { a, b: m?.b, older, name: a < 100 ? s.names.get(a) || '' : f ? f.names[a - f.at - 3] : '', pred: f ? f.pred : 'the query', c: a < 100 ? s.cells[a] : f?.words[a - f.at], reset: s.resets.includes(a) }; });
}
Book.sketch('10/early', {
  title: 'Undo it now, or keep it?', kind: 'drill', about: 'The trail entries are bindings that are undone when the machine goes back. Decide for each: does the call, or anything else that is newer than its choice point, still read this variable? If not, the collector can unbind it at once.',
  params: { state: { value: 'a stop', options: Object.keys(EARLY10) } },
  setup({ state }) { const d = EARLY10[state], s = state10(d); return { d, s, without: state10(d, { early: false }), list: entries10(s) }; }, init: (m) => ({ pick: m.list.map((e) => e.older ? null : 'none'), shown: false }),
  draw({ m, s }) {
    const q = m.s, src = m.d.p.split('\n'); let o = program10(src.slice(m.d.show, m.d.show + 8).join('\n'), { y: 16, size: 10.5 }); const y = 16 + 8 * 14 + 8; o += V.label(16, y, 'the call') + V.code(76, y, q.goal, 'b', { size: 12 }) + regs10(q.regs, { x: 330, y });
    const t = y + 28; o += V.label(16, t, 'trail entry') + V.label(210, t, 'its value') + V.label(312, t, 'made since') + V.label(484, t, 'the collector');
    m.list.forEach((e, i) => { const yy = t + 24 + i * 28; const cp = q.frames.find((f) => f.at === e.b); o += V.text(16, yy, `cell ${e.a}`, '', { size: 12 }) + V.text(68, yy, e.name ? `${e.name} of ${e.pred}` : '', 'b', { size: 12 }) + V.code(210, yy, say10(e.c), '', { size: 11.5 }) + V.text(312, yy, cp ? `at ${e.b}, for ${cp.pred}` : '', '', { size: 12 }); if (!e.older) { o += V.text(484, yy, 'drops it: newer than the choice point', 'mut', { size: 11 }); return; } ['unbinds it', 'keeps it'].forEach((w, j) => { const on = s.pick[i] === w, bad = s.shown && on && (w === 'unbinds it') !== e.reset; o += V.rect(484 + j * 88, yy - 15, 82, 22, on ? (bad ? 'f-acc acc' : 'f-ink ink') : 'f-paper ink', { act: `p:${i}:${w}`, name: `${e.name}: ${w}` }) + V.text(525 + j * 88, yy, w, on ? 'f-paper b' : '', { a: 'middle', size: 11.5, act: `p:${i}:${w}` }); }); });
    const z = t + 24 + 3 * 28 + 6, ok = s.shown && m.list.every((e, i) => !e.older || (s.pick[i] === 'unbinds it') === e.reset); o += V.line(16, z - 14, 664, z - 14, 'hair') + (ok ? V.text(16, z + 4, `The heap has ${q.had} cells. After a collection: ${m.without.left} if every entry is kept, ${q.left} with these decisions.`, 'b', { size: 12.5 }) : V.text(16, z + 4, `The heap has ${q.had} cells.`, 'mut', { size: 12.5 })); return V.svg(z + 14, o);
  },
  say({ m, s }) {
    if (!s.shown) return m.list.some((e, i) => e.older && !s.pick[i]) ? 'Look at the arguments of the call, at the goals behind it, and at the newer choice points.' : 'Press Check.'; const i = m.list.findIndex((e, k) => e.older && (s.pick[k] === 'unbinds it') !== e.reset); if (i < 0) { const n = m.without.left - m.s.left; return n ? `Right. ${n} cells were kept only for a binding that the first step backwards would have undone.` : m.s.resets.length ? `Right. No cell is saved here, because somebody else holds the value too, but ${many10(m.s.resets.length, 'trail entry').replace('entrys', 'entries')} can go.` : 'Right. Nothing can be undone here.'; }
    const e = m.list[i], by = m.s.log.find((x) => x.to && x.to.includes(e.a)); if (e.reset) return `Nobody reads ${e.name} before the machine goes back to ${e.b}: ${m.s.regs.slice(1).some((c) => c === e.c) ? 'the call has the value in a register, not the variable' : 'neither the call nor a goal behind it contains it'}. And going back unbinds it.`; return `${e.name} is still read. ${by ? `${root10(m.s, by).replace(/^t/, 'T')} leads to it${by.via.kind === 'query' ? ', and its value will be printed' : by.via.at === e.a ? ', because a goal behind the call contains it' : ''}.` : ''}`;
  },
  actions: [{ act: 'check', label: 'Check' }, { act: 'solve', label: 'Show the solution' }],
  act(a, { s, m }) { if (a === 'check') s.shown = true; else if (a === 'solve') { s.pick = m.list.map((e) => !e.older ? 'none' : e.reset ? 'unbinds it' : 'keeps it'); s.shown = true; } else { const [, i, w] = a.split(':'); s.pick[+i] = w; s.shown = false; } },
});

/* ---- 10.8 what a copying collector does to the choice points ---- */
const ORDER10 = {
  'a menu': { p: 'menu(X) :- L = [soup, fish, cake], member(X, L), order(dish(X, 1), L).\norder(dish(X, _), _) :- ready(X).\nready(cake).\n' + MEMBER10, q: 'menu(X)', at: 3 },
  'the list first': { p: 'menu(X) :- L = [soup, fish, cake], member(X, L), order(L, dish(X, 1)).\norder(_, dish(X, _)) :- ready(X).\nready(cake).\n' + MEMBER10, q: 'menu(X)', at: 3 },
  'a meal': { p: 'meal(M) :- D = box(tea, milk), main(X), M = with(X, D), test(M).\nmain(soup).\nmain(fish).\nmain(cake).\ntest(with(cake, _)).', q: 'meal(M)', at: 3 },
  'a trip': { ...R10.PROGRAMS.trip },
};
// the state after a plain copying collection: for every new cell the old one, and which cells going back gives up although they are older than the choice point
function order10(name) {
  return once10('order' + name, () => {
    const d = ORDER10[name], s = state10(d, { collect: 'copy' }), slid = state10(d), from = s.after.cells.map((_, i) => s.to.indexOf(i)), old = s.marks[0].mark, mark = s.after.marks[0].mark, lost = from.map((a, i) => i >= mark && a < old), extra = from.map((a, i) => i < mark && a >= old);
    const follow = (collect) => { const r = R10.solve(d.p, d.q, { at: d.at, collect, answers: 4, limit: 20000, heap: 100, stack: 400 }), calls = R10.calls(d.p, d.q, { at: d.at, collect, answers: 4, limit: 20000, heap: 100, stack: 400, max: 40 }).slice(d.at).filter((c) => c.goal.startsWith(s.goal.match(/^\w+/)[0])).map((c) => c.goal.replace(/('[^']*'|\[\]|[\w+*/-]+)\(\)/g, '?')); return { answers: r.answers, end: r.end, calls }; };
    return { d, s, slid, from, old, mark, lost, extra, copy: follow('copy'), slide: follow('slide') };
  });
}
Book.sketch('10/order', {
  title: 'What does going back destroy?', kind: 'drill', about: 'The heap after a collection that copies cells in the order in which it finds them. Above each cell stand its new address and, in brackets, the old one. Select the cells that going back to the choice point will give up although they are older than it.',
  params: { program: { value: 'a menu', options: Object.keys(ORDER10) } },
  setup: ({ program }) => order10(program), init: (m) => ({ v: m.lost.map(() => false), shown: false }),
  draw({ m, s }) {
    let o = program10(m.d.p, { y: 16 }) + V.label(16, 112, 'the call') + V.code(76, 112, m.s.goal, 'b', { size: 12 }); const line = (i, y, w = 64) => { const x = 16 + (i % 10) * w, yy = y + Math.floor(i / 10) * 46; return V.line(x, yy - 14, x, yy + 32, 'acc', { sw: 2.8 }); };
    o += V.label(16, 140, `before: the heap mark is ${m.old}`) + cells10(m.s.cells.length, (a) => ({ t: say10(m.s.cells[a]), cls: !m.s.needed[a] ? 'f-fill2 hair' : 'f-paper ink', tcls: !m.s.needed[a] ? 'mut' : a >= m.old ? '' : 'b' }), { y: 164, per: 10, w: 64 }).replace(/font-size="11"/g, 'font-size="10"') + line(m.old, 164); const y = 164 + 46 * 2 + 14;
    o += V.label(16, y - 6, `after copying: the heap mark is ${m.mark}`); m.s.after.cells.forEach((c, i) => { const x = 16 + i * 64, on = s.v[i], bad = s.shown && i === m.lost.findIndex((q, k) => q !== s.v[k]); o += V.text(x + 2, y + 16, i, 'mut', { size: 10 }) + V.text(x + 56, y + 16, `(${m.from[i]})`, 'mut', { a: 'end', size: 10 }) + V.rect(x, y + 20, 64, 24, on ? (bad ? 'f-acc acc' : 'f-ink ink') : bad ? 'f-paper acc' : 'f-paper ink', { act: `t:${i}`, name: `new cell ${i}: ${say10(c)}`, sw: bad ? 2.4 : 1 }) + V.code(x + 32, y + 36, say10(c), on ? 'f-paper b' : m.from[i] < m.old ? 'b' : '', { a: 'middle', size: 10, act: `t:${i}` }); }); o += line(m.mark, y + 20);
    const z = y + 72, ok = s.shown && m.lost.every((x, i) => x === s.v[i]), name = m.d.q.match(/^\w+/)[0]; if (ok) { const col = (x, t, r) => V.text(x, z, t, 'b', { size: 12 }) + r.calls.slice(0, 3).map((c, i) => V.code(x, z + 18 + i * 15, V.cut(c, 48), '', { size: 10.5 })).join('') + V.text(x, z + 18 + 3 * 15 + 2, r.answers.length ? `answer: ${r.answers.join('; ')}` : r.end === 'finished' ? 'no answer' : 'does not end', r.answers.join() === m.slide.answers.join() ? 'b' : 'acc b', { size: 12 }); o += col(16, 'the run goes on, after copying', m.copy) + col(350, 'after sliding', m.slide); } return V.svg(z + 70, o);
  },
  say({ m, s }) {
    if (!s.shown) return `When the machine goes back, the top becomes ${m.mark}. Compare the old addresses with the old heap mark, ${m.old}.`; const i = m.lost.findIndex((x, k) => x !== s.v[k]); if (i >= 0) return m.lost[i] ? `New cell ${i} lies at or above the mark ${m.mark}, so it is given up. It was cell ${m.from[i]}, older than the choice point.` : i >= m.mark ? `New cell ${i} is given up, and rightly: it was cell ${m.from[i]}, which is newer than the choice point.` : `New cell ${i} lies below the mark ${m.mark}. It stays.`;
    const n = m.lost.filter(Boolean).length; if (!n) return `Right: none. No needed cell that is newer than the choice point has got an address below the mark, so in this state the order was kept by chance.`; return `Right. ${many10(m.extra.filter(Boolean).length, 'newer cell')} got the low addresses, and as many old ones are lost. The next attempt writes over them, and ${m.copy.answers.length ? 'this time nobody reads them afterwards' : 'the answer is gone'}.${m.copy.calls.some((c) => c.includes('?')) ? ' (The ? stands for a cell that is no term any more.)' : ''}`;
  },
  actions: [{ act: 'check', label: 'Check' }, { act: 'solve', label: 'Show the solution' }],
  act(a, { s, m }) { if (a === 'check') s.shown = true; else if (a === 'solve') { s.v = m.lost.slice(); s.shown = true; } else { const i = +a.slice(2); s.v[i] = !s.v[i]; s.shown = false; } },
});

/* ---- 10.9 when to collect ---- */
const FACTORS10 = [1.25, 1.5, 2, 3, 4, 6, 8], KEPT10 = [20, 60, 100, 200];
const policy10 = (k, how, grow) => once10(`policy${k},${how},${grow}`, () => { const m = R10.measure(R10.PROGRAMS.keep.p, `keep(${k}, 120, S)`, { first: 50, grow, collect: how === 'sliding' ? 'slide' : 'segments', heap: 20000, stack: 5000 }); return { peak: m.peak, count: m.count, looked: m.looked, written: m.written, per: m.looked / m.collections.at(-1).written, pts: [[0, 0], ...m.collections.flatMap((c) => [[c.written, c.had], [c.written, c.left]]), [m.written, m.top]] }; });
Book.sketch('10/when', {
  title: 'When to collect', kind: 'race', about: 'A list is kept while 120 jobs are done. After each collection, the next one is due when the heap holds the kept cells times the factor. A look is one visit of the collector to a cell. The looks per cell are counted up to the last collection.',
  params: { collector: { value: 'sliding', options: ['sliding', 'copying'] }, times: { value: '2', options: FACTORS10.map(String), label: 'factor' }, list: { value: '100', options: KEPT10.map(String), label: 'items in the kept list' } },
  setup: ({ collector, times, list }) => ({ r: policy10(+list, collector, +times), all: ['sliding', 'copying'].map((h) => FACTORS10.map((f) => [f, policy10(+list, h, f).per])) }),
  draw({ m, p }) {
    const { r } = m, x = 50, y = 34, W = 320, H = 160, top = Math.max(...r.pts.map((q) => q[1])), st = [50, 100, 200, 500, 1000, 2000].find((s) => top / s <= 4), yMax = Math.ceil(top / st) * st, X = (v) => x + v / r.written * W, Y = (v) => y + H - v / yMax * H; let o = V.label(16, 16, 'cells in use'); for (let t = 0; t <= yMax; t += st) o += V.line(x, Y(t), x + W, Y(t), t ? 'hair' : 'ink') + V.text(x - 5, Y(t) + 3.5, num10(t), 'mut', { a: 'end', size: 10 });
    o += V.path('M' + r.pts.map(([a, b]) => `${V.n(X(a))},${V.n(Y(b))}`).join(' L'), 'ink', { sw: 1.3 }) + V.text(x + W, y + H + 15, `${num10(r.written)} cells written`, 'mut', { a: 'end', size: 10 }); const nums = [['collections', num10(r.count)], ['most cells in use', num10(r.peak)], ['looks', num10(r.looked)], ['looks per cell written', r.per.toFixed(1)]]; nums.forEach(([a, b], i) => { o += V.text(16 + i * 92, y + H + 44, a, 'mut', { size: 10 }) + V.text(16 + i * 92, y + H + 61, b, i === 3 ? 'acc b' : 'b', { size: 14 }); });
    return V.svg(y + H + 70, o + V.plot({ x: 440, y: 34, w: 160, h: 160, xmin: 1, xmax: 8, ymin: 0, ymax: 14, xticks: [1, 2, 4, 6, 8], yticks: [0, 2, 5, 10], xlab: 'factor', ylab: 'looks per cell written', mark: +p.times, series: [{ name: 'sliding', cls: p.collector === 'sliding' ? 'acc' : 'ink', pts: m.all[0] }, { name: 'copying', cls: p.collector === 'copying' ? 'acc' : 'ink', pts: m.all[1] }] }));
  },
  say: ({ m, p }) => `Each collection keeps the ${2 * +p.list} cells of the list and little else. ${p.collector === 'sliding' ? 'Sliding looks at every kept cell once and at the whole heap twice.' : 'Copying looks at every kept cell twice and never at garbage. (The area for the copies is not counted.)'} With a larger heap there are fewer collections${p.collector === 'sliding' ? ', but the price cannot fall below 2 looks for each cell written' : ', and the price goes towards 0'}.`,
});

/* ---- 10.10 what the host sees ---- */
const HOST10 = {
  'a long loop': { p: R10.PROGRAMS.row.p.split('\n').slice(0, 5).join('\n') + '\nwatch(0) :- !.\nwatch(N) :- job, keep(level(N, high)), M is N - 1, watch(M).', q: 'watch(5)', show: 5, first: 80 },
  'a search': { p: MEMBER10 + '\nfind(X) :- member(N, [1, 2, 3]), X is N * N, keep(found(X)), X > 5.', q: 'find(X)', show: 2, first: 60 },
};
function host10(name) {
  return once10('host' + name, () => {
    const d = HOST10[name], rows = [], text = (t) => Control.write(t).replace(/\b_\d+/g, '_'); let raw = null, handle = null;
    const there = (m) => { const a = Cells.valueOf(raw); if (a >= m.mem.top) return 'a free cell'; if (Cells.tagOf(m.mem.cells[a]) !== Cells.FUN) return `cell ${a}: ${say10(m.mem.cells[a])}`; const t = m.mem.read(raw); return L.hasCycle(t) ? 'a cyclic term' : text(t); };
    const r = R10.load(d.p, d.q, { first: d.first, heap: 400, stack: 400, host: { 'keep/1': (m, [c]) => { if (raw === null) { raw = m.mem.deref(c); handle = m.hold(c); } rows.push({ goal: `keep(${text(m.mem.read(c))})`, top: m.mem.top, count: m.count, raw: say10(raw), reads: there(m), handle: handle.valid ? say10(handle.cell) : 'void', text: handle.valid ? handle.text() : '' }); } } }); r.machine.next(); return { d, rows };
  });
}
Book.sketch('10/handle', {
  title: 'A cell, and a handle', kind: 'comparison', about: 'The program calls keep/1, which is a function of the host. At the first call the host keeps the term in two ways: it copies the cell that stands for it, and it asks for a handle.',
  params: { program: { value: 'a long loop', options: Object.keys(HOST10) } }, setup: ({ program }) => host10(program), steps: (m) => m.rows.length - 1, k0: 2,
  draw({ m, k }) {
    let o = program10(m.d.p.split('\n').slice(m.d.show).join('\n'), { y: 16, size: 11, step: 15 }) + V.label(16, 60, 'the machine calls') + V.label(168, 60, 'collections so far') + V.label(304, 60, 'the copied cell') + V.label(504, 60, 'the handle'); m.rows.forEach((r, i) => { const y = 86 + i * 30, now = i === k; if (i > k) return; if (now) o += V.rect(12, y - 17, 656, 25, 'f-sel'); const bad = r.reads !== m.rows[0].reads; o += V.code(16, y, r.goal, now ? 'b' : '', { size: 11 }) + V.text(204, y, r.count, '', { size: 12 }) + V.code(304, y, r.raw, '', { size: 11 }) + V.code(364, y, V.cut(r.reads, 21), bad ? 'acc b' : 'b', { size: 11 }) + V.code(504, y, r.handle, '', { size: 11 }) + V.code(560, y, V.cut(r.text, 18), 'b', { size: 11 }); }); return V.svg(86 + 4 * 30 + 12, o);
  },
  say({ m, k }) { const r = m.rows[k], a = m.rows[0], old = r.reads === a.reads; if (!k) return `The host gets \`${a.text}\`. The cell \`${a.raw}\` stands for it at this moment, and both ways work.`; return `${r.count ? `The collector has run ${r.count === 1 ? 'once' : `${r.count} times`}. ` : 'The machine has gone back and tried the next number. '}${old ? 'The copied cell still leads to the term.' : r.reads === 'a free cell' ? `Address ${r.raw.slice(4)} is now above the top. The cell there is free, and the next term will be written over it.` : `The copied cell now leads to something else: ${r.reads.startsWith('cell') ? r.reads.replace(/: (.*)$/, ' holds `$1`') : `\`${r.reads}\``}.`} ${r.handle === 'void' ? 'The term of the first call is gone, and the handle says so.' : `The handle has followed the term to \`${r.handle}\`.`}`; },
});
