// Questions to this system, and their outcomes as one line of text each, in the form of the textbook's conformance table.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { check as refuse, engines, naming, Operators, prolog, readGoal, readProgram, solutions, SourceError, Uncaught, waiting, writeq } from '../src/index.ts';
import type { OpenOptions, Options, Source, Term } from '../src/index.ts';
import { con, variable } from '../src/cells.ts';
import { args, keyOf } from '../src/clauses.ts';
import { answer, named, told } from '../src/prolog.ts';
import { conjuncts } from '../src/reader.ts';
import { Prolog } from './reference.ts';
import { shown, together } from './together.ts';

/** `host`: the reader, the writer or the table of operators gave the outcome, and the engine did not run */
export interface Outcome { got: string; by: 'engine' | 'host' }

export const CHECKS = process.env['TK_CHECKS'] === '1';
/** Small areas. The second run of `npm test`, with TK_CHECKS=1, collects at every call and overwrites what is given up: a cell that the collector forgets is an error then. */
export const small: Options = { heapBytes: 1 << 20, envBytes: 1 << 18, choiceBytes: 1 << 18, sideBytes: 1 << 18, ...CHECKS ? { collect: 'stress' } : {} };
/** a collection at every call in both runs */
export const stress: Options = { ...small, collect: 'stress' };
/** The argument of syntax_error says what is wrong, in the words of each system. */
const kind = (t: Term) => `error ${writeq(keyOf(t) === 'error/2' ? args(t)[0] : t, { name: naming() }).replace(/^syntax_error\(.*/s, 'syntax_error')}`;
/** The variables in a text are named after their addresses. Here they are _A, _B … in the order in which they appear. */
const variables = (text: string) => { const name = naming(); return text.replace(/\b_G\d+/g, x => name(variable(x))); };
const MOST = 6;
/** what the reader refuses although the standard allows it */
const OUTSIDE = /is a float|only 28-bit integers|is not a directive/;

/** for programs whose heap grows: a collection at every call would take the square of the time */
export const large: Options = { ...small, collect: true };

/** What the host says about a goal without an engine: the reader refuses it, or it only declares an operator, which belongs to the reader and the writer. Otherwise its term. */
function read(source: Source, goal: string): Outcome | Term {
  let term: Term;
  try { term = readGoal(goal, source); } catch (e) { return refused(e); }
  if (keyOf(term) !== 'op/3') return term;
  const mistake = new Operators().declare(args(term));
  return { got: mistake ? kind(mistake.error) : 'yes', by: 'host' };
}
function refused(e: unknown): Outcome {
  if (!(e instanceof SourceError)) throw e;
  return { got: OUTSIDE.test(e.message) ? `refused: ${e.message}` : 'error syntax_error', by: 'host' };
}
/** what a run gives: its answers up to MOST, what it writes, and how it ends */
function outcome(answers: Iterable<{ toString(): string }>, output: () => string): Outcome {
  const found: string[] = [];
  let end = '';
  try { for (const answer of answers) if (found.push(String(answer)) > MOST) { found[MOST] = '...'; break; } }
  catch (e) { end = e instanceof Uncaught ? kind(e.term) : `refused: ${(e as Error).message}`; }
  return { got: [...output() ? [`writes ${variables(output())}`] : [], ...found, ...end ? [end] : found.length ? [] : ['no']].join(' ; '), by: 'engine' };
}

/** The outcome of one goal, in a compiled program of its own. */
export function ask(program: string, goal: string, options?: OpenOptions): Outcome;
/** The outcomes of many goals, from one compiled program. Each is a run of its own. */
export function ask(program: string, goals: readonly string[], options?: OpenOptions): Outcome[];
export function ask(program: string, goal: string | readonly string[], { engine = 'wasm', plan, compile = small, ...options }: OpenOptions = {}): Outcome | Outcome[] {
  let source: Source, output = '';
  try { source = readProgram(program); } catch (e) { return typeof goal === 'string' ? refused(e) : goal.map(() => refused(e)); }
  const { clauses, operators } = source;
  if (typeof goal === 'string') {
    const term = read(source, goal);
    return 'got' in term ? term : outcome(prolog.open(program, { engine, plan, compile, write: text => { output += text; }, ...options }).query(goal), () => output);
  }
  const terms = goal.map(g => read(source, g)), goals = terms.filter(t => !('got' in t)).map(t => conjuncts(t as Term));
  if (!goals.length) return terms as Outcome[];
  refuse([...clauses, ...goals.map(body => ({ head: con('goal'), body }))]);
  const many = together(clauses, goals, { ...compile, dynamic: [...new Set(source.dynamic.map(d => d.key))] }, plan);
  const e = (typeof engine === 'string' ? engines[engine] : engine)(many.compiled.program, many.compiled.at.end);
  let k = 0;
  const answers = function* (k: number) {
    const query = shown(goals[k]);
    for (const terms of solutions(many.compiled, many.ask(e, k), (how, t) => { output += told(how, t, operators); })) {
      const all = named(query, [...many.values(terms), ...waiting(many.compiled, e)]);
      yield answer(query, all.slice(0, query.length), operators, all.slice(query.length));
    }
  };
  try { return terms.map(t => { output = ''; return 'got' in t ? t : outcome(answers(k++), () => output); }); } finally { e.close(); }
}

const reference = Prolog.runner();
/** the goals with the outcomes of the textbook's system */
export const wanted = (goals: readonly string[], program = ''): [goal: string, want: string][] => goals.map(goal => [goal, reference(program, goal)]);
type Rows = readonly (readonly [goal: string, want: string])[];
/**
 * How the goals of a large program run: optimized, on Wasm and with a collection at every call in the first run of `npm test`,
 * and on the interpreter in the second. There the checks of the toolkit make the optimizer three times as slow as the compiler,
 * and a collection at every call takes the interpreter longer than both.
 */
export const how = (heapTop: 'argument' | 'global' = 'global'): OpenOptions => CHECKS ? { engine: 'mid', plan: false, compile: { ...large, heapTop } } : { compile: { ...stress, heapTop } };
/**
 * The questions of several tests, answered by one compiled program: `check` and `agree` take goals and return the body of a test.
 * They have to be called before the first of these tests runs, which compiles the program and asks everything.
 */
export function questions(program: string, options = how()) {
  const all: string[] = [];
  let got: Outcome[] | undefined;
  /** the outcomes of the goals are these */
  const check = (rows: Rows) => {
    const from = all.length;
    assert.ok(!got, 'the program is compiled already');
    all.push(...rows.map(([goal]) => goal));
    return () => { got ??= ask(program, all, options); assert.deepEqual(rows.map(([goal], i) => [goal, got![from + i].got]), rows); };
  };
  /** the outcomes are those of the textbook's system */
  const agree = (goals: readonly string[]) => check(wanted(goals, program));
  return { check, agree };
}
/** The questions of one test. */
export const check = (rows: Rows, program = '', options = how()): void => questions(program, options).check(rows)();
export const agree = (program: string, goals: readonly string[], options = how()): void => questions(program, options).agree(goals)();
/** For what neither compiles nor runs a program, or runs one in a process of its own: the second run of `npm test` would only repeat it. */
export const once: typeof test = CHECKS ? (() => {}) as any : test;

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
