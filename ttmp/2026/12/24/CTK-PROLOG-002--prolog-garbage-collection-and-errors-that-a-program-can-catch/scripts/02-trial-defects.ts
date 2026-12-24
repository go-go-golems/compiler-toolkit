// Small programs that the trial's collector, copy, throw/1 and findall/3 (patches 0006, 0007 and 0010) should get wrong
// according to a reading of its code. Each line: the trial's outcome, and what the reference or the rule says.
//   TRIALS=…/logic-trials node --conditions=ctk-source --stack-size=4000 02-trial-defects.ts
const trials = process.env['TRIALS']; if (!trials) throw Error('TRIALS=<the worktree with the patches applied>');
const { compile, engines, optimize, answers, Uncaught } = await import(`${trials}/apps/prolog/src/index.ts`);
const { LIBRARY } = await import(`${trials}/apps/prolog/src/library.ts`), { read } = await import(`${trials}/trials/prolog/programs.ts`);
const { text } = await import(`${trials}/apps/prolog/test/reference.ts`), { Prolog } = globalThis as any;
const MB = 1 << 20, library = read(LIBRARY).clauses;
function trial(p: string, q: string, options: object = {}): string {
  const { clauses, dynamic } = read(p), c = compile(clauses, [new Prolog.Reader(q).query().term], { library, dynamic, collect: true, ...options });
  optimize(c);
  const e = engines.wasm(c.program, c.at.end);
  let out: string;
  try { out = answers(c, e, 3).map((ts: any) => text(ts) || 'yes').join(' ; ') || 'no'; }
  catch (x: any) { out = x instanceof Uncaught ? 'error ' + text([x.term]) : `STOPS: ${x.message}`; }
  return `${out.length > 150 ? `${out.slice(0, 150)}…` : out} (${e.collections()} collections)`;
}
const build = 'build(0, []) :- !. build(N, [N|T]) :- M is N - 1, build(M, T). left(0, a) :- !. left(N, f(T, 1)) :- M is N - 1, left(M, T). right(0, a) :- !. right(N, f(1, T)) :- M is N - 1, right(M, T). loop(0) :- !. loop(N) :- M is N - 1, loop(M). ';
const trash = build + 'trash(0) :- !. trash(N) :- build(100, _), M is N - 1, trash(M). ', env = { envBytes: 128 * MB };
const rows: [string, string, string, string, object?][] = [
  ['a list of a million elements is marked', build + 't :- build(1000000, L), loop(100000), L = [X|_], X = 1000000.', 't', 'yes', env],
  ['a term nested 100,000 deep in its last argument', build + 't :- right(100000, T), loop(100000), nonvar(T).', 't', 'yes', env],
  ['a term nested 100,000 deep in its first argument', build + 't :- left(100000, T), loop(100000), nonvar(T).', 't', 'yes', env],
  ['the same, a million deep', build + 't :- left(1000000, T), loop(100000), nonvar(T).', 't', 'yes', env],
  ['a list of 100,000 elements in a heap of 1 MB', trash + 't :- build(100000, L), trash(1000), L = [X|_], X = 100000.', 't', 'yes', { ...env, heapBytes: MB }],
  ['a list that does not fit', build + 'grow(L) :- grow([a|L]).', 'catch(grow([]), error(E, _), true)', 'E = resource_error(memory)', { heapBytes: MB }],
  ['garbage before a large findall/3', trash + 'n(1). n(2). n(3). n(4). t :- trash(1000), findall(A-B-C-D-E-F, (n(A), n(B), n(C), n(D), n(E), n(F)), L), L = [_|_].', 't', 'yes', { heapBytes: MB, sideBytes: 8 * MB, first: 1 << 18 }],
  ['answers beyond the side area', 'n(1). n(2). n(3). n(4).', 'catch((findall(A-B-C-D-E-F, (n(A), n(B), n(C), n(D), n(E), n(F)), _), fail), error(X, _), true)', 'X = resource_error(memory)', { sideBytes: 1 << 16 }],
  ['findall/3 with a term that contains itself', '', 'X = f(X), catch((findall(X, true, _), fail), error(E, _), true)', 'an error the program can catch'],
  ['throw/1 with a term that contains itself', '', 'X = f(X), catch((throw(X), fail), error(E, _), true)', 'an error the program can catch'],
  ['copying a term nested 100,000 deep in its first argument', build + 't :- left(100000, T), findall(T, true, [_]).', 't', 'yes', { ...env, sideBytes: 8 * MB }],
  ['a result of 29 bits', '', 'X = 100000000, catch(Y is X + X, error(E, _), true)', 'E = evaluation_error(int_overflow)'],
  ['a result of 33 bits', '', 'X = 100000000, catch(Y is X * X, error(E, _), true)', 'E = evaluation_error(int_overflow)'],
  ['a wrong list for the answers', '', 'catch(findall(X, true, a), error(E, _), true)', 'E = type_error(list,a)'],
  ['a wrong end of the list for the answers', '', 'catch(findall(X, true, [_|b]), error(E, _), true)', 'E = type_error(list,[_A|b])'],
  ['a goal that is a number', '', 'catch(call(1), error(E, _), true)', 'E = type_error(callable,1)'],
  ['a loop that cuts in each step', 'p(1). p(2). f(_, _). loop(0) :- !. loop(N) :- X = Y, p(Y), !, f(X, Y), M is N - 1, loop(M).', 'loop(1000000)', 'yes', { heapBytes: MB, trailBytes: 1 << 16 }],
  ['terms written while a recursion of 40,000 steps ends', 'f(0, a) :- !. f(N, X) :- M is N - 1, f(M, Y), X = g(Y, N, N, N, N, N). ok(a, _) :- !. ok(g(Y, N, N, N, N, N), N) :- M is N - 1, ok(Y, M). t :- f(40000, X), ok(X, 40000).', 'catch(t, error(E, _), true)', 'E = resource_error(memory)', { heapBytes: MB }],
];
console.log('| Program | Trial | Should be |\n|---|---|---|');
for (const [what, p, q, want, options] of rows) console.log(`| ${what} | ${trial(p, q, options).replace(/\|/g, '\\|')} | ${want.replace(/\|/g, '\\|')} |`);
