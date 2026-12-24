// fill.ts — programs to try a rewrite rule or a lowering on.
//
// A rule is a pattern and two JavaScript lambdas. Its variables stand for any value, so one unknown for each covers
// every input at once. But its constants are numbers when the lambdas run, and the lambdas may look at what a variable
// is (`x.is('const')`). So the checks go through many programs. Every one is the pattern with a choice from a list for
// each of its attributes, and with its variables filled in one of five ways: a parameter for each, one parameter for
// all, a constant for one, constants for all, or another op for one.

import type { AnyBuilder, AnyValue, IR, Op, Pattern } from '@go-go-golems/compiler-toolkit';
import { meaningOf, takesAt } from './means.ts';
import { random } from './compare.ts';
import type { ValType } from './words.ts';

export interface FillOptions {
  /**
   * values to try for an attribute, by op and attribute: `{ 'cmp.pred': ['lt', 'le'] }`. Integers and booleans have
   * lists of their own; an attribute of another type needs one here.
   */
  values?: Record<string, readonly unknown[]>;
  /** how many programs to compare for each rule or case, at most; default 400 */
  cases?: number;
}
export interface FillPlan extends FillOptions {
  /** which ops may stand for a variable; default: every op with a meaning and no effect */
  stands?: (op: Op) => boolean;
}

/** a program that an op pattern matches: the types of its parameters, and how to build it */
export interface Filling {
  params: { name: string; type: ValType }[];
  /** the pattern's root, and what its names are bound to */
  build(b: AnyBuilder, params: AnyValue[]): { root: AnyValue; bound: Record<string, unknown> };
}

interface Variable {
  name: string;
  type: ValType;
}
interface Attribute {
  /** its name in the rule, for `const c` */
  bind?: string;
  choices: readonly unknown[];
}
/** what stands for a variable: a parameter by its number, or an op of parameters with attributes of its own */
type Stand = number | { op: Op; args: number[]; attrs: Attribute[] };
/** one way to fill the variables, and how many programs of it to compare at most */
interface Way {
  fill: Stand[];
  most: number;
}

const POWERS = Array.from({ length: 31 }, (_, k) => 2 ** k);
const INTEGERS = [
  ...[0, 1, -1, 2, 3, 4, 5, 7, 8, 10, 15, 16, 20, 30, 31, 32, 63, 64, 100, -2, -3, -8, 127, 128, 255, 256, 1023, 65535],
  ...[0x7fffffff, -0x80000000],
  ...POWERS,
];
const span = (lo: number, hi: number): number[] => Array.from({ length: hi - lo + 1 }, (_, k) => lo + k);
const CHOICES: Record<string, readonly unknown[]> = {
  i32: [...new Set(INTEGERS)],
  i12: [...new Set([...INTEGERS.filter(n => n >= -2048 && n < 2048), 2047, -2048])],
  i8: [...new Set([...INTEGERS.filter(n => n >= -128 && n < 128), -128])],
  u8: [...new Set(INTEGERS.filter(n => n >= 0 && n < 256))],
  u5: span(0, 31),
  u16: [...new Set(INTEGERS.filter(n => n >= 0 && n < 65536))],
  int: [0, 1, 2, 3, 4, 5, 7, 8, 12, 16, 24, 31, 32, 64, 100, 1024],
  num: [0, 1, -1, 2, 0.5, 100],
  bool: [false, true],
};
const LONGS = [...new Set([...INTEGERS.map(BigInt), 1n << 31n, 1n << 32n, 1n << 62n, -(1n << 63n), (1n << 63n) - 1n])];

/** the values to try for an attribute; undefined when nothing says which */
export function choicesFor(op: Op, attr: string, { values = {} }: FillOptions): readonly unknown[] | undefined {
  const type = op.attrs[attr], own = values[`${op.name}.${attr}`];
  if (own) return own;
  const base = type.replace('?', ''), wide = base === 'any' && meaningOf(op)?.gives === 'i64' ? LONGS : undefined;
  const list = CHOICES[base] ?? wide;
  return type.endsWith('?') ? [undefined, ...(list ?? [])] : list;
}
/** a program needs a value for an attribute, and there is no list of any */
export class NoValues extends Error {
  constructor(op: Op, attr: string) {
    super(`no values to try for ${op.name}.${attr} (${op.attrs[attr]}): give some in options.values['${op.name}.${attr}']`);
  }
}

/** whether an op can stand for a variable: it computes something from a few arguments and does nothing else */
const stands = (op: Op): boolean =>
  !!meaningOf(op) && !op.terminator && !op.spec.effect && op.args !== '*' && op.args <= 3 && !['param', 'arg', 'phi'].includes(op.name);

/**
 * The programs, one by one. Tell each `next` whether the rule fired on the last one: the constants that made it fire
 * are used again when something else stands for a variable.
 */
export function* fillings(ir: IR<any>, pattern: Pattern, options: FillPlan = {}): Generator<Filling, void, boolean> {
  const { cases = 400, stands: may = () => true } = options, pick = random(7);
  const vars: Variable[] = [], attrs: Attribute[] = [], checks: ((chosen: Choice) => boolean)[] = [], named = new Set<string>();
  const anonymous = (): string => {
    const name = [...'abcdefghijklmnopqrstuvwxyz'].find(c => !named.has(c)) ?? `v${vars.length}`;
    named.add(name);
    return name;
  };
  (function names(p: Pattern): void {
    if (p.var) named.add(p.var);
    p.args?.forEach(names);
  })(pattern);

  // Walk the pattern once to collect what it leaves open. `make` then builds it for one choice of each.
  type Make = (b: AnyBuilder, at: Record<string, AnyValue>, chosen: Choice, bound: Record<string, unknown>) => AnyValue;
  const collect = (p: Pattern, type: ValType): Make => {
    if (p.var !== undefined) {
      const name = p.var === '_' ? anonymous() : p.var;
      if (!vars.some(v => v.name === name)) vars.push({ name, type });
      return (_, at, __, bound) => (bound[name] = at[name]);
    }
    const { args, attr, as } = p, op = ir.ops().get(p.op!), count = op.args === '*' ? (args?.length ?? 2) : op.args, o = meaningOf(op);
    const takes = o ?? { takes: (op.spec as { takes?: ValType[] }).takes ?? ['i32' as const] };
    const inner = Array.from({ length: count }, (_, k) => collect(args?.[k] ?? { var: '_' }, takesAt(takes, k) ?? type));
    const mine = op.attrNames.map((name): [string, Attribute] => {
      const fixed = attr && 'lit' in attr ? [attr.lit] : undefined, bind = attr && 'bind' in attr ? attr.bind : undefined;
      const again = bind === undefined ? undefined : attrs.find(a => a.bind === bind);
      const choices = fixed ?? choicesFor(op, name, options), a = again ?? { bind, choices: choices ?? [] };
      if (!again && !choices) throw new NoValues(op, name);
      if (!again) attrs.push(a);
      return [name, a];
    });
    const of = (chosen: Choice) => Object.fromEntries(mine.map(([name, a]) => [name, chosen.get(a)]));
    if (o) checks.push(chosen => o.valid(of(chosen)));
    return (b, at, chosen, bound) => {
      for (const [, a] of mine) if (a.bind) bound[a.bind] = chosen.get(a);
      const v = (b as any)[op.name](...inner.map(f => f(b, at, chosen, bound)), ...(mine.length ? [of(chosen)] : [])) as AnyValue;
      if (as) bound[as] = v;
      return v;
    };
  };
  const make = collect(pattern, 'i32');

  // the ways to fill the variables, the plainest first; the ops without arguments are the constants
  const each: Stand[] = vars.map((_, i) => i), ways: Way[] = [{ fill: each, most: cases / 2 }];
  const ops = [...ir.ops()].filter(op => stands(op) && may(op) && op.attrNames.every(name => choicesFor(op, name, options)));
  const constants = ops.filter(op => op.args === 0);
  const stand = (op: Op): Stand => ({
    op,
    args: Array.from({ length: op.args as number }, (_, n) => vars.length + n),
    attrs: op.attrNames.map(name => ({ choices: choicesFor(op, name, options)! })),
  });
  const forOne = (from: Op[], most: number) => {
    for (const [i, v] of vars.entries())
      for (const op of from)
        if (meaningOf(op)!.gives === v.type) ways.push({ fill: each.map((s, k) => (k === i ? stand(op) : s)), most });
  };
  if (vars.length > 1 && vars.every(v => v.type === vars[0].type)) ways.push({ fill: vars.map(() => 0), most: 8 });
  forOne(constants, 64);
  const all = vars.map(v => constants.find(op => meaningOf(op)!.gives === v.type));
  if (all.length > 1 && all.every(op => op !== undefined)) ways.push({ fill: all.map(op => stand(op!)), most: 32 });
  forOne(ops.filter(op => op.args !== 0), 4);

  // Go through each way: every choice when there are few enough, in an order that mixes them, else random ones. The
  // constants of the pattern that made the rule fire are remembered, since a condition on them may leave few that do.
  const worked: Choice[] = [];
  for (const [n, { fill, most }] of ways.entries()) {
    const known = n > 0 && worked.length > 0, inside = fill.flatMap(s => (typeof s === 'object' ? s.attrs : []));
    const open = known ? inside : [...attrs, ...inside], total = open.reduce((n, a) => n * a.choices.length, 1);
    const budget = n ? 1_000 : 20_000, tries = Math.min(budget, known ? total * worked.length : total);
    const step = total <= most ? 1 : stride(total);
    for (let k = 0, left = most; k < tries && left > 0; k++) {
      const chosen: Choice = total <= budget ? theChoice(open, (k * step) % total) : atRandom(open, pick);
      if (known) for (const [a, value] of worked[pick(worked.length)]) chosen.set(a, value);
      const attrsOf = (s: Stand & object) => Object.fromEntries(s.op.attrNames.map((name, i) => [name, chosen.get(s.attrs[i])]));
      if (!checks.every(ok => ok(chosen))) continue;
      if (!fill.every(s => typeof s !== 'object' || meaningOf(s.op)!.valid(attrsOf(s)))) continue;
      const params: Filling['params'] = vars.map(v => ({ ...v }));
      fill.forEach((s, i) => {
        if (typeof s !== 'object') return;
        const type = (k: number) => takesAt(meaningOf(s.op)!, k) ?? 'i32';
        s.args.forEach((at, k) => (params[at] = { name: `${vars[i].name}${k + 1}`, type: type(k) }));
      });
      const fired = yield {
        params,
        build(b, given) {
          const at: Record<string, AnyValue> = {}, bound: Record<string, unknown> = {};
          const op = (s: Stand & object) => (b as any)[s.op.name](...s.args.map(a => given[a]), ...(s.attrs.length ? [attrsOf(s)] : []));
          fill.forEach((s, i) => (at[vars[i].name] = typeof s === 'number' ? given[s] : op(s)));
          return { root: make(b, at, chosen, bound), bound };
        },
      };
      if (!fired) continue;
      left--;
      if (!n) worked.push(chosen);
    }
  }
}

/** a value for each attribute */
type Choice = Map<Attribute, unknown>;
/** the k-th of all choices */
function theChoice(attrs: Attribute[], k: number): Choice {
  const chosen: Choice = new Map();
  for (const a of attrs) {
    chosen.set(a, a.choices[k % a.choices.length]);
    k = Math.floor(k / a.choices.length);
  }
  return chosen;
}
/** a step that visits all of `total` places, far from the last one each time: it has no factor in common with total */
function stride(total: number): number {
  const shared = (a: number, b: number): number => (b ? shared(b, a % b) : a);
  let step = Math.max(1, Math.floor(total * 0.618));
  while (shared(step, total) > 1) step++;
  return step;
}
/** a random choice: the small numbers at the front of the lists more often */
const atRandom = (attrs: Attribute[], pick: (below: number) => number): Choice =>
  new Map(attrs.map(a => [a, a.choices[pick(pick(a.choices.length) + 1)]]));
