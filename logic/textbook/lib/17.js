// lib/17.js: demand for Engine D. A program and a query become a new program that computes only what the query asks for.
// The output has the shape of lib/12.md, so the evaluators of Chapters 12 to 15 run it unchanged. Notes for later authors: lib/17.md.
// Lines ending in //# check or name things for the figures; the listings leave them out.
const Demand = (() => {
const { Problem, varsIn, toGoal, match, showGoal, showValue } = Datalog;

/* ------------------------------------------------------------------ adornments */
//@region dm_adorned
const adornment = (goal, known) =>        // one letter for each argument
  goal.args.map((t) => t.var && !known.has(t.var) ? 'f' : 'b').join('');

const named = (rel, ad) => ad ? `${rel}_${ad}` : rel;

function adorned(goal, known) {           // path(X,Y) with X known: path_bf(X,Y)
  const ad = adornment(goal, known);
  return { ...goal, rel: named(goal.rel, ad), of: goal.rel, ad };
}

const callOf = (goal) =>                  // the call for path_bf(X,Y): ask_path_bf(X)
  ({ rel: `ask_${goal.rel}`, args: goal.args.filter((_, i) => goal.ad[i] === 'b') });
//@end

//@region dm_adorn
function adorn(program, query, derived = program.derived) {
  const start = adorned(query, new Set()), rules = [];
  const asked = new Map([[start.rel, start]]);
  for (const { of, ad } of asked.values())      // the loop also visits what it adds
    for (const rule of program.rules) {
      if (rule.head.rel !== of) continue;
      const copy = adornRule(rule, ad, derived);
      rules.push(copy);
      for (const goal of copy.body) if (goal.of) asked.set(goal.rel, goal);
    }
  return { query: start, rules };
}

function adornRule(rule, ad, derived) {   // a copy of the rule for calls of the kind ad
  const head = { ...rule.head, rel: named(rule.head.rel, ad), of: rule.head.rel, ad };
  const known = new Set(varsIn(callOf(head)));  // the call gives these a value
  const body = [];
  for (const goal of rule.body) {               // from left to right
    body.push(derived.has(goal.rel) ? adorned(goal, known) : goal);
    if (!goal.negated)                          // and so does each goal without \+
      for (const name of varsIn(goal)) known.add(name);
  }
  return { ...rule, head, body };
}
//@end

/* ------------------------------------------------------------------ calls as rows */
//@region dm_magic
function magic({ query, rules }) {
  const out = [];
  for (const rule of rules) {
    const { head, body } = rule;
    body.forEach((goal, i) => {           // what the rule asks: one rule per derived goal
      if (goal.of)
        out.push({ head: callOf(goal), body: [callOf(head), ...body.slice(0, i)] });
    });
    out.push({ ...rule, body: [callOf(head), ...body] });    // what the rule answers
  }
  return { start: callOf(query), rules: out };
}
//@end

//@region dm_supplementary
function supplementary({ query, rules }) {
  const out = [];
  rules.forEach((rule, n) => {
    const { head, body } = rule;
    let before = [callOf(head)];          // goals that stand for all matched so far
    body.forEach((goal, i) => {
      if (goal.of) {
        if (before.length > 1) {          // a join: store its rows, and go on from them
          const rows = { rel: `sup_${n + 1}_${i}`, args: stillNeeded(before, rule, i) };
          out.push({ head: rows, body: before });
          before = [rows];
        }
        out.push({ head: callOf(goal), body: before });
      }
      before = [...before, goal];
    });
    out.push({ ...rule, body: before });
  });
  return { start: callOf(query), rules: out };
}

function stillNeeded(before, rule, i) {   // the variables used from goal i on
  const later = new Set([rule.head, ...rule.body.slice(i)].flatMap(varsIn));
  for (const c of rule.calc || []) inCalc(c).forEach((v) => later.add(v));                                 //#
  const seen = new Set(before.flatMap(varsIn));
  return [...seen].filter((name) => later.has(name)).map((name) => ({ var: name }));
}
//@end

/* ------------------------------------------------------------------ what the listings leave out */
const inExpr = (e) => e.var ? [e.var] : e.op ? e.args.flatMap(inExpr) : [];
const inCalc = (c) => c.set ? [c.set, ...inExpr(c.expr)] : [...inExpr(c.left), ...inExpr(c.right)];
const open = (v) => /^_\d*$/.test(v);

// The program before the rewriting. Facts of a derived relation move to an input relation of their own, p_given, with a rule that copies them,
// so that calls restrict them too. A negated goal moves to the right until the goals before it give all its variables a value.
function prepare(program) {
  const both = [...program.derived].filter((rel) => program.facts.some((f) => f.rel === rel)), arity = new Map(program.arity), input = new Set(program.input);
  const facts = program.facts.map((f) => both.includes(f.rel) ? { ...f, rel: `${f.rel}_given` } : f);
  const copies = both.map((rel) => { const args = Array.from({ length: arity.get(rel) }, (_, i) => ({ var: `V${i + 1}` })), merge = program.merges && program.merges.get(rel); arity.set(`${rel}_given`, args.length); input.add(`${rel}_given`); return { head: { rel, args, ...(merge ? { merge } : {}) }, body: [{ rel: `${rel}_given`, args }], calc: [] }; });
  const rules = program.rules.map((rule) => {
    if (!rule.body.some((g) => g.negated)) return rule;
    const body = [], known = new Set(); let waiting = [];
    const settle = () => { waiting = waiting.filter((g) => { if (varsIn(g).some((v) => !open(v) && !known.has(v))) return true; body.push(g); return false; }); };
    for (const g of rule.body) { if (g.negated) waiting.push(g); else { body.push(g); varsIn(g).forEach((v) => known.add(v)); } settle(); }
    return { ...rule, body: [...body, ...waiting] };
  });
  return { ...program, facts, arity, input, rules: [...rules, ...copies] };
}

//@region dm_whole
function whole(program) {                 // relations that are computed completely
  const rests = Datalog.restsOn(program), out = new Set();
  for (const { body } of program.rules)
    for (const goal of body)
      if (goal.negated && rests.has(goal.rel))        // and all that they rest on
        for (const rel of rests.get(goal.rel)) out.add(rel);
  for (const rel of (program.merges || new Map()).keys()) for (const r of rests.get(rel) || []) out.add(r);    //#
  return out;
}
//@end

// rules and facts as a program again: numbered, with text, without rules that only repeat a goal of their body, and without doubles
const showCalc = (c) => c.set ? null : c.text;
const showRule = (r) => { const head = r.source && r.head.merge ? r.source : showGoal(r.head), body = [...r.body.map((g) => (g.negated ? '\\+ ' : '') + showGoal(g).replace(/\b_\d+\b/g, '_')), ...(r.calc || []).map(showCalc).filter(Boolean)]; return `${head}${body.length ? ` :- ${body.join(', ')}` : ''}.`; };
function assemble(program, parts, start, keep) {
  const rules = [], seen = new Set(), arity = new Map(), note = (g) => { arity.set(g.rel, g.args.length); return g; };
  if (start) note(start);
  for (const part of parts) {
    const head = part.head, r = { ...part, head, body: [...part.body], calc: part.calc || [] }, text = showRule(r) + JSON.stringify(r.calc);
    if (r.body.some((g) => !g.negated && showGoal(g) === showGoal(head)) || seen.has(text)) continue;
    seen.add(text); [head, ...r.body].forEach(note);
    rules.push({ ...r, n: rules.length + 1, text: r.text && r.whole ? r.text : showRule(r), vars: [...new Set([head, ...r.body].flatMap(varsIn))].filter((v) => !open(v)), kind: r.whole ? 'whole' : /^ask_/.test(head.rel) ? 'ask' : /^sup_/.test(head.rel) ? 'store' : 'answer' });
  }
  const derived = new Set(rules.map((r) => r.head.rel)), facts = program.facts.filter((f) => arity.has(f.rel) || keep.has(f.rel));
  if (start) { facts.unshift({ rel: start.rel, row: start.args.map((t) => t.value), line: 1 }); }
  for (const f of facts) arity.set(f.rel, f.row.length);
  const out = { rules, facts, arity, derived, input: new Set([...arity.keys()].filter((r) => !derived.has(r))) };
  if (program.merges) Object.assign(out, { merges: new Map([...program.merges].filter(([r]) => derived.has(r))), merge: program.merge });
  return out;
}

/* ------------------------------------------------------------------ the operations that the text names */
const read = (p) => typeof p !== 'string' ? p : /\\\+|\bcount\(|\bsum\(|\bmin\(|\bmax\(|\bsame\(|[<>]|\bis\b|=/.test(p) ? Strata.program(p) : Datalog.program(p);
function readQuery(q) {                          // 'path(a, Y)' or a goal
  if (typeof q !== 'string') return q;
  const { goals } = L.parseQuery(q.trim().replace(/^\?-/, '').replace(/\.\s*$/, ''));
  if (goals.length !== 1) throw new Problem('a query is one goal here. Give a longer one a rule of its own');
  return toGoal(goals[0], 1);
}

// The rewritten program, with two more fields: query (the goal whose relation holds the answers) and of (its name in the source).
function rewrite(source, q, { supplementary: store = false, whole: full } = {}) {
  const program = read(source), query = readQuery(q);
  if (!program.arity.has(query.rel)) throw new Problem(`the program has no relation ${query.rel}`);
  if (program.arity.get(query.rel) !== query.args.length) throw new Problem(`${query.rel} has ${program.arity.get(query.rel)} arguments`);
  const rests = Datalog.restsOn(program), complete = new Set(full || whole(program));
  for (const rel of [...complete]) for (const r of rests.get(rel) || []) complete.add(r);
  const used = (parts) => { const need = new Set(parts.flatMap((r) => r.body.map((g) => g.rel)).filter((r) => complete.has(r))); for (const r of [...need]) rests.get(r).forEach((x) => need.add(x)); return need; };
  const originals = (need) => program.rules.filter((r) => need.has(r.head.rel)).map((r) => ({ ...r, whole: true }));
  if (!program.derived.has(query.rel) || complete.has(query.rel)) { const need = new Set(rests.get(query.rel) || [query.rel]); return Object.assign(assemble(program, originals(need), null, need), { query }); }
  const ready = prepare(program), derived = new Set([...program.derived].filter((r) => !complete.has(r)));
  const copies = adorn(ready, query, derived), { start, rules } = (store ? supplementary : magic)(copies), need = used(rules);
  const given = { ...ready, facts: [...ready.facts, ...program.facts.filter((f) => need.has(f.rel))] };      // whole relations keep their facts under their own name
  return Object.assign(assemble(given, [...originals(need), ...rules], start, need), { query: copies.query, copies });
}

// What a run costs in the units of Chapters 12 and 13: rule matches, new facts, row tests (no index), and work (lookups and row tests, planned index join).
function cost(source, q, { full = false, supplementary, whole, max } = {}) {
  const program = full ? read(source) : rewrite(source, q, { supplementary, whole }), run = (parts) => engine(program).record(program, { keep: false, ...(max ? { max } : {}), ...parts }).count;
  const plain = run({}), { lookups, tests } = Joins.measure(() => run(Joins.ways['index, planned']));
  return { facts: plain.facts, matches: plain.matches, tests: plain.tests, rounds: plain.rounds, work: lookups + tests };
}

const answersIn = (db, query) => [...(db.get(query.rel) || [])].filter((row) => match(query, row, {}));     // the rows that fit the query
const engine = (program) => program.merges ? Strata : Datalog;
// Runs the rewritten program (or, with full: true, the program as it is) and keeps the rows that fit the query.
function solve(source, q, { full = false, supplementary, whole, ...options } = {}) {
  const program = full ? read(source) : rewrite(source, q, { supplementary, whole }), query = full ? readQuery(q) : program.query;
  const run = engine(program).record(program, options), sizes = new Map([...run.db].filter(([rel]) => program.derived.has(rel) || /^ask_/.test(rel)).map(([rel, rows]) => [rel, rows.size]));
  return { ...run, query, answers: answersIn(run.db, query), sizes };
}

// The rows of all magic predicates as calls: ask_path_bf(a) is path(a,_). The same texts as Tabling.showGoal gives for tables.
const splitName = (rel) => { const m = rel.match(/^ask_(.*?)(?:_([bf]+))?$/); return { of: m[1], ad: m[2] || '' }; };
const showCall = (rel, row) => { const { of, ad } = splitName(rel); let i = 0; return ad ? `${of}(${[...ad].map((c) => c === 'b' ? showValue(row[i++]) : '_').join(',')})` : of; };
const calls = (db) => [...db].filter(([rel]) => /^ask_/.test(rel)).flatMap(([rel, rows]) => [...rows].map((row) => showCall(rel, row)));
const showProgram = (p) => [...p.facts.map((f) => `${Datalog.showRow(f.rel, f.row)}.`), ...p.rules.map((r) => r.text)].join('\n') + '\n';

return { adornment, adorned, adorn, adornRule, callOf, magic, supplementary, whole, prepare, rewrite, solve, cost, answersIn, calls, showCall, splitName, showRule, showProgram, readQuery, read };
})();
globalThis.Demand = Demand;
