import assert from 'node:assert/strict';
import { answers, engines, readProgram, solutions, Uncaught, write, writeCanonical, writeq } from '../src/index.ts';
import type { Clause, Options, Tell, Term, Var } from '../src/index.ts';
import { cmp, con } from '../src/cells.ts';
import { args, keyOf, vars } from '../src/clauses.ts';
import { watched } from './collector.ts';
import type { Seen } from './collector.ts';
import { CHECKS, large, stress } from './conform.ts';
import { hasCycle, load, Prolog, reference, show, text } from './reference.ts';
import { smaller } from './smaller.ts';
import { renamed, shown, together } from './together.ts';
import type { Program } from './smaller.ts';
import { contents } from './store.ts';

/** mulberry32. (seed * 1103515245 + 12345 in doubles loses low bits, and soon repeats 10,466 numbers.) */
export function numbers(seed: number): () => number {
  return () => {
    seed = seed + 0x6d2b79f5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 2 ** 32;
  };
}

/** Programs in layers: a predicate calls only those below it, so every run ends. Heads and goals have nested terms. */
function random(seed: number) {
  const next = numbers(seed);
  const int = (n: number) => Math.floor(next() * n), pick = <T>(xs: readonly T[]): T => xs[int(xs.length)];
  const list = <T>(n: number, f: () => T): T[] => Array.from({ length: n }, f);
  let id = 0;
  const variable = (name: string) => ({ type: 'var', name, id: --id, ref: null }) as unknown as Var;
  function program() {
    const clauses: Clause[] = [], arity: Record<string, number> = {};
    for (let l = 0; l < 4; l++) for (const p of ['p', 'q']) {
      const n = arity[p + l] = 1 + int(3), count = 1 + int(4);
      for (let j = 0; j < count; j++) {
        const vs = ['X', 'Y', 'Z', 'U', 'W'].map(variable);
        const term = (d: number): Term => {
          const x = next();
          if (x < .45) return pick(vs);
          if (x < .7 || !d) return con(pick([1, 2, 'a']));
          return cmp(x < .85 ? pick(['f', 'g']) : '.', term(d - 1), term(d - 1));
        };
        const look = () => cmp(pick(['var', 'nonvar', 'atom', 'integer']), pick(vs));
        const goal = (d: number): Term => {
          const x = next(), g = () => goal(d - 1);
          if (l === 0 || x < .2) return pick([() => cmp('=', term(1), term(2)), look, look, () => con('true'), () => con('!')])();
          if (d && x < .27) return cmp(';', g(), g());
          if (d && x < .36) return cmp(';', cmp('->', g(), g()), g());
          if (d && x < .4) return cmp('\\+', g());
          const q = pick(['p', 'q']) + int(l);
          return cmp(q, ...list(arity[q], () => term(2)));
        };
        const fails = l > 0 && j === 0 && count > 1 && next() < .3;                    // only the clauses behind it read the arguments
        clauses.push({ head: cmp(p + l, ...list(n, () => fails ? variable('_') : term(3))), body: [...list(int(l ? 5 : 3), () => goal(2)), ...fails ? [cmp('=', con(1), con(2))] : []] });
      }
    }
    const vs = [variable('A'), variable('B')], args = list(arity.p3, () => pick([...vs, con(1)]));
    return { clauses, goals: [cmp('p3', ...args)], vars: [...new Set(args)].filter((t): t is Var => t.type === 'var') };
  }
  return { next, pick, program };
}

const OPTIONS: readonly Options[] = [{}, { heapTop: 'global' }, { index: false }, { shallow: false }, { collect: false }];
/** What an engine may say if the run has built a term that contains itself. Nothing else is a reason to leave a program out: `out of bounds` is what a freed cell leads to. */
const CYCLE = /contains itself|call stack/;
/** what was compared, why other programs were left out, and the collections of an engine that compares them, too (the option `watch`) */
export interface Compared { compared: number; answers: number; errors: number; skipped: Record<string, number>; seen: Seen }
const nothing = (): Compared => ({ compared: 0, answers: 0, errors: 0, skipped: {}, seen: { collections: 0, cells: 0, kept: 0 } });
const skip = ({ skipped }: Compared, why: string): void => { skipped[why] = (skipped[why] ?? 0) + 1; };

/** The interpreter and the collector gain nothing from the optimizer, and with its checks the optimizer takes most of the time. */
const optimizing = (engine: string, { watch }: Options) => engine !== 'mid' && !watch && !CHECKS;
/** So many programs are compiled as one: they have their options from the first of them. */
const TOGETHER = 10;
/** The items in groups. What a group has in common is worked out from its first item. */
function* groups<T>(items: Iterable<T>): Generator<T[]> {
  let group: T[] = [];
  for (const x of items) if (group.push(x) === TOGETHER) { yield group; group = []; }
  if (group.length) yield group;
}
/** Compare `count` programs with the book's machine: all answers, in order. */
export function compare(engine: keyof typeof engines, seed: number, count: number, more: Options = {}): Compared {
  const r = random(seed), out = nothing();
  const programs = Array.from({ length: count }, (_, i) => {
    const { clauses, goals } = r.program(), p = renamed(clauses, goals, `_${i}`);
    return { ...p, want: reference(p.clauses, p.goals, shown(p.goals), 40), options: r.pick(OPTIONS), optimized: r.next() < .6 && optimizing(engine, more) };
  });
  for (const group of groups(programs)) {
    const [{ options, optimized }] = group, ps = group.filter(p => p.want || skip(out, 'the reference gives up'));
    if (!ps.length) continue;
    const { compiled: c, ask, values } = together(ps.flatMap(p => p.clauses), ps.map(p => p.goals), { ...stress, ...options, ...more }, optimized ? undefined : false);
    const e = more.watch ? watched(c, out.seen) : engines[engine](c.program, c.at.end);
    try {
      for (const [k, { clauses, want }] of ps.entries()) {
        let got: string[];
        try { got = answers(c, ask(e, k), 40).map(a => text(values(a))); }
        catch (x) { const { message } = x as Error; if (!CYCLE.test(message)) throw x; skip(out, message); continue; }
        assert.deepEqual(got, want, `${engine} ${JSON.stringify(options)}${optimized ? ' optimized' : ''}\n${show(clauses)}`);
        out.compared++;
        out.answers += got.length;
      }
    } finally { e.close(); }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------- goals that are terms
/** Programs in layers again, as texts, with goals that are terms, call/N, built-in predicates, output, missing predicates, errors, catch/3, findall/3, a recursion r/3, and answers s/1 that wait. */
export function sources(next: () => number): () => { source: string; goal: string } {
  const int = (n: number) => Math.floor(next() * n), pick = <T>(xs: readonly T[]): T => xs[int(xs.length)];
  const list = (n: number, f: () => string) => Array.from({ length: n }, f);
  const vs = ['X', 'Y', 'Z', 'U'], arity: Record<string, number> = {};
  let fresh = 0;
  const term = (d: number): string => {
    const x = next();
    if (x < .45) return pick(vs);
    if (x < .75 || !d) return pick(['1', '2', 'a', 'b']);
    return x < .9 ? `f(${term(d - 1)}, ${term(d - 1)})` : `[${term(d - 1)}|${term(d - 1)}]`;
  };
  const simple = [() => `${pick(vs)} = ${term(2)}`, () => '!', () => '!', () => `( integer(X) -> ${pick(vs)} is X + 1 ; true )`, () => '( integer(Y), Y > 1 ; atom(Y) )', () => 'fail',
    ...[0, 1].map(() => () => `${pick(['var', 'nonvar', 'atom', 'integer', 'atomic'])}(${pick(vs)})`)];
  const expression = (d: number): string => {
    const x = next();
    if (!d || x < .4) return pick(['0', '1', '2', '3', '40', ...vs, ...vs]);
    return x < .47 ? pick(['a', 'foo(1, 2)', '- a', '(9999 * 9999)', 'f(X)', '- X']) : `(${expression(d - 1)} ${pick(['+', '-', '*', '//', 'mod', 'rem'])} ${expression(d - 1)})`;
  };
  const comparison = () => `${expression(1)} ${pick(['<', '=:=', '>=', '=\\='])} ${expression(1)}`;
  /**
   * A goal of a built-in predicate. Mostly a test in front of it makes sure that it gets what it needs, or nearly every program would
   * end with an error. The order of two variables without a value is left to each system, so only ground terms are ordered.
   */
  const v = () => pick(vs), when = (test: string, goal: string) => `( ${test} -> ${goal} ; true )`, sure = (test: string, goal: string) => next() < .93 ? when(test, goal) : goal;
  const items = () => `[${list(int(5), () => pick([v(), '1', '2', 'a', 'b', 'f(a, 1)'])).join(', ')}]`, name = () => pick(['f', 'a', 'b', '1']);
  const builtins = [
    () => { const a = term(2), b = term(2); return when(`ground(${a}-${b})`, next() < .5 ? `compare(O, ${a}, ${b}), ${v()} = O` : `${a} ${pick(['@<', '@>', '@=<', '@>='])} ${b}`); },
    () => `${term(2)} ${pick(['==', '\\==', '\\='])} ${term(2)}`,
    () => { const l = items(); return when(`ground(${l})`, `sort(${l}, ${pick([v(), v(), items()])})`); },
    () => { const x = v(); return next() < .5 ? sure(`nonvar(${x})`, `functor(${x}, ${v()}, ${v()})`) : `functor(_, ${name()}, 0), ${sure(`var(${x})`, `functor(${x}, ${pick(['f', 'a'])}, ${pick(['0', '1', '2', '3'])})`)}`; },
    () => { const x = v(); return sure(`compound(${x})`, `arg(${pick(['0', '1', '1', '2', '2', '3'])}, ${x}, ${term(1)})`); },
    () => { const x = v(); return next() < .5 ? sure(`nonvar(${x})`, `${x} =.. ${v()}`) : `${v()} =.. ${pick([`[f|${items()}]`, `[f, ${term(1)}, ${term(1)}]`, `[${name()}]`])}`; },
    () => `copy_term(${term(2)}, ${pick([v(), v(), term(2)])})`,
    () => `unify_with_occurs_check(${term(2)}, ${term(2)})`,
    () => `${pick(['ground', 'compound', 'callable', 'number', 'atomic'])}(${v()})`,
    () => { const t = term(2); return when(`ground(${t})`, `${pick(['write', 'writeq', 'print', 'write_canonical'])}(${t})`); },
    () => { const x = v(); return sure(`integer(${x})`, `${v()} is ${pick(['abs', 'sign', '+'])}(${x}) ${pick(['+', '*', 'div'])} ${pick([`min(${x}, 3)`, `max(${x}, 1)`, '2'])}`); },
  ];
  /** Predicates of a library in the textbook's system. A list without an end can have endless answers, so only one argument is unknown. */
  const lists = [
    () => next() < .5 ? `append(${v()}, ${v()}, ${items()})` : `append(${items()}, ${items()}, ${v()})`,
    () => `member(${term(1)}, ${items()})`, () => `length(${items()}, ${pick([v(), '2'])})`, () => `reverse(${items()}, ${pick([v(), items()])})`, () => `select(${term(1)}, ${items()}, ${v()})`,
    () => `maplist(${pick(['atom', 'var', '=(X)', 'p0', 'q0'])}, ${items()})`, () => `maplist(${pick(['=', 'compare(<)', 'p0', 'copy_term'])}, ${items()}, ${v()})`,
  ];
  /** A program with one of these can make every name. If it also runs terms as goals, all of the library is compiled with it, which takes time. */
  const texts = [
    () => { const x = v(); return sure(`atom(${x})`, pick([`atom_length(${x}, ${pick([v(), '1'])})`, `atom_chars(${x}, ${pick([v(), items()])})`, `atom_codes(${x}, ${v()})`, `char_code(${x}, ${v()})`])); },
    () => { const x = v(); return sure(`var(${x})`, pick([`atom_chars(${x}, [${name() === '1' ? 'b' : 'a'}, b])`, `atom_codes(${x}, [97])`, `char_code(${x}, 98)`, `number_chars(${x}, ['1', '2'])`])); },
    () => { const x = v(); return sure(`integer(${x})`, `number_chars(${x}, ${pick([v(), items()])})`); },
  ];
  /** the built-in predicates of the program: a few, because each one makes it larger */
  let some: (() => string)[] = [];
  /** a goal of layer l with at most d constructs around each other */
  const goal = (l: number, d: number): string => {
    if (next() < .1) return pick(some)();
    const x = next(), g = () => goal(l, d - 1), v = 'G' + ++fresh;
    /** a goal whose cuts are local: often with something behind the cut */
    const own = () => next() < .4 ? `${next() < .4 ? '!' : g()}, ${g()}` : g();
    if (x < .13) return pick(simple)();
    if (x < .16) return next() < .5 ? `${pick(vs)} is ${expression(2)}` : comparison();
    if (x < .18) return `throw(${pick(['a', term(1), term(2)])})`;
    // The goal of a catch/3 is often a plain call, which leaves choices open, and what stands behind it throws, too.
    if (d && x < .22) return `catch(( ${next() < .4 ? goal(l, 0) : own()} ), ${pick(['a', term(1), 'error(E, _)', 'E', '_'])}, ( ${g()} ))${next() < .3 ? `, ${goal(l, 0)}` : ''}`;
    if (d && x < .25) return `findall(${term(1)}, ( ${own()} ), ${pick([...vs, 'L', term(1)])})`;
    if (d && x < .28) return `( ${g()} ; ${g()} )`;
    if (d && x < .36) return `( ${own()} -> ${g()} ; ${g()} )`;
    if (d && x < .39) return `( ${own()} -> ${g()} )`;
    if (d && x < .44) return `\\+ ( ${own()} )`;
    if (d && x < .48) return `( ${g()}, ${g()} )`;
    if (d && x < .53) return `call(( ${own()} ))`;
    if (d && x < .57) return `once(( ${own()} ))`;
    if (d && x < .67) return `( ${v} = ( ${own()} ), ${pick([`call(${v})`, v, `once(${v})`, `\\+ ${v}`, `( ${v}, ${g()} ; ${g()} )`, `call(( ${g()}, ${v} ))`])} )`;
    if (d && x < .685) return `call(( ${g()}, ${v} = ( ${g()} ), ${v} ))`;
    if (d && x < .70) return `( ${v} = ${pick(['!', '1', 'fail', '( true, 1 )', '( ! ; true )'])}, ${pick(['call', 'once', '\\+ '])}(( ${g()}, ${v}${next() < .5 ? ', ' + g() : ''} )) )`;
    if (d && x < .71) return `call(${pick(["','", ';', '->'])}, ${g().replace(/^(!)$/, '($1)')}, ( ${g()} ))`;
    if (x < .72) return pick(['nosuch(X)', 'throw(X)', 'throw(oops(X, Y))', 'call(( true, 1 ))', 'call(nosuch, X)', 'call(Z)', 'call(Z, X)', 'X']);
    if (!l) return pick(['true', `${pick(vs)} = ${term(1)}`]);
    if (l === 3 && next() < .2) return `r(${1 + int(8)}, ${term(1)}, ${term(1)})`;
    const q = pick(['p', 'q']) + int(l), n = arity[q], k = x < .82 ? int(n + 1) : n, all = list(n, () => term(1));
    return x < .82 ? `call(${[k ? `${q}(${all.slice(0, k).join(', ')})` : q, ...all.slice(k)].join(', ')})` : `${q}(${all.join(', ')})`;
  };
  return () => {
    const out: string[] = [];
    some = [pick(builtins), pick(next() < .5 ? builtins : lists), pick(next() < .1 ? texts : builtins)];
    for (let l = 0; l < 4; l++) for (const p of ['p', 'q']) {
      const n = arity[p + l] = 1 + int(3);
      // First a clause that calls something and fails: only the clauses behind it read what it leaves alone.
      if (next() < .25) out.push(`${p + l}(${list(n, () => pick(['_', '_', ...vs])).join(', ')}) :- ${list(1 + int(3), () => goal(l, 1)).join(', ')}, fail.`);
      for (let j = 1 + int(3); j > 0; j--)
        out.push(`${p + l}(${list(n, () => term(2)).join(', ')})${next() < .25 ? '' : ' :- ' + [...next() < .15 ? [comparison(), '!'] : [], ...list(1 + int(l ? 4 : 2), () => goal(l, 3))].join(', ')}.`);
    }
    // Most of the recursion only builds terms, on the way down and on the way back, so that it seldom fails at once.
    const several = (n: number) => list(int(n), () => next() < .3 ? goal(2, 1) : `${pick(vs)} = ${term(2)}`), head = (x: string) => next() < .8 ? x : term(1);
    out.push(`r(0, ${head('X')}, ${head('Y')}).`, `r(N, ${head('X')}, ${head('Y')}) :- ${['N > 0', ...next() < .5 ? ['!'] : [], 'M is N - 1', ...several(2), `r(M, ${term(2)}, ${term(2)})`, ...several(3)].join(', ')}.`);
    // Answers of findall/3 wait while the run goes back into a catch/3, and there it throws. What s/1 collects is always an answer of the program.
    const caught = (d: number): string => `catch(( ${pick(vs)} = ${term(1)} ; ${d && next() < .5 ? caught(d - 1) : goal(1, 1)} ; ${pick(['throw(a)', 'X is a', goal(1, 1)])} ), ${pick(['_', 'a', 'E'])}, ( ${goal(1, 1)} ))`;
    out.push(`s(L) :- findall(${term(2)}, ( ${next() < .3 ? `${goal(1, 1)}, ` : ''}${caught(1)}${next() < .3 ? `, ${caught(0)}` : ''} ), L).`);
    return { source: out.join('\n'), goal: `( s(A) ; p3(${['A', 'B', 'C'].slice(0, arity.p3).join(', ')}) )` };
  };
}

const conjunction = (goals: Term[]): Term => goals.length ? goals.reduceRight((y, x) => cmp(',', x, y)) : con('true');
/** the goals, and the values of all their variables in one term, because the reference leaves unbound variables out of its answers */
const collected = (goals: Term[]): Term[] => [...goals, cmp('=', { type: 'var', name: 'R', ref: null }, cmp('r', ...new Set(goals.flatMap(g => [...vars(g)]))))];
export function written({ clauses, goals }: Program): string {
  return [...clauses.map(c => writeq(c.body.length ? cmp(':-', c.head, conjunction(c.body)) : c.head) + '.'), '?- ' + writeq(conjunction(goals)) + '.'].join('\n');
}
const most = 30;
/** what the textbook's complete system answers and writes, or a reason why there is nothing to compare */
export function expected(p: Program): string[] | string {
  const system = new Prolog.System({ limit: 20000 }), goals = collected(p.goals), lines = written({ ...p, goals }).split('\n?- ');
  try { system.load(':- use_module(library(lists)).\n' + (p.clauses.length ? lines[0] : '')); } catch { return 'refused by the reference'; }
  let run: ReturnType<typeof system.ask>;
  try { run = system.ask(lines.at(-1)!, { answers: most }); } catch (e) { if (!/cyclic term/.test((e as Error).message)) throw e; return 'a term that contains itself'; }
  if (run.end === 'stopped') return 'no end';
  const values = run.answers.map(a => a.filter(([name]) => name === 'R').map(([, t]) => t));
  if (values.flat().some(hasCycle)) return 'a term that contains itself';
  const error = run.end === 'error' ? ['error ' + text([run.error])] : [];
  // The textbook gives the predicates of its module lists other names in the goals of a program, and an error can show such a goal.
  return error.some(e => e.includes('…')) ? 'a term that contains itself' : [...values.map(text), ...error, ...run.output ? ['writes ' + run.output] : []].map(x => x.replace(/'lists:(\w+)'/g, '$1'));
}
/** what the compiled programs answer and write, `trap` at the end if the engine stops one, or a reason why there is nothing to compare */
export function found(ps: readonly Program[], engine: string, options: Options, optimized: boolean, seen?: Seen): (string[] | string)[] {
  const { compiled: c, ask, values } = together(ps.flatMap(p => p.clauses), ps.map(p => collected(p.goals)), { ...stress, ...options }, optimized ? undefined : false), last = (xs: Term[]) => text(values(xs).slice(-1));
  const e = options.watch ? watched(c, seen) : engines[engine](c.program, c.at.end);
  try {
    return ps.map((_, k) => {
      let output = '';
      const tell: Tell = (how, t) => { output += how === 'write' ? write(t) : how === 'writeq' ? writeq(t) : writeCanonical(t); }, writes = () => output ? ['writes ' + output] : [];
      try { return [...answers(c, ask(e, k), most, tell).map(last), ...writes()]; }
      catch (x) {
        if (x instanceof Uncaught) return [...x.found.map(last), 'error ' + text([x.term]), ...writes()];
        const { message } = x as Error;
        return CYCLE.test(message) ? message : ['trap ' + message];
      }
    });
  } finally { e.close(); }
}
/** the outcome without the second argument of error/2, which the standard leaves open */
const same = (xs: string[]) => xs.map(x => x.replace(/^error error\((.*),[^,]*\)$/, 'error error($1)')).join(' ; ');

/** a kind of random programs, and what the reference and the compiled program answer */
interface Kind { sources: typeof sources; expected: typeof expected; found: typeof found }
/** Compare `count` programs with the textbook's complete system: all answers in order, and the error. A difference is reported with a small program. */
export const compareGoals = (engine: string, seed: number, count: number, more: Options = {}): Compared => compareWith({ sources, expected, found }, engine, seed, count, more);
function compareWith({ sources, expected, found }: Kind, engine: string, seed: number, count: number, more: Options): Compared {
  const next = numbers(seed), program = sources(next), out = nothing();
  const programs = Array.from({ length: count }, (_, i) => {
    const { source, goal } = program(), p = renamed(readProgram(source).clauses, readProgram(`q :- ${goal}.`).clauses[0].body, `_${i}`);
    return { i, p, want: expected(p), options: { ...OPTIONS[Math.floor(OPTIONS.length * next())], ...more } as Options, optimized: next() < .5 && optimizing(engine, more) };
  });
  for (const group of groups(programs)) {
    const [{ options, optimized }] = group, able = group.filter(({ want }) => typeof want !== 'string' || skip(out, want));
    for (const [k, got] of (able.length ? found(able.map(({ p }) => p), engine, options, optimized, out.seen) : []).entries()) {
      const { i, p } = able[k], want = able[k].want as string[];
      if (typeof got === 'string') { skip(out, got); continue; }
      if (same(got) !== same(want)) {
        const trapped = (xs: string[]) => !!xs.at(-1)?.startsWith('trap'), both = (p: Program) => {
          const want = expected(p), [got] = typeof want === 'string' ? [want] : found([p], engine, options, optimized);
          return typeof want === 'string' || typeof got === 'string' ? undefined : { want, got };
        };
        const least = smaller(p, p => { const r = both(p); return !!r && trapped(r.got) === trapped(got) && same(r.got) !== same(r.want); }), alone = both(least);
        const r = alone && same(alone.got) !== same(alone.want) ? alone : { want, got };        // otherwise it is only wrong together with the others
        assert.fail(`${engine}, program ${i} of seed ${seed}, ${JSON.stringify(options)}${optimized ? ' optimized' : ''}\n${written(least)}\nwant ${same(r.want)}\ngot  ${same(r.got)}`);
      }
      out.compared++;
      out.answers += got.filter(x => !x.startsWith('writes ')).length;
      if (got.some(x => x.startsWith('error '))) out.errors++;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------- programs that change themselves
/** `d/1`, `e/2` and `c/0` can change, `n/1` appears while a program runs, `p/1` and `q/2` are fixed. One feature stands inside the other, with several answers on both sides. */
const DYNAMIC = ['d/1', 'e/2', 'c/0'];
/** also with the names that they have as one of many programs */
const dynamic = (clauses: readonly Clause[]) => [...new Set([...DYNAMIC, ...clauses.map(c => keyOf(c.head)).filter(key => /^[cde]_/.test(key))])];
function changing(next: () => number): () => { source: string; goal: string } {
  const int = (n: number) => Math.floor(next() * n), pick = <T>(xs: readonly T[]): T => xs[int(xs.length)];
  const list = (n: number, f: () => string) => Array.from({ length: n }, f), vs = ['X', 'Y', 'Z', 'U'];
  const term = (d: number): string => {
    const x = next();
    if (x < .45) return pick(vs);
    if (x < .8 || !d) return pick(['1', '2', '3', 'a']);
    return x < .92 ? `f(${term(d - 1)})` : `[${term(d - 1)}|${term(d - 1)}]`;
  };
  const head = (d = 1): string => { const x = next(); return x < .5 ? `d(${term(d)})` : x < .87 ? `e(${term(d)}, ${term(d)})` : x < .93 ? `n(${term(d)})` : 'c'; };
  /** what the body of a clause does that can change: mostly something that ends */
  const small = (): string => pick([() => `${pick(vs)} = ${term(1)}`, () => '!', () => head(), () => head(), () => `( ${pick(vs)} = 1 ; ${pick(vs)} = 2 )`, () => `( ${pick(vs)} = 1, ! ; ${head()} )`, () => `assertz(${head(0)})`, () => `retract(${head(0)})`, () => 'fail', () => pick(vs)])();
  const clause = (): string => next() < .65 ? head() : `( ${head()} :- ${list(1 + int(2), small).join(', ')} )`;
  const goal = (d: number): string => {
    const x = next(), g = () => goal(d - 1), gs = () => list(1 + int(2), g).join(', ');
    if (x < .16) return `${next() < .7 ? 'assertz' : 'asserta'}(${clause()})`;
    if (x < .28) return `retract(${next() < .8 ? head() : `( ${head()} :- ${pick([...vs, 'true'])} )`})`;
    if (x < .31) return `retractall(${head()})`;
    if (x < .38) return `clause(${head()}, ${pick(vs)})`;
    if (x < .55 || !d && x < .8) return head();
    if (!d) return pick([() => `${pick(vs)} = ${term(1)}`, () => '!', () => 'fail', () => 'throw(a)', () => `call(${pick(['d', 'e(X)', 'c', 'n'])}${next() < .8 ? ', ' + term(0) : ''})`, () => `integer(${pick(vs)})`])();
    if (x < .65) return `findall(${term(1)}, ( ${gs()} ), ${pick([...vs, 'L'])})`;
    if (x < .74) return `catch(( ${gs()}${next() < .5 ? ', throw(a)' : ''} ), ${pick(['a', '_', 'E'])}, ( ${gs()} ))`;
    if (x < .79) return `( ${gs()} ; ${gs()} )`;
    if (x < .84) return `( ${gs()} -> ${g()} ; ${g()} )`;
    if (x < .87) return `\\+ ( ${gs()} )`;
    if (x < .92) return `${pick(['once', 'call'])}(( ${gs()} ))`;
    if (x < .94) return pick([() => 'dynamic(n/1)', () => 'assertz(p(1))', () => 'retract(q(X, Y))', () => 'clause(p(X), Y)', () => `assertz(${pick(vs)})`, () => `assertz(( c :- ${pick(['1', '( c, 1 )', 'X'])} ))`])();
    return next() < .4 ? '!' : `q(${term(1)}, ${term(1)})`;
  };
  return () => {
    const out: string[] = [];
    for (let k = int(5); k > 0; k--) out.push(`d(${term(1)})${next() < .7 ? '' : ' :- ' + list(1 + int(2), small).join(', ')}.`);
    for (let k = int(4); k > 0; k--) out.push(`e(${term(1)}, ${term(1)})${next() < .8 ? '' : ' :- ' + small()}.`);
    if (next() < .5) out.push('c.');
    for (let k = 1 + int(2); k > 0; k--) out.push(`q(${term(1)}, ${term(1)}) :- ${list(1 + int(3), () => goal(1)).join(', ').replace(/q\(/g, 'e(')}.`);
    for (let k = 1 + int(3); k > 0; k--) out.push(`p(${term(1)}) :- ${list(1 + int(4), () => goal(2)).join(', ')}.`);
    // At the end the answers are all clauses that there are.
    const caught = (g: string, v: string) => next() < .85 ? `catch(( ${g} ), ${v}, true)` : g;
    return { source: out.join('\n'), goal: `( ${caught('p(A)', 'F')} ; ${caught(pick(['p(B), q(A, B)', 'q(A, B), fail', 'q(A, B), p(B)']), 'G')} ; findall(X-B, clause(d(X), B), D), findall(X-Y-B, clause(e(X, Y), B), E), findall(X-B, clause(n(X), B), N), findall(B, clause(c, B), C) )` };
  };
}
/** the reference takes conjunctions apart when it adds a clause, so `clause/2` gives (a, (b, c)) for ((a, b), c) there */
const flat = (t: Term): Term => {
  if (t.type !== 'cmp') return t;
  if (keyOf(t) !== ',/2') return cmp(t.name, ...t.args.map(flat));
  const goals = (t: Term): Term[] => keyOf(t) === ',/2' ? args(t).flatMap(goals) : [flat(t)];
  return goals(t).reduceRight((rest, g) => cmp(',', g, rest));
};
/** what the textbook's machine of Chapter 9 answers */
function expectedChanges(p: Program): string[] | string {
  const lines = written({ ...p, goals: collected(p.goals) }).split('\n?- '), out: string[] = [];
  try {
    const { machine, vars } = load(`:- dynamic((${dynamic(p.clauses).join(', ')})).\n${p.clauses.length ? lines[0] : ''}`, lines.at(-1)!.replace(/\.$/, ''), { limit: 30000 }), at = vars.findIndex(v => v.name === 'R');
    try {
      while (out.length < most && machine.next()) {
        const value = machine.values(vars)[at];
        if (hasCycle(value)) return 'a term that contains itself';
        out.push(text([flat(value)]));
      }
    } catch (e) {
      const { term, message } = e as { term?: Term; message: string };
      if (!term) return /cyclic term/.test(message) ? 'a term that contains itself' : 'no end';
      if (hasCycle(term)) return 'a term that contains itself';
      out.push('error ' + text([term]));
    }
  } catch (e) { return 'refused by the reference'; }
  return out;
}
/** what the compiled programs answer. After each answer the store is looked at, and `waiting` counts clauses that wait for a call then */
const foundChanges = (waiting: { count: number }) => (ps: readonly Program[], engine: string, options: Options, optimized: boolean): (string[] | string)[] => {
  const clauses = ps.flatMap(p => p.clauses), { compiled: c, ask, values } = together(clauses, ps.map(p => collected(p.goals)), { ...large, storeBytes: 1 << 16, dynamic: dynamic(clauses), ...options }, optimized ? undefined : false);
  const e = engines[engine](c.program, c.at.end), look = () => { if (c.at.readers > c.at.store) waiting.count += contents(c, e).waiting; };
  try {
    return ps.map((_, k) => {
      const out: string[] = [];
      try {
        for (const answer of solutions(c, ask(e, k))) { look(); if (out.push(text([flat(values(answer).at(-1)!)])) === most) return out; }
        look();
        return out;
      } catch (x) {
        if (x instanceof Uncaught) { look(); return [...out, 'error ' + text([x.term])]; }
        const { message } = x as Error;
        return CYCLE.test(message) ? message : [...out, 'trap ' + message];
      }
    });
  } finally { e.close(); }
};
/** Compare `count` programs that change themselves with the textbook's machine: all answers in order, the error, and the clauses at the end. */
export function compareChanges(engine: string, seed: number, count: number, more: Options = {}): Compared & { waiting: number } {
  const waiting = { count: 0 }, result = compareWith({ sources: changing, expected: expectedChanges, found: foundChanges(waiting) }, engine, seed, count, more);
  return { ...result, waiting: waiting.count };
}
