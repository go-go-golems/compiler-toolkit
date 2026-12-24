// lib/08.js: a complete compiled Prolog (Chapter 8): calls, environments, choice points, cut, last calls, errors.
// Chapters 9, 10, 11, 16 and 18 extend it. The layouts of the frames and the places to extend are described in lib/08.md.
// Lines ending in //# count, name or serve the figures; the listings leave them out.
const Engine = (() => {
'use strict';
const { REF, STR, LIS, CON, INT, FUN, cell, tagOf, valueOf, symbols, intern, Memory } = Cells;
const { con, cmp, mkvar, keyOf, deref } = L, { fresh } = Wam;
const { Ball, instantiationError, typeError, isoError } = Control, { Stopped } = Prolog;

/* ------------------------------------------------------------------ the memory: a heap and a stack in one array */
const bits = new DataView(new ArrayBuffer(8)), DIGIT = 1n << 28n;
class Areas extends Memory {                 // addresses below base are the heap, from base on the stack
  constructor({ heap = 1 << 20, stack = 1 << 18 } = {}) {
    super(heap + stack);
    this.base = heap;
    this.guard = 0;                          // the newest choice-point frame, 0 if there is none
  }
  reserve(n) {                               // the heap ends where the stack begins
    const a = this.top; if (a + n > this.base) throw new Stopped(`the heap is full: more than ${this.base.toLocaleString('en-US')} cells`);
    this.top = a + n; this.written += n; if (this.top > this.peak) this.peak = this.top; return a;
  }

  //@region eng-old
  isOld(a) {                             // base: where the stack begins
    if (a < this.base) return a < this.old;     // old: the heap mark of §6.8
    return a < this.guard;                      // guard: the newest choice point
  }
  //@end

  //@region eng-global
  global(c) {                            // a cell that does not lead to the stack
    c = this.deref(c);
    if (tagOf(c) !== REF || valueOf(c) < this.base) return c;
    const v = fresh(this);
    this.bind(c, v);                     // the old variable refers to it
    return v;
  }
  //@end

  /* constants of Chapter 5: a float is a block $float/n of digits, a string a block $string/1 */
  constant(v) {
    if (v instanceof Prolog.Float) { bits.setFloat64(0, v.x); let n = bits.getBigInt64(0); const d = []; for (; n < -(DIGIT) || n >= DIGIT; n >>= 28n) d.push(Number(n & (DIGIT - 1n))); d.push(Number(n)); return this.block('$float', d.map((x) => cell(INT, x))); }
    if (v instanceof Prolog.Str) return this.block('$string', [cell(CON, intern(v.s))]);
    return super.constant(v);
  }
  block(name, args) { const b = this.reserve(args.length + 1); this.cells[b] = cell(FUN, intern(name, args.length)); args.forEach((c, i) => { this.cells[b + 1 + i] = c; }); return cell(STR, b); }
  number(c) { const a = valueOf(c), { name, arity } = symbols[valueOf(this.cells[a])]; let n = 0n; for (let i = arity; i > 0; i--) n = (n << 28n) + BigInt(valueOf(this.cells[a + i])); if (name === '$int') return Number(n); bits.setBigInt64(0, n); return Prolog.float(bits.getFloat64(0)); }

  read(c, vars = new Map()) {                // a cell as a term of Chapter 2; vars: address -> variable, for a caller that reads several terms
    const made = new Map(), work = [], get = (c) => {
      c = this.deref(c); const a = valueOf(c), t = tagOf(c);
      if (t === REF) { if (!vars.has(a)) { const v = mkvar(this.names?.get(a) ?? `_${a}`); v.id = a; vars.set(a, v); } return vars.get(a); }
      if (t === CON) return con(symbols[a].name); if (t === INT) return con(a); if (made.has(c)) return made.get(c);
      if (Cells.isList(c)) { const q = cmp('.'); made.set(c, q); work.push([q, [this.first(c), this.rest(c)]]); return q; }
      const { name, arity } = symbols[valueOf(this.cells[a])]; if (name === '$float' || name === '$int') return con(this.number(c)); if (name === '$string') return con(Prolog.string(symbols[valueOf(this.cells[a + 1])].name));
      const q = cmp(name); made.set(c, q); work.push([q, Array.from({ length: arity }, (_, i) => this.cells[a + 1 + i])]); return q;
    };
    const out = get(c); while (work.length) { const [q, args] = work.pop(); q.args = args.map(get); } return out;
  }
}

/* ------------------------------------------------------------------ the instructions */
//@region eng-layout
// An environment at address E:          A choice-point frame at address B:
//   E      the environment before it      B      the choice point before it
//   E + 1  where to go on afterwards      B + 1  the instruction to go on with
//   E + 2  n, how many variables          B + 2  the register E
//   E + 3  Y1                             B + 3  the register CP
//   …                                     B + 4  the length of the trail
//   E + 2 + n  Yn                         B + 5  the top of the heap
//                                         B + 6  n, how many arguments
//                                         B + 7  A1, and so on up to An
//@end
const ENV = 3, CHOICE = 7;                   // the words of each kind of frame before its variables or arguments

class Machine extends Wam.Machine {
  constructor(clauses, goals, opts = {}) {
    super(new Areas(opts)); this.opts = opts; this.mem.occursCheck = !!opts.occursCheck;
    this.program = this.makeProgram(opts); this.program.add(clauses); this.code = this.program.code;
    this.e = 0; this.b = 0; this.b0 = 0; this.cp = 0;                    // E, B, the cut register, CP; frames are never at address 0, and the instruction at 0 is stop
    this.steps = 0; this.answered = false; this.started = false; this.bags = []; this.peakStack = this.mem.base; this.saved = 0; this.calls = 0;
    this.vars = new Map(); for (const v of L.varsOf(cmp('q', ...goals))) this.vars.set(v, valueOf(fresh(this.mem)));      // the query's variables live on the heap for the whole run
    const args = [...this.vars.keys()]; this.query = this.program.define({ head: args.length ? cmp('$query', ...args) : con('$query'), body: goals });
    args.forEach((v, i) => { this.x[i + 1] = cell(REF, this.vars.get(v)); }); this.enter(this.query);
  }

  makeProgram(opts) { return new Program(opts); }              // for a subclass with other clause selection

  next() {                                   // run to the next answer; false if there is none
    if (this.started && !this.backtrack()) return false;
    this.started = true; this.answered = false;
    while (!this.answered) { if (this.steps >= (this.opts.limit ?? Infinity)) throw new Stopped(`stopped after ${this.steps.toLocaleString('en-US')} instructions`); if (!this.step()) return false; }
    return true;
  }

  //@region eng-step
  step() {                               // false when the search is over
    const [op, a, b] = this.code[this.p++];
    this.steps++;                                                                                            //#
    try {                                                                                                    //#
    return this[op](a, b) || this.backtrack();
    } catch (e) { return this.trouble(e); }                                                                  //#
  }
  //@end
  trouble(e) {                               // a ball looks for its catch (§8.11); anything else goes on to the caller
    if (e instanceof Ball) return this.raise(e.term);
    if (/^unification was stopped/.test(e.message)) throw new Stopped(e.message);
    throw e;
  }
  stop() { this.answered = true; return true; }                // the query has been proved

  values(vars) { const seen = new Map(); return vars.map((v) => this.vars.has(v) ? this.mem.read(cell(REF, this.vars.get(v)), seen) : v); }

  //@region eng-calls
  call(predicate) {                      // a goal with something behind it
    this.cp = this.p;                    // p already points behind this instruction
    return this.enter(predicate);
  }

  execute(predicate) {                   // a goal with nothing behind it
    return this.enter(predicate);
  }

  proceed() {                            // proved: go on where the caller wants
    this.p = this.cp;
    return true;
  }

  enter(predicate) {
    this.calls++;                                                                                            //#
    if (predicate.entry === undefined) return this.unknown(predicate);                                       //#
    this.b0 = this.b;                    // the cut register: see Section 8.6
    this.p = predicate.entry;            // its first instruction
    return true;
  }
  //@end
  unknown({ name, arity }) {                 // no clauses: an error, or a failure, as the flag says
    if (this.opts.system && this.opts.system.flags.unknown === 'fail') return false;
    const m = name.match(/^([a-z]\w*):([^]+)$/), i = (n) => cmp('/', con(n), con(arity)); throw isoError(cmp('existence_error', con('procedure'), m ? cmp(':', con(m[1]), i(m[2])) : i(name)));
  }

  //@region eng-env
  allocate(n) {                          // a new environment for n variables
    const f = this.room(3 + n), c = this.mem.cells;
    c[f] = this.e;
    c[f + 1] = this.cp;
    c[f + 2] = n;
    this.e = f;
    return true;
  }

  deallocate() {                         // back to the caller's environment
    const c = this.mem.cells;
    this.cp = c[this.e + 1];
    this.e = c[this.e];
    return true;
  }
  //@end

  //@region eng-room
  room(n) {                              // where a frame of n words can begin
    const { cells: c, base } = this.mem, { e, b } = this;
    const f = Math.max(e ? e + 3 + c[e + 2] : base, b ? b + 7 + c[b + 6] : base);
    if (f + n > c.length) throw new Stopped('the stack is full');
    if (f + n > this.peakStack) this.peakStack = f + n;                                                      //#
    return f;
  }
  //@end

  //@region eng-vars
  load(v) {                              // the content of Xv, or of Yn if v is -n
    return v > 0 ? this.x[v] : this.mem.cells[this.e + 2 - v];
  }

  store(v, c) {
    if (v > 0) this.x[v] = c;
    else this.mem.cells[this.e + 2 - v] = c;
  }
  //@end

  // the instructions of Chapter 7 whose variable may now be in the frame
  get_variable(v, i) { this.store(v, this.x[i]); return true; }
  get_value(v, i) { return this.mem.unify(this.load(v), this.x[i]); }
  unify_variable(v) { this.store(v, this.mode === 'read' ? this.mem.cells[this.s++] : fresh(this.mem)); return true; }
  put_value(v, i) { this.x[i] = this.load(v); return true; }
  //@region eng-putvar
  put_variable(v, i) {                   // first occurrence, as a goal's argument
    if (v > 0) this.x[v] = fresh(this.mem);          // a register: on the heap
    else this.init_variable(v);                      // the frame: right there
    this.x[i] = this.load(v);
    return true;
  }

  init_variable(v) {                     // Yn becomes an unbound variable
    const a = this.e + 2 - v;
    this.mem.cells[a] = cell(REF, a);
    return true;
  }
  //@end

  //@region eng-inheap
  unify_value(v) {                       // as in Chapter 7, and no cell of the heap refers to the stack
    const { mem } = this, c = this.load(v);
    if (this.mode === 'read') return mem.unify(c, mem.cells[this.s++]);
    const top = mem.top, moved = mem.global(c);      // may make a new variable at the top:
    if (mem.top === top) Wam.push(mem, moved);       // if it did, that is the next argument
    return true;
  }
  //@end

  //@region eng-unsafe
  put_unsafe_value(v, i) {               // the last goal: the frame is about to go
    const c = this.mem.deref(this.load(v));
    const here = tagOf(c) === REF && valueOf(c) > this.e;
    this.x[i] = here ? this.mem.global(c) : c;
    return true;
  }
  //@end

  //@region eng-choice
  save(next, n) {                        // a choice-point frame
    const f = this.room(7 + n), c = this.mem.cells;
    c[f] = this.b;
    c[f + 1] = next;
    c[f + 2] = this.e;
    c[f + 3] = this.cp;
    c[f + 4] = this.mem.trail.length;
    c[f + 5] = this.mem.top;
    c[f + 6] = n;
    for (let i = 1; i <= n; i++) c[f + 6 + i] = this.x[i];
    this.saved++;                                                                                            //#
    return this.newest(f);
  }

  backtrack() {                          // restore what the newest frame holds
    const c = this.mem.cells, b = this.b;
    if (b === 0) return false;
    this.p = c[b + 1];
    this.e = c[b + 2];
    this.cp = c[b + 3];
    this.mem.undo(c[b + 4], c[b + 5]);
    for (let i = c[b + 6]; i > 0; i--) this.x[i] = c[b + 6 + i];
    this.b0 = c[b];
    return true;
  }

  newest(b) {                            // from now on b is the newest one
    this.b = b;
    this.mem.old = b === 0 ? 0 : this.mem.cells[b + 5];      // for isOld
    this.mem.guard = b;
    return true;
  }
  //@end

  //@region eng-try
  try(clause, n) {                       // the first clause of several
    this.save(this.p, n);                // p: the retry or trust that comes next
    this.p = clause;
    return true;
  }

  retry(clause) {                        // one in the middle
    this.mem.cells[this.b + 1] = this.p;
    this.p = clause;
    return true;
  }

  trust(clause) {                        // the last one: the frame can go
    this.newest(this.mem.cells[this.b]);
    this.p = clause;
    return true;
  }
  //@end

  //@region eng-cut
  neck_cut() {                           // a cut before the first call of the body
    return this.newest(this.b0);
  }

  get_level(v) {                         // keep the cut register for a later cut
    this.store(v, cell(INT, this.b0));
    return true;
  }

  cut(v) {
    return this.newest(valueOf(this.load(v)));
  }
  //@end

  //@region eng-inner
  try_me_else(other) {                   // go on here, and come back at other
    return this.save(other, 0);
  }

  trust_me() {                           // the other way: its frame can go
    return this.newest(this.mem.cells[this.b]);
  }

  get_choice(v) {                        // the barrier of an arrow
    this.store(v, cell(INT, this.b));
    return true;
  }

  jump(to) { this.p = to; return true; }

  fail() { return false; }
  //@end

  //@region eng-builtin
  builtin(f) { return f.run(this); }     // its arguments are in A1, A2, …
  //@end

  metacall(n) {                          // the code of call/n: the goal is in A1
    const { name, args } = this.open(this.x[1]);     // an error if it is unbound
    args.push(...this.x.slice(2, n + 1));            // the additional arguments
    if (isControl(name, args.length)) return this.control(name, args);
    args.forEach((c, i) => { this.x[i + 1] = c; });
    return this.enter(this.program.find(this.here(name, args.length), args.length));
  }
  open(goal) {                               // the name and the arguments of a goal
    const { cells: c } = this.mem, g = this.mem.deref(goal), a = valueOf(g), t = tagOf(g); if (t === REF) throw instantiationError(); if (t === CON) return { name: symbols[a].name, args: [] };
    if (Cells.isList(g)) return { name: '.', args: [this.mem.first(g), this.mem.rest(g)] }; const { name, arity } = t === STR ? symbols[valueOf(c[a])] : { name: '$int' };
    if (name === '$int' || name === '$float' || name === '$string') throw typeError('callable', this.mem.read(g)); return { name, args: Array.from(c.subarray(a + 1, a + 1 + arity)) };
  }
  here(name, arity) { const s = this.opts.system; if (!s || Library.has(`${name}/${arity}`) || BUILTIN.has(`${name}/${arity}`)) return name; const m = s.home.homeOf(`${name}/${arity}`); return m === 'user' ? name : `${m}:${name}`; }      // modules (§5.10)
  // A goal such as call((p, !, q)): checked and prepared as a whole (Chapter 5's asBody), then taken apart by $body/2 with a barrier of its own.
  control(name, args) {
    if (!args.length) return this.solve(this.mem.constant(name), this.b);
    const seen = new Map(), [a, g, ...more] = args.map((c) => this.mem.read(this.mem.global(c), seen)), t = name === ':' ? cmp(':', a, more.length ? Control.extend(g, more) : g) : cmp(name, a, g), at = new Map([...seen].map(([a, v]) => [v, a]));
    return this.solve(this.mem.build(Prolog.asBody(t, this.opts.system && this.opts.system.home), at), this.b);
  }
  solve(goal, barrier) { this.x[1] = goal; this.x[2] = cell(INT, barrier); return this.enter(this.program.find('$body', 2)); }
  run_goal() { return this.solve(this.x[1], this.b); }         // the code of $run/1: a condition, with a barrier of its own
  body_goal() {                              // the code of $body/2: a goal that is ready to run, and its barrier
    const k = this.x[2], { name, args } = this.open(this.x[1]), key = `${name}/${args.length}`; if (key === '!/0') { this.newest(valueOf(this.mem.deref(k))); return this.proceed(); }
    const part = { ',/2': '$and', ';/2': '$or', '->/2': '$then' }[key]; if (!part) return this.start(this.program.find(name, args.length), args);
    if (part === '$or') { const a = this.mem.deref(args[0]); if (tagOf(a) === STR && valueOf(this.mem.cells[valueOf(a)]) === ARROW) return this.start(this.program.find('$if', 4), [...this.open(a).args, args[1], k]); } return this.start(this.program.find(part, 3), [...args, k]);
  }
  start(predicate, args) { args.forEach((c, i) => { this.x[i + 1] = c; }); return this.enter(predicate); }

  //@region eng-endcatch
  end_catch() {                          // the goal of a catch has succeeded
    const c = this.mem.cells, b = this.b;
    if (c[b + 1] === this.program.catcher && c[b + 2] === this.e) this.newest(c[b]);
    return true;
  }
  //@end

  raise(ball) {                          // ball: a term outside this memory
    const { mem, program } = this, c = mem.cells, open = new Set();
    for (let e = this.e; e !== 0; e = c[e]) open.add(e);      // the bodies we are in
    while (this.b !== 0) {
      const isCatch = c[this.b + 1] === program.catcher && open.has(c[this.b + 2]);
      this.backtrack();                                 // the state of that moment
      this.newest(c[this.b]);
      if (!isCatch || !mem.unify(mem.build(ball), this.load(-1))) continue;
      this.x[1] = this.load(-2);                        // the recovery goal
      this.deallocate();
      return this.execute(program.find('call', 1));
    }
    throw new Ball(ball);                               // no catch is left
  }
}

const ARROW = intern('->', 2);
const isControl = (name, n) => (n === 2 && (name === ',' || name === ';' || name === '->')) || (n >= 2 && name === ':') || (n === 0 && name === '!');

/* ------------------------------------------------------------------ built-in goals */
//@region eng-native
const PLUS = cell(FUN, intern('+', 2)), MINUS = cell(FUN, intern('-', 2));
const TIMES = cell(FUN, intern('*', 2));

function quick(mem, c) {                 // sums of small whole numbers; otherwise NaN
  c = mem.deref(c);
  if (tagOf(c) === INT) return valueOf(c);
  if (tagOf(c) !== STR) return NaN;
  const a = valueOf(c), f = mem.cells[a];
  if (f !== PLUS && f !== MINUS && f !== TIMES) return NaN;
  const x = quick(mem, mem.cells[a + 1]), y = quick(mem, mem.cells[a + 2]);
  const v = f === PLUS ? x + y : f === MINUS ? x - y : x * y;
  return Number.isSafeInteger(v) ? v : NaN;
}
//@end

//@region eng-foreign
function foreign(f, n) {                 // a built-in of Chapter 5, which works on terms
  return (machine) => {
    const { mem, x, opts } = machine, seen = new Map(), trail = [];
    const args = x.slice(1, n + 1).map((c) => mem.read(mem.global(c), seen));
    if (!f(args, { trail, opts })) return false;
    const at = new Map([...seen].map(([address, v]) => [v, address]));
    return trail.every((v) => !at.has(v)             // what f has bound, bind it here too
      || mem.unify(cell(REF, at.get(v)), mem.build(v, at)));
  };
}
//@end

const BUILTIN = new Map();                   // 'name/arity' -> { name, arity, run }: goals that run inside the calling clause, without a call
const define = (key, run) => { const i = key.lastIndexOf('/'); BUILTIN.set(key, { name: key.slice(0, i), arity: +key.slice(i + 1), run }); };
for (const [key, f] of Object.entries(Prolog.BUILTINS)) define(key, foreign(f, +key.slice(key.lastIndexOf('/') + 1)));
const numbers = (key, f) => { const slow = BUILTIN.get(key).run; define(key, (m) => { const a = quick(m.mem, m.x[1]), b = quick(m.mem, m.x[2]); return a === a && b === b ? f(a, b) : slow(m); }); };
numbers('</2', (a, b) => a < b); numbers('>/2', (a, b) => a > b); numbers('=</2', (a, b) => a <= b); numbers('>=/2', (a, b) => a >= b); numbers('=:=/2', (a, b) => a === b); numbers('=\\=/2', (a, b) => a !== b);
{ const slow = BUILTIN.get('is/2').run; define('is/2', (m) => { const v = quick(m.mem, m.x[2]); return v === v ? m.mem.unify(m.x[1], m.mem.constant(v)) : slow(m); }); }
define('=/2', ({ mem, x }) => mem.unify(x[1], x[2]));
define('==/2', ({ mem, x }) => mem.same(x[1], x[2])); define('\\==/2', ({ mem, x }) => !mem.same(x[1], x[2]));
define('var/1', ({ mem, x }) => tagOf(mem.deref(x[1])) === REF); define('nonvar/1', ({ mem, x }) => tagOf(mem.deref(x[1])) !== REF);
define('throw/1', ({ mem, x }) => { const t = mem.read(x[1]); if (t.type === 'var') throw instantiationError(); throw new Ball(t); });
const termsOf = (m, n) => { const seen = new Map(); return m.x.slice(1, n + 1).map((c) => m.mem.read(m.mem.global(c), seen)); };
define('$partial/1', (m) => { const [l] = termsOf(m, 1), seen = new Set(); let r = l; while (r.type === 'cmp' && r.name === '.' && r.args.length === 2 && !seen.has(r)) { seen.add(r); r = r.args[1]; } if (r.type !== 'var' && r.value !== '[]') throw typeError('list', l); return true; });
define('$bag/1', (m) => { m.bags.push([]); return m.mem.unify(m.x[1], cell(INT, m.bags.length - 1)); });              // findall/3 collects its answers outside the heap, where backtracking does not reach them
define('$put/2', (m) => { m.bags[valueOf(m.mem.deref(m.x[1]))].push(m.mem.read(m.x[2])); return true; });
define('$take/2', (m) => { const k = valueOf(m.mem.deref(m.x[1])), found = m.bags[k]; m.bags.length = k; return m.mem.unify(m.x[2], m.mem.build(L.list(found))); });
define('$atom/1', (m) => { Prolog.need('atom', termsOf(m, 1)[0]); return true; });
define('$table/2', (m) => { const what = m.mem.read(m.x[1]).value, s = m.opts.system, rows = !s ? [] : what === 'op' ? [...s.ops.prefix.values(), ...s.ops.others.values()].map((o) => cmp('op', con(o.priority), con(o.type), con(o.name))) : Object.entries(s.flags).map(([k, v]) => cmp('flag', con(k), con(v))); return m.mem.unify(m.x[2], m.mem.build(L.list(rows))); });

/* ------------------------------------------------------------------ predicates of the machine itself, compiled when a program first needs them */
const Library = new Map(), LIBRARY = String.raw`
once(G) :- call(G), !.
\+ G :- call(G), !, fail.
\+ _.
findall(T, G, L) :- '$partial'(L), '$bag'(K), '$fill'(T, G, K, L).
'$fill'(T, G, K, _) :- call(G), '$put'(K, T), fail.
'$fill'(_, _, K, L) :- '$take'(K, F), L = F.
current_op(P, T, N) :- '$table'(op, L), '$member'(op(P, T, N), L).
current_prolog_flag(F, V) :- '$table'(flag, L), '$member'(flag(F, V), L).
'$member'(X, [X|_]).
'$member'(X, [_|T]) :- '$member'(X, T).
:(M, G) :- '$atom'(M), call(M:G).
'$and'(A, B, K) :- '$body'(A, K), '$body'(B, K).
'$or'(A, _, K) :- '$body'(A, K).
'$or'(_, B, K) :- '$body'(B, K).
'$then'(C, T, K) :- '$run'(C), !, '$body'(T, K).
'$if'(C, T, _, K) :- '$run'(C), !, '$body'(T, K).
'$if'(_, _, E, K) :- '$body'(E, K).
`;
{ const r = new Prolog.Reader(LIBRARY), list = (t) => { t = deref(t); return keyOf(t) === ',/2' ? [t.args[0], ...list(t.args[1])] : [t]; }; for (let c; (c = r.clause());) { const t = c.term, rule = keyOf(t) === ':-/2', head = rule ? t.args[0] : t, key = keyOf(head); if (!Library.has(key)) Library.set(key, []); Library.get(key).push({ head, body: rule ? list(t.args[1]) : [] }); } }
const WRITTEN = {                            // written by hand; l: the other clause, relative to the first instruction
  '$body/2': [['body_goal']], '$run/1': [['run_goal']], 'true/0': [['proceed']], 'fail/0': [['fail']], 'false/0': [['fail']],
  'catch/3': [['allocate', 2], ['get_variable', -1, 2], ['get_variable', -2, 3], ['try_me_else', 8], ['call', intern('call', 1)], ['end_catch'], ['deallocate'], ['proceed'], ['trust_me'], ['fail']],
};
for (let n = 1; n <= 8; n++) WRITTEN[`call/${n}`] = [['metacall', n]];
for (const k of Object.keys(WRITTEN)) if (!Library.has(k)) Library.set(k, null);

/* ------------------------------------------------------------------ the program: one array of instructions, and a table of predicates */
class Program {
  constructor(opts = {}) { this.opts = opts; this.code = [['stop']]; this.owner = [null]; this.table = new Map(); this.catcher = -1; }

  entry(name, arity) { const key = intern(name, arity); if (!this.table.has(key)) this.table.set(key, { name, arity, clauses: [], entry: undefined }); return this.table.get(key); }
  find(name, arity) {                        // the entry of the table for name/arity; built-ins and the library are laid down when they are first asked for
    const known = this.table.has(intern(name, arity)), pred = this.entry(name, arity); if (known) return pred;
    const key = `${name}/${arity}`, builtin = BUILTIN.get(key); if (builtin) this.write(pred, [['builtin', builtin], ['proceed']]);
    else if (WRITTEN[key]) { this.write(pred, WRITTEN[key]); if (key === 'catch/3') this.catcher = pred.entry + 8; }
    else if (Library.get(key)) { pred.own = true; for (const c of Library.get(key)) pred.clauses.push(compile(c)); this.link(pred); }
    return pred;
  }
  write(pred, code) { pred.own = true; const start = pred.entry = this.code.length; this.place(code.map((ins) => Object.assign([...ins], { arity: pred.arity, head: true })), start, pred, 0); this.resolve(start); }

  add(clauses) {                             // clauses: { head, body: [term], n, text }
    const touched = new Set(); for (const c of clauses) { const p = this.entry(c.head.name ?? c.head.value, (c.head.args || []).length); p.clauses.push(Object.assign(compile(c, this.opts), { n: c.n, text: c.text, source: c })); touched.add(p); }
    for (const p of touched) this.link(p);
  }
  define(clause) { const h = clause.head, pred = { name: h.name ?? h.value, arity: (h.args || []).length, clauses: [compile(clause, this.opts)], entry: undefined }; this.link(pred); return pred; }

  //@region eng-link
  link(predicate) {                      // lay its code down behind the code we have
    const { clauses, arity } = predicate, n = clauses.length, start = this.code.length;
    let at = start + (n > 1 ? n : 0);                // several clauses: first the choice
    for (const c of clauses) if (c.at === undefined) { c.at = at; at += c.code.length; }
    if (n > 1) clauses.forEach((c, i) =>
      this.code.push(i === 0 ? ['try', c.at, arity] : [i < n - 1 ? 'retry' : 'trust', c.at]));
    for (const c of clauses) if (c.at >= start) this.place(c.code, c.at, predicate, c.n);
    predicate.entry = n > 1 ? start : clauses[0].at;
    this.resolve(start);
  }
  //@end
  place(code, at, pred, n) {                 // labels become addresses
    while (this.owner.length < at) this.owner.push({ pred, n: 0 });
    for (const ins of code) { const kinds = OPERANDS[ins[0]], out = ins.map((v, i) => i > 0 && kinds[i - 1] === 'l' ? v + at : v); this.code.push(Object.assign(out, { from: ins.from, live: ins.live, arity: ins.arity, head: ins.head, part: ins.part })); this.owner.push({ pred, n, k: this.code.length - 1 - at }); }
  }
  resolve(start) {                           // the functors of the goals become entries of the table; this may lay down more code
    for (let i = start, end = this.code.length; i < end; i++) { const ins = this.code[i], j = OPERANDS[ins[0]].indexOf('p') + 1; if (j > 0 && typeof ins[j] === 'number') { const { name, arity } = symbols[ins[j]]; ins[j] = this.find(name, arity); } }
  }
}

/* ------------------------------------------------------------------ the compiler */
// r, w: a variable or register that is read, written (Yn is -n); c, f, n as in Chapter 7; l: an instruction; p: a predicate; b: a built-in
const OPERANDS = { ...Wam.OPERANDS, call: 'p', execute: 'p', proceed: '', allocate: 'n', deallocate: '', init_variable: 'w', put_unsafe_value: 'rw', try: 'ln', retry: 'l', trust: 'l', try_me_else: 'l', trust_me: '', jump: 'l', fail: '', neck_cut: '', get_level: 'w', get_choice: 'w', cut: 'r', builtin: 'b', metacall: 'n', body_goal: '', run_goal: '', end_catch: '', stop: '' };
const scratch = new Areas({ heap: 64, stack: 1 });
const plainTerm = (t) => {                   // a constant that needs a block becomes the term for its block, as in §7.8
  t = deref(t); if (t.type === 'var') return t; if (t.type === 'cmp') return cmp(t.name, ...t.args.map(plainTerm)); if (typeof t.value === 'string') return t;
  scratch.top = 0; const c = scratch.constant(t.value); if (tagOf(c) !== STR) return t; const { name, arity } = symbols[valueOf(scratch.cells[0])]; return cmp(name, ...Array.from({ length: arity }, (_, i) => { const d = scratch.cells[1 + i]; return con(tagOf(d) === INT ? valueOf(d) : symbols[valueOf(d)].name); }));
};

/* a body as a tree. Every cut knows the barrier it goes back to; a barrier is a variable like the others */
const CUT = con('!'), TRUE = { op: 'true' }, FAIL = { op: 'fail' }, argsOf = (t) => t.args || [], barrier = () => mkvar('barrier');
const both = (goals) => { const list = goals.flatMap((g) => g.op === 'and' ? g.goals : g.op === 'true' ? [] : [g]); return list.length === 1 ? list[0] : list.length ? { op: 'and', goals: list } : TRUE; };
function plan(goal, level) {
  const t = deref(goal); if (t.type === 'var') return plan(cmp('call', t), level); const key = keyOf(t), a = argsOf(t);
  const inner = (g, to) => { try { return plan(Prolog.asBody(g), to); } catch (e) { if (!(e instanceof Ball)) throw e; return plan(cmp('call', g), to); } };           // a goal that cannot be compiled raises its error when it is reached
  const test = (c, t, e) => { const arrow = barrier(), own = e ? barrier() : arrow; return { op: 'if', arrow, own, c: inner(c, own), t, e }; };
  if (key === 'true/0') return TRUE; if (key === 'fail/0' || key === 'false/0') return FAIL; if (key === '!/0') return { op: 'cut', to: level };
  if (key === ',/2') return both(a.map((g) => plan(g, level)));
  if (key === ';/2') { const c = deref(a[0]); return c.type === 'cmp' && keyOf(c) === '->/2' ? test(c.args[0], plan(c.args[1], level), plan(a[1], level)) : { op: 'or', a: plan(a[0], level), e: plan(a[1], level) }; }
  if (key === '->/2') return test(a[0], plan(a[1], level), null); if (key === 'once/1') return test(a[0], TRUE, null); if (key === '\\+/1') return test(a[0], FAIL, TRUE);
  const builtin = BUILTIN.get(key); return builtin ? { op: 'builtin', args: a, builtin, goal: t } : { op: 'call', args: a, symbol: intern(t.name ?? t.value, a.length), goal: t };
}

/* where each variable occurs. A stretch ends with a call, and wherever two ways through the body begin or meet: registers do not survive that */
function survey(head, body, level) {
  const info = new Map(); let stretch = 0, frame = false, ids = 0;
  const note = (v, path) => { if (!info.has(v)) info.set(v, { stretches: new Set(), paths: [], n: 0 }); const q = info.get(v); q.stretches.add(stretch); q.paths.push(path); q.n++; };
  const terms = (args, path) => { const work = [...args].reverse(); while (work.length) { const t = deref(work.pop()); if (t.type === 'var') note(t, path); else if (t.type === 'cmp') work.push(...[...t.args].reverse()); } };
  const walk = (g, path, last) => {
    if (g.op === 'call') { terms(g.args, path); if (!last) { stretch++; frame = true; } }
    if (g.op === 'builtin') terms(g.args, path); if (g.op === 'cut') note(g.to, path); if (g.op === 'and') g.goals.forEach((x, i) => walk(x, path, last && i === g.goals.length - 1));
    if (g.op !== 'if' && g.op !== 'or') return; g.id = ++ids; const one = g.e ? [...path, `${g.id}a`] : path, two = [...path, `${g.id}b`];
    if (g.op === 'or') walk(g.a, one, last); else { note(g.arrow, path); const before = info.size; if (g.e) note(g.own, one); walk(g.c, one, false); g.local = info.get(g.own).n > 1 && g.e; if (g.e && !g.local) info.delete(g.own); note(g.arrow, one); walk(g.t, one, last); }
    if (g.e) { stretch++; walk(g.e, two, last); stretch++; }
  };
  note(level, []); terms(argsOf(head), []); walk(body, [], true); if (info.get(level).n === 1) info.delete(level);
  const start = new Map();                   // alternatives -> variables that get their cell before them, because both ways or a later goal need the same one
  for (const [v, { paths }] of info) { let k = 0; while (paths.every((p) => k < p.length && p[k] === paths[0][k])) k++; if (paths[0].length > k) { const id = parseInt(paths[0][k], 10); start.set(id, [...(start.get(id) || []), v]); } }
  const permanent = [...info].filter(([, q]) => q.stretches.size > 1).map(([v]) => v); return { info, start, permanent, frame: frame || permanent.length > 0 };
}

const SPARE = 1000, INNER = 1e6;             // numbers for temporary variables and inner terms, until `settle` chooses registers
class Writer {
  constructor(clause, { lastCall = true, tidy = true, unsafe = true } = {}) {      // unsafe = false: the mistake of Section 8.10, for the figure
    this.lastCall = lastCall; this.careful = unsafe; this.head = plainTerm(clause.head); this.level = barrier(); this.body = both(clause.body.map((g) => plan(plainTerm(g), this.level)));
    this.facts = survey(this.head, this.body, this.level); this.code = []; this.seen = new Set(); this.unsafe = new Set(); this.inner = INNER;
    this.at = new Map(); this.facts.permanent.forEach((v, i) => this.at.set(v, -(i + 1))); let x = SPARE; for (const v of this.facts.info.keys()) if (!this.at.has(v)) this.at.set(v, x++);
    this.clause(); this.code = finish(tidy ? settle(this.code, argsOf(this.head).length) : settle(this.code, argsOf(this.head).length, false));
  }
  emit(op, ...operands) { const ins = [op, ...operands]; ins.part = this.part; this.code.push(ins); return ins; }          // part: the piece of the clause that an instruction comes from, for the figures
  within(part, f) { const before = this.part; this.part = part; f(); this.part = before; }
  first(v) { const f = !this.seen.has(v); this.seen.add(v); return f; }

  clause() {                             // the code of the whole clause
    if (this.facts.frame) this.emit('allocate', this.facts.permanent.length);
    if (this.at.get(this.level) < 0) this.emit('get_level', this.at.get(this.level));
    this.part = this.head;                                                                                   //#
    this.terms('get', argsOf(this.head));            // take the arguments
    this.part = null;                                                                                        //#
    this.goal(this.body, true);
  }

  goal(g, last) {                        // last: nothing comes after this goal
    if (g.goal && this.part !== g.goal) return this.within(g.goal, () => this.goal(g, last));                //#
    if (g.op === 'and')
      return g.goals.forEach((x, i) => this.goal(x, last && i === g.goals.length - 1));
    if (g.op === 'call') {
      const leaving = last && this.lastCall && this.facts.frame;
      this.terms('put', g.args, leaving);            // load the arguments
      if (leaving) this.emit('deallocate');
      if (leaving || (last && !this.facts.frame)) return this.emit('execute', g.symbol);
      this.emit('call', g.symbol);
    }
    if (g.op === 'builtin') {
      this.terms('put', g.args);
      this.emit('builtin', g.builtin);
    }
    if (g.op === 'cut') this.cutTo(g.to);
    if (g.op === 'fail') return this.emit('fail');
    if (g.op === 'if' || g.op === 'or') return this.either(g, last);
    if (last) this.leave();
  }

  leave() {                              // the end of the clause
    this.part = null;                                                                                        //#
    if (this.facts.frame) this.emit('deallocate');
    this.emit('proceed');
  }
  cutTo(v) { const at = this.at.get(v); this.within(CUT, () => { if (v === this.level && at > 0) this.emit('neck_cut'); else this.emit('cut', at); }); }

  either(g, last) { this.within({ either: g }, () => this.ways(g, last)); }
  ways(g, last) {                            // ( C -> T ; E ), ( A ; B ), \+ C, and with e = null: ( C -> T ), once(C)
    for (const v of this.facts.start.get(g.id) || []) if (this.first(v)) { this.emit('init_variable', this.at.get(v)); this.unsafe.add(v); }
    if (g.op === 'if') { this.first(g.arrow); this.emit('get_choice', this.at.get(g.arrow)); } const seen = new Set(this.seen), other = {}, end = {};
    if (g.e) this.emit('try_me_else', other); if (g.op === 'or') this.goal(g.a, last); else { if (g.local) { this.first(g.own); this.emit('get_choice', this.at.get(g.own)); } this.goal(g.c, false); this.emit('cut', this.at.get(g.arrow)); this.goal(g.t, last); }
    if (!g.e) return; if (!last && (g.op === 'or' ? g.a : g.t).op !== 'fail') this.emit('jump', end); this.seen = new Set(seen); this.code.push(other); this.emit('trust_me'); this.goal(g.e, last); if (!last) this.code.push(end); this.seen = seen;
  }

  terms(family, args, leaving = false) {     // the table of §7.7; `at` says where a variable is, in a register or in the frame
    const n = args.length, { lines } = Wam.flatten(args), base = this.inner - n - 1, reg = (r) => r > n ? base + r : r; this.inner += lines.length - n; const put = (from, ...ins) => { const i = this.emit(...ins); i.from = from; i.arity = n; i.head = family === 'get'; };
    for (const { reg: r, term: t, parts } of family === 'put' ? [...lines.slice(n).reverse(), ...lines.slice(0, n)] : lines) {
      if (t.type === 'var') { const once = this.facts.info.get(t).n === 1; if (family === 'get' && once) continue; const f = this.first(t), at = this.at.get(t); if (f && family === 'put' && at < 0) this.unsafe.add(t); put(t, f ? `${family}_variable` : leaving && this.careful && this.unsafe.has(t) ? 'put_unsafe_value' : `${family}_value`, at, r); continue; }
      if (t.type === 'con') { put(t, `${family}_constant`, Wam.constantOf(t), r); continue; } if (Wam.isPair(t)) put(t, `${family}_list`, reg(r)); else put(t, `${family}_structure`, Wam.functorOf(t), reg(r));
      for (const [i, u] of parts.entries()) {
        if (u.reg) put(lines.find((l) => l.reg === u.reg).term, family === 'get' ? 'unify_variable' : 'unify_value', reg(u.reg)); else if (u.type === 'con') put(u, 'unify_constant', Wam.constantOf(u));
        else if (this.facts.info.get(u).n === 1) { const p = this.code.at(-1); if (p[0] === 'unify_void') p[1]++; else put(u, 'unify_void', 1); } else put(u, this.first(u) ? 'unify_variable' : 'unify_value', this.at.get(u));
      }
    }
  }
}

/* registers for temporary variables and inner terms. A variable stays in the register in which it arrives, or gets the one in which the next goal wants it, if nothing else needs that register meanwhile; otherwise the lowest free one */
function settle(code, arity, moves = true) {
  const busy = [], use = (r, from, to) => (busy[r] ||= []).push([from, to]), free = (r, from, to) => !(busy[r] || []).some(([a, b]) => a < to && from < b), open = new Map(), life = new Map(), want = new Map(); let high = arity; for (let i = 1; i <= arity; i++) open.set(i, [-1, -1]);
  const reads = (r, k) => { if (r >= SPARE) life.get(r)[1] = k; else if (r > 0 && open.has(r)) open.get(r)[1] = k; }, writes = (r, k) => { if (r >= SPARE) life.set(r, [k, k]); else if (r > 0) { if (open.has(r)) use(r, ...open.get(r)); open.set(r, [k, k]); high = Math.max(high, r); } };
  code.forEach((ins, k) => { if (!Array.isArray(ins)) return; const kinds = OPERANDS[ins[0]]; [...kinds].forEach((q, i) => { if (q === 'r') reads(ins[i + 1], k); }); const n = ins[0] === 'builtin' ? ins[1].arity : ins[0] === 'call' || ins[0] === 'execute' ? symbols[ins[1]].arity : 0; for (let i = 1; i <= n; i++) reads(i, k); [...kinds].forEach((q, i) => { if (q === 'w') writes(ins[i + 1], k); }); if (/^(get_variable|put_value)$/.test(ins[0]) && ins[1] >= SPARE) want.set(ins[1], ins[0] === 'put_value' ? [ins[2], ...(want.get(ins[1]) || [])] : [ins[2]]); });
  for (const [r, [a, b]] of open) use(r, a, b); const now = new Map();
  for (const [v, [a, b]] of [...[...life].filter(([v]) => want.has(v)), ...[...life].filter(([v]) => !want.has(v))]) { const to = Math.max(b, a + .5); let r = moves ? (want.get(v) || []).find((x) => free(x, a, b)) : undefined; if (r === undefined) for (r = moves ? 1 : high + 1; !free(r, a, to); r++); use(r, a, to); now.set(v, r); }
  const out = []; for (const ins of code) { if (!Array.isArray(ins)) { out.push(ins); continue; } const kinds = OPERANDS[ins[0]]; for (let i = 1; i < ins.length; i++) if ('rw'.includes(kinds[i - 1]) && now.has(ins[i])) ins[i] = now.get(ins[i]); if (/^(get_variable|put_value)$/.test(ins[0]) && ins[1] === ins[2]) continue; out.push(ins); }
  return out;
}

function finish(code) {                      // marks become numbers of instructions; and which permanent variables are still needed, for every call and every alternative
  const at = new Map(), out = []; for (const x of code) if (Array.isArray(x)) out.push(x); else at.set(x, out.length); for (const ins of out) [...OPERANDS[ins[0]]].forEach((q, i) => { if (q === 'l') ins[i + 1] = at.get(ins[i + 1]); });
  const need = Array.from({ length: out.length + 1 }, () => new Set()); for (let k = out.length - 1; k >= 0; k--) { const [op, ...v] = out[k], kinds = OPERANDS[op], s = ['proceed', 'execute', 'fail', 'jump'].includes(op) ? new Set() : new Set(need[k + 1]); if (op === 'jump' || op === 'try_me_else') for (const y of need[v[0]]) s.add(y); if (op === 'call' || op === 'trust_me') out[k].live = [...need[k + 1]].sort((a, b) => a - b); [...kinds].forEach((q, i) => { if (q === 'w' && v[i] < 0) s.delete(-v[i]); }); [...kinds].forEach((q, i) => { if (q === 'r' && v[i] < 0) s.add(-v[i]); }); need[k] = s; }
  return out;
}

function compile(clause, opts) {             // { code, size: n of the frame or -1, names: of Y1, Y2, …, permanent }
  const w = new Writer(clause, opts), { permanent, frame } = w.facts; return { code: w.code, size: frame ? permanent.length : -1, names: permanent.map((v) => v.name), permanent, uses: w.facts.info, head: w.head, body: w.body };
}

/* ------------------------------------------------------------------ printing code */
const text = new Areas({ heap: 4096, stack: 1 }), constantText = (c) => { text.top = 0; return Control.write(text.read(c)); };
const functorText = (f) => { const { name, arity } = symbols[typeof f === 'number' ? valueOf(f) : 0]; return `${name === '.' ? "'.'" : name}/${arity}`; };
const predText = (p) => { const { name, arity } = typeof p === 'number' ? symbols[p] : p; return `${name}/${arity}`; };
const place = (v, arity) => v < 0 ? `Y${-v}` : `${v <= arity ? 'A' : 'X'}${v}`;
function showInstruction(ins, arity = 0) {   // arity: of the clause's head. The last operand of get_… and put_… is an argument of the head or of the goal
  const [op, ...v] = ins, kinds = OPERANDS[op], last = /^(get|put)_/.test(op) && !/^get_(level|choice)$/.test(op) ? v.length - 1 : -1;
  const s = v.map((x, i) => { const q = kinds[i]; return q === 'c' ? constantText(x) : q === 'f' ? functorText(x) : q === 'p' || q === 'b' ? predText(x) : q === 'n' || q === 'l' ? String(x) : place(x, i === last ? Math.max(ins.arity || 0, ins.head ? arity : 0) : arity); }); return s.length ? `${op} ${s.join(', ')}` : op;
}
// the program as rows: { at, text, ins, pred, clause (its number, 0 for the choice), start: the first row of a predicate, first: of a clause, note }
function rows(program, { own = false } = {}) {   // own: the machine's own predicates too
  const out = []; let pred = null, n = -1;
  program.code.forEach((ins, at) => { const o = program.owner[at]; if (o && (o.pred.own && !own || o.pred.name === '$query' && own !== 'query')) return; const r = { at, ins, text: showInstruction(ins, o ? o.pred.arity : 0), pred: o && o.pred, clause: o ? o.n : 0, start: !!o && o.pred !== pred, first: !!o && (o.pred !== pred || o.n !== n) }; if (o) { pred = o.pred; n = o.n; } out.push(r); }); return out;
}
const comment = (ins) => ins.from ? Control.write(ins.from) : '';
function listing(program, { comments = false, stop = false, only } = {}) {
  const rs = rows(program).filter((r) => (stop || r.at > 0) && (!only || r.pred && only.includes(`${r.pred.name}/${r.pred.arity}`))), w = Math.max(...rs.map((r) => r.text.length)) + 3, d = String(Math.max(...rs.map((r) => r.at))).length;
  return rs.map((r) => (r.start ? `${r === rs[0] ? '' : '\n'}${r.pred.name}/${r.pred.arity}\n` : '') + `  ${String(r.at).padStart(d)}  ${comments && comment(r.ins) ? r.text.padEnd(w) + '% ' + comment(r.ins) : r.text}`).join('\n');
}
// the code of one clause, with numbers from 0; for listings of a single clause
function clauseListing(clause, { numbers = true, comments = false, ...opts } = {}) {
  const c = typeof clause === 'string' ? load(clause).clauses[0] : clause, { code } = compile(c, opts), n = argsOf(c.head).length, t = code.map((i) => showInstruction(i, n)), w = Math.max(...t.map((x) => x.length)) + 3; return code.map((ins, k) => (numbers ? `${String(k).padStart(2)}  ` : '') + (comments && comment(ins) ? t[k].padEnd(w) + '% ' + comment(ins) : t[k])).join('\n');
}

/* ------------------------------------------------------------------ programs and queries as text, by the system of Chapter 5 */
const conjuncts = (t) => { t = deref(t); return keyOf(t) === ',/2' ? [t.args[0], ...conjuncts(t.args[1])] : [t]; };
function load(source, query, opts = {}) {    // -> { system, clauses, machine, vars }; a mistake is a Ball with message and line
  const system = new Prolog.System({ Machine }); system.load(source); const out = { system, clauses: system.program, vars: [] }; if (query === undefined) return out;
  const q = system.read(String(query).replace(/^\s*\?-/, '')), goal = Prolog.asBody(q.term, system.home); out.vars = q.vars; out.goals = conjuncts(goal); out.machine = new Machine(system.program, out.goals, { system, ...opts }); return out;
}
const answerOf = (r) => Prolog.answerText(Prolog.bindings(r.vars, r.machine.values(r.vars)), r.system.ops);
function solve(source, query, { answers = 20, ...opts } = {}) {        // { answers: [text], end: 'finished' | 'more' | 'error' | 'stopped', error, machine }
  const r = load(source, query, { limit: 2e6, ...opts }), out = { answers: [], end: 'more', machine: r.machine, system: r.system };
  try { while (out.answers.length < answers) { if (!r.machine.next()) { out.end = 'finished'; break; } out.answers.push(answerOf(r)); } } catch (e) { if (e instanceof Ball) { out.end = 'error'; out.error = Control.write(e.term); } else if (e instanceof Stopped || e instanceof RangeError) { out.end = 'stopped'; out.error = e.message; } else throw e; } return out;
}
// the largest number of words of the stack in use, for a run up to its first answer
function space(source, query, opts = {}) { const r = load(source, query, { limit: 5e6, ...opts }), ok = r.machine.next(), m = r.machine; return { ok, stack: m.peakStack - m.mem.base, heap: m.mem.peak, trail: m.mem.trail.length, steps: m.steps, calls: m.calls, choices: m.saved }; }

/* ------------------------------------------------------------------ what is on the stack: every frame that can still be reached, by address */
// how: 'open' for an environment whose body is being run, 'kept' for one that only a choice point refers to
function framesOf(m) {
  const c = m.mem.cells, all = new Map(), env = (e, how, by) => { for (; e; e = c[e]) { if (all.has(e)) return; all.set(e, { kind: 'env', at: e, how, by, n: c[e + 2], size: 3 + c[e + 2] }); } };
  env(m.e, 'open', 0); for (let b = m.b; b; b = c[b]) { all.set(b, { kind: 'choice', at: b, next: c[b + 1], n: c[b + 6], size: 7 + c[b + 6] }); env(c[b + 2], 'kept', b); } return [...all.values()].sort((a, b) => a.at - b.at);
}
const WORDS = { env: ['E', 'CP', 'n'], choice: ['B', 'next', 'E', 'CP', 'trail', 'heap', 'n'] };

/* ------------------------------------------------------------------ a recorded run, for steppers, timelines and printed traces */
const plural = (n, w) => `${n === 0 ? 'no' : n} ${w}${n === 1 ? '' : 's'}`;
function record(source, query, { answers = 9, max = 400, heap = 100, stack = 400, skip = true, own = false, ...opts } = {}) {
  const r = load(source, query, { heap, stack, ...opts }), m = r.machine, { mem, program } = m, frames = [], found = [], owner = new Map(), filled = new Set(); mem.names = new Map([...m.vars].map(([v, a]) => [a, v.name])); let valid = new Set(m.query.arity ? m.x.keys() : []), waiting = false;
  const rn = (v, i) => { const o = program.owner[i]; return place(v, o ? o.pred.arity : 0); }, say = (c) => mem.say(c), at = (a) => a === 0 ? 'nowhere' : a, show = (c) => { const t = mem.deref(c); return tagOf(t) === REF ? `an unbound variable, ${say(t)}` : Control.write(mem.read(t)); };
  const snap = (text, extra = {}) => { const words = new Map(), fs = framesOf(m); for (const f of fs) for (let i = 0; i < f.size; i++) words.set(f.at + i, mem.cells[f.at + i]); const o = program.owner[m.p];
    frames.push({ text, p: m.p, cp: m.cp, e: m.e, b: m.b, b0: m.b0, x: m.x.slice(), valid: new Set(valid), trail: mem.trail.slice(), top: mem.top, cells: Array.from(mem.cells.subarray(0, mem.top)), names: new Map(mem.names), stack: fs.map((f) => ({ ...f, ...owner.get(f.at) })), words, blank: new Set(fs.flatMap((f) => f.kind === 'env' ? Array.from({ length: f.n }, (_, i) => f.at + 3 + i).filter((a) => !filled.has(a)) : [])), mode: m.mode, in: o && { pred: `${o.pred.name}/${o.pred.arity}`, clause: o.n }, found: found.length, ...extra }); return frames.at(-1); };
  const done = (end, extra) => ({ ...r, frames, answers: found, end, rows: rows(program, { own }), program, ...extra });
  const hide = () => { const o = program.owner[m.p]; return skip && m.p > 0 && o && o.pred.name === '$query'; }; m.started = true; while (hide() && m.calls < 2) m.step(); valid = new Set(Array.from({ length: (program.owner[m.p]?.pred.arity) || 0 }, (_, i) => i + 1));
  snap(`The query has put its arguments into the registers. CP is ${m.cp}${m.cp === 0 ? ', where the instruction `stop` waits' : ''}.`, { op: 'start' });
  while (frames.length <= max) {
    if (m.answered) { m.answered = false; if (found.length >= answers) return done('limit'); if (m.b === 0) { snap('Asked for another answer, the machine finds no choice point. There are no more answers.', { op: 'end' }); return done('finished'); } const b = m.b; m.backtrack(); valid = new Set(Array.from({ length: mem.cells[b + 6] }, (_, i) => i + 1)); snap(`Asked for another answer, the machine goes back to the newest choice point, at ${b}. It restores E, CP, the arguments, the trail and the heap, and goes on at instruction ${m.p}.`, { op: 'resume', back: b }); continue; }
    const i = m.p, ins = m.code[i], [op, a, b] = ins, was = { x: m.x.slice(), e: m.e, b: m.b, cp: m.cp, b0: m.b0, top: mem.top, trail: mem.trail.length, words: frames.at(-1).words, cells: mem.cells.slice(0, mem.top) }, here = program.owner[i];
    const step = Object.create(m); let ok = null, error = null; const back = m.backtrack, raise = m.raise; let went = false, caught = null; m.backtrack = function () { if (!caught) went = m.b; return back.call(this); }; m.raise = function (t) { caught = t; return raise.call(this, t); };
    try { ok = m.step(); } catch (e) { if (!(e instanceof Ball)) { delete m.backtrack; delete m.raise; if (e instanceof Stopped) { snap(`${e.message[0].toUpperCase()}${e.message.slice(1)}.`, { op: 'end', at: i }); return done('stopped'); } throw e; } error = e; } delete m.backtrack; delete m.raise;
    const undone = went === false && !caught, OP = OPERANDS[op]; if (undone) { if (op === 'call' || op === 'execute' || op === 'metacall') valid = new Set(Array.from({ length: program.owner[m.p].pred.arity }, (_, k) => k + 1)); else if (op === 'proceed') valid = new Set(); [...OP].forEach((q, k) => { if (q === 'w' && ins[k + 1] > 0) valid.add(ins[k + 1]); }); }
    if (undone && op === 'allocate') for (let k = 0; k < a; k++) filled.delete(m.e + 3 + k); if (undone) [...OP].forEach((q, k) => { if (q === 'w' && ins[k + 1] < 0) filled.add(m.e + 2 - ins[k + 1]); }); if (undone && op === 'allocate') owner.set(m.e, { pred: `${here.pred.name}/${here.pred.arity}`, clause: here.n, names: (here.pred.clauses.find((c) => c.n === here.n) || {}).names || [] }); if (undone && (op === 'try' || op === 'try_me_else')) owner.set(m.b, { pred: `${here.pred.name}/${here.pred.arity}`, clause: here.n });
    if (undone && mem.top > was.top && ins.from && ins.from.type === 'var') mem.names.set(was.top, ins.from.name); for (const k of mem.names.keys()) if (k >= mem.top) mem.names.delete(k);
    if (!undone) { const n = m.b || went ? 1 : 0; valid = new Set(); if (went) for (let k = 1; k <= was.words.get(went + 6); k++) valid.add(k); if (caught && !error) valid = new Set([1]); }
    const info = { op, at: i, ins }, changedRegs = [...valid].filter((k) => m.x[k] !== was.x[k] || (undone && [...OP].some((q, j) => q === 'w' && ins[j + 1] === k))), y = (v) => `${place(v, here ? here.pred.arity : 0)}${v < 0 && owner.get(was.e)?.names?.[-v - 1] ? ` (${owner.get(was.e).names[-v - 1]})` : ''}`, bound = undone ? [...Array(was.top).keys()].filter((k) => mem.cells[k] !== was.cells[k]) : [], bind = bound.length ? `: ${bound.map((k) => `cell ${k} becomes ${say(mem.cells[k])}`).join(', ')}` : ''; let t = '';
    if (error) { snap(`The error \`${Control.write(error.term)}\` finds no active catch. The run ends.`, { ...info, op: 'end' }); return done('error', { error: Control.write(error.term) }); }
    if (caught) t = `The error \`${Control.write(caught)}\` is raised. The newest active catch whose catcher fits takes it: the machine is back in the state in which this catch was called, and its recovery goal is in A1.`;
    else if (!ok) { snap(`${op === 'fail' ? 'The goal fails.' : `\`${showInstruction(ins, here ? here.pred.arity : 0)}\` fails.`} There is no choice point, so the search is over.`, { ...info, op: 'end', failed: true }); return done('finished'); }
    else if (went !== false) t = `${op === 'fail' ? 'This way ends.' : `${/^(get|unify)_/.test(op) ? 'The head does not fit' : 'The goal fails'}.`} The machine goes back to the newest choice point, at ${went}, restores what the frame holds, and goes on at instruction ${m.p}.`;
    else if (op === 'call') t = `CP becomes ${m.cp}: there this body goes on when \`${predText(a)}\` has been proved. P goes to ${m.p}.`; else if (op === 'execute') t = `P goes to ${m.p}. CP stays ${m.cp === was.cp ? m.cp : ''}: whoever is waiting goes on there when \`${predText(a)}\` has been proved.`;
    else if (op === 'proceed') t = `The clause has been proved. P becomes CP, which is ${m.p}.`; else if (op === 'stop') t = 'The query has been proved.';
    else if (op === 'allocate') t = `A new environment at ${m.e}. It keeps E (${was.e}) and CP (${was.cp}), and has room for ${plural(a, 'variable')}.`; else if (op === 'deallocate') t = `CP and E get their old values from the environment at ${was.e}. ${was.b > was.e ? `The frame stays, because the choice point at ${was.b} is newer.` : 'Its words are free now.'}`;
    else if (op === 'get_variable') t = `${y(a)} takes the content of ${place(b, here.pred.arity)}: ${show(m.load(a))}.`; else if (op === 'get_constant') t = bound.length ? `${place(b, 99)} leads to an unbound variable${bind}.` : `${place(b, 99)} leads to the same constant.`;
    else if (op === 'put_variable') t = `${y(a)} becomes a new unbound variable, and ${place(b, 99)} refers to it.`; else if (op === 'init_variable') t = `${y(a)} becomes an unbound variable, because two ways through the body need it.`; else if (op === 'put_value') t = `${place(b, 99)} gets the content of ${y(a)}: ${show(m.x[b])}.`;
    else if (op === 'put_unsafe_value') t = `${y(a)} ${mem.top > was.top ? `is still unbound, and its frame is about to go. So the variable moves to cell ${was.top} of the heap, and ${place(b, 99)} refers to it there.` : `leads to ${show(m.x[b])}, which does not depend on this frame. ${place(b, 99)} gets it.`}`;
    else if (op === 'put_constant') t = `${place(b, 99)} gets the constant.`; else if (op === 'try') t = `Several clauses fit the call, so a choice-point frame is saved at ${m.b}. The next clause would be reached through instruction ${i + 1}. The first one begins at ${m.p}.`;
    else if (op === 'retry') t = `The frame now names instruction ${i + 1} as the next one. The clause begins at ${m.p}.`; else if (op === 'trust') t = `This is the last clause, so the choice point is given up${m.b ? `. The newest is now the one at ${m.b}` : ', and there is none left'}. The clause begins at ${m.p}.`;
    else if (op === 'try_me_else') t = `A choice point for the other way, which begins at ${a}.`; else if (op === 'trust_me') t = 'The other way through the body. Its choice point is given up.'; else if (op === 'get_choice') t = `${y(a)} keeps the present value of B, ${m.mem.deref(m.load(a)) >> 3}, for the cut behind the condition.`;
    else if (op === 'get_level') t = `${y(a)} keeps the cut register, ${valueOf(m.load(a))}. Later calls will change the register.`; else if (op === 'neck_cut' || op === 'cut') t = m.b === was.b ? `B is ${m.b} already. There is nothing to remove.` : `B goes back from ${was.b} to ${m.b}. ${m.b ? 'Every choice point above it is gone.' : 'No choice point is left.'}`; else if (op === 'jump') t = `The other way is skipped. P goes to ${a}.`;
    else if (op === 'builtin') t = `The built-in goal \`${predText(a)}\` runs on the argument registers and succeeds${bind}.`; else if (op === 'metacall') t = `The goal in A1 is taken apart: its arguments go into the registers, and P goes to the code for it.`; else if (op === 'end_catch') t = m.b === was.b ? 'The goal has succeeded and left choice points, so the choice point of the catch has to stay below them.' : 'The goal has succeeded without leaving a choice point, so the choice point of the catch goes too.';
    else if (/_(structure|list)$/.test(op)) t = op.startsWith('put') ? `${place(op === 'put_list' ? a : b, Math.max(ins.arity || 0, here ? here.pred.arity : 0))} gets a new term at the top of the heap. Its arguments follow.` : m.mode === 'write' ? `The argument is unbound, so the term is built at the top of the heap: write mode.` : 'The term is there: read mode.'; else if (/^unify_/.test(op)) t = m.mode === 'read' ? `The next argument inside the term${bind || (op === 'unify_variable' ? `: ${y(a)} takes it` : '')}.` : 'The next argument is written.'; else if (op === 'get_value') t = `The two are unified by the general function${bind}.`; else t = op;
    const words = framesOf(m).flatMap((f) => Array.from({ length: f.size }, (_, k) => f.at + k)).filter((k) => mem.cells[k] !== was.words.get(k) || (undone && [...OP].some((q, j) => q === 'w' && ins[j + 1] < 0 && k === m.e + 2 - ins[j + 1]))); if (op === 'stop') found.push(answerOf(r));
    snap(t + (op === 'stop' ? ` ${found.at(-1) === 'yes' ? 'The answer is yes.' : `The answer is ${found.at(-1)}.`}` : ''), { ...info, regs: changedRegs, hits: [...bound, ...Array.from({ length: Math.max(0, mem.top - was.top) }, (_, k) => was.top + k)], fresh: words, changed: ['cp', 'e', 'b', 'b0'].filter((k) => m[k] !== was[k]), backed: went !== false ? went : 0, answer: op === 'stop' ? found.at(-1) : undefined });
  }
  return done('limit');
}

return { Areas, Machine, Program, compile, OPERANDS, BUILTIN, Library, showInstruction, listing, clauseListing, rows, load, solve, space, framesOf, WORDS, record, predText, place };
})();
globalThis.Engine = Engine;
