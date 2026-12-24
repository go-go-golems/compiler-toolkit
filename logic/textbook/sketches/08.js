// Chapter 8's interactives. Every state comes from a recorded run of the compiled machine (Engine.record).
const E8 = Engine, one8 = new Cells.Memory(8), say8 = (c) => c === undefined ? '' : one8.say(c), many8 = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const PROGS8 = {
  'one owner': { p: 'owner(rex, ann).\ncity(ann, oslo).\nhome(D, C) :- owner(D, P), city(P, C).', q: 'home(rex, C)' },
  'two owners': { p: 'owner(rex, ann).\nowner(rex, bob).\ncity(ann, oslo).\ncity(bob, rome).\nhome(D, C) :- owner(D, P), city(P, C).', q: 'home(rex, C)' },
  'a cut': { p: 'owner(rex, ann).\nowner(rex, bob).\ncity(ann, oslo).\ncity(bob, rome).\nhome(D, C) :- owner(D, P), !, city(P, C).\nhome(_, nowhere).', q: 'home(rex, C)' },
  'a condition': { p: 'price(small, 3).\nprice(large, 8).\nfee(N, P) :-\n  ( N < 10 -> S = small ; S = large ),\n  price(S, P).', q: 'fee(50, P)' },
  'three levels': { p: 'edge(a, b).\nlink(X, Y) :- edge(X, Y).\nmeet(X, Z) :- link(X, Y), link(Z, Y).\ntwice(X) :- meet(X, Z), meet(Z, X).', q: 'twice(a)' },
  'an error': { p: 'price(tea, 3).\nask(X, P) :- catch(find(X, P), missing, P = 0).\nfind(X, P) :- price(X, P).\nfind(_, _) :- throw(missing).', q: 'ask(milk, P)' },
};
const RUNS8 = new Map(), run8 = (p, q, o = {}) => { const k = JSON.stringify([p, q, o]); if (!RUNS8.has(k)) RUNS8.set(k, E8.record(p, q, o)); return RUNS8.get(k); };

/* ---- shared drawings ---- */
// the code of the program, one line for each instruction; now: the instruction just carried out, next: the one that P names
function code8(rows, { x, y, w, now, next, act, step = 13.6, max = 60 }) {
  let list = []; for (const r of rows) { if (r.start) list.push({ head: E8.predText(r.pred) }); list.push(r); }
  if (list.length > max) { const i = Math.max(0, list.findIndex((r) => r.at === (now ?? next))), from = Math.max(0, Math.min(list.length - max, i - Math.floor(max / 2))); list = list.slice(from, from + max); }
  let o = ''; list.forEach((r, i) => { const yy = y + i * step; if (r.head) { o += V.code(x, yy, r.head, 'b', { size: 10.5 }); return; } const on = r.at === now; if (on) o += V.rect(x - 4, yy - 10.5, w, 13.5, 'f-sel'); if (act) o += V.rect(x - 4, yy - 10.5, w, 13.5, on ? 'f-sel' : 'f-paper', { sw: 0, act: act + r.at, name: `instruction ${r.at}: ${r.text}` }); o += V.text(x + 14, yy, r.at, r.at === next ? 'acc b' : 'mut', { a: 'end', size: 10, act: act && act + r.at }) + V.code(x + 20, yy, V.cut(r.text, Math.floor((w - 24) / 6.05)), on ? 'b' : '', { size: 10, act: act && act + r.at }) + (r.at === next && next !== now ? V.path(`M${x - 13},${yy - 3.5} H${x - 5}`, 'acc', { arrow: 'ara', sw: 1.6 }) : ''); });
  return { svg: o, h: list.length * step };
}
const wordText8 = (f, frame, i) => { const c = f.words.get(frame.at + i), head = frame.kind === 'env' ? 3 : 7; return i < head ? String(c) : f.blank && f.blank.has(frame.at + i) ? '' : say8(c); };
// where the words of a frame are drawn: { i, col, row, span }; row 0 is the lowest
function words8(fr) { const head = fr.kind === 'env' ? 3 : 7, out = []; for (let i = 0; i < fr.size; i++) { const k = i - head; if (k < 0) out.push({ i, row: 0, col: fr.kind === 'env' ? i * .78 : i, span: fr.kind === 'env' ? .78 : 1 }); else if (fr.kind === 'env' && k < 3) out.push({ i, row: 0, col: 2.34 + k * 1.55, span: 1.55 }); else { const q = fr.kind === 'env' ? k - 3 : k; out.push({ i, row: 1 + Math.floor(q / 4), col: (q % 4) * 1.55, span: 1.55 }); } } return out; }
const frameHeight8 = (fr) => 17 + 30 * (1 + Math.max(...words8(fr).map((q) => q.row)));
// one frame of the stack: a title and its words
function frame8(f, fr, { x, y, w, hot = true }) {
  const env = fr.kind === 'env', kept = fr.how === 'kept', nm = E8.WORDS[fr.kind], h = frameHeight8(fr) - 3, top = Math.round((h + 3 - 17) / 30) - 1, title = env ? `environment of ${fr.pred ?? ''}` : fr.n || !fr.pred ? `choice point for ${fr.pred ?? ''}` : `choice point in ${fr.pred}`; let o = V.rect(x, y, w, h, env ? (kept ? 'f-paper mut dash' : 'f-paper ink') : 'f-fill2 ink') + V.text(x + 5, y + 11.5, fr.at, 'mut', { size: 10 }) + V.text(x + 32, y + 11.5, title, 'b', { size: 10.5 });
  if (f.e === fr.at) o += V.text(x - 5, y + 12, 'E', 'acc b', { a: 'end', size: 12 }); if (f.b === fr.at) o += V.text(x - 5, y + 12, 'B', 'acc b', { a: 'end', size: 12 }); if (kept) o += V.text(x + w - 5, y + 11.5, `kept for ${fr.by}`, 'acc', { a: 'end', size: 10 });
  const cw = (w - 8) / 7, head = env ? 3 : 7; for (const { i, row, col, span } of words8(fr)) {
    const cx = x + 4 + col * cw, cy = y + 26 + (top - row) * 30, hit = hot && f.fresh && f.fresh.includes(fr.at + i) && !(f.blank && f.blank.has(fr.at + i)), bad = f.wrong && f.wrong.has(fr.at + i), lab = i < head ? nm[i] : env ? `Y${i - 2}${fr.names && fr.names[i - 3] ? ' ' + (fr.names[i - 3] === 'barrier' ? 'cut' : fr.names[i - 3]) : ''}` : `A${i - 6}`;
    o += V.text(cx + 2, cy - 3, lab, hit ? 'acc' : 'mut', { size: 10 }) + V.rect(cx, cy, span * cw, 15, hit ? 'f-sel acc' : 'f-paper hair', { sw: hit ? 1.6 : 1 }) + V.code(cx + span * cw / 2, cy + 11, V.cut(wordText8(f, fr, i), Math.floor(span * cw / 6)), bad ? 'acc b' : hit ? 'b' : '', { a: 'middle', size: 10 });
  }
  return o;
}
const MOST8 = 9;                                                       // a drawing shows at most this many frames, the newest ones
// the stack grows upwards from the line at `low`
function stack8(f, { x, low, w, empty = true }) { let o = V.line(x, low, x + w, low, 'mut'), y = low - 3; const older = Math.max(0, f.stack.length - MOST8); if (older) { o += V.text(x + 4, y - 5, `… ${many8(older, 'older frame')}`, 'mut', { size: 11 }); y -= 18; } for (const fr of f.stack.slice(older)) { y -= frameHeight8(fr); o += frame8(f, fr, { x, y, w }); } if (!f.stack.length && empty) o += V.text(x + 4, low - 7, 'empty', 'mut', { size: 11 }); return { svg: o, y }; }
const stackHeight8 = (frames) => Math.max(...frames.map((f) => f.stack.slice(-MOST8).reduce((n, fr) => n + frameHeight8(fr), f.stack.length > MOST8 ? 21 : 3)), 24);
// the machine's registers, then A1, X4 and so on. Registers whose content no longer counts are left empty
function regs8(f, { x, y, w, count, arity, cut = true, frames = true }) {
  let o = V.label(x - 26, y, 'registers'), yy = y + 8; const box = (name, val, hot, off) => { o += V.text(x - 5, yy + 12.5, name, hot ? 'acc b' : 'mut', { a: 'end', size: 10.5 }) + V.rect(x, yy, w, 17, hot ? 'f-sel acc' : off ? 'f-paper hair' : 'f-paper ink', { sw: hot ? 1.6 : 1 }) + V.code(x + w / 2, yy + 12, V.cut(val, Math.floor(w / 6)), hot ? 'b' : '', { a: 'middle', size: 10 }); yy += 20; };
  const ch = f.changed || []; box('P', String(f.p), false); box('CP', String(f.cp), ch.includes('cp')); if (frames) { box('E', String(f.e), ch.includes('e')); box('B', String(f.b), ch.includes('b')); } if (cut) box('cut', String(f.b0), ch.includes('b0')); yy += 8; const n = f.in ? +f.in.pred.split('/').pop() : arity;
  for (let i = 1; i <= count; i++) box(E8.place(i, Math.max(n, arity)), f.valid.has(i) ? say8(f.x[i]) : '', (f.regs || []).includes(i), !f.valid.has(i)); return { svg: o, y: yy };
}
function heap8(f, { x, y, w, size, cells = 9 }) {
  const cw = w / cells; const rows = Math.ceil(size / cells); let o = V.label(x, y, 'heap'); for (let i = 0; i < size; i++) { const cx = x + (i % cells) * cw, cy = y + 18 + (rows - 1 - Math.floor(i / cells)) * 34, on = i < f.top, hit = (f.hits || []).includes(i), un = on && f.cells[i] === Cells.cell(Cells.REF, i); o += V.text(cx + 2, cy - 3, `${i}${un && f.names.has(i) ? ' ' + f.names.get(i) : ''}`, hit ? 'acc' : 'mut', { size: 10 }) + V.rect(cx, cy, cw, 16, hit ? 'f-sel acc' : on ? 'f-paper ink' : 'f-paper hair', { sw: hit ? 1.6 : 1 }) + V.code(cx + cw / 2, cy + 11.5, on ? V.cut(say8(f.cells[i]), Math.floor(cw / 6)) : '', hit ? 'b' : '', { a: 'middle', size: 10 }); } return { svg: o, y: y + 18 + Math.ceil(size / cells) * 34 };
}
const ends8 = (m) => ({ regs: Math.max(1, ...m.frames.flatMap((f) => [...f.valid])), heap: Math.max(1, ...m.frames.map((f) => f.top)), arity: Math.max(...m.rows.filter((r) => r.pred).map((r) => r.pred.arity), 1) });
// code, registers, stack, heap and trail in one picture
function machine8(m, f, { w = 680, cut = true, rows = m.rows, src } = {}) {
  const z = m.size ||= ends8(m), sx = 342, sw = w - sx - 10; let o = V.label(24, 18, 'code'); const c = code8(rows, { x: 24, y: 34, w: 188, now: f.at, next: f.p, max: 36 }); o += c.svg; const r = regs8(f, { x: 258, y: 18, w: 58, count: Math.min(z.regs, 9), arity: 0, cut }); o += r.svg;
  const low = 26 + (m.high ||= stackHeight8(m.frames)); o += V.label(sx, 18, 'stack, the newest frame on top') + stack8(f, { x: sx, low, w: sw }).svg; const hy = low + 20, cells = 5, h = heap8(f, { x: sx, y: hy, w: sw, size: Math.min(z.heap, 15), cells }); o += h.svg; const ty = h.y + 8; o += V.label(sx, ty, 'trail') + V.code(sx + 44, ty, f.trail.length ? V.cut(f.trail.join(' '), 44) : 'empty', f.trail.length ? '' : 'mut', { size: 10.5 });
  let end = ty + 10; if (src) { o += V.label(sx, ty + 26, 'program'); src.split('\n').forEach((l, i) => { o += V.code(sx, ty + 42 + i * 13, l, '', { size: 10 }); end = ty + 46 + i * 13; }); }
  return V.svg(Math.max(34 + c.h, r.y, end) + 2, o, w);
}

/* ---- 8.3 the machine with frames ---- */
Book.sketch('08/frames', {
  title: 'Code, registers and stack', kind: 'stepper', about: 'The instruction just carried out is marked, and what it changed is red. The arrow in the code is P. An environment is white, a choice point shaded.',
  params: { program: { value: 'one owner', options: Object.keys(PROGS8) }, last: { value: false, label: 'free the frame before the last goal (Section 8.8)' } },
  setup: ({ program, last }) => run8(PROGS8[program].p, PROGS8[program].q, { lastCall: last, own: program === 'an error' }), steps: (m) => m.frames.length - 1, k0: 1,
  draw: ({ m, k, p = {}, w = 680 }) => machine8(m, m.frames[k], { w, src: PROGS8[p.program]?.p, cut: m.rows.some((r) => /^(get_level|neck_cut)$/.test(r.ins[0])) }),
  say: ({ m, k, p }) => `${k ? '' : `The query is \`${PROGS8[p.program].q}\`. `}${m.frames[k].text}`,
});

/* ---- 8.2 the reader is the register P ---- */
const WALKS8 = {
  'one goal': { p: 'feeds(P, D) :- loves(D, P).\nloves(D, P) :- owner(D, P).\nowner(tom, bob).\npets(D, P) :- feeds(P, D).', q: 'pets(tom, P)' },
  'two goals': { p: PROGS8['one owner'].p, q: 'home(rex, C)' },
  'three levels': PROGS8['three levels'],
};
const JUMPS8 = ['call', 'execute', 'proceed', 'stop'], stops8 = (m) => m.frames.map((f, i) => i).filter((i) => i === 0 || JUMPS8.includes(m.frames[i].op));
const jumpText8 = (m, f) => f.op === 'start' ? 'The query has called its goal' : `Instruction ${f.at}, \`${E8.showInstruction(f.ins, 9)}\`, has been carried out`;
Book.sketch('08/calls', {
  title: 'Where does it go on?', kind: 'puzzle', about: 'You are the register P. After every jump, select the next instruction. The instructions between two jumps run by themselves.',
  params: { program: { value: 'one goal', options: Object.keys(WALKS8) } }, setup: ({ program }) => { const r = run8(WALKS8[program].p, WALKS8[program].q, { lastCall: false, answers: 1 }); return { ...r, stops: stops8(r) }; }, init: () => ({ i: 0, msg: '', path: [] }),
  draw({ m, s, p }) {
    const f = m.frames[m.stops[s.i]], z = m.size ||= ends8(m); let o = V.label(24, 18, 'code: select the next instruction'); const c = code8(m.rows, { x: 24, y: 36, w: 200, now: f.at, act: f.op === 'stop' ? undefined : 'go:' }); o += c.svg; const r = regs8({ ...f, p: '?' }, { x: 300, y: 18, w: 66, count: Math.min(z.regs, 6), arity: 0, cut: false, frames: false }); o += r.svg;
    o += V.label(400, 18, 'query') + V.code(400, 36, WALKS8[p.program].q, 'b', { size: 12 }) + V.label(400, 62, 'program'); const src = WALKS8[p.program].p.split('\n'); src.forEach((l, i) => { o += V.code(400, 78 + i * 14, l, '', { size: 10 }); }); const y = 78 + src.length * 14 + 14; o += V.label(400, y, 'your way so far'); s.path.forEach((q, i) => { o += V.code(400 + Math.floor(i / 7) * 130, y + 17 + (i % 7) * 15, q, '', { size: 10.5 }); }); return V.svg(Math.max(36 + c.h, r.y, y + 17 + Math.min(7, m.stops.length) * 15) + 2, o);
  },
  say: ({ m, s }) => { const f = m.frames[m.stops[s.i]]; if (s.msg) return s.msg; if (f.op === 'stop') return `${f.text} You have made every jump of this run.`; return `${jumpText8(m, f)}. CP is ${f.cp}. Which instruction comes next?`; },
  actions: [{ act: 'hint', label: 'Show the next one' }, { act: 'again', label: 'Start over' }],
  act(a, { s, m }) {
    if (a === 'again') { s.i = 0; s.msg = ''; s.path = []; return; } const f = m.frames[m.stops[s.i]]; if (f.op === 'stop') return; const want = f.p, got = a === 'hint' ? want : +a.slice(3);
    if (got !== want) { s.msg = f.op === 'proceed' ? `Not ${got}. A clause has been proved, and \`proceed\` copies CP into P. What is CP now?` : f.op === 'start' ? `Not ${got}. The query calls the predicate named in its goal. Where does the code of that predicate begin?` : got === f.at + 1 ? `Not ${got}. That is the instruction behind the \`${f.op}\`. It has to wait until the goal has been proved.` : `Not ${got}. \`${f.op}\` goes to the first instruction of the predicate that it names.`; return; }
    s.path.push(`${f.op === 'start' ? 'query' : `${f.at} ${f.op}`} → ${want}`); s.i++; s.msg = '';
  },
});

/* ---- 8.3 which variables need a place in the frame? ---- */
const CLAUSES8 = ['home(D, C) :- owner(D, P), city(P, C).', 'reverse([H|T], R) :- reverse(T, S), append(S, [H], R).', 'fact(N, F) :- N > 0, M is N - 1, fact(M, G), F is N * G.', 'visit(X, Y, Z) :- near(X, Y), open(Y), pay(Y, Z, W), leave(W).', 'last(L, X) :- append(_, [X], L).'];
const clause8 = (s) => E8.load(s).clauses[0], builtin8 = (g) => E8.BUILTIN.has(L.keyOf(L.deref(g)));
function stretches8(c) { const out = [[L.show(c.head, { deref: false })]]; c.body.forEach((g, i) => { out.at(-1).push(Control.write(g, 999)); if (!builtin8(g) && i < c.body.length - 1) out.push([]); }); return out; }
Book.sketch('08/permanent', {
  title: 'Register or frame?', kind: 'puzzle', about: 'Decide for every variable whether a register is enough or whether it needs a place in the environment. A line stands wherever a call may overwrite all registers.',
  params: { clause: { value: CLAUSES8[0], options: CLAUSES8 } },
  setup: ({ clause }) => { const c = clause8(clause), k = E8.compile(c, { lastCall: false }), vars = [...k.uses].filter(([v]) => v.name !== '_' && v.name !== 'barrier').map(([v, u]) => ({ name: v.name, where: [...u.stretches], frame: k.permanent.includes(v) })); return { c, k, vars, parts: stretches8(c) }; }, init: (m) => ({ pick: m.vars.map(() => null), shown: false }),
  draw({ m, s, p }) {
    let o = V.code(20, 20, p.clause, 'b', { size: 12 }) + V.label(20, 50, 'variable'), n = m.parts.length, x0 = 252, cw = (668 - x0) / n; const h = 46 + Math.max(...m.parts.map((q) => q.length)) * 14; m.parts.forEach((q, i) => { q.forEach((t, j) => { o += V.code(x0 + i * cw + 8, 50 + j * 14, V.cut(t, Math.floor(cw / 5.9)), '', { size: 9.8 < 10 ? 10 : 10 }); }); });
    m.vars.forEach((v, i) => { const y = h + 28 + i * 30, bad = s.shown && (s.pick[i] === 'frame') !== v.frame; o += V.code(34, y, v.name, bad ? 'acc b' : 'b', { size: 14 }); ['register', 'frame'].forEach((t, j) => { const on = s.pick[i] === t; o += V.rect(74 + j * 82, y - 15, 76, 22, on ? (bad ? 'f-acc acc' : 'f-ink ink') : 'f-paper ink', { act: `set:${i}:${t}`, name: `${v.name}: ${t}` }) + V.text(112 + j * 82, y, t, on ? 'f-paper b' : '', { a: 'middle', size: 11.5, act: `set:${i}:${t}` }); }); if (s.shown) v.where.forEach((w) => { o += V.circle(x0 + w * cw + 18, y - 4, 4.5, bad ? 'f-acc' : 'f-ink'); }); if (s.shown && v.where.length > 1) o += V.line(x0 + v.where[0] * cw + 18, y - 4, x0 + v.where.at(-1) * cw + 18, y - 4, bad ? 'acc' : 'ink', { sw: 1.4 }); });
    const H = h + 28 + Math.max(...CLAUSES8.map((c) => new Set(c.match(/\b[A-Z]\b/g)).size)) * 30; for (let i = 1; i < n; i++) o += V.line(x0 + i * cw, 38, x0 + i * cw, h + 14 + m.vars.length * 30, 'acc dash') + V.text(x0 + i * cw, h + 28 + m.vars.length * 30, 'a call', 'acc', { a: 'middle', size: 10.5 }); return V.svg(H, o);
  },
  say({ m, s }) {
    if (!s.shown) { const left = s.pick.filter((x) => !x).length; return left ? `${many8(left, 'variable')} still to decide. ${m.parts.length === 1 ? 'Is there anything in this clause after its call?' : 'Where does each variable occur?'}` : 'Press Check.'; } const bad = m.vars.filter((v, i) => (s.pick[i] === 'frame') !== v.frame);
    if (!bad.length) { const f = m.vars.filter((v) => v.frame).map((v) => v.name); return f.length ? `Right. ${f.join(', ')} ${f.length === 1 ? 'occurs' : 'occur'} on both sides of a call. The code begins with \`allocate ${f.length}\`.` : 'Right. Nothing is needed after the call, so this clause has no environment at all.'; }
    const v = bad[0]; return v.frame ? `${v.name} is needed again after a call. By then its register may have been used for something else.` : `${v.name} occurs only ${v.where[0] === 0 ? 'before or in the first call' : 'between two calls'}. A register lasts that long, so a place in the frame is not needed.`;
  },
  actions: [{ act: 'check', label: 'Check' }, { act: 'solve', label: 'Show the solution' }], act(a, { s, m }) { if (a === 'check') s.shown = true; else if (a === 'solve') { s.pick = m.vars.map((v) => v.frame ? 'frame' : 'register'); s.shown = true; } else { const [, i, t] = a.split(':'); s.pick[+i] = t; s.shown = false; } },
});

/* ---- 8.4 the reader fills in a choice-point frame ---- */
const FILL8 = { 'the first owner': ['two owners', 0], 'a city, one choice deeper': ['two owners', 1], 'a clause with a cut': ['a cut', 1] };
const WHY8 = [(f, w) => `the newest choice point before this one, which is still in the register B: ${w}.`, (f, w, g) => g === f.p ? `the instruction to go on with when this clause fails. Instruction ${f.p} is the first clause itself.` : g === f.at ? 'the instruction to go on with after a failure. The try itself would save the frame again, and nothing would have changed.' : `the instruction behind the try, ${w}: it leads to the next clause.`, (f, w) => `the content of the register E, ${w}, so that the clause tried next finds the caller’s environment.`, (f, w) => `the content of the register CP, ${w}. The next clause has to go on at the same place when it has been proved.`, (f, w) => `the length of the trail at this moment, ${w}. What is noted later will be undone.`, (f, w) => `the top of the heap, ${w}. What is written later will be given up.`, (f, w) => `the number of arguments that follow, ${w}.`];
Book.sketch('08/fill', {
  title: 'What does try write down?', kind: 'builder', about: 'The marked instruction try is about to save a choice-point frame. Select a word of the frame, then its content.',
  params: { moment: { value: 'the first owner', options: Object.keys(FILL8) } },
  setup: ({ moment }) => { const [prog, nth] = FILL8[moment], r = run8(PROGS8[prog].p, PROGS8[prog].q, { lastCall: false }), i = r.frames.map((f, k) => k).filter((k) => r.frames[k].op === 'try')[nth], after = r.frames[i], f = r.frames[i - 1], fr = after.stack.find((q) => q.at === after.b), want = Array.from({ length: fr.size }, (_, k) => wordText8(after, fr, k)); return { ...r, f: { ...f, at: after.at, p: after.at, fresh: [], changed: [], regs: [], hits: [] }, after, fr, want, values: [...new Set([...want.slice(0, 7), String(after.at), String(after.p), String(fr.at), '0', '1', '2'])].sort((a, b) => a - b), cells: [...new Set([...want.slice(7), say8(f.x[1]), say8(f.x[2]), 'CON ann', 'CON bob'])] }; },
  init: (m) => ({ v: m.want.map(() => null), at: 0, shown: false }),
  draw({ m, s }) {
    const f = m.f, sx = 330, sw = 340; let o = V.label(24, 18, 'code'); const c = code8(m.rows, { x: 24, y: 34, w: 188, now: f.at, max: 34 }); o += c.svg; const r = regs8(f, { x: 254, y: 18, w: 58, count: 2, arity: 2, cut: false }); o += r.svg; o += V.label(sx, 18, 'stack, the newest frame on top'); let y = 26; const low = y + 81 + stackHeight8([f]); o += stack8(f, { x: sx, low, w: sw }).svg + V.rect(sx, y, sw, 78, 'f-fill2 ink') + V.text(sx + 5, y + 12, m.fr.at, 'mut', { size: 10 }) + V.text(sx + 32, y + 12, 'the new choice point', 'b', { size: 10.5 }); const cw = (sw - 8) / 7;
    m.want.forEach((w, i) => { const big = i >= 7, cx = sx + 4 + (big ? (i - 7) * 1.55 : i) * cw, wd = big ? cw * 1.55 : cw, cy = y + 27 + (big ? 0 : 31), on = s.at === i && !s.shown, bad = s.shown && s.v[i] !== w; o += V.text(cx + 2, cy - 3, big ? `A${i - 6}` : E8.WORDS.choice[i], on || bad ? 'acc b' : 'mut', { size: 10 }) + V.rect(cx, cy, wd, 16, on || bad ? 'f-sel acc' : 'f-paper ink', { sw: on || bad ? 1.8 : 1, act: `at:${i}`, name: big ? `A${i - 6}` : E8.WORDS.choice[i] }) + V.code(cx + wd / 2, cy + 11.5, s.v[i] ?? '', 'b', { a: 'middle', size: 10, act: `at:${i}` }); });
    y = low + 14; const h = heap8(f, { x: sx, y: y + 6, w: sw, size: Math.max(1, f.top), cells: 5 }); o += h.svg + V.text(sx + 90, y + 34, `top of the heap: ${f.top}`, '', { size: 11.5 }) + V.text(sx + 90, y + 50, `trail: ${f.trail.length ? f.trail.join(' ') : 'empty'}`, '', { size: 11.5 }); y = h.y + 22; o += V.label(sx, y, 'contents to choose from'); let x = sx; y += 22; for (const t of s.at >= 7 ? m.cells : m.values) { const q = V.chip(x, y, t, 'ink', { act: `val:${t}`, size: 11 }); if (x + q.w > 670) { x = sx; y += 26; o += V.chip(x, y, t, 'ink', { act: `val:${t}`, size: 11 }).svg; } else o += q.svg; x += q.w + 6; } return V.svg(Math.max(34 + c.h, r.y, 26 + 122 + 78 + 230), o);
  },
  say({ m, s }) { if (!s.shown) { const left = s.v.filter((v) => v === null).length; return left ? `${E8.WORDS.choice[s.at] ?? `A${s.at - 6}`} is selected. ${many8(left, 'word')} still empty.` : 'Every word has a content. Press Check.'; } const i = m.want.findIndex((w, k) => s.v[k] !== w); if (i < 0) return `Right. This is the frame that the machine writes. If a later head does not fit, it finds here all it needs to go on at instruction ${m.want[1]}.`; return `Not yet. ${i < 7 ? `In \`${E8.WORDS.choice[i]}\` belongs ${WHY8[i](m.after, m.want[i], +(s.v[i] ?? -1))}` : `A${i - 6} belongs there as it is now, because the first clause may overwrite the register: \`${m.want[i]}\`.`}`; },
  actions: [{ act: 'check', label: 'Check' }, { act: 'solve', label: 'Show the frame' }], act(a, { s, m }) { if (a === 'check') s.shown = true; else if (a === 'solve') { s.v = [...m.want]; s.shown = true; } else if (a.startsWith('at:')) { s.at = +a.slice(3); s.shown = false; } else if (a.startsWith('val:')) { s.v[s.at] = a.slice(4); s.shown = false; const n = s.v.findIndex((v) => v === null); if (n >= 0) s.at = n; } },
});

/* ---- 8.5 a whole run: which cells of the stack are in use when ---- */
const TIMES8 = { ...PROGS8, 'paths': { p: 'edge(a, b).\nedge(a, c).\nedge(b, d).\nedge(c, d).\npath(X, Y) :- edge(X, Y).\npath(X, Y) :- edge(X, Z), path(Z, Y).', q: 'path(a, X)' } }; delete TIMES8['an error']; delete TIMES8['a condition']; delete TIMES8['one owner'];
const timed8 = (r) => ({ ...r, base: r.machine.mem.base, spans: spans8(r), most: Math.max(...r.frames.flatMap((f) => f.stack.map((q) => q.at + q.size)), r.machine.mem.base + 10) });
const spans8 = (m) => { const out = [], open = new Map(); m.frames.forEach((f, k) => { const here = new Map(f.stack.map((fr) => [fr.at, fr])); for (const [at, sp] of open) { const q = here.get(at); if (!q || q.kind !== sp.fr.kind || q.size !== sp.fr.size || (f.op === 'allocate' && f.e === at) || (/^try/.test(f.op) && f.b === at)) { sp.to = k; open.delete(at); } } for (const [at, fr] of here) { if (!open.has(at)) { const sp = { fr, from: k, to: m.frames.length, kept: [] }; open.set(at, sp); out.push(sp); } if (fr.how === 'kept') open.get(at).kept.push(k); } }); return out; };
Book.sketch('08/timeline', {
  title: 'The stack during a whole run', kind: 'timeline', about: 'From left to right the steps of the run, from bottom to top the addresses. White: an environment whose body is still running. Striped: one that is only kept for a choice point. Shaded: a choice point.',
  params: { program: { value: 'two owners', options: Object.keys(TIMES8) }, last: { value: false, label: 'free the frame before the last goal (Section 8.8)' } }, setup: ({ program, last }) => timed8(run8(TIMES8[program].p, TIMES8[program].q, { lastCall: last, max: 500 })), steps: (m) => m.frames.length - 1, k0: 16,
  draw({ m, k, p = {} }) {
    const n = m.frames.length, x0 = 50, W = 616, y0 = 34, H = 190, X = (i) => x0 + i / n * W, u = m.most - m.base, Y = (a) => y0 + H - (a - m.base) / u * H, tick = [10, 20, 50, 100, 200, 500, 1000, 5000].find((q) => u / q <= 6) || 20000; let o = V.path(`M${x0 + 5},12 l-4,-8 h8 z`, 'f-acc') + V.text(x0 + 14, 12, 'an answer', 'mut', { size: 10.5 }); for (let a = m.base; a <= m.most; a += tick) o += V.line(x0, Y(a), x0 + W, Y(a), 'hair') + V.text(x0 - 6, Y(a) + 3.5, a, 'mut', { a: 'end', size: 10 });
    for (const s of m.spans) { const env = s.fr.kind === 'env', x = X(s.from), y = Y(s.fr.at + s.fr.size), w = X(s.to) - x, h = Y(s.fr.at) - y; o += V.rect(x, y, w, h, env ? 'f-paper ink' : 'f-fill2 ink'); if (n > 160) { if (s.kept.length) o += V.line(X(s.kept[0]), y + h, X(s.kept.at(-1) + 1), y, 'mut') + V.line(X(s.kept[0]), y, X(s.kept.at(-1) + 1), y + h, 'mut'); } else for (const i of s.kept) for (let q = 0; q < 2; q++) o += V.line(X(i + q / 2), y + h, X(i + q / 2) + Math.min(6, W / n / 2), y, 'mut'); const t = env ? `E ${s.fr.pred}` : `B ${s.fr.pred}`; if (w > V.cw(t, 10) + 4 && h > 11) o += V.text(x + 3, y + 11, t, 'b', { size: 10 }); }
    m.frames.forEach((f, i) => { if (f.op === 'stop') o += V.path(`M${X(i) + 3},30 l-4,-8 h8 z`, 'f-acc'); }); o += V.line(X(k + .5), 22, X(k + .5), y0 + H + 4, 'acc', { sw: 1.8 }); const f = m.frames[k], top = y0 + H + 26; o += V.label(x0, top, 'this step') + V.code(x0 + 78, top, f.ins ? `${f.at}  ${E8.showInstruction(f.ins, 9)}` : f.op, 'b', { size: 11 }) + V.text(x0 + 300, top, `${many8(f.stack.filter((q) => q.kind === 'env').length, 'environment')}, ${many8(f.stack.filter((q) => q.kind === 'choice').length, 'choice point')}, ${many8(f.stack.length ? f.stack.at(-1).at + f.stack.at(-1).size - m.base : 0, 'word')}`, '', { size: 11.5 }); const src = TIMES8[p.program]?.p.split('\n') || [], half = Math.ceil(src.length / 2); if (src.length) { o += V.label(x0, top + 24, 'program'); src.forEach((l, i) => { o += V.code(x0 + (i < half ? 78 : 300), top + 24 + (i % half) * 14, l, '', { size: 10 }); }); } return V.svg(top + 24 + half * 14, o);
  },
  say: ({ m, k }) => m.frames[k].text,
});

/* ---- 8.7 any clause and its code ---- */
const EXPLORE8 = 'size(N, S) :- ( N < 10 -> S = small ; N < 100 -> S = medium ; S = large ).';
const partName8 = (q) => q === null || q === undefined ? 'the frame and the way out' : q.either ? (q.either.op === 'or' ? 'the two ways of ;' : q.either.e && q.either.e.op === 'true' && q.either.t.op === 'fail' ? 'the two ways of \\+' : q.either.e ? 'the choice between -> and ;' : 'the arrow ->') : Control.write(q, 999);
Book.sketch('08/clause', {
  title: 'A clause and its code', kind: 'explorer', about: 'Type any clause. Select a part of it to see which instructions it has become.',
  params: { clause: { value: EXPLORE8, text: true, label: 'clause' }, last: { value: false, label: 'free the frame before the last goal (Section 8.8)' } },
  setup({ clause, last }) { let c; try { const r = E8.load(/\.\s*$/.test(clause) ? clause : clause + '.'); if (r.clauses.length !== 1) throw new Error('Please type one clause.'); c = r.clauses[0]; } catch (e) { throw new Error(e.message || 'This is not a clause.'); } const k = E8.compile(c, { lastCall: last }); if (k.code.length > 60) throw new Error('This clause gives more than 60 instructions. Please try a shorter one.'); const parts = []; k.code.forEach((ins) => { const q = ins.part ?? null; if (!parts.includes(q)) parts.push(q); }); return { c, k, parts, n: (c.head.args || []).length }; }, init: (m) => ({ at: Math.max(0, m.parts.findIndex((q) => q && q.either)) }),
  draw({ m, s }) {
    let o = V.label(20, 18, 'parts of the clause'); m.parts.forEach((q, i) => { const y = 38 + i * 24, on = i === s.at; o += V.rect(16, y - 14, 268, 20, on ? 'f-sel acc' : 'f-paper hair', { sw: on ? 1.8 : 1, act: `part:${i}`, name: partName8(q) }) + (q === null || q.either ? V.text(24, y, partName8(q), on ? 'b' : '', { size: 11.5, act: `part:${i}` }) : V.code(24, y, V.cut(partName8(q), 38), on ? 'b' : '', { size: 11, act: `part:${i}` })); }); let y1 = 38 + m.parts.length * 24 + 12; o += V.label(20, y1, 'in the frame'); m.k.names.forEach((nm, i) => { o += V.code(20 + (i % 3) * 92, y1 + 18 + Math.floor(i / 3) * 16, `Y${i + 1}`, 'mut', { size: 11 }) + V.code(42 + (i % 3) * 92, y1 + 18 + Math.floor(i / 3) * 16, nm === 'barrier' ? 'a barrier' : V.cut(nm, 9), 'b', { size: 11 }); }); if (!m.k.names.length) o += V.text(20, y1 + 18, m.k.size < 0 ? 'nothing: this clause needs no frame' : 'no variables', 'mut', { size: 11.5 }); y1 += 24 + Math.ceil(m.k.names.length / 3) * 16;
    const targets = new Set(m.k.code.flatMap((ins) => ins.filter((v, i) => i > 0 && E8.OPERANDS[ins[0]][i - 1] === 'l'))), step = 14, cols = m.k.code.length > 34 ? 2 : 1, per = Math.ceil(m.k.code.length / cols); o += V.label(330, 18, 'its code'); m.k.code.forEach((ins, i) => { const x = 330 + Math.floor(i / per) * 178, y = 38 + (i % per) * step, on = (ins.part ?? null) === m.parts[s.at]; if (on) o += V.rect(x - 6, y - 11, cols === 2 ? 174 : 300, 14, 'f-sel'); o += V.text(x + 14, y, i, targets.has(i) ? 'acc b' : 'mut', { a: 'end', size: 10 }) + V.code(x + 21, y, E8.showInstruction(ins, m.n), on ? 'b' : '', { size: cols === 2 ? 10 : 11 }); }); return V.svg(Math.max(y1, 38 + per * step, 330) + 6, o);
  },
  say({ m, s }) { const q = m.parts[s.at] ?? null, n = m.k.code.filter((i) => (i.part ?? null) === q).length, code = many8(n, 'instruction'); if (q === null) return `${code}. ${m.k.size < 0 ? 'No goal of this clause has to wait for another one, so there is no frame.' : 'They make the frame and give it up.'} Numbers in red are places that a jump or a choice point leads to.`; if (q.either) return `${code}. ${q.either.op === 'or' ? 'A choice point is saved for the second way.' : q.either.e ? 'The barrier of the arrow is kept, and a choice point is saved for the other way. When the condition has been proved, `cut` removes it.' : 'The barrier is kept before the condition. Behind it, `cut` removes the choices that the condition has left.'}`; return `\`${partName8(q)}\` has become ${code}${m.k.code.some((i) => i.part === q && /^(call|execute)$/.test(i[0])) ? ', and the last of them jumps to other code' : ''}.`; },
  act(a, { s }) { s.at = +a.slice(5); },
});

/* ---- 8.8 is the frame really freed? ---- */
const DOG8 = 'owner(rex, ann).\nowner(tom, bob).\ncity(ann, oslo).\ncity(bob, rome).\n';
const FREED8 = [
  ['home(D, C) :- owner(D, P), city(P, C).', DOG8, 'home(tom, C)', 'The goal `owner(tom, P)` was proved with its last clause. `trust` had removed the choice point before.'],
  ['home(D, C) :- owner(D, P), city(P, C).', DOG8, 'home(rex, C)', 'The goal `owner(rex, P)` was proved with its first clause. The second one has not been tried, so the choice point is still there. That it cannot fit does not help: the machine does not know.'],
  ['home(D, C) :- owner(D, P), !, city(P, C).', DOG8, 'home(rex, C)', 'The cut has removed the choice point that `owner(rex, P)` had left.'],
  ['home(D, C) :- owner(D, P), city(P, C).', DOG8, 'home(tom, C)', 'There is a choice point, for the second clause of `home`. But it was saved before the frame was made, so it is older and lies below.', '\nhome(_, nowhere).'],
  ['home(D, C) :- once(owner(D, P)), city(P, C).', DOG8, 'home(rex, C)', '`once` consists of a condition and a cut. The choice point that `owner(rex, P)` had left is gone.'],
  ['home(D, C) :- near(D, P), city(P, C).', DOG8 + 'near(D, P) :- owner(D, P).\n', 'home(rex, C)', 'The clause for `near` is finished, but the goal that it called has left a choice point. How deep it was made does not matter.'],
  ['calm(X) :- \\+ edge(X, a), edge(X, _).', 'edge(a, b).\nedge(b, c).\nedge(b, d).\nedge(c, a).\n', 'calm(b)', 'A negated goal leaves nothing behind. The last goal `edge(b, _)` will save a choice point, but only after the frame has gone.'],
  ['calm(X) :- ( edge(X, Y) ; edge(Y, X) ), node(Y).', 'edge(a, b).\nnode(a).\nnode(b).\n', 'calm(a)', 'The second way of `;` has not been tried, and its choice point is newer than the frame.'],
];
function freed8([clause, facts, query, , more = '']) { const r = run8(facts + clause + more, query, { lastCall: true, answers: 1 }), nm = clause.split('(')[0], n = r.clauses.length, k = r.frames.findIndex((f) => f.op === 'deallocate' && f.in && r.program.owner[f.at].pred.name === nm); const before = r.frames[k - 1]; return { r, k, before, after: r.frames[k], at: before.e, free: before.b < before.e }; }
Book.sketch('08/freed', {
  title: 'Is the frame really freed?', kind: 'drill', paper: { reveal: true }, about: 'The machine carries out `deallocate` before the last goal of the clause. Is the frame free afterwards, or does it stay?'.replace(/`/g, ''),
  params: { round: { value: 1, min: 1, max: FREED8.length, step: 1, label: 'case' }, reveal: { value: false, label: 'show the stack at this moment' } }, setup: ({ round }) => ({ c: FREED8[round - 1], ...freed8(FREED8[round - 1]) }), init: () => ({ guess: null }),
  draw({ m, s, p }) {
    const src = (m.c[1] + m.c[0] + (m.c[4] || '')).split('\n'), clause = m.c[0]; let o = V.label(20, 18, 'program'); src.forEach((l, i) => { o += V.code(20, 38 + i * 16, l, l === clause ? 'b' : '', { size: 11 }); }); const y0 = 38 + 7 * 16 + 14; o += V.label(20, y0, 'query') + V.code(66, y0, `?- ${m.c[2]}.`, 'b', { size: 12 }) + V.text(20, y0 + 30, 'After deallocate, the frame of this clause', '', { size: 12.5 }); ['is free', 'stays'].forEach((t, i) => { const on = s.guess === t, right = (t === 'is free') === m.free, shown = s.guess || p.reveal, cls = on ? (right ? 'f-ink ink' : 'f-acc acc') : shown && right ? 'f-sel acc' : 'f-paper ink'; o += V.rect(20 + i * 112, y0 + 42, 100, 26, cls, { act: `say:${t}`, name: t, sw: shown && right && !on ? 1.8 : 1 }) + V.text(70 + i * 112, y0 + 59, t, on ? 'f-paper b' : 'b', { a: 'middle', size: 12.5, act: `say:${t}` }); });
    const X = 364, W = 306; o += V.label(X, 18, 'the stack just before that'); if (!s.guess && !p.reveal) return V.svg(262, o + V.text(X, 44, 'Decide first.', 'mut', { size: 12.5 })); const st = stack8({ ...m.before, fresh: [], changed: [] }, { x: X, low: 200, w: W }); return V.svg(262, o + st.svg);
  },
  say({ m, s, p }) { if (!s.guess && !p.reveal) return `The last goal of \`${m.c[0].split(' :-')[0]}\` is next. What has the first goal left on the stack?`; const e = `The frame is at ${m.at}, and ${m.before.b ? `the newest choice point at ${m.before.b}` : 'there is no choice point'}.`; return `${s.guess ? ((s.guess === 'is free') === m.free ? 'Right. ' : 'No. ') : ''}The frame ${m.free ? 'is free' : 'stays'}. ${e} ${m.c[3]}`; },
  act(a, { s }) { s.guess = a.slice(4); },
});

/* ---- 8.8 the stack in loops ---- */
const MINUS8 = 'minus1(N, M) :- M is N - 1.\n', EDGE8 = 'edge(a, b).\nedge(b, c).\nedge(c, a).\nedge(c, d).\n';
const LOOPS8 = {
  'a loop that counts': { p: MINUS8 + 'count(N) :- N =:= 0, !.\ncount(N) :- minus1(N, M), count(M).', q: (n) => `count(${n})`, why: 'Each round leaves nothing on the stack.' },
  'a walk through the graph': { p: MINUS8 + EDGE8 + 'walk(N, _) :- N =:= 0, !.\nwalk(N, X) :- edge(X, Y), minus1(N, M), walk(M, Y).', q: (n) => `walk(${n}, a)`, why: 'Each `edge(X, Y)` finds its clause before the last one and leaves a choice point, and the choice point keeps the frame.' },
  'the walk with a cut': { p: MINUS8 + EDGE8 + 'walk(N, _) :- N =:= 0, !.\nwalk(N, X) :- edge(X, Y), !, minus1(N, M), walk(M, Y).', q: (n) => `walk(${n}, a)`, why: 'The cut removes what `edge(X, Y)` has left, so the frame can go.' },
  'the length of a list': { p: 'len([], 0).\nlen([_|T], N) :- len(T, M), N is M + 1.', q: (n) => `len([${Array.from({ length: n }, () => 'x').join(', ')}], N)`, why: 'After the call of `len` there is still something to do, so its frame has to wait.' },
}; const SPACE8 = new Map(), space8 = (name) => { if (!SPACE8.has(name)) SPACE8.set(name, [1, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50].map((n) => ({ n, on: E8.space(LOOPS8[name].p, LOOPS8[name].q(n), { heap: 4096, stack: 4096 }), off: E8.space(LOOPS8[name].p, LOOPS8[name].q(n), { heap: 4096, stack: 4096, lastCall: false }) }))); return SPACE8.get(name); };
Book.sketch('08/space', {
  title: 'How high does the stack get?', kind: 'race', paper: { hide: false }, about: 'Two compilers. One calls the last goal like every other goal, the other gives up the frame first. Counted: the words of the stack in use at the worst moment.',
  params: { program: { value: 'a walk through the graph', options: Object.keys(LOOPS8) }, n: { value: 25, min: 5, max: 50, step: 5, label: 'n, rounds or items' }, hide: { value: true, label: 'hide the results' } }, setup: ({ program }) => ({ ...LOOPS8[program], rows: space8(program) }),
  draw({ m, p }) {
    const src = m.p.split('\n'); let o = V.label(20, 18, 'program'); src.forEach((l, i) => { o += V.code(20, 38 + i * 15, l, i === src.length - 1 ? 'b' : '', { size: 10 }); }); const H = 292, r = m.rows.find((q) => q.n === p.n), top = Math.ceil(Math.max(...m.rows.map((q) => q.off.stack)) / 100) * 100, y0 = 186; if (p.hide) return V.svg(H, o + V.text(20, y0, 'Does the stack grow with n?', '', { size: 13 }) + V.text(20, y0 + 20, 'Decide for both compilers, then show the results.', 'mut', { size: 12 }));
    const bar = (y, t, v, cls) => V.text(20, y, t, 'b', { size: 12 }) + V.rect(20, y + 7, Math.max(2, v / top * 280), 13, cls) + V.text(20, y + 35, many8(v, 'word'), 'mut', { size: 11 }); o += bar(y0, 'last goal called like the others', r.off.stack, 'f-ink') + bar(y0 + 54, 'frame given up first', r.on.stack, 'f-acc'); return V.svg(H, o + V.plot({ x: 442, y: 46, w: 150, h: 190, xmin: 0, xmax: 50, ymin: 0, ymax: top, xticks: [0, 25, 50], yticks: [0, top / 2, top], xlab: 'n', ylab: 'words of the stack', mark: p.n, series: [{ name: 'called', pts: m.rows.map((q) => [q.n, q.off.stack]), cls: 'ink' }, { name: 'freed', pts: m.rows.map((q) => [q.n, q.on.stack]), cls: 'acc' }] }));
  },
  say: ({ m, p }) => { if (p.hide) return 'Look for two things: is the recursive goal the last one, and does a goal before it leave a choice point?'; const r = m.rows.find((q) => q.n === p.n); return `n = ${p.n}: ${many8(r.off.stack, 'word')} against ${r.on.stack}. ${m.why}`; },
});

/* ---- 8.9 a reference into a frame that has gone ---- */
const DANGLE8 = { p: 'any(_).\nsame(X, X).\nfirst(X) :- any(Y), second(Y, X).\nsecond(Y, X) :- any(X), same(Y, lost), any(X).', q: 'first(X)' };
// what the two runs disagree about once the frame of first/1 has gone: registers and words of the frames whose reference leads to the wrong place
function wrong8(f, g, gone) { const regs = new Set(), words = new Set(), at = (c) => Cells.tagOf(c) === Cells.REF && Cells.valueOf(c) >= 100; if (gone) { for (const i of f.valid) if (at(f.x[i]) && f.x[i] !== g.x[i]) regs.add(i); for (const fr of f.stack) if (fr.kind === 'env') for (let a = fr.at + 3; a < fr.at + fr.size; a++) if (!f.blank.has(a) && at(f.words.get(a)) && f.words.get(a) !== g.words.get(a)) words.add(a); } return { regs, words }; }
Book.sketch('08/dangling', {
  title: 'With and without care', kind: 'comparison', about: 'The query is first(X). The two compilers differ in one instruction, for Y in the last goal of first/1. Red text marks a reference to a cell whose frame has been given up.',
  params: {}, setup: () => { const bad = run8(DANGLE8.p, DANGLE8.q, { unsafe: false }), good = run8(DANGLE8.p, DANGLE8.q, {}); return { bad, good }; }, steps: (m) => Math.max(m.bad.frames.length, m.good.frames.length) - 2, k0: 9,
  draw({ m, k }) {
    let o = V.label(20, 18, 'program'); DANGLE8.p.split('\n').forEach((l, i) => { o += V.code(20 + (i < 2 ? 0 : 120), 36 + (i % 2) * 16, l, '', { size: 11 }); });
    [m.bad, m.good].forEach((r, j) => { const at = Math.min(k, r.frames.length - 1), g = m.good.frames[at], gone = r.frames.slice(0, at + 1).some((q) => q.op === 'deallocate'), bad = j ? { regs: new Set(), words: new Set() } : wrong8(r.frames[at], g, gone), f = { ...r.frames[at], wrong: bad.words }, x = 20 + j * 336, w = 312; if (j) o += V.line(x - 14, 66, x - 14, 372, 'hair'); o += V.code(x, 82, j ? 'put_unsafe_value' : 'put_value', 'b', { size: 12 }) + V.rect(x - 4, 92, w + 4, 18, 'f-sel') + V.code(x, 105, f.ins ? `${f.at}  ${E8.showInstruction(f.ins, +(r.program.owner[f.at]?.pred.arity ?? 0))}` : 'before the first instruction', 'b', { size: 11 });
      for (let i = 1; i <= 2; i++) { const c = f.valid.has(i) ? f.x[i] : undefined, off = bad.regs.has(i), hx = x + 24 + (i - 1) * 110; o += V.text(hx - 4, 136, `A${i}`, off ? 'acc b' : 'mut', { a: 'end', size: 11 }) + V.rect(hx, 123, 74, 18, off ? 'f-paper acc' : c === undefined ? 'f-paper hair' : 'f-paper ink', { sw: off ? 1.8 : 1 }) + V.code(hx + 37, 136, say8(c), off ? 'acc b' : '', { a: 'middle', size: 10.5 }); }
      o += V.label(x, 164, 'stack'); const s = stack8(f, { x: x + 8, low: 226, w: w - 8 }); o += s.svg; const h = heap8(f, { x: x + 8, y: 262, w: w - 8, size: 2, cells: 5 }); o += h.svg; o += V.label(x + 8, 326, 'X, the variable of the query') + V.code(x + 8, 344, f.cells[0] === Cells.cell(Cells.REF, 0) ? 'still unbound' : say8(f.cells[0]).replace(/^\w+ /, ''), f.cells[0] === Cells.cell(Cells.REF, 0) ? '' : 'acc b', { size: 13 }); }); return V.svg(360, o);
  },
  say({ m, k }) { const [a, b] = [m.bad, m.good].map((r) => r.frames[Math.min(k, r.frames.length - 1)]); return a.text === b.text ? `Both: ${a.text}` : `Left: ${a.text} Right: ${b.text}`; },
});

/* the playground draws its own runs with these */
Book.sketches['08/timeline'].model = timed8;
