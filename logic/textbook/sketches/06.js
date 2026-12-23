// Chapter 6's interactives: terms as cells, following and binding them, and the heap that shrinks again.
const C = Cells, addr = C.valueOf, tag = C.tagOf;
const APPEND6 = 'append([], L, L).\nappend([H|T], L, [H|R]) :- append(T, L, R).\n';
const seq = (n) => `[${Array.from({ length: n }, (_, i) => i + 1).join(', ')}]`;
const many = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const loadTerm = (text, names = true) => { const mem = new C.Memory(); mem.limit = 4000; if (names) mem.names = new Map(); const { term, vars } = L.parseTerm(text), at = new Map(), root = mem.build(term, at); return { mem, term, vars, root, at }; };

/* the memory map: rows of cells with the address above each; every drawing of cells in this chapter uses it */
const CW = 76, CH6 = 26, PITCH = 60;
function memMap(mem, { x = 28, y = 34, cols = 8, n = mem.top, act, cls = () => '', text = (c) => mem.say(c), tcls = () => '', free = 0 } = {}) {
  const at = (i) => [x + (i % cols) * CW, y + Math.floor(i / cols) * PITCH]; let o = '', hot = '';
  for (let i = 0; i < n + free; i++) {
    const [cx, cy] = at(i), k = i < n ? cls(i) || 'f-paper ink' : 'f-paper hair', t = i < n ? text(mem.cells[i], i) : '';
    const box = V.rect(cx, cy, CW, CH6, k, { act: act && i < n ? act(i) : undefined, name: `cell ${i}`, sw: /acc/.test(k) ? 2 : 1 }) + V.text(cx + 3, cy - 4, i, 'mut', { size: 10 }) + (t ? V.code(cx + CW / 2, cy + 17, V.cut(t, 12), tcls(i), { a: 'middle', size: t.length > 11 ? 10 : 11, act: act ? act(i) : undefined }) : '');
    if (/acc/.test(k)) hot += box; else o += box;
  }
  const rows = Math.ceil((n + free) / cols), right = x + cols * CW + 14, row = (i) => Math.floor(i / cols);
  const arrow = (i, j, c = 'acc', d = 0) => {                     // from cell i to cell j, along the channels between the rows
    const [ax, ay] = at(i), [bx, by] = at(j), s = ax + CW / 2 + d, t = bx + CW / 2 + 12 - d, o = { arrow: c === 'acc' ? 'ara' : c === 'mut' ? 'arm' : true, sw: c === 'acc' ? 1.6 : 1.1 };
    if (i === j) return V.path(`M${s - 9},${ay + CH6} v9 h20 v-7`, c, o);
    if (row(i) === row(j)) return V.path(`M${s},${ay + CH6} v${10 + d} H${t} V${ay + CH6 + 2}`, c, o);
    if (row(j) === row(i) + 1) return V.path(`M${s},${ay + CH6} v${10 + d} H${t} V${by - 2}`, c, o);
    if (row(j) === row(i) - 1) return V.path(`M${s + 14},${ay} v${-(20 - d)} H${t} V${by + CH6 + 2}`, c, o);
    const down = j > i; return V.path(`M${s},${ay + CH6} v${10 + d} H${right} V${down ? by - 20 : by + CH6 + 12} H${t} V${down ? by - 2 : by + CH6 + 2}`, c, o);
  };
  return { svg: () => o + hot, at, arrow, bottom: y + rows * PITCH - (PITCH - CH6) };
}
const MEANS = {
  REF: (m, c, i) => i !== undefined && addr(c) === i ? 'It refers to itself, so it is an unbound variable.' : `It refers to cell ${addr(c)}. Whatever that cell stands for, this one stands for too.`,
  STR: (m, c) => `It stands for a compound term. The functor of the term is in cell ${addr(c)}, and the arguments come right after it.`,
  LIS: (m, c) => `It stands for a pair of a list. The first item is in cell ${addr(c)}, the rest of the list in cell ${addr(c) + 1}.`,
  CON: () => 'It is an atom. The value is the number of the name in the symbol table.', INT: () => 'It is an integer, and the value is the integer itself.',
  FUN: (m, c) => { const n = C.symbols[addr(c)].arity; return `It is a functor cell. The next ${n === 1 ? 'cell holds the argument' : `${n} cells hold the arguments`}.`; },
  TXT: () => 'It is a position in packed text.',
};

Book.sketch('06/memory', {
  title: 'A term in memory', kind: 'memory map', about: 'Type a term. Select a cell to see its two parts, its bits, and where it leads.',
  params: { term: { value: 'f(X, g(X, a), b)', text: true, label: 'term' } },
  setup: ({ term }) => { const m = loadTerm(term); if (m.mem.top > 40) throw new Error(`This term takes ${m.mem.top} cells. The drawing has room for 40.`); return m; },
  init: (m) => ({ pick: m.mem.top > 2 && tag(m.mem.cells[2]) !== C.CON ? 2 : 'term' }),
  draw({ m, s, w = 680 }) {
    const { mem, root } = m, tight = w < 680, whole = s.pick === 'term' || s.pick >= mem.top, c = whole ? root : mem.cells[s.pick], goes = C.isAddress(c), to = goes ? addr(c) : -1;
    const g = memMap(mem, { y: 78, cols: tight ? 6 : 8, act: (i) => 'pick:' + i, cls: (i) => i === s.pick ? 'f-sel acc' : i === to || (tag(c) === C.LIS && i === to + 1) ? 'f-sel ink' : '' }); let o = V.label(28, 20, 'the term') + V.rect(28, 28, CW, CH6, whole ? 'f-sel acc' : 'f-paper ink', { act: 'pick:term', name: 'the cell that stands for the term', sw: whole ? 2 : 1 }) + V.code(28 + CW / 2, 45, mem.say(root), '', { a: 'middle', size: 11, act: 'pick:term' });
    o += V.code(118, 45, V.cut(mem.show(root), tight ? 46 : 70), 'b', { size: 13 }) + g.svg(); if (!mem.top) o += V.text(28, 96, 'This term needs no cells of its own: the one cell above says everything.', 'mut');
    if (goes && !whole) o += g.arrow(s.pick, to); if (goes && whole && mem.top) o += V.path(`M${28 + CW / 2},54 v8 H${g.at(to)[0] + CW / 2 + 12} V${g.at(to)[1] - 2}`, 'acc', { arrow: 'ara', sw: 1.6 });
    const y = Math.max(g.bottom, 104) + 34, b = (c >>> 0).toString(2).padStart(32, '0'), bw = tight ? 13.9 : 15; o += V.line(24, y - 14, w - 24, y - 14, 'hair') + V.label(28, y + 4, 'value, 29 bits') + V.label(28 + 29 * bw + 10, y + 4, 'tag', 'acc');
    [...b].forEach((d, i) => { const X = 28 + i * bw + (i > 28 ? 10 : 0); o += V.rect(X, y + 10, bw, 18, i > 28 ? 'f-sel acc' : 'f-paper hair') + V.code(X + bw / 2, y + 23, d, d === '1' ? 'b' : 'mut', { a: 'middle', size: 11 }); });
    o += V.code(28, y + 48, `${c}`, '', { size: 12 }) + V.text(34 + V.cw(c), y + 48, `= 8 × ${addr(c)} + ${tag(c)}, the integer in the array`, 'mut', { size: 11.5 }) + V.code(tight ? 28 : 430, y + (tight ? 68 : 48), V.cut(tag(c) === C.FUN ? 'functor cell' : mem.show(c), tight ? 60 : 30), 'b acc', { size: 12 }); return V.svg(y + (tight ? 78 : 58), o, w);
  },
  say: ({ m, s }) => { const whole = s.pick === 'term' || s.pick >= m.mem.top, c = whole ? m.root : m.mem.cells[s.pick]; return `${whole ? 'The cell that stands for the whole term' : `Cell ${s.pick}`} is \`${m.mem.say(c)}\`. ${MEANS[C.TAGS[tag(c)]](m, c, whole ? undefined : s.pick)}`; },
  act(a, { s }) { const v = a.slice(5); s.pick = v === 'term' ? v : +v; },
});

/* a layout made by hand is checked by walking through the term and the cells side by side */
const HAND = ['point(1, Y)', 'f(X, g(X))', 'p(k(Y), Y)', 'edge(X, f(a, X))', 'q(f(X), g(X, Z))', 's(s(s(z)))'];
function checkLayout(term, cells) {                                // null if the cells stand for the term, else what is wrong
  const at = new Map(), used = new Set(), txt = (c) => new C.Memory().say(c), ord = ['first', 'second', 'third'];
  const chain = (a) => { for (let k = 0; k < cells.length + 1; k++) { used.add(a); const c = cells[a]; if (c == null || tag(c) !== C.REF || addr(c) === a) return [a, c]; a = addr(c); } return [a, null, true]; };
  const block = (t, a) => {
    used.add(a); const f = cells[a], want = `FUN ${L.keyOf(t)}`; if (f == null) return `Cell ${a} is empty. The functor cell ${want} should be there.`; if (txt(f) !== want) return tag(f) === C.FUN ? `Cell ${a} holds ${txt(f)}, and the term there has the functor ${L.keyOf(t)}.` : `Cell ${a} holds ${txt(f)}. A compound term starts with its functor cell, here ${want}.`;
    const later = []; for (let i = 0; i < t.args.length; i++) { const e = arg(L.deref(t.args[i]), a + 1 + i, `the ${ord[i]} argument of ${t.name}`, later); if (e) return e; } for (const [u, b] of later) { const e = block(u, b); if (e) return e; } return null;
  };
  const arg = (t, a, what, later) => {
    if (a >= cells.length || cells[a] == null) return `Cell ${a} is empty. It should hold ${what}, \`${L.show(t)}\`.`; const [e, c, loops] = chain(a); if (loops) return `The references from cell ${a} go round in a circle, and none of the cells refers to itself.`; if (c == null) return `Cell ${a} leads to cell ${e}, which is empty.`;
    if (t.type === 'var') { if (tag(c) !== C.REF) return `Cell ${a} should stand for the unbound variable ${t.name}, and it says ${txt(cells[a])}. An unbound variable is a REF cell with its own address.`; const o = [...at].find(([, b]) => b === e); if (at.has(t) && at.get(t) !== e) return `${t.name} occurs in two places. Cell ${a} leads to cell ${e}, the other occurrence to cell ${at.get(t)}, so these are two different variables.`; if (o && o[0] !== t) return `${t.name} and ${o[0].name} are different variables, but both lead to cell ${e}.`; at.set(t, e); return null; }
    if (t.type === 'con') return txt(c) === new C.Memory().say(new C.Memory().constant(t.value)) ? null : `Cell ${a} should hold ${what}, \`${L.show(t)}\`, and it says ${txt(c)}.`;
    if (tag(c) !== C.STR) return `Cell ${a} holds ${what}, \`${L.show(t)}\`. That is a compound term, which needs a block of its own and here an STR cell with the address of the block${tag(c) === C.FUN ? ', not the functor itself' : ''}.`; later.push([t, addr(c)]); return null;
  };
  const e = block(term, 0); if (e) return e; const extra = cells.findIndex((c, i) => c != null && !used.has(i)); if (extra >= 0) return `The term is right, but nothing leads to cell ${extra}. Clear it.`;
  const up = cells.findIndex((c, i) => c != null && tag(c) === C.REF && addr(c) > i); if (up >= 0) return `These cells do stand for the term. By our rule, though, the variable lives in its first occurrence, and later cells refer back to it: cell ${up} should not refer to the higher address ${addr(cells[up])}.`; return null;
}
Book.sketch('06/by-hand', {
  title: 'Lay out a term yourself', kind: 'builder', about: 'The term starts in cell 0. Select a cell, then the content it should have. The next cell is selected for you.',
  params: { term: { value: 'f(X, g(X))', options: HAND } },
  setup: ({ term }) => { const m = loadTerm(term), size = m.mem.top, fs = new Set(), cs = new Set(), walk = (t) => { if (t.type === 'cmp') { fs.add(C.cell(C.FUN, C.intern(t.name, t.args.length))); t.args.forEach(walk); } else if (t.type === 'con') cs.add(m.mem.constant(t.value)); }; walk(m.term); return { ...m, size, n: size + 1, fixed: [...fs, ...cs, C.cell(C.CON, C.intern([...fs].map((f) => C.symbols[addr(f)].name)[fs.size - 1]))] }; },
  init: (m) => ({ cells: Array(m.n).fill(null), pick: 0, msg: '', ok: false }),
  draw({ m, s, p }) {
    const fake = new C.Memory(), wrong = /^Cell (\d+)/.exec(s.msg), bad = !s.ok && wrong ? +wrong[1] : -1; fake.cells = s.cells; const g = memMap(fake, { y: 66, n: m.n, act: (i) => 'cell:' + i, text: (c) => c == null ? '' : fake.say(c), cls: (i) => i === s.pick && !s.ok ? 'f-paper acc' : i === bad ? 'f-sel ink' : '' });
    let o = V.label(28, 20, 'the term') + V.code(100, 21, p.term, 'b', { size: 14 }) + V.text(28, 42, 'The cell STR 0 is to stand for it, so its block starts at address 0.', 'mut') + g.svg(), y = g.bottom + 34, x = 28; if (s.pick !== null && s.cells[s.pick] != null && C.isAddress(s.cells[s.pick]) && addr(s.cells[s.pick]) < m.n) o += g.arrow(s.pick, addr(s.cells[s.pick]), 'mut');
    o += V.label(28, y, 'contents to choose from'); y += 24; for (const c of m.fixed) { const k = V.chip(x, y, fake.say(c), 'ink', { act: 'put:' + c, size: 11.5 }); o += k.svg; x += k.w + 8; }
    for (const t of ['STR', 'REF']) { y += 30; x = 28; for (let i = 0; i < m.n; i++) { const c = C.cell(C[t], i), k = V.chip(x, y, `${t} ${i}`, 'ink', { act: 'put:' + c, size: 11.5 }); o += k.svg; x += k.w + 8; } }
    return V.svg(y + 14, o);
  },
  say: ({ s, m }) => s.msg || (s.cells.every((c) => c == null) ? 'Cell 0 is selected. What does the block of a compound term begin with?' : `${many(s.cells.filter((c) => c != null).length, 'cell')} filled. Press Check when you are done. ${m.size} cells are enough.`),
  actions: [{ act: 'check', label: 'Check' }, { act: 'clear', label: 'Empty the cell' }, { act: 'show', label: 'Show a solution' }],
  act(a, { s, m }) {
    if (a.startsWith('cell:')) { s.pick = +a.slice(5); return; }
    if (a.startsWith('put:')) { s.cells[s.pick] = +a.slice(4); s.msg = ''; s.ok = false; if (s.pick < m.n - 1) s.pick++; }
    if (a === 'clear') { s.cells[s.pick] = null; s.msg = ''; s.ok = false; }
    if (a === 'show') { for (let i = 0; i < m.n; i++) s.cells[i] = i < m.size ? m.mem.cells[i] : null; s.ok = true; s.msg = 'This is the layout that `build` produces.'; }
    if (a === 'check') { const e = checkLayout(m.term, s.cells); s.ok = !e; if (!e) { const mem = new C.Memory(); s.cells.forEach((c, i) => { mem.cells[i] = c ?? 0; }); s.msg = L.variant(mem.read(C.cell(C.STR, 0)), m.term) ? `Right. Read back, the cells give \`${L.show(m.term)}\`${s.cells.filter((c) => c != null).length === m.size ? '' : ', with more cells than necessary'}.` : 'These cells do not read back as the term.'; } else s.msg = e; }
  },
});

Book.sketch('06/text', {
  title: 'One list of characters, two layouts', kind: 'explorer', about: 'Each step takes one character off the front. The marked part is what is left. Cell 0 is the variable at the open end; it is not counted.',
  params: { text: { value: 'machine', text: true, label: 'characters' }, open: { value: true, label: 'the end is still open' } },
  setup: ({ text, open }) => {
    const s = [...text].slice(0, 18).join(''); if (!s) throw new Error('Type at least one character.'); if ([...s].some((c) => c.charCodeAt(0) > 255)) throw new Error('This version packs only characters with codes up to 255.');
    const make = (packed) => { const mem = new C.Memory(); mem.names = new Map(); const T = L.mkvar('T'), tail = open ? mem.build(T) : C.NIL, t0 = mem.top; const root = packed ? mem.text(s, tail) : mem.build(L.list([...s].map(L.con), open ? T : L.NIL), open ? new Map([[T, 0]]) : new Map()); const at = [root]; for (let i = 0; i < s.length; i++) at.push(mem.deref(mem.rest(at[i]))); return { mem, at, size: mem.top - t0 }; }; return { s, list: make(false), pack: make(true) };
  },
  steps: (m) => m.s.length, k0: 2,
  draw({ m, k }) {
    const W = 54, H = 24; let o = ''; const strip = (y, { mem, at, size }, name, packed) => {
      o += V.label(28, y, name) + V.text(652, y, `${size} cells`, 'b', { a: 'end', size: 12 }); const here = at[k], from = tag(here) === C.TXT ? addr(here) >> 2 : tag(here) === C.LIS ? addr(here) : mem.top; const per = 11;
      for (let i = 0; i < mem.top; i++) { const x = 28 + (i % per) * 56.5, yy = y + 24 + Math.floor(i / per) * 42, c = mem.cells[i], txt = packed && tag(c) === C.INT, on = i >= from; o += V.rect(x, yy, W, H, on ? 'f-sel ink' : 'f-paper hair') + V.text(x + 2, yy - 3, i, 'mut', { size: 10 }); if (txt) for (let j = 0; j < 3; j++) { const p = 4 * i + j, ch = mem.charAt(p), gone = tag(here) === C.TXT ? p < addr(here) : true; o += V.code(x + 11 + j * 16, yy + 16, ch ? String.fromCharCode(ch) : '·', ch ? gone ? 'mut' : 'b' : 'acc b', { a: 'middle', size: 12 }); } else o += V.code(x + W / 2, yy + 16, mem.say(c), on ? '' : 'mut', { a: 'middle', size: 10.5 }); }
      const rows = Math.ceil(mem.top / per); return y + 24 + rows * 42 - 6;
    };
    const y1 = strip(20, m.list, 'a pair for each character', false); o += V.text(28, y1, 'what is left:', 'mut') + V.code(110, y1, m.list.mem.say(m.list.at[k]), 'acc b'); const y2 = strip(y1 + 30, m.pack, 'packed text', true); o += V.text(28, y2, 'what is left:', 'mut') + V.code(110, y2, m.pack.mem.say(m.pack.at[k]), 'acc b') + V.text(200, y2, 'The dot marks the character 0, which ends the text.', 'mut'); return V.svg(y2 + 12, o);
  },
  say: ({ m, k, p }) => { const c = m.pack.at[k]; return `${k ? `After ${many(k, 'character')}` : 'At the start'} the rest is \`${m.pack.mem.show(c)}\` in both layouts. ${tag(c) === C.TXT ? `In packed text it starts at character ${addr(c) & 3} of cell ${addr(c) >> 2}, and no new cell was needed to say so.` : p.open ? 'The text is used up, and what follows it is the variable T.' : 'The text is used up, and what follows it is the empty list.'}`; },
});

/* a drill: two cells are unified; which cell changes? */
function drillCase(i) {
  const r = L.rng(100 + i * 7), int = (n) => Math.floor(r() * n), mem = new C.Memory(), n = 10, want = ['vars', 'value', 'vars', 'none', 'vars', 'vars', 'value', 'none'][(i * 5) % 8]; mem.reserve(n);
  for (;;) {
    for (let a = 0; a < n; a++) { const x = r(); mem.cells[a] = x < .34 || a === 0 ? C.cell(C.REF, a) : x < .8 ? C.cell(C.REF, int(a)) : x < .9 ? C.cell(C.CON, C.intern('ab'[int(2)])) : C.cell(C.INT, 1 + int(3)); }
    const p = int(n), q = int(n), end = (a) => { let k = 0; while (tag(mem.cells[a]) === C.REF && addr(mem.cells[a]) !== a) { a = addr(mem.cells[a]); k++; } return [k, a]; }, [kp, ep] = end(p), [kq, eq] = end(q); if (p === q || kp + kq < 2 || Math.max(kp, kq) > 4) continue;
    const before = mem.cells.slice(0, n), ok = mem.unify(C.cell(C.REF, p), C.cell(C.REF, q)), after = mem.cells.slice(0, n), hit = [...after.keys()].find((a) => after[a] !== before[a]) ?? -1; mem.cells.set(before);
    if (want === (hit < 0 ? 'none' : tag(after[hit]) === C.REF ? 'vars' : 'value')) return { mem, n, p, q, ep, eq, ok, after, hit, before };
  }
}
Book.sketch('06/drill', {
  title: 'Which cell changes?', kind: 'drill', about: 'Two cells are unified. Select the cell that will be written to. If you think it is none, press the button.',
  params: { round: { value: 1, min: 1, max: 24, step: 1, label: 'case' } }, setup: ({ round }) => drillCase(round), init: () => ({ said: null }),
  draw({ m, s }) {
    const done = s.said !== null, cur = done ? m.after : m.before; const mem = new C.Memory(); mem.cells = cur; const g = memMap(mem, { y: 62, cols: 8, n: m.n, act: (i) => 'say:' + i, cls: (i) => done && i === m.hit ? 'f-sel acc' : i === m.p || i === m.q ? 'f-fill2 ink' : '', tcls: (i) => i === m.p || i === m.q ? 'b' : '' });
    let o = V.text(28, 22, `Unify cell ${m.p} with cell ${m.q}.`, 'b', { size: 14 }) + g.svg(), y = g.bottom + 26; const chain = (a) => { const out = [a]; while (tag(m.before[a]) === C.REF && addr(m.before[a]) !== a) out.push(a = addr(m.before[a])); return out; };
    if (done) for (const [k, a] of [m.p, m.q].entries()) { const ch = chain(a), end = ch.at(-1), c = m.before[end]; o += V.text(28, y + k * 19, `cell ${a}`, '', { size: 12 }) + V.code(90, y + k * 19, `${ch.join(' → ')}`, 'b', { size: 12 }) + V.text(100 + V.cw(ch.join(' → ')), y + k * 19, tag(c) === C.REF ? 'an unbound variable' : `the constant ${mem.show(c)}`, 'mut', { size: 12 }); } else o += V.text(28, y, 'Follow both cells to the end of their references first.', 'mut', { size: 12 });
    return V.svg(g.bottom + 52, o);
  },
  say: ({ m, s }) => { if (s.said === null) return 'The two cells are shaded. Your answer?'; const right = s.said === m.hit, both = tag(m.before[m.ep]) === C.REF && tag(m.before[m.eq]) === C.REF; return `${right ? 'Right.' : s.said < 0 ? 'No, one cell changes.' : `No, not cell ${s.said}.`} ${m.hit < 0 ? m.ok ? 'Both lead to the same cell or the same constant, so there is nothing to do.' : 'Both end in constants, and they differ. Unification fails without writing anything.' : both ? `Both end in unbound variables, ${m.ep} and ${m.eq}. The younger one, at the higher address, now refers to the older.` : `Cell ${m.hit} is the unbound variable at the end of its references, and it now holds the constant.`}`; },
  actions: [{ act: 'say:-1', label: 'No cell changes' }, { act: 'next', label: 'Next case' }],
  act(a, { s, p, set }) { if (a === 'next') { set({ round: p.round % 24 + 1 }); return; } if (s.said === null) s.said = +a.slice(4); },
});

function unifyRun(a, b, max = 60) {
  const mem = new C.Memory(); mem.names = new Map(); mem.limit = 2000; mem.fuel = max; const vars = new Map(), src = L.parseTerm(`'='((${a}), (${b}))`).term.args, x = mem.build(src[0], vars), split = mem.top, y = mem.build(src[1], vars), frames = [], hold = []; if (mem.top > 32) throw new Error(`These terms take ${mem.top} cells. The drawing has room for 32.`);
  const snap = (e) => frames.push({ cells: mem.cells.slice(0, mem.top), ...e }); snap({ work: [[x, y]], text: 'Two terms, built one after the other. The only pair on the work stack is the two cells that stand for them.' });
  mem.log = (p, q, work) => hold.push([p, q, work.slice(), mem.cells.slice(0, mem.top)]); let ok; try { ok = mem.unify(x, y); } catch (e) { ok = null; } const end = mem.cells.slice(0, mem.top);
  hold.forEach(([p, q, work, before], i) => {
    const after = hold[i + 1] ? hold[i + 1][3] : end, hit = [...after.keys()].filter((k) => after[k] !== before[k]), next = hold[i + 1] ? [...hold[i + 1][2], null, null] : [], pairs = []; const w = hold[i + 1] ? next.length : 0;
    for (let k = 0; k + 1 < (hold[i + 1] ? hold[i + 1][2].length : 0); k += 2) pairs.push([hold[i + 1][2][k], hold[i + 1][2][k + 1]]); if (hold[i + 1]) pairs.push(['next', hold[i + 1][0], hold[i + 1][1]]);
    const fail = i === hold.length - 1 && !ok, s = mem.say(p), t = mem.say(q), why = p === q ? `Both sides are ${s}: nothing to do.` : hit.length ? `${s} and ${t}: cell ${hit[0]} is an unbound variable and now holds ${mem.say(after[hit[0]])}.` : fail ? ok === null ? `Stopped after ${max} pairs: the terms go round in a circle.` : `${s} and ${t} cannot be made equal. Unification fails.` : `${s} and ${t}: ${C.isList(p) ? 'two lists, so the first items and the rests must be equal' : `the functor cells agree, so the arguments must be equal`}.`;
    frames.push({ cells: after, before, x: p, y: q, hit: hit[0], work: pairs, text: why, fail });
  });
  return { mem, x, y, split, frames, ok, src };
}
Book.sketch('06/unify', {
  title: 'Unification over cells', kind: 'stepper', about: 'The two sides of the pair in hand are marked in memory. The work stack holds what is left.',
  params: { a: { value: 'f(X, g(X, Y))', text: true, label: 'first term' }, b: { value: 'f(b, g(Z, h(Z)))', text: true, label: 'second term' } },
  setup: ({ a, b }) => unifyRun(a, b), steps: (m) => m.frames.length - 1, k0: 2,
  draw({ m, k, w = 680 }) {
    const f = m.frames[k], tight = w < 680, mem = new C.Memory(); mem.cells = f.cells; mem.top = f.cells.length; mem.names = m.mem.names; const X = f.x === undefined ? m.x : f.x, Y = f.y === undefined ? m.y : f.y, hot = (c, i) => C.isAddress(c) && (addr(c) === i || (tag(c) === C.LIS && addr(c) + 1 === i));
    const g = memMap(mem, { y: 78, cols: tight ? 6 : 8, cls: (i) => i === f.hit ? 'f-sel acc' : hot(X, i) || hot(Y, i) ? 'f-fill2 ink' : '', tcls: (i) => i === f.hit ? 'b' : '' }); const side = (x, c, l) => V.label(x, 20, l) + V.rect(x, 28, CW, CH6, 'f-fill2 ink') + V.code(x + CW / 2, 45, mem.say(c), 'b', { a: 'middle', size: 11 });
    let o = side(28, X, k ? 'pair in hand' : 'first term') + side(28 + CW + 14, Y, k ? '' : 'second term') + V.code(220, 40, V.cut(mem.show(m.x), tight ? 38 : 58), '', { size: 12 }) + V.code(220, 56, V.cut(mem.show(m.y), tight ? 38 : 58), '', { size: 12 }) + g.svg(); const y = g.bottom + 30; o += V.label(28, y, 'work stack'); let x = 28; const list = f.work.slice().reverse();
    list.slice(0, tight ? 3 : 5).forEach((q, i) => { const [p, r] = q[0] === 'next' ? [q[1], q[2]] : q; const t = `${mem.say(p)}, ${mem.say(r)}`, h = V.chip(x, y + 26, t, i ? 'hair' : 'ink', { size: 11 }); o += h.svg; x += h.w + 8; }); if (!list.length) o += V.text(28, y + 26, f.fail ? 'abandoned' : 'empty', f.fail ? 'acc b' : 'mut', { size: 12 }); return V.svg(y + 42, o, w);
  },
  say: ({ m, k }) => m.frames[k].text + (k && k === m.frames.length - 1 && m.ok ? ' The work stack is empty: the two terms are equal now.' : ''),
});

/* bindings made after a choice point; the reader says which of them have to be noted */
const TRAILS = {
  'a small one': { n: 9, old: 5, vars: [1, 3, 4, 6, 8], fixed: { 0: ['CON', 'a'], 2: ['INT', 4], 5: ['FUN', 'f', 2], 7: ['CON', 'b'] }, binds: [[3, 'CON', 'c'], [6, 'REF', 1], [4, 'STR', 5]] },
  'five bindings': { n: 13, old: 8, vars: [0, 2, 5, 7, 9, 10, 12], fixed: { 1: ['INT', 1], 3: ['CON', 'a'], 4: ['CON', '[]'], 6: ['INT', 2], 8: ['FUN', 'g', 2], 11: ['CON', 'b'] }, binds: [[9, 'CON', 'a'], [2, 'STR', 8], [12, 'REF', 5], [7, 'REF', 0], [10, 'INT', 3]] },
  'variables on both sides': { n: 11, old: 6, vars: [0, 1, 4, 5, 7, 8, 10], fixed: { 2: ['CON', 'a'], 3: ['INT', 7], 6: ['FUN', 'k', 1], 9: ['CON', 'b'] }, binds: [[8, 'REF', 4], [5, 'REF', 1], [10, 'REF', 7], [1, 'STR', 6]] },
};
const mk = ([t, v, n]) => C.cell(C[t], typeof v === 'string' ? C.intern(v, n || 0) : v);
Book.sketch('06/trail', {
  title: 'Which bindings must be noted?', kind: 'puzzle', about: 'The red line is the heap mark of a choice point. The bindings below were made after it. Select those that belong on the trail, and go back.',
  params: { memory: { value: 'five bindings', options: Object.keys(TRAILS) } }, setup: ({ memory }) => TRAILS[memory], init: (m) => ({ note: m.binds.map(() => false), back: false }),
  draw({ m, s }) {
    const mem = new C.Memory(); mem.reserve(m.n); for (const a of m.vars) mem.cells[a] = C.cell(C.REF, a); for (const [a, c] of Object.entries(m.fixed)) mem.cells[a] = mk(c); for (const [a, ...c] of m.binds) mem.cells[a] = mk(c); s.bad = []; s.extra = [];
    if (s.back) { mem.trail = m.binds.filter((_, i) => s.note[i]).map((b) => b[0]); mem.undo(0, m.old); m.binds.forEach(([a], i) => { if (a < m.old && !C.isUnbound(mem, a)) s.bad.push(a); if (a >= m.old && s.note[i]) s.extra.push(a); }); }
    const n = s.back ? m.old : m.n, bound = new Set(m.binds.map((b) => b[0])), g = memMap(mem, { y: 46, n, free: m.n - n, cls: (i) => s.back && s.bad.includes(i) ? 'f-sel acc' : !s.back && bound.has(i) ? 'f-fill2 ink' : '' }), [lx, ly] = g.at(m.old); let o = V.label(28, 20, s.back ? 'after going back' : 'memory now; bound variables are shaded') + g.svg() + V.line(lx, ly - 14, lx, ly + CH6 + 8, 'acc', { sw: 2.4 }) + V.text(lx + 4, ly + CH6 + 16, `choice point: top was ${m.old}`, 'acc', { size: 10.5 });
    if (s.back) for (const a of s.bad) { const c = mem.cells[a]; if (C.isAddress(c) && addr(c) >= m.old) o += g.arrow(a, addr(c)); }
    const y = g.bottom + 42; o += V.label(28, y, 'bindings, in order') + V.label(330, y, 'note on the trail?'); m.binds.forEach(([a, ...c], i) => { const yy = y + 22 + i * 24; o += V.code(28, yy, `cell ${a}`, 'b', { size: 12 }) + V.text(92, yy, 'got', 'mut', { size: 12 }) + V.code(118, yy, new C.Memory().say(mk(c)), '', { size: 12 }) + V.rect(330, yy - 12, 15, 15, s.note[i] ? 'f-ink ink' : 'f-paper ink', { act: 'note:' + i, name: `note cell ${a}` }) + V.text(354, yy, s.note[i] ? 'yes' : 'no', s.note[i] ? 'b' : 'mut', { size: 12, act: 'note:' + i }); if (s.back) o += V.text(400, yy, s.bad.includes(a) ? 'wrong: it is still bound' : s.extra.includes(a) ? 'not needed: the cell is gone' : 'right', s.bad.includes(a) ? 'acc b' : 'mut', { size: 12 }); });
    return V.svg(y + 22 + m.binds.length * 24, o);
  },
  say: ({ m, s }) => { if (!s.back) return `The choice point's mark is ${m.old}. Going back sets the top to ${m.old} and resets the cells whose addresses are on the trail.`; if (s.bad.length) { const a = s.bad[0], c = mk(m.binds.find((b) => b[0] === a).slice(1)); return `Cell ${a} is older than the choice, and it still holds \`${new C.Memory().say(c)}\`. ${C.isAddress(c) && addr(c) >= m.old ? `That leads to cell ${addr(c)}, which is free now and will soon hold something else.` : 'The next clause would be tried with a value that belongs to the previous one.'}`; } return s.extra.length ? `The memory is right again. ${many(s.extra.length, 'note')} did nothing useful: ${s.extra.length === 1 ? 'the cell was' : 'the cells were'} cut off together with the top of the heap.` : 'The memory is exactly as it was when the choice was made, with the fewest possible notes.'; },
  actions: [{ act: 'back', label: 'Go back to the choice point' }, { act: 'again', label: 'Before going back' }],
  act(a, { s }) { if (a === 'back') s.back = true; else if (a === 'again') s.back = false; else { const i = +a.slice(5); s.note[i] = !s.note[i]; s.back = false; } },
});

const RUNS6 = {
  'choose clothes': { p: 'shirt(red).\nshirt(blue).\ntrousers(blue).\ntrousers(black).\nfits(red, black).\nfits(blue, black).\noutfit(S,T) :- shirt(S), trousers(T), fits(S,T).', q: 'outfit(S,T)' },
  'paths, no cycle': { p: 'edge(a,b).\nedge(a,c).\nedge(b,d).\nedge(c,d).\npath(X,Y) :- edge(X,Y).\npath(X,Y) :- edge(X,Z), path(Z,Y).', q: 'path(a,Q)' },
  'join two lists': { p: APPEND6, q: 'append([1, 2, 3], [4], Z)' }, 'split a list': { p: APPEND6, q: 'append(X, Y, [1, 2])' },
};
Book.sketch('06/heap', {
  title: 'The machine and its heap', kind: 'stepper', about: 'Each box is a cell. Thick frames are the query and the copies of clauses, red lines the heap marks of choice points.',
  params: { program: { value: 'choose clothes', options: Object.keys(RUNS6) } },
  setup: ({ program }) => { const t = C.trace(RUNS6[program].p, RUNS6[program].q, { max: 60, answers: 9 }); return { ...t, size: Math.max(...t.frames.map((f) => f.top)) }; }, init: () => ({ pick: null }), steps: (m) => m.frames.length - 1, k0: 3,
  draw({ m, k, s, w = 680 }) {                                         // the playground asks for a narrower drawing, with the details above the heap
    const f = m.frames[k], tight = w < 680, S = 16.5, per = Math.floor((w - 48) / S), x0 = 24, y0 = tight ? 172 : 44, col = (x) => x0 + (x - x0) * (w - 24) / 656, rows = Math.ceil((m.size + 1) / per), at = (i) => [x0 + (i % per) * S, y0 + Math.floor(i / per) * 40], mem = new C.Memory(); mem.cells = f.cells; mem.top = f.top; mem.names = f.names; const was = m.frames[k - 1]?.top ?? 0, pick = s.pick !== null && s.pick < f.top ? s.pick : null;
    let o = V.label(24, y0 - 26, 'the heap') + V.text(w - 28, y0 - 26, `top = ${f.top}`, 'b', { a: 'end', size: 13 }); for (let i = 0; i < m.size; i++) { const [x, y] = at(i), on = i < f.top; o += V.rect(x, y, S, S, on ? i >= was || (f.base !== undefined && i >= f.base) ? 'f-sel hair' : 'f-fill2 hair' : 'f-paper hair', { act: on ? 'pick:' + i : undefined, name: `cell ${i}` }); }
    for (const b of f.blocks) { const n = Math.min(b.n, f.top - b.a); let a = b.a; while (a < b.a + n) { const e = Math.min(b.a + n, (Math.floor(a / per) + 1) * per), [x, y] = at(a); o += V.rect(x, y, (e - a) * S, S, 'ink', { sw: 1.4 }); if (a === b.a) o += V.text(x + 2, y + S + 11, V.cut((e - a) * S < 46 ? b.label.replace('clause ', 'cl. ') : b.label, Math.max(5, Math.floor((e - a) * S / 5.6))), 'mut', { size: 10 }); a = e; } }
    f.choices.forEach((c) => { const [x, y] = at(c.top); o += V.line(x, y - 11, x, y + S + 4, 'acc', { sw: 2.4 }) + V.text(x + 3, y - 4, c.top, 'acc', { size: 10 }); }); if (pick !== null) { const [x, y] = at(pick); o += V.rect(x, y, S, S, 'acc', { sw: 2.2 }); }
    let y = tight ? 8 : y0 + rows * 40 + 8; const cx = col(262), tx = col(530); if (!tight) o += V.line(16, y - 8, 664, y - 8, 'hair'); o += V.label(24, y + 8, 'goals') + V.label(cx, y + 8, tight ? 'choice points' : 'choice points, newest first') + V.label(tx, y + 8, 'trail'); if (!f.goals.length) o += V.text(24, y + 28, f.event === 'end' ? 'none' : 'empty: an answer', 'acc b', { size: 12 }); f.goals.slice(0, 4).forEach((g, i) => { o += V.code(24, y + 28 + i * 17, V.cut(g, Math.floor((cx - 30) / 6.7)), i ? 'mut' : 'b', { size: 11 }); });
    if (!f.choices.length) o += V.text(cx, y + 28, 'none', 'mut', { size: 11.5 }); f.choices.slice().reverse().slice(0, 4).forEach((c, i) => { o += V.text(cx, y + 28 + i * 17, `${tight ? '' : 'next '}clause ${c.from + 1}, trail ${c.trail}, heap ${c.top}`, i ? 'mut' : 'b', { size: 11.5 }); });
    if (!f.trail.length) o += V.text(tx, y + 28, 'empty', 'mut', { size: 11.5 }); f.trail.slice(-4).reverse().forEach((a, i) => { o += V.text(tx, y + 28 + i * 17, `cell ${a}: ${mem.names.get(a) ?? ''}`, i ? 'mut' : 'b', { size: 11.5 }); });
    y += 104; o += V.line(16, y - 10, w - 16, y - 10, 'hair') + V.label(24, y + 7, pick === null ? 'select a cell to read it' : `cell ${pick}`); if (pick !== null) { const c = f.cells[pick]; o += V.code(110, y + 8, mem.say(c), 'b', { size: 12 }) + V.code(230, y + 8, V.cut(tag(c) === C.FUN ? 'a functor cell' : C.isUnbound(mem, pick) ? `the unbound variable ${mem.show(c)}` : `stands for ${mem.show(c)}`, tight ? 34 : 56), 'mut', { size: 11.5 }); } return V.svg(tight ? y0 + rows * 40 : y + 20, o, w);
  },
  say: ({ m, k }) => m.frames[k].text, act(a, { s }) { s.pick = +a.slice(5); },
});

const NREV6 = APPEND6 + 'reverse([], []).\nreverse([H|T], R) :- reverse(T, S), append(S, [H], R).\n';
const LOADS = { 'join two lists': { p: APPEND6, q: (n) => `append(${seq(n)}, [x], Z)`, unit: 'items in the first list' }, 'split a list': { p: APPEND6, q: (n) => `append(X, Y, ${seq(n)})`, unit: 'items in the list' }, 'reverse a list': { p: NREV6, q: (n) => `reverse(${seq(n)}, R)`, unit: 'items in the list' } };
const loads = new Map(), loadAt = (w, n) => { const key = w + n, o = { answers: w === 'split a list' ? n + 1 : 1, limit: 1 << 20 }; if (!loads.has(key)) loads.set(key, { n, a: C.countObjects(LOADS[w].p, LOADS[w].q(n), o), b: C.countCells(LOADS[w].p, LOADS[w].q(n), o) }); return loads.get(key); };     // up to the last answer
Book.sketch('06/race', {
  title: 'Before and after', kind: 'race', about: 'The same program, query and search, first with the objects of Chapter 3, then with cells, up to the last answer.',
  params: { program: { value: 'reverse a list', options: Object.keys(LOADS) }, n: { value: 12, min: 2, max: 20, step: 1, label: 'n, items in the list' } }, setup: ({ program }) => ({ rows: Array.from({ length: 10 }, (_, i) => loadAt(program, 2 + 2 * i)), w: program }),
  draw({ m, p }) {
    const r = loadAt(m.w, p.n), max = m.rows.at(-1).a.total, fmt = (v) => v.toLocaleString('en-US'), bar = (y, t, v, cls) => V.text(28, y, t, '', { size: 12 }) + V.rect(28, y + 6, Math.max(1.5, v / Math.max(r.a.total, r.b.written) * 330), 13, cls) + V.text(36 + Math.max(1.5, v / Math.max(r.a.total, r.b.written) * 330), y + 17, fmt(v), 'b', { size: 12 });
    const ticks = [0, .5, 1].map((q) => Math.round(max * q / 10 ** Math.floor(Math.log10(max / 2))) * 10 ** Math.floor(Math.log10(max / 2))).filter((t, i, a) => t <= max && a.indexOf(t) === i);
    return V.svg(232, V.text(28, 22, `${fmt(r.a.attempts)} head attempts, ${many(r.a.answers, 'answer')}`, 'b', { size: 13 }) + V.label(28, 46, 'objects allocated') + bar(64, 'Chapter 3', r.a.total, 'f-ink') + bar(100, 'on cells: only choice points', r.b.choices, 'f-acc') + V.label(28, 146, 'cells of the array') + bar(164, 'written', r.b.written, 'f-mut') + bar(200, 'most in use at one time', r.b.peak, 'f-mut')
      + V.plot({ x: 470, y: 46, w: 120, h: 140, xmin: 2, xmax: 20, ymin: 0, ymax: max, xticks: [2, 10, 20], yticks: ticks, xlab: 'n', ylab: 'objects', mark: p.n, series: [{ name: 'Chapter 3', pts: m.rows.map((q) => [q.n, q.a.total]), cls: 'ink' }, { name: 'cells', pts: m.rows.map((q) => [q.n, q.b.choices]), cls: 'acc' }] }));
  },
  say: ({ m, p }) => { const r = loadAt(m.w, p.n), per = (r.a.total / r.a.attempts).toFixed(1); return `For each head attempt, Chapter 3 allocates ${per} objects here. The cell version writes ${(r.b.written / r.b.attempts).toFixed(1)} cells into an array that exists already.`; },
});

const LETTERS = (w) => `letters([], []).\nletters([N|Ns], [L|Ls]) :- letter(N, L), letters(Ns, Ls).\nletter(N, letter(to(N), [${['your', 'account', 'is', 'open', 'please', 'read', 'the', 'rules', 'and', 'sign', 'them', 'soon'].slice(0, w).join(', ')}])).\n`;
const COPY = { 'join two lists': (n) => [APPEND6, `append(${seq(n)}, [x], Z)`], 'write letters': (n, w) => [LETTERS(w), `letters(${seq(n)}, Z)`] };
const kept = new Map(), keptAt = (k, n, w) => { const key = [k, n, k === 'join two lists' ? 0 : w].join(); if (!kept.has(key)) kept.set(key, C.copyOrShare(...COPY[k](n, w))); return kept.get(key); };
Book.sketch('06/copy-or-share', {
  title: 'Copy the term, or share it?', kind: 'comparison', paper: { counts: true }, about: 'What do the two ways of binding leave in memory when the answer has been found?',
  params: { program: { value: 'join two lists', options: Object.keys(COPY) }, n: { value: 10, min: 1, max: 20, step: 1, label: 'n, items in the list' }, words: { value: 5, min: 0, max: 12, step: 1, label: 'words in each letter' }, counts: { value: false, label: 'show the counts' } },
  setup: ({ program, n, words }) => ({ r: keptAt(program, n, words), rows: [1, 5, 10, 15, 20].map((q) => ({ q, r: keptAt(program, q, words) })), src: COPY[program](n, words) }),
  draw({ m, p }) {
    const lines = m.src[0].trim().split('\n').flatMap((l) => l.length > 88 ? [l.slice(0, l.lastIndexOf(' ', 86)), '    ' + l.slice(l.lastIndexOf(' ', 86) + 1)] : [l]); let o = lines.map((l, i) => V.code(24 + (l.startsWith('    ') ? 28 : 0), 20 + i * 16, l.trim(), '', { size: 11 })).join('') + V.code(24, 26 + lines.length * 16, V.cut(`?- ${m.src[1]}.`, 84), 'b', { size: 11 }); const y = 26 + 4 * 16 + 22, H = y + 186; o += V.line(16, y - 6, 664, y - 6, 'hair');
    if (!p.counts) return V.svg(H, o + V.text(24, y + 26, 'For one item of the list:', 'b', { size: 13 }) + V.text(24, y + 50, 'Which compound terms of the clauses does a variable of the goal get bound to, and how many cells are they?', '', { size: 12 }) + V.text(24, y + 70, 'How many variables do the clauses have that are used for it?', '', { size: 12 }) + V.text(24, y + 98, 'Then show the counts.', 'mut', { size: 12 }));
    const c = m.r.copying.used, s = m.r.sharing.used, top = Math.max(c, s, 1), last = m.rows.at(-1).r, max = Math.max(last.copying.used, last.sharing.used), bar = (yy, t, v, cls, note) => V.text(24, yy, t, 'b', { size: 12.5 }) + V.rect(24, yy + 7, Math.max(1.5, v / top * 330), 14, cls) + V.text(32 + v / top * 330, yy + 19, v, 'b', { size: 12.5 }) + V.text(24, yy + 36, note, 'mut', { size: 11 });
    return V.svg(H, o + bar(y + 22, 'copying', c, 'f-ink', 'cells of compound terms, written when a variable is bound to them') + bar(y + 86, 'sharing', s, 'f-acc', 'two cells for every variable of every clause used') + V.plot({ x: 480, y: y + 24, w: 110, h: 112, xmin: 1, xmax: 20, ymin: 0, ymax: max, xticks: [1, 10, 20], yticks: [Math.round(max / 20) * 10, max].filter((t) => t), xlab: 'n', ylab: 'cells left', mark: undefined, series: [{ name: 'copying', pts: m.rows.map((r) => [r.q, r.r.copying.used]), cls: 'ink' }, { name: 'sharing', pts: m.rows.map((r) => [r.q, r.r.sharing.used]), cls: 'acc' }] }));
  },
  say: ({ m, p }) => { if (!p.counts) return 'Work out both numbers for one item before you look.'; const c = m.r.copying.used, s = m.r.sharing.used; return `Copying leaves ${c} cells, sharing ${s}. ${p.program === 'join two lists' ? 'Each item needs one pair in the result, which is two cells, but the clause has four variables.' : c === s ? 'Here the two cost the same.' : c > s ? 'Each letter is a large term with a single variable in it. Copying writes the same words again for every letter, sharing refers to the one text in the clause.' : 'With so few words a letter is smaller than the slots for the variables.'}`; },
});
