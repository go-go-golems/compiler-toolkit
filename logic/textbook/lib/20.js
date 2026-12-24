// lib/20.js: terms, relations and equality in one store: union-find, tables with a key, rebuilding, rules matched as joins, extraction.
// It rests on Datalog (12), Joins (13), Storage (14) and Strata (15). Lines ending in //# count, record or limit; the build leaves them out.
const Equal = (() => {
const { Problem, Both } = Datalog, last = (row) => row[row.length - 1];
// A value in a row is a constant of the program (a name or a number) or a class number that the store has made: '#1', '#2', …
const isNumbered = (x) => typeof x === 'string' && x[0] === '#';

/* ------------------------------------------------------------------ classes and tables */
// The union-find of §14.7 with one change: a constant stays the representative of its class, and a number before a name.
class Classes extends Storage.UnionFind {
  unite(x, y) {
    let [a, b] = [this.enter(x), this.enter(y)]; if (a === b) return false;
    if (typeof a === 'number' && typeof b === 'number') throw new Problem(`the rules make ${a} and ${b} equal, so one of them is wrong`);
    const weigh = (r) => (typeof r === 'number' ? 2e9 : isNumbered(r) ? 0 : 1e9) + this.members.get(r).length;
    if (weigh(a) < weigh(b)) [a, b] = [b, a];
    this.parent.set(b, a); for (const m of this.members.get(b)) this.members.get(a).push(m); this.members.delete(b); return true;
  }
}

//@region eq_table
class Table {                          // rows, at most one for each key
  constructor(keys, merge) {
    this.keys = keys;                  // how many columns belong to the key
    this.merge = merge;                // (value, value) -> value, for the last column
    this.rows = new Map();             // the key as text -> row
    this.changed = new Set();          // keys of new or different rows, for §20.7
  }
  put(row) {                           // add a row; on a conflict, merge the two values
    const key = JSON.stringify(row.slice(0, this.keys)), known = this.rows.get(key);
    if (known) {
      const value = this.merge(last(known), last(row));
      if (value === last(known)) return known;
      row = [...row.slice(0, -1), value];
    }
    this.rows.set(key, row);
    this.changed.add(key);
    return row;
  }
}
//@end

//@region eq_store
class Store {
  constructor() {
    this.classes = new Classes();      // union-find
    this.tables = new Map();           // name -> Table
    this.made = 0;                     // how many class numbers have been given out
    this.stale = false;                // may there be rows with a name that was given up?
    this.count = { unions: 0, passes: 0, looked: 0, matches: 0 }; this.log = null;       //#
  }
  find(x) { return this.classes.find(x); }
  unite(x, y) {                        // returns the representative of both
    if (this.classes.unite(x, y)) this.stale = true, this.count.unions++;                //#
    else return this.find(x);                                                            //#
    if (this.log) this.log.push({ unite: [x, y], stays: this.find(x) });                 //#
    if (this.classes.unite(x, y)) this.stale = true;
    return this.find(x);
  }
  add(term, env = {}) {                // the class of a term; what is new gets stored
    if (term.type === 'var') return this.find(env[term.name]);
    if (term.type === 'con') return this.find(term.value);
    const key = term.args.map((t) => this.add(t, env)), table = this.table(term);
    const known = table.rows.get(JSON.stringify(key));
    return known ? this.find(last(known)) : last(table.put([...key, `#${++this.made}`]));
  }
  put(term, x, env = {}) {             // let the term belong to the class x
    if (term.type !== 'cmp') return this.unite(x, this.add(term, env));
    const key = term.args.map((t) => this.add(t, env));
    return last(this.table(term).put([...key, x]));
  }
  //@cut
  table({ name, args }) {              // the table of a function; its values are classes, so the merge is unite
    if (!this.tables.has(name)) { const t = new Table(args.length, (a, b) => this.unite(a, b)); t.width = args.length + 1; t.fun = true; this.tables.set(name, t); }
    const t = this.tables.get(name); if (t.keys !== args.length) throw new Problem(`${name} is used with ${t.keys} and with ${args.length} arguments`); return t;
  }
  relation(name, width, merge) { const t = merge ? new Table(width - 1, merge) : new Table(width, (a) => a); t.width = width; t.merges = !!merge; this.tables.set(name, t); return t; }
  /* what matching and drawing need */
  get size() { let n = 0; for (const t of this.tables.values()) n += t.rows.size; return n; }
  get changed() { for (const t of this.tables.values()) if (t.changed.size) return true; return false; }
  *nodes() { for (const [name, t] of this.tables) if (t.fun) for (const row of t.rows.values()) yield { op: name, args: row.slice(0, -1), id: last(row) }; }
  values() { const all = new Set(); for (const { args, id } of this.nodes()) { args.forEach((x) => all.add(x)); all.add(id); } return all; }
  constants(x) { const r = this.find(x), m = this.classes.members.get(r) || [r]; return m.filter((v) => !isNumbered(v)); }       // the constants in the class of x
  // the classes for a drawing: [{ id, nodes: [{ op, args }], constants }], in the order in which they were made
  graph() { const out = new Map(), at = (id) => { if (!out.has(id)) out.set(id, { id, nodes: [], constants: this.constants(id) }); return out.get(id); }; for (const n of this.nodes()) { n.args.forEach(at); at(n.id).nodes.push(n); } return [...out.values()]; }
  // name -> { old, delta, all }: the rows as sources for a join. After this, no row counts as changed.
  parts() {
    const out = new Map(), now = this.values(), seen = this.seen || new Set(), any = { old: new Joins.Indexed(1), delta: new Joins.Indexed(1) };
    for (const [name, t] of this.tables) {
      const old = new Joins.Indexed(t.width), delta = new Joins.Indexed(t.width);
      for (const [key, row] of t.rows) (t.changed.has(key) ? delta : old).add(row);
      t.changed.clear(); out.set(name, { old, delta, all: new Both(old, delta) });
    }
    for (const x of now) (seen.has(x) ? any.old : any.delta).add([x]);          // ANY holds every class, for a rule whose left side is a variable
    this.seen = now; any.all = new Both(any.old, any.delta); out.set(ANY, any); return out;
  }
}
//@end
const ANY = 'any class';

//@region eq_rebuild
function rebuild(store) {              // until every row is up to date
  while (store.stale) {
    store.stale = false;
    store.count.passes++; if (store.log) store.log.push({ pass: true });                 //#
    for (const table of store.tables.values())
      for (const [key, row] of [...table.rows]) {
        store.count.looked++;                                                            //#
        const now = row.map((x) => store.find(x));
        if (now.every((x, i) => x === row[i])) continue;
        if (store.log) store.log.push({ table, row, now, known: table.rows.get(JSON.stringify(now.slice(0, table.keys))) });      //#
        table.rows.delete(key);
        table.changed.delete(key);
        table.put(now);                // may meet a row with the same key, and unite
      }
  }
}
//@end

/* ------------------------------------------------------------------ patterns */
//@region eq_flatten
function flatten(term, goals, out) {   // goals for a pattern; returns the argument for it
  if (term.type === 'var') return { var: term.name };
  if (term.type === 'con') return { value: term.value };
  const args = term.args.map((t) => flatten(t, goals));
  out ||= { var: `_${goals.length + 1}` };             // stands for the term's class
  goals.push({ rel: term.name, args: [...args, out] });
  return out;
}
//@end

// The other way to match a pattern: start at every node with its top function and go down through the classes. count.visited: nodes looked at.
function walk(pattern, store) {
  const inside = new Map(), count = { visited: 0 }, found = []; for (const n of store.nodes()) { const k = n.op + ' ' + n.id; if (!inside.has(k)) inside.set(k, []); inside.get(k).push(n); }
  function* at(t, x, env) {
    if (t.type === 'con') { if (store.find(t.value) === x) yield env; return; }
    if (t.type === 'var') { if (env[t.name] === undefined) yield { ...env, [t.name]: x }; else if (env[t.name] === x) yield env; return; }
    for (const n of inside.get(t.name + ' ' + x) || []) { if (n.args.length !== t.args.length) continue; count.visited++; yield* each(t.args, n.args, env, 0); }
  }
  function* each(ts, xs, env, i) { if (i === ts.length) { yield env; return; } for (const e of at(ts[i], xs[i], env)) yield* each(ts, xs, e, i + 1); }
  for (const x of new Set([...store.nodes()].filter((n) => n.op === pattern.name).map((n) => n.id))) for (const env of at(pattern, x, {})) found.push({ ...env, root: x });
  return { found, visited: count.visited };
}

/* ------------------------------------------------------------------ rules and saturation */
// A rule: { n, text, line, body: [goal], calc: [{ set, expr } | { op, left, right }], names, head: { left, right } | { rel, args } }. head.left, head.right and args are terms.
const COMPARE = { '<': (a, b) => a < b, '>': (a, b) => a > b, '=<': (a, b) => a <= b, '>=': (a, b) => a >= b };
const APPLY = { '+': (a, b) => a + b, '-': (a, b) => a - b, '*': (a, b) => a * b, '/': (a, b) => b !== 0 && a % b === 0 ? a / b : undefined, min: Math.min, max: Math.max };
function compute(e, env) {                                       // a number, or undefined if a class has no number or a division leaves a rest
  const v = e.var ? env[e.var] : e.op ? undefined : e.value; if (!e.op) return typeof v === 'number' ? v : undefined;
  const a = compute(e.args[0], env), b = compute(e.args[1], env); return a === undefined || b === undefined ? undefined : APPLY[e.op](a, b);
}
function calculate(calc, env) {                                  // env with the computed variables, or null: a condition that needs numbers does not hold without them
  for (const c of calc) {
    if (c.set) { const v = compute(c.expr, env); if (v === undefined || (env[c.set] !== undefined && env[c.set] !== v)) return null; env = { ...env, [c.set]: v }; continue; }
    const a = compute(c.left, env), b = compute(c.right, env); if (a === undefined || b === undefined || !COMPARE[c.op](a, b)) return null;
  }
  return env;
}

//@region eq_act
function act({ left, right, rel, args }, env, store) {   // the head of a rule, for one match
  if (rel) store.tables.get(rel).put(args.map((t) => store.add(t, env)));
  else store.put(right, store.add(left, env), env);
}
//@end

// Every match of a rule that uses at least one changed row. A constant is looked up under the name of its class; if that name has changed
// since the last round, rows that have not changed can match now, so the rule is matched against all rows once more.
function* matches(rule, store, parts, { join, naive }) {
  const body = rule.body.map((g) => ({ rel: g.rel, args: g.args.map((t) => t.var ? t : { value: store.find(t.value) }) })), names = JSON.stringify(body.flatMap((g) => g.args.map((t) => t.value))), again = naive || store.asked.get(rule) !== names;
  store.asked.set(rule, names);
  for (const version of again ? [body.map(() => 'all')] : Datalog.versions({ body }, [...parts.keys()])) {
    const sources = body.map((g, i) => (parts.get(g.rel) || NONE)[version[i]]); if (sources.some((s) => !Joins.sizeOf(s))) continue;
    for (const env of join(body, sources)) { const full = calculate(rule.calc || [], env); if (full) yield full; }
  }
}
const NONE = { old: [], delta: [], all: [] };

const standard = { rounds: 30, nodes: 2000, matches: 20000, naive: false, join: Joins.planned(Joins.indexJoin), log: null };
//@region eq_saturate
function saturate(store, rules, options) {
  const use = { ...standard, ...options };
  store.asked = new Map();                                                               //#
  for (let round = 1; round <= use.rounds; round++) {
    const parts = store.parts(), found = [];
    const cost = [Joins.count.lookups, Datalog.count.tests, store.count.unions, store.count.looked];                 //#
    for (const rule of rules)                              // 1. find all matches
      for (const env of matches(rule, store, parts, use)) found.push([rule, env]);
    if (found.length > use.matches) return 'too many matches';                           //#
    store.count.matches += found.length;                                                 //#
    for (const [rule, env] of found) act(rule.head, env, store);  // 2. carry them out
    rebuild(store);                                        // 3. repair the store
    if (use.log) use.log.push({ n: round, matches: found.length, unions: store.count.unions - cost[2], looked: store.count.looked - cost[3], work: Joins.count.lookups - cost[0] + Datalog.count.tests - cost[1], rows: store.size, nodes: [...store.nodes()].length, classes: store.graph().length, by: rules.map((r) => found.filter((f) => f[0] === r).length) });  //#
    if (!store.changed) return 'saturated';
    if (store.size > use.nodes) return 'too many nodes';
  }
  return 'too many rounds';
}
//@end

/* ------------------------------------------------------------------ choosing one term */
// What an operation costs. 'constant' is the cost of a name or a number, and a function that is not listed costs 1.
const costs = { work: { constant: 0, '+': 1, '-': 1, '*': 3, '/': 8 }, size: { constant: 1 } };
//@region eq_cheapest
function cheapest(store, weights = costs.work) {     // class number -> { cost, node }
  const best = new Map();
  const costOf = (x) => isNumbered(x) ? best.get(x)?.cost ?? Infinity : weights.constant;
  for (let better = true; better;) {
    better = false;
    for (const node of store.nodes()) {              // node: { op, args, id }
      const cost = node.args.reduce((sum, x) => sum + costOf(x), weights[node.op] ?? 1);
      if (cost >= costOf(node.id)) continue;
      best.set(node.id, { cost, node });
      better = true;
    }
  }
  return best;
}

function extract(x, best) {                          // the chosen term for a class
  if (!isNumbered(x)) return L.con(x);
  const { op, args } = best.get(x).node;
  return L.cmp(op, ...args.map((y) => extract(y, best)));
}
//@end
const costOf = (t, weights = costs.work) => t.type === 'cmp' ? t.args.reduce((s, a) => s + costOf(a, weights), weights[t.name] ?? 1) : weights.constant;

/* ------------------------------------------------------------------ reading a program */
// Clauses: p(…) :- body.   s = t :- body.   l -> r :- body.   The last column of a relation may merge: dist(Y, min(C+W)).
// A body holds relations, equations s = t, terms (they must be stored), X is E and comparisons of numbers. Every name in a term is a function.
const REFUSED = { '\\+': '\\+ is not possible here: a row that is missing now may appear when two classes are united', '\\=': '\\= is not possible here: two classes that differ now may be united later', '!': 'there is no cut here', ';': 'write two rules instead of ;' };
function program(src) {
  const functions = new Map(), relations = new Map(), rules = [], facts = [], clauses = L.parseProgram(src);
  const known = (map, other, name, n, line, what) => { if (other.has(name)) throw new Problem(`${name} is used both as a relation and as a function`, line); if (map.has(name) && map.get(name).n !== n) throw new Problem(`${name} is used with ${map.get(name).n} and with ${n} arguments`, line); if (!map.has(name)) map.set(name, { n, ...what }); return map.get(name); };
  const isFun = (t, line) => { if (t.type === 'con') { if (String(t.value)[0] === '#') throw new Problem('names that begin with # belong to the store', line); return; } if (t.type !== 'cmp') return; if (REFUSED[t.name]) throw new Problem(REFUSED[t.name], line); if (t.name === '-' && t.args.length === 1) throw new Problem('write neg(X) for -X', line); if (['=', '->', 'is', ':-', ','].includes(t.name) || COMPARE[t.name]) throw new Problem(`${t.name} cannot stand inside a term`, line); known(functions, relations, t.name, t.args.length, line); t.args.forEach((a) => isFun(a, line)); };
  const expr = (t, line) => t.type === 'var' ? { var: t.name } : t.type === 'con' && typeof t.value === 'number' ? { value: t.value } : t.type === 'cmp' && t.args.length === 2 && APPLY[t.name] ? { op: t.name, args: t.args.map((a) => expr(a, line)) } : (() => { throw new Problem(`${L.show(t)} cannot be computed: use numbers, +, -, *, /, min(A,B) or max(A,B)`, line); })();
  const inExpr = (e) => e.var ? [e.var] : e.op ? e.args.flatMap(inExpr) : [], termOf = (t) => t.type === 'con' ? null : t;
  let line = 1; const plan = clauses.map((c) => ({ c, line: src.slice(0, c.pos).split('\n').length }));
  for (const { c, line: at } of plan) {
    line = at; let n = 0; const anon = (t) => t.type === 'var' ? (t.name === '_' ? L.mkvar(`_a${++n}`) : t) : t.type === 'cmp' ? L.cmp(t.name, ...t.args.map(anon)) : t;
    const body = [], calc = [], rule = { n: 0, text: c.text, line, body, calc }; let head = c.head; if (head.type === 'cmp') head = anon(head);
    if (head.type === 'cmp' && head.name === '->') {
      const [l, r] = head.args; isFun(l, line); isFun(r, line); if (l.type === 'con') throw new Problem('the left side of -> must be a variable or have a function', line);
      const x = l.type === 'var' ? (body.push({ rel: ANY, args: [{ var: l.name }] }), { var: l.name }) : flatten(l, body); rule.left = l; rule.right = r; rule.head = { left: L.mkvar(x.var), right: r };
    } else if (head.type === 'cmp' && head.name === '=') { head.args.forEach((t) => isFun(t, line)); rule.head = { left: head.args[0], right: head.args[1] }; }
    else {
      const name = head.type === 'cmp' ? head.name : String(head.value), args = head.type === 'cmp' ? [...head.args] : []; if (REFUSED[name] || !/^[a-z]/.test(name)) throw new Problem(REFUSED[name] || `${name} cannot be the head of a rule`, line);
      let merge; const z = args[args.length - 1]; if (z && z.type === 'cmp' && z.args.length === 1 && Strata.MERGES[z.name]) { merge = z.name; const e = z.args[0]; if (e.type === 'cmp') { calc.push({ set: '_z', expr: expr(e, line), late: true }); args[args.length - 1] = L.mkvar('_z'); } else args[args.length - 1] = e; }
      args.forEach((t) => isFun(t, line)); const r = known(relations, functions, name, args.length, line, { merge }); rule.head = { rel: name, args, merge };
      if (r.merge !== merge) { if (merge === undefined && !c.body.length) rule.head.merge = r.merge; else if (r.merge === undefined && r.onlyFacts) r.merge = merge; else throw new Problem(`the rules for ${name} disagree about its last column`, line); } if (r.onlyFacts === undefined) r.onlyFacts = !c.body.length; else if (c.body.length) r.onlyFacts = false;
    }
    for (const g0 of c.body) {
      const g = anon(g0);
      if (g.type === 'var') throw new Problem(`${g.name} stands where a goal is expected`, line);
      const name = g.type === 'cmp' ? g.name : String(g.value), args = g.type === 'cmp' ? g.args : []; if (REFUSED[name]) throw new Problem(REFUSED[name], line);
      if (name === 'is' && args.length === 2) { if (args[0].type !== 'var') throw new Problem('the left side of is must be a variable', line); calc.splice(calc.filter((q) => !q.late).length, 0, { set: args[0].name, expr: expr(args[1], line) }); }
      else if (COMPARE[name]) calc.splice(calc.filter((q) => !q.late).length, 0, { op: name, left: expr(args[0], line), right: expr(args[1], line) });
      else if (name === '=') { const [a, b] = args; isFun(a, line); isFun(b, line); if (a.type !== 'cmp' && b.type !== 'cmp') throw new Problem('one side of = must have a function. For two variables, write the same variable twice', line); if (a.type !== 'cmp') flatten(b, body, flatten(a, body)); else flatten(b, body, flatten(a, body)) && b.type !== 'cmp' && join1(body, b); }
      else if (functions.has(name) || /^[^a-z]/.test(name)) { isFun(g, line); flatten(g, body); }                     // a term: it must be stored
      else { args.forEach((t) => isFun(t, line)); known(relations, functions, name, args.length, line, {}); body.push({ rel: name, args: args.map((t) => flatten(t, body)) }); }
    }
    const bound = new Set(body.flatMap((g) => g.args).filter((t) => t.var).map((t) => t.var)), need = (v, what) => { if (!bound.has(v)) throw new Problem(`not safe: ${v.startsWith('_') ? 'a variable' : v} occurs in ${what} and in no goal that can give it a value`, line); };
    for (const q of calc) { (q.set ? inExpr(q.expr) : [...inExpr(q.left), ...inExpr(q.right)]).forEach((v) => need(v, 'a computation')); if (q.set) bound.add(q.set); }
    const inTerm = (t) => t.type === 'var' ? [t.name] : t.type === 'cmp' ? t.args.flatMap(inTerm) : []; (rule.head.rel ? rule.head.args : [rule.head.left, rule.head.right]).flatMap(inTerm).forEach((v) => need(v, 'the head'));
    if (body.length) { rule.n = rules.length + 1; rules.push(rule); } else facts.push(rule);
  }
  for (const [name, f] of functions) if (relations.has(name)) throw new Problem(`${name} is used both as a relation and as a function`, line);
  return { rules, facts, functions, relations };
}
// T = X or T = c in a body, with T compound: flatten has given T a variable of its own, so replace it by the other side
function join1(body, b) { const own = last(body).args, name = last(own).var; own[own.length - 1] = b.type === 'var' ? { var: b.name } : { value: b.value }; return name; }

function start(p) {                                    // a store with the tables and the facts of a program
  const store = new Store(); for (const [name, { n, merge }] of p.relations) store.relation(name, n, merge && Strata.MERGES[merge]);
  for (const [name, { n }] of p.functions) store.table({ name, args: Array(n) }); for (const f of p.facts) { const env = calculate(f.calc, {}); if (env) act(f.head, env, store); } rebuild(store); return store;
}
// { store, why, rounds, program, count }: read, load the facts, saturate. options: rounds, nodes, matches, naive, join
function run(src, options = {}) {
  const p = typeof src === 'string' ? program(src) : src, keep = Datalog.count.max, rounds = []; Joins.reset(); Datalog.count.max = options.work || 3e6;
  try { const store = start(p), why = saturate(store, p.rules, { ...options, log: rounds }); return { store, why, rounds, program: p, count: { ...store.count, lookups: Joins.count.lookups, tests: Datalog.count.tests } }; } finally { Datalog.count.max = keep; }
}
const same = (store, a, b) => { const t = (x) => typeof x === 'string' ? L.parseTerm(x).term : x, look = (x) => { if (x.type !== 'cmp') return store.find(x.value); const table = store.tables.get(x.name), k = x.args.map(look), r = table && table.fun && !k.includes(undefined) && table.rows.get(JSON.stringify(k)); return r ? store.find(last(r)) : undefined; }, x = look(t(a)), y = look(t(b)); return x === undefined || y === undefined ? undefined : x === y; };   // undefined: a term is not in the store
// simplify('(a*2)/2', 'X*2 -> X+X. …'): the cheapest term that the rules make equal, with the run
function simplify(term, rules, { weights, ...options } = {}) {
  const p = program(rules), t = typeof term === 'string' ? L.parseTerm(term).term : term, store = start(p), root = store.add(t), rounds = [], why = saturate(store, p.rules, { ...options, log: rounds }), best = cheapest(store, weights);
  return { term: extract(store.find(root), best), cost: costOf(extract(store.find(root), best), weights), root: store.find(root), store, best, why, rounds, program: p };
}

/* ------------------------------------------------------------------ the same rules as replacements, for comparison */
const fits = (p, t, env) => p.type === 'var' ? (env[p.name] === undefined ? { ...env, [p.name]: t } : show(env[p.name]) === show(t) ? env : null) : p.type === 'con' ? (t.type === 'con' && t.value === p.value ? env : null) : t.type === 'cmp' && t.name === p.name && t.args.length === p.args.length ? p.args.reduce((e, a, i) => e && fits(a, t.args[i], e), env) : null;
const fill = (t, env) => t.type === 'var' ? (typeof env[t.name] === 'object' ? env[t.name] : L.con(env[t.name])) : t.type === 'cmp' ? L.cmp(t.name, ...t.args.map((a) => fill(a, env))) : t;
function replaceOnce(rule, t) {                         // the outermost, leftmost place where the rule fits
  const env = fits(rule.left, t, {}); if (env) { const e = calculate(rule.calc || [], Object.fromEntries(Object.entries(env).map(([k, v]) => [k, v.type === 'con' ? v.value : v]))); if (e) return fill(rule.right, { ...e, ...env }); }
  if (t.type === 'cmp') for (let i = 0; i < t.args.length; i++) { const a = replaceOnce(rule, t.args[i]); if (a) return L.cmp(t.name, ...t.args.map((b, j) => j === i ? a : b)); }
  return null;
}
// Always the first rule of the list that fits anywhere: [{ term, rule }], and whether it came to an end
function replaceAll(rules, term, max = 20) { const steps = [{ term }]; for (let t = term; steps.length <= max;) { const r = rules.find((q) => replaceOnce(q, t)); if (!r) return { steps, ended: true }; t = replaceOnce(r, t); steps.push({ term: t, rule: r.n }); } return { steps, ended: false }; }

/* ------------------------------------------------------------------ values and printing */
// The value of an arithmetic term as a fraction { p, q } of whole numbers (BigInt), or null if it divides by zero. env: name -> whole number
function valueOf(t, env) {
  if (t.type === 'con') return { p: BigInt(typeof t.value === 'number' ? t.value : env[t.value]), q: 1n };
  const [a, b] = t.args.map((x) => valueOf(x, env)); if (!a || (t.args.length === 2 && !b)) return null; const f = (p, q) => { if (q === 0n) return null; let x = p < 0n ? -p : p, y = q < 0n ? -q : q; while (y) [x, y] = [y, x % y]; if (q < 0n) x = -x; return { p: p / x, q: q / x }; };
  if (t.name === 'neg') return f(-a.p, a.q); if (t.name === '+') return f(a.p * b.q + b.p * a.q, a.q * b.q); if (t.name === '-') return f(a.p * b.q - b.p * a.q, a.q * b.q); if (t.name === '*') return f(a.p * b.p, a.q * b.q); if (t.name === '/') return f(a.p * b.q, a.q * b.p); return null;
}
const asTerm = (x) => isNumbered(x) ? L.mkvar(x) : L.con(x);                                               // a value as a term that prints as itself
const INFIX = { '+': 1, '-': 1, '*': 1, '/': 1, '=': 2, '->': 2 };                                            // every operation inside another one gets brackets, so that both groupings of a sum can be told apart
const show = (t, inner = false) => {
  if (t.type !== 'cmp' || t.name === '.') return L.show(t).replace(/, /g, ',');
  const k = t.args.length === 2 && INFIX[t.name]; if (!k) return `${L.show(L.con(t.name))}(${t.args.map((a) => show(a)).join(',')})`;
  const s = t.args.map((a) => show(a, k === 1)).join(k === 2 ? ` ${t.name} ` : t.name); return inner ? `(${s})` : s;
};
const showNode = ({ op, args }) => show(L.cmp(op, ...args.map(asTerm)));                                       // a*2
const showRow = (name, row, table) => table.fun ? `${showNode({ op: name, args: row.slice(0, -1) })} = ${show(asTerm(last(row)))}` : row.length ? show(L.cmp(name, ...row.map(asTerm))) : name;
const nameArg = (t) => t.var ? L.mkvar(t.var) : asTerm(t.value);
const showGoal = (g, fun = true) => fun ? `${show(L.cmp(g.rel, ...g.args.slice(0, -1).map(nameArg)))} = ${show(nameArg(last(g.args)))}` : show(L.cmp(g.rel, ...g.args.map(nameArg)));

return { Problem, Classes, Table, Store, ANY, isNumbered, rebuild, flatten, walk, act, matches, saturate, standard, costs, cheapest, extract, costOf, program, start, run, same, simplify, replaceOnce, replaceAll, compute, calculate, valueOf, asTerm, show, showNode, showRow, showGoal };
})();
globalThis.Equal = Equal;
