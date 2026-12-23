// lib/11.js: goals that wait, and constraints (Chapter 11). The machine of lib/09.js with one new hook: when a variable
// that carries something is bound, goals run before the next goal begins. freeze, dif and finite domains are a library in Prolog.
// See lib/11.md. Lines ending in //# count or serve the figures; the listings leave them out.
const Attend = (() => {
'use strict';
const { REF, STR, ATT, CON, INT, FUN, NIL, cell, tagOf, valueOf, symbols, intern } = Cells;
const { con, cmp, mkvar, keyOf, deref } = L, { fresh } = Wam;
const { Ball, typeError, instantiationError } = Control, { Stopped } = Prolog, { OPERANDS } = Engine;

/* ------------------------------------------------------------------ the memory: variables that carry something */
class Memory extends Engine.Areas {
  constructor(sizes) { super(sizes); this.woken = []; this.changes = 0; }
  static adopt(mem) { Object.setPrototypeOf(mem, Memory.prototype); mem.woken = []; mem.changes = 0; return mem; }      // the machine of Chapter 8 makes its memory itself

  //@region att-deref
  deref(c) {                             // as in §6.5, but a variable has one of two tags
    while (tagOf(c) === REF || tagOf(c) === ATT) {
      const next = this.cells[valueOf(c)];
      if (next === c) return cell(REF, valueOf(c));  // unbound; its cell says what kind
      c = next;
    }
    return c;
  }
  //@end

  //@region att-bind
  bind(variable, c) {                    // variable: REF a, as before
    const a = valueOf(variable);
    if (!this.carries(a)) return super.bind(variable, c);
    this.change(a, c);
    this.woken.push(a);                  // the hook: goals will run because of this
  }

  carries(a) { return tagOf(this.cells[a]) === ATT; }

  change(a, c) {                         // write into a cell that has a value already
    if (this.isOld(a)) this.trail.push(this.cells[a], ~a);     // the value, then the place
    this.changes++;                                                                                          //#
    this.cells[a] = c;
  }

  undo(length, top) {
    while (this.trail.length > length) {
      const a = this.trail.pop();
      if (a >= 0) this.cells[a] = cell(REF, a);      // a plain variable, unbound again
      else this.cells[~a] = this.trail.pop();        // the old value
    }
    this.top = top;
    this.woken.length = 0;
    if (this.names) this.forget();                                                                           //#
  }
  //@end

  //@region att-join
  join(x, y) {                           // two unbound variables
    const p = this.carries(valueOf(x)), q = this.carries(valueOf(y));
    if (p === q) super.join(x, y);       // the younger refers to the older
    else if (p) this.bind(y, x);         // the plain one refers to the other
    else this.bind(x, y);
  }
  //@end

  //@region att-put
  attribute(v, name) {                   // the address of an attribute's value, or 0
    const a = valueOf(this.deref(v));
    if (!this.carries(a)) return 0;
    let c = this.cells[a + 1];           // the chain: att(Name, Value, Rest), … or []
    while (c !== NIL && this.cells[valueOf(c) + 1] !== name) c = this.cells[valueOf(c) + 3];
    return c === NIL ? 0 : valueOf(c) + 2;
  }

  putAttribute(v, name, value) {
    v = this.deref(v);
    const at = this.attribute(v, name), had = this.carries(valueOf(v));
    if (at) return this.change(at, value);           // replace the value
    const rest = had ? this.cells[valueOf(v) + 1] : NIL;
    const c = this.block('att', [name, value, rest]);
    if (had) return this.change(valueOf(v) + 1, c);  // one more attribute
    const a = this.reserve(2);                       // the first one: a new variable
    this.cells[a] = cell(ATT, a);
    this.cells[a + 1] = c;
    this.bind(v, cell(REF, a));
  }
  //@end
}

/* ------------------------------------------------------------------ the machine: goals between two instructions */
const HEAD = new Set(['allocate', 'get_level', ...Object.keys(OPERANDS).filter((op) => /^(get_(variable|value|constant|structure|list)|unify_.*)$/.test(op))]);

class Machine extends Index.Machine {
  constructor(clauses, goals, opts) { super(clauses, goals, opts); this.nodes = 0; this.woke = 0; }
  makeProgram(opts) { Memory.adopt(this.mem); const d = opts.system?.database; return d && d.from === opts.system.program && d.program.kind === (opts.index ?? 'any') && d.program instanceof Program ? d.program : new Program(opts); }

  //@region att-wake
  step() {
    const waiting = this.mem.woken.length > 0;
    if (waiting && !HEAD.has(this.code[this.p][0])) return this.wake();
    return super.step();                 // as in §8.4
  }

  wake() {                               // a call that no clause contains
    const kept = this.needed(this.p), goals = this.wokenGoals();
    this.allocate(2 + kept.length);
    this.store(-1, cell(INT, this.p));               // where the clause was interrupted
    this.store(-2, cell(INT, this.b0));
    kept.forEach((r, i) => this.store(-3 - i, this.x[r]));
    this.x[1] = goals;
    this.cp = this.program.resume;                   // the address of the instruction resume
    return this.enter(this.program.find('attend:run_all', 1));
  }

  resume() {                             // the goals have been proved
    this.p = valueOf(this.load(-1));
    this.b0 = valueOf(this.load(-2));
    this.needed(this.p).forEach((r, i) => { this.x[r] = this.load(-3 - i); });
    return this.deallocate();            // E and CP as before the interruption
  }
  //@end

  //@region att-goals
  wokenGoals() {                         // one goal Name(Value, New) for each attribute
    const { mem } = this, c = mem.cells, goals = [];
    for (const a of mem.woken.splice(0))
      for (let q = c[a + 1]; q !== NIL; q = c[valueOf(q) + 3]) {
        const [name, value] = [c[valueOf(q) + 1], c[valueOf(q) + 2]];
        goals.push(mem.block(this.hook(name), [value, cell(REF, a)]));
      }
    return this.listOf(goals);
  }
  //@end
  hook(name) { this.woke++; const s = symbols[valueOf(name)].name; return KEYS.has(`${s}/2`) ? `attend:${s}` : s; }
  listOf(cells) { const { mem } = this; let list = NIL; for (const c of cells.reverse()) { const b = mem.reserve(2); mem.cells[b] = c; mem.cells[b + 1] = list; list = cell(Cells.LIS, b); } return list; }

  needed(p) {                                // the registers that the code from instruction p on still reads
    const first = this.code[p]; if (first.needs) return first.needs; const out = new Set(), written = new Set(), read = (r) => { if (r > 0 && !written.has(r)) out.add(r); };
    for (;; p++) {
      const [op, ...v] = this.code[p], kinds = OPERANDS[op]; [...kinds].forEach((k, i) => { if (k === 'r') read(v[i]); }); const n = op === 'builtin' || op === 'call' || op === 'execute' ? v[0].arity : op === 'metacall' ? v[0] : 0; for (let i = 1; i <= n; i++) read(i);
      [...kinds].forEach((k, i) => { if (k === 'w' && v[i] > 0) written.add(v[i]); }); if (['call', 'execute', 'proceed', 'fail', 'stop', 'metacall', 'resume', 'body_goal', 'run_goal', 'select', 'switch', 'read', 'again', 'again_clause', 'try', 'retry', 'trust', 'erased'].includes(op)) break; if (op === 'jump') p = v[0] - 1;
    }
    return first.needs = [...out].sort((a, b) => a - b);
  }
  holders() {                                // an interrupted clause is running too (Chapter 9 asks before it frees code)
    const h = super.holders(), c = this.mem.cells, { program } = this, seen = new Set(), chain = (cp, e) => { for (; e && !seen.has(e); cp = c[e + 1], e = c[e]) { seen.add(e); if (cp === program.resume) h.running.add(program.clauseAt(valueOf(c[e + 3]))); } };
    chain(this.cp, this.e); for (let b = this.b; b; b = c[b]) chain(c[b + 3], c[b + 2]); return h;
  }
}
OPERANDS.resume = '';

/* ------------------------------------------------------------------ the library, in Prolog */
const OPS = [[700, 'xfx', 'in'], [700, 'xfx', 'ins'], [450, 'xfx', '..'], [700, 'xfx', '#='], [700, 'xfx', '#\\='], [700, 'xfx', '#<'], [700, 'xfx', '#=<'], [700, 'xfx', '#>'], [700, 'xfx', '#>=']];
const SOURCE = {
  wake: String.raw`
run_all([]).
run_all([G | Gs]) :- call(G), run_all(Gs).
`,
  freeze: String.raw`
freeze(X, G) :- nonvar(X), !, call(G).
freeze(X, G) :- get_attr(X, frozen, H), !, put_attr(X, frozen, (H, G)).
freeze(X, G) :- put_attr(X, frozen, G).

frozen(G, V) :- freeze(V, G).
`,
  dif: String.raw`
dif(X, Y) :- unifiable(X, Y, E), !,
    E = [V = T | _], watch(V, X, Y), watch(T, X, Y).
dif(_, _).

watch(V, _, _) :- nonvar(V), !.
watch(V, X, Y) :- get_attr(V, differ, L), !, put_attr(V, differ, [X - Y | L]).
watch(V, X, Y) :- put_attr(V, differ, [X - Y]).

differ([], _).
differ([X - Y | L], V) :- dif(X, Y), differ(L, V).
`,
  domains: String.raw`
domain(X, dom([X-X], [], [])) :- integer(X), !.
domain(X, A) :- get_attr(X, fd, A), !.
domain(X, dom([L-H], [], [])) :- var(X), widest(L, H).

widest(-10000, 10000).

common([], _, []) :- !.
common(_, [], []) :- !.
common([A-B | R], [C-D | S], E) :-
    ( A < C -> L = C ; L = A ),
    ( B < D -> H = B ; H = D ),
    ( L =< H -> E = [L-H | T] ; E = T ),
    ( B < D -> common(R, [C-D | S], T) ; common([A-B | R], S, T) ).
`,
  keep: String.raw`
keep(X, D, Q0, Q) :-                     % X has a value in D
    domain(X, dom(D0, Ps, Vs)), common(D0, D, D1),
    (  D1 == D0 -> Q = Q0                % nothing has changed
    ;  D1 = [V-V] ->                     % one value is left
       put_attr(X, fd, dom(D1, [], [])), X = V,
       add(Ps, Q0, Q1), add(Vs, Q1, Q)
    ;  D1 = [_ | _],                     % fails if no value is left
       put_attr(X, fd, dom(D1, Ps, Vs)), add(Ps, Q0, Q)
    ).
`,
  run: String.raw`
run([]).
run([P | Q0]) :- revise(P, Q0, Q), run(Q).

revise(less(X, C, Y), Q, Q) :- X == Y, !, C =< 0.
revise(less(X, C, Y), Q0, Q) :-          % X + C =< Y
    bounds(X, A, _), bounds(Y, _, D), widest(Min, Max),
    H is D - C, keep(X, [Min-H], Q0, Q1),
    L is A + C, keep(Y, [L-Max], Q1, Q).
revise(sum(X, Y, Z), Q0, Q) :-           % X + Y =:= Z
    bounds(X, A, B), bounds(Y, C, D),
    L is A + C, H is B + D, keep(Z, [L-H], Q0, Q1),
    bounds(Z, E, F),
    L1 is E - D, H1 is F - C, keep(X, [L1-H1], Q1, Q2),
    L2 is E - B, H2 is F - A, keep(Y, [L2-H2], Q2, Q).
revise(unequal(X, C, Y), Q0, Q) :-       % X + C =\= Y
    (  integer(X) -> V is X + C, without(Y, V, Q0, Q)
    ;  integer(Y) -> V is Y - C, without(X, V, Q0, Q)
    ;  X == Y -> C =\= 0, Q = Q0
    ;  Q = Q0
    ).
`,
  rest: String.raw`
without(X, V, Q0, Q) :-
    widest(L, H), A is V - 1, B is V + 1, keep(X, [L-A, B-H], Q0, Q).

bounds(X, L, H) :- domain(X, dom(D, _, _)), D = [L-M | R], last(R, M, H).
last([], H, H).
last([_-M | R], _, H) :- last(R, M, H).

add(Ps, Q0, Q) :- absent(Ps, Q0, New), append(Q0, New, Q).
absent([], _, []).
absent([P | Ps], Q, New) :-
    ( queued(P, Q) -> New = T ; New = [P | T] ), absent(Ps, Q, T).
queued(P, [R | _]) :- P == R, !.
queued(P, [_ | Q]) :- queued(P, Q).
append([], L, L).
append([X | A], L, [X | B]) :- append(A, L, B).

fd(dom(D, Ps, Vs), V) :- integer(V), !,        % X has got a value
    common(D, [V-V], [_]), append(Ps, Vs, Q), run(Q).
fd(dom(D, Ps, Vs), Y) :- var(Y),               % X and Y are one variable now
    domain(Y, dom(E, Rs, Ws)), append(Rs, Ps, As), append(Ws, Vs, Bs),
    put_attr(Y, fd, dom(E, As, Bs)),
    append(As, Bs, Q0), keep(Y, D, Q0, Q), run(Q).
`,
  post: String.raw`
post(P, Xs) :- hang(Xs, P), run([P]).    % P is the only one in the queue

hang([], _).                             % P goes to the end of the list of every variable
hang([X | Xs], P) :-
    (  var(X) -> domain(X, dom(D, Ps, Vs)), place(P, Ps, Vs, Qs, Ws),
       put_attr(X, fd, dom(D, Qs, Ws))
    ;  true ), hang(Xs, P).
place(P, Ps, Vs, Ps, Ws) :- P = unequal(_, _, _), !, append(Vs, [P], Ws).
place(P, Ps, Vs, Qs, Vs) :- append(Ps, [P], Qs).

X in R :- ranges(R, D), keep(X, D, [], Q), run(Q).
[] ins _.
[X | Xs] ins R :- X in R, Xs ins R.
ranges(R, _) :- var(R), !, throw(error(instantiation_error, _)).
ranges(A \/ B, D) :- !, ranges(A, E), ranges(B, F), append(E, F, D).
ranges(L .. H, [L-H]) :- !, L =< H.
ranges(V, [V-V]) :- integer(V).

E #< F :- split(E, X, A), split(F, Y, B), C is A - B + 1, post(less(X, C, Y), [X, Y]).
E #=< F :- split(E, X, A), split(F, Y, B), C is A - B, post(less(X, C, Y), [X, Y]).
E #> F :- F #< E.
E #>= F :- F #=< E.
E #= F :- compound(E), !, value(F, X), equal(E, X).
E #= F :- equal(F, E).
E #\= F :- split(F, Y, C), value(E, X), post(unequal(Y, C, X), [Y, X]).
split(F, Y, C) :- nonvar(F), F = Y + C, integer(C), !.
split(F, Y, C) :- nonvar(F), F = Y - B, integer(B), !, C is -B.
split(F, Y, 0) :- value(F, Y).

value(E, V) :- var(E), !, V = E.
value(E, V) :- integer(E), !, V = E.
value(E, V) :- equal(E, V).
equal(E, X) :- var(E), !, X = E.
equal(E, X) :- integer(E), !, X = E.
equal(E + F, Z) :- !, value(E, X), value(F, Y), post(sum(X, Y, Z), [X, Y, Z]).
equal(E - F, Z) :- !, value(E, X), value(F, Y), post(sum(Z, Y, X), [Z, Y, X]).
equal(E, _) :- throw(error(type_error(linear_expression, E), _)).

all_different([]).
all_different([X | Xs]) :- all_apart(Xs, X), all_different(Xs).
all_apart([], _).
all_apart([Y | Ys], X) :- X #\= Y, all_apart(Ys, X).
`,
  label: String.raw`
label(Xs) :- label(first, Xs).

label(Order, Xs) :-
    open(Xs, Ys),
    (  Ys = [] -> true
    ;  choose(Order, Ys, X), domain(X, dom(D, _, _)),
       member_of(V, D), node, X = V,     % the search: one value after the other
       label(Order, Ys)
    ).

open([], []).
open([X | Xs], Ys) :- ( var(X) -> Ys = [X | Zs] ; Ys = Zs ), open(Xs, Zs).

choose(first, [X | _], X).
choose(fewest, [X | Xs], Y) :- size(X, N), fewest(Xs, X, N, Y).
fewest([], X, _, X).
fewest([Z | Zs], X, N, Y) :-
    size(Z, M), ( M < N -> fewest(Zs, Z, M, Y) ; fewest(Zs, X, N, Y) ).
size(X, N) :- domain(X, dom(D, _, _)), count(D, 0, N).
count([], N, N).
count([L-H | D], M, N) :- K is M + H - L + 1, count(D, K, N).

member_of(V, [L-H | D]) :- ( D == [] -> between(L, H, V) ; member2(V, L, H, D) ).
member2(V, L, H, _) :- between(L, H, V).
member2(V, _, _, D) :- member_of(V, D).
between(L, H, V) :- ( L =:= H -> V = L ; up(L, H, V) ).
up(L, _, L).
up(L, H, V) :- M is L + 1, between(M, H, V).
`,
};
const EXPORTS = new Set(['freeze/2', 'dif/2', 'in/2', 'ins/2', '#</2', '#=</2', '#>/2', '#>=/2', '#=/2', '#\\=/2', 'all_different/1', 'label/1', 'label/2', 'put_attr/3', 'get_attr/3', 'unifiable/3', 'node/0']);

const NATIVE = {}, native = (key, run) => { const i = key.lastIndexOf('/'); NATIVE[key] = [['builtin', { name: key.slice(0, i), arity: +key.slice(i + 1), run }], ['proceed']]; };
const variable = (m, c) => { c = m.mem.deref(c); if (tagOf(c) !== REF) throw Control.isoError(cmp('uninstantiation_error', m.mem.read(c))); return c; };
const nameCell = (m, c) => { c = m.mem.deref(c); if (tagOf(c) === REF) throw instantiationError(); if (tagOf(c) !== CON) throw typeError('atom', m.mem.read(c)); return c; };
native('put_attr/3', (m) => { m.mem.putAttribute(variable(m, m.x[1]), nameCell(m, m.x[2]), m.mem.global(m.x[3])); return true; });
native('get_attr/3', (m) => { if (tagOf(m.mem.deref(m.x[1])) !== REF) return false; const at = m.mem.attribute(m.x[1], nameCell(m, m.x[2])); return at > 0 && m.mem.unify(m.x[3], m.mem.cells[at]); });
native('node/0', (m) => { m.nodes++; return true; });
//@region att-unifiable
function unifiable(mem, x, y) {          // the bindings that would make x and y equal
  const { old, guard } = mem, start = mem.trail.length, found = [];
  mem.old = mem.guard = Infinity;                    // note every binding
  const ok = mem.unify(mem.global(x), mem.global(y));
  while (mem.trail.length > start) {                 // take them back, one by one
    const a = mem.trail.at(-1), place = a < 0 ? ~a : a;
    found.unshift([place, mem.cells[place]]);
    mem.undo(mem.trail.length - (a < 0 ? 2 : 1), mem.top);
  }
  Object.assign(mem, { old, guard });
  return ok ? found : null;
}
//@end
native('unifiable/3', (m) => { const { mem } = m, x = mem.global(m.x[1]), y = mem.global(m.x[2]), found = unifiable(mem, x, y); return found !== null && mem.unify(m.x[3], m.listOf(found.map(([a, c]) => mem.block('=', [cell(REF, a), c])))); });

const LIB = new Map(), KEYS = new Set(Object.keys(NATIVE));
const conjuncts = (t) => { t = deref(t); return keyOf(t) === ',/2' ? [t.args[0], ...conjuncts(t.args[1])] : [t]; };
const libOps = new Prolog.Operators(); for (const o of OPS) libOps.add(...o);
{ // the library is a module of its own: its predicates are called attend:Name, so a program can define a watch/3 or an add/3 of its own
  const all = []; for (const text of Object.values(SOURCE)) { const r = new Prolog.Reader(text, { ops: libOps, flags: Prolog.FLAGS }); for (let c; (c = r.clause());) { const [head, body] = keyOf(c.term) === ':-/2' ? c.term.args : [c.term, null]; KEYS.add(keyOf(deref(head))); all.push({ head: deref(head), body }); } }
  const local = (t) => { t = deref(t); const name = t.name ?? t.value, k = keyOf(t); return KEYS.has(k) ? (t.args ? cmp(`attend:${name}`, ...t.args) : con(`attend:${name}`)) : [',/2', ';/2', '->/2', '\\+/1'].includes(k) ? cmp(t.name, ...t.args.map(goal)) : t; }, goal = (t) => deref(t).type === 'var' ? t : local(t);
  for (const { head, body } of all) { const key = keyOf(head); if (!LIB.has(key)) LIB.set(key, []); LIB.get(key).push({ head: local(head), body: body ? conjuncts(goal(body)) : [] }); }
}

class Program extends Index.Program {
  constructor(opts) { super(opts); this.resume = this.put(['resume']); }
  find(name, arity) {
    const key = `${name}/${arity}`; if (this.table.has(intern(name, arity))) return super.find(name, arity);
    if (EXPORTS.has(key)) { const pred = this.entry(name, arity); pred.own = true; pred.entry = this.find(`attend:${name}`, arity).entry; return pred; }
    if (name.startsWith('attend:')) { const k = key.slice(7), pred = this.entry(name, arity); pred.own = true; if (NATIVE[k]) this.write(pred, NATIVE[k]); else if (LIB.has(k)) { for (const c of LIB.get(k)) pred.clauses.push(Engine.compile(c)); this.link(pred); } return pred; }
    return super.find(name, arity);
  }
}

/* ------------------------------------------------------------------ programs and queries as text */
const prepare = (system) => { for (const name of ['dynamic', 'discontiguous']) system.ops.add(1150, 'fx', name); for (const o of OPS) system.ops.add(...o); };
function load(source, query, opts = {}) {    // -> { system, clauses, goals, machine, vars }; a mistake is a Ball with message and line
  const { Machine: M = Machine, ...rest } = opts, system = new Prolog.System({ Machine: M, limit: opts.limit ?? 2e6, prepare }); system.load(source); const out = { system, clauses: system.program, vars: [] }; if (query === undefined) return out;
  const q = system.read(String(query).replace(/^\s*\?-/, '')), goal = Prolog.asBody(q.term, system.home); out.vars = q.vars; out.goals = conjuncts(goal); out.machine = new M(system.program, out.goals, { system, ...rest }); return out;
}

/* ------------------------------------------------------------------ what is left at an answer: the attributes that can be reached from the query, as goals */
const items = (t) => { const out = []; for (t = deref(t); keyOf(t) === './2'; t = deref(t.args[1])) out.push(deref(t.args[0])); return out; };
const num = (t) => deref(t).value, isNum = (t) => typeof deref(t).value === 'number', plain = (t) => { t = deref(t); return t.type === 'cmp' ? cmp(t.name.replace(/^attend:/, ''), ...t.args.map(plain)) : t.type === 'con' && typeof t.value === 'string' ? con(t.value.replace(/^attend:/, '')) : t; };
const rangesOf = (t) => items(t).map((r) => r.args.map(num)), LOW = -10000, HIGH = 10000;                                           // [[low, high], …]; widest/2 of the library
const valuesOf = (rs) => rs.flatMap(([a, b]) => Array.from({ length: b - a + 1 }, (_, i) => a + i));
const rangeTerm = (rs) => rs.map(([a, b]) => a === b ? con(a) : cmp('..', con(a), con(b))).reduce((x, y) => cmp('\\/', x, y));
const plus = (y, c) => c === 0 ? y : cmp(c < 0 ? '-' : '+', y, con(Math.abs(c)));
const goalOf = (p) => { const [a, b, c] = p.args; return p.name === 'less' ? cmp(num(b) === 1 ? '#<' : '#=<', num(b) > 1 ? plus(a, num(b)) : a, num(b) < 0 ? plus(c, -num(b)) : c) : p.name === 'unequal' ? cmp('#\\=', c, plus(a, num(b))) : cmp('#=', cmp('+', a, b), c); };          // a propagator as the goal that posts it

class Left {                                 // reads attributes of a machine that has stopped at an answer
  constructor(m) { this.m = m; this.at = new Map(); this.kept = new Map(); }                      // at: address -> variable object
  value(v) { const { m } = this; return m.vars.has(v) ? m.mem.read(cell(REF, m.vars.get(v)), this.at) : v; }
  chain(a, bound = false) { const { mem } = this.m, out = []; if (!bound && !mem.carries(a)) return out; for (let q = mem.cells[a + 1]; q !== NIL; q = mem.cells[valueOf(q) + 3]) out.push([symbols[valueOf(mem.cells[valueOf(q) + 1])].name, mem.read(mem.cells[valueOf(q) + 2], this.at)]); return out; }
  all() { const out = [], seen = new Set(); for (let more = true; more;) { more = false; for (const [a, v] of [...this.at]) if (!seen.has(a)) { seen.add(a); more = true; const chain = this.chain(a); if (chain.length) out.push([v, chain]); } } return out; }      // reading an attribute may show more variables
  goals() {                                  // each goal once, in the order in which the variables were met
    const out = [], texts = new Set(), key = (t) => { t = deref(t); return t.type === 'var' ? `_${t.id}` : t.type === 'cmp' ? `${t.name}(${t.args.map(key)})` : String(t.value); }, add = (t, k = key(t)) => { if (!texts.has(k)) { texts.add(k); out.push(t); } };
    const list = this.all(), dom = new Map(list.flatMap(([v, ch]) => ch.filter(([n]) => n === 'fd').map(([, t]) => [v, rangesOf(t.args[0])]))), of = (t) => { t = deref(t); return isNum(t) ? [[t.value, t.value]] : dom.get(t) || [[LOW, HIGH]]; };
    for (const [v, ch] of list) for (const [n, t] of ch) if (n === 'fd') { const r = dom.get(v); if (r[0][0] > LOW || r.at(-1)[1] < HIGH) add(cmp('in', v, rangeTerm(r))); }
    for (const [v, ch] of list) for (const [n, t] of ch) {
      if (n === 'frozen') out.push(cmp('freeze', v, split(t).map(plain).reduceRight((b, a) => cmp(',', a, b))));
      else if (n === 'differ') { for (const p of items(t)) if (couldMeet(...p.args)) add(cmp('dif', ...p.args)); }
      else if (n === 'fd') { for (const p of [...items(t.args[1]), ...items(t.args[2])]) if (!settled(p, of)) add(goalOf(p)); }
      else add(cmp('put_attr', v, con(n), t));
    } return out;
  }
}
const split = (t) => { t = deref(t); return keyOf(t) === ',/2' ? [...split(t.args[0]), ...split(t.args[1])] : [t]; };
const couldMeet = (x, y) => { const trail = [], ok = L.unify(x, y, trail, {}); L.undo(trail, 0); return ok; };
const settled = (p, of) => {                 // can the constraint not fail any more, whatever values are left?
  const [x, y, z] = p.args; if (p.name === 'less') return of(x).at(-1)[1] + num(y) <= of(z)[0][0];
  if (p.name === 'unequal') { if (isNum(x) || isNum(z)) return true; const c = num(y); return !of(x).some(([a, b]) => of(z).some(([d, e]) => a + c <= e && d <= b + c)); } return p.args.every(isNum);
};
function answerOf(r) {                       // the bindings, and then the goals that are left
  const left = new Left(r.machine), values = r.vars.map((v) => left.value(v)), goals = left.goals(), all = Prolog.bindings([...r.vars, ...goals.map(() => ({ name: '' }))], [...values, ...goals]), name = Prolog.naming(), w = new Prolog.Writer({ ops: r.system.ops, name });
  return all.map(([n, t]) => n ? `${n} = ${w.operand(t, 699)}` : w.operand(t, 999)).join(', ') || 'yes';
}
function domainsOf(r) { const left = new Left(r.machine), values = r.vars.map((v) => deref(left.value(v))); return Object.fromEntries(r.vars.map((v, i) => { const t = values[i], fd = t.type === 'var' && left.chain(t.id).find(([n]) => n === 'fd'); return [v.name, isNum(t) ? [[t.value, t.value]] : fd ? rangesOf(fd[1].args[0]) : null]; })); }          // r: from load, at an answer; the ranges of every variable of the query
function solve(source, query, { answers = 20, ...opts } = {}) {        // { answers: [text], end, error, machine, system }
  const r = load(source, query, { limit: 5e6, ...opts }), out = { answers: [], end: 'more', machine: r.machine, system: r.system };
  try { while (out.answers.length < answers) { if (!r.machine.next()) { out.end = 'finished'; break; } out.answers.push(answerOf(r)); } } catch (e) { if (e instanceof Ball) { out.end = 'error'; out.error = Control.write(e.term); } else if (e instanceof Stopped || e instanceof RangeError) { out.end = 'stopped'; out.error = e.message; } else throw e; } return out;
}

/* ------------------------------------------------------------------ goals and domains as text, with the names of the query's variables */
const spaced = (t, up = 999) => {            // X + Y #= Z, 1 =\= B: constraints and tests with spaces round the operator
  t = deref(t); if (t.type === 'var') return t.name; const k = keyOf(t); if (k === 'in/2') return `${spaced(t.args[0])} in ${rangeText(t.args[1])}`;
  if (/^(#=|#\\=|#<|#=<|=\\=|=:=|<|>|=<|>=|=|==|\\==|is|-|\+)\/2$/.test(k)) return `${spaced(t.args[0])} ${t.name} ${spaced(t.args[1])}`; if (k === './2') return Control.write(t, up).replace(/,(?=\S)/g, ', '); if (k === '\\+/1') return `\\+ ${spaced(t.args[0])}`;
  return t.type === 'cmp' ? `${t.name}(${t.args.map((x) => spaced(x)).join(', ')})` : Control.write(t);
}, rangeText = (t) => { t = deref(t); return keyOf(t) === '\\/2' || keyOf(t) === '\\//2' ? `${rangeText(t.args[0])} \\/ ${rangeText(t.args[1])}` : keyOf(t) === '../2' ? `${num(t.args[0])}..${num(t.args[1])}` : spaced(t); };
const showRanges = (rs) => rs.map(([a, b]) => a === b ? `${a}` : `${a}..${b}`).join(' \\/ ') || 'empty';

class Watched extends Machine {              // reports what happens to waiting goals: calls, bindings that wake, steps of the queue, values tried
  constructor(clauses, goals, opts) { super(clauses, goals, opts); this.log = []; this.most = opts.events ?? 400; this.places = new Map(); this.fresh = new Map(); }
  note(e) { if (this.log.length >= this.most) throw new Stopped(`the recording stops after ${this.most} steps`); this.log.push(e); }
  look() {                                   // every variable of the query: its value, or its domain and the goals that wait for it
    const left = new Left(this), out = [], names = new Map(); for (const v of this.vars.keys()) { const t = deref(left.value(v)); if (t.type === 'var' && !names.has(t)) { names.set(t, v.name); t.name = v.name; this.places.set(t.id, v.name); } }
    for (const v of this.vars.keys()) { const t = deref(left.value(v)), q = { name: v.name, value: null, alias: null, domain: null, waits: [], on: [] }; if (t.type !== 'var') q.value = t; else { if (t.name !== v.name) q.alias = t.name; for (const [n, a] of left.chain(t.id)) if (n === 'frozen') q.waits.push(...split(a)); else if (n === 'differ') q.waits.push(...items(a).map((p) => cmp('dif', ...p.args))); else if (n === 'fd') { q.domain = rangesOf(a.args[0]); q.on = [...items(a.args[1]), ...items(a.args[2])]; } } out.push(q); }
    for (const [v] of left.all()) if (!names.has(v)) v.name = this.auxiliary(v.id); for (const q of out) { q.waits = q.waits.map((g) => spaced(plain(g))); q.on = q.on.map((g) => spaced(goalOf(g))); if (q.value) { q.integer = isNum(q.value) ? num(q.value) : null; q.value = spaced(q.value); } } return out;
  }
  auxiliary(a) { if (!this.places.has(a)) this.places.set(a, `V${this.fresh.size + 1}`), this.fresh.set(a, 1); return this.places.get(a); }
  term(c) { const at = new Map(), t = this.mem.read(this.mem.global(c), at); for (const [a, v] of at) v.name = this.auxiliary(a); return t; }
  constraint(c) { return spaced(goalOf(deref(this.term(c)))); }
  enter(pred) {
    const { name, own } = pred, x = this.x; if (name === 'attend:revise' || name === 'attend:post') { const vars = this.look(); this.note({ type: name.slice(7), what: this.constraint(x[1]), queue: name === 'attend:revise' ? this.queue(x[2]) : [], vars }); }
    else if (name === 'attend:node') { this.note({ type: 'node', vars: this.look() }); } else if (!own && name !== '$query') { const vars = this.look(); this.note({ type: 'call', goal: spaced(pred.arity ? cmp(name, ...Array.from({ length: pred.arity }, (_, i) => this.term(x[i + 1]))) : con(name)), vars }); } return super.enter(pred);
  }
  queue(c) { const out = []; for (c = this.mem.deref(c); Cells.isList(c); c = this.mem.deref(this.mem.rest(c))) out.push(this.constraint(this.mem.first(c))); return out; }
  wake() {
    const bound = this.mem.woken.map((a) => ({ name: this.places.get(a) ?? this.auxiliary(a), a })), vars = this.look(), left = new Left(this); left.at = new Map(); const goals = bound.flatMap(({ a, name }) => left.chain(a, true).flatMap(([n, t]) => { return n === 'frozen' ? split(t).map((g) => [name, g]) : n === 'differ' ? items(t).map((p) => [name, cmp('dif', ...p.args)]) : n === 'fd' ? [] : [[name, cmp(n, t, con('_'))]]; }));
    for (const [a, v] of left.at) v.name = this.auxiliary(a); const domains = bound.filter(({ a }) => left.chain(a, true).some(([n]) => n === 'fd')).map((b) => b.name); this.note({ type: 'wake', at: this.program.owner[this.p]?.pred.name ?? '', by: bound.map((b) => b.name), goals: goals.map(([by, g]) => ({ by, text: spaced(plain(g)) })), domains, vars }); return super.wake();
  }
  resume() { const ok = super.resume(); this.note({ type: 'resume', vars: this.look() }); return ok; }
  backtrack() {                               // choice points inside the library are not reported, but the one between the values of a domain is
    const ok = super.backtrack(), o = ok && this.program.owner[this.p]; if (ok && o && o.pred.own && !/^attend:(member2|up)$/.test(o.pred.name)) return ok; if (!this.quiet || !ok) this.note({ type: ok ? 'back' : 'end', vars: ok ? this.look() : [] }); return ok;
  }
}
// { log: events, answers: [text], end, error }. An event has a type (call, wake, resume, post, revise, node, back, answer, end) and `vars`, the state at that moment
function watch(source, query, { answers = 1, events = 400, ...opts } = {}) {
  const r = load(source, query, { limit: 3e5, Machine: Watched, events, ...opts }), m = r.machine, out = { ...r, log: m.log, answers: [], end: 'more', vars: r.vars.map((v) => v.name) };
  try { while (out.answers.length < answers) { m.quiet = m.answered; if (!m.next()) { out.end = 'finished'; break; } out.answers.push(answerOf(r)); m.note({ type: 'answer', text: out.answers.at(-1), vars: m.look() }); } } catch (e) { if (e instanceof Ball) { out.end = 'error'; out.error = Control.write(e.term); } else if (e instanceof Stopped || e instanceof RangeError) { out.end = 'stopped'; out.error = e.message; } else throw e; } return out;
}

// The same at the level of instructions: every instruction of the program's own clauses, every interruption and every return; the library's instructions are run and left out.
// Frame: { type: step | interrupt | resume | answer | end, at, ins, x: [[register, text]], frames: the environments that `wake` has made, goals, vars, failed }
function interrupts(source, query, { max = 80, answers = 1 } = {}) {
  const r = load(source, query, { limit: 1e5, heap: 4096, stack: 2048, Machine: Watched, events: 1e4 }), m = r.machine, { mem, program } = m, out = []; let found = 0; m.started = true;
  const text = (c) => tagOf(mem.deref(c)) === REF ? spaced(m.term(c)) : spaced(m.term(c)), frames = () => { const c = mem.cells, list = []; for (let cp = m.cp, e = m.e; e; cp = c[e + 1], e = c[e]) if (cp === program.resume) list.push({ e: c[e], cp: c[e + 1], p: valueOf(c[e + 3]), b0: valueOf(c[e + 4]), kept: m.needed(valueOf(c[e + 3])).map((k, i) => [k, text(c[e + 5 + i])]) }); return list; };
  const snap = (type, extra = {}) => { const vars = m.look(); out.push({ type, at: m.p, ins: m.code[m.p], x: ['step', 'interrupt'].includes(type) ? m.needed(m.p).map((k) => [k, text(m.x[k])]) : [], frames: frames(), b: m.b, b0: m.b0, vars, ...extra }); };
  try { while (out.length < max) {
    if (m.answered) { m.answered = false; found++; snap('answer', { text: answerOf(r) }); if (found >= answers) break; m.quiet = true; if (!m.backtrack()) { snap('end'); break; } m.quiet = false; continue; }
    const op = m.code[m.p][0], o = program.owner[m.p], own = !o || o.pred.own || o.pred.name === '$query', stopped = mem.woken.length > 0 && !HEAD.has(op); if (stopped) { m.look(); const n = m.log.length, before = out.length; snap('interrupt'); m.step(); out[before].goals = m.log[n]?.goals || []; continue; }
    if (op === 'resume') snap('resume'); else if (!own) snap('step'); const b = m.b, p = m.p; if (!m.step()) { snap('end'); break; } if (!own && m.log.at(-1)?.type === 'back' && op !== 'try' && m.code[p][0] === op && m.failedAt !== m.log.length) { m.failedAt = m.log.length; out.at(-1).failed = true; }
  } } catch (e) { if (!(e instanceof Ball || e instanceof Stopped)) throw e; snap('end', { error: e instanceof Ball ? Control.write(e.term) : e.message }); }
  return { ...r, steps: out, rows: Engine.rows(program) };
}

/* ------------------------------------------------------------------ propagation by the definition: which values have a partner? For the exercises by hand, and to test the library */
const TESTS = { '#<': (x, y) => x < y, '#=<': (x, y) => x <= y, '#>': (x, y) => x > y, '#>=': (x, y) => x >= y, '#=': (x, y) => x === y, '#\\=': (x, y) => x !== y };
function constraint(text) {                  // 'X + Y #= Z' -> { text, vars, holds(values) }; values: name -> number
  const ops = new Prolog.Operators(); for (const o of OPS) ops.add(...o); const t = deref(Prolog.parse(text, { ops, flags: Prolog.FLAGS })); if (!t.args || !TESTS[t.name]) throw new Error(`${text} is not a constraint`);
  const names = new Map(), at = (t) => { t = deref(t); if (t.type === 'var') { names.set(t.name, 1); return (v) => v[t.name]; } if (t.type === 'con') return () => t.value; const [a, b] = t.args.map(at); return t.name === '+' ? (v) => a(v) + b(v) : (v) => a(v) - b(v); }, [a, b] = t.args.map(at), f = TESTS[t.name]; return { text, vars: [...names.keys()], holds: (v) => f(a(v), b(v)) };
}
//@region att-partner
function partner(c, domains, name, value) {      // the other variables' values that go with it
  const others = c.vars.filter((v) => v !== name);
  const search = (i, chosen) => {
    if (i === others.length) return c.holds(chosen) ? chosen : null;
    for (const v of domains[others[i]]) {
      const found = search(i + 1, { ...chosen, [others[i]]: v });
      if (found) return found;
    }
    return null;
  };
  return search(0, { [name]: value });
}
//@end
function fixpoint(cs, domains, { ends = false } = {}) {      // every value has a partner; with `ends`: only the smallest and the largest value, partners anywhere between the others' ends
  const d = Object.fromEntries(Object.entries(domains).map(([k, v]) => [k, [...v]])), full = (v) => v.length ? Array.from({ length: v.at(-1) - v[0] + 1 }, (_, i) => v[0] + i) : [];
  for (let again = true; again;) { again = false; for (const c of cs) for (const x of c.vars) { const view = ends ? Object.fromEntries(Object.entries(d).map(([k, v]) => [k, full(v)])) : d, ok = (v) => partner(c, view, x, v), n = d[x].length; if (!ends) d[x] = d[x].filter(ok); else { while (d[x].length && !ok(d[x][0])) d[x].shift(); while (d[x].length && !ok(d[x].at(-1))) d[x].pop(); } if (d[x].length !== n) again = true; } } return d;
}

/* ------------------------------------------------------------------ rules over a store of constraints (Section 11.11): a small interpreter, apart from the machine */
const ruleOps = new Prolog.Operators(); for (const o of [[1190, 'xfx', '@'], [1180, 'xfx', '<=>'], [1180, 'xfx', '==>'], [1100, 'xfx', '\\'], [1110, 'xfx', '|']]) ruleOps.add(...o);
function rules(text) {                       // name @ Kept \ Removed <=> Guard | Body
  const r = new Prolog.Reader(text, { ops: ruleOps, flags: Prolog.FLAGS }), out = []; for (let c; (c = r.clause());) {
    let t = deref(c.term), name = `rule ${out.length + 1}`; if (keyOf(t) === '@/2') { name = deref(t.args[0]).value; t = deref(t.args[1]); } if (!['<=>/2', '==>/2'].includes(keyOf(t))) { const e = new Error('a rule needs <=> or ==>'); e.line = c.line; throw e; }
    const [h, b] = t.args.map(deref), both = keyOf(h) === '\\/2', cut = keyOf(b) === '|/2', goals = (t) => conjuncts(t).filter((g) => keyOf(g) !== 'true/0'); out.push({ name, text: c.text.replace(/^.*?@\s*/, '').replace(/\s*\.\s*$/, ''), keep: t.name === '==>' ? conjuncts(h) : both ? conjuncts(h.args[0]) : [], remove: t.name === '==>' ? [] : conjuncts(both ? h.args[1] : h), guard: cut ? goals(b.args[0]) : [], body: goals(cut ? b.args[1] : b) }); } return out;
}
class Store {                                // constraints, each with a number; a step chooses a rule and a constraint for every head
  constructor(rules, query) { this.rules = rules; const q = new Prolog.Reader(query, { ops: ruleOps, flags: Prolog.FLAGS }).query(); this.vars = q.vars; this.items = []; this.n = 0; this.trail = []; this.fired = new Set(); this.failed = false; this.equal = []; for (const g of conjuncts(q.term)) this.add(g); }
  //@region att-chr
  match(pattern, term, env) {            // one way: only the rule's variables get values
    pattern = deref(pattern); term = deref(term);
    if (pattern.type === 'var') {
      if (env.has(pattern)) return L.same(env.get(pattern), term);
      env.set(pattern, term);
      return true;
    }
    if (term.type !== pattern.type) return false;
    if (pattern.type === 'con') return pattern.value === term.value;
    return keyOf(pattern) === keyOf(term)
      && pattern.args.every((p, i) => this.match(p, term.args[i], env));
  }

  fits(rule, items) {                    // items: one constraint for each head
    const heads = [...rule.keep, ...rule.remove], env = new Map();
    if (new Set(items).size < heads.length) return null;     // a constraint only once
    if (!heads.every((h, i) => this.match(h, items[i].term, env))) return null;
    return rule.guard.every((g) => test(g, env)) ? env : null;
  }

  fire(rule, items, env) {               // the step itself
    const kept = rule.keep.length;
    if (kept === items.length) this.fired.add(key(rule, items));     // never twice
    this.items = this.items.filter((q) => items.indexOf(q) < kept);
    for (const goal of rule.body) this.add(fill(goal, env));
  }
  //@end
  add(goal) {
    goal = deref(goal); const k = keyOf(goal), args = (goal.args || []); if (k === 'true/0') return; if (k === 'fail/0') { this.failed = true; return; }
    if (k === '=/2') { if (!L.unify(args[0], args[1], this.trail, {})) this.failed = true; else this.equal.push(goal); return; } if (k === 'is/2') { if (!L.unify(args[0], con(Prolog.evaluate(args[1])), this.trail, {})) this.failed = true; return; } this.items.push({ id: ++this.n, term: goal });
  }
  matches() {                                // every rule with every choice of constraints that fits, in the order of the rules and of the store
    const out = []; if (this.failed) return out; for (const rule of this.rules) { const n = rule.keep.length + rule.remove.length, go = (chosen) => { if (chosen.length === n) { const env = this.fits(rule, chosen); if (env && !(rule.remove.length === 0 && this.fired.has(key(rule, chosen)))) out.push({ rule, items: chosen, env }); return; } for (const q of this.items) if (!chosen.includes(q)) go([...chosen, q]); }; go([]); } return out;
  }
  show(t) { return Control.write(t, 999); }
}
const key = (rule, items) => `${rule.name} ${items.map((q) => q.id)}`, fill = (t, env) => { t = deref(t); if (t.type === 'var') { if (!env.has(t)) env.set(t, mkvar(t.name)); return env.get(t); } return t.type === 'cmp' ? cmp(t.name, ...t.args.map((x) => fill(x, env))) : t; };
const test = (g, env) => { g = deref(fill(g, new Map(env))); const f = Prolog.BUILTINS[keyOf(g)]; if (!f) throw new Error(`${keyOf(g)} cannot be used in a guard`); const trail = [], ok = f(g.args || [], { trail, opts: {} }); L.undo(trail, 0); return ok; };
// the whole run, always with the first match: { steps: [{ rule, items: [text], before: [text], after: [text] }], store }
function derive(text, query, { max = 40 } = {}) { const s = new Store(rules(text), query), steps = [], all = () => s.items.map((q) => s.show(q.term)); for (let m; steps.length < max && (m = s.matches()[0]);) { const before = all(), items = m.items.map((q) => s.show(q.term)), ids = m.items.map((q) => q.id); s.fire(m.rule, m.items, m.env); steps.push({ rule: m.rule.name, items, ids, before, after: all() }); } return { steps, store: s, end: s.failed ? 'failed' : steps.length < max ? 'finished' : 'stopped' }; }

/* ------------------------------------------------------------------ the queens of Section 11.10: one program, three tests. node/0 counts the values that are tried */
const QUEENS = {
  common: String.raw`safe([]).
safe([Q | Qs]) :- apart(Qs, Q, 1), safe(Qs).

apart([], _, _).
apart([R | Rs], Q, D) :- test(Q, R, D), E is D + 1, apart(Rs, Q, E).

place([], []).
place([Q | Qs], Ns) :- select(V, Ns, Rest), node, Q = V, place(Qs, Rest).

select(X, [X | T], T).
select(X, [H | T], [H | R]) :- select(X, T, R).
`,
  tests: {
    'place, then test': 'test(Q, R, D) :- Q =\\= R + D, Q =\\= R - D.\n',
    'tests that wait': 'test(Q, R, D) :-\n    freeze(Q, freeze(R, ( Q =\\= R + D, Q =\\= R - D ))).\n',
    'constraints': 'test(Q, R, D) :- Q #\\= R, Q #\\= R + D, Q #\\= R - D.\n',
  },
  // for all solutions, n -> [values tried, calls]; checks/11.js runs the programs and compares
  counts: { 'place, then test': { 4: [64, 415], 5: [325, 2299], 6: [1956, 14631], 7: [13699, 110863], 8: [109600, 952643] }, 'tests that wait': { 4: [32, 892], 5: [101, 3386], 6: [356, 13667], 7: [1345, 59667], 8: [5508, 275996] }, 'constraints': { 4: [8, 3155], 5: [21, 12852], 6: [66, 40508], 7: [181, 158044], 8: [672, 723953] } },
  source(way) { return `${QUEENS.tests[way]}\n${QUEENS.common}`; },
  query(way, n, order = 'first') { const qs = Array.from({ length: n }, (_, i) => `Q${i + 1}`).join(', '), ns = Array.from({ length: n }, (_, i) => i + 1).join(', '), s = `Qs = [${qs}], `; return s + (way === 'constraints' ? `Qs ins 1..${n}, safe(Qs), label(${order}, Qs)` : way === 'tests that wait' ? `safe(Qs), place(Qs, [${ns}])` : `place(Qs, [${ns}]), safe(Qs)`); },
};
function queens(way, n, { answers = 1e6, order, ...opts } = {}) { const r = solve(QUEENS.source(way), QUEENS.query(way, n, order), { answers, limit: 1e9, ...opts }); return { answers: r.answers.length, nodes: r.machine.nodes, calls: r.machine.calls, end: r.end }; }

return { Memory, Machine, Program, SOURCE, OPS, EXPORTS, LIB, Left, load, solve, answerOf, domainsOf, unifiable, goalOf, rangesOf, valuesOf, showRanges, spaced, watch, Watched, interrupts, HEAD, constraint, partner, fixpoint, rules, Store, derive, QUEENS, queens };
})();
globalThis.Attend = Attend;
