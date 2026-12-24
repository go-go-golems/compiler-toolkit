// The Prolog system of Chapter 5: a program with directives and modules, a query, the clauses as the machine has them, any term as a tree, and tests.
const SYS_TESTS = 'atom_length(abc, N) => N = 3\natom_length(X, foo) => error instantiation_error\nX is 7 - 2 - 1 => X = 4\nwriteq(- (1)) => writes - (1) ; yes\nmember(X, [a, b]) =>';
Book.playground('system', {
  ch: 5, title: 'Prolog system', short: 'System',
  examples: {
    'an operator of our own': { q: 'a reaches X', t: 'Delete the first line and read the message. Put it back, open Clauses and select the last one: where is `reaches` in its tree?', p: ':- op(700, xfx, reaches).\n\nedge(a, b).  edge(b, c).  edge(b, d).\n\nX reaches Y :- edge(X, Y).\nX reaches Y :- edge(X, Z), Z reaches Y.\n' },
    'vowels in a text': { q: 'vowels("conformance", L)', t: 'Write `:- set_prolog_flag(double_quotes, codes).` as the first line, then move it to the end. Why does its place matter?', p: ':- use_module(library(lists)).\n\nvowel(C) :- member(C, "aeiou").\n\nvowels(Text, L) :-\n  findall(C, (member(C, Text), vowel(C)), L).\n' },
    'two modules': { q: 'trip(R)', t: 'Ask `start(X)`, then `routes:start(X)`, then `edge(X, Y)`. Which of them finds a predicate?', p: ':- use_module(routes).\n\nstart(a).\ntrip(R) :- start(X), route(X, R).\n\n:- module(routes, [route/2]).\n\nedge(a, b).   edge(b, c).\nstart(none).\nroute(X, [X, Y]) :- edge(X, Y).\nroute(X, [X|R]) :- edge(X, Y), route(Y, R).\n' },
    'terms and their text': { q: 'T = - (1) - - 1 ^ 2, writeq(T), nl, write_canonical(T)', t: 'Open Term and try `- 1`, `-(1)`, `-(1, 2)` and `- (1, 2)` as queries.', p: '% The query is a term too. The Term view shows how it is read.\n' },
    'which error?': { q: 'error_of(atom_length(X, foo), E)', t: 'Ask for the error of `functor(T, N, -1)` and of `X is 1 / 0 + Y`. Which mistake is found first?', p: '% E is the kind of error that G raises, or none\nerror_of(G, E) :-\n  catch(( G, E = none ), error(Kind, _), E = Kind).\n' },
    'in standard order': { q: 'sort([b, 1, f(a), X, 2.0, a, f(b, a), 1], L)', t: 'Write `:- set_prolog_flag(number_order, value).` into the program. What changes?', p: '' },
    'rules in words': { q: 'holds(X flies)', t: 'Ask `clause_of(R)` and look at the brackets that were not needed. Then add a rule with `or`, declared with a priority of your choice.', p: ':- op(900, xfx, if).\n:- op(800, xfy, and).\n:- op(700, xf, flies).\n\nrule(X flies if bird(X) and light(X)).\nrule(bird(tim) if true).\nrule(bird(pingo) if true).\nrule(light(tim) if true).\n\nholds(true).\nholds(A and B) :- holds(A), holds(B).\nholds(A) :- rule(A if B), holds(B).\n\nclause_of(R) :- rule(R).\n' },
    empty: { q: '', t: 'Your own program. New: op/3, modules, floats, quoted text, type tests, `sort/2`, `functor/3`, `arg/3`, `=..`, `findall/3`, `write/1`, `writeq/1`.', p: '' },
  },
  goals: [
    { t: 'Declare `likes` and `and` so that `tom likes wine and bread.` can stand in the program as a fact. Then define `enjoys(X, D)` so that `enjoys(tom, D)` gives wine and bread as two answers.', run: (ask) => ask('enjoys(tom, D)') === 'D = wine ; D = bread' && ask('F = (tom likes wine and bread), F, F =.. [likes, tom, B], B =.. [and, wine, bread]').startsWith('F = ') },
    { t: 'Define `minus(T)`: it succeeds once for a negative number and for a term such as `-(1)`, and fails for everything else, without an error.', run: (ask) => ['minus(-1)', 'minus(-(1))', 'minus(-(a))'].every((g) => ask(g) === 'yes') && ['minus(1)', 'minus(a)', 'minus(2 - 1)', 'minus(foo(-1))'].every((g) => ask(g) === 'no') && ask('minus(X)') === 'no' },
    { t: 'Define `kind(T, K)`: K is `var`, `number`, `atom` or `compound`. There is one answer, and an unbound T stays unbound.', run: (ask) => ask('kind(X, K)') === 'K = var' && ask('kind(2.5, K)') === 'K = number' && ask('kind([], K)') === 'K = atom' && ask('kind([a], K)') === 'K = compound' },
    { t: 'Define `size(A, N)`: N is the length of the atom A, or `unknown` if A is unbound. Every other error must get through.', run: (ask) => ask('size(X, N)') === 'N = unknown' && ask('size(abc, N)') === 'N = 3' && ask('size(3, N)') === 'error type_error(atom,3)' && ask('size(ab, x)') === 'error type_error(integer,x)' },
    { t: 'Write a module `calc` that exports `double/2` (the second number is twice the first), and use it from the main program. Nothing else that the module defines may be visible.', run: (ask, s) => ask('double(4, Y)') === 'Y = 8' && ask('calc:double(4, Y)') === 'Y = 8' && !s.home.defines.has('double/2') && s.modules.get('calc').exports.length === 1 },
  ],
  mount(root) {
    const P = Prolog, { el, editor, debounce, seg, store, mini } = UI, ex = this.examples, goals = this.goals, won = new Set(store.get('system-goals') || []); let view = 'Answers', r = null, sys = null, want = 5, pick = 0;
    const msg = el('div', { class: 'msg', role: 'status' }), res = el('div', { class: 'res' }), hint = el('div', { class: 'try' }), ed = editor('', { change: debounce(() => { save(); check(); }, 300) });
    const sel = el('select', { class: 'field', id: 'sy-ex', on: { change: (e) => load({ ex: e.target.value }) } }, Object.keys(ex).map((x) => el('option', {}, x)));
    const q = el('input', { class: 'field code', id: 'sy-q', spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off', placeholder: 'X is 1 + 2', 'aria-label': 'Query', on: { keydown: (e) => { if (e.key === 'Enter') ask(); }, input: () => save() } });
    const tests = el('textarea', { class: 'field code', id: 'sy-t', rows: '7', spellcheck: 'false', autocapitalize: 'off', 'aria-label': 'Tests, one per line', style: 'width:100%;box-sizing:border-box;resize:vertical', on: { input: () => save() } });
    const tabs = seg(['Answers', 'Clauses', 'Term', 'Tests', 'Goals'], view, (v) => { view = v; paint(); }), more = el('button', { class: 'btn sm', on: { click: () => { want += 5; go(); } } }, 'Five more');
    root.append(el('div', { class: 'row' }, el('label', { for: 'sy-ex' }, 'Example'), el('span', { class: 'grow' }, sel)), hint, ed.box, el('div', { class: 'row' }, el('label', { for: 'sy-q' }, '?-'), el('span', { class: 'grow' }, q), el('button', { class: 'btn primary', on: { click: () => ask() } }, 'Ask')), msg, el('div', { class: 'row' }, tabs), res);
    const save = () => store.set('system', { ex: sel.value, p: ed.value, q: q.value, t: tests.value }), num = (n) => n.toLocaleString('en-US'), dim = (t) => el('p', { class: 'dim' }, t), bad = (t) => el('p', { class: 'bad' }, t), text = () => q.value.trim().replace(/^\?-/, '');
    const fail = (e) => { r = sys = null; ed.error(e.line); msg.className = 'msg bad'; msg.textContent = (e.line ? `Line ${e.line}: ` : '') + e.message; if (view === 'Answers' || view === 'Clauses') res.replaceChildren(); else paint(); };
    function load({ ex: name, q: qq }) { const e = ex[name]; if (e) { sel.value = name; ed.value = e.p; q.value = e.q; hint.innerHTML = '<b>Try it.</b> ' + mini(e.t); } if (qq) q.value = qq; save(); ask(); }
    function ask() { save(); want = 5; pick = 0; go(); }
    const build = () => new P.System({ limit: 60000 }).load(ed.value);
    function go() {
      try { sys = build(); ed.error(0); } catch (e) { return fail(e); }
      msg.className = 'msg'; if (!text()) { r = null; msg.textContent = 'The program is loaded. Write a query and press Ask.'; paint(); return check(); }
      r = sys.ask(text(), { answers: want }); r.texts = r.answers.map((a) => sys.text(a));
      msg.innerHTML = `<span class="stats"><span><b>${r.texts.length}</b> answer${r.texts.length === 1 ? '' : 's'}</span><span><b>${num(r.steps)}</b> steps</span></span>`; paint(); check();
    }
    function check() {
      let s; try { s = build(); } catch { return; }
      const askIt = (g) => { const a = s.ask(g, { answers: 4, limit: 4000 }); return P.outcome({ ...a, answers: a.answers.map((x) => s.text(x)), error: a.error && P.writeq(L.deref(a.error).args ? L.deref(a.error).args[0] : a.error, { name: P.naming() }) }); };
      goals.forEach((g, i) => { if (won.has(i)) return; try { if (g.run(askIt, s)) { won.add(i); store.set('system-goals', [...won]); UI.toast('Goal reached. See the Goals tab.'); if (view === 'Goals') paint(); } } catch { /* not yet */ } });
    }
    function paint() {
      if (view === 'Goals') return res.replaceChildren(el('p', {}, 'Five tasks, in any program. Each is ticked when it passes its tests.'), el('ul', { class: 'goals' }, goals.map((g, i) => el('li', { class: won.has(i) ? 'ok' : '', html: `<span>${mini(g.t)}</span>` }))));
      if (view === 'Tests') return testing(); if (view === 'Term') return term(); if (!sys) return res.replaceChildren();
      if (view === 'Clauses') return clauses();
      const out = []; for (const w of sys.warnings) out.push(bad(w[0].toUpperCase() + w.slice(1) + '.')); if (sys.startup) out.push(dim('Written while loading:'), el('pre', {}, sys.startup));
      if (r) { if (r.output) out.push(dim('Output:'), el('pre', { style: 'white-space:pre-wrap' }, r.output)); out.push(el('pre', { style: 'white-space:pre-wrap' }, r.texts.map((a, i) => `${String(i + 1).padStart(3)}  ${a}`).join('\n') || (r.end === 'finished' ? '     no' : '     none so far'))); out.push(r.end === 'finished' ? dim(r.texts.length ? 'There are no more answers.' : 'The search is finished, and it found no answer.') : r.end === 'stopped' ? bad(`${r.why[0].toUpperCase()}${r.why.slice(1)}.`) : r.end === 'error' ? el('div', {}, bad(`The run ended with an error: ${r.message || P.explain(r.error)}.`), el('pre', { style: 'white-space:pre-wrap' }, P.writeq(r.error, { ops: sys.ops, name: P.naming() }))) : more); }
      res.replaceChildren(...out);
    }
    const picture = (t) => { const p = V.termTree(t, L, { x: 6, y: 20, gapY: 38, gapX: 8, pairs: false }), box = UI.svg(V.svg(p.height + 20, p.svg, p.width + 14)); box.firstChild.style.width = `${p.width + 14}px`; box.firstChild.style.maxWidth = 'none'; box.style.overflowX = 'auto'; return box; };
    const small = (t) => { let n = 0; const go = (x) => { if (++n > 90) throw new Error('This term is too large for the drawing.'); x = L.deref(x); if (x.type === 'cmp') x.args.forEach(go); }; go(t); return t; };
    function clauses() {
      const own = sys.program.filter((c) => !P.LIBRARY[c.module]), lib = sys.program.length - own.length; pick = Math.min(pick, Math.max(0, own.length - 1)); if (!own.length) return res.replaceChildren(dim('The program has no clauses.'));
      const c = own[pick], whole = c.body.length ? L.cmp(':-', c.head, c.body.reduceRight((b, g) => (b ? L.cmp(',', g, b) : g), null)) : c.head; let pic; try { pic = picture(small(whole)); } catch (e) { pic = dim(e.message); }
      res.replaceChildren(dim('The clauses as the machine gets them, with the full names of predicates. Select one to see its tree.'), el('div', {}, own.slice(0, 80).map((k, i) => el('button', { class: 'btn sm', style: `display:block;width:100%;height:auto;text-align:left;white-space:pre-wrap;font-family:var(--code);margin:0 0 -1px;${i === pick ? 'border-color:var(--accent);position:relative;z-index:1' : ''}`, 'aria-pressed': String(i === pick), on: { click: () => { pick = i; clauses(); } } }, P.listing(k, sys.ops)))), ...(lib ? [dim(`${lib} clauses of library modules are not shown.`)] : []), pic);
    }
    function term() {
      if (!text()) return res.replaceChildren(dim('Write a term into the query line.')); const o = sys ? { ops: sys.ops, flags: sys.flags } : {};
      try { const s = text().replace(/\.\s*$/, ''), t = new P.Reader(s, o).query().term, name = (v) => v.name, row = (a, b) => el('tr', {}, el('td', { style: 'width:86px;vertical-align:top;color:var(--ink-2)' }, a), el('td', { style: 'white-space:pre-wrap;word-break:break-word' }, b)); let pic; try { pic = picture(small(t)); } catch (e) { pic = dim(e.message); }
        res.replaceChildren(el('table', { class: 't' }, el('tbody', {}, row('tokens', P.tokenize(s).slice(0, -1).map((k) => k.text).join('   ')), row('writeq', P.writeq(t, { ...o, name })), row('canonical', P.canonical(t, { name })), row('priority', String((new P.Writer(o).operatorOf(t) || { priority: 0 }).priority)))), pic); } catch (e) { if (!(e instanceof Control.Ball)) throw e; res.replaceChildren(bad(`Syntax error: ${e.message}.`)); }
    }
    function testing(rows) {
      const parse = () => tests.value.split('\n').filter((l) => l.trim() && !l.trim().startsWith('%')).slice(0, 60).map((l) => { const i = l.indexOf('=>'); return { goal: (i < 0 ? l : l.slice(0, i)).trim(), expect: i < 0 ? '' : l.slice(i + 2).trim(), program: ed.value }; });
      const line = (x) => el('div', { style: 'border-top:1px solid var(--hair);padding:6px 0' }, el('code', {}, x.goal), el('div', { class: x.ok ? 'dim' : x.expect ? 'bad' : '' }, x.ok ? `passes: ${x.got}` : x.expect ? `expected ${x.expect}, got ${x.got}` : `outcome: ${x.got}`));
      const mine = el('button', { class: 'btn sm primary', on: { click: () => { save(); const t = P.conform(P.runner(), parse()), n = t.filter((x) => x.expect).length; testing([el('p', {}, `${t.filter((x) => x.ok).length} of ${n} test${n === 1 ? ' passes' : 's pass'} with your program.`), ...t.map(line)]); } } }, 'Run these tests'), book = el('button', { class: 'btn sm', on: { click: () => { const t = P.conform(P.runner()), no = t.filter((x) => !x.ok), by = Map.groupBy ? [...Map.groupBy(t, (x) => x.group)] : [['all', t]]; testing([el('p', {}, `The book’s table: ${t.length - no.length} of ${t.length} rows pass.`), el('table', { class: 't' }, el('tbody', {}, by.map(([g, v]) => el('tr', {}, el('td', {}, g), el('td', {}, `${v.filter((x) => x.ok).length} of ${v.length}`))))), ...no.map(line)]); } } }, 'Run the book’s table');
      res.replaceChildren(dim('One test per line: goal => outcome. Leave the outcome empty to see what your program does.'), tests, el('div', { class: 'row' }, mine, book), ...(rows || []));
    }
    const kept = store.get('system'); tests.value = kept?.t || SYS_TESTS; if (kept?.p !== undefined) { sel.value = ex[kept.ex] ? kept.ex : 'an operator of our own'; hint.innerHTML = '<b>Try it.</b> ' + mini(ex[sel.value].t); ed.value = kept.p; q.value = kept.q; ask(); } else load({ ex: 'an operator of our own' });
    return { load };
  },
});
