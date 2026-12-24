// The memory bench: run a program on cells, count what it needs, step through its heap, and look at single terms.
const cellsReverse = 'append([], L, L).\nappend([H|T], L, [H|R]) :- append(T, L, R).\n\nreverse([], []).\nreverse([H|T], R) :-\n  reverse(T, S), append(S, [H], R).\n';
const cellsChain = (mem) => { let best = 0; for (let a = 0; a < mem.top; a++) { let b = a, n = 0; while (Cells.tagOf(mem.cells[b]) === Cells.REF && Cells.valueOf(mem.cells[b]) !== b) { b = Cells.valueOf(mem.cells[b]); n++; } best = Math.max(best, n); } return best; };
Book.playground('cells', {
  ch: 6, title: 'Memory bench', short: 'Memory',
  examples: {
    'reverse a list': { q: 'reverse([1,2,3,4,5,6], R)', t: 'The answer needs two cells per item. Compare that with the most cells in use, and make the list longer.', p: cellsReverse },
    'choose clothes': { q: 'outfit(S,T)', t: 'Open Memory and step. The red lines are the heap marks of choice points. When does the top fall back, and to which line?', p: 'shirt(red).\nshirt(blue).\ntrousers(blue).\ntrousers(black).\nfits(red, black).\nfits(blue, black).\n\noutfit(S,T) :-\n  shirt(S), trousers(T), fits(S,T).\n' },
    'paths': { q: 'path(a,Q)', t: 'Q is older than every choice point. In Memory, find the steps that note a binding on the trail.', p: 'edge(a,b).\nedge(a,c).\nedge(b,d).\nedge(c,d).\n\npath(X,Y) :- edge(X,Y).\npath(X,Y) :- edge(X,Z), path(Z,Y).\n' },
    'colour a map': { q: 'map(A,B,C,D,E)', t: 'Many cells are written and few are ever in use. Move next(D,E) to the front of the body: which of the numbers change?', p: 'next(red, green).  next(red, blue).\nnext(green, red).  next(green, blue).\nnext(blue, red).   next(blue, green).\n\nmap(A,B,C,D,E) :-\n  next(A,B), next(A,C), next(B,C),\n  next(B,D), next(C,D), next(D,E).\n' },
    'count down': { q: 'count(30)', t: 'Nothing in this run is ever needed again, and still the heap only grows until the end. Replace 30 by 300. Chapter 10 deals with such programs.', p: 'count(N) :- N > 0, M is N - 1, count(M).\ncount(0).\n' },
    'large numbers': { q: 'doubled(100000000, L)', t: 'Go to the last step in Memory and select cells. Which of the four numbers are INT cells, and which need a block that begins with FUN $int/2?', p: '% each number is twice the one before\ndoubled(N, [N, A, B, C]) :-\n  A is N * 2, B is A * 2, C is B * 2.\n' },
    'a term in the clause': { q: 'letters([ann,bob,cy], L)', t: 'In Memory, find the copies of clause 3 and compare their cells. What differs from one letter to the next?', p: 'letters([], []).\nletters([N|Ns], [L|Ls]) :-\n  letter(N, L), letters(Ns, Ls).\n\nletter(N, letter(to(N), [your, account, is, open])).\n' },
    empty: { q: '', t: 'Your own program. The same built-in goals as in the Prolog lab of Chapter 3 are available.', p: '' },
  },
  goals: [
    { t: 'In the view Terms: write a first term that takes exactly 9 cells and in which one variable occurs exactly three times.', run: ({ a }) => { const { mem } = cellsLoad(a), by = {}; for (let i = 0; i < mem.top; i++) if (Cells.tagOf(mem.cells[i]) === Cells.REF) by[mem.cells[i]] = (by[mem.cells[i]] || 0) + 1; return mem.top === 9 && Object.values(by).includes(3); } },
    { t: 'In the view Terms: write two terms so that, after they have been unified, some cell needs three references to reach the end of its chain.', run: ({ a, b }) => { const mem = new Cells.Memory(), at = new Map(); mem.limit = 400; const [x, y] = L.parseTerm(`'='((${a}), (${b}))`).term.args, p = mem.build(x, at), q = mem.build(y, at); mem.fuel = 500; return mem.unify(p, q) && cellsChain(mem) >= 3; } },
    { t: 'Write a program and a query that finish, write at least 10,000 cells, and never have more than 100 in use.', run: ({ c }) => c.end === 'finished' && c.written >= 10000 && c.peak <= 100 },
    { t: 'Write a program and a query with at least 20 bindings and an answer, where nothing is ever noted on the trail.', run: ({ c }) => c.end === 'finished' && c.binds >= 20 && c.noted === 0 && c.answers > 0 },
    { t: 'Write a program and a query that finish after at least 50 head attempts without a single choice point.', run: ({ c }) => c.end === 'finished' && c.attempts >= 50 && c.choices === 0 },
  ],
  mount(root) {
    const { el, editor, debounce, seg, store, svg, mini } = UI, ex = this.examples, goals = this.goals, won = new Set(store.get('cells-goals') || []); let view = 'Answers', run = null, k = 0, pick = { m: null, t: 'term' }, tk = 0;
    const msg = el('div', { class: 'msg', role: 'status' }), res = el('div', { class: 'res' }), hint = el('div', { class: 'try' }), ed = editor('', { change: debounce(() => { save(); ask(true); }, 350) }), fmt = (n) => n.toLocaleString('en-US');
    const sel = el('select', { class: 'field', id: 'ce-ex', on: { change: (e) => load({ ex: e.target.value }) } }, Object.keys(ex).map((x) => el('option', {}, x)));
    const field = (id, ph, f, value = '') => el('input', { class: 'field code', id, value, spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off', placeholder: ph, 'aria-label': ph, on: f });
    const q = field('ce-q', 'a query', { keydown: (e) => { if (e.key === 'Enter') ask(); }, input: () => save() }), kept = store.get('cells');
    const A = field('ce-a', 'first term', { input: debounce(() => { save(); tk = 0; pick.t = 'term'; paint(); check(); }, 200) }, kept?.a ?? 'f(A, B, g(A))'), B = field('ce-b', 'second term, optional', { input: debounce(() => { save(); tk = 0; paint(); check(); }, 200) }, kept?.b ?? '');
    const tabs = seg(['Answers', 'Memory', 'Terms', 'Goals'], view, (v) => { view = v; paint(); });
    root.append(el('div', { class: 'row' }, el('label', { for: 'ce-ex' }, 'Example'), el('span', { class: 'grow' }, sel)), hint, ed.box, el('div', { class: 'row' }, el('label', { for: 'ce-q' }, '?-'), el('span', { class: 'grow' }, q), el('button', { class: 'btn primary', on: { click: () => ask() } }, 'Ask')), el('div', { class: 'row' }, el('span', { class: 'grow' }), tabs), msg, res);
    const save = () => store.set('cells', { ex: sel.value, p: ed.value, q: q.value, a: A.value, b: B.value });
    function load({ ex: name }) { const e = ex[name]; if (!e) return; sel.value = name; ed.value = e.p; q.value = e.q; hint.innerHTML = '<b>Try it.</b> ' + mini(e.t); save(); ask(); }
    function ask() {
      k = 0; pick.m = null; ed.error(0); if (!q.value.trim()) { run = null; msg.className = 'msg'; msg.textContent = 'Write a query and press Ask.'; paint(); return; }
      try {
        const src = q.value.trim().replace(/^\?-/, '').replace(/\.$/, ''), P = L.parseProgram(ed.value), g = L.parseQuery(src); if (!P.length && !g.goals.length) throw new Error('There is no program yet.');
        const m = new Cells.Machine(P, L.parseQuery(src).goals, { strict: true, limit: 1 << 21 }), list = []; m.mem.fuel = 1e5; const vs = [...m.vars.keys()].filter((v) => !v.name.startsWith('_')); let end = 'finished';
        for (;;) { if (list.length >= 40) { end = 'more'; break; } if (m.goals === Cells.NIL && !m.backtrack()) break; let ok = true; while (m.goals !== Cells.NIL && (ok = m.attempts < 40000 ? m.step() : null)); if (ok === null) { end = 'gave up'; break; } if (!ok) break; list.push(vs.map((v) => `${v.name} = ${V.cut(m.show(v), 160)}`).join(',  ') || 'yes'); }
        const max = 40000, c = Cells.countCells(P, src, { max, limit: 1 << 21 }); let o = null; try { o = Cells.countObjects(P, src, { max: 6000 }); } catch { /* Chapter 3 gives up on its own */ } if (o && (o.end !== 'finished' || c.end !== 'finished')) o = null;
        run = { P, src, list, end, c, o, trace: null, times: null }; msg.className = 'msg'; msg.innerHTML = `<span class="stats"><span><b>${list.length}${end === 'more' ? '+' : ''}</b> answer${list.length === 1 ? '' : 's'}</span><span><b>${fmt(c.written)}</b> cells written</span><span>at most <b>${fmt(c.peak)}</b> in use</span></span>`;
      } catch (e) { run = null; ed.error(e.line); msg.className = 'msg bad'; msg.textContent = (e.line ? `Line ${e.line}: ` : '') + e.message; }
      paint(); check();
    }
    function check() { const env = { a: A.value, b: B.value, c: run?.c || { end: 'none' } }; goals.forEach((g, i) => { if (won.has(i)) return; try { if (g.run(env)) { won.add(i); store.set('cells-goals', [...won]); UI.toast('Goal reached. See the Goals tab.'); if (view === 'Goals') paint(); } } catch { /* not yet */ } }); }
    function measure() { const { P, src } = run, stored = P.map(Cells.store), once = { 'Chapter 3': () => { const m = new L.Machine(P, L.parseQuery(src).goals); while (m.next()); }, 'on cells': () => { const m = new Cells.Machine(stored, L.parseQuery(src).goals); while (m.next()); } }; run.times = Object.entries(once).map(([n, f]) => { f(); let r = 0; const t = performance.now(); do { f(); r++; } while (performance.now() - t < 150); return [n, (performance.now() - t) / r]; }); paint(); }
    const picture = (html, on) => { const p = svg(html); p.style.overflowX = 'auto'; p.firstChild.style.minWidth = '470px'; if (on) p.addEventListener('click', (e) => { const a = e.target.closest('[data-act]'); if (a) on(a.dataset.act); }); return p; };
    const stepper = (n, at, go) => { const s = el('input', { type: 'range', class: 'tl-r', min: 0, max: n, value: at, 'aria-label': 'step', on: { change: (e) => go(+e.target.value) } }); s.style.setProperty('--pct', `${at / Math.max(1, n) * 100}%`); return el('div', { class: 'tl', style: 'padding:0 0 8px' }, el('button', { class: 'btn', on: { click: () => go(at - 1) } }, '◀ Step'), el('button', { class: 'btn', on: { click: () => go(at + 1) } }, 'Step ▶'), s, el('span', { class: 'tl-k' }, `${at} / ${n}`)); };
    const bad = (e) => el('p', { class: 'bad' }, e.message);
    function paint() {
      if (view === 'Goals') { res.replaceChildren(el('p', {}, 'Two terms and three programs to write. Each goal is ticked when the bench has seen a solution.'), el('ul', { class: 'goals' }, goals.map((g, i) => el('li', { class: won.has(i) ? 'ok' : '', html: `<span>${mini(g.t)}</span>` })))); return; }
      if (view === 'Terms') {
        const box = el('div'), draw = () => { try { if (B.value.trim()) { const d = Book.sketches['06/unify'], m = d.setup({ a: A.value, b: B.value }), n = m.frames.length - 1; tk = Math.max(0, Math.min(n, tk)); box.replaceChildren(stepper(n, tk, (x) => { tk = x; draw(); }), picture(d.draw({ m, k: tk, n, w: 510 })), el('p', { html: mini(d.say({ m, k: tk, n })) }), el('p', { class: 'dim' }, `The longest chain of references has now ${cellsChain({ cells: m.frames[tk].cells, top: m.frames[tk].cells.length })} step(s).`)); } else { const d = Book.sketches['06/memory'], p = { term: A.value }, m = d.setup(p), s = { pick: pick.t }; box.replaceChildren(picture(d.draw({ m, s, p, w: 510 }), (a) => { pick.t = a.slice(5) === 'term' ? 'term' : +a.slice(5); draw(); }), el('p', { html: mini(d.say({ m, s, p })) }), el('p', { class: 'dim' }, `${m.mem.top} cells.`)); } } catch (e) { box.replaceChildren(bad(e)); } };
        res.replaceChildren(el('p', {}, 'One term shows its cells. Two terms are unified step by step.'), A, el('div', { style: 'height:6px' }), B, el('div', { style: 'height:10px' }), box); draw(); return;
      }
      if (!run) { res.replaceChildren(); return; }
      if (view === 'Answers') {
        const { c, o, end, list } = run, out = [el('pre', {}, list.map((x, i) => `${String(i + 1).padStart(3)}  ${x}`).join('\n') || '     no')]; out.push(el('p', { class: end === 'gave up' ? 'bad' : 'dim' }, end === 'gave up' ? 'Stopped here after 40,000 head attempts.' : end === 'more' ? 'There may be more answers. The bench stops at 40.' : list.length ? 'There are no more answers.' : 'The search is finished, and it found no answer.'));
        const row = (...x) => el('tr', {}, x.map((t) => el('td', {}, t))); out.push(el('h4', {}, 'What the run needed'), el('table', { class: 't' }, el('tbody', {}, row('head attempts', fmt(c.attempts)), row('objects with Chapter 3', o ? fmt(o.total) : 'not counted, the run is too long'), row('objects on cells', `${fmt(c.choices)} (choice points)`), row('cells written', fmt(c.written)), row('most cells in use', fmt(c.peak)), row('bindings', fmt(c.binds)), row('noted on the trail', fmt(c.noted)), ...(run.times || []).map(([n, t]) => row(`time, ${n}`, `${t < 1 ? t.toFixed(3) : t.toFixed(1)} ms`)))));
        if (o) out.push(el('button', { class: 'btn sm', on: { click: measure } }, 'Measure the time on this machine')); res.replaceChildren(...out); return;
      }
      try {
        const t = run.trace ||= Cells.trace(run.P, run.src, { max: 150, answers: 20, limit: 1 << 14 }), size = Math.max(...t.frames.map((f) => f.top)); let n = t.frames.length - 1; while (size > 400 && t.frames[n].top > 400) n--; const cut = n < t.frames.length - 1; const d = Book.sketches['06/heap'], m = { ...t, frames: t.frames.slice(0, n + 1), size: Math.max(...t.frames.slice(0, n + 1).map((f) => f.top)) }; k = Math.max(0, Math.min(n, k)); const s = { pick: pick.m };
        res.replaceChildren(stepper(n, k, (x) => { k = x; paint(); }), picture(d.draw({ m, k, s, w: 510 }), (a) => { pick.m = +a.slice(5); paint(); }), el('p', { html: mini(d.say({ m, k })) }), ...(cut ? [el('p', { class: 'dim' }, 'The drawing has room for 400 cells, so the steps after this are left out.')] : t.why === 'limit' ? [el('p', { class: 'dim' }, 'The recording stops after 150 steps or 20 answers.')] : []));
      } catch (e) { res.replaceChildren(bad(e)); }
    }
    if (kept?.p) { sel.value = ex[kept.ex] ? kept.ex : 'reverse a list'; hint.innerHTML = '<b>Try it.</b> ' + mini(ex[sel.value].t); ed.value = kept.p; q.value = kept.q; ask(); } else load({ ex: 'reverse a list' });
    return { load };
  },
});
function cellsLoad(text) { const mem = new Cells.Memory(); mem.limit = 4000; return { mem, root: mem.build(L.parseTerm(text).term) }; }
