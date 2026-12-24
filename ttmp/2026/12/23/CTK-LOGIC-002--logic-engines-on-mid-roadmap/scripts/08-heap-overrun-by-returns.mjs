// The overrun of the heap by returns, with the default areas and with a heap of 1 MB. node … returns.mjs WORKTREE
const root = process.argv[2], m = await import(`file://${root}/apps/prolog/src/index.ts`), { conjuncts } = await import(`file://${root}/apps/prolog/src/reader.ts`);
const run = (args, n, options) => {
  const ns = Array(args).fill('N').join(', '), p = `f(0, a) :- !. f(N, X) :- M is N - 1, f(M, Y), X = g(Y, ${ns}). ok(a, _) :- !. ok(g(Y, ${ns}), N) :- M is N - 1, ok(Y, M).`;
  const c = m.compile(m.readProgram(p).clauses, conjuncts(m.readGoal(`f(${n}, X), ok(X, ${n})`)), options), e = m.engines.wasm(c.program, c.at.end);
  try { return ['no', 'yes', 'error'][e.start()]; } catch (x) { return x.message; }
};
for (const n of [20000, 31000, 35000, 40000, 60000]) console.log(`1 MB heap, 5 numbers, N = ${n}: ${run(5, n, { heapBytes: 1 << 20, envBytes: 1 << 21, choiceBytes: 1 << 20, trailBytes: 1 << 20 })}`);
for (const [args, n] of [[5, 500000], [5, 800000], [5, 1000000], [20, 500000], [20, 700000], [20, 800000], [40, 380000], [40, 400000], [40, 420000], [40, 500000]]) console.log(`default areas, ${args} numbers, N = ${n}: ${run(args, n, {})}`);
