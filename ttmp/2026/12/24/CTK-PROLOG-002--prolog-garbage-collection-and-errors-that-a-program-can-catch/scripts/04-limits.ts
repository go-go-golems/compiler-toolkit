// The programs of 02-trial-defects.ts and some larger ones on the prototype: what happens at the limits of the memory, and with
// terms that are long, deep, or contain themselves. Run it in the copy that 00-prototype.sh makes:
//   node --conditions=ctk-source --stack-size=4000 p7/04-limits.ts [wasm|native|mid|rv32]
import { answers, compile, engines, optimize, readGoal, readProgram, Uncaught, writeq } from '../apps/prolog/src/index.ts';
import { rv32 } from '../apps/prolog/src/rv32.ts';
import { conjuncts } from '../apps/prolog/src/reader.ts';

const engine = process.argv[2] ?? 'wasm', MB = 1 << 20, make = engine === 'rv32' ? rv32 : engines[engine];
function run(p: string, q: string, options: object): string {
  const c = compile(readProgram(p).clauses, conjuncts(readGoal(q)) as any, options);
  optimize(c);
  const e = make(c.program, c.at.end), t = performance.now();
  let out: string;
  try { out = answers(c, e, 1).map(ts => c.query.map((v, i) => `${v.name} = ${writeq(ts[i])}`).join(', ') || 'yes').join(' ; ') || 'no'; }
  catch (x) { out = x instanceof Uncaught ? 'error ' + writeq(x.term) : `STOPS: ${(x as Error).message}`; }
  const ms = performance.now() - t, n = e.memory().getInt32(c.at.collections, true);
  e.close();
  return `${out.slice(0, 120).replace(/\|/g, '\\|').replace(/_G\d+/g, '_')} | ${n} | ${ms.toFixed(0)}`;
}
const build = 'build(0, []) :- !. build(N, [N|T]) :- M is N - 1, build(M, T). left(0, a) :- !. left(N, f(T, g(N))) :- M is N - 1, left(M, T). right(0, a) :- !. right(N, f(g(N), T)) :- M is N - 1, right(M, T). '
  + 'trash(0) :- !. trash(N) :- build(100, _), M is N - 1, trash(M). pairs(0, []) :- !. pairs(N, [N-_|T]) :- M is N - 1, pairs(M, T). ';
const four = 'n(1). n(2). n(3). n(4). ', six = 'findall(A-B-C-D-E-F, (n(A), n(B), n(C), n(D), n(E), n(F)), ';
const rows: [string, string, string, object?][] = [
  ['a list of a million elements', build + 't :- build(1000000, L), trash(20000), L = [X|_], X = 1000000.', 't'],
  ['a million pairs with variables', build + 't :- pairs(1000000, L), trash(20000), L = [X|_], X = 1000000-_.', 't'],
  ['a term nested a million deep in its last argument', build + 't :- right(1000000, T), trash(20000), T = f(g(1000000), _).', 't'],
  ['a term nested a million deep in its first argument', build + 't :- left(1000000, T), trash(20000), T = f(_, g(1000000)).', 't'],
  ['a copy of a list of a million elements', build + 't :- build(1000000, L), findall(L, true, [M]), M = [X|_], X = 1000000.', 't', { sideBytes: 32 * MB }],
  ['a copy of the term nested a million deep in its first argument', build + 't :- left(1000000, T), findall(T, true, [M]), M = f(_, g(1000000)).', 't', { sideBytes: 48 * MB }],
  ['a list of 100,000 elements in a heap of 1 MB', build + 't :- build(100000, L), trash(1000), L = [X|_], X = 100000.', 't', { heapBytes: MB }],
  ['a list that does not fit', 'grow(L) :- grow([a|L]).', 'catch(grow([]), error(E, _), true)', { heapBytes: MB }],
  ['the same without catch/3', 'grow(L) :- grow([a|L]).', 'grow([])', { heapBytes: MB }],
  ['environments without an end', 'down :- down, true.', 'catch(down, error(E, _), true)'],
  ['choice points without an end', 'more :- more. more.', 'catch(more, error(E, _), true)'],
  ['garbage before a large findall/3', build + four + `t :- trash(1000), ${six}L), L = [_|_].`, 't', { heapBytes: MB, sideBytes: 8 * MB, first: 1 << 18 }],
  ['findall/3 of 10,000 times 1 KB in a heap of 1 MB', build + `more(N, N) :- !. more(_, _). more(M, N) :- K is M + 1, more(K, N). t(E) :- build(100, L), catch((findall(L, more(1, 10000), _), E = no_error), error(E, _), true).`, 't(E)', { heapBytes: MB, sideBytes: 16 * MB }],
  ['answers beyond the side area', four, `catch((${six}_), fail), error(X, _), true)`, { sideBytes: 1 << 16 }],
  ['findall/3 with a term that contains itself', 't :- X = f(X), findall(X, true, [Y]), Y = f(Z), Z = f(Y1), Y1 = f(_).', 't'],
  ['throw/1 with a term that contains itself', 't(A-B) :- X = [a|X], catch(throw(X), [A, B|_], true).', 't(E)'],
  ['findall/3 whose result is a list that contains itself', 't(E) :- L = [a|L], catch(findall(_, true, L), error(type_error(E, _), _), true).', 't(E)'],
  ['a term that is shared 40 times over', 'twice(0, a) :- !. twice(N, f(X, X)) :- M is N - 1, twice(M, X). t :- twice(40, T), findall(T, true, [U]), U = f(_, _).', 't'],
  ['a goal with a million parts', build + "goal(0, true) :- !. goal(N, (true , G)) :- M is N - 1, goal(M, G). t :- goal(1000000, G), G.", 't'],
  ['a goal that needs a collection', build + "goal(0, true) :- !. goal(N, (true , G)) :- M is N - 1, goal(M, G). t :- goal(20000, G), trash(900), G.", 't', { heapBytes: MB, first: 1 << 18 }],
  ['a million steps with a cut', 'p(1). p(2). f(_, _). loop(0) :- !. loop(N) :- p(Y), !, f(X, Y), g(X), M is N - 1, loop(M). g(1).', 'loop(1000000)', { heapBytes: MB }],
  ['a million steps with catch/3', 'loop(0) :- !. loop(N) :- catch(true, _, true), M is N - 1, loop(M).', 'loop(1000000)', { heapBytes: MB, envBytes: MB >> 2, choiceBytes: MB >> 2, sideBytes: MB >> 2 }],
  ['300,000 steps with throw/1', 'loop(0) :- !. loop(N) :- catch(throw(a), a, true), M is N - 1, loop(M).', 'loop(300000)', { heapBytes: MB, envBytes: MB >> 2, choiceBytes: MB >> 2, sideBytes: MB >> 2 }],
  ['300,000 steps with findall/3', 'p(1). p(2). loop(0) :- !. loop(N) :- findall(X, p(X), _), M is N - 1, loop(M).', 'loop(300000)', { heapBytes: MB, envBytes: MB >> 2, choiceBytes: MB >> 2, sideBytes: MB >> 2 }],
  ['300,000 errors of arithmetic', 'loop(0) :- !. loop(N) :- catch(X is N // 0, error(_, _), true), M is N - 1, loop(M).', 'loop(300000)', { heapBytes: MB, envBytes: MB >> 2, choiceBytes: MB >> 2, sideBytes: MB >> 2 }],
];
const only = process.argv[3];
console.log(`${engine}\n\n| Program | Outcome | Collections | ms |\n|---|---|---:|---:|`);
for (const [what, p, q, options] of rows) if (!only || what.includes(only)) console.log(`| ${what} | ${run(p, q, options ?? {})} |`);
