// A question of the textbook's conformance table, answered by this system: the outcome as one line of text.
import assert from 'node:assert/strict';
import { naming, Operators, prolog, readGoal, readProgram, SourceError, Uncaught, writeq } from '../src/index.ts';
import type { OpenOptions, Options, Term } from '../src/index.ts';
import { variable } from '../src/cells.ts';
import { args, keyOf } from '../src/clauses.ts';
import { Prolog } from './reference.ts';

/** `host`: the reader, the writer or the table of operators gave the outcome, and the engine did not run */
export interface Outcome { got: string; by: 'engine' | 'host' }

/** The second run of `npm test`, with TK_CHECKS=1, collects at every call and overwrites what is given up: a cell that the collector forgets is an error then. */
export const small: Options = { heapBytes: 1 << 20, envBytes: 1 << 18, choiceBytes: 1 << 18, sideBytes: 1 << 18, ...process.env['TK_CHECKS'] === '1' ? { collect: 'stress' } : {} };
/** The argument of syntax_error says what is wrong, in the words of each system. */
const kind = (t: Term) => `error ${writeq(keyOf(t) === 'error/2' ? args(t)[0] : t, { name: naming() }).replace(/^syntax_error\(.*/s, 'syntax_error')}`;
/** The variables in a text are named after their addresses. Here they are _A, _B … in the order in which they appear. */
const variables = (text: string) => { const name = naming(); return text.replace(/\b_G\d+/g, x => name(variable(x))); };
const MOST = 6;
/** what the reader refuses although the standard allows it */
const OUTSIDE = /is a float|only 28-bit integers|is not a directive/;

/** for programs whose heap grows: a collection at every call would take the square of the time */
export const large: Options = { ...small, collect: true };

/** A goal that only declares an operator is carried out here: the operators belong to the reader and the writer. */
export function ask(program: string, goal: string, options: OpenOptions = {}): Outcome {
  let source, term: Term;
  try { source = readProgram(program); term = readGoal(goal, source); }
  catch (e) {
    if (!(e instanceof SourceError)) throw e;
    return { got: OUTSIDE.test(e.message) ? `refused: ${e.message}` : 'error syntax_error', by: 'host' };
  }
  if (keyOf(term) === 'op/3') { const mistake = new Operators().declare(args(term)); return { got: mistake ? kind(mistake.error) : 'yes', by: 'host' }; }
  let output = '';
  const found: string[] = [];
  let end = '';
  try {
    for (const answer of prolog.open(program, { compile: small, write: text => { output += text; }, ...options }).query(goal)) if (found.push(String(answer)) > MOST) { found[MOST] = '...'; break; }
  } catch (e) { end = e instanceof Uncaught ? kind(e.term) : `refused: ${(e as Error).message}`; }
  return { got: [...output ? [`writes ${variables(output)}`] : [], ...found, ...end ? [end] : found.length ? [] : ['no']].join(' ; '), by: 'engine' };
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
/** predicates with more arguments than a transfer has registers on RV32 */
export const MANY = {
  program: `
  seven(A, B, C, D, E, F, a) :- turn(8, B, C, D, E, F, A, [], _).
  turn(0, A, B, C, D, E, F, L, L) :- !.
  turn(N, A, B, C, D, E, F, L, [A-F|R]) :- N > 0, M is N - 1, turn(M, B, C, D, E, F, A, [N|L], R).
  p(1, 2, 3, 4, 5, 6, 7, X, Y, Z) :- q(X), q(Y), Y > X, Z = f(X, Y).
  p(X, _, _, _, _, _, _, last, X, Z) :- q(Z).
  q(1). q(2).
  sum(A, B, C, D, E, F, G, H, S) :- S is A + B * C + D * E + F * G + H.`,
  goals: ['turn(5, a, b, c, d, e, f, [], L)', 'seven(1, 2, 3, 4, 5, 6, X)', 'p(1, 2, 3, 4, 5, 6, 7, X, Y, Z)', 'p(A, B, C, D, E, F, G, H, I, J)', 'G = p(A, 2, 3, 4, 5, 6, 7, X, Y, Z), G, Z = 2', 'call(sum(1, 2), 3, 4, 5, 6, 7, 8, S)', 'call(sum(1), 2, 3, 4, 5, 6, 7, 8, S)',
    'call(p(1, 2, 3), 4, 5, 6, 7, X, Y, 2)', 'call(sum, 1, 2, 3, 4, 5, 6, 7)', 'call(call, sum(1, 2), 3, 4, 5, 6, 7, 8)', 'G = nosuch(1, 2, 3, 4, 5, 6, 7, 8, 9), G'],
};
