// Each part of the collector and of catch/3 that could be missing, or done in the wrong order, is left out in a copy of the
// prototype. How many random programs, and which of the fixed programs below, show it? In the copy that 00-prototype.sh makes:
//   node --conditions=ctk-source --stack-size=4000 p7/07-planted-mistakes.ts [COUNT] [PART/PARTS]
// A mistake can make a program run forever. A program that says nothing for 6 seconds is
// stopped, and counts as one that shows it. After three such programs the rest of the kind is left out: `5 of 9` in the table.
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

type Change = [file: string, from: string, to: string];
const MISTAKES: [string, Change[]][] = [
  ['nothing is wrong', []],
  // roots
  ['root: the variables of the query', [['collect.ts', "c.call(f.set, a); c.call(f.mark, c.load(a)); }\n    each", "c.call(f.set, a); }\n    each"]]],
  ['root: the arguments of the call', [['collect.ts', "each(c, 'argument', args, argsEnd, a => { c.call(f.mark, c.load(a)); });", '']]],
  ['root: the environments of the call', [['collect.ts', '    c.call(f.markFrames, c.get(G.cp), c.get(G.e));\n', '']]],
  ['root: the arguments in choice points', [['collect.ts', "lives(c, x, info, undefined, a => { c.call(f.mark, c.load(a)); });", '']]],
  ['root: the environments of choice points', [['collect.ts', '      c.call(f.markFrames, c.load(x, CHOICE.cp), c.load(x, CHOICE.e));\n      const at0', '      const at0']]],
  ['root: arguments from the eighth on', [['compile.ts', 'given0.forEach((x, k) => c.store(', 'given0.slice(0, most).forEach((x, k) => c.store(']]],
  // liveness
  ['live: a variable of the k-th chunk is missing if a later chunk has it too', [['compile.ts', '.filter(([v]) => before.has(v) && later.has(v))', '.filter(([v]) => before.has(v) && later.has(v) && !(r.chunks[k].some(g => [...vars(g)].includes(v)) && r.chunks.slice(k + 1).flat().some(g => [...vars(g)].includes(v))))']]],
  ['live: only the first clause that is left counts', [['compile.ts', 'rules.some(r => !unused(r, args(r.head)[k]))', '!unused(rules[0], args(rules[0].head)[k])']]],
  ['live: words without a value are listed', [['compile.ts', 'before.has(v) && later.has(v)', 'later.has(v)']]],
  // the order of the phases, and what is corrected
  ['order: the trail before the call is marked', [['collect.ts', "    c.call(f.markFrames, c.get(G.cp), c.get(G.e));\n", ''], ['collect.ts', '    // Nothing is older than', '    c.call(f.markFrames, c.get(G.cp), c.get(G.e));\n    // Nothing is older than']]],
  ['order: a choice point is marked before its part of the trail', [['collect.ts', "const info = infoOf(c, c.load(x, CHOICE.alt)), [, k1] =", "const info = infoOf(c, c.load(x, CHOICE.alt)); lives(c, x, info, undefined, a => { c.call(f.mark, c.load(a)); }); const [, k1] ="]]],
  ['order: H is replaced before the trail is looked at', [['collect.ts', "      c.branch(b['i32.lt_u'](r, h), older, drop);", "      c.branch(b['i32.lt_u'](r, c.i(at.heap)), older, drop);"]]],
  ['an entry stays although its variable is younger than the choice point', [['collect.ts', "      c.branch(b['i32.lt_u'](r, h), older, drop);", "      c.branch(b['i32.lt_u'](r, c.i(at.env)), older, drop);"]]],
  ['a dropped entry does not reset its variable', [['collect.ts', 'c.bind(reset); c.store(r, r); c.goto(drop);', 'c.bind(reset); c.goto(drop);']]],
  ['H of the choice points stays', [['collect.ts', '      c.store(x, c.call(f.forward, c.load(x, CHOICE.h)), CHOICE.h);\n', '']]],
  ['HB stays', [['collect.ts', '    c.set(G.hb, c.load(newest, CHOICE.h));\n', '']]],
  ['TR of the choice points stays', [['collect.ts', "      c.store(x, k1, CHOICE.tr);                          // for now: how many entries stay behind it\n", ''], ['collect.ts', "      c.store(x, b['i32.sub'](end, b['i32.shl'](c.load(x, CHOICE.tr), c.i(2))), CHOICE.tr);\n", '']]],
  ['a word of an environment is moved once for each way to it', [['collect.ts', 'c.branch(clear(c, a), move, skip);', 'c.branch(c.i(1), move, skip);']]],
  ['the heap is tested only where a predicate is called', [['compile.ts', 'if (k > 0 && s.h !== h0) {', 'if (false) {']]],
  // errors
  ['catch/3: the newest choice point of a catch/3 counts, even if it has been left', [['side.ts', "      const [cp, e] = c.bind(loop);\n", "      const [cp, e] = c.bind(loop); void cp;\n"], ['side.ts', 'c.branchOut(c.eq(cp, catcher.slot), here);', 'c.goto(here);']]],
  ['catch/3: its choice point stays when the goal has no other answer', [['compile.ts', "c.bind(last); cut(c, unboxed(c, build(c, s, y))); c.goto(done);", 'c.bind(last); c.goto(done);']]],
  ['catch/3: its choice point goes although the goal has other answers', [['compile.ts', 'c.branch(c.eq(c.get(G.b), frame), last, done);', 'c.branch(c.i(1), last, done);']]],
  ['catch/3: the term stays thrown', [['compile.ts', "        if (key === '$ball/2') c.setWord(at.error, c.i(0));\n", '']]],
  ['the side area is not given back', [['side.ts', '    c.setWord(at.side, s);\n    c.ret(to);', '    c.ret(to);']]],
  ['a copy leaves its marks in the term', [['side.ts', "    back(c.bind(done)[0]);\n", "    c.bind(done);\n"]]],
  ['arithmetic: an error in a test tries the next clause', [['compile.ts', 'inline(c, s, r, t, next, fail);', 'inline(c, s, r, t, next, next);']]],
];
/** name, program, query, answers. Every program runs with a collection at every call, compared with the host's, or as its options say */
const FIXED: [string, string, string, string, { watch?: boolean; [option: string]: unknown }?][] = [
  ['query', 'n.', 'X = f(a), n, n', 'f(a)'],
  ['arguments', 'p(X) :- q(f(X)). q(T) :- r(T). r(f(a)).', 'p(X)', 'a'],
  ['environment', 'p(Y) :- X = f(b), n, X = f(Y). n.', 'p(Y)', 'b'],
  ['choice point', 'p(_) :- n, fail. p(f(X)) :- m(X). m(c). n.', 'p(f(X))', 'c'],
  ['environment of a choice point', 'p(Y) :- X = f(d), c, X = f(Y). c :- n, fail. c. n.', 'p(Y)', 'd'],
  ['ten arguments', 'p(_, _, _, _, _, _, _, f(H), f(I), H-I).', 'p(1, 2, 3, 4, 5, 6, 7, f(h), f(i), X)', 'h-i'],
  ['two chunks', 'p(Y) :- X = f(e), n, X = f(Z), n, X = f(Y), Z = Y. n.', 'p(Y)', 'e'],
  ['second clause', 'p(_, _) :- n, fail. p(X, Y) :- X = f(Y). n.', 'p(f(g), Y)', 'g'],
  ['third clause', 'p(_, _) :- n, fail. p(_, _) :- n, fail. p(X, Y) :- X = f(Y). n.', 'p(f(g), Y)', 'g'],
  ['late variable', 't(Y) :- d, p(Y). d :- X = f(1, 2), Z = f(X, X), n, m(X, Z). m(_, _). p(Y) :- n, X = f(h), Z = X, n, X = f(Y), Z = X. n.', 't(Y)', 'h'],
  ['bound since', 'p(Y) :- X = f(Z), c, Z = k, n, X = f(Y). c. c. n.', 'p(Y)', 'k ; k'],
  ['reset', 'p(X) :- X = 1, n, fail. p(2). n.', 'p(X)', '2'],
  ['reset, seen only from the choice point', 't(Y) :- p(_X, Y). p(X, _) :- X = 1, n, n, fail. p(X, Y) :- X = 2, Y = X. n.', 't(Y)', '2'],
  ['early reset', 'go(Z) :- swap(p(1, 2), X), swap(X, Y), pick(Y, _, Z). swap(p(A, B), p(B, A)). pick(Y, K, Z) :- K = tried(Y), Z = r(V), step, end(Y, V). pick(_, K, Z) :- K = none, Z = K. step. end(Y, Y).', 'go(Z)', 'r(p(1,2)) ; none'],
  ['an entry whose choice point is cut', 't(V) :- a, s(W), q(W), n, V = W. s(_). q(V) :- b, V = 1, !. a. a. b. b. n.', 't(V)', '1 ; 1'],
  ['an entry dropped in front of a choice point', 't(Y) :- a, s(W), q(W), c(Y), n(g(1, 2, 3, 4, 5, 6)). s(_). q(V) :- b, V = 1, !. a. a. b. b. c(1). c(2). n(_).', 't(Y)', '1 ; 2 ; 1 ; 2', { first: 5, collect: true, watch: true }],
  ['an error in a test in front of a cut', 'p(X, R) :- X > 0, !, R = big. p(_, small).', 'p(_, R)', 'error error(instantiation_error,_)'],
  ['long loop with cuts', 'p(1). p(2). f(_, _). l(0) :- !. l(N) :- p(Y), !, f(_, Y), M is N - 1, l(M).', 'l(400000), X = 1', '1', { collect: true }],
  ['a deep recursion that writes terms while it ends', 'f(0, a) :- !. f(N, X) :- M is N - 1, f(M, Y), X = g(Y, N, N, N, N, N).', 'catch((f(40000, X), X = a), error(E, _), true)', '_, resource_error(memory)', { collect: true, envBytes: 1 << 21 }],
  ['left catch/3', 'm(1). m(2).', 'catch((catch(m(X), _, true), X > 1, throw(late)), E, true)', '_, late'],
  ['catch/3 with two answers', 'm(1). m(2).', 'catch(m(X), _, true)', '1 ; 2'],
  ['catch/3 in a loop', 'l(0) :- !. l(N) :- catch(true, _, true), M is N - 1, l(M).', 'l(100000), X = 1', '1', { collect: true }],
  ['two catch/3', 'm(1).', 'catch(throw(a), _, true), catch(m(5), _, true), X = 1', ''],
  ['findall/3 in a loop', 'm(1). m(2). l(0) :- !. l(N) :- findall(X, m(X), _), M is N - 1, l(M).', 'l(100000), X = 1', '1', { collect: true }],
  ['a copied term', '', 'X = f(Y), findall(X, true, _), X = f(Z), Z = 1', 'f(1), 1, 1'],
  ['error in a test', 'k(X) :- X > 1, !. k(_).', 'k(a)', 'error error(type_error(evaluable,a/0),_)'],
];
const root = fileURLToPath(new URL('../apps/prolog/', import.meta.url)), [count = '25', part = '0/1'] = process.argv.slice(2), KINDS = ['plain', 'goals', 'compared', 'fixed'];
if (process.env['PLANTED']) await one(process.env['PLANTED'], process.argv[2], +process.argv[3], +process.argv[4]);
else {
  const [k, parts] = part.split('/').map(Number);
  if (!k) console.log(`| Left out or changed | Random programs of ${count} without goals as terms | of ${count} with them | the same, each collection compared with the host's | Fixed programs |\n|---|---:|---:|---:|---|`);
  for (const [i, [name, changes]] of MISTAKES.entries()) {
    if (i % parts !== k) continue;
    const copy = `${root}planted-${process.pid}-${i}/`;
    for (const dir of ['src', 'test']) cpSync(root + dir, copy + dir, { recursive: true });
    for (const [file, from, to] of changes) { const s = readFileSync(`${copy}src/${file}`, 'utf8'); if (s.split(from).length !== 2) throw Error(`${name}: ${s.split(from).length - 1} times ${from}`); writeFileSync(`${copy}src/${file}`, s.replace(from, () => to)); }
    const row: string[] = [];
    for (const kind of KINDS) {
      const n = kind === 'fixed' ? FIXED.length : +count, shown: number[] = [];
      let next = 0;
      for (let runs = 0; next < n && (runs < 3 || kind === 'fixed'); runs++) next = await run(copy, kind, next, n, shown);
      row.push(kind === 'fixed' ? shown.map(i => FIXED[i][0]).join(', ') || 'none' : next < n ? `${shown.length} of ${next}` : String(shown.length));
    }
    rmSync(copy, { recursive: true, force: true });
    console.log(`| ${name} | ${row.join(' | ')} |`);
  }
}

/** Run the programs from `next` on in a process of their own. The result is the first one that has not run. */
function run(copy: string, kind: string, next: number, n: number, shown: number[]): Promise<number> {
  return new Promise(done => {
    const child = spawn(process.execPath, ['--conditions=ctk-source', '--stack-size=4000', fileURLToPath(import.meta.url), kind, String(next), String(n)], { env: { ...process.env, PLANTED: copy }, stdio: ['ignore', 'pipe', 'ignore'] });
    const stop = () => child.kill('SIGKILL');
    let timer = setTimeout(stop, 15000), text = '';
    child.stdout.on('data', d => { clearTimeout(timer); timer = setTimeout(stop, 6000); text += d; });
    child.on('close', () => {
      clearTimeout(timer);
      for (const line of text.split('\n').slice(0, -1)) { const [i, bad] = line.split(' ').map(Number); if (bad) shown.push(i); next = i + 1; }
      if (next < n) shown.push(next++);                   // it was stopped, or the process ended in the middle
      done(next);
    });
  });
}

async function one(copy: string, kind: string, from: number, to: number) {
  const { sources, numbers, expected, found, compare, compareGoals } = await import(copy + 'test/random.ts'), { readProgram, compile, engines, answers, Uncaught, readGoal, writeq } = await import(copy + 'src/index.ts'), { conjuncts } = await import(copy + 'src/reader.ts'), { watched } = await import(copy + 'test/collector.ts');
  const same = (xs: string[]) => xs.map(x => x.replace(/^error error\((.*),[^,]*\)$/, 'error error($1)')).join(' ; '), stress = { collect: 'stress' };
  const fails = (f: () => void) => { try { f(); return false; } catch { return true; } }, program = sources(numbers(77));
  for (let i = 0; i < to; i++) {
    const p = kind === 'goals' ? program() : undefined;
    if (i < from) continue;
    const bad = kind === 'plain' ? fails(() => compare('wasm', 1000 + i, 1, stress)) : kind === 'compared' ? fails(() => compareGoals('wasm', 1000 + i, 1, { ...stress, watch: true })) : kind === 'fixed' ? fixed(FIXED[i]) : (() => {
      const read = { clauses: readProgram(p!.source).clauses, goals: readProgram(`q :- ${p!.goal}.`).clauses[0].body }, want = expected(read);
      if (typeof want === 'string') return false;
      try { const got = found(read, 'wasm', stress, false); return typeof got === 'string' ? !/contains itself/.test(got) : same(got) !== same(want); } catch { return true; }
    })();
    console.log(`${i} ${+bad}`);
  }
  function fixed([, p, q, want, options]: typeof FIXED[number]): boolean {
    const small = { heapBytes: 1 << 20, envBytes: 1 << 18, choiceBytes: 1 << 18, sideBytes: 1 << 18, ...stress };
    let got: string;
    try {
      const c = compile(readProgram(p).clauses, conjuncts(readGoal(q)), { ...small, watch: !options, ...options }), e = options && !options.watch ? engines.wasm(c.program, c.at.end) : watched(c), show = (all: any[][]) => all.map(ts => ts.map(t => writeq(t)).join(', ').replace(/_G\d+/g, '_'));
      try { got = show(answers(c, e, 9)).join(' ; '); } catch (x) { got = x instanceof Uncaught ? [...show((x as any).found), 'error ' + show([[(x as any).term]])[0]].join(' ; ') : String(x); }
    } catch (e) { got = String(e); }
    return got !== want;
  }
}
