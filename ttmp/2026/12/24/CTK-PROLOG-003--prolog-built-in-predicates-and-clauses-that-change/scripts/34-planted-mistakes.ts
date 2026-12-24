// Each part of the store on which the answers or the memory depend is left out or done in the wrong order, one at a time, in a copy of
// the app. Which random program is the first one that shows it, and which of the app's own tests fail?
//   node --conditions=ctk-source --stack-size=4000 34-planted-mistakes.ts [COUNT] [PART/PARTS] [NAME,…] [TEST,…]
// The app comes from a commit (COMMIT, by default HEAD), once, at the start. So the worktree can change while this runs. First the app
// runs without a mistake, and if anything fails then, nothing else is run.
// If none of COUNT programs shows a mistake, a fifth of them runs again with a collection at every call, where the store also
// overwrites what it gives back. A mistake can make a program run forever, so there are time limits: five times what the app needs without a
// mistake, and five seconds. When something is stopped, the app without a mistake runs it again at once. The stop counts only if that
// takes less than a third of the limit. Otherwise the limit is raised, and it is tried again. `*`: noticed because it was stopped.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

type Change = [file: string, from: string, to: string];
const OPEN = `'$open'(T), '$fetch'(R, G, Body), '$goal'(Body, B).`;
const MISTAKES: [string, Change[]][] = [
  // the two rules of order
  ['order: `$erase` calls `settle` before it looks at `died`', [['store.ts', "    c.branchOut(b['i64.ne'](long(c, r, REC.died), never(c)), done);\n", "    c.call(f.settle);\n    c.branchOut(b['i64.ne'](long(c, r, REC.died), never(c)), done);\n"]]],
  ['order: `$next` looks for N when the clause has run', [['library.ts', "'$next'(R, T, G, N), '$run_clause'(N, R, T, G, B).\n'$stored'(G) :- '$changes'", "'$run_clause'(1, R, T, G, B).\n'$stored'(G) :- '$changes'"],
    ['library.ts', `'$run_clause'(_, R, T, G, B) :- ${OPEN}\n'$run_clause'(R, _, T, G, B) :- '$next'(R, T, G, N), '$run_clause'(N, R, T, G, B).`, `'$run_clause'(_, R, _, G, B) :- '$fetch'(R, G, Body), '$goal'(Body, B).\n'$run_clause'(_, R, T, G, B) :- '$next'(R, T, G, N), N > 0, '$run_clause'(N, N, T, G, B).`]]],
  ['order: `$open` runs after `$fetch`', [['library.ts', OPEN, `'$fetch'(R, G, Body), '$open'(T), '$goal'(Body, B).`]]],
  ['order: `$open` runs only when the call comes back', [['library.ts', `'$run_clause'(_, R, T, G, B) :- ${OPEN}\n'$run_clause'(R, _, T, G, B) :- `, `'$run_clause'(_, R, _, G, B) :- '$fetch'(R, G, Body), '$goal'(Body, B).\n'$run_clause'(R, _, T, G, B) :- '$open'(T), `]]],
  // what a call sees
  ['view: a call sees what was added after it began', [['store.ts', "now = long(c, reader, READER.now);\n    const [r]", "now = long(c, c.i(NOW), 0);\n    const [r]"]]],
  ['view: a call sees the change after it', [['store.ts', "b['i64.le_u'](long(c, r, REC.born), now)", "b['i64.le_u'](long(c, r, REC.born), b['i64.add'](now, b['i64.const'](1n)))"]]],
  ['view: a call does not see what is removed while it runs', [['store.ts', "b['i64.lt_u'](now, long(c, r, REC.died))", "b['i64.eq'](never(c), long(c, r, REC.died))"]]],
  ['view: `asserta/1` puts a clause behind the first one', [['store.ts', "c.branch(b['i32.or'](atEnd, b['i32.eqz'](first)), end, front);", "void atEnd; c.branch(c.i(1), end, front);"]]],
  ['view: the kind of a variable in a clause is compared', [['store.ts', "b['i32.or'](b['i32.or'](b['i32.eqz'](key), b['i32.eqz'](other)), c.eq(key, other))", "b['i32.or'](b['i32.eqz'](key), c.eq(key, other))"]]],
  // when a clause is given back
  ['freeing: at once, whoever reads', [['store.ts', "    reads(newest, now);\n", "    c.branchOut(c.i(1), now);\n"]]],
  ['freeing: it waits for the newest call instead of the oldest', [['store.ts', '      reads(before, out);\n', '      c.branchOut(c.i(1), out);\n'], ['store.ts', '      reads(jump, step);\n', '      c.branchOut(c.i(1), step);\n']]],
  ['freeing: the far link is taken without a look', [['store.ts', '      reads(jump, step);\n', '      c.need(jump, step);\n']]],
  ['freeing: a call that began at the change after the clause was added does not count', [['store.ts', "c.need(b['i64.ge_u'](long(c, x, READER.now), born), no);", "c.need(b['i64.gt_u'](long(c, x, READER.now), born), no);"]]],
  ['freeing: a reader is over as soon as it is the newest choice point', [['store.ts', "c.branch(c.b['i32.gt_u'](choice, c.get(G.b)), over, below);", "c.branch(c.b['i32.ge_u'](choice, c.get(G.b)), over, below);"]]],
  ['freeing: only the address of the choice point is compared', [['store.ts', '      c.branchOut(c.eq(c.load(choice), c.load(last, READER.alt)), out);\n      c.goto(over);\n', '      c.goto(out);\n']]],
  ['freeing: `first` stays at a removed clause', [['store.ts', "c.need(x, out); c.branchOut(b['i64.eq'](long(c, x, REC.died), never(c)), out); return", "c.branchOut(c.i(1), out); return"]]],
  // room
  ['room: nobody asks for room in the heap for the copy', [['compile.ts', '        ask(c, s.h, c.load(r0, REC.bytes), full);\n', '']]],
  ['room: a full store keeps the side area', [['store.ts', "    c.setWord(at.side, start);\n    const quick", "    const quick"]]],
  ['room: a full store is found after the predicate has changed', [['store.ts', "    c.call(f.settle);\n    const slow", "    c.call(f.settle);\n    c.store(c.call(f.proc, c.deref(head)), c.i(1), PROC.kind);\n    const slow"]]],
  ['room: free neighbours stay apart', [['store.ts', "    c.branchOut(isUsed(c, z), left, x, n);\n", "    c.branchOut(c.i(1), left, x, n);\n"]]],
  ['room: only a larger class is looked at', [['store.ts', '    c.branchOut(fits(first), take, first);\n', ''], ['store.ts', "c.loop('block', [first], ([x], out) => { c.need(x, out); c.branchOut(fits(x), take, x);", "c.loop('block', [first], ([x], out) => { c.branchOut(c.i(1), out);"]]],
  // the beginning
  ['start: the predicates keep what the last run knew', [['compile.ts', "    images.forEach((bytes, i) => {\n", "    images.slice(0, 1).forEach((bytes, i) => {\n"]]],
  ['merge: a run keeps what the last one knew about the names that it had made', [['compile.ts', "c.branchOut(c.eq(a, known), out); c.store(a, c.i(0));", "c.branchOut(c.i(1), out); c.store(a, c.i(0));"]]],
  ['merge: the image of the store is made last', [['compile.ts', "  const begin = changing && image(changing, fixed, symbols, at);\n", ''], ['compile.ts', "  if (needs) p.datas.push(...tables(", "  const begin = changing && image(changing, fixed, symbols, at);\n  if (needs) p.datas.push(...tables("]]],
  ['merge: a new name has the slot of `$none/1` also if there is a store', [['compile.ts', "const none = slots.get('$stored/1') ?? slots", "const none = slots"]]],
];
/** the app's tests whose programs are fixed */
const ALL = ['a stored body', 'a call sees', 'no clause is kept', 'a loop that changes', 'a full store', 'a large clause', 'a program that changes no', 'a run forgets', 'names that the run', 'a stored clause and'];
type Result = 'right' | 'wrong' | 'stopped';
const [count = '200', part = '0/1', only = '', tests = ''] = process.argv.slice(2), TESTS = ALL.filter(t => tests.split(',').some(x => t.includes(x)));
if (process.env['PLANTED']) await one(process.env['PLANTED'], process.argv[2], +process.argv[3], +process.argv[4]);
else {
  const app = fileURLToPath(new URL('../../../../../../apps/prolog/', import.meta.url)), git = (...args: string[]) => execFileSync('git', ['-C', app, ...args], { encoding: 'utf8' }).trim();
  const commit = git('rev-parse', '--short', process.env['COMMIT'] ?? 'HEAD'), folder = mkdtempSync(app + 'planted-') + '/', clean = folder + 'clean/', self = folder + 'run.ts';       // inside the workspace, where its packages are found
  process.on('exit', () => rmSync(folder, { recursive: true, force: true }));
  for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => process.exit(1));
  mkdirSync(clean);
  execFileSync('bash', ['-c', 'git -C "$1" archive "$2:apps/prolog" src test bench | tar -x -C "$3"', 'bash', git('rev-parse', '--show-toplevel'), commit, clean]);
  cpSync(fileURLToPath(import.meta.url), self);
  const chosen = MISTAKES.filter(([name]) => only.split(',').some(x => name.includes(x)));
  for (const [name, changes] of chosen) for (const [file, from] of changes) { const n = readFileSync(`${clean}src/${file}`, 'utf8').split(from).length - 1; if (n !== 1) throw Error(`${name}: ${n} times ${from}`); }

  const test = (t: string) => (dir: string, limit: number) => node(['--test-name-pattern=' + t, `${dir}test/store.test.ts`], limit, { NODE_TEST_CONTEXT: undefined, TK_CHECKS: '0' });          // without `--test`, whose own process would go on when it is stopped
  const program = (kind: string, i: number) => (dir: string, limit: number) => node([self, kind, String(i), String(i + 1)], limit, { PLANTED: dir });
  /** the numbers of the random programs from `from` on that ran, until one is wrong or says nothing for 15 seconds */
  const programs = async (dir: string, kind: string, from: number, to: number) => {
    let text = '';
    const result = await node([self, kind, String(from), String(to)], 60000, { PLANTED: dir }, d => { text += d; });
    return { result, next: from + text.split('\n').filter(l => l === 'right').length };
  };
  const [k, parts] = part.split('/').map(Number), kinds = [['plain', +count], ['stress', +count / 5]] as const, normal: number[] = [], start = performance.now();
  for (const t of TESTS) { const start = performance.now(); if (await test(t)(clean, 600000) !== 'right') throw Error(`${t} fails without a mistake`); normal.push(performance.now() - start); }
  for (const [kind, n] of kinds) for (let i = 0; i < n;) { const { result, next } = await programs(clean, kind, i, n); if (result === 'wrong' || result === 'stopped' && await program(kind, next)(clean, 600000) !== 'right') throw Error(`${kind} program ${next + 1} fails without a mistake`); i = result === 'right' ? n : next + 1; }
  if (!k) console.log(`apps/prolog at ${commit}\n\n| Left out or changed | The first of ${count} random programs that shows it | Tests that fail |\n|---|---|---|`);
  console.error(`${commit} without a mistake: everything is right, in ${((performance.now() - start) / 1000).toFixed(0)} s; the tests took ${normal.map(t => (t / 1000).toFixed(0)).join(', ')} s`);

  for (const [i, [name, changes]] of chosen.entries()) {
    if (i % parts !== k) continue;
    const copy = `${folder}${i}/`;
    cpSync(clean, copy, { recursive: true });
    for (const [file, from, to] of changes) { const s = readFileSync(`${copy}src/${file}`, 'utf8'); writeFileSync(`${copy}src/${file}`, s.replace(from, () => to)); }
    /** '' if it is right, 'x' if not, '*' if it was stopped */
    const judge = async (run: (dir: string, limit: number) => Promise<Result>, base: number): Promise<string> => {
      for (let limit = 5 * base + 5000; ;) {
        const result = await run(copy, limit);
        if (result !== 'stopped') return result === 'right' ? '' : 'x';
        const start = performance.now();
        if (await run(clean, 600000) !== 'right') throw Error(`${name}: the app without a mistake fails`);
        const now = performance.now() - start;
        if (3 * now < limit) return '*';
        limit = 5 * now;
      }
    };
    let shown = '';
    if (await node([self, 'compiles', '0', '0'], 60000, { PLANTED: copy }) !== 'right') shown = 'it does not compile';
    else {
      for (const [kind, n] of kinds) for (let i = 0; i < n && !shown;) {
        const { result, next } = await programs(copy, kind, i, n), bad = result === 'right' ? '' : result === 'wrong' ? 'x' : await judge(program(kind, next), 3000);
        if (bad) shown = `${next + 1}${kind === 'plain' ? '' : ', with collections'}${bad === '*' ? '*' : ''}`;
        i = result === 'right' ? n : next + 1;
      }
    }
    const failed: string[] = [];
    for (const [k, t] of TESTS.entries()) { const bad = await judge(test(t), normal[k]); if (bad) failed.push(t + (bad === '*' ? '*' : '')); }
    rmSync(copy, { recursive: true, force: true });
    console.log(`| ${name} | ${shown || 'none'} | ${failed.join(', ') || 'none'} |`);
  }
}

/** Run node. With `line`, the limit is for the first output, and 15 seconds for each further one. */
function node(args: string[], limit: number, env: object, line?: (text: string) => void): Promise<Result> {
  return new Promise(done => {
    const child = spawn(process.execPath, ['--conditions=ctk-source', '--stack-size=4000', ...args], { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'ignore'] });
    let stopped = false;
    const stop = () => { stopped = true; child.kill('SIGKILL'); };
    let timer = setTimeout(stop, limit);
    process.once('exit', stop);
    child.stdout.on('data', d => { if (line) { clearTimeout(timer); timer = setTimeout(stop, 15000); line(String(d)); } });
    child.on('close', code => { clearTimeout(timer); process.off('exit', stop); done(stopped ? 'stopped' : code === 0 ? 'right' : 'wrong'); });
  });
}

/** Say for each program that it is right, up to the first one that shows the mistake. The seeds are the numbers of the programs. */
async function one(copy: string, kind: string, from: number, to: number) {
  const { compareChanges } = await import(copy + 'test/random.ts');
  if (kind === 'compiles') { const { prolog } = await import(copy + 'src/index.ts'); prolog.open(':- dynamic(p/1).\np(1).').compile('assertz(p(2)), p(X)'); }
  for (let i = from; i < to; i++) {
    try { compareChanges('mid', 508 + i, 1, kind === 'stress' ? { collect: 'stress' } : {}); } catch { process.exit(1); }
    console.log('right');
  }
}
