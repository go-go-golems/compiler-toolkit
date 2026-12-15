import { eql } from './equality.ts';
import { fault } from './faults.ts';
import type { Word } from './heap.ts';
import { parseKeywords } from './keywords.ts';
import type { Machine } from './machine.ts';
import type { World } from './world.ts';

export type KeywordLookup = (name: string) => Word | undefined;
export type Predicate = (a: Word, b: Word) => boolean;

export function options(w: World, args: Word[], offset: number, ...names: string[]) {
  const pkg = w.package('KEYWORD');
  const known = names.map(name => pkg.find(name)).filter(key => key !== undefined);
  const pairs = parseKeywords(w, args, offset, known);
  return (name: string) => {
    const key = pkg.find(name);
    return key === undefined ? undefined : pairs.get(key);
  };
}

/* KEY projects both operands of a set comparison, but only the
 * sequence element in a single-item search. */
export function selection(w: World, machine?: Machine) {
  const { heap: h, nil } = w;
  const identity = (x: Word) => x;
  const call = (fn: Word, ...args: Word[]) => {
    if (!machine) throw Error('a Lisp callback requires a running machine');
    return machine.call(fn, args)[0] ?? nil;
  };
  const key = (get: KeywordLookup) => {
    const fn = get('KEY') ?? nil;
    return fn === nil ? identity : (x: Word) => call(fn, x);
  };
  const tests = ['TEST', 'TEST-NOT'];
  function comparison(get: KeywordLookup): Predicate {
    const fn = get('TEST'), reject = get('TEST-NOT');
    if (fn !== undefined && reject !== undefined) fault('cannot supply both :test and :test-not');
    if (fn !== undefined) return (a, b) => call(fn, a, b) !== nil;
    if (reject !== undefined) return (a, b) => call(reject, a, b) === nil;
    return (a, b) => eql(h, a, b);
  }
  function keyed(get: KeywordLookup, test: Predicate): Predicate {
    const project = key(get);
    if (project === identity) return test;
    // Protect the second element during the first callback, then the first
    // key while generating the second. MERGE can call its predicate twice.
    return (a, b) => h.scope(keep => {
      keep(b);
      return test(keep(project(a)), keep(project(b)));
    });
  }

  function matches(get: KeywordLookup, item: Word, suffix: string) {
    if (suffix) return (value: Word) => (call(item, value) !== nil) === (suffix === '-IF');
    const test = comparison(get);
    return (value: Word) => test(item, value);
  }
  return { call, key, comparison, keyed, tests, matches };
}
