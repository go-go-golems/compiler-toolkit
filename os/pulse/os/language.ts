import { policy, requireThat as check, fields } from './kernel'
export function decode(
  text: string,
  dialect: string,
  keys: string[],
  optional: string[] = [],
) {
  check(
    typeof text === 'string' &&
      new TextEncoder().encode(text).length <= policy.wire,
    'Program exceeds wire budget',
  )
  const p = JSON.parse(text)
  check(
    fields(p, [
      'dialect',
      ...keys,
      ...optional.filter((k) => p && Object.hasOwn(p, k)),
    ]) && p.dialect === dialect + '/1',
    'Expected ' + dialect + '/1',
  )
  return p
}
export function finite(x: any) {
  check(Number.isFinite(x), 'Expected a finite number')
  return x as number
}
export function between(x: any, lo: number, hi: number) {
  check(finite(x) >= lo && x <= hi, 'Expected ' + lo + ' … ' + hi)
  return x as number
}
export function integer(x: any, min: number, max: number) {
  check(Number.isInteger(x), 'Expected integer')
  return between(x, min, max)
}
export const ops = {
  add: (a, b) => a + b,
  sub: (a, b) => a - b,
  mul: (a, b) => a * b,
  mod: (a, b) => a % b,
  lt: (a, b) => Number(a < b),
  eq: (a, b) => Number(a === b),
  max: Math.max,
  min: Math.min,
}
type Env = Record<string, number>
// Compile only the closed numeric expression vocabulary into trusted evaluators.
export function expressions(names: string[], turns = 1) {
  let cost = 0
  function compile(x: any, depth = 0): (env: Env) => number {
    check(
      depth < 32 && ++cost * turns <= policy.work,
      'Expression work or depth exceeded',
    )
    if (typeof x === 'number') {
      finite(x)
      return () => x
    }
    if (typeof x === 'string' && names.includes(x))
      return (env) => finite(env[x])
    check(
      Array.isArray(x) &&
        typeof x[0] === 'string' &&
        Object.hasOwn(ops, x[0]) &&
        x.length === 3,
      'Unknown expression ' + JSON.stringify(x)?.slice(0, 60),
    )
    const a = compile(x[1], depth + 1),
      b = compile(x[2], depth + 1),
      op = ops[x[0]]
    return (env) => finite(op(a(env), b(env)))
  }
  return { compile, work: () => cost * turns }
}
