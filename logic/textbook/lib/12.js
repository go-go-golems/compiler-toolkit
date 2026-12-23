// lib/12.js: Engine D, a bottom-up evaluator for Datalog. Chapters 13 to 20 replace its parts one at a time (see lib/12.md).
// Lines ending in //# count and record for the figures; the build leaves them out of the listings.
const Datalog = (() => {

/* ------------------------------------------------------------------ programs */
// An argument is { var: 'X' } or { value: 'a' }; a goal is { rel: 'path', args: [...] }; a rule is { n, head, body, text, vars, line }.
class Problem extends Error { constructor(msg, line) { super(msg); this.line = line; } }

//@region dl_safe
const varsIn = (goal) => goal.args.filter((t) => t.var).map((t) => t.var);

function unsafe(rule) {               // the head variables that no goal contains
  const bound = new Set(rule.body.flatMap(varsIn));
  return varsIn(rule.head).filter((v) => !bound.has(v));
}
//@end

const RESERVED = { '\\+': 'negation arrives in Chapter 15', ';': 'write two rules instead of ;', '!': 'there is no cut in Datalog', '=': 'write the same variable twice instead of =' };
function toGoal(t, line, anon = { n: 0 }) {
  const name = t.type === 'cmp' ? t.name : String(t.value), args = t.type === 'cmp' ? t.args : [];
  if (t.type === 'var') throw new Problem(`${t.name} stands where a relation name is expected`, line);
  if (RESERVED[name] || !/^[a-z]/.test(name)) throw new Problem(RESERVED[name] || `${name} is not a relation name: every goal here names a relation`, line);
  return { rel: name, args: args.map((a) => {
    if (a.type === 'cmp') throw new Problem(`${L.show(a)} is a term inside a term. In Datalog every argument is a constant or a variable`, line);
    return a.type === 'var' ? { var: a.name === '_' ? `_${++anon.n}` : a.name } : { value: a.value };
  }) };
}

// parts.goal(term, line, anon) may turn further kinds of goal into objects of your own; undefined means "an ordinary goal".
function program(src, parts = {}) {
  const clauses = typeof src === 'string' ? L.parseProgram(src) : src, rules = [], facts = [], arity = new Map(), derived = new Set(), text = typeof src === 'string' ? src : '';
  for (const c of clauses) {
    const line = text.slice(0, c.pos || 0).split('\n').length, anon = { n: 0 }, conv = (t) => (parts.goal && parts.goal(t, line, anon)) || toGoal(t, line, anon);
    const head = conv(c.head), body = c.body.map(conv);
    for (const g of [head, ...body]) {
      if (g.rel === undefined) continue;
      if (arity.has(g.rel) && arity.get(g.rel) !== g.args.length) throw new Problem(`${g.rel} is used with ${arity.get(g.rel)} and with ${g.args.length} arguments`, line);
      arity.set(g.rel, g.args.length);
    }
    const rule = { n: rules.length + 1, head, body, text: c.text, vars: [...new Set([head, ...body].flatMap((g) => g.args ? varsIn(g) : []))], line }, loose = unsafe(rule);
    if (loose.length && !parts.allowUnsafe) throw new Problem(body.length ? `not safe: ${loose[0]} occurs in the head and in no goal of the body` : `not safe: a fact with the variable ${loose[0]}`, line);
    if (body.length || loose.length) { rules.push(rule); derived.add(head.rel); } else facts.push({ rel: head.rel, row: head.args.map((t) => t.value), line });
  }
  return { rules, facts, arity, derived, input: new Set([...arity.keys()].filter((r) => !derived.has(r))) };
}

/* ------------------------------------------------------------------ printing */
const showValue = (v) => L.show(L.con(v));
const showRow = (rel, row) => row.length ? `${rel}(${row.map(showValue).join(',')})` : rel;
const showGoal = (goal, env = {}) => goal.args.length ? `${goal.rel}(${goal.args.map((t) => t.var ? (env[t.var] === undefined ? t.var : showValue(env[t.var])) : showValue(t.value)).join(',')})` : goal.rel;

/* ------------------------------------------------------------------ relations and matching */
//@region dl_relation
class Relation {                      // a set of rows, all of the same length
  constructor(arity) { this.arity = arity; this.rows = new Map(); } // text -> row
  get size() { return this.rows.size; }
  has(row) { return this.rows.has(JSON.stringify(row)); }
  add(row) {                          // true if the row was not there yet
    if (this.has(row)) return false;
    this.rows.set(JSON.stringify(row), row);
    return true;
  }
  empty() { return new Relation(this.arity); }        // a new one of the same kind
  [Symbol.iterator]() { return this.rows.values(); }  // for (const row of relation)
}
//@end

const count = { tests: 0, max: Infinity };  // row tests so far and the limit; one run at a time, record() sets both
let watch = null;                          // the recorder of the current run, if there is one

//@region dl_match
function match(goal, row, env) {      // env extended by the row, or null
  if (++count.tests > count.max) throw new Problem(`stopped after ${count.max.toLocaleString('en-US')} row tests`);  //#
  for (let i = 0; i < row.length; i++) {
    const { var: name, value } = goal.args[i];
    const known = name ? env[name] : value;
    if (known === undefined) env = { ...env, [name]: row[i] };   // extend a copy
    else if (known !== row[i]) return null;                  // two different values
  }
  return env;
}

function* join(body, sources, env = {}, i = 0) {  // every env that fits goals i, ...
  if (i === body.length) { yield env; return; }
  for (const row of sources[i]) {
    const next = match(body[i], row, env);
    if (next) yield* join(body, sources, next, i + 1);
  }
}

const build = (head, env) => head.args.map((t) => t.var ? env[t.var] : t.value);
//@end

const newRelation = (name, arity) => new Relation(arity);
function load(program, relation = newRelation) {     // name -> relation, holding the program's facts
  const db = new Map();
  for (const [name, arity] of program.arity) db.set(name, relation(name, arity));
  for (const { rel, row } of program.facts) db.get(rel).add(row);
  return db;
}

/* ------------------------------------------------------------------ naive evaluation */
//@region dl_naive
function naive(program) {
  const db = load(program);           // name -> relation, with the program's facts
  for (;;) {
    const found = [];
    if (watch) watch.round([...program.derived], (r) => ({ old: db.get(r), delta: [] }));                    //#
    for (const rule of program.rules) {
      const sources = rule.body.map((goal) => db.get(goal.rel));
      if (watch) watch.join(rule, rule.body.map(() => 'all'));                                               //#
      for (const env of join(rule.body, sources)) {
        found.push([rule.head.rel, build(rule.head, env)]);
        if (watch) watch.match(env, found[found.length - 1][1], !db.get(rule.head.rel).has(found[found.length - 1][1]));  //#
      }
    }
    let grew = false;
    for (const [name, row] of found) if (db.get(name).add(row)) grew = true;
    if (!grew) return db;
  }
}
//@end

/* ------------------------------------------------------------------ semi-naive evaluation */
//@region dl_growing
class Growing {                       // a relation while rules may still add to it
  constructor(start) {
    this.old = start;                 // rows known before the last round
    this.delta = start.empty();       // rows that the last round added
    this.next = start.empty();        // rows found in this round
  }
  get all() { return new Both(this.old, this.delta); }   // everything known
  add(row) { return !this.old.has(row) && !this.delta.has(row) && this.next.add(row); }
  advance() {                         // end the round; false if it added nothing
    for (const row of this.delta) this.old.add(row);
    this.delta = this.next;
    this.next = this.old.empty();
    return this.delta.size > 0;
  }
}

class Both {                          // two relations read as one, without copying
  constructor(a, b) { this.parts = [a, b]; }
  *[Symbol.iterator]() { for (const part of this.parts) yield* part; }
}
//@end

//@region dl_versions
function versions(rule, growing) {    // growing: names of the growing relations
  const grows = (i) => growing.includes(rule.body[i].rel), out = [];
  rule.body.forEach((_, d) => {
    if (grows(d)) out.push(rule.body.map((_, i) =>
      i === d ? 'delta' : i < d && grows(i) ? 'old' : 'all'));
  });
  return out;
}
//@end

//@region dl_components
function restsOn(program) {           // name -> itself and all that it rests on
  const out = new Map();
  for (const start of program.derived) {
    const seen = new Set([start]);
    for (const name of seen)          // the loop also visits names that it adds
      for (const rule of program.rules)
        if (rule.head.rel === name)
          for (const { rel } of rule.body) if (program.derived.has(rel)) seen.add(rel);
    out.set(start, seen);
  }
  return out;
}

function components(program) {        // [{ rels, rules }], in evaluation order
  const rests = restsOn(program), groups = [];
  for (const name of program.derived) {
    if (groups.some((g) => g.includes(name))) continue;
    groups.push([...rests.get(name)].filter((other) => rests.get(other).has(name)));
  }
  groups.sort((g, h) => rests.get(g[0]).size - rests.get(h[0]).size);
  return groups.map((rels) =>
    ({ rels, rules: program.rules.filter((r) => rels.includes(r.head.rel)) }));
}
//@end
const oneLoop = (program) => [{ rels: [...program.derived], rules: program.rules }];             // all relations in one component, for comparison

// The evaluator as the text prints it: no replaceable parts, no recording. checks/12.js holds it against seminaive below.
//@region dl_group
function growTogether(rels, rules, db) {       // the rules of one group
  for (const rule of rules) matchVersion(rule, rule.body.map(() => 'all'), db);
  while (advance(rels, db))                    // from round 2 on
    for (const rule of rules)
      for (const version of versions(rule, rels)) matchVersion(rule, version, db);
}

function matchVersion(rule, version, db) {     // db: name -> Growing
  const sources = rule.body.map((goal, i) => db.get(goal.rel)[version[i]]);
  for (const env of join(rule.body, sources))
    db.get(rule.head.rel).add(build(rule.head, env));
}

const advance = (rels, db) =>                  // false if no relation grew
  rels.map((name) => db.get(name).advance()).some((grew) => grew);
//@end

//@region dl_evaluate
function evaluate(program) {                   // one component after the other
  const db = new Map();
  for (const [name, rows] of load(program)) db.set(name, new Growing(rows));
  for (const { rels, rules } of components(program)) growTogether(rels, rules, db);
  return new Map([...db].map(([name, growing]) => [name, growing.old]));
}
//@end

// The same evaluator with replaceable parts and with a recorder: what figures, playgrounds and later chapters call.
//@region dl_seminaive
const standard = { join, versions, components, relation: newRelation };

function seminaive(program, parts) {
  const use = { ...standard, ...parts }, db = new Map();
  for (const [name, rows] of load(program, use.relation)) db.set(name, new Growing(rows));
  for (const { rels, rules } of use.components(program)) {
    if (watch) watch.round(rels, (r) => db.get(r));                                                          //#
    for (const rule of rules) fire(rule, rule.body.map(() => 'all'), db, use);
    while (advance(rels, db)) {                    // from round 2 on
      if (watch) watch.round(rels, (r) => db.get(r));                                                        //#
      for (const rule of rules)
        for (const version of use.versions(rule, rels)) fire(rule, version, db, use);
    }
  }
  return new Map([...db].map(([name, growing]) => [name, growing.old]));
}

function fire(rule, version, db, use) {            // match one version of one rule
  const sources = rule.body.map((goal, i) => db.get(goal.rel)[version[i]]);
  if (watch) watch.join(rule, version);                                                                      //#
  for (const env of use.join(rule.body, sources)) {
    if (watch) { const row = build(rule.head, env), g = db.get(rule.head.rel); watch.match(env, row, ![g.old, g.delta, g.next].some((part) => part.has(row))); }  //#
    db.get(rule.head.rel).add(build(rule.head, env));
  }
}
//@end

/* ------------------------------------------------------------------ a run that figures can draw */
// { db, rounds: [{ n, first, rels, before: { rel: { old: [row], delta: [row] } }, joins: [{ rule, version, tests, matches: [{ env, row, isNew }] }], added: [{ rel, row }] }], count }
// Naive evaluation may find a new row twice in one round; isNew is true the first time only, as in semi-naive evaluation.
function record(prog, { method = 'semi-naive', keep = true, max = 200000, maxTests = 1e7, ...parts } = {}) {
  const p = typeof prog === 'string' ? program(prog) : prog, rounds = [], sum = { matches: 0, tests: 0, joins: 0, rounds: 0, facts: 0 }; let cur = null, j = null, seen = null, known = '';
  count.tests = 0; count.max = maxTests;
  const close = () => { if (j) { j.tests = count.tests - j.from; delete j.from; j = null; } };
  watch = {                                        // a round counts from its first join on: a finished relation costs no round
    round(rels, get) { close(); cur = { n: 0, first: rels.join() !== known, rels, before: {}, joins: [], added: [] }; known = rels.join(); seen = new Set(); if (keep) for (const r of rels) { const g = get(r); cur.before[r] = { old: [...g.old], delta: [...g.delta] }; } },
    join(rule, version) { close(); sum.joins++; if (!cur.n) { cur.n = ++sum.rounds; if (keep) rounds.push(cur); } j = { rule, version, matches: [], from: count.tests }; if (keep) cur.joins.push(j); },
    match(env, row, isNew) { if (++sum.matches > max) throw new Problem(`stopped after ${max.toLocaleString('en-US')} rule matches`); const k = j.rule.head.rel + JSON.stringify(row); isNew = isNew && !seen.has(k); if (isNew) { seen.add(k); sum.facts++; cur.added.push({ rel: j.rule.head.rel, row }); } if (keep) j.matches.push({ env, row, isNew }); },
  };
  try { const db = method === 'naive' ? naive(p) : seminaive(p, parts); close(); return { program: p, method, db, rounds, count: { ...sum, tests: count.tests } }; } finally { watch = null; count.max = Infinity; }
}

// The facts of a database in the form of Chapter 1, for its test harness: a set of texts such as 'path(a,b)'.
const factsOf = (db) => new Set([...db].flatMap(([name, rows]) => [...rows].map((row) => showRow(name, row))));

return { Problem, program, unsafe, varsIn, toGoal, Relation, match, join, build, load, naive, Growing, Both, versions, restsOn, components, oneLoop, standard, growTogether, matchVersion, evaluate, seminaive, fire, advance, record, factsOf, count, showValue, showRow, showGoal };
})();
globalThis.Datalog = Datalog;
