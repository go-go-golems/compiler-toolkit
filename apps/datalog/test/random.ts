// Small random programs over five input relations and up to five derived ones, with `not` and best values if asked for.
import type { Row, Schema, Value } from '../src/index.ts';

/** mulberry32. (seed * 1103515245 + 12345 in doubles loses low bits, and soon repeats 10,466 numbers.) */
export function numbers(seed: number): () => number {
  return () => {
    seed = seed + 0x6d2b79f5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 2 ** 32;
  };
}

/** `number`: the last column holds an integer. */
export interface Relation { readonly arity: number; readonly number?: boolean; readonly best?: 'min' | 'max'; readonly sum?: boolean }
export interface Edit { readonly name: string; readonly row: Row }
/** The integers of `up` are not negative and those of `down` not positive. So a min or max that adds the right one ends. */
export const INPUTS: Readonly<Record<string, Relation>> = {
  e: { arity: 2 }, f: { arity: 1 }, g: { arity: 3 }, up: { arity: 3, number: true }, down: { arity: 3, number: true },
};
export const inputs = (s: Schema): void => { for (const n in INPUTS) s.input(n, INPUTS[n].arity); };

export const print = (facts: Iterable<Edit>): string =>
  Array.from(facts, ({ name, row }) => `${name}(${row.map(v => typeof v === 'object' ? JSON.stringify(v.text) : v)}).\n`).join('');

export interface Features {
  readonly not?: boolean;
  readonly best?: boolean;
  /** `u` counts, and `v` has rules that count and others that add up. */
  readonly sums?: boolean;
  /** Rules use a value that can still change in any way, with integers of any sign. Some are refused, some never end. */
  readonly wild?: boolean;
}
const LETTERS = ['X', 'Y', 'Z', 'U'], NUMBERS = ['I', 'J', 'K'], isVariable = (x: string) => /^[A-Z]/.test(x);

export function random(seed: number) {
  const next = numbers(seed);
  const int = (n: number) => Math.floor(next() * n), pick = <T>(xs: readonly T[]): T => xs[int(xs.length)];
  const list = <T>(n: number, f: () => T): T[] => Array.from({ length: n }, f), chance = (p: number) => next() < p;
  const shuffled = <T>(xs: readonly T[]): T[] => xs.map(x => [next(), x] as const).sort((a, b) => a[0] - b[0]).map(x => x[1]);
  const weight = (sign: 'up' | 'down') => sign === 'up' ? int(7) : -int(7);

  function program({ not = false, best = false, sums = false, wild = false }: Features = {}) {
    const constants = ['a', 'b', 'c', 'd', 'h', 'i'].slice(0, 2 + int(4)), relations: Record<string, Relation> = { ...INPUTS };
    const facts: Edit[] = Object.entries(INPUTS).flatMap(([name, { arity, number }]) => list(number ? 4 + int(10) : 2 + int(6),
      () => ({ name, row: number ? [...list(arity - 1, () => pick(constants)), BigInt(weight(name as 'up'))] : list(arity, () => pick(constants)) })));
    const rules: string[] = [], count = { negated: 0, best: 0, repeated: 0 };
    // A group with `not` nearly always starts again. So some programs have none, and some very little.
    const absent = not ? pick([0, .4, 1]) : 0;
    const names = shuffled([...best ? ['p', 'q', 's', 'm', 'n'] : not ? ['p', 'q', 's', 't', 'r'] : ['p', 'q', 's'], ...sums ? ['u', 'v'] : []]);
    while (names.length) {                                           // relations of one layer may need each other
      const layer = names.splice(0, 1 + int(not ? 2 : 3)), below = Object.keys(relations), derived = below.filter(n => !(n in INPUTS));
      const lower = () => pick(derived.length && chance(.5) ? derived : below);
      for (const n of layer) relations[n] = n === 'u' || n === 'v' ? { arity: 1 + int(3), number: true, sum: true } : n === 'm' || n === 'n' ? { arity: 1 + int(3), number: true, best: pick(['min', 'max']) } : { arity: pick([1, 2, 2, 3]), number: best && chance(.4) };
      if (!wild) for (const n of layer) if (!relations[n].sum && chance(relations[n].best ? .6 : .3)) walk(n);
      for (const n of layer) for (let k = 0; k < 1 + int(3);) if (rule(n, k > 0)) k++;

      /** What can be reached along edges. So most best values improve in many rounds, and restarts have many rounds, too. */
      function walk(n: string) {
        const { arity, number, best } = relations[n], keys = best ? arity - 1 : arity;
        if (number && !best || keys === 3) return;
        const edge = best ? best === 'min' ? 'up' : 'down' : 'e', other = layer.find(m => m !== n && relations[m].best === best && relations[m].arity === arity && !relations[m].number === !number);
        const key = (last: string) => [[], [last], ['Z', last]][keys], row = (name: string, columns: readonly string[], value: string) => `${name}(${best ? [...columns, value] : columns})`;
        const closed = below.filter(m => relations[m].arity === 1 && !relations[m].number), no = chance(absent / 2) ? `, not ${pick(closed)}(Y)` : '';
        rules.push(`${row(n, keys === 2 ? ['X', 'Y'] : key('Y'), `${best}(I)`)} :- ${row(edge, [keys === 1 ? pick(constants) : 'X', 'Y'], 'I')}.`);
        rules.push(`${row(n, key('Y'), `${best}(V + I)`)} :- ${row(other && chance(.4) ? other : n, key('X'), 'V')}, ${row(edge, ['X', 'Y'], 'I')}${no}.`);
        if (best) count.best += 2;
        if (no) count.negated++;
      }
      /** `more`: not the first rule, so it may read its own layer. Otherwise too many relations stay empty. */
      function rule(n: string, more: boolean): boolean {
        const mine = relations[n], adds = mine.sum, letters = new Set<string>(), known = new Set<string>(), changing = new Map<string, Relation>();
        const goals = list(1 + int(chance(.2) ? 3 : 2), () => {
          const name = more && !adds && chance(.5) ? pick(layer) : lower(), { arity, number, best } = relations[name], still = best && layer.includes(name);
          const order = chance(.8) ? shuffled(LETTERS.slice(0, 3)) : [], args = list(number ? arity - 1 : arity, () => chance(.92) ? order.pop() ?? pick(LETTERS) : pick(constants));
          for (const x of args) if (isVariable(x)) letters.add(x);
          if (number) {
            const v = still && !(wild && chance(.5)) ? 'V' + changing.size : chance(.85) ? pick(NUMBERS) : String(weight(name === 'down' ? 'down' : 'up'));
            if (still) changing.set(v, relations[name]); else if (isVariable(v)) known.add(v);
            args.push(v);
          }
          return { name, args };
        });
        if (!letters.size) return false;
        const value = () => known.size && chance(.7) ? pick([...known]) : String(int(5));
        const missing = list(1 + int(2), () => 0).filter(() => chance(absent * .8)).map(() => {
          // With many columns, a new row hardly ever meets a match.
          const few = list(3, lower), name = few.find(n => relations[n].arity < 3) ?? few[0], { arity, number } = relations[name];
          // Often the very row that another goal has read. A best value can then get worse when the negated relation grows.
          const same = goals.filter(g => g.name !== name && g.args.length === arity && !!relations[g.name].number === !!number && !changing.has(g.args.at(-1)!));
          if (same.length && chance(.5)) { count.repeated++; return { name, args: pick(same).args }; }
          return { name, args: [...list(number ? arity - 1 : arity, () => chance(.88) ? pick([...letters]) : pick(constants)), ...number ? [value()] : []] };
        });
        const args = list(mine.number ? mine.arity - 1 : mine.arity, () => chance(.92) ? pick([...letters]) : pick(constants));
        if (wild && args.length && changing.size && chance(.2)) args[0] = pick([...changing.keys()]);
        if (mine.best) {
          const passed = [...changing].filter(([v, of]) => isVariable(v) && (wild || of.best === mine.best)).map(x => x[0]);
          // Behind a value that can still change, only integers that make it worse. Otherwise a circle may not end.
          const sign = wild ? pick(['up', 'down'] as const) : mine.best === 'min' ? 'up' : 'down';
          const others = passed.length ? [...new Set(goals.filter(g => g.name === sign).map(g => g.args[2]).filter(isVariable))].filter(() => chance(.7))
            : [...known].slice(0, 1 + int(2));
          const sum = [...passed, ...others, ...chance(.3) || !passed.length && !others.length ? [String(weight(sign))] : []];
          args.push(`${mine.best}(${sum.join(' + ')})`);
          count.best++;
        } else if (adds) args.push(n === 'u' || chance(.3) ? `count(${pick([...letters])})` : `sum(${known.size && chance(.85) ? [...known].slice(0, 1 + int(2)).join(' + ') : pick(['0', '1', '-2'])})`);
        else if (mine.number) args.push(value());
        const show = (no: string) => ({ name, args }: { name: string; args: readonly string[] }) => `${no}${name}(${args})`;
        const ground = !mine.number && missing.length && chance(.1);   // nothing but negated goals, without variables
        const text = ground ? `${n}(${args.map(x => isVariable(x) ? constants[0] : x)}) :- ${missing.map(show('not ')).join(', ').replace(/\b[X-ZU]\b/g, () => pick(constants)).replace(/\b[IJK]\b/g, '1')}.`
          : `${n}(${args}) :- ${shuffled([...goals.map(show('')), ...missing.map(show('not '))]).join(', ')}.`;
        rules.push(text);
        count.negated += missing.length;
        return true;
      }
    }
    const text = rules.join('\n');
    return { source: print(facts) + text, rules: text, facts, relations, constants, count };
  }
  /**
   * Rows for the input relations: known constants, new ones, a number and a text. `wrong`: a few integers are symbols, or
   * too large for linear memory.
   */
  function batch(constants: readonly string[], { rows = 5, wrong = false } = {}): Edit[] {
    const plain = (): Value => chance(.92) ? pick(constants) : pick(['new', 7n, { text: 'a' }]);
    const integer = (name: string): Value => wrong && chance(.1) ? pick(['x', 2n ** 30n, 2n ** 30n - 1n, -(2n ** 30n)]) : BigInt(weight(name as 'up'));
    return list(1 + int(rows), () => {
      const name = pick(['e', 'e', 'f', 'f', 'g', 'up', 'up', 'down', 'down']), { arity, number } = INPUTS[name];
      return { name, row: number ? [...list(arity - 1, plain), integer(name)] : list(arity, plain) };
    });
  }
  return { next, int, pick, list, program, batch };
}
