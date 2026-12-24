// Parts of the tables on which the answers or the memory depend are left out or done in the wrong order, one at a time, in a copy of the
// app. Which of the app's own tests is the first one that notices it? The quick ones come first.
//   node 02-planted-mistakes.ts [PART/PARTS] [NAME,…]          COMMIT=…, by default HEAD
// The app comes from the commit, once, at the start, so the worktree can change meanwhile. First every test runs without a mistake, and
// nothing else is run if one fails. A mistake can make a program run forever, so there is a time limit: five times what the test needs
// without a mistake, and five seconds. When a test is stopped, the app without a mistake runs it again at once. The stop counts only
// if that takes less than a third of the limit; otherwise the limit is raised, and the test runs again. `*`: noticed because it was stopped.
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

type Change = [file: string, from: string, to: string];
const MISTAKES: [string, Change[]][] = [
  // rows
  ['rows: an equal row is not looked for', [['tables.ts', "    search(c, rows, hash, x => c.call(f.same, x, list), known, thrown);\n", "    search(c, rows, hash, () => c.i(0), known, thrown);\n"]]],
  ['rows: larger buckets are not filled from the smaller ones', [['tables.ts', "    c.loop('bucket', [from], ([a], out) => {\n      c.branchOut(c.eq(a, end), out);\n      c.loop('item'", "    c.loop('bucket', [from], ([a], out) => {\n      c.branchOut(c.i(1), out); void end;\n      c.loop('item'"]]],
  ['rows: a row with variables is given as it stands in the store', [['tables.ts', "c.need(c.eq(c.tag(x), IMM), terms); c.branchOut(isNumber(c, x), terms); return", "c.need(c.eq(c.tag(x), IMM), terms); return"]]],
  // the constant for a cut (found by the review)
  ['cut: in a table it is taken for a variable with a number', [['machine.ts', "c.b['i32.lt_u'](c.add(x, -CUT - 1), c.i((at.heap << 2) - CUT - 1))", "c.b['i32.lt_u'](x, c.i(at.heap << 2))"]]],
  ['cut: a goal of this kind is taken for a name', [['machine.ts', "c.eq(c.b['i32.and'](x, c.i(7)), INT);", "c.eq(c.b['i32.and'](x, c.i(15)), INT);"]]],
  // goals that wait
  ['waiting: `turn` stays where it is if the table is on the agenda', [['tables.ts', "    c.store(t, c.load(t, TABLE.waiting), TABLE.turn);\n    when(c, c.b['i32.eqz'](c.load(t, TABLE.agenda)), () => { c.store", "    when(c, c.b['i32.eqz'](c.load(t, TABLE.agenda)), () => { c.store(t, c.load(t, TABLE.waiting), TABLE.turn); c.store"]]],
  ['waiting: the rows that are there already are not given', [['tables.ts', "['cursor', c.add(t, TABLE.first)]", "['cursor', c.load(t, TABLE.end)]"]]],
  ['waiting: the groups in between stay apart', [['tables.ts', "    c.setWord(word.leader, leader);\n    when(c, c.load(t, TABLE.first)", "    void leader;\n    when(c, c.load(t, TABLE.first)"]]],
  ['waiting: a goal behind a barrier is not refused', [['tables.ts', "    c.branchOut(c.word(word.rest), refused);\n", "    c.branchOut(c.i(0), refused);\n"]]],
  // the end
  ['end: a table completes without asking whether it leads', [['library.ts', "'$close'(T, V) :- '$leads'(T), !, '$complete'(T)", "'$close'(T, V) :- !, '$complete'(T)"]]],
  ['end: a member of a group gives its rows at once', [['library.ts', "'$close'(T, V) :- '$join'(T), '$wait'(T, V).", "'$close'(T, V) :- '$join'(T), '$rows'(T, V)."]]],
  ['end: a leader takes work for older tables too', [['tables.ts', "    c.branchOut(c.b['i32.lt_u'](c.load(x, TABLE.order), c.load(t, TABLE.order)), none);\n", ""]]],
  ['end: the goals that waited stay', [['tables.ts', "      release(c, c.load(x, TABLE.waiting), WAIT.next);\n      c.store(x, c.i(0), TABLE.waiting);\n      c.call(f.clear", "      c.store(x, c.i(0), TABLE.waiting);\n      c.call(f.clear"]]],
  // errors
  ['errors: the tables of the evaluation stay open', [['compile.ts', "tabling ? () => tableLib.abandon : undefined", "undefined"]]],
  ['errors: the leader stays', [['tables.ts', "c.need(x, out); c.branchOut(stays(x), out); return [c.load(x, TABLE.outer)]; })[0]);", "c.branchOut(c.i(1), out); return [c.load(x, TABLE.outer)]; })[0]);"]]],
  ['errors: older tables keep the goals that worked for the ones that go', [['tables.ts', "      const rest = release(c, c.load(x, TABLE.waiting), WAIT.next, (w, out) => c.branchOut(stays(c.load(w, WAIT.into)), out));\n", "      const rest = c.load(x, TABLE.waiting);\n"]]],
  ['errors: the agenda keeps what goes', [['tables.ts', "c.branch(stays(x), keep, drop);", "c.branch(c.i(1), keep, drop);"]]],
  // forgetting, and memory
  ['forget: a table that a call reads goes at once', [['tables.ts', "c.branch(c.eq(c.load(x, TABLE.state), STATE.read), read, free);", "c.branch(c.i(0), read, free);"]]],
  ['forget: also open tables', [['tables.ts', "        when(c, c.load(x, TABLE.state), () => {\n          c.call(f.forget, x);", "        when(c, c.i(1), () => {\n          c.call(f.forget, x);"]]],
  ['room: a goal comes back without a look at the heap', [['compile.ts', "        room(c.load(c.load(goal, WAIT.cursor)), c.load(goal, REC.size));\n", ""]]],
  ['room: nobody looks whether there is room for its second row', [['compile.ts', "return room(row);", "return;"]]],
  ['room: nobody looks whether there is room for a row of a complete table', [['compile.ts', "        room(row);\n", ""]]],
  ['room: nobody looks whether there is room for the copy of the question', [['compile.ts', "return ask(c, s.h, c.add(c.load(table, REC.size), b['i32.mul'](c.load(table, TABLE.vars), c.i(12))), full);", "void table; return;"]]],
];
const TESTS = ['the work on a circle', 'are forgotten', 'is refused', 'leader', 'an error ends', 'any term', 'goal with a cut', 'large questions', 'path in four', 'random programs'];
type Result = 'right' | 'wrong' | 'stopped';
const [part = '0/1', only = ''] = process.argv.slice(2), [k, parts] = part.split('/').map(Number);
const app = fileURLToPath(new URL('../../../../../../apps/prolog/', import.meta.url)), git = (...args: string[]) => execFileSync('git', ['-C', app, ...args], { encoding: 'utf8' }).trim();
const commit = git('rev-parse', '--short', process.env['COMMIT'] ?? 'HEAD'), folder = mkdtempSync(app + 'planted-') + '/', clean = folder + 'clean/';       // inside the workspace, where its packages are found
process.on('exit', () => rmSync(folder, { recursive: true, force: true }));
for (const s of ['SIGINT', 'SIGTERM'] as const) process.on(s, () => process.exit(1));
mkdirSync(clean);
execFileSync('bash', ['-c', 'git -C "$1" archive "$2:apps/prolog" src test | tar -x -C "$3"', 'bash', git('rev-parse', '--show-toplevel'), commit, clean]);
const chosen = MISTAKES.filter(([name]) => only.split(',').some(x => name.includes(x)));
for (const [name, changes] of chosen) for (const [file, from] of changes) { const n = readFileSync(`${clean}src/${file}`, 'utf8').split(from).length - 1; if (n !== 1) throw Error(`${name}: ${n} times ${from}`); }

/** A mistake with which nothing can be compiled says nothing. */
const compiles = (dir: string) => execFileSync(process.execPath, ['--conditions=ctk-source', '--stack-size=4000', '--input-type=module', '-e',
  `const { prolog } = await import('${dir}src/index.ts'); prolog.open(':- table p/1. p(1).').compile('p(X), abolish_all_tables');`], { stdio: 'ignore' });
/** One test, without `--test`, whose own process would go on when it is stopped. */
const run = (dir: string, test: string, limit: number) => new Promise<Result>(done => {
  const child = spawn(process.execPath, ['--max-old-space-size=3000', '--conditions=ctk-source', '--stack-size=4000', '--test-name-pattern=' + test, `${dir}test/tables.test.ts`], { env: { ...process.env, NODE_TEST_CONTEXT: undefined, TK_CHECKS: '0' }, stdio: 'ignore' });
  let stopped = false;
  const stop = () => { stopped = true; child.kill('SIGKILL'); }, timer = setTimeout(stop, limit);
  process.once('exit', stop);
  child.on('close', code => { clearTimeout(timer); process.off('exit', stop); done(stopped ? 'stopped' : code === 0 ? 'right' : 'wrong'); });
});
const timed = async (test: string) => { const start = performance.now(); if (await run(clean, test, 600000) !== 'right') throw Error(`${test} fails without a mistake`); return performance.now() - start; };
const normal: number[] = [];
compiles(clean);
for (const t of TESTS) normal.push(await timed(t));
console.error(`${commit} without a mistake: every test passes, in ${normal.map(t => (t / 1000).toFixed(1)).join(', ')} s`);
if (!k) console.log(`apps/prolog at ${commit}\n\n| Left out or changed | The first test that fails |\n|---|---|`);
for (const [i, [name, changes]] of chosen.entries()) {
  if (i % parts !== k) continue;
  const copy = `${folder}${i}/`, start = performance.now();
  let failed = '';
  cpSync(clean, copy, { recursive: true });
  for (const [file, from, to] of changes) { const s = readFileSync(`${copy}src/${file}`, 'utf8'); writeFileSync(`${copy}src/${file}`, s.replace(from, () => to)); }
  try { compiles(copy); } catch { failed = 'it does not compile'; }
  for (const [k, test] of TESTS.entries()) for (let limit = 5 * normal[k] + 5000; !failed;) {
    const result = await run(copy, test, limit);
    if (result !== 'stopped') { if (result === 'wrong') failed = test; break; }
    const now = await timed(test);
    if (3 * now < limit) failed = test + '*';
    limit = 5 * now;
  }
  rmSync(copy, { recursive: true, force: true });
  console.log(`| ${name} | ${failed || 'none'} |`);
  console.error(`${((performance.now() - start) / 1000).toFixed(0)} s`);
}
