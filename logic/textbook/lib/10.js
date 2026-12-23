// lib/10.js: reclaiming memory (Chapter 10): the machine of lib/09.js with a garbage collector for its heap, and handles for host programs.
// A collection happens in `enter`, at a call: then everything that is still needed is in A1…An, in the frames, or held by the host.
// Lines ending in //# count, record or serve the figures; the listings leave them out.
const Reclaim = (() => {
'use strict';
const { REF, STR, LIS, CON, INT, FUN, TXT, cell, tagOf, valueOf, isAddress, symbols } = Cells;
const { con, cmp } = L, { Ball } = Control, { Stopped } = Prolog;

//@region gc-leads
function leadsTo(mem, c) {               // addresses of the cells that c leads to
  const a = valueOf(c);
  switch (tagOf(c)) {
    case REF: return [a];                            // one cell
    case LIS: return [a, a + 1];                     // a pair: item and rest
    case STR: {                                      // a block
      const { arity } = symbols[valueOf(mem.cells[a])];
      return Array.from({ length: arity + 1 }, (_, i) => a + i);
    }
    case TXT: return packed(mem, a);                                                                         //#
    case Cells.ATT: return [a, a + 1];       // Chapter 11: the variable and its chain of attributes            //#
    default: return [];                              // CON, INT, FUN: no address
  }
}
//@end
// packed text (§6.11): from the cell of its first character to the cell behind the end mark
function packed(mem, p) { let a = p >> 2, k = p & 3; const first = a; while (valueOf(mem.cells[a]) >> 8 * k & 255) if (k === 2) { a++; k = 0; } else k++; return Array.from({ length: a + 2 - first }, (_, i) => first + i); }

//@region gc-moved
function moved(c, to, base) {            // the cell c with its address corrected
  if (tagOf(c) === TXT) return cell(TXT, 4 * to[valueOf(c) >> 2] + (valueOf(c) & 3));                        //#
  if (!isAddress(c) || valueOf(c) >= base) return c;     // it leads elsewhere
  return cell(tagOf(c), to[valueOf(c)]);
}
//@end

/* ------------------------------------------------------------------ the machine */
const HOW = ['slide', 'copy', 'segments', 'top', 'none'];
class Machine extends Index.Machine {
  constructor(clauses, goals, opts = {}) {
    super(clauses, goals, opts); const { mem } = this, { stress = false, first = Math.min(1 << 14, mem.base >> 1), grow = 2, collect = 'slide' } = opts;
    if (!HOW.includes(collect)) throw new Error(`collect is one of ${HOW.join(', ')}`);
    this.how = collect; this.first = stress ? 0 : first; this.grow = stress ? 0 : grow; this.marked = new Uint8Array(mem.cells.length); this.joined = new Uint8Array(mem.base);
    this.collections = []; this.count = 0; this.looked = 0; this.reclaimed = 0; this.resets = 0; this.watch = opts.watch || null; this.log = null; this.via = null; this.curve = opts.curve ? [{ top: mem.top, kind: 'call' }] : null;
    this.limit = collect === 'none' || opts.at ? Infinity : this.first;
    if (collect === 'copy') { mem.fuel = 20000; mem.deref = function (c) { for (let k = 0; k < 10000; k++) { if (tagOf(c) !== REF) return c; const next = this.cells[valueOf(c)]; if (next === c || next === undefined) return c; c = next; } throw new Stopped('references lead round in a circle: cells were lost'); }; }          // this one loses cells on purpose (Section 10.8), and then anything can happen
  }
  makeProgram(opts) { const p = super.makeProgram(opts); if (opts.host) install(p, opts.host); return p; }

  //@region gc-enter
  enter(predicate) {                     // every call passes here (§8.2)
    if (this.curve && this.curve.length < 40000) this.curve.push({ top: this.mem.top, kind: 'call' });       //#
    if (this.opts.at === this.calls && this.marked) { this.called = predicate; this.collect(predicate.arity); } //#
    this.called = predicate;                                                                                 //#
    if (this.mem.top >= this.limit) this.collect(predicate.arity);
    return super.enter(predicate);
  }

  collect(arity) {                       // the registers in use are A1 to A(arity)
    const done = this.begun(arity, this.called);                                                               //#
    this.marked.fill(0);
    this.mark(arity);
    if (this.how === 'segments') this.bySegment(arity); else if (this.how !== 'slide') this.copying(arity); else //#
    this.slide(arity);
    this.limit = Math.max(this.first, this.grow * this.mem.top);
    done();                                                                                                  //#
  }
  //@end
  begun(arity, predicate) {                  // what happens around a collection: counters, records, erased clauses
    const { mem } = this, had = mem.top, trail = mem.trail.length, looked = this.looked, seen = this.watch && before(this, arity, predicate); this.joined.fill(0); this.log = seen ? [] : null;
    return () => {
      if (this.opts.at) this.limit = Infinity; const roof = mem.base - (mem.base >> 3); if (this.limit > roof && this.grow && this.limit < Infinity) this.limit = Math.max(roof, mem.top + (mem.base >> 5));      // the heap has a fixed size: collect in time, but not at every call
      this.x.length = arity + 1; this.reclaimed += had - mem.top; this.count++; if (this.program.erased.length) this.sweep(); if (this.opts.poison) poison(this, had); if (this.curve) this.curve.push({ top: mem.top, kind: 'collection' });
      const r = { call: this.calls, had, left: mem.top, trailHad: trail, trailLeft: mem.trail.length, looked: this.looked - looked, written: mem.written }; if (this.collections.length < 10000) this.collections.push(r); if (seen) { const log = this.log; this.log = null; this.watch(after(this, arity, seen, log, r)); }
    };
  }

  //@region gc-need
  need(c) {                              // mark everything that c leads to
    const { mem, marked } = this, work = leadsTo(mem, c);
    this.found(null, c, work); if (this.passes(c)) return;                                                   //#
    while (work.length) {
      const a = work.pop();
      if (marked[a]) continue;                       // we have been here
      marked[a] = 1;
      this.found(a, mem.cells[a], leadsTo(mem, mem.cells[a])); if (this.passes(mem.cells[a])) continue;      //#
      work.push(...leadsTo(mem, mem.cells[a]));
    }
  }
  //@end
  passes(c) { return this.opts.pairs === 'first' && tagOf(c) === LIS && valueOf(c) < this.mem.base && this.marked[valueOf(c)]; }      // the mistake of Section 10.3, for a figure: a pair counts as done when its first cell is marked
  found(a, c, list) { if (a !== null) this.looked++; if (tagOf(c) !== REF) for (let i = 1; i < list.length; i++) this.joined[list[i]] = 1; if (this.log) this.log.push({ a, c, to: list.slice(), via: this.via }); }       // joined: this cell belongs to the same block or pair as the cell before it; the copying collectors need that

  //@region gc-now
  needNow(arity, seen) {                 // what the present computation needs
    for (let i = 1; i <= arity; i++) {
      this.via = { kind: 'A', i };                                                                           //#
      this.need(this.x[i]);
    }
    for (const a of this.vars.values()) {
      this.via = { kind: 'query', at: a };                                                                   //#
      this.need(cell(REF, a));           // the query's variables
    }
    for (const h of this.held.values()) { this.via = { kind: 'handle' }; this.need(h.cell); }                //#
    this.chain(this.cp, this.e, seen);
  }
  //@end

  //@region gc-chain
  chain(cp, e, seen) {                   // the bodies that wait, from cp and e on
    const c = this.mem.cells;
    while (e !== 0) {
      for (const i of this.liveAt(cp)) this.needWord(e + 2 + i);       // Yi
      if (seen.has(e)) return;           // the bodies behind it are done
      seen.add(e);
      cp = c[e + 1];
      e = c[e];
    }
  }

  liveAt(cp) {                           // the variables needed after a call
    if (this.opts.live === false) return numbers(this.sizeAt(cp));                                           //#
    return this.code[cp - 1].live ?? [];
  }

  needWord(a) {                          // the word of the stack at address a
    this.via = { kind: 'word', at: a };                                                                      //#
    this.need(cell(REF, a));
  }
  //@end
  sizeAt(cp) { const o = this.program.owner[cp]; return o?.clause ? Math.max(0, o.clause.size) : 0; }
  allocate(n) { super.allocate(n); if (this.opts.live === false) for (let i = 1; i <= n; i++) this.mem.cells[this.e + 2 + i] = cell(INT, 0); return true; }          // without the lists of the compiler, every Yi must hold a true cell from the beginning

  //@region gc-later
  needLater(b, seen) {                   // what it needs when it goes back to b
    const c = this.mem.cells;
    for (let i = 1; i <= c[b + 6]; i++) this.needWord(b + 6 + i);                    // Ai
    if (this.elsePart(b, seen)) return;                                                                      //#
    this.chain(c[b + 3], c[b + 2], seen);
  }
  //@end
  // a choice point inside a body (§8.7) goes on at `trust_me`, in the environment of this body if it has one. For the choice point of a catch, both variables are needed
  elsePart(b, seen) {
    const c = this.mem.cells, next = c[b + 1], ins = this.code[next], e = c[b + 2]; if (ins[0] !== 'trust_me') return false; const { clause } = this.program.owner[next], isCatch = next === this.program.catcher; if (!isCatch && clause.size < 0) return false;
    for (const i of isCatch ? [1, 2] : this.opts.live === false ? numbers(c[e + 2]) : ins.live) this.needWord(e + 2 + i); seen.add(e); this.chain(c[e + 1], c[e], seen); return true;
  }

  //@region gc-mark
  mark(arity) {                          // find every cell that is still needed
    const c = this.mem.cells, { trail } = this.mem, seen = new Set(), parts = [];
    this.needNow(arity, seen);
    for (let b = this.b; b !== 0; b = c[b]) {        // the newest first
      const part = trail.splice(c[b + 4]);           // the entries made since b
      parts.unshift([b, this.early(b, part)]);
      this.needLater(b, seen);
    }
    trail.length = 0;                    // entries older than every choice point
    for (const [b, part] of parts) {
      c[b + 4] = trail.length;
      trail.push(...part);
    }
  }
  //@end

  //@region gc-early
  early(b, part) {                       // the entries of this part that must stay
    const { cells: c, base } = this.mem;
    return part.filter((a) => {
      const older = a < base ? a < c[b + 5] : a < b;
      if (!older) return false;                      // its cell will be given up
      if (this.opts.early === false) return true;                                                            //#
      if (this.marked[a]) return true;               // somebody needs the value
      c[a] = cell(REF, a);                           // nobody does: unbind it now
      this.resets++; if (this.log) this.log.push({ reset: a, b });                                           //#
      return false;
    });
  }
  //@end

  //@region gc-slide
  slide(arity) {
    const { mem, marked } = this, c = mem.cells, to = new Int32Array(mem.top + 1);
    for (let a = 0; a < mem.top; a++)
      to[a + 1] = to[a] + marked[a];     // to[a]: so many cells below a are kept
    this.redirect(arity, (w) => moved(w, to, mem.base));
    this.heapMarks(to);                  // see Section 10.6
    for (let a = 0; a < mem.top; a++)
      if (marked[a]) c[to[a]] = moved(c[a], to, mem.base);
    this.looked += 2 * mem.top; this.to = to;                                                                //#
    mem.top = to[mem.top];
  }
  //@end

  //@region gc-redirect
  redirect(arity, move) {                // whatever leads into the heap from outside
    const { cells: c, base, trail } = this.mem, at = (a) => valueOf(move(cell(REF, a)));
    for (let i = 1; i <= arity; i++) this.x[i] = move(this.x[i]);
    for (const [v, a] of this.vars) this.vars.set(v, at(a));
    for (const h of this.held.values()) h.cell = move(h.cell);
    for (let a = base; a < this.room(0); a++) if (this.marked[a]) c[a] = move(c[a]);
    trail.forEach((a, i) => { trail[i] = at(a); });
    if (this.mem.names) this.mem.names = new Map([...this.mem.names].filter(([a]) => this.marked[a]).map(([a, n]) => [at(a), n])); //#
  }
  //@end

  //@region gc-marks
  heapMarks(to) {                        // the addresses in the choice points
    const c = this.mem.cells;
    for (let b = this.b; b !== 0; b = c[b]) c[b + 5] = to[c[b + 5]];
    this.newest(this.b);                 // mem.old is the mark of the newest one
  }
  //@end

  //@region gc-copy
  copying(arity) {
    const { mem, marked, joined } = this, c = mem.cells, old = c.slice(0, mem.top);
    let top = 0;
    const carry = (w) => {               // w itself, after copying what it leads to
      if (!isAddress(w) || valueOf(w) >= mem.base) return w;
      let a = valueOf(w);
      if (marked[a] === 1) {                         // not copied yet
        while (joined[a]) a--;                       // to the start of the piece
        do {
          c[top] = old[a];
          marked[a] = 2;
          old[a] = top++;                            // where it is now
        } while (joined[++a]);
      }
      return cell(tagOf(w), old[valueOf(w)]);
    };
    const to = this.guess();             // new heap marks, for lack of better ones                          //#
    this.redirect(arity, carry);
    for (let a = 0; a < top; a++) c[a] = carry(c[a]);
    this.looked += top; this.to = old; this.heapMarks(to || new Int32Array(mem.top + 1).fill(top));              //#
    mem.top = top;
  }
  //@end
  guess() { if (this.how === 'top') return null; const { marked, mem } = this, to = new Int32Array(mem.top + 1); for (let a = 0; a < mem.top; a++) to[a + 1] = to[a] + marked[a]; return to; }        // 'copy': the numbers that would be right if the order had been kept; 'top': nothing is given back by going back

  bySegment(arity) {                         // copying again, but every heap segment gets an area of its own; the areas lie in the old order
    const { mem, marked, joined } = this, c = mem.cells, old = c.slice(0, mem.top), to = this.guess(), marks = []; for (let b = this.b; b !== 0; b = c[b]) marks.unshift(c[b + 5]); const from = [0, ...marks], next = from.map((h) => to[h]), found = [];
    const area = (a) => { let k = from.length - 1; while (from[k] > a) k--; return k; };
    const carry = (w) => { if (!isAddress(w) || valueOf(w) >= mem.base) return w; let a = valueOf(w); if (marked[a] === 1) { while (joined[a]) a--; const k = area(a); do { c[next[k]] = old[a]; found.push(next[k]); marked[a] = 2; old[a] = next[k]++; } while (joined[++a]); } return cell(tagOf(w), old[valueOf(w)]); };
    this.redirect(arity, carry); for (const a of found) c[a] = carry(c[a]); this.looked += found.length; this.to = old; const top = found.length; this.heapMarks(to); mem.top = top;
  }

  /* ---------------- handles: terms that the host program holds */
  get held() { return this.handleTable ??= new Map(); }         // the constructor of Chapter 8 makes the first call before this class can set a field
  //@region gc-hold
  hold(c) {                              // the host wants to keep the term of cell c
    const h = new Handle(this, this.mem.global(c));
    this.held.set(h.number, h);
    return h;
  }

  save(next, n) {                        // a choice point: remember the last handle
    const ok = super.save(next, n);
    (this.lastAt ??= [])[this.b] = this.numbered ?? 0;
    return ok;
  }

  backtrack() {                          // handles made since then are void
    const last = this.lastAt?.[this.b];
    for (const n of this.held.keys()) if (n > last) this.release(n);
    return super.backtrack();
  }

  release(n) { this.held.get(n).cell = null; this.held.delete(n); }
  //@end
}
const numbers = (n) => Array.from({ length: n }, (_, i) => i + 1);

class Handle {                               // `cell` is up to date after every collection, and null when the term is gone
  constructor(machine, c) { this.machine = machine; this.cell = c; this.number = machine.numbered = (machine.numbered ?? 0) + 1; }
  get valid() { return this.cell !== null; }
  read() { if (!this.valid) throw new Error('this handle is void: the machine has gone back beyond the point where it was made, or it was released'); return this.machine.mem.read(this.cell); }
  text() { return Control.write(this.read()); }
  release() { if (this.valid) this.machine.release(this.number); }
}

/* predicates that the host program defines: { 'name/arity': (machine, cells) => true or false }. The cells are good until the function returns; machine.hold keeps one for longer */
function install(program, host) {
  for (const [key, f] of Object.entries(host)) { const i = key.lastIndexOf('/'), name = key.slice(0, i), arity = +key.slice(i + 1), pred = program.entry(name, arity); if (pred.entry === undefined) program.write(pred, [['builtin', { name, arity, run: (m) => f(m, m.x.slice(1, arity + 1)) !== false }], ['proceed']]); }
}

/* a test: whatever the collector has given up is overwritten, so a mistake shows at once */
function poison(m, had) {
  const { mem, program } = m, c = mem.cells, junk = cell(FUN, 0); for (let a = mem.top; a < had; a++) c[a] = junk;
  for (const f of Engine.framesOf(m)) for (let i = 0; i < f.n; i++) { const a = f.at + (f.kind === 'env' ? 3 : 7) + i; if (!m.marked[a]) c[a] = junk; }
}

/* ------------------------------------------------------------------ records of a collection, for figures, puzzles and the playground */
const callable = (m, pred, arity) => { const seen = new Map(), args = numbers(arity).map((i) => m.mem.read(m.x[i], seen)); return args.length ? cmp(pred.name, ...args) : con(pred.name); };
const write = (t) => Control.write(t).replace(/\b_\d+/g, '_');
function framesWith(m) {                     // the frames of framesOf, each with its words, and the predicate and the names of the variables of a body
  const c = m.mem.cells, { program } = m, bodies = new Map(), of = (a) => program.owner[a], walk = (cp, e) => { for (; e; cp = c[e + 1], e = c[e]) if (!bodies.has(e)) bodies.set(e, of(cp)); };
  walk(m.cp, m.e); for (let b = m.b; b; b = c[b]) { const own = m.code[c[b + 1]][0] === 'trust_me' && c[b + 2]; if (own && !bodies.has(own) && (of(c[b + 1]).clause?.size ?? 0) >= 0) { bodies.set(own, of(c[b + 1])); walk(c[own + 1], c[own]); } else walk(c[b + 3], c[b + 2]); }
  return Engine.framesOf(m).map((f) => { const o = f.kind === 'env' ? bodies.get(f.at) : of(f.next); return { ...f, words: Array.from(c.subarray(f.at, f.at + f.size)), pred: o ? `${o.pred.name}/${o.pred.arity}` : '', clause: o?.clause?.n, names: f.kind === 'env' ? (o?.clause?.names || []).slice(0, f.n) : numbers(f.n).map((i) => `A${i}`) }; });
}
const picture = (m, arity) => ({ regs: m.x.slice(0, arity + 1), cells: Array.from(m.mem.cells.subarray(0, m.mem.top)), top: m.mem.top, trail: m.mem.trail.slice(), frames: framesWith(m), marks: (() => { const c = m.mem.cells, out = []; for (let b = m.b; b; b = c[b]) out.unshift({ b, mark: c[b + 5], trail: c[b + 4] }); return out; })(), names: new Map(m.mem.names || []), vars: [...m.vars].map(([v, a]) => [v.name, a]), old: m.mem.old });
const before = (m, arity, pred) => ({ call: m.calls, goal: pred ? write(callable(m, pred, arity)) : '', pred: pred ? `${pred.name}/${pred.arity}` : '', arity, ...picture(m, arity) });
// log: [{ a: address or null for a root, c: the cell, to: where it leads, via: { kind: 'A' | 'query' | 'word' | 'handle', i, at } } or { reset: address, b }] in the order of the marking
function after(m, arity, seen, log, counts) {
  const marked = m.marked, to = m.how === 'slide' ? Array.from(m.to.subarray(0, seen.top + 1)) : Array.from({ length: seen.top }, (_, a) => marked[a] ? m.to[a] : -1);
  const mended = () => { try { const args = numbers(arity).map((i) => m.mem.read(m.x[i])); return args.some((t) => L.hasCycle(t)) ? '(a cyclic term)' : write(callable(m, { name: seen.pred.slice(0, seen.pred.lastIndexOf('/')) }, arity)); } catch { return '(not a term any more)'; } };
  return { ...seen, ...counts, log, goalAfter: mended(), needed: Array.from(marked.subarray(0, seen.top), (x) => x > 0), wordNeeded: (a) => log.some((q) => q.a === a), roots: log.filter((q) => q.a === null), resets: log.filter((q) => q.reset !== undefined).map((q) => q.reset), to, after: picture(m, arity) };
}

/* ------------------------------------------------------------------ the example programs of the chapter: { p: program, q: query, at: an interesting call } */
const REVERSE = 'append([], L, L).\nappend([H|T], L, [H|R]) :- append(T, L, R).\nreverse([], []).\nreverse([H|T], R) :- reverse(T, S), append(S, [H], R).\n';
const JOBS = REVERSE + 'job :- reverse([a, b, c, d, e], _).\n', DIGITS = '0123456789'.split('').map((d) => `digit(${d}).`).join(' ') + '\n';
const NUMBERS = 'numbers(0, []) :- !.\nnumbers(N, [N|T]) :- M is N - 1, numbers(M, T).\nsum([], S, S).\nsum([X|Xs], A, S) :- B is A + X, sum(Xs, B, S).\n';
const PROGRAMS = {
  row: { p: JOBS + 'row(0) :- !.\nrow(N) :- job, M is N - 1, row(M).', q: 'row(1000)' },
  thousand: { p: JOBS + DIGITS + 'thousand :- digit(_), digit(_), digit(_), job, fail.\nthousand.', q: 'thousand' },
  reverse: { p: REVERSE, q: `reverse([${Array.from({ length: 20 }, (_, i) => i + 1).join(', ')}], R)` },
  rev: { p: 'rev([], A, A).\nrev([X|Xs], A, R) :- rev(Xs, [X|A], R).', q: 'rev([1, 2, 3, 4], [], R)', at: 4 },
  greet: { p: 'party(L) :- L = [X, bob], greet(X, L).\ngreet(_, _).', q: 'party(L)', at: 2 },
  report: { p: NUMBERS + 'report(N, D) :- numbers(N, L), sum(L, 0, S), half(S, H), double(H, D).\nhalf(S, H) :- H is S // 2.\ndouble(H, D) :- D is H * 2.', q: 'report(3, D)', at: 10 },
  trip: { p: 'trip(T) :- D is 2 + 1, towns(L), member(T, L), N is D - 1, book(plan(T, N)).\nbook(plan(T, _)) :- warm(T).\ntowns([oslo, rome, paris]).\nwarm(paris).\nmember(X, [X|_]).\nmember(X, [_|T]) :- member(X, T).', q: 'trip(T)', at: 4 },
  stock: { p: NUMBERS + 'stock(R) :- supply(L), sum(L, 0, S), double(S, R).\nsupply(L) :- numbers(3, L).\nsupply([]).\ndouble(S, R) :- R is S * 2.', q: 'stock(R)', at: 11 },
  keep: { p: JOBS + NUMBERS + 'row(0) :- !.\nrow(N) :- job, M is N - 1, row(M).\nkeep(K, N, S) :- numbers(K, L), row(N), sum(L, 0, S).', q: 'keep(100, 1000, S)' },
};

/* ------------------------------------------------------------------ programs and queries as text */
const load = (source, query, opts = {}) => Index.load(source, query, { Machine, ...opts });
const solve = (source, query, opts = {}) => { const r = Index.solve(source, query, { Machine, ...opts }); return { ...r, collections: r.machine.collections }; };        // { answers, end, error, machine, collections: [{ call, had, left: cells in use before and after, trailHad, trailLeft, looked, written: cells written so far }] }
// one run in numbers: peak and written in cells of the heap, looked: cells that the collector has looked at
function measure(source, query, { answers = 1, ...opts } = {}) {
  const r = solve(source, query, { answers, limit: 2e7, ...opts }), m = r.machine; return { answers: r.answers, end: r.end, error: r.error, peak: m.mem.peak, top: m.mem.top, written: m.mem.written, count: m.count, looked: m.looked, reclaimed: m.reclaimed, resets: m.resets, stack: m.peakStack - m.mem.base, trail: m.mem.trail.length, calls: m.calls, steps: m.steps, collections: m.collections, curve: m.curve };
}
// the state at call number `at` of a run (the first goal of the query is call 1), and what a collection there does with it
function stateAt(source, query, at, { heap = 100, stack = 400, answers = 1, ...opts } = {}) {
  let out = null; const r = load(source, query, { heap, stack, at, watch: (s) => { out ||= s; }, ...opts }), m = r.machine; m.mem.names = new Map([...m.vars].map(([v, a]) => [a, v.name])); let k = 0; try { while (!out && k < answers && m.next()) k++; } catch (e) { if (!(e instanceof Ball) && !(e instanceof Stopped)) throw e; } if (!out) throw new Error(`the run has only ${m.calls} calls`); return out;
}
// every call of a run: [{ call, goal }], to find the number for stateAt
function calls(source, query, { answers = 1, max = 400, ...opts } = {}) {
  const out = [], Listing = class extends Machine { enter(p) { if (out.length < max && this.calls) out.push({ call: this.calls, goal: write(callable(this, p, p.arity)), own: !!p.own, top: this.mem.top }); return super.enter(p); } }, r = load(source, query, { collect: 'none', limit: 1e6, ...opts, Machine: Listing }); let k = 0; try { while (k < answers && r.machine.next()) k++; } catch (e) { if (!(e instanceof Ball) && !(e instanceof Stopped)) throw e; } return out;
}
// numbers of symbols (§6.4) that live cells, code, clauses and handles still use: what a collector of atoms would have to keep
function symbolsNeeded(m) { const held = m.program.symbolsHeld(), c = m.mem.cells; m.marked.fill(0); m.joined.fill(0); m.mark(0); for (let a = 0; a < c.length; a++) if (m.marked[a] && (tagOf(c[a]) === CON || tagOf(c[a]) === FUN)) held.add(valueOf(c[a])); for (const h of m.held.values()) if (tagOf(h.cell) === CON) held.add(valueOf(h.cell)); return held; }

return { Machine, Handle, leadsTo, moved, HOW, PROGRAMS, load, solve, measure, stateAt, calls, symbolsNeeded };
})();
globalThis.Reclaim = Reclaim;
