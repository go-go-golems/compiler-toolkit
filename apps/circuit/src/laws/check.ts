// check.ts — what both syntaxes refuse, by line and column. After
// this, building a law cannot fail.

import { FUNCTIONS } from './functions.ts';
import { STEPS, fail } from './law.ts';
import type { At, Draft, Expr, Law, Steps } from './law.ts';

/** constants a law can use */
export const CONSTANTS = ['VT', 'pi'];

const OPERATORS: Record<string, [least: number, most: number]> = {
  '+': [2, 2], '-': [1, 2], '*': [2, 2], '/': [2, 2], '^': [2, 2],
  '<': [2, 2], '<=': [2, 2], if: [3, 3],
};

const WORDS = new Set([
  'device', 'param', 'trials', 'steps', 'if', 'then', 'else', 'V', 'I',
  'define', 'current', 'expt', ...CONSTANTS, ...Object.keys(FUNCTIONS),
]);

/**
 * the largest law, counted with its functions written out. Ten
 * functions that call the one before twice are a thousand copies
 */
const LARGEST = 20_000;

/** what is known about an expression without computing it */
interface Kind {
  /** whether a voltage changes it */
  moves: boolean;
  /** the outcome of a comparison and not a number */
  bool: boolean;
}

export function check(d: Draft): Law {
  const [a, b, g] = d.ends;
  if (d.ends.length !== 3)
    fail(d.endsAt, 'a device has three ends: a, b and the control');
  if (new Set(d.ends).size < 3) fail(d.endsAt, 'two ends share a name');

  type Known =
    | { is: 'param'; used: boolean; at: At }
    | { is: 'value'; kind: Kind }
    | { is: 'function'; args: string[]; value: Expr };
  const known = new Map<string, Known>();
  const define = (name: string, at: At, what: Known) => {
    if (WORDS.has(name)) fail(at, `\`${name}\` is a word of the language`);
    if (known.has(name)) fail(at, `\`${name}\` is defined already`);
    known.set(name, what);
  };
  for (const { name, at } of d.params)
    define(name, at, { is: 'param', used: false, at });

  /** an exponential of a voltage: its current needs small steps */
  let junction = false;

  let size = 0;
  const walk = (e: Expr, local: Map<string, Kind>): Kind => {
    if (++size > LARGEST)
      fail(d.at, `${d.kind} is too large with its functions written out`);
    if (e.is === 'number') return { moves: false, bool: false };
    if (e.is === 'name') {
      const own = local.get(e.name);
      if (own) return own;
      if (CONSTANTS.includes(e.name)) return { moves: false, bool: false };
      const it = known.get(e.name);
      if (!it) return fail(e.at, `\`${e.name}\` is not defined here`);
      if (it.is === 'function')
        return fail(e.at, `\`${e.name}\` is a function: give it arguments`);
      if (it.is === 'value') return it.kind;
      it.used = true;
      return { moves: false, bool: false };
    }
    const { f, args, at } = e;
    const count = (least: number, most = least) => {
      if (args.length < least || args.length > most)
        fail(
          at,
          `\`${f}\` takes ${least === 1 ? 'one argument' : `${least} arguments`}`
            + `, not ${args.length}`
        );
    };
    if (f === 'V') {
      count(2);
      const names = args.map((x) =>
        x.is === 'name' && d.ends.includes(x.name)
          ? x.name
          : fail(x.at, `V needs two of the ends ${d.ends.join(', ')}`)
      );
      if (names[0] === names[1]) fail(at, 'V needs two different ends');
      return { moves: true, bool: false };
    }
    const kinds = args.map((x) => walk(x, local));
    const numbers = (from = 0) =>
      kinds.forEach((k, i) => {
        if (i >= from && k.bool)
          fail(args[i].at, 'this is a comparison, and a number is needed');
      });
    const moves = kinds.some((k) => k.moves);
    const own = known.get(f);
    if (own && own.is !== 'function')
      return fail(at, `\`${f}\` is not a function`);
    if (own) {
      count(own.args.length);
      numbers();
      return walk(own.value, new Map(own.args.map((n, i) => [n, kinds[i]])));
    }
    const operator = Object.hasOwn(OPERATORS, f) && OPERATORS[f];
    if (operator) {
      count(...operator);
      if (f === 'if') {
        if (!kinds[0].bool) fail(args[0].at, 'a choice needs a comparison');
        numbers(1);
        return { moves: kinds[1].moves || kinds[2].moves, bool: false };
      }
      numbers();
      if (f === '^' && kinds[1].moves)
        fail(args[1].at, 'an exponent cannot depend on a voltage');
      return { moves, bool: f[0] === '<' };
    }
    if (!Object.hasOwn(FUNCTIONS, f))
      return fail(at, `there is no function \`${f}\``);
    count(FUNCTIONS[f].args);
    numbers();
    if (f === 'exp' && moves) junction = true;
    return { moves, bool: false };
  };

  const pairs = new Set<string>();
  for (const it of d.items) {
    if (it.is === 'function') {
      const local = new Map<string, Kind>();
      for (const name of it.args) {
        if (WORDS.has(name))
          fail(it.at, `\`${name}\` is a word of the language`);
        if (local.has(name)) fail(it.at, 'two arguments share a name');
        local.set(name, { moves: false, bool: false });
      }
      // mistakes are found here, also when nobody calls it
      if (walk(it.value, local).bool)
        fail(it.value.at, 'this is a comparison, and a number is needed');
      const { args, value } = it;
      define(it.name, it.at, { is: 'function', args, value });
      continue;
    }
    const kind = walk(it.value, new Map());
    if (kind.bool)
      fail(it.value.at, 'this is a comparison, and a number is needed');
    if (it.is === 'value') {
      define(it.name, it.at, { is: 'value', kind });
      continue;
    }
    const pair = `${it.from}, ${it.to}`;
    if (![`${a}, ${b}`, `${g}, ${b}`, `${g}, ${a}`].includes(pair))
      fail(
        it.at,
        `there is no current from ${it.from} to ${it.to}: write `
          + `I(${a}, ${b}), I(${g}, ${b}) or I(${g}, ${a})`
      );
    if (pairs.has(pair)) fail(it.at, `I(${pair}) is there already`);
    pairs.add(pair);
  }
  if (!pairs.has(`${a}, ${b}`))
    fail(d.at, `${d.kind} has no current I(${a}, ${b})`);
  for (const [name, it] of known)
    if (it.is === 'param' && !it.used)
      fail(it.at, `nothing uses \`${name}\``);

  if (d.steps && !STEPS.includes(d.steps.name as Steps))
    fail(d.steps.at, `steps are ${STEPS.join(', ')}`);
  const steps =
    (d.steps?.name as Steps) ?? (junction ? 'junction' : 'full');
  const { kind, title, ends, params, items, trials } = d;
  return { kind, title, ends, params, items, trials, steps };
}
