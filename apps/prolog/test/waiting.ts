// Random programs with goals that wait, beside the textbook's machine of Chapter 11, which can stop between any two instructions.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { engines, readGoal, readProgram, waiting, writeq } from '../src/index.ts';
import type { Clause, Options, Term, Var } from '../src/index.ts';
import { cmp } from '../src/cells.ts';
import { args, keyOf, vars } from '../src/clauses.ts';
import { conjuncts } from '../src/reader.ts';
import { watched } from './collector.ts';
import type { Seen } from './collector.ts';
import { CHECKS, stress } from './conform.ts';
import { smaller } from './smaller.ts';
import { renamed, together } from './together.ts';

createRequire(import.meta.url)('@go-go-golems/ctk-logic-textbook/engines')(11);
interface Loaded { vars: Var[]; machine: { next(): boolean } }
const { Attend, Prolog, L } = globalThis as unknown as {
  Attend: { load(source: string, query: string, opts: { limit: number }): Loaded; Left: new (m: object) => { value(v: Var): Term; goals(): Term[] } };
  Prolog: { Stopped: new () => Error };
  L: { hasCycle(t: Term): boolean; deref(t: Term): Term };
};

/** mulberry32, as in random.ts */
export const numbers = (seed: number) => () => {
  seed = seed + 0x6d2b79f5 | 0;
  let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
  t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
  return ((t ^ t >>> 14) >>> 0) / 2 ** 32;
};

/**
 * Programs in layers: a predicate calls only those below it, and a goal that waits does so, too. So every run ends. Goals wait in front of
 * heads, unifications and cuts. No goal can throw: the order of dif/2 and freeze/2 on one variable is another one in the textbook, and only an error shows it.
 */
export function sources(next: () => number): () => { source: string; goal: string } {
  const int = (n: number) => Math.floor(next() * n), pick = <T>(xs: readonly T[]): T => xs[int(xs.length)], list = (n: number, f: () => string) => Array.from({ length: n }, f);
  const arity: Record<string, number> = {};
  let vs = ['X', 'Y', 'Z', 'U'];
  const v = () => pick(vs), term = (d: number): string => { const x = next(); return x < .55 ? v() : x < .85 || !d ? pick(['1', '1', '2', 'a']) : x < .94 ? `f(${term(d - 1)}, ${term(d - 1)})` : `[${term(d - 1)}|${term(d - 1)}]`; };
  const call = (l: number) => { const q = pick(['p', 'q']) + int(l); return `${q}(${list(arity[q], () => term(1)).join(', ')})`; };
  /** a goal that waits: it binds, tests, calls, or waits again */
  const late = (l: number, d = 1): string => {
    const x = next();
    if (x < .25) return `${v()} = ${term(1)}`;
    if (x < .4) return `${v()} ${pick(['\\==', '=='])} ${term(1)}`;
    if (x < .5) return `( ${v()} = ${term(0)} ; ${v()} = ${term(0)} )`;
    if (x < .53) return 'fail';
    if (x < .7 && d) return waits(l, d - 1);
    return l ? call(l) : `${pick(['var', 'nonvar', 'atom', 'integer'])}(${v()})`;
  };
  const waits = (l: number, d = 1) => next() < .6 ? `freeze(${next() < .9 ? v() : term(1)}, ${late(l, d)})` : `dif(${term(1)}, ${term(1)})`;
  const goal = (l: number, d: number): string => {
    const x = next(), g = () => goal(l, d - 1);
    if (x < .24) return waits(l);
    if (x < .46) return `${v()} = ${term(2)}`;
    if (x < .54) return '!';
    if (x < .58) return `${pick(['var', 'nonvar', 'atom', 'integer'])}(${v()})`;
    if (x < .61) return `( integer(${v()}), X = X -> ${v()} is 1 + 1 ; true )`;
    if (d && x < .66) return `( ${g()} ; ${g()} )`;
    if (d && x < .74) return `( ${g()}${next() < .4 ? ', ' + g() : ''} -> ${g()} ; ${g()} )`;
    if (d && x < .78) return `\\+ ( ${g()}, ${g()} )`;
    if (d && x < .81) return `findall(${term(1)}, ( ${g()}, ${g()} ), ${v()})`;
    if (d && x < .84) return `${pick(['once', 'call'])}(( ${g()}, ${g()} ))`;
    return l ? call(l) : `${v()} = ${term(1)}`;
  };
  return () => {
    const out: string[] = [];
    vs = ['X', 'Y', 'Z', 'U'];
    for (let l = 0; l < 3; l++) for (const p of ['p', 'q']) {
      const n = arity[p + l] = 1 + int(3), last = next() < .5 ? [`${p + l}(${list(n, v).join(', ')}).`] : [];
      for (let j = 1 + int(3); j > 0; j--) out.push(`${p + l}(${list(n, () => term(2)).join(', ')}) :- ${[...next() < .3 ? [waits(l)] : [], ...list(int(4), () => goal(l, 2)), 'true'].join(', ')}.`);
      out.push(...last);
    }
    vs = ['A', 'B', 'C', 'D'];
    return { source: out.join('\n'), goal: [...list(1 + int(3), () => waits(2)), `p2(${vs.slice(0, arity.p2).join(', ')})`, ...next() < .5 ? [call(3)] : []].join(', ') };
  };
}

const MOST = 25, R = (goals: readonly Term[]) => cmp('=', { type: 'var', name: 'R', ref: null }, cmp('r', ...new Set(goals.flatMap(g => [...vars(g)]))));
const collected = (goals: readonly Term[]): Term[] => [...goals, R(goals)];
const conjunction = (goals: readonly Term[]) => writeq(goals.reduceRight((y, x) => cmp(',', x, y)));
export interface Case { clauses: Clause[]; goals: Term[] }
export const written = ({ clauses, goals }: Case) => [...clauses.map(c => `${writeq(c.head)}${c.body.length ? ' :- ' + conjunction(c.body) : ''}.`), `?- ${conjunction(goals)}.`].join('\n');

/** the variables of the first equation that would make two terms equal */
function first(x: Term, y: Term): Var[] {
  for (const work: [Term, Term][] = [[x, y]]; work.length;) {
    const [s, t] = work.pop()!.map(L.deref);
    if (s === t || s.type === 'var' && t.type === 'var' && s.name === t.name && s.name.startsWith('_G')) continue;
    if (s.type === 'var' || t.type === 'var') return [s, t].filter((v): v is Var => v.type === 'var');
    args(s).forEach((_, i, all) => { const k = all.length - 1 - i; work.push([all[k], args(t)[k]]); });
  }
  return [];
}
/**
 * The values, and behind them the goals that wait, without order: a variable that the values do not have is only `_` in them. The
 * textbook leaves dif/2 on a variable for which it does not wait any more. So it counts only if a variable of its first equation is in the values.
 */
function shown(value: Term, goals: readonly Term[]): string {
  const names = new Map<unknown, string>(), key = (v: Var) => v.name.startsWith('_G') ? v.name : v;
  const say = (t0: Term, more: boolean): string => {
    const t = L.deref(t0);
    if (t.type === 'var') { if (more && !names.has(key(t))) names.set(key(t), '_' + names.size); return names.get(key(t)) ?? '_'; }
    return t.type === 'con' ? String(t.value) : `${t.name}(${t.args.map(a => say(a, more)).join(',')})`;
  };
  const text = say(value, true), split = (g: Term): Term[] => { const [x, y] = args(g); return keyOf(g) === 'freeze/2' && keyOf(L.deref(y)) === ',/2' ? args(L.deref(y)).flatMap(z => split(cmp('freeze', x, z))) : [g]; };
  const left = goals.flatMap(split).filter(g => keyOf(g) !== 'dif/2' || first(args(g)[0], args(g)[1]).some(v => names.has(key(v)))).map(g => say(g, false)).filter(g => /_\d/.test(g));
  return [text, ...[...new Set(left)].sort()].join(' | ');
}
/** what the textbook answers, or why there is nothing to compare */
export function expected({ clauses, goals }: Case): string[] | string {
  const lines = written({ clauses, goals: collected(goals) }).split('\n?- '), r = Attend.load(clauses.length ? lines[0] : '', lines.at(-1)!, { limit: 30000 }), out: string[] = [];
  try {
    while (out.length < MOST && r.machine.next()) {
      const left = new Attend.Left(r.machine), value = left.value(r.vars.find(v => v.name === 'R')!);
      if (L.hasCycle(value)) return 'a term that contains itself';
      const rest = left.goals();
      if (rest.some(g => L.hasCycle(g))) return 'a term that contains itself';
      out.push(shown(value, rest));
    }
  } catch (e) { return e instanceof Prolog.Stopped || e instanceof RangeError || /cyclic|going round/.test((e as Error).message) ? 'no end' : `error ${(e as Error).message}`; }
  return out;
}
const CYCLE = /contains itself|call stack|full|memory/;
export function found(ps: readonly Case[], engine: string, options: Options, optimized: boolean, seen?: Seen): (string[] | string)[] {
  const { compiled: c, ask, values } = together(ps.flatMap(p => p.clauses), ps.map(p => collected(p.goals)), { ...stress, ...options }, optimized ? undefined : false);
  const e = options.watch ? watched(c, seen) : engines[engine as 'wasm'](c.program, c.at.end);
  try {
    return ps.map((_, k) => {
      const out: string[] = [], one = ask(e, k);
      try {
        for (let more = one.start(); more; more = one.redo()) {
          if (more !== 1) return [...out, `result ${more}`];
          const dv = one.memory(), [list] = c.query.map((_, i) => c.symbols.read(dv, c.at.heap + 4 * i));
          out.push(shown(values([list]).at(-1)!, waiting(c, one)));
          if (out.length === MOST) break;
        }
        return out;
      } catch (x) { const { message } = x as Error; return CYCLE.test(message) ? message : [...out, 'trap ' + message]; }
    });
  } finally { e.close(); }
}

const OPTIONS: readonly Options[] = [{}, { heapTop: 'global' }, { index: false }, { shallow: false }, { collect: false }], TOGETHER = 10;
export interface Compared { compared: number; answers: number; left: number; skipped: Record<string, number>; seen: Seen }
/** Compare `count` programs: all answers in their order, and the goals that are left at each. A difference is reported with a small program. */
export function compareWaiting(engine: string, seed: number, count: number, more: Options = {}): Compared {
  const next = numbers(seed), make = sources(next), out: Compared = { compared: 0, answers: 0, left: 0, skipped: {}, seen: { collections: 0, cells: 0, kept: 0 } };
  const skip = (why: string) => { out.skipped[why] = (out.skipped[why] ?? 0) + 1; };
  for (let i = 0; i < count; i += TOGETHER) {
    const group = Array.from({ length: Math.min(TOGETHER, count - i) }, (_, k) => {
      const { source, goal } = make(), p = renamed(readProgram(source).clauses, conjuncts(readGoal(goal)), `_${i + k}`);
      return { p, want: expected(p), i: i + k };
    });
    const options = { ...OPTIONS[Math.floor(OPTIONS.length * next())], ...more }, optimized = next() < .5 && engine !== 'mid' && !more.watch && !CHECKS;
    const able = group.filter(({ want }) => typeof want !== 'string' || skip(want)), results = able.length ? found(able.map(({ p }) => p), engine, options, optimized, out.seen) : [];
    for (const [k, got] of results.entries()) {
      const { p, i } = able[k], want = able[k].want as string[];
      if (typeof got === 'string') { skip(got); continue; }
      if (got.join('\n') !== want.join('\n')) {
        const both = (p: Case) => { const want = expected(p); if (typeof want === 'string') return; const [got] = found([p], engine, options, optimized); return typeof got === 'string' || got.join('\n') === want.join('\n') ? undefined : { want, got }; };
        const trapped = (xs: string[]) => /^(trap|result)/.test(xs.at(-1) ?? ''), least = smaller(p, p => { const r = both(p); return !!r && trapped(r.got) === trapped(got); }), r = both(least) ?? { want, got };
        assert.fail(`${engine}, program ${i} of seed ${seed}, ${JSON.stringify(options)}${optimized ? ' optimized' : ''}\n${written(least)}\nwant ${r.want.join('\n     ')}\ngot  ${r.got.join('\n     ')}`);
      }
      out.compared++;
      out.answers += got.length;
      out.left += got.filter(x => x.includes(' | ')).length;
    }
  }
  return out;
}
