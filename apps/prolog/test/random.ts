import assert from 'node:assert/strict';
import { answers, compile, engines, optimize } from '../src/index.ts';
import type { Clause, Options, Term, Var } from '../src/index.ts';
import { reference, show, text } from './reference.ts';

const con = (value: string | number): Term => ({ type: 'con', value }), cmp = (name: string, ...args: Term[]): Term => ({ type: 'cmp', name, args });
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
        const goal = (d: number, top = false): Term => {
          const x = next(), g = () => goal(d - 1);
          if (l === 0 || x < .2) return pick([() => cmp('=', term(1), term(2)), look, look, () => con('true'), () => con(top ? '!' : 'true')])();
          if (d && x < .27) return cmp(';', g(), g());
          if (d && x < .36) return cmp(';', cmp('->', g(), g()), g());
          if (d && x < .4) return cmp('\\+', g());
          const q = pick(['p', 'q']) + int(l);
          return cmp(q, ...list(arity[q], () => term(2)));
        };
        clauses.push({ head: cmp(p + l, ...list(n, () => term(3))), body: list(int(l ? 5 : 3), () => goal(2, true)) });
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
    catch (x) { if (/deep|call stack|out of bounds/.test((x as Error).message)) continue; throw x; }         // the run built a term that contains itself
    finally { e.close(); }
    assert.deepEqual(got, want, `${engine} ${JSON.stringify(options)}${optimized ? ' optimized' : ''}\n${show(clauses)}`);
    compared++;
  }
  return compared;
}
