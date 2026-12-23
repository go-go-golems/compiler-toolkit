// lib/13.js: ways to match a rule body for Engine D of Chapter 12: indexes, hash joins, a planner, semijoins, Leapfrog Triejoin.
// Every join here fits the seam seminaive(program, { join, relation }). Lines ending in //# count and record (see lib/13.md).
const Joins = (() => {
const { Relation, Problem, match, varsIn } = Datalog;

/* ------------------------------------------------------------------ counting */
// lookups: questions put to an index or a table, and moves of an iterator. filed: rows put into an index, a table or a sorted list.
// Row tests are counted by Datalog.match in Datalog.count.tests, as in Chapter 12.
const count = { lookups: 0, filed: 0 };
const ask = (n = 1) => { count.lookups += n; if (count.lookups > Datalog.count.max) throw new Problem(`stopped after ${Datalog.count.max.toLocaleString('en-US')} lookups`); };
const test = () => { if (++Datalog.count.tests > Datalog.count.max) throw new Problem(`stopped after ${Datalog.count.max.toLocaleString('en-US')} row tests`); };
let on = null, watch = null;          // listeners: on(kind, goal, …) for indexJoin, watch for iterators; they feed explain() and the figures
const reset = () => { count.lookups = count.filed = Datalog.count.tests = 0; };
const counted = () => ({ lookups: count.lookups, tests: Datalog.count.tests, filed: count.filed, work: count.lookups + Datalog.count.tests });
function measure(run, max = Infinity) {      // run() and what it cost: { result, lookups, tests, filed, work }
  const keep = Datalog.count.max; reset(); Datalog.count.max = max;
  try { const result = run(); return { result, ...counted() }; } finally { Datalog.count.max = keep; }
}

/* ------------------------------------------------------------------ indexes */
//@region jn_index
class Index {                         // rows filed under their values in some columns
  constructor(columns, rows = []) {
    this.columns = columns;
    this.table = new Map();
    for (const row of rows) this.file(row);
  }
  file(row) {
    count.filed++;                                                                    //#
    const key = JSON.stringify(this.columns.map((c) => row[c]));
    if (!this.table.has(key)) this.table.set(key, []);
    this.table.get(key).push(row);
  }
  find(values) {                      // the rows with these values in the columns
    ask();                                                                            //#
    return this.table.get(JSON.stringify(values)) || [];
  }
}

class Indexed extends Relation {      // a relation that makes the indexes it needs
  constructor(arity) { super(arity); this.indexes = new Map(); }   // '0,2' -> Index
  empty() { return new Indexed(this.arity); }
  add(row) {
    if (!super.add(row)) return false;
    for (const index of this.indexes.values()) index.file(row);    // keep them complete
    return true;
  }
  find(columns, values) {
    if (columns.length === this.arity) ask();                                         //#
    if (columns.length === this.arity) return this.has(values) ? [values] : [];
    const name = columns.join();
    if (!this.indexes.has(name)) this.indexes.set(name, new Index(columns, this));
    return this.indexes.get(name).find(values);
  }
}
//@end
const relation = (name, arity) => new Indexed(arity);              // for seminaive(program, { relation })

const sizeOf = (source) => source.parts ? source.parts.reduce((n, part) => n + part.size, 0) : source.size ?? source.length;
const partsOf = (source) => (source.parts || [source]).filter((part) => sizeOf(part) > 0);

// the rows of a source that have these values in these columns; a source without find() hands out everything, and match() sorts it out
function* find(source, columns, values) {
  for (const part of partsOf(source)) yield* columns.length && part.find && part.has ? part.find(columns, values) : part;
}

/* ------------------------------------------------------------------ index nested-loop join */
//@region jn_nested
const valueOf = (arg, env) => arg.var ? env[arg.var] : arg.value;     // or undefined
const knownColumns = (goal, env) =>
  goal.args.map((_, c) => c).filter((c) => valueOf(goal.args[c], env) !== undefined);

function* indexJoin(body, sources, env = {}, i = 0) {
  if (i === body.length) { yield env; return; }
  const goal = body[i], columns = knownColumns(goal, env);
  const values = columns.map((c) => valueOf(goal.args[c], env));
  if (on) on(columns.length ? 'look' : 'scan', i, env, columns, values, partsOf(sources[i]).length); //#
  for (const row of find(sources[i], columns, values)) {
    const next = match(goal, row, env);
    if (on) on('row', i, row, next);                                                   //#
    if (next) yield* indexJoin(body, sources, next, i + 1);
  }
}
//@end

/* ------------------------------------------------------------------ hash join */
//@region jn_hash
function* hashJoin(body, sources) {
  let found = [];                      // every env that fits the goals so far
  for (const row of sources[0]) add(found, match(body[0], row, {}));
  for (let i = 1; i < body.length && found.length > 0; i++) {
    const goal = body[i], out = [];
    const names = [...new Set(varsIn(goal))].filter((v) => v in found[0]);
    const columns = columnsOf(goal, names);        // where these variables stand
    if (found.length < sizeOf(sources[i])) {       // the smaller side is the table
      const table = new Index(names, found);
      for (const row of sources[i])
        for (const env of table.find(columns.map((c) => row[c])))
          add(out, match(goal, row, env));
    } else {
      const table = new Index(columns, sources[i]);
      for (const env of found)
        for (const row of table.find(names.map((v) => env[v])))
          add(out, match(goal, row, env));
    }
    found = out;
  }
  yield* found;
}
const add = (list, env) => { if (env) list.push(env); };
//@end

/* ------------------------------------------------------------------ choosing an order */
//@region jn_plan
function guess(goal, size, known) {    // rows that one lookup will hand out, roughly
  const open = goal.args.filter((t) => t.var && !known.has(t.var)).length;
  return open === 0 ? 0 : size ** (open / goal.args.length);
}

const connected = (goal, known) =>
  goal.args.length === 0 || goal.args.some((t) => !t.var || known.has(t.var));

function chooseOrder(body, sizes) {    // the goals' positions, in the order of matching
  const order = [], known = new Set();
  while (order.length < body.length) {
    const left = body.map((_, i) => i).filter((i) => !order.includes(i));
    const near = left.filter((i) => connected(body[i], known));
    const from = order.length && near.length ? near : left;
    const rows = (i) => guess(body[i], sizes[i], known);
    const best = from.reduce((a, b) => rows(b) < rows(a) ? b : a);
    order.push(best);
    for (const v of varsIn(body[best])) known.add(v);
  }
  return order;
}

const planned = (join) => (body, sources) => {     // the same join, in the chosen order
  const order = chooseOrder(body, sources.map(sizeOf));
  return join(order.map((i) => body[i]), order.map((i) => sources[i]));
};
//@end

const ordered = (join, order) => (body, sources) => join(order.map((i) => body[i]), order.map((i) => sources[i]));
const asSource = (rows, arity) => { if (rows && (rows.parts || rows.find && rows.indexes)) return rows; const r = new Indexed(arity); for (const row of rows) r.add(row); return r; };

// What a plan does, goal by goal, and what it cost when it ran: { order, steps: [{ goal, i, how, columns, opens, guess, lookups, rows, fits }], matches, lookups, tests, work, filed }
function explain(body, sources, order = chooseOrder(body, sources.map(sizeOf)), max = 1e6) {
  const src = sources.map((s, i) => asSource(s, body[i].args.length)), known = new Set();
  const list = order.map((i) => {
    const goal = body[i], columns = goal.args.map((_, c) => c).filter((c) => !goal.args[c].var || known.has(goal.args[c].var)), opens = [...new Set(varsIn(goal).filter((v) => !known.has(v)))], g = guess(goal, sizeOf(src[i]), known);
    varsIn(goal).forEach((v) => known.add(v));
    return { goal, i, how: !columns.length ? 'scan' : opens.length ? 'lookup' : 'check', columns, opens, guess: g, lookups: 0, rows: 0, fits: 0 };
  });
  let n = 0; on = (kind, i, a, b, c, parts) => { if (kind === 'look') list[i].lookups += parts; if (kind === 'row') { list[i].rows++; if (b) list[i].fits++; } };
  try { const m = measure(() => { for (const _ of indexJoin(order.map((i) => body[i]), order.map((i) => src[i]))) n++; }, max); return { order, steps: list, matches: n, lookups: m.lookups, tests: m.tests, work: m.work, filed: m.filed }; } finally { on = null; }
}
function explainText(body, sources, order, max) {
  const x = explain(body, sources, order, max), W = Math.max(...body.map((g) => Datalog.showGoal(g).length), 4) + 2, f = (s, n) => String(s).padStart(n);
  const how = (s) => s.how === 'scan' ? 'go through all rows' : s.how === 'check' ? 'look up the row itself' : `look up ${s.goal.args.filter((_, c) => s.columns.includes(c)).map((t) => t.var || Datalog.showValue(t.value)).join(', ')}`;
  const L2 = ['goal'.padEnd(W) + 'how'.padEnd(25) + 'opens'.padEnd(8) + f('guess', 6) + f('lookups', 9) + f('rows', 7) + f('fits', 7)];
  for (const s of x.steps) L2.push(Datalog.showGoal(s.goal).padEnd(W) + how(s).padEnd(25) + (s.opens.join(',') || '-').padEnd(8) + f(s.how === 'check' ? 'check' : s.guess < 10 ? Math.round(s.guess * 10) / 10 : Math.round(s.guess), 6) + f(s.lookups, 9) + f(s.rows, 7) + f(s.fits, 7));
  return [...L2, `${x.matches} rule match${x.matches === 1 ? '' : 'es'}, work ${x.work} = ${x.lookups} lookups + ${x.tests} row tests`].join('\n');
}

// Every event of an index nested-loop join, for figures: { kind: 'scan'|'look'|'row', i, env, columns, values, row, next }
function recordIndexJoin(body, sources, max = 3000) {
  const events = [], src = sources.map((s, i) => asSource(s, body[i].args.length)); let env0 = {};
  const push = (e) => { if (events.push(e) > max) throw new Problem('the run is too long to draw'); };
  on = (kind, i, a, b, c) => { if (kind === 'row') push({ kind, i, row: a, next: b, env: env0[i] }); else { env0[i] = a; push({ kind, i, env: a, columns: b, values: c }); } };
  try { const m = measure(() => [...indexJoin(body, src)]); return { events, sources: src, matches: m.result, ...m }; } finally { on = null; }
}

/* ------------------------------------------------------------------ semijoins */
// does a row fit a goal by itself: its constants, and a variable that the goal uses twice
const fits = (goal, row) => goal.args.every((t, c) => t.var ? row[goal.args.findIndex((q) => q.var === t.var)] === row[c] : t.value === row[c]);
//@region jn_semijoin
const columnsOf = (goal, vars) => vars.map((v) => goal.args.findIndex((t) => t.var === v));
const shared = (a, b) => [...new Set(varsIn(a))].filter((v) => varsIn(b).includes(v));

function semijoin(goal, rows, other, partners) {    // the rows that have a partner
  const vars = shared(goal, other), mine = columnsOf(goal, vars);
  const table = new Index(columnsOf(other, vars), partners);
  return rows.filter((row) => table.find(mine.map((c) => row[c])).length > 0);
}

function reduce(body, sources) {       // each goal's rows, without those that cannot match
  const rows = body.map((goal, i) => [...sources[i]].filter((row) => fits(goal, row)));
  const pass = (goals) => goals.forEach((i, k) => {
    for (const j of goals.slice(0, k))
      if (shared(body[i], body[j]).length)
        rows[i] = semijoin(body[i], rows[i], body[j], rows[j]);
  });
  const forward = body.map((_, i) => i);
  pass(forward);                       // compare each goal with the goals before it
  pass(forward.reverse());             // and then with the goals after it
  return rows;
}
//@end
const reduced = (join) => (body, sources) => body.length < 2 ? join(body, sources) : join(body, reduce(body, sources).map((rows, i) => asSource(rows, body[i].args.length)));

/* ------------------------------------------------------------------ leapfrogging sorted lists */
// constants are numbers or strings; numbers come first
const before = (a, b) => typeof a === typeof b ? a < b : typeof a === 'number';
const compareRows = (a, b) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return before(a[i], b[i]) ? -1 : 1; return 0; };
//@region jn_leapfrog
function* leapfrog(iterators) {        // the keys that all sorted lists contain
  if (iterators.some((it) => it.atEnd())) return;
  const turn = [...iterators].sort((a, b) => before(a.key(), b.key()) ? -1 : 1);
  let largest = turn[turn.length - 1].key();
  for (let p = 0; ; p = (p + 1) % turn.length) {
    const it = turn[p];                // the iterator with the smallest key
    if (it.key() === largest) {        // smallest and largest are equal: so are all
      if (watch) watch.agree(largest, turn, it);                                      //#
      yield largest;
      it.next();
    } else it.seek(largest);
    if (it.atEnd()) return;
    largest = it.key();
  }
}
//@end

//@region jn_trie
class TrieIterator {                   // walks over sorted rows as over a trie
  constructor(rows) { this.rows = rows; this.levels = []; }
  get level() { return this.levels[this.levels.length - 1]; }
  key() { return this.rows[this.level.at][this.levels.length - 1]; }
  atEnd() { return this.level.at === this.level.end; }

  next() {                             // the next key on this level
    ask(); const key = this.key(), from = this.level.at;                               //#
    this.level.at = this.firstRow((k) => before(this.key(), k));
    if (watch) watch.move(this, 'next', key, from);                                    //#
  }
  seek(value) {                        // the first key that is not before value
    if (!before(this.key(), value)) return;
    ask(); const key = this.key(), from = this.level.at;                               //#
    this.level.at = this.firstRow((k) => !before(k, value));
    if (watch) watch.move(this, 'seek', key, from, value);                             //#
  }
  open() {                             // down: the keys that follow the current one
    ask();                                                                            //#
    const all = { at: 0, end: this.rows.length };
    this.levels.push(this.level ? { at: this.level.at, end: this.pastKey() } : all);
    if (watch) watch.move(this, 'open');                                               //#
  }
  up() { this.levels.pop(); }          // back to the key that was opened

  pastKey() { return this.firstRow((k) => before(this.key(), k)); }
  firstRow(ok) {                       // first row of this level whose key is ok
    const column = this.levels.length - 1, good = (i) => ok(this.rows[i][column]);
    let { at, end } = this.level, step = 1;
    while (at + step < end && !good(at + step)) { at += step; step *= 2; }
    end = Math.min(end, at + step);    // the row is after at, and not after end
    while (end - at > 1) {
      const middle = (at + end) >> 1;
      if (good(middle)) end = middle; else at = middle;
    }
    return end;
  }
}
//@end

/* ------------------------------------------------------------------ Leapfrog Triejoin */
//@region jn_variables
function variableOrder(body, sizes = body.map(() => 1)) {     // follows the goal order
  const uses = (v) => body.filter((goal) => varsIn(goal).includes(v)).length;
  const order = new Set();
  for (const i of chooseOrder(body, sizes))        // in a goal, the shared ones first
    for (const v of varsIn(body[i]).sort((a, b) => uses(b) - uses(a))) order.add(v);
  return [...order];
}
//@end

const kept = new WeakMap();            // relation -> Map(goal pattern -> { size, rows }); valid until the relation grows
//@region jn_sorted
function sortedRows(goal, source, vars) {        // one column for each variable, sorted
  const rows = [], columns = columnsOf(goal, vars);
  for (const row of source)
    if (fits(goal, row)) rows.push(columns.map((c) => row[c]));
  count.filed += rows.length;                                                          //#
  return rows.sort(compareRows);
}
//@end
// the same, kept for as long as the relation does not grow
function trieRows(goal, source, vars) {
  const parts = partsOf(source); if (parts.length !== 1 || !(parts[0] instanceof Relation)) return sortedRows(goal, source, vars);
  const name = JSON.stringify([columnsOf(goal, vars), goal.args.map((t) => t.var ? goal.args.findIndex((q) => q.var === t.var) : { is: t.value })]), store = kept.get(parts[0]) || kept.set(parts[0], new Map()).get(parts[0]), old = store.get(name);
  if (old && old.size === parts[0].size) return old.rows;
  const rows = sortedRows(goal, parts[0], vars); store.set(name, { size: parts[0].size, rows }); return rows;
}

//@region jn_triejoin
function* triejoin(body, sources, order = variableOrder(body, sources.map(sizeOf))) {
  const env = {}, tries = body.map((goal, i) => {
    const vars = order.filter((v) => varsIn(goal).includes(v));
    const trie = new TrieIterator(trieRows(goal, sources[i], vars));
    trie.vars = vars; trie.goal = i;                                                    //#
    return { vars, trie };
  });
  if (tries.some(({ trie }) => trie.rows.length === 0)) return;
  if (watch) watch.start(tries, order, env);                                           //#
  yield* level(0);

  function* level(d) {                 // values for the variables order[d], ...
    if (watch && d === order.length) watch.found({ ...env });                          //#
    if (d === order.length) { yield { ...env }; return; }
    const variable = order[d];
    const here = tries.filter((t) => t.vars.includes(variable)).map((t) => t.trie);
    for (const trie of here) trie.open();
    for (const value of leapfrog(here)) {
      env[variable] = value;
      yield* level(d + 1);
    }
    delete env[variable];                                                              //#
    for (const trie of here) trie.up();
  }
}
//@end

// Every event of a triejoin or a leapfrog, for figures: { kind: 'open'|'next'|'seek'|'up'|'agree'|'found', trie, key, to, value, env, at: [levels of every trie] }
function recordTriejoin(body, sources, order = variableOrder(body, sources.map(sizeOf)), max = 4000) {
  const events = []; let tries = [], env = {}; const snap = () => tries.map(({ trie }) => trie.levels.map((l) => ({ ...l }))), push = (e) => { if (events.length > max) throw new Problem('the run is too long to draw'); events.push({ ...e, env: { ...env }, at: snap() }); };
  watch = { start: (t, o, e) => { tries = t; env = e; push({ kind: 'start' }); }, move: (it, kind, key, from, to) => push({ kind, trie: tries.findIndex((t) => t.trie === it), key, to, depth: it.levels.length, end: it.levels.length ? it.atEnd() : false, now: it.levels.length && !it.atEnd() ? it.key() : undefined }), agree: (value, ring, it) => push({ kind: 'agree', value, next: tries.findIndex((t) => t.trie === it), who: ring.map((r) => tries.findIndex((t) => t.trie === r)) }), found: (e) => push({ kind: 'found', found: e }) };
  try { const m = measure(() => [...triejoin(body, sources, order)]); return { events, tries, order, matches: m.result, ...m }; } finally { watch = null; }
}
// the same for a leapfrog over plain sorted lists: iterators in the order of the lists
const listIterator = (list) => { const it = new TrieIterator(list.map((v) => [v])); it.levels.push({ at: 0, end: list.length }); return it; };
function recordLeapfrog(lists) {
  const its = lists.map(listIterator), events = [], at = () => its.map((it) => it.level.at);
  watch = { move: (it, kind, key, from, to) => events.push({ kind, list: its.indexOf(it), key, to, now: it.atEnd() ? undefined : it.key(), at: at() }), agree: (value, ring, it) => events.push({ kind: 'agree', value, next: its.indexOf(it), at: at() }) };
  try { const m = measure(() => [...leapfrog(its)]); return { events, common: m.result, moves: m.lookups }; } finally { watch = null; }
}

/* ------------------------------------------------------------------ Free Join plans */
// A plan is a list of nodes, a node is a list of parts { goal, vars }: some variables of one goal. The parts of a goal, over all nodes, contain each of its variables once.
// A node goes through the values of one part that has exactly the variables that are new in the node, the smallest one, and looks the others up.
const goalsWithVars = (body) => body.map((g, i) => i).filter((i) => varsIn(body[i]).length);
const distinct = (goal) => [...new Set(varsIn(goal))];
function pairwisePlan(body) {          // the plan of a pairwise join in the order of the body
  const known = new Set(), plan = [];
  for (const goal of goalsWithVars(body)) {
    const vars = distinct(body[goal]), old = vars.filter((v) => known.has(v)), fresh = vars.filter((v) => !known.has(v));
    if (old.length && plan.length) plan[plan.length - 1].push({ goal, vars: old }); if (fresh.length) plan.push([{ goal, vars: fresh }]); vars.forEach((v) => known.add(v));
  }
  return plan;
}
const variablePlan = (body, sizes, order = variableOrder(body, sizes)) => order.map((v) => goalsWithVars(body).filter((i) => varsIn(body[i]).includes(v)).map((goal) => ({ goal, vars: [v] })));
function mixedPlan(body, sizes) {           // the rows of the first goal, looked up in all others at once; then one variable at a time
  const [first, ...rest] = goalsWithVars(body); if (first === undefined) return []; const known = new Set(varsIn(body[first])), node = [{ goal: first, vars: distinct(body[first]) }];
  for (const goal of rest) { const old = distinct(body[goal]).filter((v) => known.has(v)); if (old.length) node.push({ goal, vars: old }); }
  return [node, ...variableOrder(body, sizes).filter((v) => !known.has(v)).map((v) => rest.filter((i) => varsIn(body[i]).includes(v)).map((goal) => ({ goal, vars: [v] })))];
}
function hashTrie(goal, source, groups) {   // nested Maps, one level for each group of variables: text -> { values, below }
  const root = new Map(), cols = groups.map((vars) => columnsOf(goal, vars)); let any = false;
  for (const row of source) { if (!fits(goal, row)) continue; any = true; count.filed++; let at = root; cols.forEach((cs) => { const values = cs.map((c) => row[c]), key = JSON.stringify(values); if (!at.has(key)) at.set(key, { values, below: new Map() }); at = at.get(key).below; }); }
  return any ? root : null;
}
const freeJoin = (planOf) => function* (body, sources) {
  const plan = planOf(body, sources.map(sizeOf)), tries = body.map((goal, i) => hashTrie(goal, sources[i], plan.flat().filter((p) => p.goal === i).map((p) => p.vars))); if (tries.some((t) => !t)) return;
  yield* node(0, tries, {});
  function* node(k, at, env) {
    if (k === plan.length) { yield env; return; }
    const parts = plan[k], fresh = new Set(parts.flatMap((p) => p.vars).filter((v) => env[v] === undefined)), covers = parts.filter((p) => p.vars.length === fresh.size && p.vars.every((v) => fresh.has(v))), cover = covers.reduce((a, b) => at[b.goal].size < at[a.goal].size ? b : a);
    for (const { values, below } of at[cover.goal].values()) {
      test(); const next = { ...env }; cover.vars.forEach((v, i) => { next[v] = values[i]; }); const down = [...at]; down[cover.goal] = below; let ok = true;
      for (const p of parts) { if (p === cover) continue; ask(); const hit = at[p.goal].get(JSON.stringify(p.vars.map((v) => next[v]))); if (!hit) { ok = false; break; } down[p.goal] = hit.below; }
      if (ok) yield* node(k + 1, down, next);
    }
  }
};
const showPlan = (plan, body) => plan.map((n) => '[' + n.map((p) => `${body[p.goal].rel}${body.filter((g) => g.rel === body[p.goal].rel).length > 1 ? p.goal + 1 : ''}(${p.vars.join(',')})`).join(' | ') + ']').join('  ');

/* ------------------------------------------------------------------ whole programs */
// Ways to evaluate a program, by name. Each entry is what seminaive() takes as its second argument.
const ways = {
  'every row': { join: Datalog.join },
  'index, as written': { join: indexJoin, relation },
  'index, planned': { join: planned(indexJoin), relation },
  'hash join, planned': { join: planned(hashJoin), relation },
  'semijoins first': { join: reduced(planned(indexJoin)), relation },
  'leapfrog triejoin': { join: triejoin, relation },
  'free join, mixed': { join: freeJoin(mixedPlan), relation },
};
function run(program, way = 'index, planned', options = {}) {   // Datalog.record, with all counts of this chapter in .count
  reset(); const r = Datalog.record(program, { ...options, ...(typeof way === 'string' ? ways[way] : way) });
  Object.assign(r.count, { lookups: count.lookups, filed: count.filed, work: count.lookups + r.count.tests }); return r;
}

return { count, measure, reset, counted, Index, Indexed, relation, sizeOf, partsOf, find, valueOf, knownColumns, indexJoin, hashJoin, guess, connected, chooseOrder, planned, ordered, asSource, explain, explainText, recordIndexJoin, fits, shared, columnsOf, semijoin, reduce, reduced, before, compareRows, leapfrog, TrieIterator, variableOrder, sortedRows, trieRows, triejoin, recordTriejoin, listIterator, recordLeapfrog, pairwisePlan, variablePlan, mixedPlan, hashTrie, freeJoin, showPlan, ways, run };
})();
globalThis.Joins = Joins;
