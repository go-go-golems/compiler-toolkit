// Chapter 7's interactives: striking out what is known, instructions beside registers and heap, and code written by hand.
const C7 = Cells, W7 = Wam, tag7 = C7.tagOf, val7 = C7.valueOf;
const term7 = (s) => L.parseTerm(s).term, many7 = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`, raw7 = (t) => L.show(t, { deref: false });
const sayer = new C7.Memory(), say7 = (c) => c === undefined ? '' : sayer.say(c);

/* ---- shared drawings: a column of cells, a column of instructions ---- */
// rows: cells in a column; cw: the width of a column; cells grow downwards, column after column
function heapColumns(f, { x, y, rows, cw, names = true, pointer, size }) {
  let o = '', hot = ''; const H = 19, bw = names ? cw - 44 : cw - 24;
  for (let i = 0; i < Math.max(size, f.cells.length); i++) {
    const cx = x + Math.floor(i / rows) * cw + 20, cy = y + (i % rows) * H, on = i < f.cells.length, c = f.cells[i], hit = f.hits.includes(i), s = on ? say7(c) : '';
    const box = V.text(cx - 4, cy + 13, i, 'mut', { a: 'end', size: 10 }) + V.rect(cx, cy, bw, H, hit ? 'f-sel acc' : on ? 'f-paper ink' : 'f-paper hair', { sw: hit ? 1.8 : 1 }) + (on ? V.code(cx + bw / 2, cy + 13, V.cut(s, Math.floor(bw / 6)), hit ? 'b' : '', { a: 'middle', size: 10.5 }) : '') + (names && on && f.names.has(i) && c === C7.cell(C7.REF, i) ? V.code(cx + bw + 3, cy + 13, V.cut(f.names.get(i), 4), 'mut', { size: 10 }) : '');
    if (hit) hot += box; else o += box; if (pointer === i) { const px = cx + bw + (names && on && f.names.has(i) && c === C7.cell(C7.REF, i) ? 5 + V.cw(V.cut(f.names.get(i), 4), 10) : 3); hot += V.path(`M${px + 15},${cy + 9} H${px}`, 'acc', { arrow: 'ara', sw: 1.6 }) + V.text(px + 18, cy + 13, 's', 'acc b', { size: 11 }); }
  }
  return o + hot;
}
const codeLine = (x, y, w, text, cls) => (cls === 'now' ? V.rect(x - 6, y - 11.5, w, 15.5, 'f-sel') : '') + V.code(x, y, text, cls === 'now' ? 'b' : cls === 'done' ? '' : 'mut', { size: 10.5 });

/* ---- 7.1 which of the questions have an answer in advance? ---- */
Book.sketch('07/strike', {
  title: 'What does the goal have to tell us?', kind: 'puzzle', about: 'This is the work of copying the clause head and unifying it with a goal, for a goal that is not known yet. Strike out every line whose outcome is the same for all goals.',
  params: { head: { value: 'next(red, green)', options: ['next(red, green)', 'same(X, X)', 'starts([H|T], H)'], label: 'clause head' } },
  setup: ({ head }) => ({ lines: W7.workOf(head) }), init: (m) => ({ cut: m.lines.map(() => false), shown: false }),
  draw({ m, s }) {
    const bad = (i) => s.shown && s.cut[i] !== m.lines[i].known; let o = V.label(48, 18, 'copying and unifying') + V.label(400, 18, s.shown ? 'why' : 'select a line to strike it out'); m.lines.forEach((l, i) => {
      const y = 40 + i * 21, act = { act: 'cut:' + i, name: `line ${i + 1}` }; if (bad(i)) o += V.rect(20, y - 13, 644, 19, 'f-sel'); o += V.text(38, y, i + 1, 'mut', { a: 'end', size: 10 }) + V.rect(44, y - 13, 340, 19, 'f-paper hair', act) + V.text(50, y, l.text, s.cut[i] ? 'mut' : 'b', { size: 12, act: act.act });
      if (s.cut[i]) o += V.line(44, y - 4, 384, y - 4, 'ink', { sw: 1.3 }); if (s.shown) o += V.text(400, y, V.cut(l.why, 54), bad(i) ? 'acc' : 'mut', { size: 10.5 });
    });
    const y = 40 + m.lines.length * 21 + 12, left = m.lines.filter((l) => l.left); o += V.line(20, y - 10, 664, y - 10, 'hair') + V.label(48, y + 8, 'what is left'); const all = m.lines.every((l, i) => l.known === s.cut[i]);
    if (s.shown && all) left.forEach((l, i) => { o += V.text(48, y + 29 + i * 18, l.left[0].toUpperCase() + l.left.slice(1), '', { size: 12 }); }); else o += V.text(48, y + 29, 'It appears here when the right lines are struck out.', 'mut', { size: 12 }); return V.svg(y + 29 + left.length * 18, o);
  },
  say: ({ m, s, p }) => {
    const n = s.cut.filter(Boolean).length, wrong = m.lines.filter((l, i) => l.known !== s.cut[i]); if (!s.shown) return `${n ? many7(n, 'line') + ' struck out.' : 'Nothing is struck out yet.'} The clause head is \`${p.head}\`, always. The goal can be anything with the same name and arity.`;
    if (!wrong.length) return `Right. ${n} of ${m.lines.length} lines do not depend on the goal. They can be dealt with once, before the program runs.`; const l = wrong[0]; return `${many7(wrong.length, 'line')} ${wrong.length === 1 ? 'is' : 'are'} not right yet. Line ${m.lines.indexOf(l) + 1} ${l.known ? 'can be struck out.' : 'has to stay.'} ${l.why}`;
  },
  actions: [{ act: 'check', label: 'Check' }, { act: 'solve', label: 'Show the solution' }],
  act(a, { s, m }) { if (a === 'check') s.shown = true; else if (a === 'solve') { s.cut = m.lines.map((l) => l.known); s.shown = true; } else { const i = +a.slice(4); s.cut[i] = !s.cut[i]; s.shown = false; } },
});

/* ---- 7.2 the same instructions in both modes ---- */
const MODES7 = { 'q(f(X, b, X))': ['q(f(a, Y, a))', 'q(f(a, b, c))', 'q(f(Y, Y, Y))', 'q(f(a, c, a))'], 'q([H, H|T])': ['q([1, Y])', 'q([Y, 2|Z])', 'q([1, 2, 3])'] };
const headFrames = (t) => t.frames.slice(t.frames.findIndex((f) => f.handover));
Book.sketch('07/modes', {
  title: 'Read mode and write mode', kind: 'comparison', about: 'The same code for two goals. On the left the argument is a term that exists already. On the right it is an unbound variable.',
  params: { goal: { value: 'q(f(a, Y, a))', options: Object.values(MODES7).flat(), label: 'goal on the left' } },
  setup: ({ goal }) => { const head = Object.keys(MODES7).find((h) => MODES7[h].includes(goal)), a = W7.trace(goal, head), b = W7.trace('q(Z)', head); return { head, goal, code: a.clause, runs: [a, b].map((t) => ({ t, f: headFrames(t), size: t.size })) }; },
  steps: (m) => Math.max(...m.runs.map((r) => r.f.length)) - 1, k0: 1,
  draw({ m, k }) {
    let o = V.label(20, 18, 'the head') + V.code(20, 36, m.head, 'b', { size: 12.5 }) + V.label(20, 62, 'its code'); m.code.code.forEach((ins, i) => { o += codeLine(20, 82 + i * 17, 176, W7.showInstruction(ins, 1), i === k - 1 ? 'now' : i < k ? 'done' : ''); });
    const rows = Math.max(...m.runs.map((r) => r.size)), regs = Math.max(...m.runs.map((r) => r.t.regs)); m.runs.forEach((r, j) => {
      const x = 226 + j * 228, f = r.f[Math.min(k, r.f.length - 1)], stop = f.failed, mode = k && f.mode ? stop ? 'has failed' : f.mode + ' mode' : 'before the first instruction'; o += V.line(x - 14, 10, x - 14, 78 + rows * 19 + 8, 'hair') + V.code(x, 18, `goal ${j ? 'q(Z)' : m.goal}`, 'b', { size: 11.5 }) + V.text(x, 38, mode, stop ? 'acc b' : 'acc', { size: 12 }) + V.label(x, 62, 'registers') + V.label(x + 112, 62, 'heap');
      for (let q = 1; q <= regs; q++) { const hit = f.regs.includes(q) && k > 0, c = f.stale.includes(q) ? undefined : f.x[q]; o += V.text(x + 16, 85 + (q - 1) * 24, W7.registerName(q, 1), hit ? 'acc b' : 'mut', { a: 'end', size: 11 }) + V.rect(x + 22, 71 + (q - 1) * 24, 66, 19, hit ? 'f-sel acc' : c === undefined ? 'f-paper hair' : 'f-paper ink', { sw: hit ? 1.8 : 1 }) + V.code(x + 55, 84 + (q - 1) * 24, say7(c), hit ? 'b' : '', { a: 'middle', size: 10.5 }); }
      o += heapColumns(f, { x: x + 100, y: 70, rows, cw: 108, size: r.size, pointer: k && f.mode === 'read' && !stop && f.left ? f.s : undefined });
    });
    return V.svg(Math.max(78 + rows * 19 + 12, 82 + m.code.code.length * 17), o);
  },
  say: ({ m, k }) => { if (!k) return 'The argument is in A1 on both sides. Which of the two sides will write to the heap?'; const [a, b] = m.runs.map((r) => r.f[Math.min(k, r.f.length - 1)]); return `Left: ${k > m.runs[0].f.length - 1 ? 'this goal has failed already.' : a.text} Right: ${b.text}`; },
});

/* ---- 7.3 the machine: code beside registers and heap ---- */
Book.sketch('07/machine', {
  title: 'Instructions, registers and heap', kind: 'stepper', about: 'The instruction just carried out is marked, and whatever it changed is red. The arrow s is the place where read mode goes on.',
  params: { goal: { value: 'append([1, 2], [3], Z)', text: true, label: 'goal' }, head: { value: 'append([H|T], L, [H|R])', text: true, label: 'clause head' }, caller: { value: false, label: 'show the caller’s code as well (Section 7.6)' } },
  setup: ({ goal, head, caller }) => { const t = W7.trace(goal, head, { limit: 300 }), n = t.caller.code.length + t.clause.code.length; if (t.size > 44 || n > 44 || t.regs > 14) throw new Error('There is room for 44 cells, 44 instructions and 14 registers. Please try smaller terms.'); const from = t.frames.findIndex((f) => f.handover); return { ...t, all: caller, shown: caller ? t.frames : t.frames.slice(from) }; },
  steps: (m) => m.shown.length - 1, k0: 1,
  draw({ m, k, w = 680 }) {
    const f = m.shown[k], tight = w < 680, X = tight ? 12 : 22, cwid = tight ? 180 : 226, list = [], n = m.arity; const part = (side, title, code) => { list.push(['label', title]); if (!code.length) list.push(['text', 'no instructions']); code.forEach((ins, i) => list.push(['ins', W7.showInstruction(ins, n), side, i])); }; if (m.all) part('caller', 'the caller', m.caller.code); part('head', 'the clause head', m.clause.code);
    let o = '', y = 18; for (const [kind, text, side, i] of list) { if (kind === 'label') { o += V.label(X, y, text); y += 19; continue; } if (kind === 'text') { o += V.text(X, y, text, 'mut'); y += 18; continue; } const now = f.side === side && f.at === i, done = side === 'caller' ? f.side === 'head' || i < f.at : f.side === 'head' && i < f.at; o += codeLine(X, y, cwid, V.cut(text, tight ? 27 : 34), now ? 'now' : done ? 'done' : ''); y += 16; if (m.all && side === 'caller' && i === m.caller.code.length - 1) y += 10; } const y1 = y;
    const rx = X + cwid + (tight ? 22 : 34), rw = tight ? 62 : 74; o += V.label(rx - 20, 18, 'registers'); y = 26; for (let r = 1; r <= m.regs; r++) { const hit = f.regs.includes(r), old = f.stale.includes(r), c = old && !m.all ? undefined : f.x[r]; o += V.text(rx - 4, y + 13, W7.registerName(r, n), hit ? 'acc b' : 'mut', { a: 'end', size: 11 }) + V.rect(rx, y, rw, 19, hit ? 'f-sel acc' : c === undefined || old ? 'f-paper hair' : 'f-paper ink', { sw: hit ? 1.8 : 1 }) + V.code(rx + rw / 2, y + 13, V.cut(say7(c), 11), hit ? 'b' : old ? 'mut' : '', { a: 'middle', size: 10.5 }); y += 23; }
    o += V.text(rx - 20, y + 14, f.mode && !f.handover ? f.failed ? 'failed' : `${f.mode} mode` : '', 'acc b', { size: 12 }) + (f.mode === 'read' && !f.handover && !f.failed && f.left ? V.text(rx - 20, y + 30, `s = ${f.s}`, 'acc', { size: 12 }) : ''); const y2 = y + 36, hx = rx + rw + (tight ? 14 : 28), cw = tight ? 92 : 118, cols = Math.max(1, Math.floor((w - hx - 4) / cw)), rows = Math.max(Math.ceil(m.size / cols), Math.min(m.size, Math.floor((Math.max(y1, y2) - 26) / 19)));
    o += V.label(hx, 18, 'heap') + heapColumns(f, { x: hx, y: 26, rows, cw, names: !tight, size: m.size, pointer: f.mode === 'read' && !f.handover && !f.failed && f.side === 'head' && f.left ? f.s : undefined }); return V.svg(Math.max(y1, y2, 34 + rows * 19) + 4, o, w);
  },
  say: ({ m, k }) => { const f = m.shown[k]; return (f.handover && !m.all ? 'The caller has put the arguments into the registers. Now the head’s code runs.' : f.text) + (k === m.shown.length - 1 ? ' ' + f.last : ''); },
});

/* ---- 7.4 the reader compiles a head ---- */
const HEADS7 = ['visit(anna, date(D, march), D)', 'append([H|T], L, [H|R])', 'swap(p(A, B), p(B, A))', 'member(X, [X|T])', 'trip(anna, stay(oslo, date(D, march)), D)', 'p(f(g(X)), g(X))'];
const GETS = ['get_constant', 'get_structure', 'get_list', 'get_variable', 'get_value'], UNIS = ['unify_constant', 'unify_variable', 'unify_value'];
const replay = (head, code) => { const f = W7.follow(head); for (const i of code) f.add(i); return f; };
Book.sketch('07/by-hand', {
  title: 'You are the compiler', kind: 'builder', about: 'Choose an instruction, then its operands. A wrong one is refused, with the reason.',
  params: { head: { value: HEADS7[0], options: HEADS7, label: 'clause head' } },
  setup: ({ head }) => { const t = term7(head), sol = W7.compileHead(t), cs = new Map(), fs = new Map(), walk = (u) => { u = W7.look(u); if (u.type === 'con') cs.set(W7.constantOf(u), 1); if (u.type === 'cmp') { if (!W7.isPair(u)) fs.set(W7.functorOf(u), 1); u.args.forEach(walk); } }; t.args.forEach(walk); return { t, n: t.args.length, sol: sol.code, cs: [...cs.keys()], fs: [...fs.keys()], regs: Math.max(...sol.code.flatMap(([op, ...v]) => v.filter((_, i) => 'rw'.includes(W7.OPERANDS[op][i])))) }; },
  init: () => ({ code: [], op: null, vals: [], msg: '' }),
  draw({ m, s, p }) {
    const f = replay(m.t, s.code), n = m.n; let o = V.label(20, 18, 'the head') + V.code(20, 37, p.head, 'b', { size: 13 }) + V.label(20, 62, 'your code') + V.label(330, 62, 'what each register stands for');
    for (let i = 0; i < m.sol.length; i++) { const y = 81 + i * 16, ins = s.code[i]; o += V.text(34, y, i + 1, 'mut', { a: 'end', size: 10 }); if (ins) o += V.code(42, y, W7.showInstruction(ins, n), '', { size: 11 }); else if (i === s.code.length && s.op) o += V.code(42, y, `${s.op} ${s.vals.map((v, j) => ({ c: W7.constantText, f: W7.functorText }[W7.OPERANDS[s.op][j]] || ((r) => W7.registerName(r, n)))(v)).join(', ')} …`, 'acc b', { size: 11 }); }
    for (let r = 1; r <= m.regs; r++) { const y = 81 + (r - 1) * 18, t = f.holds(r); o += V.text(350, y, W7.registerName(r, n), t && f.todo.has(r) ? 'acc b' : 'mut', { a: 'end', size: 11 }) + V.code(358, y, t ? raw7(t) : '', '', { size: 11 }) + (t ? V.text(366 + V.cw(raw7(t), 11), y, f.todo.has(r) ? 'still to be dealt with' : t.type === 'var' ? '' : 'done', f.todo.has(r) ? 'acc' : 'mut', { size: 10.5 }) : ''); }
    let y = 81 + Math.max(m.sol.length * 16, m.regs * 18) + 14; o += V.line(20, y - 12, 660, y - 12, 'hair') + V.label(20, y + 5, s.op ? 'operand' : 'next instruction'); y += 28; let x = 20; const chip = (t, act, on) => { const c = V.chip(x, y, t, on ? 'acc' : 'ink', { act, size: 11, sw: on ? 1.8 : 1 }); if (x + c.w > 660) { x = 20; y += 26; return chip(t, act, on); } o += c.svg; x += c.w + 7; };
    const top = y; for (const op of [...GETS, ...UNIS]) { if (op === 'unify_constant') { x = 20; y += 26; } chip(op, 'op:' + op, s.op === op); } y += 32; x = 20; if (s.op) { const kind = W7.OPERANDS[s.op][s.vals.length]; if (kind === 'c') m.cs.forEach((c) => chip(W7.constantText(c), 'val:' + c)); else if (kind === 'f') m.fs.forEach((c) => chip(W7.functorText(c), 'val:' + c)); else for (let r = 1; r <= m.regs; r++) chip(W7.registerName(r, n), 'val:' + r); if ((kind === 'c' && !m.cs.length) || (kind === 'f' && !m.fs.length)) o += V.text(20, y, `This head has no ${kind === 'c' ? 'constants' : 'terms other than lists'}. Choose another instruction.`, 'mut', { size: 12 }); } else o += V.text(20, y, f.done ? 'The code is complete.' : 'The operands appear here.', f.done ? 'acc b' : 'mut', { size: 12 });
    return V.svg(top + 26 + 32 + 14, o);
  },
  say: ({ m, s }) => { const f = replay(m.t, s.code); if (s.msg) return s.msg; if (f.done) return `Every argument has been dealt with, in ${s.code.length} instructions. Run on unbound arguments, your code builds \`${L.show(W7.headOf(s.code, m.t.name, m.n))}\`.`; if (s.op) return `\`${s.op}\` needs ${W7.OPERANDS[s.op].length === 1 ? 'one operand' : s.vals.length ? 'a second operand' : 'two operands'}.`; return s.code.length ? 'Right so far. What comes next?' : `The goal’s arguments are in A1 to A${m.n}. Which instruction deals with the first one?`; },
  actions: [{ act: 'undo', label: 'Take one back' }, { act: 'clear', label: 'Start over' }, { act: 'hint', label: 'Show the next instruction' }],
  act(a, { s, m }) {
    const put = (ins) => { const e = replay(m.t, s.code).add(ins); if (e) s.msg = `\`${W7.showInstruction(ins, m.n)}\`: ${e}`; else { s.code.push(ins); s.msg = ''; } s.op = null; s.vals = []; };
    if (a.startsWith('op:')) { s.op = a.slice(3); s.vals = []; s.msg = ''; } else if (a.startsWith('val:') && s.op) { s.vals.push(+a.slice(4)); if (s.vals.length === W7.OPERANDS[s.op].length) put([s.op, ...s.vals]); }
    if (a === 'undo') { if (s.op) s.op = null; else s.code.pop(); s.vals = []; s.msg = ''; } if (a === 'clear') Object.assign(s, { code: [], op: null, vals: [], msg: '' });
    if (a === 'hint' && !replay(m.t, s.code).done) { const f = replay(m.t, s.code), same = s.code.every((c, i) => String(c) === String(m.sol[i])); if (same) { put(m.sol[s.code.length]); s.msg = `The compiler goes on with \`${W7.showInstruction(s.code.at(-1), m.n)}\`.`; } else s.msg = 'Your code differs from the compiler’s, although it is right so far. Start over to follow the compiler.'; }
  },
});

/* ---- 7.5 the order of the lines ---- */
const NESTED = ['trip(anna, stay(oslo, date(D, march)), D)', 'p(f(g(a)), h(X, k(X)))', 'last([1, 2, 3], 3)', 'eq(s(s(s(z))), N)'];
const lineText = (l, n) => `${W7.registerName(l.reg, n)} = ${!l.parts ? raw7(l.term) : raw7(L.cmp(l.term.name, ...l.parts.map((t) => t.reg ? L.mkvar(W7.registerName(t.reg, n)) : t)))}`;
const orderFault = (m, order) => { const { code } = W7.translate(m.family, order.map((i) => m.lines[i]), m.next), e = W7.fault(code, m.n, m.family); return e && (order.length < m.lines.length && /^Nothing has been put/.test(e)) ? null : e; };
function countOrders(m) { let good = 0, all = 0; const go = (order) => { if (order.length === m.lines.length) { good++; return; } for (let i = 0; i < m.lines.length; i++) if (!order.includes(i) && !orderFault(m, [...order, i])) go([...order, i]); }; go([]); all = 1; for (let i = 2; i <= m.lines.length; i++) all *= i; return { good, all }; }
Book.sketch('07/order', {
  title: 'In which order?', kind: 'puzzle', about: 'The term has been flattened, one line for each register. Select the lines in an order in which every register is filled before it is read.',
  params: { term: { value: NESTED[0], options: NESTED }, side: { value: 'the clause head', options: ['the clause head', 'the caller'], label: 'code for' } },
  setup: ({ term, side }) => { const t = term7(term), { lines, next } = W7.flatten(t.args), m = { t, n: t.args.length, next, family: side === 'the caller' ? 'put' : 'get' }; m.lines = lines.slice().sort((a, b) => raw7(a.term).length - raw7(b.term).length || a.reg - b.reg); m.orders = countOrders(m); m.size = W7.translate('get', lines, next).code.length; return m; }, init: () => ({ order: [], msg: '' }),
  draw({ m, s, p }) {
    let o = V.label(20, 18, p.side === 'the caller' ? 'the goal' : 'the head') + V.code(20, 37, p.term, 'b', { size: 13 }) + V.label(20, 62, 'lines') + V.label(250, 62, 'your order') + V.label(446, 62, 'the code it gives'); const h = 26;
    m.lines.forEach((l, i) => { const y = 84 + i * h, used = s.order.includes(i); o += V.rect(20, y - 14, 206, 20, used ? 'f-fill hair' : 'f-paper ink', { act: used ? undefined : 'take:' + i, name: lineText(l, m.n) }) + V.code(28, y, lineText(l, m.n), used ? 'mut' : 'b', { size: 11, act: used ? undefined : 'take:' + i }); });
    s.order.forEach((i, k) => { const y = 84 + k * h; o += V.text(262, y, k + 1, 'mut', { a: 'end', size: 11 }) + V.code(270, y, V.cut(lineText(m.lines[i], m.n), 26), '', { size: 11 }); }); const { code } = W7.translate(m.family, s.order.map((i) => m.lines[i]), m.next); code.forEach((ins, i) => { o += V.code(446, 82 + i * 15.5, W7.showInstruction(ins, m.n), /^unify/.test(ins[0]) ? '' : 'b', { size: 10.5 }); });
    return V.svg(Math.max(84 + m.lines.length * h, 82 + m.size * 15.5) + 2, o);
  },
  say: ({ m, s, p }) => s.msg || (s.order.length === m.lines.length ? `Right: every register is filled before it is read. ${m.orders.good === 1 ? `This is the only one of ${m.orders.all} orders that works.` : `${m.orders.good} of the ${m.orders.all} possible orders work, and this is one of them.`}` : s.order.length ? `${many7(m.lines.length - s.order.length, 'line')} to go.` : p.side === 'the caller' ? 'At the start all registers are empty. Which lines can the caller deal with now?' : `At the start A1 to A${m.n} are filled, by the caller. Which lines can the head deal with now?`),
  actions: [{ act: 'undo', label: 'Take one back' }, { act: 'clear', label: 'Start over' }],
  act(a, { s, m }) { s.msg = ''; if (a === 'undo') s.order.pop(); if (a === 'clear') s.order = []; if (a.startsWith('take:')) { const i = +a.slice(5), e = orderFault(m, [...s.order, i]); if (e) s.msg = `\`${lineText(m.lines[i], m.n)}\` does not work here. ${e.replace(/^Line \d+, /, 'In ').replace('`: ', '` ')}`; else s.order.push(i); } },
});

/* ---- 7.6 copying against instructions ---- */
const letterHead = (n) => `letter(N, letter(to(N), [${Array.from({ length: n }, (_, i) => 'w' + (i + 1)).join(', ')}]))`;
const LETTERS = { 'a letter not known yet': () => 'letter(anna, Z)', 'the letter that fits': (n) => letterHead(n).replace(/N/g, 'anna'), 'a letter to somebody else': (n) => letterHead(n).replace('N', 'anna').replace('N', 'bob'), 'no letter at all': () => 'letter(anna, postcard)' };
const letterCost = (kind, n) => { const g = term7(LETTERS[kind](n)), h = term7(letterHead(n)); return { n, copy: W7.accesses(W7.byUnify, g, h), code: W7.accesses(W7.byCode, g, h) }; }; const COSTS = {};
Book.sketch('07/race', {
  title: 'Copying the head, or running its code', kind: 'race', paper: { hide: false }, about: 'The fact is letter(N, letter(to(N), [w1, …, wn])). Counted: how often the head attempt reads or writes a cell of the heap.',
  params: { goal: { value: 'the letter that fits', options: Object.keys(LETTERS), label: 'goal' }, n: { value: 10, min: 1, max: 20, step: 1, label: 'n, words in the letter' }, hide: { value: true, label: 'hide the results' } },
  setup: ({ goal }) => ({ rows: COSTS[goal] ||= Array.from({ length: 20 }, (_, i) => letterCost(goal, i + 1)) }),
  draw({ m, p }) {
    const r = m.rows[p.n - 1], max = Math.max(...m.rows.map((q) => Math.max(q.copy.total, q.code.total))); let o = V.label(24, 18, 'goal') + V.code(24, 36, V.cut(LETTERS[p.goal](p.n), 54), 'b', { size: 12 }); if (p.hide) return V.svg(226, o + V.text(24, 74, 'Which of the two needs fewer accesses to the heap?', '', { size: 13 }) + V.text(24, 96, 'Does either number depend on the length of the letter?', '', { size: 13 }) + V.text(24, 118, 'Decide, and then switch the results on.', 'mut', { size: 12 }));
    const bar = (y, t, q, cls) => V.text(24, y, t, 'b', { size: 12 }) + V.rect(24, y + 7, Math.max(2, q.total / max * 330), 14, cls) + V.text(24, y + 37, `${many7(q.total, 'access').replace('accesss', 'accesses')}: ${q.reads} reading, ${q.writes} writing. ${many7(q.written, 'new cell')}.`, 'mut', { size: 11 }); o += bar(66, 'copy the head, then unify', r.copy, 'f-ink') + bar(126, 'run the head’s code', r.code, 'f-acc');
    const top = Math.ceil(max / 50) * 50; return V.svg(226, o + V.plot({ x: 452, y: 64, w: 150, h: 114, xmin: 1, xmax: 20, ymin: 0, ymax: top, xticks: [1, 10, 20], yticks: [0, top / 2, top], xlab: 'n, words', ylab: 'accesses', mark: p.n, series: [{ name: 'copy', pts: m.rows.map((q) => [q.n, q.copy.total]), cls: 'ink' }, { name: 'code', pts: m.rows.map((q) => [q.n, q.code.total]), cls: 'acc' }] }));
  },
  say: ({ m, p }) => { if (p.hide) return 'Copying writes the whole letter before it looks at the goal. The code decides at every argument whether there is something to read or something to build.'; const r = m.rows[p.n - 1], d = r.code.total < r.copy.total; return `${r.copy.ok ? 'The head fits.' : 'The head does not fit.'} Copying takes ${r.copy.total} accesses and the code ${r.code.total}. ${r.copy.ok ? p.goal === 'the letter that fits' ? 'Everything is there already, so the code writes nothing.' : d ? 'Both build the letter, and the letter is short.' : 'Both build the letter, and here the code needs more accesses. The text says why.' : 'The code stops at the first difference, before the words. The copy was finished before anything was compared.'}`; },
});

/* ---- 7.7 registers for append ---- */
const VARS7 = ['H', 'T', 'L', 'R'], WANT = { T: 1, L: 2, R: 3 };
function appendWith(at) {                                      // the code for a choice of registers, and the first thing that goes wrong
  const nm = (r) => W7.registerName(r, 3), code = [['get_list', 1], ['unify_variable', at.H], ['unify_variable', at.T], ...(at.L === 2 ? [] : [['get_variable', at.L, 2]]), ['get_list', 3], ['unify_value', at.H], ['unify_variable', at.R]], moves = code.length; for (const v of ['T', 'L', 'R']) if (at[v] !== WANT[v]) code.push(['put_value', at[v], WANT[v]]);
  const has = { 1: 'the first argument', 2: 'the second argument', 3: 'the third argument' }, needs = [['the first argument'], [], [], ...(at.L === 2 ? [] : [['the second argument']]), ['the third argument'], ['H'], []], gives = [null, 'H', 'T', ...(at.L === 2 ? [] : ['L']), null, null, 'R']; for (const v of ['T', 'L', 'R']) if (at[v] !== WANT[v]) { needs.push([v]); gives.push(v); } if (at.L === 2) has[2] = 'L';
  for (const [k, ins] of code.entries()) { const reads = ins[0] === 'get_list' ? ins[1] : ins[0] === 'get_variable' ? ins[2] : /_value$/.test(ins[0]) ? ins[1] : 0; for (const w of needs[k]) if (has[reads] !== w) return { code, moves, bad: k, why: `needs ${w} in ${nm(reads)}, but ${nm(reads)} holds ${has[reads]} by then.` }; if (gives[k]) has[ins[0] === 'put_value' ? ins[2] : ins[1]] = gives[k]; }
  for (const v of ['T', 'L', 'R']) if (has[WANT[v]] !== v) return { code, moves, bad: code.length, why: `${nm(WANT[v])} should hold ${v} for the next goal, but it holds ${has[WANT[v]]}.` }; return { code, moves, bad: -1 };
}
Book.sketch('07/registers', {
  title: 'Registers for append', kind: 'puzzle', about: 'Give each variable of the head a register. The next goal is append(T, L, R), so T, L and R must end up in A1, A2 and A3. Find a choice that works without a single put_value or get_variable.',
  params: {}, setup: () => ({}), init: () => ({ at: { H: 4, T: 5, L: 6, R: 7 } }),
  draw({ s }) {
    const r = appendWith(s.at); let o = V.code(20, 22, 'append([H|T], L, [H|R]) :- append(T, L, R).', 'b', { size: 12.5 }) + V.label(20, 52, 'variable') + V.label(90, 52, 'register'); VARS7.forEach((v, i) => { const y = 78 + i * 32; o += V.code(40, y, v, 'b', { size: 14 }); for (let q = 1; q <= 7; q++) { const on = s.at[v] === q; o += V.rect(84 + (q - 1) * 36, y - 16, 32, 23, on ? 'f-ink ink' : 'f-paper hair', { act: `set:${v}:${q}`, name: `${v} in ${W7.registerName(q, 3)}` }) + V.text(100 + (q - 1) * 36, y, W7.registerName(q, 3), on ? 'f-paper b' : 'mut', { a: 'middle', size: 11.5, act: `set:${v}:${q}` }); } });
    o += V.label(372, 52, 'the code'); r.code.forEach((ins, i) => { const y = 72 + i * 17, move = /put_value|get_variable/.test(ins[0]); if (i === r.bad) o += V.rect(366, y - 12, 220, 16, 'f-sel'); o += V.code(372, y, W7.showInstruction(ins, 3), i === r.bad ? 'acc b' : i < r.moves ? '' : 'mut', { size: 11 }) + (move ? V.text(592, y, 'a move', 'acc', { size: 10.5 }) : ''); }); return V.svg(72 + 10 * 17 + 6, o + V.text(20, 214, 'A1 to A3 are filled when the head begins.', 'mut', { size: 11.5 }));
  },
  say: ({ s }) => { const r = appendWith(s.at), n = r.code.filter((i) => /put_value|get_variable/.test(i[0])).length; if (r.bad >= 0) return r.bad < r.code.length ? `Line ${r.bad + 1}, \`${W7.showInstruction(r.code[r.bad], 3)}\`, ${r.why}` : r.why; return n ? `This works, with ${r.code.length} instructions. ${many7(n, 'of them')} only ${n === 1 ? 'moves' : 'move'} a cell from one register to another.`.replace(/(\d+) of thems?/, '$1 of them') : 'Six instructions, and none of them only moves a cell. When the head is done, the arguments of the next goal are in place.'; },
  actions: [{ act: 'reset', label: 'Start over' }], act(a, { s }) { if (a === 'reset') s.at = { H: 4, T: 5, L: 6, R: 7 }; else { const [, v, q] = a.split(':'); s.at[v] = +q; } },
});

/* ---- 7.8 reading code ---- */
const CODES = ['p(X, f(X))', 'p([], L, L)', 'p(f(X), g(X, a), X)', 'p([X, Y|T], [Y, X|T])', 'p(s(M), N, s(K))', 'p(f(g(X)), X)', 'p([a, b], Y)', 'p(f(X, h(X, Y)), h(Y, X))', 'p(g(A, g(B, C)), g(g(A, B), C))'];
Book.sketch('07/read-code', {
  title: 'Which head is this?', kind: 'drill', about: 'The code of a clause head, without its comments. Type the head that it belongs to. The names of the variables do not matter.',
  params: { round: { value: 1, min: 1, max: CODES.length, step: 1, label: 'case' }, answer: { value: '', text: true, label: 'your head' } },
  setup: ({ round, answer }) => { const t = term7(CODES[round - 1]), n = t.args.length, code = W7.compileHead(t).code; let mine = null, err = ''; if (answer.trim()) try { mine = term7(answer); if (L.keyOf(mine) !== L.keyOf(t)) { err = `The head has the functor p/${n}.`; mine = null; } } catch (e) { err = e.message; } return { t, n, code, mine, err, mcode: mine && W7.compileHead(mine).code, ok: mine && L.variant(mine, t) }; }, init: () => ({ show: false }),
  draw({ m, s, p }) {
    let o = V.label(20, 18, `code of p/${m.n}`) + V.label(300, 18, 'code of your head'); const size = Math.max(...CODES.map((c) => W7.compileHead(term7(c)).code.length)); m.code.forEach((ins, i) => { o += V.text(34, 40 + i * 17, i + 1, 'mut', { a: 'end', size: 10 }) + V.code(42, 40 + i * 17, W7.showInstruction(ins, m.n), '', { size: 11.5 }); });
    if (m.mcode) { const d = m.mcode.findIndex((ins, i) => String(ins) !== String(m.code[i])), first = d < 0 && m.mcode.length < m.code.length ? m.mcode.length : d; m.mcode.slice(0, size).forEach((ins, i) => { if (i === first) o += V.rect(294, 28 + i * 17, 230, 16, 'f-sel'); o += V.code(300, 40 + i * 17, W7.showInstruction(ins, m.n), i === first ? 'acc b' : i > first && first >= 0 ? 'mut' : '', { size: 11.5 }); }); if (first === m.mcode.length) o += V.text(300, 40 + first * 17, 'and here something is missing', 'acc', { size: 11.5 }); } else o += V.text(300, 40, 'Type a head below, for example p(X, a).', 'mut', { size: 12 });
    const y = 40 + size * 17 + 12; o += V.line(20, y - 14, 660, y - 14, 'hair') + (s.show || m.ok ? V.text(20, y + 6, 'the head', 'mut', { size: 12 }) + V.code(80, y + 6, CODES[p.round - 1], 'b', { size: 13 }) : V.text(20, y + 6, 'Write one line for every get instruction first: A1 = …, A2 = …', 'mut', { size: 12 })); return V.svg(y + 16, o);
  },
  say: ({ m, s, p }) => { if (m.ok) return `Right: \`${CODES[p.round - 1]}\`. Its code has ${m.code.length} instructions.`; if (s.show) return `The head is \`${CODES[p.round - 1]}\`. Run on unbound arguments, the code builds exactly this term.`; if (m.err) return m.err; if (!m.mine) return `The argument registers are A1 to A${m.n}. Which terms do they have to match?`; return 'Not yet. The code of your head differs at the marked line.'; },
  actions: [{ act: 'show', label: 'Show the head' }, { act: 'next', label: 'Next case' }],
  act(a, { s, p, set }) { if (a === 'show') s.show = true; if (a === 'next') set({ round: p.round % CODES.length + 1, answer: '' }); },
});
