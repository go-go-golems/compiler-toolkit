import { tk } from '@go-go-golems/compiler-toolkit';
import { Expr } from './expr.ts';
import type { Program } from './expr.ts';

// These constructors are the entire RHS language. Each recipe works on CTK values and on class IDs.
// Arbitrary CTK callbacks (in particular, those inspecting a matched value) are not equations.
interface Constructors<T> {
  add(x: T, y: T): T;
  twice(x: T): T;
  shift(x: T): T;
}
type Recipe = <T>(env: (name: string) => T, b: Constructors<T>) => T;

function equation(name: string, lhs: string, build: Recipe) {
  const rules = tk.rules(name, Expr).rule(name).match(lhs)
    .to((env, b) => build(variable => env[variable], b));
  return { name, rules, pattern: rules.ruleNamed(name).pattern!, build, pass: tk.pass(name).rules(rules) };
}

const factor = equation('factor', 'add(twice(x), twice(y))', (get, b) => b.twice(b.add(get('x'), get('y'))));
const strength = equation('strength', 'twice(x)', (get, b) => b.shift(get('x')));
const zero = equation('zero', 'add(x, const 0)', get => get('x'));
export const equations = [strength, factor, zero];

const simplify = tk.pass('simplify').rules(zero.rules, factor.rules);

export function greedy(input: Program, first: 'factor' | 'strength' | 'cleanup' | 'joint'): Program {
  if (first === 'joint') return input.clone().apply(tk.seq(simplify, strength.pass, tk.std.dce));
  if (first === 'cleanup') return input.clone().apply(tk.seq(zero.pass, factor.pass, strength.pass, zero.pass, tk.std.dce));
  const [a, b] = first === 'factor' ? [factor, strength] : [strength, factor];
  return input.clone().apply(tk.seq(a.pass, b.pass, zero.pass, tk.std.dce));
}
