// figs/18.js: the static figures and printed traces of Chapter 18, all computed by lib/18.js.
const S = globalThis.Spec, K = globalThis.S18, D = globalThis.Datalog, W = globalThis.Engine, pad = (s, n) => String(s).padEnd(n), lpad = (s, n) => String(s).padStart(n), num = (n) => n.toLocaleString('en-US');
module.exports = {
  // the seven nodes of the expression, children first
  sp_steps: () => {
    const rows = S.decisions(S.tree('2 * (n + 3 * 4)')); return [`${pad('node', 20)}${pad('known now?', 14)}result`, ...rows.map((d) => `${pad(S.showTree(d.e), 20)}${pad(d.now ? 'yes' : 'no', 14)}${d.now ? d.code : 'code: ' + d.code}`)].join('\n');
  },
  // two calls carried out by partialCall, line by line
  sp_call: () => { const p = S.parse(S.SAMPLES.power.text), run = (early, title) => { const m = S.specialise(p, 'power', early); return [title, ...m.trace.map((t) => `  ${pad(`power, ${t.args.join(', ')}`, 26)}${t.how}`), `  ${m.text}`]; }; return [S.SAMPLES.power.text.trim().split('\n').filter((l) => !/^\/\//.test(l)).join('\n'), '', ...run({ n: 3 }, 'n = 3 known'), '', ...run({ x: 2 }, 'x = 2 known')].join('\n'); },
  sp_run: () => {
    const { args, text } = S.SAMPLES.machine, code = S.literal(args.code), m = S.specialise(S.parse(text), 'run', { code, p: 0 }), say = { add: (i) => `add ${i.n}`, below: (i) => `if a is below ${i.n}, go to ${i.to}`, stop: () => 'stop' };
    return ['the program, known early', ...code.map((i, k) => `  ${k}  ${say[i.op](i)}`), '', 'what remains of run', ...m.text.split('\n').map((l) => '  ' + l)].join('\n');
  },
  // one round of append/3: every dispatch, with its address and the clause it belongs to
  sp_round: () => {
    const r = W.load(K.APPEND, 'append([1, 2, 3], [4], Z)'), m = r.machine, rows = []; let on = false, started = 0;
    while (started < 3) { const at = m.p, o = m.program.owner[at], ins = m.code[at], app = o && o.pred.name === 'append'; if (app && ins[0] === 'try') started++; if (app && started === 2) rows.push([W.showInstruction(ins, 3), at, o.n ? `clause ${o.n}` : 'choice of a clause']); on = m.step(); if (!on) break; if (app && started === 2 && ins[0] === 'get_constant') rows.at(-1)[2] += ': does not fit, back to the choice'; }
    return rows.map(([a, at, b]) => `${lpad(at, 3)}  ${pad(a, 24)}${b}`).join('\n');
  },
  sp_pairs: () => { const p = S.profile(...K.PROGS['reverse, 30 items']); return [`${pad('first', 18)}${pad('second', 18)}${lpad('times', 6)}`, ...p.pairs.slice(0, 8).map(([a, b, n]) => `${pad(a, 18)}${pad(b, 18)}${lpad(n, 6)}`), '', `${num(p.dispatches)} dispatches in the whole run`].join('\n'); },
  sp_method: () => 'get_list + unify_value + unify_variable:\n\n' + S.methodText('get_list+unify_value+unify_variable'),
  sp_clause: () => S.clauseText('append([H|T], L, [H|R]) :- append(T, L, R).', 'append_clause_2'),
  // three moments: what is known at each, and what can be made from it
  sp_when: () => {
    const cols = [['the engine is built', ['how machines and rows work,', 'and typical programs'], ['merged instructions']], ['the program is loaded', ['its clauses or rules, and', 'modes if they are declared'], ['instructions of Chapters 7 and 8', 'native code', 'code for Datalog rules (§18.10)']], ['the run has begun', ['how often each part is used,', 'and the values so far'], ['just-in-time compilation']]]; let o = '';
    cols.forEach(([t, k, made], i) => { const x = 24 + i * 220; o += V.circle(x + 8, 30, 5, i === 2 ? 'f-acc' : 'f-ink') + (i < 2 ? V.line(x + 18, 30, x + 220, 30, 'ink', { arrow: true }) : V.line(x + 18, 30, x + 190, 30, 'ink dash')) + V.text(x, 56, t, 'b', { size: 12.5 }) + V.label(x, 82, 'known then') + k.map((s, j) => V.text(x, 98 + j * 15, s, '', { size: 11.5 })).join('') + V.label(x, 140, 'made then') + made.map((s, j) => V.text(x, 156 + j * 15, s, '', { size: 11.5 })).join(''); });
    return V.svg(196, o);
  },
  // kind/2: the clauses in turn, and one tree of tests, with the looks for s(s(0))
  sp_tree: () => {
    const P = ['0', 's(0)', 's(s(_))'].map((t) => L.parseTerm(t).term), goal = L.parseTerm('s(s(0))').term, run = S.clauseByClause(P, goal), tree = S.testTree(P), what = (path) => path.length ? 'its argument' : 'the argument', ask = (n) => n === '0' ? 'is it 0?' : 'is it s(…)?'; let o = V.label(24, 20, 'the clauses in turn');
    run.looks.forEach((q, i) => { const y = 46 + i * 24, first = i === 0 || run.looks[i - 1].clause !== q.clause; o += (first ? V.text(24, y, `clause ${q.clause}`, 'b', { size: 12 }) : '') + V.text(88, y, what(q.path), '', { size: 12 }) + V.text(176, y, ask(q.want), '', { size: 12 }) + V.text(250, y, q.ok ? 'yes' : 'no', q.ok ? 'b' : 'acc b', { size: 12 }); }); o += V.text(24, 46 + run.looks.length * 24 + 6, `${run.looks.length} looks`, 'acc b', { size: 13 });
    o += V.line(300, 12, 300, 186, 'hair') + V.label(324, 20, 'one tree'); const box = (x, y, t, cls = 'ink', b = '') => V.rect(x - 58, y - 14, 116, 22, `f-paper ${cls}`, { sw: cls === 'acc' ? 1.8 : 1 }) + V.text(x, y + 1, t, b, { a: 'middle', size: 12 }), way = (x1, y1, x2, y2, t, hot) => V.line(x1, y1, x2, y2, hot ? 'acc' : 'ink', { sw: hot ? 1.8 : 1 }) + V.code((x1 + x2) / 2 + (x2 < x1 ? -8 : 8), (y1 + y2) / 2 + 2, t, hot ? 'acc b' : '', { a: x2 < x1 ? 'end' : 'start', size: 11 });
    if (tree.ways.length !== 2 || tree.ways[1][1].ways.length !== 2) throw new Error('unexpected tree'); o += box(460, 48, 'the argument', 'acc') + way(430, 56, 385, 92, '0') + way(490, 56, 545, 92, 's(…)', true) + box(385, 107, `clause ${tree.ways[0][1].clause}`, 'hair') + box(550, 107, 'its argument', 'acc') + way(520, 115, 475, 151, '0') + way(580, 115, 605, 151, 's(…)', true) + box(470, 166, `clause ${tree.ways[1][1].ways[0][1].clause}`, 'hair') + box(610, 166, `clause ${tree.ways[1][1].ways[1][1].clause}`, 'hair', 'b') + V.text(324, 172, `${S.lookTree(tree, goal).looks} looks`, 'acc b', { size: 13 });
    return V.svg(196, o);
  },
  sp_home: () => { const src = 'owner(rex, ann).\ncity(ann, oslo).\nhome(D, C) :- owner(D, P), city(P, C).', bin = S.binarise(src), code = W.clauseListing(bin.split('\n').at(-1)); return [bin, '', 'the code of the last clause:', '', code].join('\n'); },
  // the plan of the recursive path rule, step by step
  sp_plan: () => { const p = D.program(K.GRAPH + K.PATH), plan = S.plansOf(p)[0].loop[0], names = {}, rows = plan.steps.map((s, k) => { const goal = plan.rule.body[plan.order[k]], gives = goal.args.map((a, c) => a.var && !(a.var in names) ? (names[a.var] = `${S.LETTER[k]}[${c}]`, `${a.var} = ${names[a.var]}`) : '').filter(Boolean); return `${pad(S.LETTER[k], 5)}${pad(D.showGoal(goal), 12)}${pad(`${s.rel}.${s.from}: ${s.find.length ? s.find.map(([c, q]) => `column ${c} = ${S.cell(q)}`).join(', ') : 'all rows'}`, 28)}${gives.join(', ')}`; }); return [plan.rule.text, '', `${pad('row', 5)}${pad('goal', 12)}${pad('where the rows come from', 28)}what they give`, ...rows, `add  ${D.showGoal(plan.rule.head)}   [${plan.row.map(S.cell).join(', ')}]`].join('\n'); },
  // the plan as the object that follow and codeFor read, and one step with a comparison
  sp_object: () => { const show = (o) => JSON.stringify(o).replace(/"(\w+)":/g, '$1: ').replace(/"/g, "'").replace(/,(?=\S)/g, ', ').replace(/^\{/, '{ ').replace(/\}$/, ' }'), p = S.plansOf(D.program(K.GRAPH + K.PATH))[0].loop[0], loop = S.plansOf(D.program('edge(a,a).\nloop(X) :- edge(X,X).'))[0].first[0]; return [`steps: [${p.steps.map(show).join(',\n        ')}]`, `rel: '${p.rel}', row: ${show(p.row)}`, '', `${loop.rule.text}   its step and its line of code`, show(loop.steps[0]), S.codeFor(loop)[0]].join('\n'); },
  // near on the site with n = 5, goal by goal: what is counted
  sp_count: () => {
    const q = D.program(K.near(5)), db = D.load(q, globalThis.Joins.relation), rule = q.rules[0], x = globalThis.Joins.explain(rule.body, rule.body.map((g) => db.get(g.rel))), begun = (i) => i === 0 ? 1 : x.steps[i - 1].fits, line = (a) => [pad(a[0], 14), lpad(a[1], 6), lpad(a[2], 6), lpad(a[3], 9), '   ', pad(a[4], 24), lpad(a[5], 5)].join('').trimEnd(), out = [line(['goal', 'begun', 'rows', 'lookups', 'questions', 'sum'])]; let ask = 0, work = 0;
    x.steps.forEach((s, i) => { const k = s.goal.args.length, n = begun(i) * (1 + k) + s.rows * k; ask += n; work += s.lookups + s.rows; out.push(line([D.showGoal(s.goal), begun(i), s.rows, s.lookups, `${begun(i)} · ${1 + k} + ${s.rows} · ${k}`, n])); }); const h = rule.head.args.length; ask += x.matches * (1 + h); work += x.matches; out.push(line([D.showGoal(rule.head), x.matches, '', '', `${x.matches} · ${1 + h}`, x.matches * (1 + h)])); const r = S.run(q, 'rule'); if (r.asked !== ask || r.work !== work) throw new Error('the count by hand differs'); return [...out, '', `questions ${ask}`, `work      ${work} = ${r.lookups} lookups + ${r.rows} rows + ${r.added} rows handed to add`].join('\n');
  },
  sp_near: () => S.generate(D.program(K.near(5))).text,
  sp_path: () => S.generate(D.program(K.GRAPH + K.PATH)).text,
};
