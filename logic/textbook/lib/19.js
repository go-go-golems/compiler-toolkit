// lib/19.js: keeping derived rows right while input facts come and go. It works on programs and rows of lib/12.js.
// Lines ending in //# count and record for the figures; the build leaves them out of the listings.
const Incremental = (() => {
const { Problem, Relation, Growing, Both, match, join, build, versions, advance, showRow } = Datalog;
const textOf = (row) => JSON.stringify(row);

/* ------------------------------------------------------------------ programs and changes */
// A derived relation may have given facts too. They move to an input relation of their own, with one more rule,
// so that everything below can rely on this: input relations change by updates only, derived ones by rules only.
const GIVEN = '_given';
function program(src) {
  if (typeof src !== 'string') return src;
  const p = Datalog.program(src), mixed = [...p.derived].filter((rel) => p.facts.some((f) => f.rel === rel));
  for (const rel of mixed) {
    const n = p.arity.get(rel), args = Array.from({ length: n }, (_, i) => ({ var: `A${i + 1}` })), goal = (name) => ({ rel: name, args }), from = rel + GIVEN;
    p.arity.set(from, n); p.input.add(from); p.rules.push({ n: p.rules.length + 1, head: goal(rel), body: [goal(from)], text: `${showRow(rel, args.map((a) => a.var))} if it is given`, vars: args.map((a) => a.var), line: 0 });
  }
  p.facts = p.facts.map((f) => mixed.includes(f.rel) ? { ...f, rel: f.rel + GIVEN } : f);
  return p;
}
const plainName = (rel) => rel.endsWith(GIVEN) ? rel.slice(0, -GIVEN.length) : rel;

// 'edge(s,a)' or { rel, row } -> { rel, row }, checked against the program
function toFact(p, f, line) {
  if (typeof f === 'string') { let c; try { [c] = L.parseProgram(f.trim().replace(/\.?$/, '.')); } catch (e) { throw new Problem(`${f}: ${e.message}`, line); } if (!c || c.body.length) throw new Problem(`${f} is not a fact`, line); const g = Datalog.toGoal(c.head, line); if (g.args.some((a) => a.var)) throw new Problem(`${f} contains a variable. An update names single rows`, line); f = { rel: g.rel, row: g.args.map((a) => a.value) }; }
  const rel = p.arity.has(f.rel + GIVEN) ? f.rel + GIVEN : f.rel, n = p.arity.get(rel);
  if (n === undefined) throw new Problem(`no relation of the program is called ${f.rel}`, line);
  if (n !== f.row.length) throw new Problem(`${f.rel} has ${n} columns, not ${f.row.length}`, line);
  if (!p.input.has(rel)) throw new Problem(`${f.rel} is derived by rules. Only input facts can be added or removed`, line);
  return { rel, row: f.row };
}
// what an update really changes: rows that are absent now and rows that are present now, each once
function effective(p, db, { add = [], remove = [] }) {
  const once = (l) => [...new Map(l.map((f) => toFact(p, f)).map((f) => [f.rel + textOf(f.row), f])).values()], plus = once(add), minus = once(remove), key = (f) => f.rel + textOf(f.row), both = new Set(plus.map(key));
  return { add: plus.filter((f) => !db.get(f.rel).has(f.row)), remove: minus.filter((f) => db.get(f.rel).has(f.row) && !both.has(key(f))) };
}

/* ------------------------------------------------------------------ counting work */
// One unit is a rule match. A search for a match that gives a certain row stops at the first one and counts as one unit, found or not.
const work = { matches: 0, searches: 0, max: Infinity };
let watch = null;                                 // the recorder of the current update, if there is one
const spend = (kind) => { work[kind]++; if (work.matches + work.searches > work.max) throw new Problem(`stopped after ${work.max.toLocaleString('en-US')} rule matches`); };

/* ------------------------------------------------------------------ relations that can shrink, rounds of a change */
//@region inc_rows
class Rows extends Relation {              // the relation of §12.4, able to lose a row
  delete(row) { return this.rows.delete(JSON.stringify(row)); }
  empty() { return new Rows(this.arity); }
}
//@end

const wrap = (db, Kind) => new Map([...db].map(([name, rows]) => [name, new Kind(rows)]));

//@region inc_propagate
function propagate(program, db, found) {   // db: name -> Growing or Shrinking
  const names = [...db.keys()];            // input relations can change too
  while (advance(names, db)) {             // until a round has changed nothing
    if (watch) watch.round(db);                                                                              //#
    for (const rule of program.rules)
      for (const version of versions(rule, names))
        for (const env of join(rule.body, sourcesFor(rule, version, db))) {
          spend('matches'); if (watch) watch.match(rule, version, env);                                      //#
          found(rule, env);
        }
  }
}

const sourcesFor = (rule, version, db) =>
  rule.body.map((goal, i) => db.get(goal.rel)[version[i]]);
//@end

//@region inc_insert
function insert(state, facts) {
  const db = wrap(state.db, Growing);
  for (const { rel, row } of facts) db.get(rel).add(row);
  propagate(state.program, db, (rule, env) =>
    db.get(rule.head.rel).add(build(rule.head, env)));
}
//@end

//@region inc_shrinking
class Shrinking {                     // a relation while rows are taken out of it
  constructor(rows) {
    this.old = rows;                  // rows that are still there
    this.delta = rows.empty();        // rows that the last round has taken out
    this.next = rows.empty();         // rows that this round will take out
    this.gone = [];                   // all rows taken out so far
  }
  get all() { return new Both(this.old, this.delta); }
  drop(row) { return this.old.has(row) && this.next.add(row); }
  advance() {                         // end the round; false if nothing was lost
    for (const row of this.next) this.old.delete(row);
    this.gone.push(...this.next);
    this.delta = this.next;
    this.next = this.old.empty();
    return this.delta.size > 0;
  }
}
//@end
const goneFrom = (db) => [...db].flatMap(([rel, part]) => part.gone.map((row) => ({ rel, row })));

/* ------------------------------------------------------------------ proof counting */
//@region inc_count
function countProofs(state, { remove, add }) {
  const less = wrap(state.db, Shrinking);
  for (const { rel, row } of remove) less.get(rel).drop(row);
  propagate(state.program, less, (rule, env) => {        // each lost match, once
    const { rel } = rule.head, row = build(rule.head, env);
    if (change(state.counts, rel, row, -1) === 0) less.get(rel).drop(row);
  });
  const more = wrap(state.db, Growing);
  for (const { rel, row } of add) more.get(rel).add(row);
  propagate(state.program, more, (rule, env) => {        // each new match, once
    const { rel } = rule.head, row = build(rule.head, env);
    if (change(state.counts, rel, row, +1) === 1) more.get(rel).add(row);
  });
}
//@end
// numbers: name -> Map(text of the row -> number); a number that becomes 0 is forgotten
function change(numbers, rel, row, by) { const m = numbers.get(rel), k = textOf(row), n = (m.get(k) || 0) + by; if (n) m.set(k, n); else m.delete(k); if (watch) watch.count(rel, row, n); return n; }

/* ------------------------------------------------------------------ delete and rederive */
//@region inc_dred
function deleteAndRederive(state, { remove, add }) {
  const gone = overdelete(state, remove);                   // 1. take out
  const back = gone.filter((fact) => matchFor(state, fact)); // 2. search
  insert(state, [...back, ...add]);                         // 3. continue
}

function overdelete(state, facts) {        // every row that a lost match has given
  const db = wrap(state.db, Shrinking);
  for (const { rel, row } of facts) db.get(rel).drop(row);
  propagate(state.program, db, (rule, env) =>
    db.get(rule.head.rel).drop(build(rule.head, env)));
  return goneFrom(db);                     // [{ rel, row }], input rows included
}

function matchFor(state, { rel, row }) {   // the rows of one match that gives this row
  if (state.program.derived.has(rel)) spend('searches');                                                     //#
  for (const rule of state.program.rules) {
    const start = rule.head.rel === rel && match(rule.head, row, {});
    if (!start) continue;
    const sources = rule.body.map((goal) => state.db.get(goal.rel));
    for (const env of join(rule.body, sources, start)) {     // the first is enough
      if (watch) watch.search(rel, row, rule, env);                                                          //#
      return rowsOf(rule, env);
    }
  }
  if (watch && state.program.derived.has(rel)) watch.search(rel, row, null, null);                           //#
  return null;
}
//@end
const rowsOf = (rule, env) => rule.body.map((goal) => ({ rel: goal.rel, row: build(goal, env) }));

/* ------------------------------------------------------------------ looking for a lower match before deleting */
//@region inc_height
function deleteByHeight(state, { remove, add }) {
  const db = wrap(state.db, Shrinking);
  for (const { rel, row } of remove) db.get(rel).drop(row);
  propagate(state.program, db, (rule, env) => {
    const fact = { rel: rule.head.rel, row: build(rule.head, env) };
    if (state.db.get(fact.rel).has(fact.row) && !lowerMatch(state, fact))
      db.get(fact.rel).drop(fact.row);     // nothing below it gives it any more
  });
  const gone = goneFrom(db);
  for (const fact of gone) forget(state, fact);
  const back = gone.flatMap((fact) => {
    const rows = matchFor(state, fact);
    return rows ? [{ ...fact, height: above(state, rows) }] : [];
  });
  insertWithHeights(state, [...back, ...add]);
}

function lowerMatch(state, fact) {         // a match whose rows are all lower
  spend('searches');                                                                                         //#
  const limit = heightOf(state, fact);
  const lower = (rel) => [...state.db.get(rel)].filter((row) =>
    heightOf(state, { rel, row }) < limit);
  for (const rule of state.program.rules) {
    const start = rule.head.rel === fact.rel && match(rule.head, fact.row, {});
    if (!start) continue;
    const sources = rule.body.map((goal) => lower(goal.rel));
    for (const env of join(rule.body, sources, start)) {
      if (watch) watch.search(fact.rel, fact.row, rule, env);                                                //#
      return rowsOf(rule, env);
    }
  }
  if (watch) watch.search(fact.rel, fact.row, null, null);                                                   //#
  return null;
}
//@end
// heights: input rows have height 0, a derived row is one higher than the highest row of the match that found it
const heightOf = (state, { rel, row }) => state.program.input.has(rel) ? 0 : state.heights.get(rel).get(textOf(row));
const above = (state, rows) => 1 + Math.max(0, ...rows.map((r) => heightOf(state, r)));
const forget = (state, { rel, row }) => { if (state.program.derived.has(rel)) state.heights.get(rel).delete(textOf(row)); };
function insertWithHeights(state, facts) {
  const db = wrap(state.db, Growing), note = ({ rel, row }, height) => { if (db.get(rel).add(row) && state.program.derived.has(rel)) state.heights.get(rel).set(textOf(row), height); };
  for (const fact of facts) note(fact, fact.height);
  propagate(state.program, db, (rule, env) => note({ rel: rule.head.rel, row: build(rule.head, env) }, above(state, rowsOf(rule, env))));
}

/* ------------------------------------------------------------------ weighted sets */
//@region inc_weighted
class Weighted {                           // rows with a number other than 0
  constructor() { this.rows = new Map(); } // text -> [row, number]
  get size() { return this.rows.size; }
  weight(row) { return this.rows.get(JSON.stringify(row))?.[1] ?? 0; }
  add(row, n) {                            // add n to the row's number
    const sum = this.weight(row) + n;
    if (sum) this.rows.set(JSON.stringify(row), [row, sum]);
    else this.rows.delete(JSON.stringify(row));
  }
  [Symbol.iterator]() { return this.rows.values(); } // pairs [row, number]
}

function* weightedJoin(body, sources, env = {}, n = 1, i = 0) {
  if (i === body.length) { yield [env, n]; return; }
  for (const [row, m] of sources[i]) {
    const next = match(body[i], row, env);
    if (next) yield* weightedJoin(body, sources, next, n * m, i + 1);
  }
}
//@end
const weighted = (rows, n = 1) => { const w = new Weighted(); for (const row of rows) w.add(row, n); return w; };
const plus = (a, b) => { const w = new Weighted(); for (const part of [a, b]) for (const [row, n] of part) w.add(row, n); return w; };
const minus = (a, b) => { const w = new Weighted(); for (const [row, n] of a) w.add(row, n); for (const [row, n] of b) w.add(row, -n); return w; };
const present = (w) => { const out = new Weighted(); for (const [row, n] of w) if (n > 0) out.add(row, 1); return out; };        // DBSP's distinct

//@region inc_changeof
function changeOf(rule, before, delta) {   // before, delta: name -> Weighted
  const out = new Weighted(), names = [...delta.keys()];
  const all = (rel) => new Both(before.get(rel), delta.get(rel));
  const pick = { old: (rel) => before.get(rel), delta: (rel) => delta.get(rel), all };
  for (const version of versions(rule, names)) {
    const sources = rule.body.map((goal, i) =>
      names.includes(goal.rel) ? pick[version[i]](goal.rel) : before.get(goal.rel));
    for (const [env, n] of weightedJoin(rule.body, sources))
      out.add(build(rule.head, env), n);
  }
  return out;                              // the change of the rule's result
}
//@end

/* ------------------------------------------------------------------ streams: arrays with one value for each version */
//@region inc_streams
const delay = (s, zero) => [zero, ...s.slice(0, -1)];     // the value before
const differences = (s, zero, minus) =>
  delay(s, zero).map((before, t) => minus(s[t], before));
function sums(changes, zero, plus) {
  let total = zero;
  return changes.map((c) => total = plus(total, c));
}
//@end

/* ------------------------------------------------------------------ a feedback loop that takes changes: versions by rounds */
// table: for each relation a list of weighted sets, one for each round. known: +1 in the round in which a row is known from then on.
// found: how many rule matches give the row, filed under the round of the match. before: sum over all earlier versions; now: this version.
const newTable = (names) => new Map(names.map((name) => [name, []]));
const at = (table, rel, r) => (table.get(rel)[r] ||= new Weighted());
const sumTo = (table, rel, row, r) => { let n = 0; const list = table.get(rel); for (let i = 0; i <= r && i < list.length; i++) if (list[i]) n += list[i].weight(row); return n; };

//@region inc_loop
function nextVersion(state, delta) {       // delta: name -> Weighted, input changes
  const now = { known: newTable(state.names), found: newTable(state.names) };
  for (const [rel, rows] of delta) now.known.get(rel)[0] = rows; // input: round 0
  for (let r = 1; r <= lastRound(state.before, now) + 1; r++) {  // compute round r
    for (const rule of state.program.rules)
      for (const [inRounds, inVersions] of timeVersions(rule, state, r)) {
        const sources = rule.body.map((goal, i) =>
          source(state.before, now, goal.rel, inVersions[i], inRounds[i], r - 1));
        for (const [env, n] of weightedJoin(rule.body, sources)) {
          spend('matches'); if (watch) watch.weigh(r, rule, env, n, inRounds, inVersions);                   //#
          at(now.found, rule.head.rel, r).add(build(rule.head, env), n);
        }
      }
    settle(state, now, r);
  }
  addTo(state.before, now);                // this version is now an earlier one
  return now;
}
//@end

//@region inc_timeversions
function timeVersions(rule, { program, names }, r) { // rule versions for round r
  const grow = [...program.derived];       // these change from round to round
  const recursive = rule.body.some((goal) => grow.includes(goal.rel));
  const inRounds = recursive ? versions(rule, grow)
    : r === 1 ? [rule.body.map(() => 'all')] : [];     // input rows: in round 1 only
  return inRounds.flatMap((a) => versions(rule, names).map((b) => [a, b]));
}

function source(before, now, rel, inVersion, inRound, last) { // rows for one goal
  const tables = { old: [before], delta: [now], all: [before, now] }[inVersion];
  const fits = { old: (i) => i < last, delta: (i) => i === last,
    all: (i) => i <= last }[inRound];
  return tables.flatMap((table) =>
    table.known.get(rel).flatMap((cell, i) => fits(i) ? [...cell] : []));
}
//@end

//@region inc_settle
function settle(state, now, r) {           // which rows are known after round r?
  for (const rel of state.program.derived)
    for (const row of touched(now.found, rel, r)) {
      const matches = sumTo(state.before.found, rel, row, r)
        + sumTo(now.found, rel, row, r);
      const known = matches > 0 ? 1 : 0;
      const sum = sumTo(state.before.known, rel, row, r)
        + sumTo(now.known, rel, row, r - 1);
      if (known !== sum) at(now.known, rel, r).add(row, known - sum);
    }
}
//@end
function* touched(found, rel, r) { const seen = new Set(), list = found.get(rel); for (let i = 1; i <= r && i < list.length; i++) if (list[i]) for (const [k, [row]] of list[i].rows) if (!seen.has(k)) { seen.add(k); yield row; } }
const lastRound = (...parts) => Math.max(0, ...parts.flatMap(({ known }) => [...known.values()].map((list) => list.reduce((a, w, r) => w && w.size ? r : a, 0))));
function addTo(before, now) { for (const kind of ['known', 'found']) for (const [rel, list] of now[kind]) list.forEach((w, r) => { for (const [row, n] of w) at(before[kind], rel, r).add(row, n); }); }

/* ------------------------------------------------------------------ one interface for all methods */
const methods = {
  'recompute': (s, { remove, add }) => { for (const { rel, row } of remove) s.db.get(rel).delete(row); const facts = [...add]; for (const rel of s.program.input) for (const row of s.db.get(rel)) facts.push({ rel, row }); for (const [rel] of s.db) s.db.set(rel, new Rows(s.program.arity.get(rel))); insert(s, facts); },
  'count proofs': countProofs,
  'delete and rederive': deleteAndRederive,
  'by height': deleteByHeight,
  'weights by round': (s, { remove, add }) => {
    const delta = new Map([...s.program.input].map((rel) => [rel, new Weighted()])); for (const [list, n] of [[remove, -1], [add, 1]]) for (const { rel, row } of list) delta.get(rel).add(row, n);
    const now = nextVersion(s, delta); s.now = now; for (const [rel, list] of now.known) { const net = new Map(); for (const w of list) if (w) for (const [k, [row, n]] of w.rows) net.set(k, [row, (net.get(k)?.[1] || 0) + n]); for (const [row, n] of net.values()) if (n > 0) s.db.get(rel).add(row); else if (n < 0) s.db.get(rel).delete(row); }
  },
};

//@region inc_open
function open(text, method = 'delete and rederive') {
  const p = program(text), state = emptyState(p);
  methods[method](state, { add: p.facts, remove: [] }); // evaluate: insert all facts
  return {
    state, method,
    update(change) { methods[method](state, effective(p, state.db, change)); },
    has: (rel, ...row) => state.db.get(rel).has(row),
    rows: (rel) => [...state.db.get(rel)],
  };
}
//@end
function emptyState(p) {
  const names = [...p.arity.keys()], perRow = () => new Map([...p.derived].map((rel) => [rel, new Map()]));
  return { program: p, names, db: new Map(names.map((n) => [n, new Rows(p.arity.get(n))])), counts: perRow(), heights: perRow(), before: { known: newTable(names), found: newTable(names) } };
}
const copyState = (s) => { const nums = (m) => new Map([...m].map(([k, v]) => [k, new Map(v)])), table = (t) => new Map([...t].map(([k, l]) => [k, l.map((w) => { const c = new Weighted(); c.rows = new Map(w.rows); return c; })])); const db = new Map([...s.db].map(([k, r]) => { const c = new Rows(r.arity); c.rows = new Map(r.rows); return [k, c]; })); return { ...s, db, counts: nums(s.counts), heights: nums(s.heights), before: { known: table(s.before.known), found: table(s.before.found) } }; };

// the facts of a state in the form of Chapter 1, with the names of the program's own relations
const factsOf = (db) => new Set([...db].flatMap(([rel, rows]) => [...rows].map((row) => showRow(plainName(rel), row))));

/* what a method has to keep, in entries: a stored row, or a number that belongs to a row */
function kept(state, method) {
  const size = (rels) => [...rels].reduce((a, r) => a + state.db.get(r).size, 0), input = size(state.program.input), derived = size(state.program.derived), entries = (t) => [...t.values()].reduce((a, l) => a + l.reduce((b, w) => b + (w ? w.size : 0), 0), 0), extra = { 'recompute': 0, 'delete and rederive': 0, 'count proofs': derived, 'by height': derived, 'weights by round': derived + entries(state.before.found) }[method];
  return { input, derived, extra, total: input + derived + extra };
}

/* one update with everything that happens, for figures and playgrounds */
// { effective, events: [{ kind, … }], cost: { matches, searches }, lost: [text], won: [text] }
function record(state, method, update, { max = 200000, keep = true } = {}) {
  const change0 = effective(state.program, state.db, update), before = factsOf(state.db), events = []; work.matches = work.searches = 0; work.max = max; const push = (e) => { if (keep) events.push(e); };
  let r = 0; watch = {
    round(db) { const changes = {}; for (const [rel, part] of db) if (part.delta.size) changes[rel] = [...part.delta]; const up = [...db.values()][0] instanceof Growing; push({ kind: 'round', up, n: ++r, changes }); },
    match(rule, version, env) { push({ kind: 'match', rule, version, env, row: build(rule.head, env) }); }, count(rel, row, n) { push({ kind: 'count', rel, row, n }); },
    search(rel, row, rule, env) { push({ kind: 'search', rel, row, rule, env }); }, weigh(round, rule, env, n, inRounds, inVersions) { push({ kind: 'weigh', round, rule, env, n, inRounds, inVersions, row: build(rule.head, env) }); },
  };
  try { methods[method](state, change0); } finally { watch = null; work.max = Infinity; }
  const after = factsOf(state.db); return { effective: change0, events, cost: { matches: work.matches, searches: work.searches, total: work.matches + work.searches }, lost: [...before].filter((f) => !after.has(f)), won: [...after].filter((f) => !before.has(f)) };
}
// a state for one method, evaluated from the program's facts; and the full recomputation that every method must equal
function start(text, method) { const p = program(text), state = emptyState(p); methods[method](state, { add: p.facts, remove: [] }); return state; }
function recomputed(state) { const s = emptyState(state.program); insert(s, [...state.program.input].flatMap((rel) => [...state.db.get(rel)].map((row) => ({ rel, row })))); return s; }

return { program, plainName, toFact, effective, Rows, Shrinking, propagate, insert, overdelete, matchFor, countProofs, deleteAndRederive, deleteByHeight, lowerMatch, insertWithHeights, heightOf, Weighted, weighted, plus, minus, present, weightedJoin, changeOf, delay, differences, sums, nextVersion, timeVersions, settle, sumTo, lastRound, methods, open, emptyState, copyState, start, record, recomputed, factsOf, kept, work, GIVEN };
})();
globalThis.Incremental = Incremental;
