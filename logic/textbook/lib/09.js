// lib/09.js: finding clauses (Chapter 9): switches on arguments, indexes made when a call needs them, and predicates that change.
// The machine is that of lib/08.js with another way into a predicate. Chapters 10 and 16 extend it; see lib/09.md.
// Lines ending in //# count, name or serve the figures; the listings leave them out.
const Index = (() => {
'use strict';
const { REF, STR, CON, INT, FUN, cell, tagOf, valueOf, symbols, intern } = Cells;
const { con, cmp, mkvar, keyOf: functorText, deref } = L, { constantOf, functorOf, isPair } = Wam;
const { Ball, isoError, instantiationError, typeError } = Control, { Stopped, permissionError } = Prolog;
const { OPERANDS, compile } = Engine;

/* ------------------------------------------------------------------ keys */
const PAIR = cell(FUN, intern('.', 2));      // the key of every list that is not empty

//@region ix-key
function keyOf(mem, c) {                 // the key of a cell, null if there is none
  c = mem.deref(c);
  if (tagOf(c) === REF) return null;                 // unbound: every head can match
  if (tagOf(c) === Cells.ATT) return null;           // Chapter 11: a variable too                            //#
  if (tagOf(c) === STR) return mem.cells[valueOf(c)];        // the functor
  if (Cells.isList(c)) return PAIR;                  // the functor '.'/2
  return c;                                          // a constant
}
//@end

//@region ix-part
function part(mem, c, j) {               // argument j of the compound term in cell c
  c = mem.deref(c);
  if (Cells.isList(c)) return j === 1 ? mem.first(c) : mem.rest(c);
  return mem.cells[valueOf(c) + j];
}
//@end

// the key at a place of a clause's head. A place is [i], argument i, or [i, j], argument j of the term in argument i, and so on
function headKey(clause, place) {
  let t = clause.head;
  for (const i of place) { t = deref(t); if (t.type !== 'cmp') return null; t = t.args[i - 1]; }
  t = deref(t); return t.type === 'var' ? null : t.type === 'con' ? constantOf(t) : isPair(t) ? PAIR : functorOf(t);
}
const DEEPEST = 4;                           // so many levels of a term are looked at
let read = 0;                                // counts every look at a clause for the sake of an index

/* ------------------------------------------------------------------ switches */
//@region ix-split
function split(clauses, place) {         // which clauses can match which key there?
  const table = new Map(), rest = [];
  for (const c of clauses) {
    read++;                                                                                                  //#
    const key = headKey(c, place);
    if (key === null) {                              // a variable matches every key
      for (const bucket of table.values()) bucket.push(c);
      rest.push(c);
    } else {
      if (!table.has(key)) table.set(key, [...rest]);
      table.get(key).push(c);
    }
  }
  return { table, rest };                // rest: for a key that is not in the table
}
//@end

//@region ix-left
function left(clauses, place) {          // how many clauses a call keeps on average
  const { table, rest } = split(clauses, place);
  if (table.size === 1 && rest.length === 0)         // one key: see Section 9.7
    return within(clauses, place, [...table.keys()][0]);
  let sum = rest.length;                             // a key that no clause has
  for (const bucket of table.values()) sum += bucket.length;
  return sum / (table.size + 1);
}
//@end

//@region ix-within
function within(clauses, place, key) {   // all clauses have this key: look inside
  const places = inside(place, key);
  return Math.min(clauses.length, ...places.map((p) => left(clauses, p)));
}

function inside(place, key) {            // the places of the arguments of f(…), key f/n
  if (tagOf(key) !== FUN || place.length === DEEPEST) return [];
  const { arity } = symbols[valueOf(key)];
  return Array.from({ length: arity }, (_, j) => [...place, j + 1]);
}
//@end

//@region ix-rank
function rank(bucket) {                  // the places worth a switch, the best first
  const { clauses, places } = bucket;
  return places.map((place) => ({ place, left: left(clauses, place), table: null }))
    .filter((s) => s.left < clauses.length)
    .sort((a, b) => a.left - b.left);
}
//@end
const NONE = [];

class Bucket {                               // the clauses that a call may still have to try
  constructor(clauses, places) { this.clauses = clauses; this.places = places; this.ranked = null; this.entry = undefined; }
  get size() { return this.clauses.length; }
  get switches() { return this.size < 2 ? NONE : this.ranked ??= rank(this); }
  get made() { return (this.ranked ?? NONE).filter((s) => s.table); }          // those that have a table by now
}

/* ------------------------------------------------------------------ predicates that change */
//@region ix-list
class ClauseList {                       // clauses in order, with room at both ends
  constructor(clauses = []) {
    this.front = [];                     // position −1 is front[0], −2 is front[1]
    this.back = clauses;                 // position 0 is back[0]
  }
  get first() { return -this.front.length; }
  at(p) { return p < 0 ? this.front[-p - 1] : this.back[p]; }

  next(p, g) {                           // the next clause that generation g sees
    for (; p < this.back.length; p++) {
      const c = this.at(p);
      if (c.born <= g && g < c.died) return p;
      this.skipped++;                                                                                        //#
    }
    return null;                         // none from position p on
  }
}
//@end
ClauseList.prototype.skipped = 0;

class Changing extends Bucket {              // the same for a dynamic predicate: a list that grows, and is renewed when most of it is erased
  constructor(clauses, places, predicate) { super(null, places); this.list = new ClauseList(clauses); this.list.predicate = predicate; this.living = clauses.length; this.dead = 0; this.predicate = predicate; }
  get clauses() { const { list } = this, out = []; if (!list) return out; for (let p = list.first; p < list.back.length; p++) if (list.at(p).died === Infinity) out.push(list.at(p)); return out; }
  set clauses(_) {}
  get size() { return this.living; }
}

/* ------------------------------------------------------------------ the program */
class Program extends Engine.Program {
  constructor(opts = {}) {
    super(opts); this.kind = opts.index ?? 'any';                       // 'none': as in Chapter 8; 'first': a switch on the first argument; 'any': every argument, when a call needs it
    this.nowhere = this.put(['fail']); this.again = this.put(['again']); this.againClause = this.put(['again_clause']); this.put(['proceed']);
    this.generation = 0; this.lists = new Map(); this.numbers = 0; this.holes = new Map(); this.erased = []; this.patience = opts.patience ?? 64; this.blocks = new Map(); this.freed = 0; this.changes = []; this.added = new WeakSet(); this.lastNumber = 0;
  }
  put(ins, pred = null, n = 0) { while (this.owner.length < this.code.length) this.owner.push(null); this.code.push(ins); this.owner.push(pred && { pred, n }); return this.code.length - 1; }
  places(arity) { return this.kind === 'none' ? [] : this.kind === 'first' ? (arity ? [[1]] : []) : Array.from({ length: Math.min(arity, 16) }, (_, i) => [i + 1]); }
  inner(place, key) { return this.kind === 'any' && this.opts.deep !== false ? inside(place, key) : []; }
  bucket(clauses, places, predicate) { return predicate.dynamic ? new Changing(clauses, places, predicate) : new Bucket(clauses, places); }

  add(clauses) {                             // a program that is asked several queries gets its clauses only once
    const fresh = clauses.filter((c) => !this.added.has(c)); for (const c of fresh) { this.added.add(c); const key = functorText(c.head); if (key in OWN) { const e = permissionError('modify', 'static_procedure', cmp('/', con(c.head.name ?? c.head.value), con((c.head.args || []).length))); e.line = c.line; e.message = `${key} is built in and cannot be defined again`; throw e; } this.lastNumber = Math.max(this.lastNumber, c.n || 0); }
    super.add(fresh);
  }
  define(clause) { if (this.asked) this.release(this.asked); const pred = super.define(clause); this.asked = pred.clauses[0]; return pred; }          // the clause of the last query is not needed any more

  link(predicate) {                          // the clauses of a predicate are known, or have become more
    const { clauses, arity } = predicate; for (const c of clauses) if (c.at === undefined) this.lay(c, predicate);
    if (predicate.dynamic) { for (const c of clauses) if (c.born === undefined) { c.born = 0; c.died = Infinity; } predicate.all = this.bucket(clauses, this.places(arity), predicate); if (predicate.entry === undefined || !predicate.changing) { predicate.entry = this.put(['read', predicate], predicate); predicate.changing = true; } return; }
    if (clauses.length === 1) { predicate.entry = clauses[0].at; return; }
    if (this.kind === 'none') predicate.entry = this.block(clauses, predicate); else if (this.kind === 'first' && arity > 0) this.first(predicate); else { predicate.all = this.bucket(clauses, this.places(arity), predicate); predicate.entry = this.put(['select', predicate], predicate); }
  }

  //@region ix-first
  first(predicate) {                     // a predicate that begins with a switch on A1
    const { table, rest } = split(predicate.clauses, [1]), addresses = new Map();
    const block = (clauses) => this.block(clauses, predicate);
    for (const [key, clauses] of table) addresses.set(key, block(clauses));
    predicate.entry = this.put(['switch', 1, {
      unbound: block(predicate.clauses), table: addresses, rest: block(rest),
    }], predicate);
  }
  //@end

  //@region ix-block
  block(clauses, predicate) {            // code that tries these clauses in turn
    const n = clauses.length, start = this.code.length;
    if (n === 0) return this.nowhere;    // the address of the instruction fail
    if (n === 1) return clauses[0].at;   // no choice, no choice point
    clauses.forEach((c, i) => this.put(
      i === 0 ? ['try', c.at, predicate.arity]
        : [i < n - 1 ? 'retry' : 'trust', c.at], predicate));
    this.blocks.set(start, clauses);                                                                         //#
    return start;
  }
  //@end

  //@region ix-fill
  fill(s, bucket, predicate) {           // make the table of a switch
    const { table, rest } = split(bucket.clauses, s.place);
    const others = bucket.places.filter((p) => p !== s.place);       // still to be used
    s.table = new Map();
    for (const [key, clauses] of table)
      s.table.set(key,
        this.bucket(clauses, [...others, ...this.inner(s.place, key)], predicate));
    s.rest = this.bucket(rest, others, predicate);
  }
  //@end

  /* the code of a clause: in a hole that an erased clause has left, or behind everything else */
  lay(clause, pred) {
    const { code } = clause, n = code.length, at = this.holes.get(n)?.pop() ?? this.code.length; clause.at = at; clause.pred = pred; while (this.owner.length < at) this.owner.push(null);
    code.forEach((ins, k) => { const kinds = OPERANDS[ins[0]], out = ins.map((v, i) => i > 0 && kinds[i - 1] === 'l' ? v + at : v); this.code[at + k] = Object.assign(out, { from: ins.from, live: ins.live, arity: ins.arity, head: ins.head, part: ins.part }); this.owner[at + k] = { pred, n: clause.n, k, clause }; });
    for (let i = at; i < at + n; i++) { const ins = this.code[i], j = OPERANDS[ins[0]].indexOf('p') + 1; if (j > 0 && typeof ins[j] === 'number') { const { name, arity } = symbols[ins[j]]; ins[j] = this.find(name, arity); } }
  }
  release(clause) { const n = clause.code.length; if (clause.at === undefined) return; for (let k = 0; k < n; k++) { this.code[clause.at + k] = GONE; this.owner[clause.at + k] = null; } if (!this.holes.has(n)) this.holes.set(n, []); this.holes.get(n).push(clause.at); clause.at = undefined; clause.freed = true; this.freed++; }
  clauseAt(a) { return this.owner[a]?.clause; }

  find(name, arity) {                        // the predicates of this chapter are laid down when a goal names them
    const key = `${name}/${arity}`; if (this.table.has(intern(name, arity))) return super.find(name, arity);
    if (key in OWN) { const pred = this.entry(name, arity), code = OWN[key]; if (code.length && Array.isArray(code[0])) this.write(pred, code); else { pred.own = true; for (const c of code) pred.clauses.push(compile(c)); this.link(pred); } return pred; }
    const m = name.match(/^([a-z]\w*):([^]+)$/); if (m && `${m[2]}/${arity}` in OWN) { const pred = this.entry(name, arity), v = Array.from({ length: arity }, () => mkvar('A')); pred.own = true; pred.clauses.push(compile({ head: cmp(name, ...v), body: [cmp(m[2], cmp(':', con(m[1]), v[0]), ...v.slice(1))] })); this.link(pred); return pred; }       // in another module: the first argument is a clause of that module
    return super.find(name, arity);
  }

  declare(name, arity) {                     // from now on a dynamic predicate
    const pred = this.entry(name, arity); if (pred.dynamic) return pred; if (pred.own) throw permissionError('modify', 'static_procedure', cmp('/', con(name), con(arity))); pred.dynamic = true; pred.entry = undefined; this.link(pred); return pred;
  }

  //@region ix-assert
  assert(clause, predicate, atEnd) {     // clause: compiled, its code laid down
    clause.born = ++this.generation;
    clause.died = Infinity;
    this.file(predicate.all, clause, atEnd, predicate);
  }

  file(bucket, clause, atEnd, predicate) {
    if (bucket.ranked && bucket.living + 1 > 2 * bucket.rankedFor) this.forget(bucket);                      //#
    for (const s of bucket.made) {                   // every table that exists
      const key = headKey(clause, s.place);
      if (key !== null && !s.table.has(key)) this.newKey(s, key, bucket, predicate);
      const all = [...s.table.values(), s.rest];
      for (const b of key === null ? all : [s.table.get(key)])
        this.file(b, clause, atEnd, predicate);
    }
    bucket.living++;
    if (atEnd) bucket.list.back.push(clause);
    else bucket.list.front.push(clause);
    read++;                                                                                                  //#
  }
  //@end
  newKey(s, key, bucket, predicate) { const { rest } = s; s.table.set(key, this.bucket(rest.clauses, [...bucket.places.filter((p) => p !== s.place), ...this.inner(s.place, key)], predicate)); }       // so far: the clauses with a variable there
  forget(bucket) { bucket.ranked = null; }                                   // twice as many clauses as when the places were compared, or a quarter: compare them again

  erase(clause) {                            // false if somebody else was faster
    if (clause.died !== Infinity) return false; clause.died = ++this.generation; this.erased.push(clause); this.drop(clause.pred.all, clause); this.note?.('erased', clause); return true;
  }
  drop(bucket, clause) {                     // the way of `file`, for a clause that is not alive any more
    for (const s of bucket.ranked ?? []) { if (!s.table) continue; const key = headKey(clause, s.place); for (const b of key === null ? [...s.table.values(), s.rest] : [s.table.get(key)].filter(Boolean)) this.drop(b, clause); }
    bucket.living--; bucket.dead++; read++; if (bucket.ranked && bucket.living * 4 < bucket.rankedFor) this.forget(bucket);
    if (bucket.dead > bucket.living + 8 && !this.whole) { const list = new ClauseList(bucket.clauses); list.predicate = bucket.predicate; read += bucket.living; bucket.list = list; bucket.dead = 0; }       // goals that still read the old list keep it
  }
  numberOf(list) { if (list.id === undefined) { list.id = ++this.numbers; this.lists.set(list.id, list); } return list.id; }

  /* what clauses and indexes refer to, for a collector of atoms */
  symbolsHeld() {
    const held = new Set(), of = (c) => { if (tagOf(c) === CON || tagOf(c) === FUN) held.add(valueOf(c)); }; this.code.forEach((ins) => { const kinds = OPERANDS[ins[0]] || ''; for (let i = 1; i < ins.length; i++) if (kinds[i - 1] === 'c' || kinds[i - 1] === 'f') of(ins[i]); if (ins[0] === 'switch') for (const k of ins[2].table.keys()) of(k); });
    const walk = (b) => { for (const s of b.ranked ?? []) if (s.table) { for (const [k, q] of s.table) { of(k); walk(q); } walk(s.rest); } }, term = (t) => { t = deref(t); if (t.type === 'cmp') { held.add(intern(t.name, t.args.length)); t.args.forEach(term); } else if (t.type === 'con' && typeof t.value === 'string') held.add(intern(t.value)); };
    for (const p of this.table.values()) { held.add(intern(p.name, p.arity)); if (p.all) walk(p.all); if (p.dynamic) for (const c of p.all.clauses) if (c.source) { term(c.source.head); c.source.body.forEach(term); } } return held;
  }
}
const GONE = Object.assign(['erased'], { gone: true });
Object.defineProperty(Changing.prototype, 'switches', { get() { if (this.living < 2) return NONE; if (!this.ranked) { this.ranked = rank(this); this.rankedFor = this.living; } return this.ranked; } });

/* ------------------------------------------------------------------ the machine */
class Machine extends Engine.Machine {
  constructor(clauses, goals, opts = {}) { super(clauses, goals, opts); this.program.machine = this; this.looks = 0; if (opts.patience) this.program.patience = opts.patience; if (opts.system) opts.system.database = { from: clauses, program: this.program }; }
  makeProgram(opts) { const d = opts.system?.database; return d && d.from === opts.system.program && d.program.kind === (opts.index ?? 'any') ? d.program : new Program(opts); }          // the clauses that a query has added are there for the next one
  next() { if (this.program.machine !== this) throw new Stopped('another query of this program has begun'); return super.next(); }
  erased() { throw new Error('the machine runs into the code of an erased clause'); }

  //@region ix-switch
  switch(i, { unbound, table, rest }) {  // all of them are addresses of code
    this.looks++;                                                                                            //#
    const key = keyOf(this.mem, this.x[i]);
    this.p = key === null ? unbound : table.get(key) ?? rest;
    return true;
  }
  //@end

  //@region ix-at
  keyAt(place, x) {                      // [2]: argument 2; [1, 3]: argument 3 of the first
    let c = x[place[0]];
    for (const j of place.slice(1)) c = part(this.mem, c, j);
    this.looks++;                                                                                            //#
    return keyOf(this.mem, c);
  }
  //@end

  //@region ix-narrow
  narrow(predicate, x) {                 // the clauses that can match these arguments
    let bucket = predicate.all, key;
    const bound = (s) => (key = this.keyAt(s.place, x)) !== null;
    for (let s; (s = bucket.switches.find(bound)); ) {     // the best one that is bound
      if (!s.table) this.program.fill(s, bucket, predicate);       // its first use
      bucket = s.table.get(key) ?? s.rest;
    }
    return bucket;
  }
  //@end

  //@region ix-select
  select(predicate) {                    // the first instruction of a predicate
    const bucket = this.narrow(predicate, this.x);
    this.p = bucket.entry ??= this.program.block(bucket.clauses, predicate);
    return true;
  }
  //@end

  //@region ix-read
  read(predicate) {                      // the first instruction of a dynamic predicate
    const { list } = this.narrow(predicate, this.x);
    const clause = this.begin(list, predicate.arity, this.program.again);
    if (!clause) return false;
    this.p = clause.at;
    return true;
  }

  begin(list, n, again) {                // the first clause, and a choice point if needed
    const g = this.program.generation, p = list.next(list.first, g);
    if (p === null) return null;
    const more = list.next(p + 1, g);
    if (more !== null) {
      this.x[n + 1] = cell(INT, this.program.numberOf(list));
      this.x[n + 2] = cell(INT, more);
      this.x[n + 3] = cell(INT, g);                  // when this goal began
      this.save(again, n + 3);
    }
    return list.at(p);
  }
  //@end

  //@region ix-again
  again() {                              // back in a dynamic predicate
    this.p = this.further().at;
    return true;
  }

  further() {                            // the clause that the choice point names
    const c = this.mem.cells, end = this.b + 6 + c[this.b + 6];    // its last argument
    const [list, p, g] = [end - 2, end - 1, end].map((a) => valueOf(c[a]));
    const clauses = this.program.lists.get(list), more = clauses.next(p + 1, g);
    if (more === null) this.newest(c[this.b]);       // the last one: as trust does
    else c[end - 1] = cell(INT, more);               // as retry does
    return clauses.at(p);
  }
  //@end

  /* clause/2 and retract/1 look for a clause as a goal would, and then unify it as a term. A1: head, A2: body, A3: the address of its code */
  find_clause() {
    const { mem } = this, pred = this.predicateFor(mem.read(mem.global(this.x[1])), 'access', 'private_procedure'); if (!pred) return false; const { args } = this.open(this.unqualified(this.x[1])), clause = this.begin(this.narrow(pred, [0, ...args]).list, 3, this.program.againClause); return clause ? this.unifyClause(clause) : false;
  }
  again_clause() { return this.unifyClause(this.further()); }
  unifyClause(clause) {
    const { mem } = this, at = new Map(), { head, body } = clause.source, m = clause.pred.name, i = m.indexOf(':'), short = i > 0 ? (head.args ? cmp(m.slice(i + 1), ...head.args) : con(m.slice(i + 1))) : head, all = body.length ? body.reduceRight((b, a) => cmp(',', a, b)) : con('true');
    return mem.unify(this.unqualified(this.x[1]), mem.build(short, at)) && mem.unify(this.x[2], mem.build(all, at)) && mem.unify(this.x[3], cell(INT, clause.at));
  }
  unqualified(c) { const { mem } = this; for (c = mem.deref(c); tagOf(c) === STR && mem.cells[valueOf(c)] === QUALIFIED; c = mem.deref(mem.cells[valueOf(c) + 2])); return c; }
  predicateFor(head, action, type) {         // the dynamic predicate that a head names; null if there is none; an error if it is static
    let module = 'user', t = deref(head); while (functorText(t) === ':/2') { module = Prolog.need('atom', t.args[0]).value; t = deref(t.args[1]); } if (t.type === 'var') throw instantiationError(); if (!Prolog.isOf('callable', t)) throw typeError('callable', t);
    const short = t.name ?? t.value, arity = (t.args || []).length, name = module === 'user' ? short : `${module}:${short}`, pred = this.program.table.get(intern(name, arity)), pi = cmp('/', con(short), con(arity)); if (pred && pred.dynamic) return pred;
    if (pred && (pred.entry !== undefined || pred.own) || `${short}/${arity}` in OWN || Engine.BUILTIN.has(`${short}/${arity}`) || Engine.Library.has(`${short}/${arity}`)) throw permissionError(action, type, pi); return null;
  }
  assertTerm(term, atEnd) {
    let t = deref(term), module = 'user'; while (functorText(t) === ':/2') { module = Prolog.need('atom', t.args[0]).value; t = deref(t.args[1]); } let [head, body] = functorText(t) === ':-/2' ? t.args : [t, null]; head = deref(head); while (functorText(head) === ':/2') { module = Prolog.need('atom', head.args[0]).value; head = deref(head.args[1]); }
    if (head.type === 'var') throw instantiationError(); if (!Prolog.isOf('callable', head)) throw typeError('callable', head); const { system } = this.opts, here = system && (system.modules.get(module) || system.module(module)), goals = body ? conjuncts(Prolog.asBody(body, here)) : [];
    const pred = this.predicateFor(cmp(':', con(module), head), 'modify', 'static_procedure') || this.program.declare(module === 'user' ? head.name ?? head.value : `${module}:${head.name ?? head.value}`, (head.args || []).length), full = head.args ? cmp(pred.name, ...head.args) : con(pred.name), source = { head: full, body: goals };
    const clause = Object.assign(compile(source, this.program.opts), { n: ++this.program.lastNumber, source }); this.program.lay(clause, pred); this.program.assert(clause, pred, atEnd); this.program.note?.('added', clause); if (this.program.generation >= Cells.SMALL - 1) throw new Stopped('the program has been changed too often'); return true;
  }

  //@region ix-holders
  holders() {                            // who can still come back to an erased clause?
    const { program } = this, c = this.mem.cells, seen = new Set();
    const running = new Set(), oldest = new Map();
    const chain = (cp, e) => {                       // the bodies that wait
      running.add(program.clauseAt(cp));
      for (; e !== 0 && !seen.has(e); e = c[e]) {
        seen.add(e);
        running.add(program.clauseAt(c[e + 1]));
      }
    };
    running.add(program.clauseAt(this.p));
    chain(this.cp, this.e);
    for (let b = this.b; b !== 0; b = c[b]) {
      running.add(program.clauseAt(c[b + 1]));       // the other way through a body
      chain(c[b + 3], c[b + 2]);
      const r = this.reading(b);                     // the three words, if it has them
      if (!r) continue;
      const g = oldest.get(r.predicate) ?? Infinity;
      oldest.set(r.predicate, Math.min(g, r.g));
    }
    return { running, oldest };
  }
  //@end

  //@region ix-sweep
  sweep() {                              // give back the code of erased clauses
    const { running, oldest } = this.holders();
    this.program.free((clause) => !running.has(clause)
      && clause.died <= (oldest.get(clause.pred) ?? Infinity));
  }
  //@end
  reading(b) {                               // what a choice point of a dynamic predicate says: { list, position, g, predicate }
    const c = this.mem.cells, { program } = this; if (c[b + 1] !== program.again && c[b + 1] !== program.againClause) return null; const end = b + 6 + c[b + 6], list = program.lists.get(valueOf(c[end - 2])); return { list, position: valueOf(c[end - 1]), g: valueOf(c[end]), predicate: list.predicate };
  }
}
const QUALIFIED = cell(FUN, intern(':', 2)), conjuncts = (t) => { t = deref(t); return functorText(t) === ',/2' ? [t.args[0], ...conjuncts(t.args[1])] : [t]; };
Program.prototype.free = function (nobody) {     // nobody(clause): no goal can come back to it
  const kept = []; for (const c of this.erased) { if (nobody(c)) { this.release(c); this.note?.('freed', c); } else kept.push(c); } this.erased = kept; const used = new Set(), m = this.machine, c = m.mem.cells; for (let b = m.b; b !== 0; b = c[b]) { const r = m.reading(b); if (r) used.add(r.list); } for (const [id, list] of this.lists) if (!used.has(list)) { this.lists.delete(id); list.id = undefined; }
};
Object.assign(OPERANDS, { switch: 'n-', select: 'p', read: 'p', again: '', find_clause: '', again_clause: '', erased: '' });

/* the predicates that change a program. Those written in Prolog are compiled when a program first names them */
const OWN = {}, termAt = (m, i) => m.mem.read(m.mem.global(m.x[i])), native = (key, run) => { const i = key.lastIndexOf('/'); OWN[key] = [['builtin', { name: key.slice(0, i), arity: +key.slice(i + 1), run }], ['proceed']]; };
native('assertz/1', (m) => m.assertTerm(termAt(m, 1), true)); native('assert/1', (m) => m.assertTerm(termAt(m, 1), true)); native('asserta/1', (m) => m.assertTerm(termAt(m, 1), false));
native('$erase/1', (m) => { const { program } = m, clause = program.clauseAt(valueOf(m.mem.deref(m.x[1]))); if (!clause || !program.erase(clause)) return true;      /* another goal was faster, and the clause may even be freed: this goal succeeds all the same */ if (program.erased.length >= program.patience) { m.sweep(); program.patience = Math.max(m.opts.patience ?? 64, 2 * program.erased.length); } return true; });
const indicators = (t, out = []) => { t = deref(t); if (t.type === 'var') throw instantiationError(); const k = functorText(t); if (k === ',/2' || k === './2') { indicators(t.args[0], out); if (deref(t.args[1]).value !== '[]') indicators(t.args[1], out); } else out.push(t); return out; };
native('dynamic/1', (m) => { for (let t of indicators(termAt(m, 1))) { let module = 'user'; while (functorText(t) === ':/2') { module = Prolog.need('atom', t.args[0]).value; t = deref(t.args[1]); } if (functorText(t) !== '//2') throw typeError('predicate_indicator', t); const [n, a] = t.args.map(deref); Prolog.known(n, a); const name = Prolog.need('atom', n).value, arity = Prolog.need('integer', a).value, key = `${name}/${arity}`; if (key in OWN || Engine.BUILTIN.has(key) || Engine.Library.has(key)) throw permissionError('modify', 'static_procedure', t); m.program.declare(module === 'user' ? name : `${module}:${name}`, arity); } return true; });
native('$known/1', (m) => { const t = termAt(m, 1); if (!m.predicateFor(t, 'modify', 'static_procedure')) { let u = deref(t), module = ''; while (functorText(u) === ':/2') { module = deref(u.args[0]).value; u = deref(u.args[1]); } m.program.declare((module && module !== 'user' ? `${module}:` : '') + (u.name ?? u.value), (u.args || []).length); } return true; });
native('$writable/1', (m) => { let t = termAt(m, 1); t = deref(t); const h = functorText(t) === ':-/2' ? t.args[0] : t; m.predicateFor(h, 'modify', 'static_procedure'); return true; });
OWN['$clause/3'] = [['find_clause'], ['proceed']];
{ const text = String.raw`
clause(H, B) :- '$callable'(B), '$clause'(H, B, _).
retract(C) :- '$writable'(C), '$parts'(C, H, B), '$clause'(H, B, R), '$erase'(R).
retractall(H) :- '$known'(H), '$clause'(H, _, R), '$erase'(R), fail.
retractall(_).
`; const r = new Prolog.Reader(text); for (let c; (c = r.clause());) { const [head, body] = functorText(c.term) === ':-/2' ? c.term.args : [c.term, null], key = functorText(head); (OWN[key] ||= []).push({ head, body: body ? conjuncts(body) : [] }); } }
native('$callable/1', (m) => { const t = deref(termAt(m, 1)); if (t.type !== 'var' && !Prolog.isOf('callable', t)) throw typeError('callable', t); return true; });
native('$parts/3', (m) => { const { mem } = m; let c = mem.deref(m.x[1]), module = null; while (tagOf(c) === STR && mem.cells[valueOf(c)] === QUALIFIED) { module = mem.cells[valueOf(c) + 1]; c = mem.deref(mem.cells[valueOf(c) + 2]); } const rule = tagOf(c) === STR && mem.cells[valueOf(c)] === cell(FUN, intern(':-', 2)); let h = rule ? mem.cells[valueOf(c) + 1] : c; const b = rule ? mem.cells[valueOf(c) + 2] : cell(CON, intern('true')); if (module !== null) h = mem.block(':', [module, h]); return mem.unify(m.x[2], h) && mem.unify(m.x[3], b); });

/* the other rule for programs that change while they are read: a goal always sees the clauses of this moment (§9.9) */
class Immediate extends Machine {
  constructor(clauses, goals, opts) { super(clauses, goals, opts); this.program.whole = true; }         // a goal that has begun reads the list that new clauses are put into
  begin(list, n, again) {
    this.x[n + 1] = cell(INT, this.program.numberOf(list)); this.x[n + 2] = cell(INT, list.first); this.x[n + 3] = cell(INT, 0); this.save(again, n + 3); return this.further();
  }
  read(predicate) { const clause = this.begin(this.narrow(predicate, this.x).list, predicate.arity, this.program.again); if (!clause) return false; this.p = clause.at; return true; }
  again() { const clause = this.further(); if (!clause) return false; this.p = clause.at; return true; }
  again_clause() { const clause = this.further(); return clause ? this.unifyClause(clause) : false; }
  further() {                                // even behind the last clause the choice point stays, because another clause may come
    const c = this.mem.cells, end = this.b + 6 + c[this.b + 6], list = this.program.lists.get(valueOf(c[end - 2])), p = list.next(valueOf(c[end - 1]), this.program.generation); if (p === null) { this.newest(c[this.b]); return null; } c[end - 1] = cell(INT, p + 1); return list.at(p);
  }
}

/* ------------------------------------------------------------------ programs and queries as text */
const prepare = (system) => { for (const name of ['dynamic', 'discontiguous']) system.ops.add(1150, 'fx', name); };
const systemFor = (source, opts = {}) => { const system = new Prolog.System({ Machine: opts.Machine || Machine, limit: opts.limit ?? 2e6, prepare }); if (opts.index) { const M = system.Machine; system.Machine = class extends M { constructor(c, g, o) { super(c, g, { ...o, index: opts.index }); } }; } system.load(source); return system; };
function load(source, query, opts = {}) {    // -> { system, clauses, goals, machine, vars }; a mistake is a Ball with message and line
  const system = systemFor(source, opts), out = { system, clauses: system.program, vars: [] }; if (query === undefined) return out;
  const q = system.read(String(query).replace(/^\s*\?-/, '')), goal = Prolog.asBody(q.term, system.home); out.vars = q.vars; out.goals = conjuncts(goal); const { Machine: M = Machine, ...rest } = opts; out.machine = new M(system.program, out.goals, { system, ...rest }); return out;
}
const answerOf = (r) => Prolog.answerText(Prolog.bindings(r.vars, r.machine.values(r.vars)), r.system.ops);
function runAll(r, answers, out) { try { while (out.answers.length < answers) { if (!r.machine.next()) { out.end = 'finished'; break; } out.answers.push(answerOf(r)); if (out.left === undefined) { out.left = 0; for (let b = r.machine.b; b; b = r.machine.mem.cells[b]) out.left++; } } } catch (e) { if (e instanceof Ball) { out.end = 'error'; out.error = Control.write(e.term); } else if (e instanceof Stopped || e instanceof RangeError) { out.end = 'stopped'; out.error = e.message; } else throw e; } return out; }
function solve(source, query, { answers = 20, ...opts } = {}) { const r = load(source, query, { limit: 2e6, ...opts }); return runAll(r, answers, { answers: [], end: 'more', machine: r.machine, system: r.system }); }      // { answers: [text], end, error, left: choice points after the first answer, machine }

/* ------------------------------------------------------------------ counting. A unit of work is one look at something: at a clause (a head attempt, or for an index) or at an argument of the call */
class Meter extends Machine {
  constructor(clauses, goals, opts) { super(clauses, goals, opts); this.attempts = 0; this.choices = 0; }
  enter(pred) { this.pred = pred; return super.enter(pred); }
  try_me_else(other) { this.inner = true; const r = super.try_me_else(other); this.inner = false; return r; }
  save(next, n) { if (!this.inner && this.pred && !this.pred.own) this.choices++; return super.save(next, n); }
  step() { const o = this.program.owner[this.p]; if (o && o.clause && o.k === 0 && !o.pred.own && o.pred.name !== '$query') this.attempts++; return super.step(); }
}
// { answers, end, attempts, choices, looks, read, work, stack, steps, left }; read: clauses looked at for indexes
function measure(source, query, { answers = 1e6, ...opts } = {}) {
  const before = read, r = load(source, query, { limit: 2e7, Machine: Meter, ...opts }), out = runAll(r, answers, { answers: [], end: 'more', machine: r.machine, system: r.system }), m = r.machine; return Object.assign(out, { attempts: m.attempts, choices: m.choices, looks: m.looks, read: read - before, work: m.attempts + m.looks + read - before, stack: m.peakStack - m.mem.base, steps: m.steps, heap: m.mem.peak });
}

/* ------------------------------------------------------------------ a run, goal by goal, for figures, steppers and the playground */
const showKey = (k) => k === null ? 'unbound' : tagOf(k) === FUN ? ((s) => s.name === '.' ? 'a list' : `${s.name}/${s.arity}`)(symbols[valueOf(k)]) : Wam.constantText(k);
const showPlace = (place) => place.join('.');
const fits = (goal, clause) => { const t = [], at = new Map(), copy = (x) => { x = deref(x); if (x.type === 'var') { if (!at.has(x)) at.set(x, mkvar(x.name)); return at.get(x); } return x.type === 'cmp' ? cmp(x.name, ...x.args.map(copy)) : x; }, ok = L.unify(goal, copy(clause.head), t, {}); L.undo(t, 0); return ok; };
const tracing = (Base) => class extends Base {
  constructor(clauses, goals, opts) { super(clauses, goals, opts); this.goals = []; this.events = []; this.goal = null; this.at = new Map(); this.mem.names = new Map([...this.vars].map(([v, a]) => [a, v.name]));
    this.program.note = (type, clause) => this.log({ type, clause: clause.n, text: clauseText(clause) }); }
  waiting() { if (!this.program.erased.length) return []; const { running, oldest } = this.holders(); return this.program.erased.map((c) => ({ n: c.n, by: running.has(c) ? 'body' : c.died > (oldest.get(c.pred) ?? Infinity) ? 'goal' : null })); }
  say(t) { return Control.write(t, 999).replace(/\b_\d+/g, '_'); }
  visible(pred) { return pred.dynamic ? (() => { const { list } = pred.all, out = []; for (let p = list.next(list.first, this.program.generation); p !== null; p = list.next(p + 1, this.program.generation)) out.push(list.at(p)); return out; })() : pred.clauses; }
  hidden(pred) { return pred.own || pred.name === '$query'; }
  stack() { const c = this.mem.cells, out = []; for (let b = this.b; b; b = c[b]) { const g = this.at.get(b); if (g) { const r = this.reading(b); out.push({ at: b, ...g, next: this.nextOf(b), ...(r ? { g: r.g, reading: r.predicate.name } : {}) }); } } return out.reverse(); }
  nextOf(b) { const c = this.mem.cells, r = this.reading(b); if (r) { const out = []; for (let p = r.position; p !== null && p < r.list.back.length; p++) { p = r.list.next(p, this instanceof Immediate ? this.program.generation : r.g); if (p === null) break; out.push(r.list.at(p).n); } return out; } let out = []; for (const [start, list] of this.program.blocks) if (c[b + 1] > start && c[b + 1] < start + list.length) out = list.slice(c[b + 1] - start).map((q) => q.n); return out; }
  log(e) { if (this.events.length < 5000) this.events.push({ ...e, goal: this.goal ? this.goal.id : -1, stack: this.stack(), waiting: this.waiting(), generation: this.program.generation }); }
  enter(pred) {
    this.pred = pred; if (this.hidden(pred) || pred.entry === undefined) return super.enter(pred); const seen = new Map(), args = Array.from({ length: pred.arity }, (_, i) => this.mem.read(this.mem.global(this.x[i + 1]), seen)), term = args.length ? cmp(pred.name, ...args) : con(pred.name), all = this.visible(pred), fit = all.filter((c) => fits(term, c));
    this.goal = { id: this.goals.length, text: this.say(term), pred: `${pred.name}/${pred.arity}`, all: all.map((c) => c.n), fit: fit.map((c) => c.n), left: all.map((c) => c.n), saved: false, places: [], g: this.program.generation, tried: [] }; this.goals.push(this.goal); this.fresh = true; const r = super.enter(pred); return r;
  }
  read(pred) { const ok = super.read(pred); if (!ok && this.fresh && this.goal) { this.goal.left = []; this.log({ type: 'goal' }); this.fresh = false; } return ok; }
  narrow(pred, x) { const b = super.narrow(pred, x); if (this.goal && this.fresh && x === this.x) { this.goal.left = pred.dynamic ? b.clauses.map((c) => c.n) : b.clauses.map((c) => c.n); for (const [i, q] of way(this, pred, x).entries()) { const t = q.ranked && q.ranked.find((z) => z.table && this.keyAt(z.place, x) !== null); if (t && i < 9) this.goal.places.push([showPlace(t.place), showKey(this.keyAt(t.place, x))]); } } return b; }
  try_me_else(other) { this.inner = true; const r = super.try_me_else(other); this.inner = false; return r; }
  save(next, n) { const r = super.save(next, n); if (!this.inner && this.goal && !this.hidden(this.pred)) { this.goal.saved = true; this.at.set(this.b, { goal: this.goal.id, text: this.goal.text }); } else if (!this.inner && this.pred && this.pred.own) this.at.set(this.b, { goal: -1, text: `${this.pred.name.replace(/^\$clause$/, 'retract')} …` }); else this.at.set(this.b, { goal: this.goal ? this.goal.id : -1, text: 'the else-part', other: true }); return r; }
  backtrack() { const g = this.at.get(this.b), r = super.backtrack(); this.fresh = false; if (g && g.goal >= 0) this.goal = this.goals[g.goal]; return r; }
  step() {
    const { program, p } = this, o = program.owner[p], start = o && o.clause && o.k === 0 && !this.hidden(o.pred), list = program.blocks.get(p); if (this.fresh && this.goal) { if (list) this.goal.left = list.map((c) => c.n); else if (start) { if (!o.pred.dynamic) this.goal.left = [o.clause.n]; } else if (p === program.nowhere) this.goal.left = []; if (list || start || p === program.nowhere) { this.log({ type: 'goal' }); this.fresh = false; } }
    if (start) { const seen = new Map(), args = Array.from({ length: o.pred.arity }, (_, i) => this.mem.read(this.mem.global(this.x[i + 1]), seen)), ok = fits(args.length ? cmp(o.pred.name, ...args) : con(o.pred.name), o.clause); this.goal.tried.push(o.clause.n); this.log({ type: 'try', clause: o.clause.n, ok }); } return super.step();
  }
};
const TracerOf = new Map(), clauseText = (c) => { const s = c.source || c, short = (t) => t; const h = Control.write(short(s.head), 999), b = (s.body || []).map((g) => Control.write(g, 999)).join(', '); return `${h}${b ? ` :- ${b}` : ''}.`; };
function trace(source, query, { answers = 9, Machine: M = Machine, limit = 60000, ...opts } = {}) {     // { goals, events, answers, end, machine, system }
  if (!TracerOf.has(M)) TracerOf.set(M, tracing(M)); const r = load(source, query, { limit, ...opts, Machine: M }), T = TracerOf.get(M), m = r.machine = new T(r.system.program, r.goals, { system: r.system, limit, ...opts }), out = { ...r, machine: m, answers: [], end: 'more' };
  try { while (out.answers.length < answers) { if (!m.next()) { out.end = 'finished'; m.goal = null; m.log({ type: 'end' }); break; } out.answers.push(answerOf(r)); m.log({ type: 'answer', text: out.answers.at(-1) }); } } catch (e) { if (e instanceof Ball) { out.end = 'error'; out.error = Control.write(e.term); } else if (e instanceof Stopped || e instanceof RangeError) { out.end = 'stopped'; out.error = e.message; } else throw e; } m.program.note = null;
  return Object.assign(out, { goals: m.goals, events: m.events, needless: m.goals.filter((g) => g.saved && g.fit.length < 2).length, saved: m.goals.filter((g) => g.saved).length });
}

// the buckets on the way of a call, from all clauses to those that are tried
function way(machine, pred, x) { const out = [pred.all]; for (let b = pred.all, s; b.ranked && (s = b.ranked.find((q) => machine.keyAt(q.place, x) !== null)) && s.table;) { b = s.table.get(machine.keyAt(s.place, x)) ?? s.rest; out.push(b); } return out; }

/* ------------------------------------------------------------------ printing */
// the switches that the calls so far have made, as rows { depth, text, clauses }
function tree(bucket, depth = 0, out = []) {
  const nums = (b) => b.clauses.map((c) => c.n); for (const s of bucket.ranked ?? []) { if (!s.table) continue; out.push({ depth, switch: showPlace(s.place), left: s.left, size: bucket.size, bucket }); for (const [k, b] of s.table) { out.push({ depth: depth + 1, key: showKey(k), clauses: nums(b), bucket: b }); tree(b, depth + 2, out); } out.push({ depth: depth + 1, key: 'another', clauses: nums(s.rest), bucket: s.rest }); tree(s.rest, depth + 2, out); } return out;
}
const showList = (l) => l.length ? l.length > 12 ? `${l.slice(0, 10).join(' ')} … ${l.at(-1)}, ${l.length} clauses` : l.join(' ') : 'none';
const treeText = (pred) => tree(pred.all).map((r) => '  '.repeat(r.depth) + (r.switch ? `switch on argument ${r.switch}` : `${r.key.padEnd(Math.max(1, 26 - 2 * r.depth))}${showList(r.clauses)}`)).join('\n');
const showInstruction = (ins, arity) => ins[0] === 'switch' ? `switch A${ins[1]}` : ins[0] === 'select' || ins[0] === 'read' ? `${ins[0]} ${Engine.predText(ins[1])}` : Engine.showInstruction(ins, arity);
function listing(program, only) {            // the code of these predicates in the order of the addresses; a switch with its table
  const rows = []; program.code.forEach((ins, at) => { const o = program.owner[at]; if (o && only.includes(`${o.pred.name}/${o.pred.arity}`)) rows.push({ at, ins, o }); }); const w = String(rows.at(-1).at).length, out = []; let last = null;
  for (const { at, ins, o } of rows) { if (o.pred !== last) out.push(`${out.length ? '\n' : ''}${o.pred.name}/${o.pred.arity}`); last = o.pred; out.push(`  ${String(at).padStart(w)}  ${showInstruction(ins, o.pred.arity)}`); if (ins[0] === 'switch') { const line = (a, b) => out.push(`  ${' '.repeat(w)}      ${a.padEnd(12)}→ ${b === program.nowhere ? 'fail' : b}`); line('unbound', ins[2].unbound); for (const [k, a] of ins[2].table) line(showKey(k), a); line('another', ins[2].rest); } } return out.join('\n');
}
// every clause of a dynamic predicate that has not been freed: { n, text, born, died, freed }
function history(program, name, arity) { const seen = new Set(), out = [], pred = program.table.get(intern(name, arity)); if (!pred || !pred.dynamic) return out; const add = (c) => { if (!seen.has(c)) { seen.add(c); out.push({ n: c.n, text: clauseText(c), born: c.born, died: c.died, freed: !!c.freed }); } }; pred.all.clauses.forEach(add); program.erased.filter((c) => c.pred === pred).forEach(add); return out.sort((a, b) => a.born - b.born || a.n - b.n); }

return { Machine, Program, Immediate, Meter, Bucket, ClauseList, keyOf, headKey, split, left, rank, inside, load, solve, measure, trace, way, tree, treeText, listing, showKey, showPlace, showInstruction, clauseText, history, fits, systemFor, OWN, PAIR, get read() { return read; } };
})();
globalThis.Index = Index;
