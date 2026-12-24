// Chapter 5's interactives: tokens, priorities, the parser, the minus sign, operators, the writer, the standard order, errors and conformance.
// The engine is Prolog (lib/05.js).
const langSource = (v) => v.name;
const langQ = (t, o = {}) => Prolog.writeq(t, { ...o, name: langSource });
const langC = (t) => Prolog.canonical(t, { name: langSource });
// The tree of a term, centred in a box of the drawing.
const langTree = (t, x, y, w, gapY = 40) => { const at = (dx) => V.termTree(t, L, { x: dx, y, gapY, gapX: 8, pairs: false }), a = at(0); return at(x + Math.max(0, (w - a.width) / 2)).svg; };
const langDepth = (t) => { t = L.deref(t); return t.type === 'cmp' ? 1 + Math.max(...t.args.map(langDepth)) : 0; };

/* ------------------------------------------------------------------ 5.1 */
const LangKind = { name: 'name', var: 'variable', number: 'number', string: 'quoted text', end: 'full stop' };
Book.sketch('05/tokens', {
  title: 'Where does one token end?', kind: 'explorer', about: 'Boxes that touch have nothing between them in the text. A gap is white space or a comment.',
  params: { text: { value: 'X=-1, f(b), g (c), 5-2.', text: true, label: 'your text' } },
  setup: ({ text }) => { if (text.length > 120) throw new Error('That is too long for the drawing: at most 120 characters.'); return { t: Prolog.tokenize(text).slice(0, -1) }; },
  draw({ m }) {
    let o = '', x = 20, y = 24, last = 0; const ops = new Prolog.Operators();
    m.t.forEach((t, i) => {
      const w = Math.max(24, V.cw(t.text, 14) + 14), gap = i === 0 ? 0 : t.pos > last ? 22 : 0; if (x + gap + w > 660) { x = 20; y += 62; } else x += gap; last = t.pos + t.text.length;
      const odd = t.kind === 'name' && /^[^\w'!;]{2,}$/.test(t.text) && !ops.prefix.has(t.text) && !ops.others.has(t.text), mark = t.text === t.kind;
      o += V.rect(x, y - 14, w, 26, `${mark ? 'f-paper hair' : t.kind === 'name' ? 'f-paper ink' : 'f-fill ink'}${odd ? ' acc' : ''}`, { sw: odd ? 2 : 1 }) + V.code(x + w / 2, y + 4, t.text, t.kind === 'name' ? 'b' : '', { a: 'middle', size: 14 });
      if (t.open && t.kind === 'name') o += V.line(x + w, y - 14, x + w, y + 12, 'acc', { sw: 3 });
      x += w; });
    const n = (k) => m.t.filter((t) => k(t)).length, row = (i, s, c) => V.text(20 + i * 128, y + 48, s, 'mut', { size: 11 }) + V.text(20 + i * 128, y + 66, c, 'b', { size: 14 });
    o += V.line(20, y + 28, 660, y + 28, 'hair') + ['name', 'var', 'number', 'string', 'end'].map((k, i) => row(i, LangKind[k] + (k === 'end' || k === 'string' ? '' : 's'), n((t) => t.kind === k))).join('');
    return V.svg(Math.max(118, y + 80), o);
  },
  say: ({ m }) => { const ops = new Prolog.Operators(), odd = m.t.find((t) => t.kind === 'name' && /^[^\w'!;]{2,}$/.test(t.text) && !ops.prefix.has(t.text) && !ops.others.has(t.text)), f = m.t.filter((t) => t.open && t.kind === 'name' && /^[a-z']/.test(t.text)); return `${m.t.length} tokens. ${odd ? `The signs \`${odd.text}\` stand side by side, so they are one name, and no operator has that name. ` : ''}${f.length ? `The thick red line marks a name with a bracket directly behind it: ${f.slice(0, 3).map((t) => `\`${t.text}(\``).join(', ')}.` : ''}`; },
});

/* ------------------------------------------------------------------ 5.2 */
const LangTexts = ['2 ^ 3 ^ 4 * 5', '1 - 2 - 3', 'a :- b, c', '- a + b', 'X = - a ^ 2 * b', '\\+ p, q ; r', 'a = b = c'];
// The tokens as a row of operands and operators. An operator with nothing to join on its left is a prefix operator.
const langRow = (text) => { const ops = new Prolog.Operators(), t = Prolog.tokenize(text).slice(0, -1), out = []; let open = true; for (let i = 0; i < t.length; i++) { let k = t[i]; if (open && k.text === '-' && t[i + 1] && t[i + 1].kind === 'number') { i++; k = { kind: 'number', text: '-' + t[i].text }; } if (!['name', 'var', 'number', ','].includes(k.kind)) throw new Error('Only names, variables, numbers and operators, please: no brackets here.'); const pre = ops.prefix.get(k.text), other = ops.others.get(k.text); if (open && pre) out.push({ op: pre }); else if (!open && other) { out.push({ op: other }); open = true; } else if (open) { out.push({ s: k.text, p: 0, t: k.kind === 'number' ? L.con(+k.text) : k.kind === 'var' ? L.mkvar(k.text) : L.con(k.text) }); open = false; } else throw new Error(`An operator is missing before ${k.text}.`); } if (open) throw new Error('The text ends with an operator.'); if (out.length > 11) throw new Error('That is too long for the drawing: at most 11 tokens.'); return out; };
const langTry = (row, i) => { const { op } = row[i], a = op.left === undefined ? null : row[i - 1], b = row[i + 1]; if ((op.left !== undefined && !a) || !b || (a && a.op) || b.op) return { why: `One side of \`${op.name}\` is an operator that has not been joined yet.` }; if (a && a.p > op.left) return { why: `The left side of \`${op.name}\` may have at most ${op.left}, and \`${a.s}\` has ${a.p}.` }; if (b.p > op.right) return { why: `The right side of \`${op.name}\` may have at most ${op.right}, and \`${b.s}\` has ${b.p}.` }; const w = (q) => q.t.type === 'cmp' ? `(${q.s})` : q.s, s = a ? `${w(a)} ${op.name} ${w(b)}` : `${op.name} ${w(b)}`, joined = { s, p: op.priority, t: L.cmp(op.name, ...(a ? [a.t] : []), b.t) }; return { row: [...row.slice(0, a ? i - 1 : i), joined, ...row.slice(i + 2)] }; };
const langJoins = (row) => row.flatMap((q, i) => q.op && langTry(row, i).row ? [i] : []);
const langSolve = (row) => { if (row.length === 1) return []; for (const i of langJoins(row)) { const r = langSolve(langTry(row, i).row); if (r) return [i, ...r]; } return null; };
Book.sketch('05/join', {
  title: 'Join the operators in the right order', kind: 'builder', about: 'Select an operator to join it with its neighbours into one term. Under an operator: the priorities it allows to its left and right, and its own. Under a term: its priority.',
  params: { text: { value: LangTexts[0], options: LangTexts }, own: { value: '', text: true, label: 'your own text (optional)' } },
  setup: ({ text, own }) => ({ row: langRow(own.trim() || text) }), init: (m) => ({ past: [m.row], msg: '' }),
  draw({ s }) {
    const row = s.past[s.past.length - 1], size = 14, W = row.map((q) => Math.max(q.op ? 62 : 30, V.cw(q.op ? q.op.name : q.s, size) + 16)), total = W.reduce((a, b) => a + b, 0) + 6 * (row.length - 1), k = Math.min(1, 640 / total); let x = 20, o = '';
    row.forEach((q, i) => { const w = W[i] * k, cx = x + w / 2; if (q.op) { const a = 'join:' + i; o += V.rect(x, 24, w, 28, 'f-paper acc', { act: a, name: `join ${q.op.name}`, sw: 1.8 }) + V.code(cx, 43, q.op.name, 'acc b', { a: 'middle', size, act: a }) + (q.op.left === undefined ? '' : V.text(cx - 5, 70, `≤ ${q.op.left}`, 'mut', { a: 'end', size: 10 })) + V.text(cx + 5, 70, `≤ ${q.op.right}`, 'mut', { size: 10 }) + V.text(cx, 88, q.op.priority, 'b', { a: 'middle', size: 11 }); } else o += V.rect(x, 24, w, 28, q.p ? 'f-fill ink' : 'f-paper ink') + V.code(cx, 43, q.s, '', { a: 'middle', size: size * Math.min(1, k * 1.02) }) + V.text(cx, 88, q.p, '', { a: 'middle', size: 11 }); x += w + 6 * k; });
    const done = row.length === 1; o += V.line(20, 104, 660, 104, 'hair') + V.label(20, 122, done ? 'the term' : 'joined so far'); const trees = row.filter((q) => q.t && q.t.type === 'cmp'); let tx = 130; trees.forEach((q) => { const t = V.termTree(q.t, L, { x: tx, y: 134, gapY: 34, gapX: 6, pairs: false }); o += t.svg; tx += t.width + 26; });
    if (!trees.length) o += V.text(130, 122, 'nothing yet', 'mut'); return V.svg(290, o);
  },
  say: ({ s }) => { const row = s.past[s.past.length - 1]; if (row.length === 1) return `One term with priority ${row[0].p} is left: \`${langC(row[0].t)}\`.`; if (s.msg) return s.msg; if (!langJoins(row).length) return 'No operator can be joined any more: on one side of each there is a priority that is too high. Go back and try another order.'; return 'Which operator can be joined first, so that all the others can still be joined afterwards?'; },
  actions: [{ act: 'back', label: 'Go back' }, { act: 'help', label: 'Show the next join' }, { act: 'reset', label: 'Start over' }],
  act(a, { s }) { const row = s.past[s.past.length - 1]; s.msg = ''; if (a === 'back') { if (s.past.length > 1) s.past.pop(); } else if (a === 'reset') s.past.length = 1; else if (a === 'help') { if (row.length === 1) return; const w = langSolve(row); if (!w) { s.msg = s.past.length > 1 && langSolve(s.past[0]) ? 'From here no order works. Go back.' : 'No order works for this text. It is not a term.'; return; } s.past.push(langTry(row, w[0]).row); s.msg = `Joined \`${row[w[0]].op.name}\`: its neighbours have low enough priorities, and the result fits what remains.`; } else if (a.startsWith('join:')) { const r = langTry(row, +a.slice(5)); if (r.row) s.past.push(r.row); else s.msg = r.why; } },
});

/* ------------------------------------------------------------------ 5.4 */
Book.sketch('05/parse', {
  title: 'The parser, call by call', kind: 'stepper', about: 'The next token has a red border, and shaded tokens have been read. Below are the calls of expr that are open, the first call on top.',
  params: { text: { value: 'X = a - b * c - d', text: true, label: 'a term of your own' } },
  setup: ({ text }) => { if (text.length > 60) throw new Error('That is too long for the drawing: at most 60 characters.'); const m = Prolog.traceParse(text); if (m.frames.length > 90 || Math.max(...m.frames.map((f) => f.calls.length)) > 8) throw new Error('That term is too large for the drawing.'); return m; },
  steps: (m) => m.frames.length - 1, k0: 6,
  draw({ m, k }) {
    const f = m.frames[k], size = 13, W = m.tokens.map((t) => Math.max(22, V.cw(t.text, size) + 10)), sum = W.reduce((a, b) => a + b, 0) + 5 * W.length, q = Math.min(1, 600 / sum); let x = 20, o = '';
    m.tokens.forEach((t, i) => { const w = W[i] * q, hot = i === f.at; o += V.rect(x, 16, w, 24, `${i < f.at ? 'f-fill2 hair' : 'f-paper'} ${hot ? 'acc' : 'ink'}`, { sw: hot ? 2.2 : 1 }) + V.code(x + w / 2, 33, t.text, i < f.at ? 'mut' : hot ? 'acc b' : '', { a: 'middle', size: size * q }); x += w + 5 * q; }); if (f.at >= m.tokens.length) o += V.text(x + 4, 32, 'the end', 'acc b', { size: 12 });
    o += V.label(20, 66, 'open calls') + V.label(140, 66, 'read so far') + V.label(400, 66, 'its priority') + V.label(500, 66, 'reading the right side of');
    f.calls.forEach((c, i) => { const y = 88 + i * 24, top = i === f.calls.length - 1; if (top) o += V.rect(16, y - 15, 648, 22, 'f-sel'); o += V.code(20 + i * 8, y, `expr(${c.max})`, top ? 'b' : '', { size: 12 }) + V.code(140, y, c.term === undefined ? '…' : V.cut(c.term, 34), top ? 'b' : '', { size: 12 }) + V.text(430, y, c.priority ?? '', '', { a: 'end', size: 12 }) + V.code(500, y, c.op && !(top && f.event !== 'operator') ? c.op.name : '', 'acc b', { size: 13 }); });
    return V.svg(88 + Math.max(...m.frames.map((g) => g.calls.length)) * 24, o);
  },
  say: ({ m, k }) => { const f = m.frames[k], next = f.at < m.tokens.length ? `\`${m.tokens[f.at].text}\`` : 'the end of the text'; if (f.event === 'call') return `A new call: it reads the longest term from ${next} on with a priority of at most ${f.max}.`; if (f.event === 'operator') return `\`${f.term}\` has priority ${f.priority}. The next token, ${next}, is an operator that this call may use, and it accepts \`${f.term}\` as its left side.`; if (f.event === 'error') return `A syntax error: ${m.error}.`; return `This call returns \`${f.term}\`, with priority ${f.priority}. The reason to stop: ${f.why}.`; },
});

/* ------------------------------------------------------------------ 5.3, the sign */
const LangMinus = ['3 -1', '- (4)', '-(X, 1)', '- 7 * a', '- b * a', 'a - (1)', '- -1', '-(-(1))', '- a - 1', '-(a, b) - c', '- 5'];
const langForm = (t) => { t = L.deref(t); return t.type === 'con' && typeof t.value === 'number' ? 'number' : t.type === 'cmp' && t.name === '-' ? (t.args.length === 1 ? 'one' : 'two') : 'other'; };
const LangForms = { number: 'a number', one: 'a compound term with the functor -/1', two: 'a compound term with the functor -/2', other: 'a compound term with another functor' };
Book.sketch('05/minus', {
  title: 'What does this minus sign do?', kind: 'drill', paper: { answer: 'shown' }, about: 'Decide what the whole text stands for, then see the tree.',
  params: { text: { value: LangMinus[0], options: LangMinus }, own: { value: '', text: true, label: 'your own text (optional)' }, space: { value: 'a number', options: ['a number', 'a term -(1)'], label: '- 1 is read as' }, answer: { value: 'hidden', options: ['hidden', 'shown'] } },
  setup: ({ text, own, space }) => { const s = own.trim() || text, t = Prolog.parse(s, { flags: { ...Prolog.FLAGS, spaced_minus: space === 'a term -(1)' ? 'compound' : 'number' } }); if (langDepth(t) > 4) throw new Error('That term is too deep for the drawing.'); return { s, t, form: langForm(t) }; },
  init: () => ({ guess: null }),
  draw({ m, p, s }) { const open = s.guess !== null || p.answer === 'shown'; return V.svg(190, V.code(40, 48, m.s, 'b', { size: 24 }) + V.label(40, 84, open ? 'it stands for' : 'it stands for …') + (open ? V.text(40, 104, LangForms[m.form], 'acc b', { size: 13 }) + V.label(40, 136, 'canonical') + V.code(40, 155, langC(m.t), '', { size: 13 }) + V.line(370, 20, 370, 172, 'hair') + langTree(m.t, 390, 44, 260) : V.text(500, 100, '?', 'mut', { a: 'middle', size: 30 }))); },
  say: ({ m, s, p }) => { if (s.guess === null && p.answer === 'hidden') return 'Is there a complete term to the left of the minus sign? What comes directly after it?'; const why = m.form === 'number' ? 'A term begins with the sign, and a number follows, so the sign belongs to the number.' : m.form === 'two' ? (/^-\(.*\)$/.test(m.s) ? 'The bracket follows the sign directly, so this is a name with two arguments in brackets.' : /^-/.test(m.s) ? 'The second sign is on top: there is a complete term to its left, so it joins two terms.' : 'There is a complete term to the left of the sign, so the sign joins two terms.') : m.form === 'one' ? (/^-\(/.test(m.s) ? 'The bracket follows the sign directly, so this is a name with one argument in brackets.' : 'A term begins with the sign, and what follows directly is neither a bracket nor a number that the sign could belong to. So it is the operator in front of one argument.') : /^-/.test(m.s) ? 'Another operator is on top, and the sign belongs to its left side.' : 'The functor on top is another one.'; return `${s.guess === null ? '' : s.guess === m.form ? 'Right. ' : 'No. '}${why}`; },
  actions: [{ act: 'number', label: 'A number' }, { act: 'one', label: 'Functor -/1' }, { act: 'two', label: 'Functor -/2' }, { act: 'other', label: 'Another functor' }],
  act(a, { s }) { s.guess = a; },
});

/* ------------------------------------------------------------------ 5.5 */
const LangLevels = {
  'who likes what': { text: 'tom likes wine and bread', ops: ['likes', 'and'], goal: 'likes(tom, and(wine, bread))' },
  'or, and': { text: 'a or b and c or d', ops: ['or', 'and'], goal: 'or(or(a, and(b, c)), d)' },
  'then, else': { text: 'a then b else c then d', ops: ['then', 'else'], goal: 'then(a, then(else(b, c), d))' },
  'not once': { text: 'not a and b', ops: ['not', 'and'], goal: 'and(not(a), b)' },
  'not twice': { text: 'not not a and b', ops: ['not', 'and'], goal: 'not(not(and(a, b)))' },
};
const langTypes = ['xfx', 'xfy', 'yfx', 'fx', 'fy'];
const langLevel = (level, a, b) => { const l = LangLevels[level], ops = new Prolog.Operators(), out = { l, goal: Prolog.parse(l.goal) }; ops.add(a[0], a[1], l.ops[0]); ops.add(b[0], b[1], l.ops[1]); try { out.t = Prolog.parse(l.text, { ops }); out.won = L.variant(out.t, out.goal); } catch (e) { if (!(e instanceof Control.Ball)) throw e; out.error = e.message; } return out; };
Book.sketch('05/ops', {
  title: 'Declare the operators', kind: 'puzzle', about: 'Choose priority and type of the two operators so that the text is read as the tree on the left.',
  params: { level: { value: 'who likes what', options: Object.keys(LangLevels) }, p1: { value: 500, min: 100, max: 900, step: 100, label: 'priority of the first operator' }, t1: { value: 'xfx', options: langTypes, label: 'its type' }, p2: { value: 500, min: 100, max: 900, step: 100, label: 'priority of the second operator' }, t2: { value: 'xfx', options: langTypes, label: 'its type' } },
  setup: ({ level, p1, t1, p2, t2 }) => langLevel(level, [p1, t1], [p2, t2]),
  draw({ m, p }) {
    const [a, b] = m.l.ops; let o = V.code(20, 26, `:- op(${p.p1}, ${p.t1}, ${a}).`, '', { size: 12.5 }) + V.code(250, 26, `:- op(${p.p2}, ${p.t2}, ${b}).`, '', { size: 12.5 }) + V.code(20, 54, m.l.text, 'b', { size: 15 }) + V.line(20, 68, 660, 68, 'hair') + V.label(20, 88, 'wanted') + V.label(360, 88, 'what the parser reads', m.won ? 'mut' : 'acc') + V.line(340, 76, 340, 262, 'hair');
    o += langTree(m.goal, 20, 112, 300, 44) + (m.t ? langTree(m.t, 360, 112, 300, 44) : V.text(360, 118, 'a syntax error:', 'acc b', { size: 12 }) + V.wrap(m.error, 44).map((s, i) => V.text(360, 138 + i * 17, s, '', { size: 12 })).join('')); return V.svg(270, o);
  },
  say: ({ m }) => m.won ? 'Solved: both trees are the same. Is there another choice that also works?' : m.t ? 'The text can be read, but as another term.' : 'With these declarations the text is not a term.',
});

/* ------------------------------------------------------------------ 5.6 */
const LangLoose = {
  'nothing: the complete writer': Prolog.Writer,
  'brackets for priorities': class extends Prolog.Writer { brackets(s) { return s; } prefixed(n, s) { return n === '-' && /^\d/.test(s) || s[0] === '(' ? super.prefixed.call(new Prolog.Writer({ ops: this.ops }), n, s) : super.prefixed(n, s); } },
  'spaces between tokens': class extends Prolog.Writer { join(a, b) { return a + b; } },
  'quotes around names': class extends Prolog.Writer { name(s) { return s; } },
  'the care with prefix operators': class extends Prolog.Writer { prefixed(n, s) { return this.join(n, s); } },
};
const LangTerms = ['1 - (2 - 3)', '(1 - 2) - 3', '1 - (-1)', "f('Hello')", '-(1)', '-((a, b))', 'X is 7 mod 2', '\\+ (p, q)'];
Book.sketch('05/safeguards', {
  title: 'Leave out one safeguard', kind: 'comparison', paper: { checked: true }, about: 'A writer without one of its four safeguards writes eight terms. Which ones will not come back unchanged when the text is read again?',
  params: { without: { value: 'brackets for priorities', options: Object.keys(LangLoose), label: 'left out' }, checked: { value: false, label: 'show the result of reading' } },
  setup: ({ without }) => LangTerms.map((s) => { const t = Prolog.parse(s), text = new LangLoose[without]({ ops: new Prolog.Operators(), name: langSource }).term(t); let back; try { back = Prolog.parse(text); } catch (e) { if (!(e instanceof Control.Ball)) throw e; } return { t, text, back: back ? langC(back) : 'a syntax error', ok: !!back && L.variant(t, back) }; }),
  init: () => ({ pick: [], done: false }),
  draw({ m, s, p }) {
    const open = s.done || p.checked; let o = V.label(48, 20, 'the term') + V.label(250, 20, 'as written') + V.label(400, 20, 'read again as');
    m.forEach((r, i) => { const y = 44 + i * 25, on = s.pick.includes(i), a = open ? undefined : 'pick:' + i; o += V.line(20, y + 9, 660, y + 9, 'hair') + V.rect(22, y - 11, 14, 14, on ? 'f-sel acc' : 'f-paper ink', { act: a, name: `row ${i + 1}`, sw: on ? 2 : 1 }) + V.code(48, y, langC(r.t), '', { size: 12, act: a }) + V.code(250, y, r.text, 'b', { size: 12.5, act: a }) + (open ? V.code(400, y, V.cut(r.back, 30), r.ok ? 'mut' : 'acc b', { size: 12 }) + V.text(660, y, r.ok ? 'the same' : 'changed', r.ok ? 'mut' : 'acc b', { a: 'end', size: 11 }) : V.text(400, y, '?', 'mut')); });
    return V.svg(44 + m.length * 25, o);
  },
  say: ({ m, s, p }) => { const bad = m.flatMap((r, i) => r.ok ? [] : [i]), n = bad.length; if (!s.done && !p.checked) return `Marked so far: ${s.pick.length}. Read each text in the middle column as the parser would.`; const right = s.pick.length === n && bad.every((i) => s.pick.includes(i)); return `${n === 0 ? 'All 8 terms come back unchanged.' : `${n} of 8 terms ${n === 1 ? 'does' : 'do'} not come back unchanged.`}${s.done ? (right ? ' You marked exactly these.' : ' Compare them with your marks.') : ''}`; },
  actions: [{ act: 'read', label: 'Read them again' }, { act: 'clear', label: 'Clear the marks' }],
  act(a, { s }) { if (a === 'read') s.done = true; else if (a === 'clear') { s.done = false; s.pick = []; } else { const i = +a.slice(5); s.pick = s.pick.includes(i) ? s.pick.filter((x) => x !== i) : [...s.pick, i]; } },
});

/* ------------------------------------------------------------------ 5.8 */
const LangSets = { 'all kinds': ['f(a)', 'b', '3', 'X', '2.5', 'a', "'Z'", '10'], 'mostly compound': ['f(b)', 'g(a)', 'f(a, a)', 'f(a)', 'z', 'e(c, a)', 'f(3)', '[a]'], 'numbers': ['2', '1', '2.0', '1.5', '0', '3.5', '-1', '1.0'] };
const langWhy = (a, b, byValue) => { const ka = Prolog.kindOf(a), kb = Prolog.kindOf(b), an = (k) => (/^[aeiou]/.test(k) ? 'an ' : 'a ') + (k === 'compound' ? 'compound term' : k === 'var' ? 'variable' : k), A = `\`${langQ(a)}\``, B = `\`${langQ(b)}\``; if (byValue && ['integer', 'float'].includes(ka) && ['integer', 'float'].includes(kb)) return ka !== kb && +a.value.toString() === +b.value.toString() ? `${A} and ${B} have the same value, and then the float comes first` : `${A} is the smaller number`; if (ka !== kb) return `${A} is ${an(ka)}, and ${B} is ${an(kb)}`; if (ka === 'integer' || ka === 'float') return `${A} is the smaller ${ka}`; if (ka === 'atom') return `${A} comes before ${B} when the characters are compared by their codes`; if (a.args.length !== b.args.length) return `${A} has ${a.args.length} argument${a.args.length > 1 ? 's' : ''}, and ${B} has ${b.args.length}`; if (a.name !== b.name) return `both have ${a.args.length} argument${a.args.length > 1 ? 's' : ''}, and the name \`${langQ(L.con(a.name))}\` comes before \`${langQ(L.con(b.name))}\``; const i = a.args.findIndex((x, j) => Prolog.compareBy(x, b.args[j], byValue)); return `they first differ in argument ${i + 1}, and there ${langWhy(L.deref(a.args[i]), L.deref(b.args[i]), byValue)}`; };
Book.sketch('05/order', {
  title: 'Put them in standard order', kind: 'builder', about: 'Select the term that comes first, then the next one, and so on.',
  params: { terms: { value: 'mostly compound', options: Object.keys(LangSets) }, numbers: { value: 'kind first', options: ['kind first', 'value first'], label: 'order of numbers' } },
  setup: ({ terms, numbers }) => { const byValue = numbers === 'value first', t = LangSets[terms].map((s) => Prolog.parse(s)); return { t, byValue, sorted: t.map((_, i) => i).sort((a, b) => Prolog.compareBy(t[a], t[b], byValue)) }; },
  init: () => ({ out: [], msg: '' }),
  draw({ m, s }) { let o = V.label(20, 20, 'still to place'), x = 20; m.t.forEach((t, i) => { if (s.out.includes(i)) { x += 80; return; } o += V.rect(x, 30, 72, 28, 'f-paper ink', { act: 'take:' + i, name: langQ(t), sw: 1.4 }) + V.code(x + 36, 49, langQ(t), 'b', { a: 'middle', size: 13, act: 'take:' + i }); x += 80; }); o += V.label(20, 92, 'in order, from the first to the last') + m.t.map((_, j) => V.rect(20 + j * 80, 102, 72, 28, s.out[j] === undefined ? 'f-paper hair' : 'f-fill ink') + (s.out[j] === undefined ? V.text(56 + j * 80, 121, j + 1, 'mut', { a: 'middle' }) : V.code(56 + j * 80, 121, langQ(m.t[s.out[j]]), 'b', { a: 'middle', size: 13 }))).join(''); return V.svg(144, o); },
  say: ({ m, s }) => s.msg || (s.out.length === m.t.length ? 'All in order.' : 'Which of the remaining terms comes before all the others?'),
  actions: [{ act: 'reset', label: 'Start over' }],
  act(a, { m, s }) { if (a === 'reset') { s.out = []; s.msg = ''; return; } const i = +a.slice(5), want = m.sorted[s.out.length]; if (i === want) { s.out.push(i); const next = m.sorted[s.out.length]; s.msg = next === undefined ? 'All in order.' : ''; if (next !== undefined && s.out.length > 0) s.msg = `Right. Next: which of the remaining terms comes first?`; } else s.msg = `Not yet \`${langQ(m.t[i])}\`. Something else comes before it: ${langWhy(m.t[want], m.t[i], m.byValue)}.`; },
});

/* ------------------------------------------------------------------ 5.9 */
// For each predicate a call without a mistake. Putting one argument of the reader's call into it shows what is wrong with that argument alone.
const LangGood = { 'atom_length/2': ['abc', '_'], 'functor/3': ['_', 'f', '2'], 'arg/3': ['1', 'f(a)', '_'], 'compare/3': ['_', 'a', 'b'], 'op/3': ['700', 'xfx', 'near'] };
const LangCalls = ['functor(T, N, -1)', 'atom_length(X, foo)', 'atom_length(f(a), -2)', 'functor(T, f(a), many)', 'arg(0, f(a), X)', 'arg(N, a, X)', 'arg(-1, a, X)', 'compare(less, X, Y)', 'op(2000, xfz, near)', 'op(P, xfx, 3)', 'functor(T, f, -1)'];
const langError = (goal) => { const r = Prolog.run('', goal, { answers: 1, limit: 500 }); if (r.end !== 'error') return { kind: 'none', text: r.answers.length ? `it succeeds: ${r.answers[0]}` : 'it fails' }; const t = Prolog.parse(r.error).args[0], k = t.name ?? t.value; return { kind: k.replace('_error', ''), text: Prolog.writeq(t, { name: Prolog.naming() }) }; };
Book.sketch('05/which-error', {
  title: 'Which error is raised?', kind: 'prediction', paper: { answer: 'shown' }, about: 'Name the error that the system raises for the whole call.',
  params: { goal: { value: LangCalls[0], options: LangCalls }, own: { value: '', text: true, label: 'another call of these five predicates (optional)' }, answer: { value: 'hidden', options: ['hidden', 'shown'] } },
  setup: ({ goal, own }) => { const s = own.trim() || goal, t = Prolog.parse(s), key = L.keyOf(t), good = LangGood[key]; if (!good) throw new Error(`Use one of ${Object.keys(LangGood).join(', ')}.`); const alone = t.args.map((a, i) => langError(`${t.name}(${good.map((g, j) => j === i ? langQ(a) : g).join(', ')})`)); return { s, t, key, alone, all: langError(s) }; },
  init: () => ({ guess: null }),
  draw({ m, s, p }) { const open = s.guess !== null || p.answer === 'shown'; let o = V.code(20, 32, `?- ${m.s}.`, 'b', { size: 16 }) + V.label(20, 64, 'argument') + V.label(220, 64, 'if this argument were the only odd one'); m.t.args.forEach((a, i) => { const y = 88 + i * 22; o += V.code(20, y, langQ(a), '', { size: 13 }) + (open ? V.code(220, y, m.alone[i].kind === 'none' ? 'no error' : m.alone[i].text, m.alone[i].kind === 'none' ? 'mut' : 'b', { size: 12 }) : V.text(220, y, '?', 'mut')); }); o += V.line(20, 162, 660, 162, 'hair') + V.label(20, 184, 'the whole call') + (open ? V.code(220, 185, m.all.text, 'acc b', { size: 13 }) : V.text(220, 185, '?', 'mut')); return V.svg(200, o); },
  say: ({ m, s, p }) => { if (s.guess === null && p.answer === 'hidden') return 'First look for unbound arguments that have to be known. Then look at the types, and last at the values.'; const n = m.alone.filter((a) => a.kind !== 'none').length, v = m.all.kind === 'none' ? 'No argument breaks a rule.' : n > 1 ? `${n} arguments are wrong, and only one error is reported.` : 'One argument is wrong.'; return `${s.guess === null ? '' : s.guess === m.all.kind ? 'Right. ' : 'No. '}${v}`; },
  actions: [{ act: 'instantiation', label: 'Instantiation error' }, { act: 'type', label: 'Type error' }, { act: 'domain', label: 'Domain error' }, { act: 'none', label: 'No error' }],
  act(a, { s }) { s.guess = a; },
});

/* ------------------------------------------------------------------ 5.11 */
const langSwap = (key, f) => class extends Prolog.Machine { constructor(...a) { super(...a); this.builtins = { ...Prolog.BUILTINS, [key]: f }; } };
class LangQuiet extends Prolog.Machine { constructor(...a) { super(...a); this.control = { ...Prolog.CONTROL, '\\+/1': (m, c, [g]) => Prolog.CONTROL['\\+/1'](m, c, [L.cmp('catch', g, L.mkvar('_'), L.con('fail'))]) }; } }
const LangFaults = {
  'a minus sign, a space and a number are read as a term': { flags: { spaced_minus: 'compound' } },
  'numbers are compared by value in the standard order': { flags: { number_order: 'value' } },
  'a goal without clauses fails': { flags: { unknown: 'fail' } },
  'quoted text is read as codes': { flags: { double_quotes: 'codes' } },
  'the infix minus has the type xfy': { prepare: (s) => s.ops.add(500, 'xfy', '-') },
  'types are checked before unbound arguments': { Machine: langSwap('atom_length/2', ([a, n], m) => { Prolog.allow('integer', n); return Prolog.BUILTINS['atom_length/2']([a, n], m); }) },
  'the writer leaves out brackets': { Machine: langSwap('writeq/1', ([t], m) => { m.opts.system.output += new LangLoose['brackets for priorities']({ ops: m.opts.system.ops }).term(t); return true; }) },
  'an error under \\+ counts as failure': { Machine: LangQuiet },
};
const LangRows = ['integer(- 1)', 'X is 7 - 2 - 1', 'writeq(1 - (2 - 3))', 'writeq(1 - 2 - 3)', '2.0 @< 1', '1.0 @< 1', 'X = "ab"', 'atom_length(X, foo)', 'atom_length(ab, foo)', '\\+ no_such', 'no_such(1)', 'X is foo + 1'];
const langTest = (i) => { const f = Object.values(LangFaults)[i], rows = LangRows.map((g) => Prolog.TABLE.find((r) => r.goal === g && !/codes|atom\)/.test(r.program || ''))); return Prolog.conform(Prolog.runner(f), rows.map((r) => ({ ...r, program: '' }))); };
const LangHidden = [2, 4, 0, 7, 1, 6, 3, 5];                 // system 1 has fault 2, and so on
Book.sketch('05/diagnose', {
  title: 'Find the difference', kind: 'puzzle', about: 'The rows show what a system did. Select the cause that explains all red rows and no others.',
  params: { system: { value: 'system 1', options: LangHidden.map((_, i) => `system ${i + 1}`) } },
  setup: ({ system }) => { const i = LangHidden[+system.slice(7) - 1]; return { i, rows: langTest(i) }; }, init: () => ({ no: [], won: false }),
  draw({ m, s }) {
    let o = V.label(20, 20, 'goal') + V.label(172, 20, 'expected') + V.label(462, 20, 'this system'); m.rows.forEach((r, i) => { const y = 40 + i * 19; o += V.line(20, y + 6, 660, y + 6, 'hair') + V.code(20, y, r.goal, r.ok ? 'mut' : 'b', { size: 11 }) + V.code(172, y, V.cut(r.expect, 45), r.ok ? 'mut' : '', { size: 10.5 }) + V.code(462, y, r.ok ? 'the same' : V.cut(r.got, 31), r.ok ? 'mut' : 'acc b', { size: 10.5 }); });
    const y0 = 40 + m.rows.length * 19 + 16; o += V.label(20, y0, 'possible causes'); Object.keys(LangFaults).forEach((f, i) => { const y = y0 + 20 + i * 21, hit = s.won && i === m.i, no = s.no.includes(i), a = s.won || no ? undefined : 'cause:' + i; o += V.rect(20, y - 14, 420, 19, hit ? 'f-sel acc' : 'f-paper hair', { act: a, name: f, sw: hit ? 2 : 1 }) + V.text(28, y, f, hit ? 'b' : no ? 'mut' : '', { size: 12, act: a }) + (no ? V.text(450, y, 'does not explain the rows', 'mut', { size: 11 }) : hit ? V.text(450, y, 'this is it', 'acc b', { size: 12 }) : ''); }); return V.svg(y0 + 20 + 8 * 21, o);
  },
  say: ({ m, s }) => s.won ? 'Right. Now try another system.' : s.no.length ? 'That cause would change other rows, or not these. Look at the red rows again.' : ((n) => `${n} of ${m.rows.length} rows ${n === 1 ? 'differs' : 'differ'} from what is expected.`)(m.rows.filter((r) => !r.ok).length),
  act(a, { m, s }) { if (!a.startsWith('cause:')) return; const i = +a.slice(6); if (i === m.i) s.won = true; else if (!s.no.includes(i)) s.no.push(i); },
});
