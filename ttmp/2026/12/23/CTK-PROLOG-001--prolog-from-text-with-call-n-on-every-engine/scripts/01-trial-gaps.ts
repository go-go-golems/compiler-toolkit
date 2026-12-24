// Goals that the trial of the roadmap ticket answers differently from the textbook's machine. TRIALS is a checkout with
// the trials applied:   cd $TRIALS && TRIALS=$TRIALS node --stack-size=4000 --conditions=ctk-source …/01-trial-gaps.ts
const T = process.env.TRIALS!;
const { solve } = await import(T + '/trials/prolog/programs.ts');
const { Prolog } = globalThis as any;
const P = 'p(1). p(2). map(_, [], []). map(G, [X|Xs], [Y|Ys]) :- call(G, X, Y), map(G, Xs, Ys). size(N, S) :- ( N < 10 -> S = small ; S = large ). t :- fail. u(X) :- p(X), ( X > 1 -> true ; fail ).';
for (const q of ['call((p(Y), X = !, X))', 'call((X = (fail, 1), X))', 'call((p(Y), fail, X))', 'map(size, [7, 50], L)', 'call(size, 7, S)', 'call(nosuch, 7)', 'call(nosuch, 7, 8)', 'call((fail, 1))', "call('$cut'(5))", "call('$goal'(true, 0))", 'call(1)', 'call((fail, \\+ 1))','\\+ 1', '\\+ (fail, 1)', 'call([a])', "call(call)", 'call(call, p, X)', "call(',', p(X), X > 1)", 'call(;, p(X), X = 9)', 'X = p, call(X, 1)', 'call(X is 1 + 2)', 'E = 1 + 2, call(X is E)', 'once(p(X))', 'G = (p(X), !), G']) {
  const b = Prolog.runner()(P, q); let a; try { a = solve(P, q); } catch (e) { a = 'JS: ' + String((e as Error).message).slice(0, 90); }
  console.log(q.padEnd(34), '| book:', b, '| trial:', a);
}
