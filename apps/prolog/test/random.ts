import assert from 'node:assert/strict';
import { answers, compile, engines, optimize, Uncaught } from '../src/index.ts';
import type { Clause, Options, Term, Var } from '../src/index.ts';
import { cmp, con } from '../src/cells.ts';
import { vars } from '../src/clauses.ts';
import { hasCycle, reference, show, text } from './reference.ts';
import { smaller } from './smaller.ts';
import type { Program } from './smaller.ts';
import { library, Prolog, read } from './solve.ts';

const small: Options = { heapBytes: 1 << 20, envBytes: 1 << 18, choiceBytes: 1 << 18, trailBytes: 1 << 16 };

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
      const n = arity[p + l] = 1 + int(3);
      for (let j = 1 + int(4); j > 0; j--) {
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
        clauses.push({ head: cmp(p + l, ...list(n, () => term(3))), body: list(int(l ? 5 : 3), () => goal(2)) });
      }
    }
    const vs = [variable('A'), variable('B')], args = list(arity.p3, () => pick([...vs, con(1)]));
    return { clauses, goals: [cmp('p3', ...args)], vars: [...new Set(args)].filter((t): t is Var => t.type === 'var') };
  }
  return { next, pick, program };
}

/** Compare `count` programs with the book's machine: all answers, in order. Returns how many could be compared. */
export function compare(engine: keyof typeof engines, seed: number, count: number): number {
  const r = random(seed);
  let compared = 0;
  for (let i = 0; i < count; i++) {
    const { clauses, goals, vars } = r.program(), want = reference(clauses, goals, vars, 40);
    const options = r.pick<Options>([{}, { heapTop: 'global' }, { index: false }, { shallow: false }]), optimized = r.next() < .6;
    if (!want) continue;
    const c = compile(clauses, goals, { ...small, ...options });
    if (optimized) optimize(c);
    const e = engines[engine](c.program, c.at.end);
    let got: string[];
    try { got = answers(c, e, 40).map(text); }
    catch (x) { if (/contains itself|call stack|out of bounds/.test((x as Error).message)) continue; throw x; }         // the run built a term that contains itself
    finally { e.close(); }
    assert.deepEqual(got, want, `${engine} ${JSON.stringify(options)}${optimized ? ' optimized' : ''}\n${show(clauses)}`);
    compared++;
  }
  return compared;
}

// ---------------------------------------------------------------------------------------------------- goals that are terms
/** Programs in layers again, as texts, with goals that are terms, call/N, missing predicates and throw/1. */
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
  /** a goal of layer l with at most d constructs around each other */
  const goal = (l: number, d: number): string => {
    const x = next(), g = () => goal(l, d - 1), v = 'G' + ++fresh;
    /** a goal whose cuts are local: often with something behind the cut */
    const own = () => next() < .4 ? `${next() < .4 ? '!' : g()}, ${g()}` : g();
    if (x < .2) return pick(simple)();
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
    const q = pick(['p', 'q']) + int(l), n = arity[q], k = x < .82 ? int(n + 1) : n, all = list(n, () => term(1));
    return x < .82 ? `call(${[k ? `${q}(${all.slice(0, k).join(', ')})` : q, ...all.slice(k)].join(', ')})` : `${q}(${all.join(', ')})`;
  };
  return () => {
    const out: string[] = [];
    for (let l = 0; l < 4; l++) for (const p of ['p', 'q']) {
      const n = arity[p + l] = 1 + int(3);
      for (let j = 1 + int(3); j > 0; j--)
        out.push(`${p + l}(${list(n, () => term(2)).join(', ')})${next() < .25 ? '' : ' :- ' + list(1 + int(l ? 4 : 2), () => goal(l, 3)).join(', ')}.`);
    }
    return { source: out.join('\n'), goal: `p3(${['A', 'B', 'C'].slice(0, arity.p3).join(', ')})` };
  };
}

const conjunction = (goals: Term[]): Term => goals.length ? goals.reduceRight((y, x) => cmp(',', x, y)) : con('true');
/** the goals, and the values of all their variables in one term, because the reference leaves unbound variables out of its answers */
const collected = (goals: Term[]): Term[] => [...goals, cmp('=', { type: 'var', name: 'R', ref: null }, cmp('r', ...new Set(goals.flatMap(g => [...vars(g)]))))];
export function written({ clauses, goals }: Program): string {
  const { writeq } = Prolog, name = { name: (v: Var) => v.name };
  return [...clauses.map(c => writeq(c.body.length ? cmp(':-', c.head, conjunction(c.body)) : c.head, name) + '.'), '?- ' + writeq(conjunction(goals), name) + '.'].join('\n');
}
const most = 30;
/** what the textbook's complete system answers, or a reason why there is nothing to compare */
export function expected(p: Program): string[] | string {
  const system = new Prolog.System({ limit: 20000 }), goals = collected(p.goals), lines = written({ ...p, goals }).split('\n?- ');
  try { system.load(p.clauses.length ? lines[0] : ''); } catch { return 'refused by the reference'; }
  const run = system.ask(lines.at(-1)!, { answers: most });
  if (run.end === 'stopped') return 'no end';
  const values = run.answers.map(a => a.filter(([name]) => name === 'R').map(([, t]) => t));
  if (values.flat().some(hasCycle)) return 'a term that contains itself';
  return [...values.map(text), ...run.end === 'error' ? ['error ' + text([run.error])] : []];
}
/** what the compiled program answers, `trap` at the end if the engine stops it, or a reason why there is nothing to compare */
export function found(p: Program, engine: string, options: Options, optimized: boolean): string[] | string {
  const c = compile(p.clauses, collected(p.goals), { ...small, ...options, library }), last = (xs: Term[]) => text(xs.slice(-1));
  if (optimized) optimize(c);
  const e = engines[engine](c.program, c.at.end);
  try { return answers(c, e, most).map(last); }
  catch (x) {
    if (x instanceof Uncaught) return [...x.found.map(last), 'error ' + text([x.term])];
    const { message } = x as Error;
    return /contains itself|call stack|out of bounds/.test(message) ? message : ['trap ' + message];
  } finally { e.close(); }
}
/** the outcome without the second argument of error/2, which the standard leaves open */
const same = (xs: string[]) => xs.map(x => x.replace(/^error error\((.*),[^,]*\)$/, 'error error($1)')).join(' ; ');

/** Compare `count` programs with the textbook's complete system: all answers in order, and the error. A difference is reported with a small program. */
export function compareGoals(engine: string, seed: number, count: number): { compared: number; answers: number; errors: number; skipped: Record<string, number> } {
  const next = numbers(seed), program = sources(next), out = { compared: 0, answers: 0, errors: 0, skipped: {} as Record<string, number> };
  for (let i = 0; i < count; i++) {
    const { source, goal } = program(), p: Program = { clauses: read(source).clauses, goals: read(`q :- ${goal}.`).clauses[0].body };
    const options = [{}, { heapTop: 'global' }, { index: false }, { shallow: false }][Math.floor(4 * next())] as Options, optimized = next() < .5;
    const want = expected(p), got = typeof want === 'string' ? want : found(p, engine, options, optimized);
    if (typeof want === 'string' || typeof got === 'string') { out.skipped[got as string] = (out.skipped[got as string] ?? 0) + 1; continue; }
    if (same(got) !== same(want)) {
      const trapped = (xs: string[]) => !!xs.at(-1)?.startsWith('trap'), both = (p: Program) => {
        const want = expected(p), got = typeof want === 'string' ? want : found(p, engine, options, optimized);
        return typeof want === 'string' || typeof got === 'string' ? undefined : { want, got };
      };
      const least = smaller(p, p => { const r = both(p); return !!r && trapped(r.got) === trapped(got) && same(r.got) !== same(r.want); }), r = both(least)!;
      assert.fail(`${engine}, program ${i} of seed ${seed}, ${JSON.stringify(options)}${optimized ? ' optimized' : ''}\n${written(least)}\nwant ${same(r.want)}\ngot  ${same(r.got)}`);
    }
    out.compared++;
    out.answers += got.length;
    if (got.at(-1)?.startsWith('error')) out.errors++;
  }
  return out;
}
