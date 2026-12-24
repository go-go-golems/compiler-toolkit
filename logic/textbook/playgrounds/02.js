// The unification bench: two terms, one pattern against many, and puzzles with a checker.
Book.playground('unifier', {
  ch: 2, title: 'Unification bench', short: 'Unify',
  examples: {
    'a repeated variable': ['f(X, g(X, Y))', 'f(b, g(Z, h(Z)))'], 'a date with a gap': ['date(D, march, Y)', 'date(14, M, 2026)'], 'the front of a list': ['[First, Second|Rest]', '[a, b, c, d]'], 'two open lists': ['[a|X]', '[Y, b|Z]'], 'a type equation': ['fun(A, fun(B, A))', 'fun(int, R)'], 'only variables': ['f(X, Y, Z)', 'f(Y, Z, X)'], 'a clash hidden deep': ['f(X, Y, g(X))', 'f(Y, a, g(b))'], 'a cycle': ['f(X, Y)', 'f(g(Y), g(X))'],
  },
  puzzles: [
    { t: 'Write a term that unifies with `f(X, b)`, unifies with `f(a, Y)`, and does not unify with `f(a, b)`.', n: 1, ok: ([t], u) => u(t, 'f(X, b)') && u(t, 'f(a, Y)') && !u(t, 'f(a, b)'), why: 'A repeated variable demands that two positions be equal, which neither pattern forbids and f(a, b) does.' },
    { t: 'Write two different terms without any constants whose most general common instance makes all their variables one and the same. Use at least three variables.', n: 2, ok: ([a, b]) => { const x = L.parseTerm(`'='(${a},${b})`).term, vs = L.varsOf(x), cons = L.constantsOf([{ head: x, body: [] }]); return !cons.length && vs.length >= 3 && L.unify(...x.args) && L.varsOf(x).length === 1 && !L.hasCycle(x); }, why: 'Only variables were bound to variables, so the result is one class of names.' },
    { t: 'Write two terms that clash, although no two different names stand in the same position.', n: 2, ok: ([a, b]) => { const x = L.parseTerm(`'='(${a},${b})`).term, direct = (p, q) => p.type !== 'var' && q.type !== 'var' && (p.type !== q.type || (p.type === 'con' ? p.value !== q.value : L.keyOf(p) !== L.keyOf(q) || p.args.some((c, i) => direct(c, q.args[i])))); const d = direct(...x.args); return !d && !L.unify(...x.args); }, why: 'The clash appears only after a binding has carried one name to another place.' },
    { t: 'Write two terms of at most 30 characters each whose common instance is longer than 100 characters.', n: 2, ok: ([a, b]) => { if (a.length > 30 || b.length > 30) return false; const x = L.parseTerm(`'='(${a},${b})`).term; return L.unify(x.args[0], x.args[1], [], { occursCheck: true }) && L.show(x.args[0]).length > 100; }, why: 'Every level uses the one below twice, so the printed size doubles while the terms grow by a few characters.' },
    { t: 'Write two terms that unify without the occurs check and fail with it, where no variable is paired directly with a term that contains it.', n: 2, ok: ([a, b]) => { const src = `'='(${a},${b})`, x = L.parseTerm(src).term; let direct = false; const walk = (p, q) => { if ((p.type === 'var' && q.type === 'cmp' && L.varsOf(q).includes(p)) || (q.type === 'var' && p.type === 'cmp' && L.varsOf(p).includes(q))) direct = true; if (p.type === 'cmp' && q.type === 'cmp' && L.keyOf(p) === L.keyOf(q)) p.args.forEach((c, i) => walk(c, q.args[i])); }; walk(...x.args); if (direct) return false; const free = L.unify(...x.args); const y = L.parseTerm(src).term; return free && !L.unify(...y.args, [], { occursCheck: true }); }, why: 'The loop closes through a second variable, so looking at one pair at a time does not reveal it.' },
  ],
  mount(root) {
    const { el, esc, debounce, seg, store, svg, mini } = UI, ex = this.examples, puzzles = this.puzzles, won = new Set(store.get('unify-won') || []), typed = store.get('unify-typed') || {}; let view = 'Two terms';
    const field = (id, ph, f) => el('input', { class: 'field code', id, placeholder: ph, spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off', 'aria-label': ph, on: { input: debounce(f, 120) } });
    const A = field('un-a', 'first term', () => paint()), B = field('un-b', 'second term', () => paint()), oc = el('input', { type: 'checkbox', id: 'un-oc', on: { change: () => paint() } });
    const sel = el('select', { class: 'field', id: 'un-ex', on: { change: (e) => load({ ex: e.target.value }) } }, Object.keys(ex).map((k) => el('option', {}, k))), many = el('textarea', { class: 'field code', id: 'un-many', rows: 8, spellcheck: 'false', 'aria-label': 'terms, one per line', on: { input: debounce(() => paint(), 160) } });
    many.value = 'date(14, march, 2026)\ndate(1, march, 1999)\ndate(14, july, 1789)\ndate(D, D, 2000)\nday(14)\ndate(14, march, Year)';
    const tabs = seg(['Two terms', 'One against many', 'Puzzles'], view, (v) => { view = v; build(); }), top = el('div'), res = el('div', { class: 'res' }); root.append(el('div', { class: 'row' }, tabs), top, res);
    const parse2 = (a, b) => L.parseTerm(`'='((${a}), (${b}))`).term;
    function build() {
      if (view === 'Two terms') top.replaceChildren(el('div', { class: 'row' }, el('label', { for: 'un-ex' }, 'Example'), el('span', { class: 'grow' }, sel)), el('div', { class: 'row' }, el('span', { class: 'grow' }, A)), el('div', { class: 'row' }, el('span', { class: 'grow' }, B)), el('div', { class: 'row' }, oc, el('label', { for: 'un-oc' }, 'occurs check')));
      else if (view === 'One against many') top.replaceChildren(el('div', { class: 'try', html: '<b>Try it.</b> The pattern is tried against every line. Each line is independent: bindings made for one are gone for the next.' }), el('div', { class: 'row' }, el('label', { for: 'un-a' }, 'Pattern'), el('span', { class: 'grow' }, A)), el('div', { class: 'row' }, el('span', { class: 'grow' }, many)));
      else { top.replaceChildren(); }
      paint();
    }
    function load({ ex: name, a, b }) { const e = ex[name]; if (e) { sel.value = name; [A.value, B.value] = e; } if (a) A.value = a; if (b) B.value = b; view = 'Two terms'; tabs.set(view); build(); }
    const bad = (e) => res.replaceChildren(el('p', { class: 'bad' }, e.message));
    function paint() {
      if (view === 'Puzzles') return puzzle(); store.set('unify', { a: A.value, b: B.value });
      if (view === 'One against many') { let n = 0; const rows = many.value.split('\n').filter((l) => l.trim()).map((line) => { try { const t = parse2(A.value, line.replace(/\.\s*$/, '')), mine = L.varsOf(t.args[0]), other = L.copy(t.args[1]), tr = [], ok = L.unify(t.args[0], other, tr, { occursCheck: true }); if (ok) n++; return el('tr', { class: ok ? 'cur' : '' }, el('td', {}, line.trim()), el('td', {}, ok ? mine.filter((v) => v.name !== '_').map((v) => `${v.name} = ${L.show(v)}`).join(', ') || 'yes' : 'no')); } catch (e) { return el('tr', {}, el('td', {}, line), el('td', { class: 'bad' }, e.message)); } }); res.replaceChildren(el('h4', {}, `${n} of ${rows.length} terms fit the pattern`), el('table', { class: 't' }, el('tbody', {}, rows))); return; }
      let t; try { t = parse2(A.value, B.value); } catch (e) { return bad(e); }
      const [a, b] = t.args, vs = L.varsOf(t), tr = []; let steps = 0; const before = [L.show(a), L.show(b)], ok = L.unify(a, b, tr, { occursCheck: oc.checked, log: () => { steps++; } }), cyc = ok && L.hasCycle(t), out = [];
      out.push(el('p', {}, el('b', { class: ok && !cyc ? '' : 'bad' }, ok ? cyc ? 'They unify, but only by building a cyclic term.' : 'They unify.' : 'They do not unify.'), ` ${steps} pair${steps === 1 ? '' : 's'} compared, ${tr.length} variable${tr.length === 1 ? '' : 's'} bound.`));
      if (ok && !cyc) { out.push(el('h4', {}, 'Values'), el('table', { class: 't' }, el('tbody', {}, vs.length ? vs.map((v) => el('tr', {}, el('td', {}, v.name), el('td', {}, v.ref ? L.show(v) : 'still unknown'))) : el('tr', {}, el('td', {}, 'no variables')))), el('h4', {}, 'Both terms become'), el('pre', {}, L.show(a))); }
      if (!ok) { const last = tr.map((v) => `${v.name} = ${L.show(v)}`); out.push(el('p', { html: last.length ? `Bindings made before it failed: ${mini('`' + last.join('`, `') + '`')}. An engine has to undo them, which is one of the subjects of Chapter 3.` : 'It failed before any variable was bound.' })); }
      if (!cyc) for (const [h, x] of [['First term', a], ['Second term', b]]) { const d = V.termTree(x, L, { x: 0, y: 20, follow: ok }); if (d.width < 1200) out.push(el('h4', {}, ok ? h + ', with its variables replaced' : h), svg(V.svg(d.height + 6, `<g transform="translate(6 0)">${d.svg}</g>`, Math.max(400, d.width + 20)))); }
      res.replaceChildren(...out); L.undo(tr, 0);
    }
    function puzzle() {
      const unify = (a, b) => { const x = L.parseTerm(a).term, y = L.parseTerm(b).term; return L.unify(x, y, [], { occursCheck: true }); };
      res.replaceChildren(el('p', {}, 'Each puzzle is checked by the unifier itself. There is more than one right answer.'), ...puzzles.map((z, i) => { const say = el('p', { 'aria-live': 'polite' }), ins = Array.from({ length: z.n }, (_, k) => field(`un-p${i}-${k}`, z.n > 1 ? ['first term', 'second term'][k] : 'your term', () => test(true))); ins.forEach((f, k) => { f.value = typed[i]?.[k] || ''; });
        const test = (quiet) => { const v = ins.map((f) => f.value.trim()); typed[i] = v; store.set('unify-typed', typed); if (v.some((x) => !x)) { say.textContent = won.has(i) ? 'Solved before.' : ''; return; } try { const ok = z.ok(v, unify); if (ok) { won.add(i); store.set('unify-won', [...won]); } say.innerHTML = ok ? `<b>Solved.</b> ${esc(z.why)}` : 'Not yet.'; } catch (e) { say.textContent = e.message; } }; test(true);
        return el('div', {}, el('h4', {}, `Puzzle ${i + 1}`), el('p', { html: mini(z.t) }), el('div', { style: 'display:grid;gap:6px' }, ins), say); }));
    }
    const kept = store.get('unify'); if (kept?.a) { A.value = kept.a; B.value = kept.b || ''; build(); } else load({ ex: 'a repeated variable' });
    return { load };
  },
});
