// Each part of the collector and of catch/3 that could be missing, or done in the wrong order, is left out in a copy of the
// prototype. How many random programs, and which of the fixed programs below, show it? In the copy that 00-prototype.sh makes:
//   node --conditions=ctk-source --stack-size=4000 p7/07-planted-mistakes.ts [COUNT] [name]
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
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
  // errors
  ['catch/3: the newest choice point of a catch/3 counts, even if it has been left', [['side.ts', "      const [cp, e] = c.bind(loop);\n", "      const [cp, e] = c.bind(loop); void cp;\n"], ['side.ts', 'c.branchOut(c.eq(cp, catcher.slot), here);', 'c.goto(here);']]],
  ['catch/3: its choice point stays when the goal has no other answer', [['compile.ts', "c.bind(last); cut(c, unboxed(c, build(c, s, y))); c.goto(done);", 'c.bind(last); c.goto(done);']]],
  ['catch/3: its choice point goes although the goal has other answers', [['compile.ts', 'c.branch(c.eq(c.get(G.b), frame), last, done);', 'c.branch(c.i(1), last, done);']]],
  ['catch/3: the term stays thrown', [['compile.ts', "        if (key === '$ball/2') c.setWord(at.error, c.i(0));\n", '']]],
  ['the side area is not given back', [['side.ts', '    c.setWord(at.side, s);\n    c.ret(to);', '    c.ret(to);']]],
  ['a copy leaves its marks in the term', [['side.ts', "    back(c.bind(done)[0]);\n", "    c.bind(done);\n"]]],
  ['arithmetic: an error in a test tries the next clause', [['compile.ts', 'inline(c, s, r, t, next, fail);', 'inline(c, s, r, t, next, next);']]],
];
/** name, program, query, answers. Every program runs with a collection at every call */
const FIXED: [string, string, string, string, object?][] = [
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
  ['long loop with cuts', 'p(1). p(2). f(_, _). l(0) :- !. l(N) :- p(Y), !, f(_, Y), M is N - 1, l(M).', 'l(400000), X = 1', '1', { collect: true }],
  ['left catch/3', 'm(1). m(2).', 'catch((catch(m(X), _, true), X > 1, throw(late)), E, true)', '_, late'],
  ['catch/3 with two answers', 'm(1). m(2).', 'catch(m(X), _, true)', '1 ; 2'],
  ['catch/3 in a loop', 'l(0) :- !. l(N) :- catch(true, _, true), M is N - 1, l(M).', 'l(100000), X = 1', '1', { collect: true }],
  ['two catch/3', 'm(1).', 'catch(throw(a), _, true), catch(m(5), _, true), X = 1', ''],
  ['findall/3 in a loop', 'm(1). m(2). l(0) :- !. l(N) :- findall(X, m(X), _), M is N - 1, l(M).', 'l(100000), X = 1', '1', { collect: true }],
  ['a copied term', '', 'X = f(Y), findall(X, true, _), X = f(Z), Z = 1', 'f(1), 1, 1'],
  ['error in a test', 'k(X) :- X > 1, !. k(_).', 'k(a)', 'error error(type_error(evaluable,a/0),_)'],
];
const root = fileURLToPath(new URL('../apps/prolog/', import.meta.url)), [count = '60', only] = process.argv.slice(2);
if (process.env['PLANTED']) await one(process.env['PLANTED']);
else {
  console.log(`| Left out or changed | Random programs of ${count} without goals as terms | of ${count} with them | the same, each collection compared with the host's | Fixed programs |\n|---|---:|---:|---:|---|`);
  for (const [i, [name, changes]] of MISTAKES.entries()) {
    if (only && !name.includes(only)) continue;
    const copy = `${root}planted-${process.pid}-${i}/`;
    for (const dir of ['src', 'test']) cpSync(root + dir, copy + dir, { recursive: true });
    for (const [file, from, to] of changes) { const s = readFileSync(`${copy}src/${file}`, 'utf8'); if (s.split(from).length !== 2) throw Error(`${name}: ${s.split(from).length - 1} times ${from}`); writeFileSync(`${copy}src/${file}`, s.replace(from, () => to)); }
    const r = spawnSync(process.execPath, ['--conditions=ctk-source', '--stack-size=4000', fileURLToPath(import.meta.url), count], { env: { ...process.env, PLANTED: copy }, encoding: 'utf8', timeout: 600000 });
    rmSync(copy, { recursive: true, force: true });
    console.log(`| ${name} | ${r.stdout.trim() || `the script stopped: ${r.stderr.slice(0, 300)}`} |`);
  }
}

async function one(copy: string) {
  const { sources, numbers, expected, found, compare, compareGoals } = await import(copy + 'test/random.ts'), { readProgram, compile, engines, answers, Uncaught, readGoal, writeq } = await import(copy + 'src/index.ts'), { conjuncts } = await import(copy + 'src/reader.ts');
  const same = (xs: string[]) => xs.map(x => x.replace(/^error error\((.*),[^,]*\)$/, 'error error($1)')).join(' ; ');
  let plain = 0, goals = 0, seen = 0;
  for (let i = 0; i < +count; i++) try { compare('wasm', 1000 + i, 1, { collect: 'stress' }); } catch { plain++; }
  const program = sources(numbers(77));
  for (let i = 0; i < +count; i++) {
    const p = program(), read = { clauses: readProgram(p.source).clauses, goals: readProgram(`q :- ${p.goal}.`).clauses[0].body }, want = expected(read);
    if (typeof want === 'string') continue;
    let got: string[] | string;
    try { got = found(read, 'wasm', { collect: 'stress' }, false); } catch (e) { got = [String(e)]; }
    if (typeof got === 'string' ? !/contains itself/.test(got) : same(got) !== same(want)) goals++;
  }
  for (let i = 0; i < +count; i++) try { compareGoals('wasm', 1000 + i, 1, { collect: 'stress', watch: true }); } catch { seen++; }
  const small = { heapBytes: 1 << 20, envBytes: 1 << 18, choiceBytes: 1 << 18, sideBytes: 1 << 18, collect: 'stress' }, shown: string[] = [];
  for (const [name, p, q, want, options] of FIXED) {
    let got: string;
    try {
      const c = compile(readProgram(p).clauses, conjuncts(readGoal(q)), { ...small, ...options }), e = engines.wasm(c.program, c.at.end);
      try { got = answers(c, e, 9).map((ts: any[]) => ts.map(t => writeq(t)).join(', ').replace(/_G\d+/g, '_')).join(' ; '); } catch (x) { got = x instanceof Uncaught ? 'error ' + writeq(x.term).replace(/_G\d+/g, '_') : String(x); }
    } catch (e) { got = String(e); }
    if (got !== want) shown.push(name);
  }
  console.log(`${plain} | ${goals} | ${seen} | ${shown.join(', ') || 'none'}`);
}
