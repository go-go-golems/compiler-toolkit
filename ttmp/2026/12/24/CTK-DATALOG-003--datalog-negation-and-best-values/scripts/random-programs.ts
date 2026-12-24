// Random programs with negation and best values, over five input and five derived relations. Used by the numbered scripts.
import type { Value } from './prototype/index.ts';
import { numbers } from '../../../../../../apps/datalog/test/random.ts';

const LETTERS = ['X', 'Y', 'Z'], NUMBERS = ['I', 'J', 'K'];
interface Relation { arity: number; number: boolean }                  // number: the last column holds an integer
/** `up` has weights that are not negative, for min in a circle, and `down` the opposite, for max. */
export const INPUTS: Record<string, Relation> = {
  e: { arity: 2, number: false }, f: { arity: 1, number: false }, g: { arity: 2, number: false }, up: { arity: 3, number: true }, down: { arity: 3, number: true },
};

export function random(seed: number) {
  const next = numbers(seed);
  const int = (n: number) => Math.floor(next() * n), pick = <T>(xs: readonly T[]): T => xs[int(xs.length)];
  const list = <T>(n: number, f: () => T): T[] => Array.from({ length: n }, f);
  const weight = (name: string) => name === 'up' ? int(7) : -int(7);
  /** `wild`: rules that use a growing value in any way, with weights of any sign. The compiler has to refuse some, and some never end. */
  function program(wild = false) {
    const constants = ['a', 'b', 'c', 'd', 'h', 'i'].slice(0, 2 + int(5)), all: Record<string, Relation & { best?: string }> = { ...INPUTS }, lines: string[] = [];
    const row = (n: string) => { const { arity, number } = INPUTS[n]; return [...list(arity - (number ? 1 : 0), () => pick(constants)), ...number ? [weight(n)] : []]; };
    for (const n in INPUTS) for (const r of list(INPUTS[n].number ? 5 + int(10) : 2 + int(6), () => row(n))) lines.push(`${n}(${r}).`);
    let negated = 0, best = 0;
    const negations = pick([0, .3, 1]);                              // how much of `not`: a group with it nearly always starts again
    // Each layer has one relation, or two that may need each other.
    const names = ['p', 'q', 's', 'm', 'n'].sort(() => next() - .5), layers: string[][] = [];
    while (names.length) layers.push(names.splice(0, 1 + int(2)));
    for (const layer of layers) {
      const below = Object.keys(all), derived = below.filter(m => !(m in INPUTS)), lower = () => pick(derived.length && next() < .5 ? derived : below);
      for (const n of layer) all[n] = n === 'm' || n === 'n' ? { arity: 2 + int(2), number: true, best: pick(['min', 'max']) } : { arity: 1 + int(2), number: false };
      // Most best relations get rules that walk along the edges, so that values improve in many rounds.
      if (!wild) for (const n of layer) if (all[n].best && next() < .7) {
        const [edge, x, y] = [all[n].best === 'min' ? 'up' : 'down', ...all[n].arity === 2 ? ['X', 'Y'] : ['Z,X', 'Z,Y']], from = next() < .5 ? n : layer.find(m => all[m].best === all[n].best && all[m].arity === all[n].arity && m !== n) ?? n;
        lines.push(all[n].arity === 2 ? `${n}(X,${all[n].best}(I)) :- ${edge}(${pick(constants)},X,I).` : `${n}(X,Y,${all[n].best}(I)) :- ${edge}(X,Y,I).`);
        lines.push(`${n}(${y},${all[n].best}(V + I)) :- ${from}(${x},V), ${edge}(X,Y,I)${next() < negations / 2 ? `, not ${pick(below.filter(m => all[m].arity === 1))}(Y)` : ''}.`);
        best += 2;
      }
      for (const n of layer) for (let k = 1 + int(3); k > 0;) {
        const mine = all[n], letters = new Set<string>(), found = new Set<string>(), passed = new Set<string>();
        const goal = (m: string, no: boolean) => {
          const { arity, number } = all[m], growing = layer.includes(m);
          const letter = () => { const v = next() < .88 ? pick(no ? [...letters] : LETTERS) : pick(constants); if (!no && LETTERS.includes(v)) letters.add(v); return v; };
          const args = list(arity - (number ? 1 : 0), letter);
          if (number) {
            // A value that can still change gets a variable of its own.
            const v = no ? (found.size && next() < .7 ? pick([...found]) : String(int(5))) : growing ? (wild && next() < .5 ? pick(NUMBERS) : 'V' + passed.size) : next() < .85 ? pick(NUMBERS) : String(int(5) * (m === 'down' ? -1 : 1));
            if (growing && !no) passed.add(v + (all[m].best === mine.best ? '' : ' ignored')); else if (!no && /[A-Z]/.test(v)) found.add(v);
            args.push(v);
          }
          return `${no ? 'not ' : ''}${m}(${args})`;
        };
        const plain = list(1 + int(2), () => goal(next() < .35 ? pick(layer) : lower(), false));
        if (!letters.size) continue;
        const no = list(int(3), () => 0).filter(() => next() < negations).map(() => goal(lower(), true));
        if (!mine.best && no.length && next() < .1) {                // nothing but negated goals, without variables
          lines.push(`${n}(${list(mine.arity, () => pick(constants))}) :- ${no.map(g => g.replace(/\b[X-Z]\b/g, () => pick(constants)).replace(/\b[IJK]\b/g, '1')).join(', ')}.`);
          negated += no.length; k--;
          continue;
        }
        const args = list(mine.arity - (mine.number ? 1 : 0), () => next() < .92 ? pick([...letters]) : pick(constants));
        if (wild && passed.size && next() < .2) args[0] = [...passed][0].replace(' ignored', '');
        if (mine.best) {
          const values = [...passed].filter(v => wild || !v.includes(' ')).map(v => v.replace(' ignored', '')), sign = wild ? pick(['up', 'down']) : mine.best === 'min' ? 'up' : 'down';
          // Behind a value that can still change, only weights that make it worse. Otherwise a circle may not end.
          const others = values.length ? plain.filter(g => g.startsWith(sign + '(')).map(g => /([IJK])\)$/.exec(g)?.[1]).filter(x => x !== undefined) : [...found];
          const sum = [...values, ...others.filter(() => next() < .7), ...next() < .4 || !values.length && !others.length ? [String(weight(sign))] : []];
          if (!sum.length) continue;
          args.push(`${mine.best}(${sum.join(' + ')})`);
          best++;
        }
        lines.push(`${n}(${args}) :- ${[...plain, ...no].sort(() => next() - .5).join(', ')}.`);
        negated += no.length;
        k--;
      }
    }
    return { source: lines.join('\n'), relations: all, constants, negated, best };
  }
  /** Rows for the input relations: known constants, and sometimes a new one. */
  function batch(constants: readonly string[], rows = 3) {
    return list(1 + int(rows), () => {
      const name = pick(['e', 'f', 'g', 'up', 'up', 'down', 'down']), { arity, number } = INPUTS[name];
      return { name, row: [...list(arity - (number ? 1 : 0), (): Value => next() < .9 ? pick(constants) : 'new'), ...number ? [BigInt(weight(name))] : []] };
    });
  }
  return { next, int, pick, list, program, batch };
}
