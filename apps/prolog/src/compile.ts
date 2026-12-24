// Clauses to Mid. There are no argument or temporary registers: an Ai is a parameter of a Mid function, an Xi is an
// SSA value, and the backend's allocator places them. A Yi is a word of an environment, because it outlives a call.
//
//   a predicate p/n   (h, A1 … An) -> i32      its entry: the switch on A1, then the first clause that can match
//   a continuation    (h) -> i32               the rest of a clause behind its k-th call. CP holds its table slot
//   a retry           () -> i32                the clauses that are left for one choice point, which holds its slot
//
// Every call, return and failure is a tail transfer. The result is 1 at an answer, 0 when no clause is left, and 2 after an error.
import type { AnyBuilder, AnyValue as V } from '@go-go-golems/compiler-toolkit';
import { tk } from '@go-go-golems/compiler-toolkit';
import { verifyMid } from '@go-go-golems/ctk-mid';
import type { Label, MidProgram } from '@go-go-golems/ctk-mid';
import { ATOM, BAR, IMM, INT, LIS, REF, STR, Symbols } from './cells.ts';
import type { Clause, Term, Var } from './cells.ts';
import { compute, isInline, isTotal } from './arithmetic.ts';
import { capture, frameOf, KIND, READS } from './capture.ts';
import { ROW, begin as beginTables, TABLE, tables as tableFunctions, WAIT } from './tables.ts';
import type { Tables } from './tables.ts';
import { analyse, args, cells, check, checkGoals, COMPARE, expressions, isCall, isList, keyOf, parts, refusal, TABLED, TESTS, vars } from './clauses.ts';
import type { Rule } from './clauses.ts';
import { collector, slotTable } from './collect.ts';
import type { Slot } from './collect.ts';
import { DIRECT } from './direct.ts';
import type { Direct, Func } from './direct.ts';
import { SourceError } from './errors.ts';
import { goals as goalFunctions } from './goals.ts';
import type { Goals } from './goals.ts';
import { BOUND } from './library.ts';
import { link, split } from './link.ts';
import { areas, arityOf, boxed, CHOICE, CLAUSE, Emit, ENV, FINDALL, G, integer, isNoName, library, MARGIN, NOTE, program, room, TABLES, unboxed } from './machine.ts';
import type { Needs, Options } from './machine.ts';
import { names as nameFunctions, SYM, tables } from './names.ts';
import { side } from './side.ts';
import { FREE, image, LAST, moment, PROC, REC, store as storeFunctions, STORE } from './store.ts';
import type { Store } from './store.ts';
import { terms as termFunctions } from './terms.ts';
import { rest, wait } from './wait.ts';
import { walks } from './walk.ts';

interface Predicate { key: string; arity: number; rules: Rule[]; func: number; retries: Map<string, number> }
/** predicates that run a goal of another name, which is their argument */
const WHOLE = new Set(['$none/1', '$stored/1']);
/** functions whose second argument must not be 0 */
/** what the switch on A1 has found out about it */
type Known =
  | { kind: 'list' }
  | { kind: 'variable' }
  | { kind: 'structure'; cell: number }
  | { kind: 'constant'; cell: number }
  | undefined;
/** cells of a term that is not matched by code of its own */
const LARGE = 32;
/**
 * The machine at one point of the code: the heap's top, the values of the clause's variables, the cut barrier. In front of the first call also
 * `call`, which can be made again. `resumed`: goals have run in the middle of this chunk
 */
interface At { h: V; vals: Map<Var, V>; b0: V; call?: Call; resumed?: true }
/** what a call has: its predicate and arguments, and the machine as it was when the call began */
interface Call { pred: Predicate; xs: V[]; known: Known; h: V; b0: V }

export interface Compiled {
  readonly program: MidProgram;
  readonly symbols: Symbols;
  /** the query's variables, whose values stand at `at.heap` in this order */
  readonly query: readonly Var[];
  /** called predicates that do not exist, such as `p/2`. A call to one of them ends the run with an error */
  readonly unknown: readonly string[];
  /** the names of the functions by their numbers, and of those in the table by their slots: for `trace` */
  readonly names: { readonly functions: readonly string[]; readonly slots: readonly string[] };
  /** Can a goal wait for the value of a variable? Then answers can have goals (wait.ts) */
  readonly waits: boolean;
  /** where the areas of memory begin */
  readonly at: ReturnType<typeof areas>;
}

export function compile(clauses: readonly Clause[], goals: Term[], options: Options = {}): Compiled {
  const { heapTop = 'argument', index = true, shallow = true, trace = 0, collect = true, first = 16384 } = options, stress = collect === 'stress';
  check(clauses);
  checkGoals(goals);
  for (const key of [...options.dynamic ?? [], ...options.tabled ?? []]) if (refusal(key)) throw new SourceError(`${key}: ${refusal(key)}`);
  const { predicates, callable, query, unknown, stored: changing, fixed } = link(clauses, goals, options);
  /** Does the run need the names of functors and atoms? A goal that is a term does, and an error of arithmetic can name any of them. */
  const goalsOf = [...predicates.values()].flat().flatMap(c => c.body), has = (test: (key: string, g: Term) => boolean) => goalsOf.some(g => test(keyOf(g), g));
  const needs: Needs = has(key => DIRECT[key]?.needs === 'texts') ? 'texts' : changing || callable.size > 0 || has((key, g) => expressions(g).length > 0 || DIRECT[key]?.needs === 'rows') ? 'rows' : undefined;
  /** Has the program tables? They stand in the store. */
  const tabling = has(key => TABLED.has(key));
  const waits = has(key => key === '$wait/2'), { p, at, rt, watch, close } = program(options, needs, changing !== undefined || tabling, waits), symbols = new Symbols(), preds = new Map<string, Predicate>();
  /** The clauses that can change. Their functors are known before any code is made, because `$eval` has only the functions of the program */
  const begin = changing || tabling ? image(changing ?? new Map(), changing ? fixed : new Set(), symbols, at) : undefined;
  const threaded = heapTop === 'argument', head = threaded ? ['i32'] as const : [] as const;
  /** A transfer on RV32 has eight registers for its arguments. The arguments of a predicate that are left go through memory. */
  const most = 8 - head.length;

  for (const [key, clauses] of predicates) {
    const { arity } = split(key);
    preds.set(key, { key, arity, rules: clauses.map(prepare), retries: new Map(), func: p.declare(key, [...head, ...Array(Math.min(arity, most)).fill('i32')], ['i32']) });
  }
  /** Everything that can be wrong with a clause is found here, because here its place in the text is known. */
  function prepare(c: Clause, n: number): Rule {
    const terms = [c.head, ...c.body], words = terms.reduce((n, t) => n + cells(t), new Set(terms.flatMap(t => [...vars(t)])).size);
    try {
      if (4 * words > CLAUSE) throw new SourceError(`a clause of ${keyOf(c.head)} can write ${words} cells: more than the heap test keeps free`);
      for (const t of terms.flatMap(args)) for (const x of parts(t)) if (x.type === 'con') constant(x); else if (x.type === 'cmp') functor(x);
    } catch (e) { throw e instanceof SourceError && c.at ? new SourceError(e.message, c.at) : e; }
    return analyse(c, n);
  }
  const continuation = (pred: Predicate, r: Rule, k: number) => `${pred.key} ${r.n + 1}.${k}`;
  for (const pred of preds.values()) for (const r of pred.rules) for (let k = 1; k < r.chunks.length; k++) {
    p.declare(continuation(pred, r, k), [...head], ['i32']);
    r.next.push(p.tableIndex(continuation(pred, r, k)));
  }

  // A goal that is a term finds a predicate through its row in the symbol table: the slot of a function `p/n *`, which has
  // the same parameters for all predicates and takes the arguments out of the goal.
  const guarded = preds.get('$catch/4')?.rules[0], frame = guarded && [...guarded.slots].find(([v]) => v.name === 'Frame')![1];
  const out = side(p, rt, at, symbols, guarded && { slot: guarded.next[0], word: frame! }, tabling ? () => tableLib.abandon : undefined), lib: Goals = goalFunctions(p, rt, at, symbols, out, has(key => key === '$functor/3')), store: Store = storeFunctions(p, rt, at, lib, out, { index, stress });
  symbols.rows = at.symbols;
  /** Can the program take goals out of the stacks? Then a barrier has to look different from an integer. */
  const captures = tabling || has(key => key === '$shift/1' || key === '$resume/1'), barrier = captures ? BAR : INT, taken = capture(p, rt, at, symbols, out, stress, tabling ? () => tableLib.question : undefined);
  const tableLib: Tables = tableFunctions(p, rt, at, symbols, out, store, () => walkLib, taken);
  /** what the code behind a table slot reads: for the collector */
  const live = new Map<number, Slot>(), reclaim = p.declare('$collect', ['i32'], ['i32']);
  const slots = new Map([...callable].map(key => { p.declare(key + ' *', [...head], ['i32']); return [key, p.tableIndex(key + ' *')]; }));

  /** the slot for a name without a predicate that is compiled */
  const none = slots.get('$stored/1') ?? slots.get('$none/1') ?? 0;
  const nameLib = nameFunctions(p, rt, at, symbols, out, none), termLib = termFunctions(p, rt, at, symbols, nameLib), walkLib = walks(p, rt, at, symbols, out, nameLib), { f: waitLib, waiting } = wait(p, rt, at, symbols);
  const direct = (f: Func): number => f in waitLib ? waitLib[f as keyof typeof waitLib] : f in walkLib ? walkLib[f as keyof typeof walkLib] : f in termLib ? termLib[f as keyof typeof termLib] : nameLib[f as keyof typeof nameLib];

  // -------------------------------------------------------------------------------------------------- transfers
  const contSig = p.typeIndex([...head], ['i32']), retrySig = p.typeIndex([], ['i32']);
  const lead = (h: V) => threaded ? [h] : [];
  /** the arguments of a predicate that are parameters. The others are stored, and `entry` loads them */
  const given = (c: Emit, xs: V[]): V[] => { xs.slice(most).forEach((x, k) => c.store(c.i(at.args), x, 4 * k)); return xs.slice(0, most); };
  /** a transfer does not come back, but Mid wants a terminator behind it */
  const jump = (c: Emit, func: number, ...xs: V[]) => { c.b['tail.call'](...xs, { func }); c.ret(c.i(0)); };
  const jumpTo = (c: Emit, slot: V, sig: number, ...xs: V[]) => {
    c.b['tail.call_indirect'](...xs, slot, { sig, table: 0 });
    c.ret(c.i(0));
  };
  /** go back to the newest choice point */
  const backtrack = (c: Emit) => jumpTo(c, c.load(c.get(G.b), CHOICE.alt), retrySig);
  // An error that ends a function is a transfer, too. A call would give every predicate a frame for a path that hardly any run takes.
  const { f: ends, define: end } = library(p, rt, { full: ['$no_room', 0], overflow: ['$too_large', 0] });
  end('full', c => { c.call(out.full); backtrack(c); });
  end('overflow', c => { c.call(lib.overflow); backtrack(c); });
  /** the rare paths of the function that is being built. They come at its end */
  const cold: (() => void)[] = [];
  /** a function in which `fail` goes back to the newest choice point, and `full` throws the error for full memory. A retry has no parameters */
  function define(func: number, body: (c: Emit, fail: Label, full: Label, params: V[]) => void, again = false) {
    p.define(func, (b: AnyBuilder, ...params: V[]) => {
      const c = new Emit(b, rt), fail = c.label('fail'), full = c.cold(() => c.label('full'));
      if (trace) note(c, func, again ? c.load(c.get(G.b), CHOICE.h) : threaded ? params[0] : c.get(G.h));
      body(c, fail, full, params);
      for (let f = cold.shift(); f; f = cold.shift()) f();
      c.bind(full);
      jump(c, ends.full);
      c.bind(fail);
      backtrack(c);
    });
  }

  /** The test of the heap. If there is no room, a collection runs, and then the code at a table slot, with the cells `xs` as they are then. */
  function test(c: Emit, h: V, xs: readonly V[], full: Label, slot: () => V) {
    if (!collect) return c.branchOut(c.b['i32.gt_u'](h, c.i(at.env - MARGIN)), full);
    const slow = c.cold(() => c.label('collect'));
    c.branchOut(c.b['i32.gt_u'](h, c.get(G.max)), slow);
    cold.push(() => {
      c.bind(slow);
      if (!threaded) c.set(G.h, h);
      const [func, registers] = collecting(xs.length);
      xs.slice(registers).forEach((x, k) => c.store(c.i(at.args), x, 4 * (registers + k)));
      jump(c, func, ...lead(h), ...xs.slice(0, registers), slot());
    });
  }
  /**
   * `$collect/n`: collect, and go on at the table slot that is its last parameter, with n cells. One function for all predicates with n
   * arguments, because it would make each of them larger, and engines inline small functions only. The second result: how many of the
   * cells are parameters.
   */
  function collecting(n: number): [func: number, registers: number] {
    const name = '$collect/' + n, registers = Math.min(n, most - 1);
    if (p.has(name)) return [p.index(name), registers];
    const func = p.declare(name, [...head, ...Array(registers + 1).fill('i32')], ['i32']), sig = p.typeIndex([...head, ...Array(Math.min(n, most)).fill('i32')], ['i32']);
    p.define(func, (b: AnyBuilder, ...params: V[]) => {
      const c = new Emit(b, rt), fail = c.label('fail');
      if (threaded) c.set(G.h, params[0]);
      params.slice(head.length, -1).forEach((x, k) => c.store(c.i(at.args), x, 4 * k));
      c.need(c.call(reclaim, c.i(n)), fail);
      jumpTo(c, params.at(-1)!, sig, ...lead(c.get(G.h)), ...given(c, Array.from({ length: n }, (_, k) => c.load(c.i(at.args), 4 * k))));
      c.bind(fail);
      backtrack(c);
    });
    return [func, registers];
  }

  /** The next call collects, whatever the heap has, and afterwards there are so many bytes, or the error is thrown. */
  const collectNext = (c: Emit, bytes: V) => { c.setWord(at.want, bytes); c.set(G.max, c.i(0)); };

  function note(c: Emit, func: number, h: V) {
    const end = c.load(c.i(at.noted)), room = c.label('room'), done = c.label('noted');
    c.branch(c.b['i32.lt_u'](end, c.i(at.log + NOTE * trace)), room, done);
    c.bind(room);
    [c.i(func), c.get(G.e), c.get(G.cp), c.get(G.b), c.get(G.tr), h].forEach((x, k) => c.store(end, x, 4 * k));
    c.store(c.i(at.noted), c.add(end, NOTE));
    c.goto(done);
    c.bind(done);
  }

  // -------------------------------------------------------------------------------------------------- terms
  function constant(t: Term) { return symbols.constant((t as { value: string | number }).value); }
  function functor(t: Term) { return symbols.functor((t as { name: string }).name, args(t).length); }
  /** a variable that occurs once: nobody will ask for its value */
  const unused = (r: Rule, t: Term) => t.type === 'var' && r.uses.get(t) === 1;

  /** a term of the clause as a cell. New terms and new variables are taken from the top of the heap in one step. */
  function build(c: Emit, s: At, t: Term): V {
    if (t.type === 'con') return c.i(constant(t));
    if (t.type === 'var') {
      let x = s.vals.get(t);
      if (!x) {
        c.store(x = s.h, x);
        s.vals.set(t, x);
        s.h = c.add(x, 4);
      }
      return x;
    }
    const base = s.h, words = cells(t);
    let free = 0;
    const write = (t: Term): V => {
      if (t.type !== 'cmp') return build(c, s, t);
      const from = free, list = isList(t), first = from + (list ? 0 : 1);
      free = first + t.args.length;
      if (!list) c.store(base, c.i(functor(t)), 4 * from);
      t.args.forEach((a, k) => {
        const place = 4 * (first + k);
        if (a.type === 'var' && !s.vals.has(a)) s.vals.set(a, c.add(base, place));      // a new variable lives in its place
        c.store(base, write(a), place);
      });
      return c.add(base, 4 * from + (list ? LIS : STR));
    };
    s.h = c.add(base, 4 * words);
    return write(t);
  }

  /** Make a term of the clause equal to the value x. */
  function match(c: Emit, s: At, r: Rule, t: Term, x: V, fail: Label, known?: Known) {
    if (unused(r, t)) return;
    if (t.type === 'var') {
      const y = s.vals.get(t);
      if (y) c.need(c.call(rt.unify, y, x), fail);
      else s.vals.set(t, x);
      return;
    }
    if (known?.kind === 'constant') return;               // the switch has compared it
    const y = known ? x : c.deref(x);
    if (t.type === 'con') {
      const k = c.i(constant(t)), done = c.label('same');
      if (!known) { c.branchOut(c.eq(y, k), done); c.need(c.eq(c.tag(y), REF), fail); }
      c.assign(y, k);
      c.goto(done);
      c.bind(done);
      return;
    }
    // Write mode builds all of a term that read mode takes apart level by level. For nested terms that is code of the
    // order of the size squared, so a large one is built first, and the runtime compares.
    if (cells(t) > LARGE) return c.need(c.call(rt.unify, build(c, s, t), y), fail);
    // Read mode and write mode are two pieces of code. Where they meet, the variables that both have given a value are
    // parameters of the block, as is the top of the heap.
    const fresh = [...new Set(vars(t))].filter(v => !s.vals.has(v) && !unused(r, v));
    const join = c.label('matched', Array(fresh.length + 1).fill('i32')), tag = isList(t) ? LIS : STR;
    const side = (): At => ({ ...s, vals: new Map(s.vals) });
    const arrive = (s: At) => c.goto(join, s.h, ...fresh.map(v => s.vals.get(v)!));
    let write: Label | undefined;
    if (!known) {
      const read = c.label('read'), other = c.label('other');
      write = c.label('write');
      c.branch(c.eq(c.tag(y), tag), read, other);
      c.bind(other);
      c.branch(c.tag(y), fail, write);
      c.bind(read);
      if (tag === STR) c.need(c.eq(c.load(y, -STR), functor(t)), fail);
    }
    if (known?.kind !== 'variable') {
      const s = side(), first = tag === LIS ? 0 : 1;
      t.args.forEach((a, k) => { if (!unused(r, a)) match(c, s, r, a, c.load(y, 4 * (first + k) - tag), fail); });
      arrive(s);
    }
    if (!known || known.kind === 'variable') {
      if (write) c.bind(write);
      const s = side();
      c.assign(y, build(c, s, t));
      arrive(s);
    }
    const [h, ...values] = c.bind(join);
    s.h = h;
    fresh.forEach((v, k) => s.vals.set(v, values[k]));
  }

  // -------------------------------------------------------------------------------------------------- goals in line
  function cut(c: Emit, b0: V) {
    c.set(G.b, b0);
    c.set(G.hb, c.load(b0, CHOICE.h));
  }
  /** the value of an expression in the program. What the fast code cannot do, `$eval` does with the expression as a term. After an error the run goes on at `thrown` */
  function number(c: Emit, s: At, t: Term, thrown: Label): V {
    for (const v of vars(t)) if (!s.vals.has(v)) build(c, s, v);                    // both ways need the same variables
    const before: At = { ...s, vals: new Map(s.vals) }, all = [...parts(t)], term = keyOf(t) === '$eval/1' ? args(t)[0] : t;
    const ask = () => {
      const x = build(c, before, term);
      c.set(G.h, before.h);
      const n = c.call(lib.eval, x);
      c.branchOut(c.word(at.error), thrown);
      return n;
    };
    if (term !== t || !all.every(isInline)) return ask();
    const code = (wrong: Label) => compute(c, t, v => integer(c, s.vals.get(v as Var)!, wrong), wrong);
    if (all.every(x => x.type !== 'var' && isTotal(x))) return code(thrown);             // 3 * 4: nothing can go wrong
    const slow = c.cold(() => c.label('slow')), have = c.label('number', ['i32']);
    c.goto(have, code(slow));
    cold.push(() => { c.bind(slow); c.goto(have, ask()); });
    return c.bind(have)[0];
  }
  /** `fail`: where to go on if the goal has no answer. `thrown`: after an error, whose catcher is the newest choice point by then. `full`: if memory is full */
  function inline(c: Emit, s: At, r: Rule, g: Term, fail: Label, thrown: Label, full: Label) {
    const key = keyOf(g), [x, y] = args(g), b = c.b;
    switch (key) {
      case 'true/0': return;
      case '!/0': return cut(c, s.b0);
      case '$barrier/1': return match(c, s, r, x, boxed(c, s.b0, barrier), fail);
      case '$newest/1': return match(c, s, r, x, boxed(c, c.get(G.b), barrier), fail);
      case '$cut/1': return cut(c, unboxed(c, build(c, s, x)));
      case '$leave/2': {                                  // the goal of catch/3 has an answer. If it is the last one, the choice point goes
        const last = c.label('last'), done = c.label('left'), frame = unboxed(c, build(c, s, x));
        c.branch(c.eq(c.get(G.b), frame), last, done);
        c.bind(last); cut(c, unboxed(c, build(c, s, y))); c.goto(done);
        c.bind(done);
        return;
      }
      case '$needs/1': return;                            // its argument stays in the environment until here
      case '$throw/1':
        c.call(out.throw, build(c, s, x));
        return c.goto(thrown);
      case '$thrown/0': return c.need(c.word(at.error), fail);
      case '$in_findall/1': return match(c, s, r, x, boxed(c, c.word(at.findall)), fail);
      case '$side/1': {                                   // a findall/3 begins, without answers
        const start = c.word(at.side), end = c.add(start, FINDALL.size);
        c.branchOut(b['i32.gt_u'](start, c.i(at.bits - 128)), full);
        for (const [word, x] of [[FINDALL.around, c.word(at.findall)], [FINDALL.end, end], [FINDALL.last, c.add(start, FINDALL.list)], [FINDALL.list, c.i(symbols.constant('[]'))]] as const) c.store(start, x, word);
        c.setWord(at.findall, start);
        c.setWord(at.side, end);
        return match(c, s, r, x, boxed(c, start), fail);
      }
      case '$push/2': return c.need(c.call(out.push, build(c, s, x), unboxed(c, build(c, s, y))), thrown);
      // The call behind this goal finds room for everything from a place in the side area on.
      case '$ask/0': return ask(c, s.h, b['i32.sub'](c.word(at.side), c.word(at.error)), full);
      case '$ask/1': return ask(c, s.h, b['i32.sub'](c.word(at.side), unboxed(c, build(c, s, x))), full);
      // The answers of the findall/3 at S move into the heap, or the term that is thrown does. Then S is the findall/3 around the
      // catch/3. What stands behind its answers belongs to those that the error has ended.
      case '$answers/2': case '$ball/2': {
        const at0 = unboxed(c, build(c, s, y)), caught = key === '$ball/2';
        c.set(G.h, s.h);
        const first = c.call(out.fetch, caught ? c.word(at.error) : c.add(at0, FINDALL.list), caught ? c.load(at0, FINDALL.end) : at0);
        s.h = c.get(G.h);
        c.setWord(at.findall, caught ? at0 : c.load(at0, FINDALL.around));
        if (caught) c.setWord(at.error, c.i(0));
        return match(c, s, r, x, c.load(first), fail);
      }
      case '$room/1': return ask(c, s.h, b['i32.shr_u'](build(c, s, x), c.i(1)), full);      // so many elements of a list: 8 bytes each
      case '=/2': {
        const [t, v] = x.type === 'var' && !(y.type === 'var' && !s.vals.has(y)) ? [y, x] : [x, y];
        return match(c, s, r, t, build(c, s, v), fail);
      }
      case '$body/2': {                                   // the result is a cell at h. What is no goal becomes '$wrong'(Goal), at the same place
        const goal = build(c, s, y), h = s.h, done = c.label('body', ['i32']), no = c.label('no_body');
        c.set(G.h, c.add(h, 12));
        const result = c.call(lib.body, goal, h);
        if (collect) {                                    // no room: begin again, and the collection in front has to find more than there was
          const again = c.cold(() => c.label('again'));
          c.branchOut(c.eq(result, 2), again);
          cold.push(() => { c.bind(again); repeat(c, s, h, b['i32.sub'](c.i(at.env - MARGIN + 4), h)); });
        } else c.branchOut(c.eq(result, 2), full);
        c.need(result, no);
        c.goto(done, c.load(h));
        c.bind(no);
        c.store(h, c.i(symbols.functor('$wrong', 1)), 4);
        c.store(h, goal, 8);
        c.goto(done, c.add(h, 4 + STR));
        const [t] = c.bind(done);
        s.h = c.get(G.h);
        return match(c, s, r, x, t, fail);
      }
      case '$indicator/2': {
        const goal = c.deref(build(c, s, y)), h = s.h;
        s.h = c.add(h, 12);
        return match(c, s, r, x, c.call(lib.indicator, goal, c.i(0), h), fail);
      }
      // Clauses that change (store.ts). A clause and a reader are addresses here, and `$fetch` has the head and the body.
      case '$first/3': {
        const r0 = c.call(store.first, build(c, s, x));
        c.need(r0, fail);
        match(c, s, r, y, boxed(c, r0), fail);
        return match(c, s, r, args(g)[2], boxed(c, c.word(at.store + STORE.readers)), fail);
      }
      case '$next/4': {                                   // the call behind this goal finds room for the copy of the clause in front of the next one
        const [z, next] = args(g).slice(2), r0 = unboxed(c, build(c, s, x));
        ask(c, s.h, c.load(r0, REC.bytes), full);
        return match(c, s, r, next, boxed(c, c.call(store.next, r0, unboxed(c, build(c, s, y)), build(c, s, z))), fail);
      }
      case '$open/1': { c.call(store.open, unboxed(c, build(c, s, x))); return; }
      case '$fetch/3': {
        const r0 = unboxed(c, build(c, s, x));
        c.set(G.h, s.h);
        const by = c.call(store.bring, r0), cell = (o: number) => { const x = c.load(r0, REC.copy + o); return b.select(x, c.add(x, by), c.eq(c.tag(x), IMM)); }, head = cell(0), rest = cell(4);
        s.h = c.get(G.h);
        match(c, s, r, y, head, fail);
        return match(c, s, r, args(g)[2], rest, fail);
      }
      // If goals can wait, they can run between the `$fetch` of the last clause, which has no reader, and `$erase`.
      case '$now/2': {
        if (!waits) return match(c, s, r, y, c.i(INT), fail);
        const proc = c.call(store.proc, c.deref(build(c, s, x))), h = s.h;
        s.h = c.add(h, 16);
        return match(c, s, r, y, moment(c, at, h, proc), fail);
      }
      case '$erase/2': {
        const r0 = unboxed(c, c.deref(build(c, s, x))), gone = c.label('gone');
        if (waits) c.need(c.call(store.still, r0, c.deref(build(c, s, y))), gone);
        c.call(store.erase, r0);
        c.goto(gone);
        c.bind(gone);
        return;
      }
      case '$insert/3': return c.need(c.call(store.insert, build(c, s, x), build(c, s, y), b['i32.shr_s'](build(c, s, args(g)[2]), c.i(4))), thrown);
      case '$static/1': case '$changes/1': return c.need(c.eq(c.load(c.call(store.proc, c.deref(build(c, s, x))), PROC.kind), key === '$static/1' ? 2 : 1), fail);
      case '$declare/1': case '$forget/1': return c.store(c.call(store.proc, c.deref(build(c, s, x))), c.i(key === '$declare/1' ? 1 : 0), PROC.kind);
      case 'is/2': {
        const n = number(c, s, y, thrown), up = b['i32.shl'](n, c.i(4)), large = c.cold(() => c.label('too_large')), h = s.h;
        c.need(c.eq(b['i32.shr_s'](up, c.i(4)), n), large);
        cold.push(() => { c.bind(large); c.set(G.h, h); jump(c, ends.overflow); });
        const cell = b['i32.or'](up, c.i(INT));
        if (x.type === 'var' && !s.vals.has(x)) { s.vals.set(x, cell); return; }
        const z = c.deref(build(c, s, x)), done = c.label('is');
        c.branchOut(c.eq(z, cell), done);
        c.need(c.eq(c.tag(z), REF), fail);
        c.assign(z, cell);
        c.goto(done);
        c.bind(done);
        return;
      }
    }
    if (TABLED.has(key)) return table(c, s, r, g, fail, thrown, full);
    if (DIRECT[key]) return directly(c, s, r, g, DIRECT[key], fail, thrown);
    if (g.type === 'cmp' && g.name === '$add') return add(c, s, r, x, args(g).slice(1), fail);
    if (g.type === 'cmp' && COMPARE[g.name]) {
      return c.need(b[COMPARE[g.name]](number(c, s, x, thrown), number(c, s, y, thrown)), fail);
    }
    const z = c.deref(build(c, s, x)), kind = b['i32.and'](z, c.i(15));
    const holds: Record<string, () => V> = {
      'var/1': () => c.eq(c.tag(z), REF), 'nonvar/1': () => c.tag(z), 'atomic/1': () => c.eq(c.tag(z), IMM),
      'atom/1': () => c.eq(kind, ATOM), 'integer/1': () => c.eq(kind, INT), 'number/1': () => c.eq(kind, INT), 'float/1': () => c.i(0),
      'compound/1': () => b['i32.lt_u'](c.add(c.tag(z), -1), c.i(2)), 'callable/1': () => b['i32.or'](b['i32.lt_u'](c.add(c.tag(z), -1), c.i(2)), c.eq(kind, ATOM)),
    };
    c.need(holds[key](), fail);
  }
  /** a goal that is a call of a function of the machine (direct.ts) */
  function directly(c: Emit, s: At, r: Rule, g: Term, { kind, func, writes, holds = (c, n) => c.eq(n, 1) }: Direct, fail: Label, thrown: Label) {
    const all = args(g), xs = (kind === 'value' ? all.slice(1) : all).map(t => build(c, s, t));
    if (writes) c.set(G.h, s.h);
    if (kind === 'act') c.binds++;
    const n = c.call(direct(func), ...xs);
    if (writes) s.h = c.get(G.h);
    if (kind === 'value') { c.need(n, thrown); return match(c, s, r, all[0], n, fail); }
    if (fail !== thrown) c.branchOut(c.eq(n, 2), thrown);
    c.need(holds(c, n), fail);
  }
  /** Make the call that runs once more, after a collection that finds so many bytes. The clause has done nothing yet. */
  function repeat(c: Emit, s: At, h: V, bytes: V) {
    collectNext(c, bytes);
    c.set(G.h, h);
    jump(c, s.call!.pred.func, ...lead(h), ...given(c, s.call!.xs));
  }
  /** Goals that work with tables (tables.ts). Tables, rows and waiting goals are addresses here. */
  function table(c: Emit, s: At, r: Rule, g: Term, fail: Label, thrown: Label, full: Label) {
    const { b } = c, [x, y, z, w, v] = args(g), address = (t: Term) => unboxed(c, build(c, s, t)), word = (name: keyof typeof TABLES) => c.word(at.tables + TABLES[name]);
    /** no room for what comes next: `result` is `none` */
    const again = (h: V, result: V, none: number) => {
      const no = c.cold(() => c.label('again'));
      c.branchOut(c.eq(result, none), collect ? no : full);
      if (collect) cold.push(() => { c.bind(no); repeat(c, s, h, word('need')); });
    };
    /** The call behind this goal finds room for this row: at most a variable for each cell. `more`: and for so many bytes */
    const room = (row: V, more: V = c.i(0)) => ask(c, s.h, c.add(b['i32.shl'](c.load(row, REC.size), c.i(1)), more), full);
    const writes = (func: number, ...xs: V[]): V => { c.set(G.h, s.h); const n = c.call(func, ...xs); s.h = c.get(G.h); return n; };
    switch (keyOf(g)) {
      case '$table/4': {
        const goal = build(c, s, w), h = s.h, state = writes(tableLib.table, goal);
        again(h, state, 1);
        c.need(state, thrown);
        match(c, s, r, x, state, fail);
        match(c, s, r, y, boxed(c, word('table')), fail);
        match(c, s, r, z, word('list'), fail);
        // Room for the question of a new table, its variables and their list, which are the first things that '$asked'/3 needs.
        const table = word('table');
        return ask(c, s.h, c.add(c.load(table, REC.size), b['i32.mul'](c.load(table, TABLE.vars), c.i(12))), full);
      }
      case '$question/3': {
        const goal = writes(tableLib.begin, address(z));
        match(c, s, r, x, goal, fail);
        return match(c, s, r, y, word('list'), fail);
      }
      case '$answer/2': return c.need(c.call(tableLib.answer, address(x), build(c, s, y)), thrown);
      case '$suspend/2': {
        const t = address(x), list = build(c, s, y), h = s.h, result = writes(tableLib.suspend, t, list);
        again(h, result, 3);
        return c.need(result, thrown);
      }
      case '$behind/2': {
        const goal = c.call(tableLib.behind, address(y));
        c.need(goal, fail);
        room(c.load(c.load(goal, WAIT.cursor)), c.load(goal, REC.size));
        return match(c, s, r, x, boxed(c, goal), fail);
      }
      case '$more/1': return c.need(c.call(tableLib.more, address(x)), fail);
      case '$leads/1': return c.need(c.eq(word('leader'), address(x)), fail);
      case '$join/1': return c.setWord(at.tables + TABLES.running, c.load(address(x), TABLE.around));
      case '$complete/1': { c.call(tableLib.complete, address(x)); return; }
      case '$waiting/5': {
        const goal = address(v), from = writes(tableLib.waiting, goal);
        [x, y, z].forEach((t, i) => match(c, s, r, t, c.load(from, 4 * i), fail));
        return match(c, s, r, w, boxed(c, c.load(goal, WAIT.into)), fail);
      }
      case '$give/2': { writes(tableLib.give, address(x), build(c, s, y)); c.binds++; return; }
      case '$left/1': {
        const row = c.load(c.load(address(x), WAIT.cursor));
        c.need(row, fail);
        return room(row);
      }
      case '$first_row/2': case '$row_after/2': {
        const row = c.load(address(y), keyOf(g) === '$row_after/2' ? ROW.next : TABLE.first);
        c.need(row, fail);
        room(row);
        return match(c, s, r, x, boxed(c, row), fail);
      }
      case '$last_row/1': return c.branchOut(c.load(address(x), ROW.next), fail);
      case '$take/2': { writes(tableLib.take, address(x), build(c, s, y)); c.binds++; return; }
      default: c.call(tableLib.abolish);
    }
  }
  /** If the heap has no room for so many bytes, the next call has to collect. */
  function ask(c: Emit, h: V, bytes: V, full: Label) {
    const large = c.b['i32.gt_u'](c.add(h, bytes), c.i(at.env - MARGIN));
    if (!collect) return c.branchOut(large, full);
    const no = c.cold(() => c.label('no_room')), done = c.label('room');
    c.branchOut(large, no);
    c.goto(done);
    cold.push(() => { c.bind(no); collectNext(c, bytes); c.goto(done); });
    c.bind(done);
  }
  /** `$add`: the goal f with more arguments. What is no goal stays as it is, and call/1 finds the error. */
  function add(c: Emit, s: At, r: Rule, result: Term, [f, ...more]: Term[], fail: Label) {
    const { b } = c, xs = more.map(t => build(c, s, t)), x = c.deref(build(c, s, f)), h = s.h, k = c.i(more.length);
    const done = c.label('goal', ['i32', 'i32']), unknown = c.label('unknown'), other = c.label('no_goal');
    c.branchOut(c.eq(c.tag(x), REF), other);
    c.branchOut(isNoName(c, x), other);
    const cell = c.call(lib.extend, x, k, h), last = c.add(h, b['i32.shl'](arityOf(c, cell), c.i(2)));
    c.need(cell, unknown);
    xs.forEach((x, i) => c.store(last, x, 4 * (i + 1 - more.length)));
    c.goto(done, c.add(last, 4), b.select(c.add(h, 4 + LIS), c.add(h, STR), c.eq(cell, symbols.functor('.', 2))));
    c.bind(unknown);                                      // no row, so no predicate: '$unknown'(Name / Arity)
    c.store(h, c.i(symbols.functor('$unknown', 1)));
    c.store(h, c.call(lib.indicator, x, k, c.add(h, 8)), 4);
    c.goto(done, c.add(h, 20), c.add(h, STR));
    c.bind(other);
    c.goto(done, h, x);
    const [top, goal] = c.bind(done);
    s.h = top;
    match(c, s, r, result, goal, fail);
  }

  // -------------------------------------------------------------------------------------------------- bodies
  /** variables whose value is already in the environment, for the clause that is being compiled */
  let stored = new Set<Var>();

  /** the goals of chunk k from number `from` on, and the transfer at its end */
  function body(c: Emit, s: At, r: Rule, k: number, fail: Label, full: Label, from = 0) {
    const chunk = r.chunks[k], last = k === r.chunks.length - 1, h0 = s.h;
    const goal = chunk.at(-1), call = goal && isCall(goal) ? goal : undefined;
    for (let j = from; j < chunk.length - (call ? 1 : 0); j++) {
      const g = chunk[j], before = c.binds;
      if (keyOf(g) === 'fail/0') return c.goto(fail);     // nothing behind it is ever reached
      inline(c, s, r, g, fail, fail, full);
      if (keyOf(g) === '$throw/1') return;
      if (waits && c.binds !== before && wake(c, s, r, k, j + 1, full)) return;
    }
    const xs = args(call ?? { type: 'con', value: '' }).map(a => build(c, s, a));
    if (!last) {
      if (k === 0) {                                      // the environment is made as late as possible
        const e = c.add(room(c), 4 * r.size);
        c.branchOut(c.b['i32.gt_u'](e, c.i(at.choice - CLAUSE)), full);
        c.store(e, c.get(G.e), ENV.prev);
        c.store(e, c.get(G.cp), ENV.cp);
        c.set(G.e, e);
        if (r.level !== undefined) c.store(e, s.b0, -4 * (r.level + 1));
      }
      const e = c.get(G.e), later = new Set(r.chunks.slice(k + 1).flat().flatMap(g => [...vars(g)]));
      for (const [v, slot] of r.slots)
        if (later.has(v) && s.vals.has(v) && !stored.has(v)) c.store(e, s.vals.get(v)!, -4 * (slot + 1));
      c.set(G.cp, c.i(r.next[k]));
    } else if (r.size >= 0) leave(c);
    if (!threaded) c.set(G.h, s.h);
    if (!call) {
      // Many clauses can end one after the other without a call between them. So one that went on behind a call tests the heap
      // for the cells that it has written. The code at CP is entered then like a predicate without arguments.
      if (k > 0 && s.h !== h0) test(c, s.h, [], full, () => c.get(G.cp));
      jumpTo(c, c.get(G.cp), contSig, ...lead(s.h));
    } else if (keyOf(call) === '$run/1') {
      const goal = c.deref(xs[0]);
      c.set(G.goal, goal);
      jumpTo(c, c.load(c.call(lib.row, goal), SYM.slot), contSig, ...lead(s.h));
    } else if (keyOf(call) === '$tell/2') {               // the whole state is in memory, as at every call: the run can stop here
      c.set(G.h, s.h);
      xs.forEach((x, i) => c.store(c.i(at.args), x, 4 * i));
      c.ret(c.i(3));
    } else if (keyOf(call) === '$shift/1') {              // no room: the call of shift/1 is made again, and its heap test collects
      c.set(G.h, s.h);
      const result = c.call(taken.shift, xs[0]), again = c.cold(() => c.label('again'));
      c.branchOut(c.eq(result, 3), collect ? again : full);
      if (collect) cold.push(() => { c.bind(again); collectNext(c, c.word(at.tables + TABLES.need)); c.set(G.h, s.h); jump(c, preds.get(keyOf(r.head))!.func, ...lead(s.h), xs[0]); });
      c.need(result, fail);
      if (waits) {                                        // E and CP are those behind the reset/3 already
        const due = c.cold(() => c.label('woken'));
        c.branchOut(c.get(G.woken), due);
        cold.push(() => { c.bind(due); jump(c, preds.get('$wake/1')!.func, ...lead(c.get(G.h)), c.call(waitLib.woken)); });
      }
      jumpTo(c, c.get(G.cp), contSig, ...lead(c.get(G.h)));
    } else if (keyOf(call) === '$resume/1') {
      c.set(G.h, s.h);
      const left = c.call(taken.resume, xs[0]), go = c.label('go'), guarded = c.label('guarded');
      c.branchOut(c.eq(left, 2), fail);
      c.branch(left, guarded, go);
      c.bind(guarded);
      if (preds.has('$guarded/1')) jump(c, preds.get('$guarded/1')!.func, ...lead(s.h), left); else c.b.unreachable();
      c.bind(go);
      jumpTo(c, c.get(G.cp), contSig, ...lead(s.h));
    } else jump(c, preds.get(keyOf(call))!.func, ...lead(s.h), ...given(c, xs));
  }
  /** the last chunk gives the environment up. The result: where it is */
  function leave(c: Emit): V {
    const e = c.get(G.e);
    c.set(G.cp, c.load(e, ENV.cp));
    c.set(G.e, c.load(e, ENV.prev));
    return e;
  }
  /**
   * In front of goal j of chunk k, behind code that can give a value to a variable: if one with goals has got a value, its goals run
   * now. The clause stops here like at a call, and goes on in a function of its own. That function has the goals up to the next such
   * place and stops there always, because code for all of the rest at each place would be of the order of the square of the clause.
   * The result says whether the code ends here.
   */
  function wake(c: Emit, { ...s }: At, r: Rule, k: number, j: number, full: Label): boolean {
    const { words, barrier, ends } = rest(r, k, j), always = s.resumed && !ends, slow = c.cold(() => c.label('woken')), next = always || !ends ? resumed(r, k, j) : undefined;
    s.vals = new Map(s.vals);
    const stop = () => {
      const e = c.add(room(c), 4 * (words.length + +barrier));
      c.branchOut(c.b['i32.gt_u'](e, c.i(at.choice - CLAUSE)), full);
      c.store(e, c.get(G.e), ENV.prev);
      c.store(e, c.get(G.cp), ENV.cp);
      [...words.map(v => s.vals.get(v)!), ...barrier ? [s.b0] : []].forEach((x, i) => c.store(e, x, -4 * (i + 1)));
      c.set(G.e, e);
      c.set(G.cp, c.i(p.tableIndex(next!)));
    };
    if (always) {
      stop();
      if (!threaded) c.set(G.h, s.h);
    }
    c.branchOut(c.get(G.woken), slow);
    cold.push(() => {
      c.bind(slow);
      if (!always) {
        if (!ends) stop(); else if (k > 0) leave(c);
        if (!threaded) c.set(G.h, s.h);
      }
      jump(c, preds.get('$wake/1')!.func, ...lead(s.h), c.call(waitLib.woken));
    });
    if (always) jump(c, p.index(next!), ...lead(s.h));
    return !!always;
  }
  /** the function that goes on with goal j of chunk k behind woken goals */
  function resumed(r: Rule, k: number, j: number): string {
    const pred = preds.get(keyOf(r.head))!, name = `${continuation(pred, r, k)}@${j}`;
    if (p.has(name)) return name;
    p.declare(name, [...head], ['i32']);
    const { words, barrier } = rest(r, k, j), slot = p.tableIndex(name);
    const own = 4 * (words.length + 1);
    if (captures) few(pred, r, words.length);
    const frame = captures ? { kind: KIND.plain, size: 4 * (words.length + +barrier), level: barrier ? own : 0, a: 0, b: 0, functor: symbols.functor('$frame', words.length + 1) } : undefined;
    live.set(slot, { arity: 0, live: words.map((_, i) => 4 * (i + 1)), raw: barrier ? [own] : [], frame });
    later.push(() => define(p.index(name), (c, fail, full, params) => {
      if (stress) c.set(G.max, c.i(0));
      const e = leave(c), s: At = { h: threaded ? params[0] : c.get(G.h), vals: new Map(words.map((v, i) => [v, c.load(e, -4 * (i + 1))])), b0: barrier ? c.load(e, -4 * (words.length + 1)) : c.i(0), resumed: true };
      stored = new Set();
      if (k > 0) reload(c, s, r, k, r.chunks[k].slice(j));
      body(c, s, r, k, fail, full, j);
    }));
    return name;
  }
  /** what the goals read from the environment of their clause, behind its k-th call */
  function reload(c: Emit, s: At, r: Rule, k: number, goals: Term[]) {
    const e = c.get(G.e), now = new Set(goals.flatMap(g => [...vars(g)]));
    if (r.level !== undefined) s.b0 = c.load(e, -4 * (r.level + 1));
    stored = new Set([r.head, ...r.chunks.slice(0, k).flat()].flatMap(t => [...vars(t)]));
    for (const [v, slot] of r.slots) if (stored.has(v) && now.has(v)) s.vals.set(v, c.load(e, -4 * (slot + 1)));
  }
  /** the words of the environment that hold a value when chunk k begins, and that it or a later one reads */
  function alive(r: Rule, k: number): number[] {
    const before = new Set([r.head, ...r.chunks.slice(0, k).flat()].flatMap(t => [...vars(t)])), later = new Set(r.chunks.slice(k).flat().flatMap(g => [...vars(g)]));
    return [...r.slots].filter(([v]) => before.has(v) && later.has(v)).map(([, slot]) => 4 * (slot + 1));
  }
  /** a frame is a structure, and has one more argument */
  const few = (pred: Predicate, r: Rule, n: number) => { if (n > 254) throw new SourceError(`${pred.key}: ${n} variables of a clause are needed behind a call. In a program with shift/1 or tables these can be 254`, r.at); };
  const continuations = (pred: Predicate) => pred.rules.forEach(r => r.next.forEach((slot, i) => {
    const k = i + 1;
    const name = continuation(pred, r, k), words = alive(r, k);
    if (captures) few(pred, r, words.length);
    live.set(slot, { arity: 0, live: words, raw: r.level === undefined ? [] : [4 * (r.level + 1)], frame: captures ? frameOf(name, r, k, words.length, symbols) : undefined });
    define(p.index(name), (c, fail, full, params) => {
      if (stress) c.set(G.max, c.i(0));                   // the next call collects, also behind a collection that a return has made
      const s: At = { h: threaded ? params[0] : c.get(G.h), vals: new Map(), b0: c.i(0) };
      reload(c, s, r, k, r.chunks[k]);
      body(c, s, r, k, fail, full);
    });
  }));

  // -------------------------------------------------------------------------------------------------- choosing a clause
  /** Can A1 match the clause, as far as the switch knows it? */
  function fits(r: Rule, known: Known): boolean {
    const t = args(r.head)[0];
    if (!known || known.kind === 'variable' || t.type === 'var') return true;
    if (known.kind === 'list') return isList(t);
    if (known.kind === 'structure') return t.type === 'cmp' && !isList(t) && functor(t) === known.cell;
    return t.type === 'con' && constant(t) === known.cell;
  }
  /**
   * The number of goals up to and with a cut that has only tests in front of it, in a clause whose head binds nothing.
   * If a test fails, nothing has happened, so such a clause needs no choice point.
   */
  function guards(r: Rule, known: Known): number {
    const seen = new Set<Term>(), different = (t: Term) => t.type === 'var' && !seen.has(t) && !!seen.add(t);
    const quiet = args(r.head).every((t, i) => different(t)
      || i === 0 && known !== undefined && known.kind !== 'variable' && args(t).every(different));
    const cut = r.chunks[0].findIndex(g => keyOf(g) === '!/0');
    return shallow && quiet && cut >= 0 && r.chunks[0].slice(0, cut).every(g => TESTS.has(keyOf(g))) ? cut + 1 : 0;
  }
  /** Try the clauses in order. `kept`: the call has a choice point already, which the last clause gives up. */
  function choose(c: Emit, rules: Rule[], call: Call, kept: boolean, fail: Label, full: Label) {
    const { pred, xs, known, h, b0 } = call;
    for (const [i, r] of rules.entries()) {
      const rest = rules.slice(i + 1), g = rest.length ? guards(r, known) : 0, s: At = { h, b0, vals: new Map(), call };
      const heads = (fail: Label) => args(r.head).forEach((t, k) => match(c, s, r, t, xs[k], fail, k === 0 ? known : undefined));
      stored = new Set();
      if (g) {
        const next = g > 1 ? c.label('next') : fail;
        heads(next);
        for (const t of r.chunks[0].slice(0, g - 1)) inline(c, s, r, t, next, fail, full);
        if (kept) inline(c, s, r, { type: 'con', value: '!' }, next, fail, full);
        body(c, s, r, 0, fail, full, g);
        if (g === 1) return;                              // no test in front of the cut: the others are never tried
        c.bind(next);
        continue;
      }
      if (rest.length) {
        const alt = c.i(retry(pred, rest, known));
        if (kept) c.store(c.get(G.b), alt, CHOICE.alt); else save(c, call, alt, full);
      } else if (kept) cut(c, b0);
      const before = c.binds;
      heads(fail);
      if (waits && c.binds !== before) wake(c, s, r, 0, 0, full);
      return body(c, s, r, 0, fail, full);
    }
    c.goto(fail);
  }
  function save(c: Emit, { pred, xs, h }: Call, alt: V, full: Label) {
    const b = c.add(c.get(G.b), CHOICE.size + 4 * pred.arity), env = room(c);
    c.branchOut(c.b['i32.gt_u'](b, c.i(at.log - CLAUSE)), full);
    xs.forEach((x, k) => c.store(b, x, -4 * (k + 1)));
    c.store(b, alt, CHOICE.alt);
    c.store(b, c.get(G.e), CHOICE.e);
    c.store(b, c.get(G.cp), CHOICE.cp);
    c.store(b, c.get(G.tr), CHOICE.tr);
    c.store(b, h, CHOICE.h);
    c.store(b, env, CHOICE.env);
    c.set(G.b, b);
    c.set(G.hb, h);
  }
  /** the table slot of the function that goes on with these clauses */
  function retry(pred: Predicate, rules: Rule[], known: Known): number {
    const key = [...rules.map(r => r.n), known?.kind, known && 'cell' in known ? known.cell : ''].join();
    let slot = pred.retries.get(key);
    if (slot !== undefined) return slot;
    const name = `${pred.key} or ${rules.map(r => r.n + 1)} #${pred.retries.size}`, func = p.declare(name, [], ['i32']);
    pred.retries.set(key, slot = p.tableIndex(name));
    const used = Array.from({ length: pred.arity }, (_, k) => k).filter(k => rules.some(r => !unused(r, args(r.head)[k])));
    live.set(slot, { arity: pred.arity, live: used.map(k => 4 * (k + 1)), raw: [], frame: pred.key === '$row/3' ? READS : undefined });
    later.push(() => define(func, (c, fail, full) => {
      const b = c.get(G.b), h = c.load(b, CHOICE.h), size = CHOICE.size + 4 * pred.arity;
      c.set(G.e, c.load(b, CHOICE.e));
      c.set(G.cp, c.load(b, CHOICE.cp));
      c.call(rt.undo, c.load(b, CHOICE.tr));
      const xs = Array.from({ length: pred.arity }, (_, k) => c.load(b, -4 * (k + 1)));
      choose(c, rules, { pred, xs, known, h, b0: c.add(b, -size) }, true, fail, full);
    }, true));
    return slot;
  }
  const later: (() => void)[] = [];

  function entry(pred: Predicate) {
    define(pred.func, (c, fail, full, params) => {
      const [h, ...xs] = threaded ? params : [c.get(G.h), ...params], b0 = c.get(G.b), { rules } = pred;
      for (let k = most; k < pred.arity; k++) xs.push(c.load(c.i(at.args), 4 * (k - most)));
      // One test for each call. A collection and an interrupt can enter here (Chapters 10 and 11).
      test(c, h, [...xs], full, () => c.i(p.tableIndex(pred.key)));
      if (stress) c.set(G.max, c.i(0));                   // the next call collects again
      const firsts = rules.map(r => args(r.head)[0]);
      const go = (known?: Known) => choose(c, rules.filter(r => fits(r, known)), { pred, xs, known, h, b0 }, false, fail, full);
      if (!index || rules.length < 2 || !pred.arity || firsts.every(t => t.type === 'var')) return go();
      const x = xs[0] = c.deref(xs[0]), t = c.tag(x);
      const [variable, list, constants, structures] = ['a_variable', 'a_list', 'a_constant', 'a_structure'].map(n => c.label(n));
      c.branchOut(c.eq(t, LIS), list);
      c.branchOut(c.eq(t, REF), variable);
      c.branch(c.eq(t, IMM), constants, structures);
      c.bind(list);
      go({ kind: 'list' });
      c.bind(variable);
      if (BOUND.has(pred.key)) c.b.unreachable(); else go({ kind: 'variable' });
      const among = (kind: 'constant' | 'structure', x: V, found: number[]) => {
        for (const cell of new Set(found)) {
          const yes = c.label('is'), no = c.label('not');
          c.branch(c.eq(x, cell), yes, no);
          c.bind(yes);
          go({ kind, cell });
          c.bind(no);
        }
        choose(c, rules.filter((_, i) => firsts[i].type === 'var'), { pred, xs, known: undefined, h, b0 }, false, fail, full);
      };
      c.bind(constants);
      among('constant', x, firsts.filter(t => t.type === 'con').map(constant));
      c.bind(structures);
      among('structure', c.load(x, -STR), firsts.filter(t => t.type === 'cmp' && !isList(t)).map(functor));
    });
  }
  for (const pred of preds.values()) entry(pred);
  while (later.length) later.shift()!();
  for (const pred of preds.values()) continuations(pred);
  while (later.length) later.shift()!();
  for (const key of callable) p.define(p.index(key + ' *'), (b, ...h) => {
    const c = new Emit(b, rt), goal = c.get(G.goal), { func, arity } = preds.get(key)!, first = key === './2' ? -LIS : 4 - STR;
    jump(c, func, ...h, ...given(c, WHOLE.has(key) ? [goal] : Array.from({ length: arity }, (_, k) => c.load(goal, first + 4 * k))));
  });

  // -------------------------------------------------------------------------------------------------- the host's side
  const answer = p.declare('$answer', [...head], ['i32']), noMore = p.declare('$no_more', [], ['i32']);
  p.define(answer, (b, h) => { const c = new Emit(b, rt); if (threaded) c.set(G.h, h); c.ret(c.i(1)); });
  p.define(noMore, b => { const c = new Emit(b, rt); c.ret(b.select(c.i(2), c.i(0), c.word(at.error))); });
  const exported = (name: string, params: 'i32'[], body: (c: Emit, ...xs: V[]) => V) => {
    const f = p.declare(name, params, ['i32']);
    p.define(f, (b, ...xs) => { const c = new Emit(b, rt); c.ret(body(c, ...xs)); });
    p.exportFunction(name, f);
    return f;
  };
  const reset = begin ? p.declare('$reset', [], ['i32']) : 0;
  const start = exported('start', [], c => {
    const bottom = c.i(at.choice), xs = query.map((_, i) => c.i(at.heap + 4 * i)), h = c.i(at.heap + 4 * query.length);
    for (const [offset, x] of [[CHOICE.alt, p.tableIndex('$no_more')], [CHOICE.h, at.heap], [CHOICE.tr, at.trail], [CHOICE.env, at.env + ENV.size]])
      c.store(bottom, c.i(x), offset);
    for (const [g, x] of [[G.b, at.choice], [G.hb, at.heap], [G.tr, at.trail], [G.e, at.env], [G.cp, p.tableIndex('$answer')]]) c.set(g, c.i(x));
    if (trace) c.setWord(at.noted, c.i(at.log));
    for (const [word, x] of [[at.error, 0], [at.findall, at.sides], [at.sides + FINDALL.end, at.sides + 8], [at.side, at.sides + 8], [at.want, 0], [at.collections, 0]]) c.setWord(word, c.i(x));
    if (waits) c.set(G.woken, c.i(0));
    c.set(G.max, c.i(stress ? 0 : Math.min(at.env - MARGIN, at.heap + 4 * first)));
    for (const x of xs) c.store(x, x);
    c.set(G.h, h);
    if (begin) c.call(reset);
    if (tabling) beginTables(c, at);
    return c.call(preds.get('$query/' + query.length)!.func, ...lead(h), ...given(c, xs));
  });
  exported('redo', [], c => {                              // behind an error there is nothing
    c.setWord(at.error, c.i(0));
    return c.b.call_indirect(c.load(c.get(G.b), CHOICE.alt), { sig: retrySig, table: 0, ty: 'i32' });
  });
  const tells = [...predicates.values()].some(clauses => clauses.some(({ body }) => body.some(g => keyOf(g) === '$tell/2')));
  const resume = tells ? exported('resume', [], c => c.b.call_indirect(...lead(c.get(G.h)), c.get(G.cp), { sig: contSig, table: 0, ty: 'i32' })) : undefined;
  exported('heap', [], c => c.b['i32.sub'](c.get(G.h), c.i(at.heap)));
  /** the first answer n times over, for measurements */
  exported('bench', ['i32'], (c, n) => {
    const loop = c.label('loop', ['i32', 'i32'], true), out = c.label('out');
    c.goto(loop, n, c.i(0));
    const [k, sum] = c.bind(loop);
    c.need(k, out);
    const [result] = resume === undefined ? [c.call(start)] : c.loop('piece', [c.call(start)], ([x], done) => { c.need(c.eq(x, 3), done); return [c.call(resume)]; });
    c.goto(loop, c.add(k, -1), c.add(sum, result));
    c.seal(loop);
    c.bind(out);
    return sum;
  });

  if (collect) collector(p, rt, at, { waiting: waits ? waiting : undefined, collect: reclaim, query: query.length, full: out.full, first, stress, watch }); else p.define(reclaim, b => b.ret(b['i32.const'](0)));
  live.set(p.tableIndex('$answer'), { arity: 0, live: [], raw: [] });
  if (needs) p.datas.push(...tables(symbols, slots, at, needs === 'texts', none));
  if (captures) p.datas.push({ at: at.tables + TABLES.slots, bytes: new Uint8Array(new Int32Array([p.table.length]).buffer) });
  const images = begin ? [begin.store, ...changing ? [begin.procs()] : []] : [], [, ...copies] = close(slotTable(live, p.table.length, at.info, stress, captures), ...images);
  // A run changes the store and makes new names. So `start` puts the clauses of the text back, and forgets what the last run knew about its own names.
  if (begin) p.define(reset, b => {
    const c = new Emit(b, rt), end = at.readers - LAST;
    images.forEach((bytes, i) => {
      const to = [at.store, at.procs][i];
      c.loop('word', [c.i(0)], ([o], out) => { c.branchOut(c.eq(o, bytes.length), out); c.store(c.add(o, to), c.load(c.add(o, copies[i]))); return [c.add(o, 4)]; });
    });
    if (changing) {
      const known = c.add(c.word(at.nextRow), at.procs - at.symbols);
      c.loop('name', [c.i(at.procs + images[1].length)], ([a], out) => { c.branchOut(c.eq(a, known), out); c.store(a, c.i(0)); return [c.add(a, 4)]; });
    }
    c.setWord(end + REC.size, c.i(1));
    c.setWord(end + REC.left, c.i(at.store + begin.store.length - FREE));
    c.ret(c.i(0));
  });
  const { module, ir, features, names } = p.finish();
  ir.apply(tk.seq(tk.std.verifySSA, verifyMid));
  return { program: { module, ir, features }, symbols, query, unknown: [...unknown], waits, names: { functions: names, slots: p.table }, at };
}
