// Goals that wait until a variable has a value: freeze/2, dif/2 and when/2 (the clauses are in library.ts). A variable with
// goals is the second cell of a record, which is an ordinary structure for everybody else:
//
//   p - 4   '$woken'/3     p   the variable     p + 4   its goals     p + 8   the next record
//
// As long as it has no value, its cell contains `own(p)`, a word that stands nowhere else: everywhere else the variable is a
// plain reference to p. When it gets a value, `assign` notes `p | GOT` on the trail and sets the register `woken`. Compiled code
// looks at this register behind each head and each goal in line that can give a value, and calls `$wake` with the records
// of all variables that have got one. The design is in CTK-PROLOG-005.
import type { AnyValue as V } from '@go-go-golems/compiler-toolkit';
import type { ProgramBuilder } from '@go-go-golems/ctk-mid';
import { LIS, REF, STR, WAIT } from './cells.ts';
import type { Symbols, Term, Var } from './cells.ts';
import { cmp } from './cells.ts';
import { args, keyOf, vars } from './clauses.ts';
import type { Rule } from './clauses.ts';
import type { Compiled } from './compile.ts';
import type { Engine } from './engines.ts';
import { ADDED, Emit, G, GOT, hop, library, own } from './machine.ts';
import type { areas, Runtime } from './machine.ts';

export interface Wait {
  /** (variable, goal) -> 1. The goal runs when the variable gets a value. New cells come from G.h */
  wait: number;
  /** (term) -> the goals of a variable, or [] */
  waiting: number;
  /** (term, term) -> [] if they are equal, `different` if they can never be, or [V|T]: the first variable that would get a value, and this value; or 0 after an error */
  unifier: number;
  /** () -> the records of the variables with goals that have got a value since the last time, each with the next one, or [] */
  woken: number;
}
/** what the collector does for variables with goals */
export interface Waiting {
  /** Is the word the content of a variable with goals? Words of this kind with an address outside of the heap are something else */
  isOwn(c: Emit, x: V): V;
  /** the record of the variable at p, as a structure */
  record(c: Emit, p: V): V;
  /** An entry of the trail stays, whose cell r is marked. Going back turns it into a variable with goals again, so the whole record has to be there */
  stays(c: Emit, entry: V, r: V, mark: (x: V) => void): void;
  /** Do for one entry what going back does. */
  back(c: Emit, entry: V): void;
}
const GOALS = 4, NEXT = 8;

/** If goals can wait, this also defines `$deref` and `$undo`. */
export function wait(p: ProgramBuilder, rt: Runtime, at: ReturnType<typeof areas>, symbols: Symbols): { f: Wait; waiting: Waiting } {
  const { f, define } = library<Wait>(p, rt, { wait: ['$wait', 2], waiting: ['$waiting', 1], unifier: ['$unifier', 2], woken: ['$woken', 0] });
  const NIL = symbols.constant('[]'), RECORD = () => symbols.functor('$woken', 3), AND = () => symbols.functor('$and', 2);
  const plain = (c: Emit, v: V) => c.eq(c.load(v), v), push = (c: Emit, entry: V) => { const tr = c.get(G.tr); c.store(tr, entry); c.set(G.tr, c.add(tr, 4)); };

  const back = (c: Emit, entry: V) => {
    const kind = c.tag(entry), r = c.b['i32.and'](entry, c.i(-4)), [reset, other, got, added, done] = ['reset', 'other', 'got', 'added', 'done'].map(n => c.label(n));
    c.branch(kind, other, reset);
    c.bind(reset); c.store(r, r); c.goto(done);
    c.bind(other); c.branch(c.eq(kind, GOT), got, added);
    c.bind(got); c.store(r, own(c, r)); c.store(r, c.i(NIL), NEXT); c.goto(done);
    c.bind(added); c.store(r, c.load(c.load(r), 4 - STR)); c.goto(done);        // the old goals are the first argument of the new ones
    c.bind(done);
  };
  if (rt.waits) {
    p.define(rt.deref, (b, first) => {                    // first is a reference
      const c = new Emit(b, rt), loop = c.label('loop', ['i32'], true), [value, more, free] = ['value', 'more', 'free'].map(n => c.label(n));
      c.goto(loop, first);
      const [x] = c.bind(loop), y = c.load(x);
      c.branchOut(c.eq(x, y), free);
      c.branch(c.tag(y), value, more);
      c.bind(more); c.goto(loop, y);
      c.seal(loop);
      c.bind(value); c.ret(b.select(x, y, c.eq(y, own(c, x))));
      c.bind(free); c.ret(x);
    });
    p.define(rt.undo, (b, mark) => {
      const c = new Emit(b, rt);
      c.loop('entry', [c.get(G.tr)], ([t], out) => {
        c.branchOut(b['i32.le_u'](t, mark), out);
        const a = c.add(t, -4);
        back(c, c.load(a));
        return [a];
      });
      c.set(G.tr, mark);
      c.set(G.woken, c.i(0));
      c.ret(c.i(0));
    });
  }

  define('wait', (c, x, goal) => {
    const v = c.deref(x), h = c.get(G.h), [first, more, old, done] = ['first', 'more', 'old', 'done'].map(n => c.label(n));
    c.branch(plain(c, v), first, more);
    c.bind(first);                                        // the plain variable refers to the younger one in the record from now on
    [c.i(RECORD()), own(c, c.add(h, 4)), goal, c.i(NIL)].forEach((x, i) => c.store(h, x, 4 * i));
    c.set(G.h, c.add(h, 16));
    c.assign(v, c.add(h, 4));
    c.goto(done);
    c.bind(more);
    [c.i(AND()), c.load(v, GOALS), goal].forEach((x, i) => c.store(h, x, 4 * i));
    c.set(G.h, c.add(h, 12));
    c.store(v, c.add(h, STR), GOALS);
    c.branch(c.b['i32.lt_u'](v, c.get(G.hb)), old, done);
    c.bind(old); push(c, c.add(v, GOALS + ADDED)); c.goto(done);
    c.bind(done);
    c.ret(c.i(1));
  });
  define('waiting', (c, x0) => {
    const x = c.deref(x0), some = c.label('some'), none = c.label('none');
    c.need(c.eq(c.tag(x), REF), none);
    c.branch(plain(c, x), none, some);
    c.bind(some); c.ret(c.load(x, GOALS));
    c.bind(none); c.ret(c.i(NIL));
  });
  // Every variable that gets a value is noted, such that all of them can be reset, and the first note is the first equation.
  define('unifier', (c, x, y) => {
    const h = c.get(G.h), mark = c.get(G.tr), hb = c.get(G.hb), [thrown, equal, some, none] = ['thrown', 'equal', 'some', 'none'].map(n => c.label(n));
    c.set(G.hb, h);
    const yes = c.call(rt.unify, x, y);
    c.branchOut(c.word(at.error), thrown);                // the work stack was full: B and HB are those of the catcher
    c.set(G.hb, hb);
    c.need(yes, none);
    c.branchOut(c.eq(c.get(G.tr), mark), equal);
    c.goto(some);
    c.bind(some);
    const v = c.b['i32.and'](c.load(mark), c.i(-4));
    c.store(h, v); c.store(h, c.load(v), 4);
    c.set(G.h, c.add(h, 8));
    c.call(rt.undo, mark);
    c.ret(c.add(h, LIS));
    c.bind(equal); c.ret(c.i(NIL));
    c.bind(none); c.call(rt.undo, mark); c.ret(c.i(symbols.atom('different')));
    c.bind(thrown); c.ret(c.i(0));
  });
  define('woken', c => {
    const first = c.get(G.woken), [, list] = c.loop('entry', [c.get(G.tr), c.i(NIL)], ([t, list], out) => {
      c.branchOut(c.eq(t, first), out);
      const a = c.add(t, -4), entry = c.load(a), next = c.label('next', ['i32']), got = c.label('got');
      c.branch(c.eq(c.tag(entry), GOT), got, hop(c, next, list));
      c.bind(got);
      c.store(entry, list, NEXT - GOT);
      c.goto(next, c.add(entry, STR - GOT - 4));
      return [a, c.bind(next)[0]];
    });
    c.set(G.woken, c.i(0));
    c.ret(list);
  });

  const waiting: Waiting = {
    isOwn: (c, x) => { const a = c.b['i32.and'](c.b['i32.shr_u'](x, c.i(2)), c.i(-4)); return c.b['i32.and'](c.eq(c.b['i32.and'](x, c.i(15)), WAIT), c.b['i32.lt_u'](c.add(a, -at.heap), c.i(at.env - at.heap))); },
    record: (c, p) => c.add(p, STR - 4),
    stays(c, entry, r, mark) {
      const got = c.label('got'), done = c.label('done');
      c.branch(c.eq(c.tag(entry), GOT), got, done);
      c.bind(got); mark(waiting.record(c, r)); c.goto(done);
      c.bind(done);
    },
    back,
  };
  return { f, waiting };
}

// ------------------------------------------------------------------------------------------------ the way out of a clause
/** What the clause still needs in front of goal j of chunk k, if goals run there that it does not contain. */
export interface Rest {
  /** variables that are not in the environment of the clause */
  words: Var[];
  /** Does it need the choice point that a cut goes back to? Behind a call this is in the environment of the clause */
  barrier: boolean;
  /** Is nothing left to do? */
  ends: boolean;
}
export function rest({ head, chunks, level }: Rule, k: number, j: number): Rest {
  const names = (terms: Term[]) => new Set(terms.flatMap(t => [...vars(t)])), done = [head, ...chunks.slice(0, k).flat()], chunk = chunks[k], left = chunk.slice(j);
  const later = names([...left, ...chunks.slice(k + 1).flat()]), stored = names(k ? done : []);
  return {
    words: [...names([...k ? [] : done, ...chunk.slice(0, j)])].filter(v => later.has(v) && !stored.has(v)),
    barrier: k === 0 && (level !== undefined || left.some(g => ['!/0', '$barrier/1'].includes(keyOf(g)))),
    ends: k === chunks.length - 1 && !left.length,
  };
}

// ------------------------------------------------------------------------------------------------ the host's side
/** Can the terms become equal? They have been read from memory, where a variable is its name. */
function canMeet(x: Term, y: Term): boolean {
  const values = new Map<string, Term>(), value = (t: Term): Term => { while (t.type === 'var' && values.has(t.name)) t = values.get(t.name)!; return t; };
  for (const work: [Term, Term][] = [[x, y]]; work.length;) {
    const [s, t] = work.pop()!.map(value);
    if (s.type === 'var') { if (t.type !== 'var' || t.name !== s.name) values.set(s.name, t); }
    else if (t.type === 'var') values.set(t.name, s);
    else if (keyOf(s) !== keyOf(t) || s.type !== t.type || s.type === 'con' && t.type === 'con' && s.value !== t.value) return false;
    else args(s).forEach((a, i) => work.push([a, args(t)[i]]));
  }
  return true;
}
/** the goals of a record, from the first to the last */
const listed = (t: Term): Term[] => { const out: Term[] = []; for (; keyOf(t) === '$and/2'; t = args(t)[0]) out.push(args(t)[1]); return [...out, t].reverse(); };
/**
 * The goals that still wait at an answer, as far as the query's variables lead to them: `freeze(X, G)`, `dif(X, Y)` and `when(C, G)`.
 * The answer holds only if they do. Variables have the names that `solutions` gives them.
 */
export function waiting(c: Compiled, engine: Engine): Term[] {
  const out: Term[] = [], seen = new Set<string>();
  if (!c.waits) return out;
  const dv = engine.memory(), word = (a: number) => dv.getInt32(a, true), once = (name: string) => !seen.has(name) && !!seen.add(name);
  const terms = c.query.map((_, i) => c.symbols.read(dv, c.at.heap + 4 * i));
  for (const t of terms) for (const { name } of vars(t)) {                       // `terms` grows: the goals have variables, too
    const p = Number(name.slice(2));
    if (!once(name) || word(p) === p) continue;
    for (const g of listed(c.symbols.read(dv, word(p + GOALS)))) {
      const [x, y, z] = args(g), found = g.type === 'cmp' && (g.name === '$freeze' ? cmp('freeze', x, y)
        : x.type !== 'var' || !once('done ' + x.name) ? undefined : g.name === '$when' ? cmp('when', y, z) : canMeet(y, z) ? cmp('dif', y, z) : undefined);
      if (found) { out.push(found); terms.push(found); }
    }
  }
  return out;
}
