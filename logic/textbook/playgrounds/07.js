// The compiler bench: compile a head and a goal, run one against the other, and write the instructions yourself.
Book.playground('wam', {
  ch: 7, title: 'Compiler bench', short: 'Compiler',
  examples: {
    'join two lists': { goal: 'append([1, 2], [3], Z)', head: 'append([H|T], L, [H|R])', t: 'Open Run and find the two instructions that open a term. Then make the goal `append(X, Y, [1])`, and see their modes change.' },
    'a date': { goal: 'visit(Who, date(24, M), D)', head: 'visit(anna, date(D, march), D)', t: 'In Run, watch the caller’s X4 being overwritten by the head’s X4. Which register still leads to Who afterwards?' },
    'terms inside terms': { goal: 'trip(P, stay(oslo, W), 24)', head: 'trip(anna, stay(oslo, date(D, march)), D)', t: 'W is unbound, so the date is built. In Run, look at the cell of W before and after `get_structure date/2, X4`.' },
    'a clash': { goal: 'pair(f(1), f(2))', head: 'pair(f(X), f(X))', t: 'Which instruction fails? Change the goal so that `get_structure f/1, A2` fails instead.' },
    'a letter': { goal: 'letter(anna, Z)', head: 'letter(N, letter(to(N), [your, account, is, open, please]))', t: 'Compare the accesses under Code. Then replace Z by `postcard`, and by a letter to bob.' },
    'a chain of successors': { goal: 'plus(s(s(z)), Y, s(s(s(W))))', head: 'plus(s(M), N, s(K))', t: 'Tick the box under Code. Which instruction disappears, and which registers are used again?' },
    'the same twice': { goal: 'same(A, f(A))', head: 'same(X, X)', t: 'The head fits, and A becomes a term that contains itself: §2.8 again. Which instruction would have to look for that?' },
    empty: { goal: '', head: '', t: 'A goal and a clause head of your own. Both need the same name and the same number of arguments.' },
  },
  goals: [
    { t: 'Find a head with two arguments whose code (box not ticked) has exactly seven instructions, three of which open a term.', run: ({ n, plain }) => n === 2 && plain.length === 7 && plain.filter(([op]) => /^get_(list|structure)$/.test(op)).length === 3 },
    { t: 'Find a goal and a head that fit, so that the head’s code runs first in read mode, then in write mode, then in read mode again.', run: ({ goal, head }) => { const t = Wam.trace(goal, head, { limit: 2000 }), m = t.frames.filter((f) => f.side === 'head' && f.at >= 0 && /^get_(list|structure)$/.test(t.clause.code[f.at][0])).map((f) => f.mode[0]).join(''); return t.ok && /r+w+r/.test(m); } },
    { t: 'Find a goal and a head that fit and for which the code needs more accesses to the heap than copying.', run: ({ g, h }) => { const a = Wam.accesses(Wam.byUnify, g, h), b = Wam.accesses(Wam.byCode, g, h); return a.ok && b.ok && b.total > a.total; } },
    { t: 'Take the head `same(X, X)`. Under Your code, write a single instruction that agrees with `unify`.', run: ({ h, own, n }) => L.variant(h, L.parseTerm('same(X, X)').term) && own && own.length === 1 && !Wam.fault(own, n) && !Wam.counterexample(own, h) },
    { t: 'Take the head `trip(anna, stay(oslo, date(D, march)), D)`. Under Your code, write code that agrees with `unify` and uses no register other than A1, A2 and A3.', run: ({ h, own, n }) => L.variant(h, L.parseTerm('trip(anna, stay(oslo, date(D, march)), D)').term) && own && Math.max(...own.flatMap(([op, ...v]) => v.filter((_, i) => 'rw'.includes(Wam.OPERANDS[op][i])))) <= 3 && !Wam.fault(own, n) && !Wam.counterexample(own, h) },
  ],
  mount(root) {
    const { el, esc, editor, debounce, seg, store, svg, mini } = UI, ex = this.examples, goals = this.goals, kept = store.get('wam'), won = new Set(store.get('wam-goals') || []); let view = 'Code', run = null, k = 0, which = 'the compiler’s code', tidied = false, own = null;
    const msg = el('div', { class: 'msg', role: 'status' }), res = el('div', { class: 'res' }), hint = el('div', { class: 'try' });
    const field = (id, label) => el('input', { class: 'field code', id, spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off', 'aria-label': label, on: { input: debounce(() => compile(), 200) } }), G = field('wa-g', 'goal'), H = field('wa-h', 'clause head');
    const sel = el('select', { class: 'field', id: 'wa-ex', on: { change: (e) => load({ ex: e.target.value }) } }, Object.keys(ex).map((x) => el('option', {}, x))), tabs = seg(['Code', 'Run', 'Your code', 'Goals'], view, (v) => { view = v; paint(); });
    const ed = editor('', { label: 'your code', change: debounce(() => { save(); judge(); }, 250) }), verdict = el('div');
    root.append(el('div', { class: 'row' }, el('label', { for: 'wa-ex' }, 'Example'), el('span', { class: 'grow' }, sel)), hint, el('div', { class: 'row' }, el('label', { for: 'wa-g', style: 'min-width:42px' }, 'Goal'), el('span', { class: 'grow' }, G)), el('div', { class: 'row' }, el('label', { for: 'wa-h', style: 'min-width:42px' }, 'Head'), el('span', { class: 'grow' }, H)), el('div', { class: 'row' }, el('span', { class: 'grow' }), tabs), msg, res);
    const save = () => store.set('wam', { ex: sel.value, goal: G.value, head: H.value, own: ed.value, at: H.value });
    const strip = (s) => s.trim().replace(/^\?-/, '').replace(/\.\s*$/, '');
    function load({ ex: name, goal, head }) { const e = ex[name] || (goal || head ? {} : null); if (!e) return; if (ex[name]) { sel.value = name; hint.innerHTML = '<b>Try it.</b> ' + mini(ex[name].t); } G.value = goal || e.goal || ''; H.value = head || e.head || ''; ed.value = ''; own = null; compile(); }
    function compile() {
      k = 0; save(); const g = strip(G.value), h = strip(H.value); run = null;
      try {
        if (!h || !g) { msg.className = 'msg'; msg.textContent = 'Write a goal and a clause head.'; paint(); return; }
        const read = (s, what) => { try { return L.parseTerm(s).term; } catch (e) { throw new Error(`The ${what}: ${e.message}`); } }, head = read(h, 'head'), goal = read(g, 'goal'); for (const [t, w] of [[goal, 'goal'], [head, 'head']]) if (t.type === 'var' || typeof t.value === 'number') throw new Error(`The ${w} must be an atom or a compound term.`); if (/:-/.test(h)) throw new Error('Only the head of a clause, please. Bodies are compiled in Chapter 8.');
        const n = Wam.argsOf(head).length, c = Wam.compileHead(head), q = Wam.compileGoal(goal); if (c.code.length > 400 || q.code.length > 400) throw new Error('The bench stops at 400 instructions.');
        const t = Wam.trace(g, h, { limit: 4000 }); run = { g: goal, h: head, goal: g, head: h, n, c, q, z: Wam.tidy(c, n), plain: c.code, t }; msg.className = 'msg'; msg.innerHTML = `<span class="stats"><span>${t.ok ? 'The head <b>fits</b>' : 'The head <b>does not fit</b>'}</span>${t.ok ? t.answer.slice(0, 4).filter((a) => a[0] !== a[1]).map((a) => `<span>${esc(a[0])} = ${esc(V.cut(a[1], 60))}</span>`).join('') : ''}</span>`;
      } catch (e) { msg.className = 'msg bad'; msg.textContent = e.message; }
      judge(false); paint();
    }
    function judge(show = true) {                                       // the reader's code: assemble, look for faults, compare with unify
      own = null; ed.error(0); const put = (cls, html) => verdict.replaceChildren(el('p', { class: cls, html })); if (!run) { put('dim', 'Write a goal and a clause head first.'); return; } const { n, h } = run;
      if (!ed.value.replace(/%.*/g, '').trim()) put('dim', `Write the code for the head <code>${esc(run.head)}</code>, one instruction on each line.`);
      else try { const code = Wam.assemble(ed.value, n); own = code; const f = Wam.fault(code, n); if (f) put('bad', mini(f)); else { const d = Wam.counterexample(code, h); put(d ? 'bad' : '', d ? mini(`Not right yet. For the goal \`${L.show(d.goal)}\`, unify says ${d.unify ? 'yes' : 'no'}${d.want ? ` and gives \`${d.want}\`` : ''}. Your code says ${d.code === null ? 'nothing: ' + d.error : d.code ? `yes${d.got ? ` and gives \`${d.got}\`` : ''}` : 'no'}.`) : `<b>This agrees with unify</b> on about 400 goals of many shapes. ${code.length} instruction${code.length === 1 ? '' : 's'}, ${Wam.registersUsed(code)} register${Wam.registersUsed(code) === 1 ? '' : 's'}. The compiler’s code has ${run.plain.length}, and ${run.z.code.length} after <code>tidy</code>.`); } } catch (e) { ed.error(e.line); put('bad', esc((e.line ? `Line ${e.line}: ` : '') + e.message)); }
      check(); if (show && view === 'Run' && which !== 'the compiler’s code') paint();
    }
    function check() { if (!run) return; goals.forEach((g, i) => { if (won.has(i)) return; try { if (g.run({ ...run, own })) { won.add(i); store.set('wam-goals', [...won]); UI.toast('Goal reached. See the Goals tab.'); if (view === 'Goals') paint(); } } catch { /* not yet */ } }); }
    const picture = (html) => { const p = svg(html); p.style.overflowX = 'auto'; p.firstChild.style.minWidth = '470px'; return p; };
    const stepper = (n, go) => { const s = el('input', { type: 'range', class: 'tl-r', min: 0, max: n, value: k, 'aria-label': 'step', on: { input: (e) => go(+e.target.value, true) } }); s.style.setProperty('--pct', `${k / Math.max(1, n) * 100}%`); const c = el('span', { class: 'tl-k' }, `${k} / ${n}`); const box = el('div', { class: 'tl', style: 'padding:0 0 8px' }, el('button', { class: 'btn', on: { click: () => go(k - 1) } }, '◀ Step'), el('button', { class: 'btn', on: { click: () => go(k + 1) } }, 'Step ▶'), s, c); return { box, sync: () => { s.value = k; s.style.setProperty('--pct', `${k / Math.max(1, n) * 100}%`); c.textContent = `${k} / ${n}`; } }; };
    function paint() {
      if (view === 'Goals') { res.replaceChildren(el('p', {}, 'Three pairs to find and two pieces of code to write. Each goal is ticked when the bench has seen a solution.'), el('ul', { class: 'goals' }, goals.map((g, i) => el('li', { class: won.has(i) ? 'ok' : '', html: `<span>${mini(g.t)}</span>` })))); return; }
      if (view === 'Your code') { res.replaceChildren(ed.box, el('div', { class: 'row' }, el('button', { class: 'btn sm', on: { click: () => { if (run) { ed.value = Wam.disassemble(run.c.code, run.n, { from: run.c.from }); save(); judge(); } } } }, 'Start from the compiler’s code'), el('button', { class: 'btn sm', on: { click: () => { ed.value = ''; save(); judge(); } } }, 'Empty')), verdict); return; }
      if (!run) { res.replaceChildren(); return; }
      if (view === 'Code') {
        const c = tidied ? run.z : run.c, box = el('input', { type: 'checkbox', id: 'wa-t', on: { change: (e) => { tidied = e.target.checked; paint(); } } }); box.checked = tidied; const list = (code) => code.code.length ? Wam.disassemble(code.code, run.n, { from: code.from, numbers: true }) : '(no instructions)';
        const out = [el('h4', {}, 'The caller'), el('pre', {}, list(run.q)), el('h4', {}, 'The clause head'), el('pre', {}, list(c)), el('div', { class: 'row' }, box, el('label', { for: 'wa-t' }, 'use registers again, and leave out moves (Section 7.10)'))];
        if (run.t.size < 1500) try { const a = Wam.accesses(Wam.byUnify, run.g, run.h), b = Wam.accesses((g, h, o) => Wam.byCode(g, h, { ...o, code: c.code }), run.g, run.h), row = (...x) => el('tr', {}, x.map((t) => el('td', {}, String(t)))); out.push(el('h4', {}, 'What the head attempt costs on the heap'), el('table', { class: 't' }, el('tbody', {}, row('', 'copy and unify', 'this code'), row('times a cell is read', a.reads, b.reads), row('times a cell is written', a.writes, b.writes), row('new cells', a.written, b.written)))); } catch { /* a cyclic term */ }
        res.replaceChildren(...out); return;
      }
      const mine = which !== 'the compiler’s code', pick = el('select', { class: 'field', 'aria-label': 'which code', on: { change: (e) => { which = e.target.value; k = 0; paint(); } } }, ['the compiler’s code', 'your code'].map((x) => el('option', {}, x))); pick.value = which; const top = el('div', { class: 'row' }, el('label', {}, 'Run'), pick);
      if (mine && (!own || Wam.fault(own, run.n))) { res.replaceChildren(top, el('p', { class: 'dim' }, 'There is no code under Your code that could be run.')); return; }
      try {
        const d = Book.sketches['07/machine'], t = Wam.trace(run.goal, run.head, { limit: 300, code: mine ? own : undefined }); if (t.size > 60 || t.caller.code.length + t.clause.code.length > 60 || t.regs > 24) throw new Error('This run is too large for the drawing: at most 60 cells, 60 instructions and 24 registers.'); const m = { ...t, all: true, shown: t.frames }, n = m.shown.length - 1; k = Math.max(0, Math.min(n, k)); const pic = el('div'), say = el('p'), st = stepper(n, (x) => { k = Math.max(0, Math.min(n, x)); draw(); });
        const draw = () => { st.sync(); pic.replaceChildren(picture(d.draw({ m, k, n, w: 510 }))); say.innerHTML = mini(d.say({ m, k, n })); }; res.replaceChildren(top, st.box, pic, say); draw();
      } catch (e) { res.replaceChildren(top, el('p', { class: 'bad' }, e.message)); }
    }
    if (kept?.head) { sel.value = ex[kept.ex] ? kept.ex : 'join two lists'; hint.innerHTML = '<b>Try it.</b> ' + mini(ex[sel.value].t); G.value = kept.goal; H.value = kept.head; ed.value = kept.own || ''; compile(); } else load({ ex: 'join two lists' });
    return { load };
  },
});
