// 07-planted-mistakes.ts for the finished code: each part of the collector and of the errors is left out or done in the wrong order,
// one at a time, in a copy of the app. How many random programs show it, and which of the app's own tests fail?
//   PATCH=none BASE=HEAD scripts/00-prototype.sh DIR && cd DIR && node --conditions=ctk-source --stack-size=4000 p7/15-planted-in-the-app.ts [COUNT] [PART/PARTS] [NAME]
// A mistake can make a program run forever. A random program that says nothing for 6 seconds is stopped, and counts as one that
// shows it; after three of them the rest of the kind is left out: `5 of 9` in the table. A test is stopped
// after three times what it takes without a mistake, and five seconds.
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

type Change = [file: string, from: string, to: string];
const MISTAKES: [string, Change[]][] = [
  ['nothing is wrong', []],
  // roots
  ['root: the variables of the query', [['collect.ts', "c.call(f.set, a); c.call(f.mark, c.load(a)); }\n    each", "c.call(f.set, a); }\n    each"]]],
  ['root: the arguments of the call', [['collect.ts', "each(c, 'argument', args, argsEnd, a => { c.call(f.mark, c.load(a)); });", '']]],
  ['root: the environments of the call', [['collect.ts', '    c.call(f.markFrames, c.get(G.cp), c.get(G.e));\n', '']]],
  ['root: the arguments in choice points', [['collect.ts', "      lives(c, x, record, a => { c.call(f.mark, c.load(a)); });\n", '']]],
  ['root: the environments of choice points', [['collect.ts', '      c.call(f.markFrames, c.load(x, CHOICE.cp), c.load(x, CHOICE.e));\n', '']]],
  ['root: arguments from the eighth on', [['compile.ts', 'xs.slice(registers).forEach((x, k) => c.store(c.i(at.args), x, 4 * (registers + k)));', '']]],
  // liveness
  ['live: a variable of the k-th chunk is missing if a later chunk has it too', [['compile.ts', '.filter(([v]) => before.has(v) && later.has(v))', '.filter(([v]) => before.has(v) && later.has(v) && !(r.chunks[k].some(g => [...vars(g)].includes(v)) && r.chunks.slice(k + 1).flat().some(g => [...vars(g)].includes(v))))']]],
  ['live: only the first clause that is left counts', [['compile.ts', 'rules.some(r => !unused(r, args(r.head)[k]))', '!unused(rules[0], args(rules[0].head)[k])']]],
  ['live: words without a value are listed', [['compile.ts', 'before.has(v) && later.has(v)', 'later.has(v)']]],
  // the order of the phases, and what is corrected
  ['order: the trail before the call is marked', [['collect.ts', "    c.call(f.markFrames, c.get(G.cp), c.get(G.e));\n", ''], ['collect.ts', "    each(c, 'front',", "    c.call(f.markFrames, c.get(G.cp), c.get(G.e));\n    each(c, 'front',"]]],
  ['order: a choice point is marked before its part of the trail', [['collect.ts', "tr = c.load(x, CHOICE.tr), [, kept1] =", "tr = c.load(x, CHOICE.tr); lives(c, x, record, a => { c.call(f.mark, c.load(a)); }); const [, kept1] ="]]],
  ['order: H is replaced before the trail is looked at', [['collect.ts', "c.need(b['i32.lt_u'](r, h), drop);", "c.need(b['i32.lt_u'](r, c.i(at.heap)), drop);"]]],
  ['an entry stays although its variable is younger than the choice point', [['collect.ts', "c.need(b['i32.lt_u'](r, h), drop);", "c.need(b['i32.lt_u'](r, c.i(at.env)), drop);"]]],
  ['a dropped entry does not reset its variable', [['collect.ts', 'c.bind(reset); c.store(r, r); c.goto(drop);', 'c.bind(reset); c.goto(drop);']]],
  ['H of the choice points stays', [['collect.ts', '      c.store(x, c.call(f.forward, c.load(x, CHOICE.h)), CHOICE.h);\n', '']]],
  ['HB stays', [['collect.ts', '    c.set(G.hb, c.load(newest, CHOICE.h));\n', '']]],
  ['TR of the choice points stays', [['collect.ts', "      c.store(x, kept1, CHOICE.tr);                       // for now: how many entries stay behind it\n", ''], ['collect.ts', "      c.store(x, b['i32.sub'](end, b['i32.shl'](c.load(x, CHOICE.tr), c.i(2))), CHOICE.tr);\n", '']]],
  ['a word of an environment is moved once for each way to it', [['collect.ts', '(c, a) => when(c, clear(c, a), () => correct(c, a)));', '(c, a) => correct(c, a));']]],
  ['the heap is tested only where a predicate is called', [['compile.ts', 'if (k > 0 && s.h !== h0) test(', 'if (false) test(']]],
  ['a goal that finds no room for its body does not begin again', [['compile.ts', 'if (collect) {                                    // no room', 'if (false) {                                    // no room']]],
  // errors
  ['catch/3: the newest one counts, even if it has been left', [['side.ts', 'c.branchOut(c.eq(cp, catcher.slot), here);', 'void cp; c.goto(here); c.bind(c.label(\'never\'));']]],
  ['catch/3: its choice point stays when the goal has no other answer', [['compile.ts', "c.bind(last); cut(c, unboxed(c, build(c, s, y))); c.goto(done);", 'c.bind(last); c.goto(done);']]],
  ['catch/3: its choice point goes although the goal has other answers', [['compile.ts', 'c.branch(c.eq(c.get(G.b), frame), last, done);', 'c.branch(c.i(1), last, done);']]],
  ['catch/3: the term stays thrown', [['compile.ts', "        if (key === '$ball/2') c.setWord(at.error, c.i(0));\n", '']]],
  ['catch/3: nobody asks for room for the term', [['library.ts', "'$thrown', '$ask', '$caught'", "'$thrown', '$caught'"]]],
  ['findall/3: nobody asks for room for the answers', [['library.ts', "'$ask'(S), '$collected'", "'$collected'"]]],
  ['the side area is not given back', [['side.ts', '    c.setWord(at.side, s);\n    c.ret(to);', '    c.ret(to);']]],
  ['an error for full memory is written behind the term that is being thrown', [['side.ts', 's = c.b.select(thrown, c.word(at.side), thrown)', 's = c.word(at.side)']]],
  ['a copy leaves its marks in the term', [['side.ts', "    back(notes);\n    c.setWord(at.side, end);", "    c.setWord(at.side, end);"]]],
  ['a copy does not see that a term stands twice in it', [['side.ts', "      c.store(from, to);\n", '']]],
  ['arithmetic: an error in a test tries the next clause', [['compile.ts', 'inline(c, s, r, t, next, fail, full);', 'inline(c, s, r, t, next, next, full);']]],
  ['arithmetic: the second operand comes first', [['goals.ts', 'const l = value(4), r = value(8);', 'const r = value(8), l = value(4);']]],
  ['arithmetic: a sum that needs more than 32 bits', [['clauses.ts', "case '+/2': return [x[0] + y[0], x[1] + y[1]];", "case '+/2': return [0, 0];"]]],
];
/** the app's tests whose programs are fixed: file, and a part of the name */
const TESTS: [string, string][] = [['collect', 'each place'], ['collect', 'benchmark'], ['collect', 'long and deep'], ['collect', 'long loop'], ['collect', 'heap whose'], ['programs', 'one after the other'], ['programs', 'arithmetic gives'],
  ['errors', 'takes an error only'], ['errors', 'takes all values'], ['errors', 'the arguments of'], ['errors', 'findall/3$'], ['errors', 'arithmetic without'], ['errors', 'constant memory'], ['errors', 'outside of the heap'], ['errors', 'full memory is an'], ['errors', 'pile up'], ['errors', 'errors and collections'], ['goals', 'terms']];
const root = fileURLToPath(new URL('../apps/prolog/', import.meta.url)), [count = '25', part = '0/1', only = ''] = process.argv.slice(2), KINDS = ['plain', 'goals', 'compared'];
if (process.env['PLANTED']) await one(process.env['PLANTED'], process.argv[2], +process.argv[3], +process.argv[4]);
else {
  const [k, parts] = part.split('/').map(Number);
  if (!k) console.log(`| Left out or changed | Random programs of ${count} without goals as terms | of ${count} with them | the same, each collection compared with the host's | Tests that fail |\n|---|---:|---:|---:|---|`);
  for (const [name, changes] of MISTAKES) for (const [file, from] of changes) { const n = readFileSync(`${root}src/${file}`, 'utf8').split(from).length - 1; if (n !== 1) throw Error(`${name}: ${n} times ${from}`); }
  const normal = TESTS.map(t => { const start = performance.now(); if (!passes(root, t, 120000)) throw Error(`${t} fails without a mistake`); return performance.now() - start; });
  for (const [i, [name, changes]] of MISTAKES.entries()) {
    if (i % parts !== k || !name.includes(only)) continue;
    const copy = `${root}planted-${process.pid}-${i}/`;
    for (const dir of ['src', 'test', 'bench']) cpSync(root + dir, copy + dir, { recursive: true });
    for (const [file, from, to] of changes) { const s = readFileSync(`${copy}src/${file}`, 'utf8'); writeFileSync(`${copy}src/${file}`, s.replace(from, () => to)); }
    const row: string[] = [];
    for (const kind of KINDS) {
      const shown: number[] = [];
      let next = 0;
      for (let runs = 0; next < +count && runs < 3; runs++) next = await run(copy, kind, next, +count, shown);
      row.push(next < +count ? `${shown.length} of ${next}` : String(shown.length));
    }
    const failed = TESTS.filter((t, k) => !passes(copy, t, Math.ceil(3 * normal[k] + 5000)));
    row.push(failed.map(([file, pattern]) => `${file}: ${pattern.replace('$', '')}`).join(', ') || 'none');
    rmSync(copy, { recursive: true, force: true });
    console.log(`| ${name} | ${row.join(' | ')} |`);
  }
}

function passes(app: string, [file, pattern]: [string, string], timeout: number): boolean {
  return spawnSync(process.execPath, ['--conditions=ctk-source', '--stack-size=4000', '--test', '--test-name-pattern=' + pattern, `${app}test/${file}.test.ts`], { timeout, killSignal: 'SIGKILL', stdio: 'ignore', env: { ...process.env, NODE_TEST_CONTEXT: undefined } }).status === 0;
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

/** Print for each program from `from` to `to` whether it shows the mistake. The seeds are the numbers of the programs. */
async function one(copy: string, kind: string, from: number, to: number) {
  const { sources, numbers, expected, found, compare } = await import(copy + 'test/random.ts'), { readProgram } = await import(copy + 'src/index.ts');
  const same = (xs: string[]) => xs.map(x => x.replace(/^error error\((.*),[^,]*\)$/, 'error error($1)')).join(' ; ');
  for (let i = from; i < to; i++) {
    let bad: boolean;
    try {
      if (kind === 'plain') { compare('wasm', 1000 + i, 1, { collect: 'stress' }); bad = false; }
      else {
        const { source, goal } = sources(numbers(1000 + i))(), p = { clauses: readProgram(source).clauses, goals: readProgram(`q :- ${goal}.`).clauses[0].body }, want = expected(p);
        const got = typeof want === 'string' ? want : found(p, 'wasm', { collect: 'stress', watch: kind === 'compared' }, false);
        bad = typeof want !== 'string' && (typeof got === 'string' ? !/contains itself/.test(got) : same(got) !== same(want));
      }
    } catch { bad = true; }
    console.log(`${i} ${+bad}`);
  }
}
