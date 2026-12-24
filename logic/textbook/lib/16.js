// lib/16.js: delimited continuations and tabling on the compiled machine of Chapter 8. Notes for later authors: lib/16.md.
// Lines ending in //# record or check; the listings leave them out.
const Tabling = (() => {
'use strict';
const { REF, INT, CON, LIS, cell, tagOf, valueOf, symbols, intern, isList } = Cells;
const { con, cmp, keyOf, deref } = L, { isoError, Ball } = Control;

/* ------------------------------------------------------------------ the table space: outside the heap, so backtracking does not touch it */
//@region tb_symbols
function symbolsOf(term) {               // path(a, Q) gives path/2, 'a', ?1
  const out = [], number = new Map(), work = [term];
  while (work.length) {
    const t = deref(work.pop());
    if (t.type === 'var') {              // variables are numbered as they come
      if (!number.has(t)) number.set(t, number.size + 1);
      out.push(`?${number.get(t)}`);
    } else if (t.type === 'cmp') {
      out.push(`${t.name}/${t.args.length}`);
      work.push(...[...t.args].reverse());
    } else out.push(typeof t.value === 'string' ? `'${t.value}'` : t.value);
  }
  return out;
}
//@end

//@region tb_trie
class Trie {
  constructor() { this.root = { next: new Map() }; }

  place(term) {                          // where the term ends; made if it is new
    let at = this.root;
    for (const s of symbolsOf(term)) {
      if (!at.next.has(s)) at.next.set(s, { next: new Map() });
      at = at.next.get(s);
    }
    return at;
  }
}
//@end

const lastOf = (row) => deref(row.args[row.args.length - 1]);
//@region tb_better
const BETTER = {                         // is x better than y? (in the order of §5.8)
  min: (x, y) => Prolog.compare(x, y) < 0,
  max: (x, y) => Prolog.compare(x, y) > 0,
};
//@end

class Table {
  constructor(n, goal, mode) {
    this.n = n; this.goal = goal;            // the variant that was asked for, for example path(a, _)
    this.vars = L.varsOf(goal);              // a row holds a value for each of them
    this.mode = mode;                        // undefined, 'min' or 'max': only the best value of the last variable is kept
    this.state = 'new';                      // 'new', 'open' or 'complete'
    this.rows = []; this.index = new Trie(); this.waiting = [];
    this.component = null; this.needs = new Set();
  }

  //@region tb_add
  add(row) {                             // false if the table has this row
    const at = this.index.place(row);
    if (at.row !== undefined) return false;
    at.row = this.rows.length;
    this.rows.push(row);
    return true;
  }
  //@end
  instance(row) { const map = new Map(this.vars.map((v, i) => [v, row.args[i]])); return L.copy(this.goal, map); }
  get answers() { return this.rows.filter((r) => r).map((r) => this.instance(r)); }
}
const withoutLast = (row) => cmp('row', ...row.args.slice(0, -1));

//@region tb_best
class BestTable extends Table {          // mode is 'min' or 'max'
  add(row) {
    const at = this.index.place(withoutLast(row));   // the key
    if (at.row !== undefined) {
      const old = this.rows[at.row];
      if (!BETTER[this.mode](lastOf(row), lastOf(old))) return false;
      this.rows[at.row] = null;          // the old row is not handed out any more
    }
    at.row = this.rows.length;
    this.rows.push(row);
    return true;
  }
}
//@end

class Tables {
  constructor() { this.index = new Trie(); this.all = []; this.open = []; this.modes = new Map(); this.log = null; this.count = 0; }
  at(n) { return this.all[n - 1]; }

  find(goal, asker) {                        // the table of this goal, up to the names of variables; asker: the table whose clauses ask, if any
    const at = this.index.place(goal), mode = this.modes.get(keyOf(goal)), t = at.table ||= this.all[this.all.push(new (mode ? BestTable : Table)(this.all.length + 1, L.copy(goal), mode)) - 1];
    if (asker) asker.needs.add(t); if (this.log) this.log('call', { table: t, asker, state: t.state }); if (t.state === 'open') this.unite(t); return t;
  }

  //@region tb_component
  begin(table) {                         // its clauses are about to be run
    table.state = 'open';
    table.component = [table];           // for the moment it stands alone
    this.open.push(table.component);
  }

  unite(table) {                         // an open table has been asked again
    const home = table.component, i = this.open.indexOf(home);
    const younger = this.open.splice(i + 1);
    if (this.log && younger.length) this.log('unite', { table, younger: younger.flat() });                   //#
    for (const t of younger.flat()) {    // what was begun after it needs it now
      t.component = home;
      home.push(t);
    }
  }

  close(table) {                         // nothing is left to feed
    const component = table.component;
    if (component[0] !== table) return;  // an older table will do it
    for (const t of component) { t.state = 'complete'; t.waiting = []; }
    this.open.pop();
    if (this.log) this.log('complete', { tables: [...component] });                                          //#
  }
  //@end

  //@region tb_next
  next(table) {                          // a waiting goal and an answer it has not had
    const component = table.component;
    if (component[0] !== table) return null;       // the oldest one does this for all
    for (const { rows, waiting } of component)
      for (const w of waiting) {
        while (w.had < rows.length && !rows[w.had]) w.had++;
        if (w.had < rows.length) return { goal: w, row: rows[w.had++] };
      }
    return null;
  }
  //@end

  abandon(mark) {                            // after an error: tables whose clauses were running above this place of the stack are forgotten
    const gone = new Set(this.open.flat().filter((t) => t.base >= mark)); if (!gone.size) return;
    for (const t of gone) { t.state = 'broken'; this.index.place(t.goal).table = undefined; }
    for (const c of this.open) { const rest = c.filter((t) => !gone.has(t)); c.length = 0; c.push(...rest); for (const t of c) t.waiting = t.waiting.filter((w) => !gone.has(w.into)); } this.open = this.open.filter((c) => c.length);
  }
  dependents(table) { const out = new Set([table]); for (const t of out) for (const u of this.all) if (u.needs.has(t) && u.state === 'complete') out.add(u); return [...out]; }       // the tables whose answers rest on this one, itself first
  forget(table) { this.index.place(table.goal).table = undefined; table.state = 'forgotten'; }                 // the next call of the goal begins a new table
  get done() { return this.all.filter((t) => t.state === 'complete'); }
}

/* ------------------------------------------------------------------ the library, a module of its own (§5.10): its names get the prefix tabling: when it is read */
// The chapter prints tabled, evaluate, run, finish and step from this text; checks/16.js compares.
const LIBRARY = String.raw`
tabled(Goal, Clauses) :-
    table_find(Goal, Table, Row, State),
    (   State == new -> evaluate(Clauses, Row, Table) ; true ),
    (   table_complete(Table) -> table_row(Table, Row)
    ;   shift(wait(Table, Row))
    ).

evaluate(Clauses, Row, Table) :-
    table_begin(Table),
    run(Clauses, Row, Table),
    finish(Table).

run(Goal, Row, Table) :-
    reset(Goal, wait(Source, Answer), Rest),
    (   Rest == 0 -> table_add(Table, Row)
    ;   table_wait(Source, waiting(Answer, Rest, Row, Table))
    ),
    fail.
run(_, _, _).

finish(Table) :-
    repeat, \+ step(Table), !,
    table_close(Table).

step(Table) :-
    table_next(Table, waiting(Answer, Rest, Row, Into), Answer),
    run(Rest, Row, Into).

repeat.
repeat :- repeat.

memo(Goal, Clauses) :-
    table_find(Goal, Table, Row, State),
    (   State == new -> table_begin(Table), collect(Clauses, Row, Table) ; true ),
    table_row(Table, Row).

memo_again(Goal, Clauses) :-
    table_find(Goal, Table, Row, State),
    (   State == complete -> table_row(Table, Row)
    ;   State == new -> table_begin(Table), collect(Clauses, Row, Table), table_row(Table, Row)
    ;   call(Clauses)
    ).

collect(Clauses, Row, Table) :- call(Clauses), table_add(Table, Row), fail.
collect(_, _, Table) :- table_close(Table).

absent(Goal, Clauses) :-
    table_find(Goal, Table, Row, State),
    (   State == new -> evaluate(Clauses, Row, Table) ; true ),
    \+ table_assumed(Goal).
`;

/* ------------------------------------------------------------------ the machine */
const CUT_LEVEL = cell(CON, intern('$cut')), FRAME = '$frame', UNUSED = cell(INT, 0);
const pair = (mem, first, rest) => { const a = mem.reserve(2); mem.cells[a] = first; mem.cells[a + 1] = rest; return cell(LIS, a); };

class Machine extends Engine.Machine {
  constructor(clauses, goals, opts = {}) {
    super(clauses, goals, opts); this.tables = opts.tables || new Tables(); this.tables.modes = modesOf(opts.system); this.tables.abandon(0); this.assumed = opts.assumed; this.runs = new Map();
  }
  makeProgram(opts) { return new Program(opts); }

  //@region tb_reset
  end_reset() {                          // behind the call: the goal has succeeded
    return this.mem.unify(this.load(-2), cell(INT, 0));
  }

  shift() {                              // A1: the term for the reset
    const { mem, program } = this, c = mem.cells, frames = [];
    let { cp, e } = this;
    while (cp !== program.behindReset || !this.fits(this.x[1], c[e + 3])) {
      if (cp === 0) throw this.noReset(this.x[1]);
      frames.push(this.pack(cp, e));     // the rest of one clause
      cp = c[e + 1];
      e = c[e];
    }
    let rest = Cells.NIL;
    for (const f of frames.reverse()) rest = pair(mem, f, rest);
    this.e = e;                          // now we are behind the call in reset/3
    return mem.unify(this.load(-1), this.x[1])
      && mem.unify(this.load(-2), mem.block('call_continuation', [rest]))
      && this.deallocate() && this.proceed();
  }

  pack(cp, e) {                          // an environment, and the place to go on in it
    const { mem, code } = this, n = mem.cells[e + 2], args = [cell(INT, cp)];
    const live = code[cp - 1].live, cuts = this.program.cutsAt(cp);
    for (let i = 1; i <= n; i++) {
      if (live && !live.includes(i)) args.push(UNUSED);          // not needed any more
      else if (cuts.has(i)) args.push(CUT_LEVEL);
      else args.push(mem.global(mem.cells[e + 2 + i]));
    }
    return mem.block(FRAME, args);
  }
  //@end

  //@region tb_resume
  resume() {                             // the code of call_continuation/1
    const { mem, b } = this, frames = [];
    for (let l = mem.deref(this.x[1]); isList(l); l = mem.deref(mem.rest(l)))
      frames.push(valueOf(mem.deref(mem.first(l))));
    for (const a of frames.reverse()) {              // the outermost clause first
      const n = symbols[valueOf(mem.cells[a])].arity - 1;
      this.allocate(n);
      for (let i = 1; i <= n; i++) {
        const y = mem.cells[a + 1 + i];
        this.store(-i, y === CUT_LEVEL ? cell(INT, b) : y);
      }
      this.cp = valueOf(mem.cells[a + 1]);
    }
    return this.proceed();
  }
  //@end
  fits(ball, pattern) { const seen = new Map(); return L.unify(this.mem.read(this.mem.global(ball), seen), this.mem.read(pattern, seen), []); }
  noReset(ball) { return isoError(cmp('existence_error', con('reset/3'), this.mem.read(ball))); }

  // table_row(Table, Row): once for every row. A3 is the number of the next one; each_row comes first, more_rows when the machine comes back.
  each_row() {
    const t = this.tables.at(this.int(1)), { rows } = t, { x } = this; let i = this.int(3); if (i === 0 && t.state === 'open' && this.tables.log) this.tables.log('read', { table: t });
    while (i < rows.length && !rows[i]) i++; if (i >= rows.length) return false;
    let j = i + 1; while (j < rows.length && !rows[j]) j++; if (j < rows.length) { x[3] = cell(INT, j); this.save(this.p, 3); }         // p: the instruction more_rows
    return this.mem.unify(x[2], this.mem.build(rows[i])) && this.proceed();
  }
  more_rows() { this.newest(this.mem.cells[this.b]); this.p--; return this.each_row(); }
  int(i) { return valueOf(this.mem.deref(this.x[i])); }

  asker() {                                  // the table for which the running clauses are run: found in the environment of the nearest run/3 (or collect/3)
    const c = this.mem.cells, { homes } = this.program; let { cp, e } = this;
    while (cp !== 0 && !homes.has(cp)) { cp = c[e + 1]; e = c[e]; }
    return cp === 0 ? null : this.tables.at(valueOf(this.mem.deref(c[e + 2 + homes.get(cp)])));
  }

  raise(ball) { let mark = 0; try { const ok = super.raise(ball); mark = this.room(0); return ok; } finally { this.tables.abandon(mark); } }              // tables begun above the catch are given up; without a catch, all open ones

  declare() {                                // the code of table/1: the directive only notes what is to be tabled
    const s = this.opts.system, tabled = s.tabled ||= new Map(), itemsOf = (t) => { t = deref(t); return keyOf(t) === ',/2' ? itemsOf(t.args[0]).concat(itemsOf(t.args[1])) : [t]; };
    for (const t of itemsOf(this.mem.read(this.x[1]))) {
      if (t.type === 'var') throw Control.instantiationError(); if (t.type === 'cmp' && t.name === '/' && t.args.length === 2) { tabled.set(`${deref(t.args[0]).value}/${deref(t.args[1]).value}`, undefined); continue; }
      const modes = (t.args || []).map((a) => deref(a)), bad = modes.find((a, i) => a.type !== 'var' && !(i === modes.length - 1 && BETTER[a.value])); if (bad || !t.args) throw isoError(cmp('domain_error', con('table_declaration'), t));
      tabled.set(keyOf(t), modes.at(-1).value);
    }
    return true;
  }
  enter(predicate) { if (this.runs) this.runs.set(predicate, (this.runs.get(predicate) || 0) + 1); return super.enter(predicate); }          // counts for the figures
  timesRun(key) { let n = 0; for (const [p, k] of this.runs) if (`${p.name}/${p.arity}` === key) n += k; return n; }
}
const modesOf = (system) => (system && system.tabled) || new Map();

const WORKER = (name) => `${name} tabled`;
const OWN = {                                // code written by hand
  'reset/3': [['allocate', 2], ['get_variable', -1, 2], ['get_variable', -2, 3], ['call', intern('call', 1)], ['end_reset'], ['deallocate'], ['proceed']],
  'shift/1': [['shift']], 'call_continuation/1': [['resume']], 'table/1': [['declare'], ['proceed']],
  'tabling:table_row/2': [['put_constant', cell(INT, 0), 3], ['each_row'], ['more_rows']],
};
Object.assign(Engine.OPERANDS, { end_reset: '', shift: '', resume: '', declare: '', each_row: '', more_rows: '' });

class Program extends Engine.Program {
  find(name, arity) {
    const known = this.table.has(intern(name, arity)), pred = super.find(name, arity), key = `${name}/${arity}`; if (known || pred.entry !== undefined) return pred;
    if (OWN[key]) { this.write(pred, OWN[key]); if (key === 'reset/3') this.behindReset = pred.entry + 4; }
    else if (library.has(key)) { pred.own = true; for (const c of library.get(key)) pred.clauses.push(Object.assign(Engine.compile(c), { source: c })); this.link(pred); if (key === 'tabling:run/3' || key === 'tabling:collect/3') { const [at, table] = this.home(pred); this.homes.set(at, table); } }
    return pred;
  }
  home(pred) { const c = pred.clauses[0]; return [c.at + c.code.findIndex((i) => i[0] === 'call') + 1, c.names.indexOf('Table') + 1]; }          // the address behind its first call, and the number of the variable Table
  get homes() { return this.homeMap ||= new Map(); }
  get behindReset() { return this.behind ?? -1; } set behindReset(a) { this.behind = a; }

  // A tabled predicate p/2 is stored as 'p tabled'/2, and p/2 gets one clause that calls the library.
  add(clauses) {
    const { system, memo, assumed } = this.opts, tabled = modesOf(system), call = memo ? (memo === 'again' ? 'tabling:memo_again' : 'tabling:memo') : 'tabling:tabled', seen = new Map();
    const moved = clauses.map((c) => {
      const h = c.head, key = keyOf(h), body = assumed ? c.body.map((g) => this.absent(g, tabled)) : c.body; if (!tabled.has(key)) return assumed ? { ...c, body } : c;
      seen.set(key, h); return { ...c, body, head: worker(h) };
    });
    for (const [key, h] of seen) {
      const args = (h.args || []).map((_, i) => L.mkvar('ABCDEFGHIJKLMNOPQRSTUVWXYZ'[i] || `V${i}`)), best = tabled.get(key), given = [...args]; if (best) args[args.length - 1] = L.mkvar('Best');
      const make = (as) => as.length ? cmp(h.name, ...as) : h, goal = make(args); moved.push({ head: make(given), body: [cmp(call, goal, worker(goal)), ...(best ? [cmp('=', given.at(-1), args.at(-1))] : [])], n: 0, text: '' });
    }
    super.add(moved);
  }
  absent(goal, tabled) { const g = deref(goal), of = g.type === 'cmp' && g.name === '\\+' && g.args.length === 1 ? deref(g.args[0]) : null; return of && of.type !== 'var' && tabled.has(keyOf(of)) ? cmp('tabling:absent', of, worker(of)) : goal; }

  cutsAt(cp) {                               // which Yi of the clause around this address hold a cut barrier; found once for every clause
    const o = this.owner[cp - 1], c = o && o.pred.clauses.find((c) => c.at <= cp - 1 && cp - 1 < c.at + c.code.length); if (!c) return NONE;
    if (!c.cuts) { c.cuts = new Set(c.code.filter((i) => i[0] === 'get_level' || i[0] === 'get_choice').map((i) => -i[1])); if (o.pred.own && /^\$(and|or|then|if)$/.test(o.pred.name)) c.names.forEach((n, i) => { if (n === 'K') c.cuts.add(i + 1); }); } return c.cuts;
  }
}
const NONE = new Set(), worker = (h) => h.type === 'cmp' ? cmp(WORKER(h.name), ...h.args) : con(WORKER(h.value));

/* the goals of the library that work on the table space; the arguments are in A1, A2, … */
const native = (key, run) => { const i = key.lastIndexOf('/'); Engine.BUILTIN.set(`tabling:${key}`, { name: `tabling:${key.slice(0, i)}`, arity: +key.slice(i + 1), run }); };
const readAll = (m, c, seen = new Map()) => m.mem.read(m.mem.global(c), seen);
native('table_find/4', (m) => {
  const seen = new Map(), goal = readAll(m, m.x[1], seen), at = new Map([...seen].map(([a, v]) => [v, a])), t = m.tables.find(goal, m.asker()), { mem, x } = m;
  return mem.unify(x[2], cell(INT, t.n)) && mem.unify(x[3], mem.build(rowOf(L.varsOf(goal)), at)) && mem.unify(x[4], cell(CON, intern(t.state)));
});
native('table_begin/1', (m) => { const t = m.tables.at(m.int(1)); t.base = m.e; m.tables.begin(t); return true; });
native('table_complete/1', (m) => m.tables.at(m.int(1)).state === 'complete');
native('table_add/2', (m) => { const t = m.tables.at(m.int(1)), row = readAll(m, m.x[2]), log = m.tables.log, gone = () => t.rows.reduce((n, r) => n + (r === null), 0), was = log && gone(), isNew = t.add(row); if (log) log('answer', { table: t, row, isNew, better: gone() > was }); return true; });
native('table_wait/2', (m) => {
  const w = readAll(m, m.x[2]), source = m.tables.at(m.int(1)), into = m.tables.at(w.args[3].value); m.needsAll(w.args[1], source);
  const goal = { n: ++m.tables.count, term: w, source, into, had: 0 }; source.waiting.push(goal); if (m.tables.log) m.tables.log('wait', { goal }); return true;
});
native('table_next/3', (m) => { const f = m.tables.next(m.tables.at(m.int(1))); if (!f) return false; if (m.tables.log) m.tables.log('feed', f); return m.mem.unify(m.x[2], m.mem.build(f.goal.term)) && m.mem.unify(m.x[3], m.mem.build(f.row)); });
native('table_close/1', (m) => { m.tables.close(m.tables.at(m.int(1))); return true; });
native('table_assumed/1', (m) => { const t = m.assumed && m.assumed.index.place(readAll(m, m.x[1])).table; return !!t && t.answers.length > 0; });
const rowOf = (args) => args.length ? cmp('row', ...args) : con('row');

// A waiting goal is run once for every answer. If its clause still has a cut to do, or if it stands under \+, in a condition or in a findall, it needs all answers at once.
Machine.prototype.needsAll = function (rest, source) {
  for (let l = deref(rest.args[0]); l.type === 'cmp'; l = deref(l.args[1])) {
    const f = deref(l.args[0]), o = this.program.owner[f.args[0].value - 1], bag = o && o.pred.own && o.pred.name === '$fill', level = f.args.slice(1).some((a) => a.type === 'con' && a.value === '$cut') && !(o.pred.own && o.pred.name === '$and');
    if (bag || level) throw isoError(cmp('incomplete_table', source.goal));
  }
};

const conjuncts = (t) => { t = deref(t); return keyOf(t) === ',/2' ? [t.args[0], ...conjuncts(t.args[1])] : [t]; };
const library = new Map();                   // key -> clauses, with the names of the module written out
{
  const r = new Prolog.Reader(LIBRARY), read = []; for (let c; (c = r.clause());) read.push(c.term); const parts = (t) => keyOf(t) === ':-/2' ? [deref(t.args[0]), t.args[1]] : [t, null];
  const own = new Set(read.map((t) => keyOf(parts(t)[0]))), name = (t) => { t = deref(t); const k = t.type === 'var' ? '' : keyOf(t); if ([',/2', ';/2', '->/2', '\\+/1'].includes(k)) return cmp(t.name, ...t.args.map(name)); return own.has(k) || /^table_/.test(k) ? t.type === 'cmp' ? cmp(`tabling:${t.name}`, ...t.args) : con(`tabling:${t.value}`) : t; };
  for (const t of read) { const [h, b] = parts(t), head = name(h), key = keyOf(head); if (!library.has(key)) library.set(key, []); library.get(key).push({ head, body: b ? conjuncts(name(b)) : [] }); }
}

/* ------------------------------------------------------------------ what is left of a clause, as goals: for printing a continuation */
const goalOf = (g) => g.op === 'and' ? g.goals.map(goalOf).reduceRight((r, x) => cmp(',', x, r)) : g.goal || (g.op === 'cut' ? con('!') : g.op === 'fail' ? con('fail') : g.op === 'true' ? con('true') : g.op === 'or' ? cmp(';', goalOf(g.a), goalOf(g.e)) : g.e ? cmp(';', cmp('->', goalOf(g.c), goalOf(g.t)), goalOf(g.e)) : cmp('->', goalOf(g.c), goalOf(g.t)));
function behind(g, goal) {                   // the goals that follow this one in the body, or null if it does not occur there
  if (g.goal === goal) return []; if (g.op === 'and') { for (let i = 0; i < g.goals.length; i++) { const r = behind(g.goals[i], goal); if (r) return [...r, ...g.goals.slice(i + 1).map(goalOf)]; } return null; }
  if (g.op === 'if') { const r = behind(g.c, goal); return r ? [...r, con('!'), ...conjuncts(goalOf(g.t))] : behind(g.t, goal) || (g.e && behind(g.e, goal)); } if (g.op === 'or') return behind(g.a, goal) || behind(g.e, goal); return null;
}
// -> one entry for each captured clause, innermost first: { pred, clause, goals, at, values: [[name, term]] }. It works on the terms of `rest` itself, so give it a copy of anything that is still needed. Unbound variables get the names of the clause.
function partsOf(machine, rest) {
  const { program } = machine, frames = []; for (let l = deref(rest.args[0]); l.type === 'cmp'; l = deref(l.args[1])) frames.push(deref(l.args[0]));
  return frames.reverse().map((f) => {       // names come from the outer clause first
    const at = deref(f.args[0]).value, o = program.owner[at - 1], c = o.pred.clauses.find((c) => c.at <= at - 1 && at - 1 < c.at + c.code.length), map = new Map(), values = [], live = program.code[at - 1].live, me = { pred: `${o.pred.name.replace(/ tabled$/, '')}/${o.pred.arity}`, clause: c ? c.n || o.n : 0, goals: [], at, values };
    if (!c) return me;
    c.permanent.forEach((v, i) => { const t = deref(f.args[i + 1]); if (live && !live.includes(i + 1) || (t.type === 'con' && t.value === '$cut')) return; map.set(v, t); values.push([v.name, t]); });
    if (c.n === 0 && c.source) { const [given, best] = c.permanent.map((v) => map.get(v)); if (best && best.type === 'var' && best !== given) best.ref = given; return me; }      // the clause that calls the library: only Given = Best is left, and we carry it out
    for (const [name, t] of values) if (t.type === 'var' && /^_/.test(t.name)) t.name = name; me.goals = (behind(c.body, program.code[at - 1].part) || []).map((g) => L.copy(g, map, (n) => n)); return me;
  }).reverse();
}
const write = (t) => Prolog.writeq(t, { name: (v) => v.name });
const restText = (machine, rest) => partsOf(machine, rest).flatMap((p) => p.goals).map(write).join(', ');

/* ------------------------------------------------------------------ programs as text */
const prepare = (system) => { system.ops.add(1150, 'fx', 'table'); system.tabled = new Map(); };
function load(source, query, opts = {}) {    // -> { system, clauses, goals, machine, vars }; a mistake is a Ball with message and line
  const system = new Prolog.System({ Machine, prepare }); system.load(source); if (system.warnings.length) { const e = new Ball(con('directive')), m = system.warnings[0].match(/^line (\d+): (.*)$/); e.line = +m[1]; e.message = m[2]; throw e; }
  if (opts.plain) system.tabled = new Map(); if (opts.tabled) for (const k of opts.tabled) system.tabled.set(k, undefined); const out = { system, clauses: system.program, vars: [] }; if (query === undefined) return out;
  const q = system.read(String(query).replace(/^\s*\?-/, '')); out.vars = q.vars; out.goals = conjuncts(Prolog.asBody(q.term, system.home)); out.machine = new Machine(system.program, out.goals, { ...opts, system }); return out;
}
const answerOf = (r) => Prolog.answerText(Prolog.bindings(r.vars, r.machine.values(r.vars)), r.system.ops);
// { answers: [text], end: 'finished' | 'more' | 'error' | 'stopped', error, machine, tables }. opts: limit, memo ('now' | 'again'), plain (ignore the directive), tables (keep them between queries), log
function solve(source, query, { answers = 20, log, ...opts } = {}) {
  const tables = opts.tables || new Tables(), r = load(source, query, { limit: 3e6, ...opts, tables }), out = { answers: [], end: 'more', ...r, tables }; if (log) tables.log = (what, data) => log(what, data, out);
  try { while (out.answers.length < answers) { if (!r.machine.next()) { out.end = 'finished'; break; } out.answers.push(answerOf(r)); } } catch (e) { if (e instanceof Ball) { out.end = 'error'; out.error = write(L.copy(e.term)); } else if (e instanceof Prolog.Stopped || e instanceof RangeError) { out.end = 'stopped'; out.error = e.message; } else throw e; } finally { tables.log = null; } return out;
}

/* ------------------------------------------------------------------ negation inside a component: the two bounds of §15.4, on the goals that were asked */
//@region tb_bounds
function wellFounded(source, query) {
  const goals = [query];                 // what has been asked, the query first
  const answers = (assumed) => {         // \+ G holds if G has no answer in `assumed`
    const tables = new Tables();
    for (const g of goals) runAll(source, g, { tables, assumed });
    for (const t of tables.all.slice(goals.length)) goals.push(write(t.goal));
    return tables;
  };
  let sure = new Tables(), before, possible;
  do {
    before = countRows(sure);
    possible = answers(sure);            // too much is possible, never too little
    sure = answers(possible);            // too little is sure, never too much
  } while (countRows(sure) > before);
  return { sure, possible };
}
//@end
const countRows = (tables) => tables.all.reduce((n, t) => n + t.answers.length, 0);
function runAll(source, goal, opts) { const { machine } = load(source, goal, { limit: 3e6, ...opts }); while (machine.next()); }

/* ------------------------------------------------------------------ a recorded run: what the tables look like after every event */
const showGoal = (goal) => Prolog.writeq(L.copy(goal), { name: () => '_' }).replace(/\s/g, ''), showRow = (table, row) => showGoal(table.instance(row));
const values = (row) => (row.args || []).map(write).join(', ');
function record(source, query, { max = 400, answers = 30, ...opts } = {}) {
  const frames = [], names = new Map(); let out = null, last = null;
  const show = (t) => ({ n: t.n, goal: showGoal(t.goal), state: t.state, rows: t.rows.map((r) => r && (values(r) || 'yes')), needs: [...t.needs].map((x) => x.n), component: t.component && t.state === 'open' ? t.component[0].n : null, waiting: t.waiting.map(showWait) });
  const showWait = (w) => { if (!names.has(w)) { const t = L.copy(w.term), parts = partsOf(out.machine, deref(t.args[1])), row = deref(t.args[0]), res = deref(t.args[2]); names.set(w, { n: w.n, rest: parts.flatMap((p) => p.goals).map(write).join(', '), wants: values(row).replace(/\b_\d+/g, '_'), gives: values(res), source: w.source.n, into: w.into.n, clause: parts.length ? parts[0].clause : 0 }); } return { ...names.get(w), had: w.had }; };
  const snap = (event, text, extra = {}) => { if (frames.length > max) throw new Prolog.Stopped(`the recording stops after ${max} events`); frames.push({ event, text, tables: out ? out.tables.all.map(show) : [], open: out ? out.tables.open.map((c) => c.map((t) => t.n)) : [], ...extra }); };
  const log = (what, d, o) => {
    out = o; const by = d.asker ? `the clauses of \`${showGoal(d.asker.goal)}\` ask` : 'the query asks';
    if (what === 'call') { const g = showGoal(d.table.goal); last = d.state; snap('call', d.state === 'new' ? `A new goal: ${by} for \`${g}\`. It gets a table, and its clauses are run.` : d.state === 'complete' ? `${cap(by)} for \`${g}\`. Its table is complete, so the answers are read from it.` : `${cap(by)} for \`${g}\`, whose table is still open.`, { table: d.table.n, by: d.asker && d.asker.n, state: d.state }); }
    if (what === 'answer') snap('answer', d.isNew ? `\`${showRow(d.table, d.row)}\` is ${d.better ? 'better than what the table had, and takes its place' : 'a new answer'}.` : `\`${showRow(d.table, d.row)}\` ${d.table.mode ? 'is no better than what the table has' : 'is in the table already'}. Nothing is added.`, { table: d.table.n, row: values(d.row) || 'yes', isNew: d.isNew, better: d.better });
    if (what === 'wait') { const w = showWait(d.goal); snap('wait', `A goal waits for answers of \`${showGoal(d.goal.source.goal)}\`. ${w.rest ? `With each answer ${w.wants || 'yes'} it will go on with \`${w.rest}\`.` : `Nothing is left behind it, so each answer is at once an answer of \`${showGoal(d.goal.into.goal)}\`.`}`, { goal: w }); }
    if (what === 'feed') { const w = showWait(d.goal); snap('feed', `The answer \`${showRow(d.goal.source, d.row)}\` is handed to the goal that waits for it${w.rest ? `, which goes on with \`${w.rest}\`` : ''}.`, { goal: w, row: values(d.row) || 'yes' }); }
    if (what === 'unite') snap('unite', `\`${showGoal(d.table.goal)}\` was begun before ${list(d.younger)}. Now ${d.younger.length > 1 ? 'they have' : 'both have'} to be finished together, so ${d.younger.length > 1 ? 'they join' : 'the younger one joins'} its component.`, { table: d.table.n, younger: d.younger.map((t) => t.n) });
    if (what === 'read') snap('read', `The table of \`${showGoal(d.table.goal)}\` is not finished. It has ${d.table.rows.length ? list2(d.table.rows.map(values)) : 'no answer'} at this moment, and nothing else is handed out.`, { table: d.table.n });
    if (what === 'complete') snap('complete', `${opts.memo ? 'The clauses are finished.' : 'No waiting goal has an answer left to take.'} ${list(d.tables)} ${d.tables.length > 1 ? 'are' : 'is'} complete.`, { done: d.tables.map((t) => t.n) });
  };
  const r = solve(source, query, { answers, ...opts, log });
  return { ...r, frames, events: frames.length };
}
const list2 = (a) => a.length > 1 ? `${a.slice(0, -1).join(', ')} and ${a.at(-1)}` : `only ${a[0]}`, cap = (s) => s[0].toUpperCase() + s.slice(1), list = (ts) => { const g = ts.map((t) => `\`${showGoal(t.goal)}\``); return g.length > 1 ? `${g.slice(0, -1).join(', ')} and ${g.at(-1)}` : g[0]; };

return { Trie, Table, BestTable, Tables, Machine, Program, LIBRARY, BETTER, symbolsOf, load, solve, wellFounded, record, partsOf, restText, showGoal, showRow, values, write, WORKER };
})();
globalThis.Tabling = Tabling;
