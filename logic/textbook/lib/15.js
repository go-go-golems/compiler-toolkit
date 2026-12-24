// lib/15.js: negated goals, aggregates, merging columns and explanations for Engine D. It extends lib/12.js through its seams.
// Lines ending in //# check or record; the build leaves them out of the listings.
const Strata = (() => {
const { Problem, match, build, toGoal, showRow, showGoal } = Datalog;
const last = (row) => row[row.length - 1], keyOf = (row) => JSON.stringify(row.slice(0, -1));

//@region ng_merges
const MERGES = {                       // each one is the merge of a semilattice (§15.9)
  min: (a, b) => Math.min(a, b),
  max: (a, b) => Math.max(a, b),
  same: (a, b) => a === b ? a : 'many',         // the one value, or a note that there were several
};
//@end
const TOTALS = { count: true, sum: true };     // one contribution for each rule match: only after recursion

/* ------------------------------------------------------------------ reading a program */
// A program has the shape of lib/12.md, with these additions:
//   a goal in a body may be negated: { rel, args, negated: true }
//   rule.calc (taken out of rule.body): what is computed and compared once the goals are matched, in an order that works: { set: 'X', expr } or { op: '<', left, right }
//   head.merge: 'min' | 'max' | 'same' | 'count' | 'sum' | a name from options.merges; program.merges: relation -> that name
//   an expression is { var }, { value } or { op, args }
const COMPARE = { '<': (a, b) => a < b, '>': (a, b) => a > b, '=<': (a, b) => a <= b, '>=': (a, b) => a >= b, '=:=': (a, b) => a === b, '=\\=': (a, b) => a !== b, '\\=': (a, b) => a !== b };
const APPLY = { '+': (a, b) => a + b, '-': (a, b) => b === undefined ? -a : a - b, '*': (a, b) => a * b, min: Math.min, max: Math.max };
const showExpr = (e) => e.var || (e.op ? (/^m/.test(e.op) ? `${e.op}(${e.args.map(showExpr).join(',')})` : e.args.length === 1 ? `-${showExpr(e.args[0])}` : e.args.map((a) => a.op && !/^m/.test(a.op) && e.op !== '+' ? `(${showExpr(a)})` : showExpr(a)).join(e.op)) : Datalog.showValue(e.value));

function toExpr(t, line) {
  if (t.type === 'var') { if (t.name === '_') throw new Problem('_ has no value to compute with', line); return { var: t.name }; }
  if (t.type === 'con') return { value: t.value };
  if (!APPLY[t.name] || t.args.length > 2 || (t.args.length === 1 && t.name !== '-')) throw new Problem(`${L.show(t)} cannot be computed: use +, -, *, min(A,B) or max(A,B)`, line);
  const e = { op: t.name, args: t.args.map((a) => toExpr(a, line)) };
  return e.args.every((a) => a.value !== undefined) ? { value: valueOf(e, {}) } : e;
}
function valueOf(e, env) {
  if (e.var) return env[e.var];
  if (!e.op) return e.value;
  const v = e.args.map((a) => valueOf(a, env)), bad = v.find((x) => typeof x !== 'number');
  if (bad !== undefined) throw new Problem(`${showExpr(e)} needs numbers, but one value is ${bad}`);
  return APPLY[e.op](...v);
}
const inExpr = (e) => e.var ? [e.var] : e.op ? e.args.flatMap(inExpr) : [];

function program(src, { merges = {} } = {}) {
  const known = { ...MERGES, ...merges }, isMerge = (t) => t.type === 'cmp' && t.args.length === 1 && (known[t.name] || TOTALS[t.name]);
  const goal = (t, line, anon) => {                   // the hook that lib/12.js offers: other kinds of goal become objects of our own
    if (t.type === 'cmp' && t.name === '\\+') { const g = t.args[0]; if (g.type === 'cmp' && ([',', ';', '\\+'].includes(g.name) || COMPARE[g.name])) throw new Problem('\\+ takes one goal that names a relation. Give a longer condition a relation of its own', line); return { ...toGoal(g, line, anon), negated: true }; }
    if (t.type === 'cmp' && t.args.length === 2 && COMPARE[t.name]) return { args: [], op: t.name, left: toExpr(t.args[0], line), right: toExpr(t.args[1], line), text: L.show(t) };
    if (t.type === 'cmp' && t.args.length === 2 && t.name === 'is') { if (t.args[0].type !== 'var') throw new Problem('the left side of is must be a variable', line); return { args: [], set: t.args[0].name, expr: toExpr(t.args[1], line), text: L.show(t) }; }
    if (t.type !== 'cmp' || !/^[a-z]/.test(t.name) || !t.args.some((a) => a.type === 'cmp')) return undefined;
    let merge; const exprs = new Map(), args = t.args.map((a, i) => {
      if (a.type !== 'cmp') return a;
      if (isMerge(a)) { if (i < t.args.length - 1) throw new Problem(`${L.show(a)} must stand in the last column`, line); merge = a.name; a = a.args[0]; if (merge === 'count') { exprs.set(i, { count: toExpr(a, line) }); return L.con(1); } if (a.type !== 'cmp') return a; }
      if (a.name === '.' || a.name === '[]' || (!APPLY[a.name] && a.name !== ',')) throw new Problem(`${L.show(a)} is a term inside a term. In Datalog every argument is a constant or a variable`, line);
      const e = toExpr(a, line); if (e.value !== undefined) return L.con(e.value); const v = L.mkvar(`_${++anon.n}`); exprs.set(i, { expr: e, name: v.name }); return v;
    });
    const g = toGoal({ ...t, args }, line, anon); return { ...g, merge, exprs, text: L.show(t) };
  };
  const p = Datalog.program(src, { goal, allowUnsafe: true }), kinds = new Map(), open = (v) => /^_\d*$/.test(v);
  for (const r of p.rules) {
    const say = (m) => { throw new Problem(m, r.line); }, head = r.head, calc = r.body.filter((g) => g.rel === undefined);
    if (head.negated || head.rel === undefined) say('a head must be a relation without \\+');
    const inBody = r.body.find((g) => g.merge || (g.exprs && g.exprs.size)); if (inBody) say(`${inBody.text}: min, count and arithmetic belong in the head`);
    for (const x of (head.exprs || new Map()).values()) if (x.expr) calc.push({ set: x.name, expr: x.expr });
    r.body = r.body.filter((g) => g.rel !== undefined);
    const bound = new Set(r.body.filter((g) => !g.negated).flatMap(Datalog.varsIn)), needs = (c) => c.set ? inExpr(c.expr) : [...inExpr(c.left), ...inExpr(c.right)];
    r.calc = []; while (calc.length) { const i = calc.findIndex((c) => needs(c).every((v) => bound.has(v))); if (i < 0) { const v = calc.flatMap(needs).find((q) => !bound.has(q)); say(`not safe: ${v} is needed for a computation, and no goal gives it a value`); } const [c] = calc.splice(i, 1); if (c.set) bound.add(c.set); r.calc.push(c); }
    for (const g of r.body) if (g.negated) for (const v of Datalog.varsIn(g)) if (!open(v) && !bound.has(v)) say(`not safe: ${v} occurs in \\+ ${showGoal(g)} and in no goal that can give it a value`);
    const counted = head.exprs && [...head.exprs.values()].find((x) => x.count); if (counted) for (const v of inExpr(counted.count)) if (!bound.has(v)) say(`not safe: ${v} is counted, and no goal gives it a value`);
    const loose = Datalog.varsIn(head).find((v) => !bound.has(v)); if (loose) say(r.body.length ? `not safe: ${loose} occurs in the head and in no goal that can give it a value` : `not safe: a fact with the variable ${loose}`);
    if (!kinds.has(head.rel)) kinds.set(head.rel, head.merge); else if (kinds.get(head.rel) !== head.merge) say(`the rules for ${head.rel} disagree about its last column: ${kinds.get(head.rel) || 'no aggregate'} and ${head.merge || 'no aggregate'}`);
    r.vars = [...new Set([...r.vars, ...bound])].filter((v) => !open(v)); r.head = { rel: head.rel, args: head.args, ...(head.merge ? { merge: head.merge } : {}) };
  }
  p.merges = new Map([...kinds].filter(([, m]) => m)); p.merge = known;
  for (const f of p.facts) if (TOTALS[p.merges.get(f.rel)]) throw new Problem(`${f.rel} is computed by ${p.merges.get(f.rel)}, so it cannot have facts as well`, f.line);
  return p;
}
const read = (p) => typeof p === 'string' ? program(p) : p;

/* ------------------------------------------------------------------ matching a body with negated goals */
//@region ng_complete
function* complete(rule, sources, join) {        // every env that makes the whole body hold
  const plain = rule.body.flatMap((goal, i) => goal.negated ? [] : [i]);
  const envs = join(plain.map((i) => rule.body[i]), plain.map((i) => sources[i]));
  for (const matched of envs) {                  // first the goals that find rows,
    const env = calculate(rule.calc, matched);   // then arithmetic and comparisons,
    if (env && rule.body.every((goal, i) =>      // and the negated goals at the end
      !goal.negated || absent(goal, sources[i], env))) yield env;
  }
}

function absent(goal, source, env) {             // true if no row fits the goal
  for (const row of source) if (match(goal, row, env)) return false;
  return true;
}
//@end

//@region ng_join
function joinFor(program, join) {                // what the evaluator gets as its join
  const ruleOf = new Map(program.rules.map((rule) => [rule.body, rule]));
  return (body, sources) => complete(ruleOf.get(body), sources, join);
}
//@end

function calculate(calc, env) {                  // env with the computed variables, or null if a comparison fails
  for (const c of calc) {
    if (!c.set) { const a = valueOf(c.left, env), b = valueOf(c.right, env); if (c.op !== '\\=' && (typeof a !== 'number' || typeof b !== 'number')) throw new Problem(`${c.text} compares numbers, but one side is ${typeof a === 'number' ? b : a}`); if (!COMPARE[c.op](a, b)) return null; continue; }
    const v = valueOf(c.expr, env); if (env[c.set] === undefined) env = { ...env, [c.set]: v }; else if (env[c.set] !== v) return null;
  }
  return env;
}

/* ------------------------------------------------------------------ relations whose last column is computed */
//@region ng_cells
class Cells {                        // one row for each key, that is, for all columns but the last
  constructor(arity, merge, best = new Map()) {
    this.arity = arity;
    this.merge = merge;
    this.best = best;                // key -> value: the best so far, shared by old, delta, next
    this.rows = new Map();           // key -> row: what this part holds
  }
  get size() { return this.rows.size; }
  has(row) {                         // does the best value already say as much?
    const best = this.best.get(keyOf(row));
    return best !== undefined && this.merge(best, last(row)) === best;
  }
  add(row) {                         // true if the best value got better
    const key = keyOf(row), better = !this.has(row), mine = this.rows.get(key);
    const known = better ? this.best.get(key) : mine && last(mine);
    const value = known === undefined ? last(row) : this.merge(known, last(row));
    this.rows.set(key, [...row.slice(0, -1), value]);
    if (better) this.best.set(key, value);
    return better;
  }
  empty() { return new Cells(this.arity, this.merge, this.best); }
  [Symbol.iterator]() { return this.rows.values(); }
}
//@end

//@region ng_totals
class Totals {                       // for count and sum: one row for each group
  constructor(arity) { this.arity = arity; this.rows = new Map(); }  // group -> row
  get size() { return this.rows.size; }
  has(row) { return false; }         // no match is "known already": every one counts
  add(row) {                         // the last column of the row is added to the total
    const key = keyOf(row), mine = this.rows.get(key);
    if (typeof last(row) !== 'number') throw new Problem(`sum needs numbers, but one value is ${last(row)}`);   //#
    this.rows.set(key, [...row.slice(0, -1), (mine ? last(mine) : 0) + last(row)]);
    return true;
  }
  empty() { return new Totals(this.arity); }
  [Symbol.iterator]() { return this.rows.values(); }
}
//@end
// the exact row, also in a relation whose last column merges (Cells.has asks for "at least as good")
const holds = (relation, row) => relation instanceof Cells || relation instanceof Totals ? relation.rows.has(keyOf(row)) && last(relation.rows.get(keyOf(row))) === last(row) : relation.has(row);

/* ------------------------------------------------------------------ which order is allowed */
//@region ng_stratify
function stratify(program) {               // the components of §12.9, or a Problem
  const groups = Datalog.components(program);
  for (const { rels, rules } of groups)
    for (const rule of rules) {
      const why = objection(rule, rels, program);
      if (why) throw new Problem(`rule ${rule.n}: ${why}`, rule.line);
    }
  return groups;
}

function objection(rule, rels, program) {  // what speaks against a rule while rels grow
  const growing = rule.body.filter((goal) => rels.includes(goal.rel));
  const asked = growing.find((goal) => goal.negated);
  if (asked) return `\\+ ${asked.rel} is asked while ${asked.rel} is still growing`;
  return tooEarly(rule, growing) || unsteady(rule, growing, program);                                      //#
}
//@end

//@region ng_tooearly
function tooEarly(rule, growing) {         // the same for a count or a sum in the head
  if (growing.length && TOTALS[rule.head.merge])
    return `${rule.head.merge} is taken while ${growing[0].rel} is still growing`;
}
//@end

const isStratified = (p) => { try { stratify(p); return true; } catch (e) { if (!(e instanceof Problem)) throw e; return false; } };

// How does an expression move when the variables of dirs move? 1: with them, -1: against them, 0: not at all, NaN: cannot be told.
const mix = (a, b) => a === 0 ? b : b === 0 || a === b ? a : NaN;
function slope(e, dirs) {
  if (e.var) return dirs.get(e.var) || 0;
  if (!e.op) return 0;
  const s = e.args.map((a) => slope(a, dirs));
  if (e.op === '-') return s.length === 1 ? -s[0] : mix(s[0], -s[1]);
  if (e.op === '*') { const k = e.args.findIndex((a) => a.value !== undefined); return s[0] === 0 && s[1] === 0 ? 0 : k < 0 ? NaN : Math.sign(e.args[k].value) * s[1 - k]; }
  return mix(s[0], s[1]);
}
// A rule may read a merging column that still grows only if a better value never takes a conclusion back (§15.10). Returns a reason, or undefined.
function unsteady(rule, growing, program) {
  for (const goal of growing) {
    const m = program.merges.get(goal.rel); if (!m || TOTALS[m]) continue;      // a growing count is refused at its own rule
    const v = goal.args[goal.args.length - 1].var, name = `the last column of ${goal.rel}`;
    if (!v) return `${showGoal(goal)} asks for one exact value while ${name} may still change`;
    if (/^_\d*$/.test(v)) continue;
    if (rule.body.flatMap(Datalog.varsIn).filter((x) => x === v).length > 1) return `${v} must be equal in two places while ${name} may still change`;
    const down = { min: -1, max: 1 }, dv = down[m], dh = down[rule.head.merge], dirs = new Map([[v, 1]]), lost = `a later value of ${v} can take a conclusion back`;
    const bare = rule.head.merge === m && last(rule.head.args).var === v;
    if (!dv) { if (rule.calc.some((c) => (c.set ? inExpr(c.expr) : [...inExpr(c.left), ...inExpr(c.right)]).includes(v)) || rule.head.args.slice(0, -1).some((a) => a.var === v) || (last(rule.head.args).var === v && !bare)) return lost; continue; }
    for (const c of rule.calc) {
      if (c.set) { dirs.set(c.set, slope(c.expr, dirs)); continue; }
      const s = mix(slope(c.left, dirs), -slope(c.right, dirs)), want = /^=?<$/.test(c.op) ? -dv : /^>=?$/.test(c.op) ? dv : 0;
      if (s !== 0 && s !== want) return lost;
    }
    if (rule.body.some((g) => g !== goal && Datalog.varsIn(g).some((x) => dirs.get(x)))) return lost;
    if (rule.head.args.slice(0, -1).some((a) => a.var && dirs.get(a.var))) return lost;
    const s = slope(last(rule.head.args), dirs); if (s !== 0 && !(dh && s === dv * dh)) return lost;
  }
  return undefined;
}

function layers(p) {                              // relation -> number of its layer; input relations are in layer 0
  const at = new Map([...p.input].map((rel) => [rel, 0]));
  for (const { rels, rules } of stratify(p)) { const n = Math.max(0, ...rules.flatMap((r) => r.body.map((g) => (rels.includes(g.rel) ? 0 : at.get(g.rel)) + (g.negated || TOTALS[r.head.merge] ? 1 : 0)))); rels.forEach((r) => at.set(r, n)); }
  return at;
}

/* ------------------------------------------------------------------ the evaluator: Chapter 12's, with four parts replaced */
function seams(program, { join = Datalog.join, relation = (name, n) => new Datalog.Relation(n), assumed, ...more } = {}) {
  const kind = (name) => program.merges.get(name);
  const run = joinFor(program, join), seen = (body, sources) => assumed ? sources.map((s, i) => body[i].negated ? assumed.get(body[i].rel) : s) : sources;     // assumed: what negated goals are tested against
  return { ...more,
    components: more.components || (assumed ? Datalog.components : stratify),
    versions: (rule, growing) => (more.versions || Datalog.versions)(rule, growing).filter((v) => !v.some((x, i) => x === 'delta' && rule.body[i].negated)),
    relation: (name, n) => TOTALS[kind(name)] ? new Totals(n) : kind(name) ? new Cells(n, program.merge[kind(name)]) : relation(name, n),
    join: (body, sources) => run(body, seen(body, sources)),
  };
}
const evaluate = (p, parts) => { p = read(p); return Datalog.seminaive(p, seams(p, parts)); };
function record(p, { method, keep, max, maxTests, ...parts } = {}) { p = read(p); return Datalog.record(p, { keep, max, maxTests, ...seams(p, parts) }); }
// what one rule gives when it is applied once to the rows of db as they are now
const consequences = (rule, db) => [...complete(rule, rule.body.map((g) => db.get(g.rel)), Datalog.join)].map((env) => build(rule.head, env));

/* ------------------------------------------------------------------ the well-founded model */
const nothing = (p) => new Map([...p.arity].map(([name, n]) => [name, new Datalog.Relation(n)]));
const sizeOf = (db) => [...db.values()].reduce((n, relation) => n + relation.size, 0);
const noMerges = (p) => { if (p.merges.size) throw new Problem(`this model is only built for programs without count, sum, min or max, and ${[...p.merges.keys()][0]} uses ${[...p.merges.values()][0]}`); };

//@region ng_wellfounded
function assuming(program, assumed) {      // the rows that follow if \+ g means: not in assumed
  return Datalog.seminaive(program, seams(program, { assumed }));
}

function wellFounded(program) {
  noMerges(program);                                                                                       //#
  let sure = nothing(program);             // no fact is assumed yet
  let possible = assuming(program, sure);
  const steps = [{ assumed: sure, gives: possible, kind: 'possible' }];                                    //#
  for (;;) {
    const more = assuming(program, possible);
    steps.push({ assumed: possible, gives: more, kind: 'sure' });                                          //#
    if (sizeOf(more) === sizeOf(sure)) return Object.assign({ sure, possible }, { steps });                //#
    if (sizeOf(more) === sizeOf(sure)) return { sure, possible };
    sure = more;
    possible = assuming(program, sure);
    steps.push({ assumed: sure, gives: possible, kind: 'possible' });                                      //#
  }
}
//@end
const status = ({ sure, possible }, rel, row) => sure.get(rel).has(row) ? 'true' : possible.get(rel).has(row) ? 'undefined' : 'false';

/* ------------------------------------------------------------------ stable models and grounding */
const rowsOf = (db) => [...db].flatMap(([rel, rows]) => [...rows].map((row) => ({ rel, row })));
const equal = (a, b) => sizeOf(a) === sizeOf(b) && rowsOf(a).every(({ rel, row }) => b.get(rel).has(row));
const plus = (db, more) => { const out = new Map([...db].map(([rel, rows]) => { const r = new Datalog.Relation(rows.arity); for (const row of rows) r.add(row); return [rel, r]; })); for (const { rel, row } of more) out.get(rel).add(row); return out; };

const undefinedFacts = ({ sure, possible }) => rowsOf(possible).filter(({ rel, row }) => !sure.get(rel).has(row));
//@region ng_stable
const isStable = (program, guess) => equal(assuming(program, guess), guess);

function stableModels(program) {
  const bounds = wellFounded(program), open = undefinedFacts(bounds), models = [];
  if (open.length > stableModels.limit) throw new Problem(`${open.length} facts are undefined. Trying all sets of them would take too long`);   //#
  for (let n = 0; n < 2 ** open.length; n++) {       // every subset of the undefined facts
    const guess = plus(bounds.sure, open.filter((_, i) => n >> i & 1));
    if (isStable(program, guess)) models.push(guess);
  }
  return models;
}
//@end
stableModels.limit = 12;

// The rule matches that are possible at all, as clauses without variables: { rule, head: 'win(a)', body: ['edge(a,b)'], absent: ['win(b)'] }
function ground(p) {
  p = read(p); noMerges(p); const none = nothing(p), possible = assuming(p, none), out = [], show = (g, env) => showGoal({ rel: g.rel, args: g.args }, env);
  for (const rule of p.rules) for (const env of complete(rule, rule.body.map((g) => (g.negated ? none : possible).get(g.rel)), Datalog.join)) out.push({ rule: rule.n, head: show(rule.head, env), body: rule.body.filter((g) => !g.negated).map((g) => show(g, env)), absent: rule.body.filter((g) => g.negated).map((g) => show(g, env)) });
  return out;
}
// Leave out what is decided: clauses that cannot fire, goals that hold in any case, clauses for facts that are sure (they become facts).
function simplify(clauses, { sure, possible }) {
  const yes = Datalog.factsOf(sure), maybe = Datalog.factsOf(possible), out = [], given = new Set();
  for (const c of clauses) {
    if (yes.has(c.head)) { if (!given.has(c.head)) { given.add(c.head); out.push({ ...c, body: [], absent: [] }); } continue; }
    if (c.absent.some((f) => yes.has(f)) || c.body.some((f) => !maybe.has(f))) continue;
    out.push({ ...c, body: c.body.filter((f) => !yes.has(f)), absent: c.absent.filter((f) => maybe.has(f)) });
  }
  return out;
}
const showClause = (c) => { const b = [...c.body, ...c.absent.map((f) => `\\+ ${f}`)]; return b.length ? `${c.head} :- ${b.join(', ')}.` : `${c.head}.`; };

/* ------------------------------------------------------------------ proof heights and explanations */
// The same program with one more column in every relation: the height of the lowest proof of the row, 0 for a given fact.
// Rows of a merging relation count only with their final value, which the input relations "final:…" hold.
function annotate(p, db) {
  const facts = p.facts.filter((f) => holds(db.get(f.rel), f.row)).map((f) => ({ ...f, row: [...f.row, 0] })), arity = new Map([...p.arity].map(([r, n]) => [r, n + 1])), merges = new Map([...p.arity.keys()].map((r) => [r, TOTALS[p.merges.get(r)] ? 'max' : 'min']));
  for (const rel of p.merges.keys()) { arity.set(`final:${rel}`, p.arity.get(rel)); for (const row of db.get(rel)) facts.push({ rel: `final:${rel}`, row }); }
  const rules = p.rules.map((r) => {
    const hs = [], body = r.body.map((g, i) => { if (!g.negated) hs.push({ var: `_h${i}` }); return { ...g, args: [...g.args, { var: g.negated ? `_${900 + i}` : `_h${i}` }] }; });
    const end = TOTALS[r.head.merge] ? { var: '_t' } : last(r.head.args), args = r.head.merge ? [...r.head.args.slice(0, -1), end] : r.head.args; if (r.head.merge) body.push({ rel: `final:${r.head.rel}`, args });
    const top = hs.length ? hs.reduce((a, b) => ({ op: 'max', args: [a, b] })) : { value: 0 };
    return { ...r, body, head: { rel: r.head.rel, args: [...args, { var: '_h' }], merge: merges.get(r.head.rel) }, calc: [...r.calc, { set: '_h', expr: { op: '+', args: [top, { value: 1 }] } }] };
  });
  return { rules, facts, arity, derived: p.derived, input: new Set([...arity.keys()].filter((r) => !p.derived.has(r))), merges, merge: MERGES };
}

function heights(p, parts) {                       // evaluates p: { program, noted, db (without heights), rows: relation -> rows with the height as last column }
  p = read(p); const db = evaluate(p, parts), noted = annotate(p, db), merged = new Set(); let rows = evaluate(noted, parts);
  // A final value may be the merge of several, such as many: no single match gives it. Such rows get height 0 and are explained by their parts.
  for (const rel of p.merges.keys()) for (const row of db.get(rel)) if (!rows.get(rel).rows.has(JSON.stringify(row))) { merged.add(showRow(rel, row)); noted.facts.push({ rel, row: [...row, 0] }); }
  if (merged.size) rows = evaluate(noted, parts);
  return { program: p, noted, db, rows, merged };
}

//@region ng_explain
function explain(run, rel, row) {              // a proof tree: { rel, row, height, rule, kids }
  const noted = run.rows.get(rel).rows.get(JSON.stringify(row));    // the row with its height
  if (!noted) return null;                     // not a row of the relation
  const height = last(noted);
  if (run.merged.has(showRow(rel, row))) return { rel, row, height, merged: true, kids: partsOf(rel, row, run) };                    //#
  if (height === 0) return { rel, row, height, kids: [] };          // a given fact
  const lower = (goal) => [...run.rows.get(goal.rel)].filter((r) => last(r) < height);
  for (const rule of run.noted.rules) {
    const env = rule.head.rel === rel && match(rule.head, noted, {});
    if (!env) continue;
    const goals = (body, sources) => Datalog.join(body, sources, env);
    for (const found of complete(rule, sourcesFor(rule, run, lower), goals))
      return { rel, row, height, rule: rule.n, kids: children(rule, found, run) };
  }
}
//@end
const sourcesFor = (rule, run, lower) => rule.body.map((g) => g.rel.startsWith('final:') || g.negated ? run.rows.get(g.rel) : lower(g));
// one subtree for each goal of the body; a count or a sum has one for each goal of each match
function children(rule, found, run) {
  const plain = run.program.rules[rule.n - 1], of = (env) => plain.body.map((g) => g.negated ? { rel: g.rel, absent: showGoal(g, env).replace(/\b_\d+/g, '_'), kids: [] } : explain(run, g.rel, build(g, env)));
  if (!TOTALS[plain.head.merge]) return [...of(found), ...plain.calc.filter((c) => !c.set).map((c) => ({ test: `${show(c.left, found)} ${c.op} ${show(c.right, found)}`, kids: [] }))];
  const key = plain.head.args.slice(0, -1).filter((a) => a.var).map((a) => a.var), env = Object.fromEntries(key.map((v) => [v, found[v]])), all = [...complete(plain, plain.body.map((g) => run.db.get(g.rel)), (b, s) => Datalog.join(b, s, env))];
  return all.flatMap(of);
}
const show = (e, env) => String(valueOf(e, env));
// the rows that contribute to a merged value, not explained any further
const partsOf = (rel, row, run) => run.program.rules.filter((q) => q.head.rel === rel).flatMap((q) => { const env = match({ rel, args: q.head.args.slice(0, -1) }, row.slice(0, -1), {}); return env ? [...complete(q, q.body.map((g) => run.db.get(g.rel)), (b, s) => Datalog.join(b, s, env))].flatMap((e) => q.body.filter((g) => !g.negated).map((g) => ({ rel: g.rel, row: build(g, e), height: last(run.rows.get(g.rel).rows.get(JSON.stringify(build(g, e)))), part: true, merged: run.merged.has(showRow(g.rel, build(g, e))), kids: [] }))) : []; });

function explainText(tree, given = 'given') {      // the tree as indented lines
  const lines = [], walk = (t, d) => { lines.push(['  '.repeat(d) + (t.test || (t.absent ? `\\+ ${t.absent}` : showRow(t.rel, t.row))), t.test ? 'holds' : t.absent ? 'no such row' : t.merged ? 'merged from several values' : t.part && t.height ? `height ${t.height}, has its own proof` : t.height ? `rule ${t.rule}, height ${t.height}` : given]); t.kids.forEach((k) => walk(k, d + 1)); };
  walk(tree, 0); const w = Math.max(...lines.map((l) => l[0].length)) + 4; return lines.map(([a, b]) => a.padEnd(w) + b).join('\n');
}

/* ------------------------------------------------------------------ testing a merge */
//@region ng_laws
function brokenLaw(merge, values) {         // the first law of a semilattice that fails, or null
  for (const a of values) {
    if (merge(a, a) !== a) return `merge(${a},${a}) is ${merge(a, a)}`;
    for (const b of values) {
      if (merge(a, b) !== merge(b, a)) return `the order of ${a} and ${b} matters`;
      for (const c of values)
        if (merge(merge(a, b), c) !== merge(a, merge(b, c)))
          return `the grouping of ${a}, ${b}, ${c} matters`;
    }
  }
  return null;
}
//@end

return { Problem, MERGES, TOTALS, program, complete, absent, calculate, valueOf, slope, Cells, Totals, holds, stratify, objection, unsteady, isStratified, layers, seams, evaluate, record, consequences, nothing, assuming, wellFounded, status, undecided: undefinedFacts, undefinedFacts, joinFor, isStable, stableModels, ground, simplify, showClause, equal, plus, rowsOf, sizeOf, annotate, heights, explain, explainText, brokenLaw };
})();
globalThis.Strata = Strata;
