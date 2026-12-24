// A question of the textbook's conformance table, answered by this system: the outcome as one line of text.
import assert from 'node:assert/strict';
import { naming, Operators, prolog, readGoal, readProgram, SourceError, Uncaught, writeCanonical, writeq } from '../src/index.ts';
import type { OpenOptions, Options, Term } from '../src/index.ts';
import { args, keyOf } from '../src/clauses.ts';
import { Prolog } from './reference.ts';

/** `host`: the reader, the writer or the table of operators gave the outcome, and the engine did not run */
export interface Outcome { got: string; by: 'engine' | 'host' }

export const small: Options = { heapBytes: 1 << 20, envBytes: 1 << 18, choiceBytes: 1 << 18, trailBytes: 1 << 17 };
const kind = (t: Term) => `error ${writeq(keyOf(t) === 'error/2' ? args(t)[0] : t, { name: naming() })}`;
const MOST = 6;
/** what the reader refuses although the standard allows it */
const OUTSIDE = /is a float|only 28-bit integers|is not a directive/;

/** Goals that only write or declare an operator are carried out here, until package P5 has predicates for them. */
export function ask(program: string, goal: string, options: OpenOptions = {}): Outcome {
  let source, term: Term;
  try { source = readProgram(program); term = readGoal(goal, source); }
  catch (e) {
    if (!(e instanceof SourceError)) throw e;
    return { got: OUTSIDE.test(e.message) ? `refused: ${e.message}` : 'error syntax_error', by: 'host' };
  }
  const { operators } = source, name = naming(), [first] = args(term);
  switch (keyOf(term)) {
    case 'writeq/1': return { got: `writes ${writeq(first, { operators, name })} ; yes`, by: 'host' };
    case 'write_canonical/1': return { got: `writes ${writeCanonical(first, { name })} ; yes`, by: 'host' };
    case 'op/3': { const mistake = new Operators().declare(args(term)); return { got: mistake ? kind(mistake.error) : 'yes', by: 'host' }; }
  }
  const found: string[] = [];
  let end = '';
  try {
    for (const answer of prolog.open(program, { compile: small, ...options }).query(goal)) if (found.push(String(answer)) > MOST) { found[MOST] = '...'; break; }
  } catch (e) { end = e instanceof Uncaught ? kind(e.term) : `refused: ${(e as Error).message}`; }
  return { got: [...found, ...end ? [end] : []].join(' ; ') || 'no', by: 'engine' };
}

const ways = [{ engine: 'native' }, { plan: false, compile: { ...small, heapTop: 'global' } }, { plan: false }] satisfies OpenOptions[];
/** The outcomes are those of the textbook's system: optimized on Wasm, on the interpreter, and in turns in three other ways. */
export function agree(program: string, goals: readonly string[]): void {
  const reference = Prolog.runner();
  goals.forEach((goal, i) => {
    const want = reference(program, goal);
    for (const how of [{}, { engine: 'mid', plan: false }, ways[i % 3]] satisfies OpenOptions[]) assert.equal(ask(program, goal, how).got, want, `${goal} ${JSON.stringify(how)}`);
  });
}
