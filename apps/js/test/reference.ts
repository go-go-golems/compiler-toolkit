// reference.ts — the ign interpreter as the reference of the compiled tiers' tests: every function of a corpus program
// as JavaScript calls it, after the program's top level has run (with a silent console) to make the closures.
import { HostRuntime, importProgram, translate } from '../src/index.ts';
import { fixture } from './corpus.ts';

/** what the reference gives for an input it did not finish (null is a value a function may return) */
export const SKIP: unique symbol = Symbol('skip');

/** why the reference gave no answer for an input: it ran out of steps, of calls, or of stack */
export class Budget extends Error {}

/**
 * Every integer function of every corpus program on the ign interpreter, as JavaScript calls it, with a bound on the
 * values one call evaluates (rt.fuel) and on the calls one input makes (so that recursion is bounded too): an input that
 * exceeds either, or the stack, gives SKIP, and is skipped rather than hung on (sum(2147483647) loops 2³¹ times,
 * collatz(0) forever, fib(64) makes 2⁴⁴ calls).
 */
export function bounded(program: string, fuel: number, maxCalls: number): Map<string, (args: unknown[]) => unknown> {
  const { module } = translate(importProgram(fixture(program).listing, fixture(program).source));
  const rt = new HostRuntime(module, Object.create(globalThis, { console: { value: { log() {} } } }));
  const closures = new Map<string, (...a: unknown[]) => unknown>();
  const make = rt.newClosure.bind(rt);
  rt.newClosure = (fn, context) => {
    const c = make(fn, context) as (...a: unknown[]) => unknown;
    closures.set(fn, c);
    return c;
  };
  // the top level makes the closures; a program whose top level throws (throw.js) has made them by then
  try {
    rt.main();
  } catch {
    // its output is not what this reference is for
  }
  rt.fuel = fuel;
  let calls = 0;
  const call = rt.call.bind(rt);
  rt.call = (callee, receiver, args) => {
    if (++calls > maxCalls) throw new Budget();
    return call(callee, receiver, args);
  };
  return new Map(
    [...closures].map(([name, c]) => [
      name,
      (args: unknown[]) => {
        calls = 0;
        try {
          return c(...args);
        } catch (e) {
          if (e instanceof Budget || e instanceof RangeError || /out of fuel/.test(String(e))) return SKIP;
          throw e;
        }
      },
    ]),
  );
}

