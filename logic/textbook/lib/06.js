// lib/06.js: terms in one array of cells (Chapter 6). Chapters 7 to 11 build on this file.
// Lines ending in //# count, name and record for the figures; the listings leave them out.
const Cells = (() => {
'use strict';
const { con, cmp, mkvar, list } = L;

//@region cells-tags
const REF = 0;      // the address of another cell; of itself in an unbound variable
const STR = 1;      // a compound term: the address of its functor cell
const LIS = 2;      // a pair of a list: the address of its first item
const ATT = 3;      // free until Chapter 11
const CON = 4;      // an atom: its number in the symbol table
const INT = 5;      // a small integer: the integer itself
const FUN = 6;      // a functor such as f/2: its number in the symbol table
const TXT = 7;      // a position in packed text

const cell = (tag, value) => value << 3 | tag;       // a cell is one 32-bit integer
const tagOf = (c) => c & 7;                          // its lowest 3 bits
const valueOf = (c) => c >> 3;                      // the other 29, with their sign
const isAddress = (c) => (c & 4) === 0;              // REF, STR, LIS and ATT
//@end
const TAGS = ['REF', 'STR', 'LIS', 'ATT', 'CON', 'INT', 'FUN', 'TXT'];
const isList = (c) => tagOf(c) === LIS || tagOf(c) === TXT;
const isUnbound = (mem, a) => mem.cells[a] === cell(REF, a);

//@region cells-intern
const symbols = [], numberOf = new Map();
function intern(name, arity = 0) {             // one number for each name and arity
  const key = `${name}/${arity}`;
  if (!numberOf.has(key)) {
    numberOf.set(key, symbols.length);
    symbols.push({ name, arity });
  }
  return numberOf.get(key);
}
//@end
const NIL = cell(CON, intern('[]'));
const CHAR = Array.from({ length: 256 }, (_, i) => cell(CON, intern(String.fromCharCode(i))));

/* numbers that do not fit into 29 bits: digits of 28 bits each, the lowest first; only the last one has a sign */
const SMALL = 2 ** 28, fits = (n) => n >= -SMALL && n < SMALL, bits = new DataView(new ArrayBuffer(8));
const digitsOf = (n) => { const out = []; for (; !fits(n); n >>= 28n) out.push(Number(n & 0xfffffffn)); return [...out, Number(n)]; };
const fromDigits = (d) => d.reduceRight((n, x) => (n << 28n) + BigInt(x), 0n);
const floatBits = (x) => { bits.setFloat64(0, x); return bits.getBigInt64(0); };
const bitsFloat = (n) => { bits.setBigInt64(0, n); return bits.getFloat64(0); };

const LIMIT = 1 << 23;

class Memory {
  constructor(size = 1024) {
    this.cells = new Int32Array(size);     // the heap
    this.top = 0;                          // the address of the first free cell
    this.trail = [];                       // the addresses of variables to reset
    this.old = 0;                          // the top when the newest choice point was made
    this.work = [];                        // the pairs that unify still has to compare
    this.limit = LIMIT; this.fuel = 5e6; this.occursCheck = false;
    this.peak = 0; this.written = 0; this.binds = 0; this.pairs = 0; this.noted = 0; this.steps = 0;
    this.names = null; this.blocks = null; this.log = null;
  }

  reserve(n) {                             // take n cells at the top; returns the first address
    const a = this.top;
    if (a + n > this.cells.length) this.grow(a + n);
    this.top = a + n; this.written += n; if (this.top > this.peak) this.peak = this.top;
    return a;
  }
  grow(size) {
    if (size > this.limit) throw new Error(`the heap is full: more than ${this.limit.toLocaleString('en-US')} cells`);
    const old = this.cells; this.cells = new Int32Array(Math.max(size, old.length * 2)); this.cells.set(old);
  }

  //@region cells-build
  build(term, at = new Map()) {      // at: the address of every variable met so far
    const queue = [], result = this.put(term, null, at, queue);
    for (const { args, a } of queue)       // in the order of their addresses
      args.forEach((term, i) => {
        const c = this.put(term, a + i, at, queue);
        this.cells[a + i] = c;
      });
    return result;                         // the cell that stands for the term
  }

  put(term, a, at, queue) {    // the content for cell a, which is to stand for term
    const t = L.deref(term);
    if (t.type === 'con') return this.constant(t.value);
    if (t.type === 'var') {
      if (!at.has(t)) this.variable(t, a ?? this.reserve(1), at);     // new
      return cell(REF, at.get(t));
    }
    if (t.name === '.' && t.args.length === 2) return this.putPair(t.args, queue);                           //#
    const n = t.args.length, b = this.reserve(n + 1);
    this.cells[b] = cell(FUN, intern(t.name, n));
    queue.push({ args: t.args, a: b + 1 });          // its arguments come later
    return cell(STR, b);
  }

  variable(t, a, at) {                     // cell a becomes a new unbound variable
    this.cells[a] = cell(REF, a);
    at.set(t, a);
    if (this.names) this.names.set(a, t.name === '_' ? `_${a}` : t.name);                                    //#
  }
  //@end

  //@region cells-pair
  putPair(args, queue) {                   // a pair of a list: no functor cell
    const b = this.reserve(2);
    queue.push({ args, a: b });
    return cell(LIS, b);
  }
  //@end

  constant(v) {                            // an atom or a number; a number that does not fit gets a block
    if (typeof v === 'string') return cell(CON, intern(v));
    if (typeof v === 'number' ? Number.isInteger(v) && fits(v) : fits(v)) return cell(INT, Number(v));
    const int = typeof v === 'bigint' || Number.isInteger(v), d = digitsOf(int ? BigInt(v) : floatBits(v));
    const b = this.reserve(d.length + 1); this.cells[b] = cell(FUN, intern(int ? '$int' : '$float', d.length));
    d.forEach((x, i) => { this.cells[b + 1 + i] = cell(INT, x); });
    return cell(STR, b);
  }

  //@region cells-text
  text(s, tail = NIL) {      // the characters of s as a list that goes on with tail
    if (s === '') return tail;
    const n = Math.floor(s.length / 3) + 1, b = this.reserve(n + 1);
    for (let i = 0; i < n; i++) {
      const code = (k) => s.charCodeAt(3 * i + k) || 0;   // 0 at the end
      this.cells[b + i] = cell(INT, code(0) | code(1) << 8 | code(2) << 16);
    }
    this.cells[b + n] = tail;
    return cell(TXT, 4 * b);               // cell b, character 0
  }
  //@end
  charAt(p) { return valueOf(this.cells[p >> 2]) >> 8 * (p & 3) & 255; }

  first(c) {                               // the first item of a list, packed or not
    return tagOf(c) === LIS ? this.cells[valueOf(c)] : CHAR[this.charAt(valueOf(c))];
  }
  rest(c) {                                // everything after it; packed text needs no new cell for this
    if (tagOf(c) === LIS) return this.cells[valueOf(c) + 1];
    const p = valueOf(c), q = (p & 3) === 2 ? p + 2 : p + 1;
    return this.charAt(q) ? cell(TXT, q) : this.cells[(q >> 2) + 1];
  }

  //@region cells-deref
  deref(c) {                            // follow references to the cell that counts
    while (tagOf(c) === REF) {
      const next = this.cells[valueOf(c)];
      this.steps++;                                                                                          //#
      if (next === c) return c;          // it refers to itself: an unbound variable
      c = next;
    }
    return c;
  }
  //@end

  //@region cells-bind
  bind(variable, c) {                   // variable: the cell of an unbound variable
    const a = valueOf(variable);
    this.cells[a] = c;
    this.binds++;                                                                                            //#
    if (this.isOld(a)) this.trail.push(a);
  }

  isOld(a) { return a < this.old; }  // did cell a exist at the newest choice point?

  undo(length, top) {                      // cut the trail to length and the heap to top
    while (this.trail.length > length) {
      const a = this.trail.pop();
      this.cells[a] = cell(REF, a);        // unbound again
    }
    this.top = top;               // everything above is free, without looking at it
    if (this.names) this.forget();                                                                           //#
  }
  //@end
  forget() { for (const a of this.names.keys()) if (a >= this.top) this.names.delete(a); if (this.blocks) this.blocks = this.blocks.filter((b) => b.a < this.top); }

  //@region cells-join
  join(x, y) {                             // two unbound variables
    if (x > y) this.bind(x, y);            // the younger refers to the older
    else this.bind(y, x);
  }
  //@end

  //@region cells-unify
  unify(x, y) {                    // make the terms of two cells equal, if possible
    const work = this.work;
    work.length = 0;
    work.push(x, y);
    let fuel = this.fuel;                                                                                    //#
    while (work.length) {
      this.pairs++; if (--fuel < 0) throw new Error('unification was stopped: it is going round a cyclic term'); //#
      y = this.deref(work.pop());
      x = this.deref(work.pop());
      if (this.log) this.log(x, y, work);                                                                    //#
      if (x === y) continue;               // equal cells stand for equal terms
      const s = tagOf(x), t = tagOf(y);
      if (this.occursCheck && (s === REF ? t !== REF && this.occurs(x, y) : t === REF && this.occurs(y, x))) return false; //#
      if (s === REF && t === REF) this.join(x, y);
      else if (s === REF) this.bind(x, y);
      else if (t === REF) this.bind(y, x);
      else if (isList(x) && isList(y))
        work.push(this.rest(x), this.rest(y), this.first(x), this.first(y));
      else if (s === STR && t === STR) {
        const a = valueOf(x), b = valueOf(y), f = this.cells[a];
        if (f !== this.cells[b]) return false;             // two different functors
        for (let i = symbols[valueOf(f)].arity; i > 0; i--)
          work.push(this.cells[a + i], this.cells[b + i]);
      } else return false;        // different constants, or different kinds of term
    }
    return true;
  }
  //@end

  //@region cells-copy
  copy(block) {                 // a stored clause: cells whose addresses start at 0
    const base = this.reserve(block.length);
    for (let i = 0; i < block.length; i++) this.cells[base + i] = shift(block[i], base);
    return base;
  }
  //@end

  occurs(v, c) {                           // is the unbound variable v somewhere inside the term c?
    const work = [c], seen = new Set();
    while (work.length) {
      c = this.deref(work.pop()); if (c === v) return true; if (seen.has(c)) continue; seen.add(c);
      if (isList(c)) work.push(this.first(c), this.rest(c));
      else if (tagOf(c) === STR) for (let i = symbols[valueOf(this.cells[valueOf(c)])].arity; i > 0; i--) work.push(this.cells[valueOf(c) + i]);
    }
    return false;
  }

  /* reading back: a cell becomes a term of Chapter 2. Shared and cyclic structure stays shared and cyclic. */
  read(c, vars = new Map()) {
    const made = new Map(), work = [];
    const get = (c) => {
      c = this.deref(c); const a = valueOf(c), t = tagOf(c);
      if (t === REF) { if (!vars.has(a)) vars.set(a, mkvar(this.names?.get(a) ?? `_${a}`)); return vars.get(a); }
      if (t === CON) return con(symbols[a].name);
      if (t === INT) return con(a);
      if (made.has(c)) return made.get(c);
      if (isList(c)) { const q = cmp('.'); made.set(c, q); work.push([q, [this.first(c), this.rest(c)]]); return q; }
      if (t !== STR || tagOf(this.cells[a]) !== FUN) throw new Error(`cell ${this.say(c)} does not stand for a term`);
      const { name, arity } = symbols[valueOf(this.cells[a])], args = Array.from({ length: arity }, (_, i) => this.cells[a + 1 + i]);
      if (name === '$float') return con(bitsFloat(fromDigits(args.map(valueOf))));
      if (name === '$int') { const n = fromDigits(args.map(valueOf)); return con(Number.isSafeInteger(Number(n)) ? Number(n) : n); }
      const q = cmp(name); made.set(c, q); work.push([q, args]); return q;
    };
    const out = get(c); while (work.length) { const [q, args] = work.pop(); q.args = args.map(get); } return out;
  }
  show(c, o) {                             // the text of a term; a shared term can be far larger as text than in cells
    const large = (t) => { let n = 0; const work = [t]; while (work.length && n <= 20000) { const x = L.deref(work.pop()); n++; if (x.type === 'cmp') work.push(...x.args); } return n > 20000; }, whole = this.read(c);
    if (!L.hasCycle(whole) && large(whole)) return '(a term with more than 20,000 parts)';
    const big = (t, seen = new Set()) => { if (t.type === 'con' && typeof t.value === 'bigint') return { type: 'var', name: String(t.value), ref: null }; if (t.type === 'cmp' && !seen.has(t)) { seen.add(t); t.args = t.args.map((x) => big(x, seen)); } return t; };
    return L.show(big(whole), o);
  }
  say(c) {                                 // the cell as text, for example "STR 4", "CON a", "FUN f/2"
    const v = valueOf(c), t = tagOf(c), s = symbols[v];
    return `${TAGS[t]} ${t === CON ? s?.name ?? '?' : t === FUN ? `${s?.name === '.' ? "'.'" : s?.name}/${s?.arity}` : t === TXT ? `${v >> 2}.${v & 3}` : v}`;
  }
  same(x, y) {                             // are two terms identical without binding anything?
    const work = [x, y];
    while (work.length) {
      y = this.deref(work.pop()); x = this.deref(work.pop()); if (x === y) continue;
      if (isList(x) && isList(y)) work.push(this.rest(x), this.rest(y), this.first(x), this.first(y));
      else if (tagOf(x) === STR && tagOf(y) === STR && this.cells[valueOf(x)] === this.cells[valueOf(y)]) for (let i = symbols[valueOf(this.cells[valueOf(x)])].arity; i > 0; i--) work.push(this.cells[valueOf(x) + i], this.cells[valueOf(y) + i]);
      else return false;
    }
    return true;
  }
}

//@region cells-shift
const shift = (c, base) =>               // add base to an address
  isAddress(c) ? c + (base << 3) : c;
//@end

//@region cells-store
function store(clause) {                 // once per clause, before the program runs
  const mem = new Memory(), at = new Map(), hole = mkvar('Rest');
  const head = mem.build(clause.head, at);
  const body = clause.body.length ? mem.build(list(clause.body, hole), at) : null;
  return {
    symbol: symbolOf(mem, head), head, body,
    hole: at.get(hole),                 // the cell that will hold the waiting goals
    cells: mem.cells.slice(0, mem.top),
    n: clause.n, text: clause.text, names: [...at].map(([v, a]) => [a, v.name]).filter(([a]) => a !== at.get(hole)), //#
  };
}
//@end
const symbolOf = (mem, goal) => {          // the number of a goal's functor, or of the atom
  const t = tagOf(goal); if (t === CON) return valueOf(goal); if (t === STR) return valueOf(mem.cells[valueOf(goal)]);
  throw new Error(t === REF ? 'a goal is an unbound variable' : `${mem.show(goal)} is not a goal`);
};

/* built-in goals, the same ones as in Chapter 3 */
const evaluate = (mem, c) => {
  c = mem.deref(c); if (tagOf(c) === INT) return valueOf(c);
  if (tagOf(c) === REF) throw new Error(`arithmetic needs a number, but ${mem.show(c)} is unbound`);
  if (tagOf(c) === STR) {
    const a = valueOf(c), { name, arity } = symbols[valueOf(mem.cells[a])]; if (name[0] === '$') return Number(mem.read(c).value);
    const [x, y] = Array.from({ length: arity }, (_, i) => evaluate(mem, mem.cells[a + 1 + i]));
    switch (`${name}/${arity}`) { case '+/2': return x + y; case '-/2': return x - y; case '*/2': return x * y; case '//2': return x / y; case '///2': return Math.trunc(x / y); case 'mod/2': return ((x % y) + y) % y; case '-/1': return -x; }
  }
  throw new Error(`${mem.show(c)} is not an arithmetic expression`);
};
const compareWith = (f) => (mem, a) => f(evaluate(mem, mem.cells[a + 1]), evaluate(mem, mem.cells[a + 2]));
const test = (mem, f) => { const trail = mem.trail.length, top = mem.top, old = mem.old; mem.old = top; const ok = f(); mem.undo(trail, top); mem.old = old; return ok; };
const BUILTINS = new Map(Object.entries({
  'true/0': () => true, 'fail/0': () => false,
  '=/2': (mem, a) => mem.unify(mem.cells[a + 1], mem.cells[a + 2]), '\\=/2': (mem, a) => !test(mem, () => mem.unify(mem.cells[a + 1], mem.cells[a + 2])),
  '==/2': (mem, a) => mem.same(mem.cells[a + 1], mem.cells[a + 2]), '\\==/2': (mem, a) => !mem.same(mem.cells[a + 1], mem.cells[a + 2]),
  'is/2': (mem, a) => { const v = mem.constant(evaluate(mem, mem.cells[a + 2])); return mem.unify(mem.cells[a + 1], v); },
  '</2': compareWith((x, y) => x < y), '>/2': compareWith((x, y) => x > y), '=</2': compareWith((x, y) => x <= y), '>=/2': compareWith((x, y) => x >= y), '=:=/2': compareWith((x, y) => x === y), '=\\=/2': compareWith((x, y) => x !== y),
}).map(([k, f]) => { const i = k.lastIndexOf('/'); return [intern(k.slice(0, i), +k.slice(i + 1)), f]; }));

class Machine {
  constructor(clauses, goals, opts = {}) {
    this.mem = opts.memory || new Memory(); if (opts.limit) this.mem.limit = opts.limit; this.mem.occursCheck = !!opts.occursCheck;
    if (opts.names) { this.mem.names = new Map(); this.mem.blocks = []; }
    this.clauses = clauses.map((c) => c.cells ? c : store(c));
    this.vars = new Map();                 // the query's variables and their addresses
    this.goals = this.mem.build(list(goals), this.vars);
    this.from = 0; this.choices = [];
    this.attempts = 0; this.undone = 0; this.saved = 0; this.start = this.mem.top; this.opts = opts;
    if (this.mem.blocks) this.mem.blocks.push({ a: 0, n: this.mem.top, label: 'query', clause: 0 });
  }

  next() {                                 // run until the next answer; false if there is none
    if (this.goals === NIL && !this.backtrack()) return false;
    while (this.goals !== NIL) if (!this.step()) return false;
    return true;
  }

  //@region cells-machine
  step() {                                 // try one clause for the first goal
    const mem = this.mem;
    const goal = mem.deref(mem.first(this.goals)), rest = mem.rest(this.goals);
    const b = this.builtin(goal); if (b !== undefined) { if (!b) return this.backtrack(); this.goals = mem.deref(rest); this.from = 0; return true; } //#
    const i = this.candidate(goal, this.from);
    if (i < 0) return this.backtrack();
    const j = this.candidate(goal, i + 1);
    if (j >= 0) {                   // another clause could fit: save a choice point
      const trail = mem.trail.length, top = mem.top;
      this.choices.push({ goals: this.goals, from: j, trail, top });
      mem.old = top;
      this.saved++;                                                                                          //#
    }
    const clause = this.clauses[i], base = mem.copy(clause.cells);
    this.attempts++; this.last = clause; if (mem.names) this.record(clause, base);                           //#
    if (clause.body !== null) mem.cells[base + clause.hole] = rest;
    if (!mem.unify(goal, shift(clause.head, base))) return this.backtrack();
    this.goals = clause.body === null ? rest : shift(clause.body, base);
    this.from = 0;
    return true;
  }

  backtrack() {                            // return to the newest choice point
    const c = this.choices.pop();
    if (!c) return false;
    this.undone += this.mem.trail.length - c.trail;                                                          //#
    this.mem.undo(c.trail, c.top);
    this.mem.old = this.choices.length ? this.choices.at(-1).top : 0;
    this.goals = c.goals;
    this.from = c.from;
    return true;
  }
  //@end

  candidate(goal, from) {
    const s = symbolOf(this.mem, goal);
    for (let i = from; i < this.clauses.length; i++) if (this.clauses[i].symbol === s) return i;
    return -1;
  }
  builtin(goal) {
    const f = BUILTINS.get(symbolOf(this.mem, goal));
    if (f) { this.attempts++; this.last = { builtin: true }; return f(this.mem, valueOf(goal)); }
    if (this.opts.strict && this.candidate(goal, 0) < 0) { const { name, arity } = symbols[symbolOf(this.mem, goal)]; throw new Error(`no clause defines ${name}/${arity}`); }
    return undefined;
  }
  record(clause, base) { for (const [a, name] of clause.names) this.mem.names.set(base + a, `${name}_${this.attempts}`); if (clause.cells.length) this.mem.blocks.push({ a: base, n: clause.cells.length, label: `clause ${clause.n}`, clause: clause.n }); }

  show(v, o) { return this.mem.show(cell(REF, this.vars.get(v)), o); }             // the value of a variable of the query
  read(v, vars) { return this.mem.read(cell(REF, this.vars.get(v)), vars); }
  goalTexts() { const out = []; for (let g = this.goals; g !== NIL; g = this.mem.deref(this.mem.rest(g))) out.push(this.mem.show(this.mem.first(g))); return out; }
}

/* ---- what the machine of Chapter 3 asks JavaScript to allocate, by kind; closures and arrays that are dropped at once are left out ---- */
const parsed = (x) => typeof x === 'string' ? L.parseProgram(x) : x;
function countObjects(program, query, { max = 1e5, answers = Infinity, steps } = {}) {
  const q = L.parseQuery(query), k = { terms: 0, vars: 0, clause: 0, pairs: 0, goals: q.goals.length, choices: 0 }; let left = 0;
  const m = new L.Machine(parsed(program), q.goals, { log: (pair, x, y, work) => { k.pairs++; left = work.length; } });
  const nodes = (t, seen) => { if (t.type === 'var' && !seen.has(t)) { seen.add(t); k.vars++; } if (t.type === 'cmp') { k.terms += 2; t.args.forEach((x) => nodes(x, seen)); } };
  let found = 0, bound = 0, end = 'limit';
  for (let i = 0; i < max; i++) {
    if (!m.goals) { if (++found >= answers) { end = 'answers'; break; } if (!m.backtrack()) { end = 'finished'; break; } continue; }
    if (steps && m.attempts >= steps) break;
    const rename = L.rename, c = m.choices.length, goal = m.goals; m.last = null; left = 0;
    const ok = stepSeen(m, (head, body) => { k.clause += 3; const seen = new Set(); [head, ...body].forEach((t) => nodes(t, seen)); });
    if (m.last && m.last.head) { k.pairs += 1; if (m.failed) k.pairs += left; else { k.goals += m.last.body.length; bound++; } }
    if (m.pushed) k.choices++;
    if (!ok) { end = 'finished'; break; }
  }
  return { ...k, total: Object.values(k).reduce((a, b) => a + b, 0), attempts: m.attempts, answers: found, fitted: bound, end };
}
// One step of Chapter 3's machine. The renamed clause is reported before unification fills its variables, and choice points and failures are noted.
function stepSeen(m, seeClause) {
  const push = m.choices.push, back = m.backtrack; m.pushed = false; m.failed = false;
  m.choices.push = function (...x) { m.pushed = true; return push.apply(this, x); };
  m.backtrack = function () { m.failed = true; return back.call(this); };
  Object.defineProperty(m, 'last', { configurable: true, get() { return m.seen; }, set(v) { m.seen = v; if (v && v.head) seeClause(v.head, v.body); } });
  const ok = m.step(); delete m.choices.push; delete m.backtrack; const last = m.seen; delete m.last; m.last = last; return ok;
}

// The same run on cells: what is written, what is in use at most, what stays.
function countCells(program, query, { max = 1e5, answers = Infinity, memory, limit } = {}) {
  const q = L.parseQuery(query), m = new Machine(parsed(program), q.goals, { memory, limit }), mem = m.mem; let found = 0, end = 'limit';
  for (let i = 0; i < max; i++) {
    if (m.goals === NIL) { if (++found >= answers) { end = 'answers'; break; } if (!m.backtrack()) { end = 'finished'; break; } continue; }
    if (!m.step()) { end = 'finished'; break; }
  }
  return { attempts: m.attempts, answers: found, written: mem.written, peak: mem.peak, left: mem.top, binds: mem.binds, noted: m.undone + mem.trail.length, choices: m.saved, end, machine: m };
}

/* ---- Section 6.9: a clause that stays where it is. Terms are copied when a variable is bound to them, or shared. ---- */
// Clause terms are numbered once: a variable is { i }, anything else a constant or a compound of Chapter 2.
const number = (clause) => { const at = new Map(), go = (t) => { t = L.deref(t); if (t.type === 'var') { if (!at.has(t)) at.set(t, at.size); return { type: 'var', i: at.get(t) }; } return t.type === 'cmp' ? { ...t, args: t.args.map(go) } : t; }; const head = go(clause.head), body = clause.body.map(go); return { head, body, size: at.size, key: L.keyOf(clause.head) }; };

class CopyOnBind {                         // counts cells of the heap: only compound terms and variables without a value are written
  constructor(clauses, goals) { this.mem = new Memory(); this.clauses = clauses.map(number); this.vars = new Map(); goals.forEach((g) => (g.args || []).forEach((a) => L.varsOf(a).forEach((v) => { if (!this.vars.has(v)) this.mem.variable(v, this.mem.reserve(1), this.vars); }))); this.goals = goals.reduceRight((next, g) => ({ key: L.keyOf(g), args: (g.args || []).map((a) => this.mem.build(a, this.vars)), next }), null); this.from = 0; this.choices = []; this.start = this.mem.top; }
  value(t, env) {                          // the cell for a clause term
    if (t.type === 'var') { if (env[t.i] === undefined) { const a = this.mem.reserve(1); this.mem.cells[a] = env[t.i] = cell(REF, a); } return env[t.i]; }
    if (t.type === 'con') return this.mem.constant(t.value);
    const pair = t.name === '.' && t.args.length === 2, b = this.mem.reserve(t.args.length + (pair ? 0 : 1)), a0 = pair ? b : b + 1; if (!pair) this.mem.cells[b] = cell(FUN, intern(t.name, t.args.length));
    t.args.forEach((x, i) => { if (x.type === 'var' && env[x.i] === undefined) env[x.i] = this.mem.cells[a0 + i] = cell(REF, a0 + i); else { const c = this.value(x, env); this.mem.cells[a0 + i] = c; } });
    return cell(pair ? LIS : STR, b);
  }
  match(t, c, env) {                       // compare a clause term with a cell; copy only if the cell is a variable
    if (t.type === 'var') { if (env[t.i] === undefined) { env[t.i] = c; return true; } return this.mem.unify(env[t.i], c); }
    c = this.mem.deref(c); if (tagOf(c) === REF) { this.mem.bind(c, this.value(t, env)); return true; }
    if (t.type === 'con') return this.mem.constant(t.value) === c;
    if (t.name === '.' && t.args.length === 2) return isList(c) && this.match(t.args[0], this.mem.first(c), env) && this.match(t.args[1], this.mem.rest(c), env);
    const a = valueOf(c); return tagOf(c) === STR && this.mem.cells[a] === cell(FUN, intern(t.name, t.args.length)) && t.args.every((x, i) => this.match(x, this.mem.cells[a + 1 + i], env));
  }
  try(c, goal, rest) { const env = []; if (!(c.head.args || []).every((t, i) => this.match(t, goal.args[i], env))) return undefined; const goals = c.body.map((g) => ({ key: L.keyOf(g), args: (g.args || []).map((t) => this.value(t, env)) })); return goals.reduceRight((next, g) => ({ ...g, next }), rest); }
  mark() { const m = [this.mem.trail.length, this.mem.top, this.mem.old]; this.mem.old = this.mem.top; return m; }
  back([trail, top, old]) { this.mem.undo(trail, top); this.mem.old = old; }
  get used() { return this.mem.top - this.start; }
  read(v, vars) { return this.mem.read(cell(REF, this.vars.get(v)), vars); }
}
class Share {                              // counts the slots of variables, two cells each: an address in the clause and one of the slots it speaks about
  constructor(clauses, goals) { this.slots = []; this.trail = []; this.old = 0; this.clauses = clauses.map(number); const vs = [], at = (t) => { t = L.deref(t); if (t.type === 'var') { if (!vs.includes(t)) vs.push(t); return { type: 'var', i: vs.indexOf(t) }; } return t.type === 'cmp' ? { ...t, args: t.args.map(at) } : t; }; const gs = goals.map(at); this.vars = new Map(vs.map((v, i) => [v, i])); vs.forEach(() => this.slots.push(null)); this.goals = gs.reduceRight((next, g) => ({ key: L.keyOf(g), t: g, env: 0, next }), null); this.from = 0; this.choices = []; this.start = this.slots.length; }
  deref(t, env) { while (t.type === 'var') { const s = this.slots[env + t.i]; if (!s) break; [t, env] = s; } return [t, env]; }
  bind(a, v) { this.slots[a] = v; if (a < this.old) this.trail.push(a); }
  unify(t0, e0, u0, f0) {
    const work = [[t0, e0, u0, f0]];
    while (work.length) {
      const [p, pe, q, qe] = work.pop(), [t, e] = this.deref(p, pe), [u, f] = this.deref(q, qe);
      if (t.type === 'var' && u.type === 'var') { const a = e + t.i, b = f + u.i; if (a > b) this.bind(a, [u, f]); else if (b > a) this.bind(b, [t, e]); }
      else if (t.type === 'var') this.bind(e + t.i, [u, f]); else if (u.type === 'var') this.bind(f + u.i, [t, e]);
      else if (t.type !== u.type) return false; else if (t.type === 'con') { if (t.value !== u.value) return false; }
      else { if (t.name !== u.name || t.args.length !== u.args.length) return false; for (let i = t.args.length - 1; i >= 0; i--) work.push([t.args[i], e, u.args[i], f]); }
    }
    return true;
  }
  try(c, goal, rest) { const env = this.slots.length; for (let i = 0; i < c.size; i++) this.slots.push(null); if (!(c.head.args || []).every((t, i) => this.unify(t, env, goal.t.args[i], goal.env))) return undefined; return c.body.reduceRight((next, g) => ({ key: L.keyOf(g), t: g, env, next }), rest); }
  mark() { const m = [this.trail.length, this.slots.length, this.old]; this.old = this.slots.length; return m; }
  back([trail, top, old]) { while (this.trail.length > trail) this.slots[this.trail.pop()] = null; this.slots.length = top; this.old = old; }
  get used() { return 2 * (this.slots.length - this.start); }
  read(v, vars = new Map()) { const go = (t, env) => { [t, env] = this.deref(t, env); if (t.type === 'var') { const a = env + t.i; if (!vars.has(a)) vars.set(a, mkvar(`_${a}`)); return vars.get(a); } return t.type === 'cmp' ? cmp(t.name, ...t.args.map((x) => go(x, env))) : t; }; return go({ type: 'var', i: this.vars.get(v) }, 0); }
}
// Both run the search of Chapter 3; only the handling of terms differs.
function search(m, max = 1e5) {
  const back = () => { const c = m.choices.pop(); if (!c) return false; m.back(c.mark); m.goals = c.goals; m.from = c.from; return true; };
  if (m.started && !back()) return false; m.started = true;
  while (m.goals) {
    if (max-- < 0) return null;
    const g = m.goals, find = (i) => { while (i < m.clauses.length && m.clauses[i].key !== g.key) i++; return i; }, i = find(m.from);
    if (i === m.clauses.length) { if (!back()) return false; continue; }
    const j = find(i + 1); if (j < m.clauses.length) m.choices.push({ goals: g, from: j, mark: m.mark() });
    const r = m.try(m.clauses[i], g, g.next); if (r === undefined) { if (!back()) return false; } else { m.goals = r; m.from = 0; }
  }
  return true;
}
function copyOrShare(program, query) {     // the cells in use when the first answer has been found
  const run = (Kind) => { const q = L.parseQuery(query), m = new Kind(parsed(program), q.goals), ok = search(m); return { ok, used: m.used, answer: ok ? L.show(m.read(q.vars.at(-1))) : null }; };
  return { copying: run(CopyOnBind), sharing: run(Share) };
}

/* ---- a run with a picture of the memory after every step ---- */
function trace(program, query, { max = 60, answers = 5, limit = 4000, memory } = {}) {
  const q = L.parseQuery(query), m = new Machine(parsed(program), q.goals, { names: true, limit, memory }), mem = m.mem, frames = [], found = [];
  const snap = (event, text, extra = {}) => frames.push({ event, text, cells: Array.from(mem.cells.subarray(0, mem.top)), top: mem.top, old: mem.old, trail: mem.trail.slice(), blocks: mem.blocks.slice(), names: new Map(mem.names), choices: m.choices.map((c) => ({ ...c })), goals: m.goalTexts(), query: q.vars.map((v) => [v.name, m.show(v)]), written: mem.written, peak: mem.peak, found: found.length, ...extra });
  const done = (why) => ({ frames, answers: found, why, machine: m, clauses: m.clauses });
  snap('start', `The query takes ${mem.top} cells. Nothing else is in use.`);
  const s = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  for (let i = 0; i < max; i++) {
    const top = mem.top;
    if (m.goals === NIL) { if (found.length >= answers) return done('limit'); if (!m.backtrack()) { snap('end', 'No choice point is left. There are no more answers.'); return done('finished'); } snap('resume', `Asked for another answer, the machine cuts the heap back from ${top} to ${mem.top} and goes on at the newest choice point.`); continue; }
    const goal = m.goalTexts()[0], nch = m.choices.length, noted = mem.trail.length, binds = mem.binds, names = new Map(mem.names); m.last = null; m.failed = false; const back = m.backtrack; let peak = 0, undone = 0; m.backtrack = function () { m.failed = true; peak = mem.top; undone = m.undone; const r = back.call(m); undone = m.undone - undone; return r; };
    const ok = m.step(); m.backtrack = back; const c = m.last;
    if (!ok) { snap('end', c ? `Clause ${c.n} does not fit ${goal}, and no choice point is left. There are no more answers.` : `No clause fits ${goal}, and no choice point is left. There are no more answers.`); return done('finished'); }
    if (m.failed) snap('fail', `${c ? c.builtin ? `${goal} fails` : `Clause ${c.n} is copied, which takes the heap to ${peak}, and does not fit ${goal}` : `No clause is left for ${goal}`}. The heap is cut back to ${mem.top}${undone ? `, and ${s(undone, 'old variable')} ${undone === 1 ? 'is' : 'are'} reset` : ''}.`, { clause: c?.n, was: peak });
    else { const pushed = m.choices.length > nch; snap(m.goals === NIL ? 'answer' : 'match', `${c.builtin ? `The built-in ${goal} succeeds.` : `Clause ${c.n} fits ${goal}. Its copy takes ${c.cells.length} cells.`}${pushed ? ` Another clause could fit, so a choice point with heap mark ${m.choices.at(-1).top} comes first.` : ''}${mem.binds > binds ? ` ${s(mem.binds - binds, 'binding')}, ${mem.trail.length - noted} on the trail.` : ''}${m.goals === NIL ? ' No goals are left: an answer.' : ''}`, { clause: c.n, pushed, base: top }); }
    if (m.goals === NIL) found.push(q.vars.map((v) => [v.name, m.show(v)]));
  }
  return done('limit');
}

return { REF, STR, LIS, ATT, CON, INT, FUN, TXT, TAGS, cell, tagOf, valueOf, isAddress, isList, isUnbound, symbols, intern, NIL, CHAR, SMALL, digitsOf, fromDigits, Memory, shift, store, symbolOf, evaluate, BUILTINS, Machine, countObjects, countCells, CopyOnBind, Share, search, copyOrShare, trace };
})();
globalThis.Cells = Cells;
